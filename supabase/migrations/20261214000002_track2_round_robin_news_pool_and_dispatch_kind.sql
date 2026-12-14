-- 20261214000002_track2_round_robin_news_pool_and_dispatch_kind.sql
-- Track 2 DDL:
--   1. public.get_stratified_news_pool: 최종 ORDER BY를 채널 라운드로빈(`ch_rn ASC, is_region_matched DESC, ...`)으로 전환해
--      `real_estate`/`economy_rates` 다수 기사가 `tax_wealth`·`commercial_district`·`culture_lifestyle`의 상위 슬롯을 밀어내는 기아 현상(L-W3) 근절.
--   2. public.magazine_dispatch_logs.kind CHECK 제약을 4주기+레거시(`daily`, `weekly`, `monthly`, `special`, `flash`)로 확장(L-D5).

BEGIN;

CREATE OR REPLACE FUNCTION public.get_stratified_news_pool(
  p_window_days int DEFAULT 14,
  p_preferred_regions text[] DEFAULT '{}'::text[],
  p_preferred_channels text[] DEFAULT '{}'::text[],
  p_exclude_cluster_ids text[] DEFAULT '{}'::text[],
  p_min_completeness int DEFAULT 40,
  p_per_channel_limit int DEFAULT 12,
  p_total_limit int DEFAULT 60
)
RETURNS TABLE (
  id uuid,
  title text,
  summary text,
  content text,
  source text,
  url text,
  sentiment text,
  importance_score integer,
  regions text[],
  topic varchar,
  channel text,
  published_at timestamptz,
  created_at timestamptz,
  event_cluster_id text,
  coverage_count integer,
  source_tier text,
  completeness_score integer,
  fact_card jsonb,
  region_matched boolean,
  license_kind text,
  fact_atoms jsonb,
  cluster_sources jsonb,
  is_competitor_pr boolean
)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  WITH base AS (
    SELECT
      en.id,
      en.title,
      en.summary,
      en.content,
      en.source,
      en.url,
      en.sentiment,
      en.importance_score,
      en.regions,
      en.topic,
      COALESCE(en.channel, 'real_estate') AS eff_channel,
      en.published_at,
      en.created_at,
      en.event_cluster_id,
      en.coverage_count,
      en.source_tier,
      en.completeness_score,
      en.fact_card,
      en.license_kind,
      en.fact_atoms,
      en.cluster_sources,
      en.is_competitor_pr,
      (
        COALESCE(array_length(p_preferred_regions, 1), 0) > 0
        AND en.regions && p_preferred_regions
      ) AS is_region_matched,
      CASE
        WHEN en.license_kind IN ('public_stat_open', 'gov_notice_fact') OR en.source_tier = 'official_kogl1' THEN 4
        WHEN en.source_tier = 'research_house' THEN 2
        ELSE 1
      END AS tier_rank
    FROM public.external_news en
    WHERE COALESCE(en.is_truncated_title, false) = false
      AND COALESCE(en.is_competitor_pr, false) = false
      AND COALESCE(en.license_kind, 'publisher_link_only') <> 'kogl_type4_restricted'
      AND COALESCE(en.completeness_score, 50) >= GREATEST(0, COALESCE(p_min_completeness, 40))
      AND COALESCE(en.published_at, en.created_at) >= (now() - make_interval(days => GREATEST(1, LEAST(COALESCE(p_window_days, 14), 60))))
      AND (
        COALESCE(array_length(p_exclude_cluster_ids, 1), 0) = 0
        OR en.event_cluster_id IS NULL
        OR NOT (en.event_cluster_id = ANY(p_exclude_cluster_ids))
      )
      AND (
        COALESCE(array_length(p_preferred_channels, 1), 0) = 0
        OR COALESCE(en.channel, 'real_estate') = ANY(p_preferred_channels)
      )
  ),
  ranked AS (
    SELECT
      b.*,
      ROW_NUMBER() OVER (
        PARTITION BY b.eff_channel
        ORDER BY
          b.is_region_matched DESC,
          b.tier_rank DESC,
          COALESCE(b.coverage_count, 1) DESC,
          COALESCE(b.completeness_score, 50) DESC,
          COALESCE(b.importance_score, 5) DESC,
          COALESCE(b.published_at, b.created_at) DESC
      ) AS ch_rn
    FROM base b
  )
  SELECT
    r.id,
    r.title,
    r.summary,
    r.content,
    r.source,
    r.url,
    r.sentiment,
    r.importance_score,
    r.regions,
    r.topic,
    r.eff_channel AS channel,
    r.published_at,
    r.created_at,
    r.event_cluster_id,
    r.coverage_count,
    r.source_tier,
    r.completeness_score,
    r.fact_card,
    r.is_region_matched AS region_matched,
    r.license_kind,
    r.fact_atoms,
    r.cluster_sources,
    r.is_competitor_pr
  FROM ranked r
  WHERE r.ch_rn <= GREATEST(3, LEAST(COALESCE(p_per_channel_limit, 12), 25))
  ORDER BY
    r.ch_rn ASC,
    r.is_region_matched DESC,
    r.tier_rank DESC,
    COALESCE(r.coverage_count, 1) DESC,
    COALESCE(r.importance_score, 5) DESC,
    COALESCE(r.published_at, r.created_at) DESC
  LIMIT GREATEST(10, LEAST(COALESCE(p_total_limit, 60), 150));
$$;

REVOKE ALL ON FUNCTION public.get_stratified_news_pool(int, text[], text[], text[], int, int, int) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.get_stratified_news_pool(int, text[], text[], text[], int, int, int)
  TO service_role, authenticated;

-- magazine_dispatch_logs.kind CHECK 제약 4주기(daily/weekly/monthly/special) + 레거시(flash) 확장
DO $$
DECLARE
  r record;
BEGIN
  IF to_regclass('public.magazine_dispatch_logs') IS NOT NULL THEN
    FOR r IN
      SELECT conname
      FROM pg_constraint
      WHERE conrelid = 'public.magazine_dispatch_logs'::regclass
        AND contype = 'c'
        AND pg_get_constraintdef(oid) LIKE '%kind%'
    LOOP
      EXECUTE format('ALTER TABLE public.magazine_dispatch_logs DROP CONSTRAINT IF EXISTS %I', r.conname);
    END LOOP;

    ALTER TABLE public.magazine_dispatch_logs
      ADD CONSTRAINT magazine_dispatch_logs_kind_check
      CHECK (kind IN ('daily', 'weekly', 'monthly', 'special', 'flash'));
  END IF;
END $$;

COMMIT;
