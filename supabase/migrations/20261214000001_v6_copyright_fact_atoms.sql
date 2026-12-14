-- v6 Copyright-Safe Fact-Atom Firewall & Multi-Source Cluster Schema
-- Idempotent migration (safe to re-run, wrapped in BEGIN/COMMIT).
-- Security: preserves service_role-only RLS and strict RPC EXECUTE grants.

BEGIN;

-- ── 1. external_news 저작권 권원 · Fact-Atom · 교차보도 출처 · 경쟁사 PR 격리 컬럼 추가 ──
ALTER TABLE public.external_news
  ADD COLUMN IF NOT EXISTS license_kind TEXT NOT NULL DEFAULT 'publisher_link_only',
  ADD COLUMN IF NOT EXISTS fact_atoms JSONB NOT NULL DEFAULT '{}'::jsonb,
  ADD COLUMN IF NOT EXISTS cluster_sources JSONB NOT NULL DEFAULT '[]'::jsonb,
  ADD COLUMN IF NOT EXISTS is_competitor_pr BOOLEAN NOT NULL DEFAULT false;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1
    FROM pg_constraint
    WHERE conname = 'external_news_license_kind_check'
  ) THEN
    ALTER TABLE public.external_news
      ADD CONSTRAINT external_news_license_kind_check
      CHECK (
        license_kind IN (
          'public_stat_open',
          'gov_notice_fact',
          'kogl_type4_restricted',
          'publisher_contracted',
          'publisher_link_only'
        )
      );
  END IF;
END $$;

-- ── 2. 기존 행 권원·경쟁사 PR·단일 출처 배열 안전 백필 ──
UPDATE public.external_news
SET license_kind = 'gov_notice_fact'
WHERE license_kind = 'publisher_link_only'
  AND (
    source_tier = 'official_kogl1'
    OR COALESCE(url, '') ~* '(\.go\.kr|bok\.or\.kr|reb\.or\.kr|korea\.kr)(/|$)'
    OR COALESCE(source, '') ~ '서울시|국토교통부|국토부|기획재정부|기재부|국세청|금융위원회|금융위|한국은행|한국부동산원|정책브리핑'
  );

UPDATE public.external_news
SET license_kind = 'kogl_type4_restricted'
WHERE COALESCE(summary, '') ~* '(KOGL[- ]?4|공공누리\s*제?4유형)'
   OR COALESCE(content, '') ~* '(KOGL[- ]?4|공공누리\s*제?4유형)';

UPDATE public.external_news
SET is_competitor_pr = true
WHERE is_competitor_pr = false
  AND (
    (
      COALESCE(title, '') || ' ' || COALESCE(summary, '')
    ) ~* '(쿠시먼|CBRE|JLL|세빌스|컬리어스|젠스타메이트|알스퀘어|에스원|에이비엔)'
    AND (
      COALESCE(title, '') || ' ' || COALESCE(summary, '')
    ) ~ '(PM을\s*(?:총괄|맡)|프로젝트\s*매니지먼트|조성\s*비용[^.\n]{0,20}절감|예산\s*대비\s*\d+%[^.\n]{0,16}절감|자문을\s*제공합니다|전속\s*(?:매각|임대)\s*자문|수주\s*성공|관리\s*계약\s*체결)'
  );

UPDATE public.external_news
SET cluster_sources = jsonb_build_array(
  jsonb_build_object(
    'source', COALESCE(source, '언론 보도'),
    'url', COALESCE(url, ''),
    'publishedAt', COALESCE(published_at, created_at),
    'licenseKind', license_kind
  )
)
WHERE cluster_sources = '[]'::jsonb
  AND COALESCE(url, '') <> '';

CREATE INDEX IF NOT EXISTS idx_external_news_license_pr
  ON public.external_news (license_kind, is_competitor_pr, published_at DESC NULLS LAST);

-- ── 3. get_stratified_news_pool RPC v6 업그레이드 (권원·Fact-Atom·교차출처 반환 + 경쟁사 PR·KOGL-4 차단) ──
DROP FUNCTION IF EXISTS public.get_stratified_news_pool(int, text[], text[], text[], int, int, int);

CREATE FUNCTION public.get_stratified_news_pool(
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

COMMIT;
