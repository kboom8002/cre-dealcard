-- Collector & Cadence-Layered Data Architecture Overhaul (Phase 1~3)
-- Idempotent migration (safe to re-run, wrapped in BEGIN/COMMIT).
-- Security: all new tables enforce RLS with service_role-only access; RPC revokes PUBLIC/anon.

BEGIN;

-- ── 1. external_transactions 보강 (통건물 멱등 적재 + 해제/지분/신고시차 메타) ──
ALTER TABLE public.external_transactions
  ADD COLUMN IF NOT EXISTS sigungu_code TEXT,
  ADD COLUMN IF NOT EXISTS building_type TEXT,
  ADD COLUMN IF NOT EXISTS cdeal_type TEXT,
  ADD COLUMN IF NOT EXISTS share_dealing_type TEXT,
  ADD COLUMN IF NOT EXISTS is_provisional BOOLEAN NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS tx_fingerprint TEXT;

CREATE UNIQUE INDEX IF NOT EXISTS idx_external_transactions_tx_fingerprint
  ON public.external_transactions (tx_fingerprint)
  WHERE tx_fingerprint IS NOT NULL;

CREATE INDEX IF NOT EXISTS idx_external_transactions_sigungu_date
  ON public.external_transactions (sigungu_code, transaction_date DESC);

-- ── 2. get_monthly_regional_tx_stats RPC 보강 (지분 거래 및 계약 해제 완전 차단) ──
CREATE OR REPLACE FUNCTION public.get_monthly_regional_tx_stats(
  p_sigungu_codes text[] DEFAULT '{}'::text[],
  p_district_keywords text[] DEFAULT '{}'::text[],
  p_months int DEFAULT 6,
  p_anchor_ym text DEFAULT NULL
)
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_months int := GREATEST(1, LEAST(COALESCE(p_months, 6), 24));
  v_anchor_date date;
  v_result jsonb;
BEGIN
  IF p_anchor_ym IS NOT NULL AND p_anchor_ym ~ '^\d{4}-\d{2}$' THEN
    v_anchor_date := to_date(p_anchor_ym || '-01', 'YYYY-MM-DD');
  ELSE
    SELECT COALESCE(
      date_trunc('month', MAX(transaction_date))::date,
      date_trunc('month', CURRENT_DATE)::date
    )
    INTO v_anchor_date
    FROM public.external_transactions;
  END IF;

  WITH month_series AS (
    SELECT to_char((v_anchor_date - (gs * interval '1 month'))::date, 'YYYY-MM') AS ym
    FROM generate_series(0, v_months - 1) AS gs
  ),
  matched_tx AS (
    SELECT
      to_char(et.transaction_date, 'YYYY-MM') AS ym,
      et.transaction_price,
      NULLIF(et.building_area, 0) AS b_area,
      NULLIF(et.land_area, 0) AS l_area
    FROM public.external_transactions et
    WHERE et.transaction_price > 0
      AND et.transaction_date >= (v_anchor_date - ((v_months - 1) * interval '1 month'))::date
      AND et.transaction_date < (v_anchor_date + interval '1 month')::date
      AND COALESCE(et.usage_type, '') <> '집합'
      AND COALESCE(et.building_type, '') <> '집합'
      AND COALESCE(et.raw_data->>'buildingType', '') <> '집합'
      AND COALESCE(et.cdeal_type, '') <> 'O'
      AND COALESCE(et.raw_data->>'cdeal_type', '') <> 'O'
      AND COALESCE(et.share_dealing_type, '') <> '지분'
      AND COALESCE(et.raw_data->>'shareDealingType', '') <> '지분'
      AND (
        (
          COALESCE(array_length(p_district_keywords, 1), 0) = 0
          AND COALESCE(array_length(p_sigungu_codes, 1), 0) = 0
        )
        OR EXISTS (
          SELECT 1
          FROM unnest(COALESCE(p_district_keywords, '{}'::text[])) AS kw
          WHERE kw <> ''
            AND (
              COALESCE(et.district, '') LIKE '%' || kw || '%'
              OR COALESCE(et.dong, '') LIKE '%' || kw || '%'
              OR COALESCE(et.address, '') LIKE '%' || kw || '%'
            )
        )
        OR EXISTS (
          SELECT 1
          FROM unnest(COALESCE(p_sigungu_codes, '{}'::text[])) AS sc
          WHERE sc <> ''
            AND (
              COALESCE(et.sigungu_code, '') = sc
              OR COALESCE(et.district, '') = sc
              OR COALESCE(et.raw_data->>'sigunguCode', '') = sc
            )
        )
      )
  ),
  monthly_agg AS (
    SELECT
      m.ym,
      COUNT(t.ym)::int AS tx_count,
      COUNT(t.b_area)::int AS gfa_sample_count,
      COUNT(t.l_area)::int AS land_sample_count,
      CASE
        WHEN COUNT(t.b_area) >= 3 THEN
          ROUND(
            (PERCENTILE_CONT(0.5) WITHIN GROUP (
              ORDER BY (t.transaction_price::numeric / (t.b_area * 0.3025)) / 10000.0
            ))
          )::bigint
        ELSE NULL
      END AS gfa_median_manwon,
      CASE
        WHEN COUNT(t.l_area) >= 3 THEN
          ROUND(
            (PERCENTILE_CONT(0.5) WITHIN GROUP (
              ORDER BY (t.transaction_price::numeric / (t.l_area * 0.3025)) / 10000.0
            ))
          )::bigint
        ELSE NULL
      END AS land_median_manwon
    FROM month_series m
    LEFT JOIN matched_tx t ON t.ym = m.ym
    GROUP BY m.ym
  )
  SELECT COALESCE(
    jsonb_agg(
      jsonb_build_object(
        'ym', ma.ym,
        'tx_count', ma.tx_count,
        'gfa_sample_count', ma.gfa_sample_count,
        'land_sample_count', ma.land_sample_count,
        'gfa_median_manwon', ma.gfa_median_manwon,
        'land_median_manwon', ma.land_median_manwon
      )
      ORDER BY ma.ym DESC
    ),
    '[]'::jsonb
  )
  INTO v_result
  FROM monthly_agg ma;

  RETURN v_result;
END;
$$;

REVOKE ALL ON FUNCTION public.get_monthly_regional_tx_stats(text[], text[], int, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.get_monthly_regional_tx_stats(text[], text[], int, text)
  TO service_role, authenticated;

-- ── 3. external_news 입수 품질·사건 클러스터·팩트카드 스키마 보강 ──
ALTER TABLE public.external_news
  ADD COLUMN IF NOT EXISTS is_truncated_title BOOLEAN NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS event_cluster_id TEXT,
  ADD COLUMN IF NOT EXISTS coverage_count INTEGER NOT NULL DEFAULT 1,
  ADD COLUMN IF NOT EXISTS source_tier TEXT NOT NULL DEFAULT 'media_meta',
  ADD COLUMN IF NOT EXISTS completeness_score INTEGER NOT NULL DEFAULT 50,
  ADD COLUMN IF NOT EXISTS channel TEXT,
  ADD COLUMN IF NOT EXISTS fact_card JSONB DEFAULT '{}'::jsonb;

-- 기존 과거 행 중 절단 제목 태깅 및 NULL published_at 안전 백필
UPDATE public.external_news
SET is_truncated_title = true
WHERE is_truncated_title = false
  AND title ~ '(\.\.\.|…)\s*$';

UPDATE public.external_news
SET published_at = created_at
WHERE published_at IS NULL
  AND created_at IS NOT NULL;

CREATE INDEX IF NOT EXISTS idx_external_news_quality_pub
  ON public.external_news (is_truncated_title, completeness_score DESC, published_at DESC NULLS LAST);

CREATE INDEX IF NOT EXISTS idx_external_news_channel_pub
  ON public.external_news (channel, published_at DESC NULLS LAST);

CREATE INDEX IF NOT EXISTS idx_external_news_event_cluster
  ON public.external_news (event_cluster_id)
  WHERE event_cluster_id IS NOT NULL;

CREATE INDEX IF NOT EXISTS idx_external_news_regions_gin
  ON public.external_news USING GIN (regions);

-- ── 4. 공공 거시·임대·상권 영속 시계열 (BOK ECOS / R-ONE / SEMAS) ──
CREATE TABLE IF NOT EXISTS public.market_macro_series (
  id              UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  provider        TEXT NOT NULL,
  series_code     TEXT NOT NULL,
  region_key      TEXT NOT NULL DEFAULT 'national',
  period_type     TEXT NOT NULL CHECK (period_type IN ('D', 'M', 'Q', 'Y')),
  period_label    TEXT NOT NULL,
  value           NUMERIC(12,4) NOT NULL,
  unit            TEXT NOT NULL DEFAULT '%',
  is_provisional  BOOLEAN NOT NULL DEFAULT false,
  source_citation TEXT NOT NULL,
  raw_meta        JSONB NOT NULL DEFAULT '{}'::jsonb,
  fetched_at      TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (provider, series_code, region_key, period_label)
);

CREATE INDEX IF NOT EXISTS idx_market_macro_series_lookup
  ON public.market_macro_series (provider, series_code, region_key, period_label DESC);

ALTER TABLE public.market_macro_series ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "market_macro_series_service_only" ON public.market_macro_series;
CREATE POLICY "market_macro_series_service_only"
  ON public.market_macro_series
  FOR ALL
  TO service_role
  USING (true)
  WITH CHECK (true);

-- ── 5. 주간 시장 결산 테이블 (weekly_market_digests) ──
CREATE TABLE IF NOT EXISTS public.weekly_market_digests (
  id                  UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  week_label          TEXT NOT NULL,
  region_key          TEXT NOT NULL DEFAULT 'seoul_all',
  window_start        DATE NOT NULL,
  window_end          DATE NOT NULL,
  top_events          JSONB NOT NULL DEFAULT '[]'::jsonb,
  tx_summary          JSONB NOT NULL DEFAULT '{}'::jsonb,
  research_highlights JSONB NOT NULL DEFAULT '[]'::jsonb,
  auction_summary     JSONB NOT NULL DEFAULT '[]'::jsonb,
  coverage_stats      JSONB NOT NULL DEFAULT '{}'::jsonb,
  created_at          TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at          TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (week_label, region_key)
);

CREATE INDEX IF NOT EXISTS idx_weekly_market_digests_lookup
  ON public.weekly_market_digests (region_key, week_label DESC);

ALTER TABLE public.weekly_market_digests ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "weekly_market_digests_service_only" ON public.weekly_market_digests;
CREATE POLICY "weekly_market_digests_service_only"
  ON public.weekly_market_digests
  FOR ALL
  TO service_role
  USING (true)
  WITH CHECK (true);

-- ── 6. 월간 시장 스냅샷 테이블 (monthly_market_snapshots) ──
CREATE TABLE IF NOT EXISTS public.monthly_market_snapshots (
  id                  UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  ym                  TEXT NOT NULL,
  region_key          TEXT NOT NULL DEFAULT 'seoul_all',
  is_provisional      BOOLEAN NOT NULL DEFAULT true,
  tx_series           JSONB NOT NULL DEFAULT '[]'::jsonb,
  macro_series        JSONB NOT NULL DEFAULT '[]'::jsonb,
  rental_series       JSONB NOT NULL DEFAULT '[]'::jsonb,
  top_events          JSONB NOT NULL DEFAULT '[]'::jsonb,
  research_highlights JSONB NOT NULL DEFAULT '[]'::jsonb,
  source_citations    JSONB NOT NULL DEFAULT '[]'::jsonb,
  created_at          TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at          TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (ym, region_key)
);

CREATE INDEX IF NOT EXISTS idx_monthly_market_snapshots_lookup
  ON public.monthly_market_snapshots (region_key, ym DESC);

ALTER TABLE public.monthly_market_snapshots ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "monthly_market_snapshots_service_only" ON public.monthly_market_snapshots;
CREATE POLICY "monthly_market_snapshots_service_only"
  ON public.monthly_market_snapshots
  FOR ALL
  TO service_role
  USING (true)
  WITH CHECK (true);

-- ── 7. 수집기 자가 진단 로그 (collector_health_logs) ──
CREATE TABLE IF NOT EXISTS public.collector_health_logs (
  id             UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  collector_name TEXT NOT NULL,
  status         TEXT NOT NULL CHECK (status IN ('ok', 'warn', 'error')),
  metrics        JSONB NOT NULL DEFAULT '{}'::jsonb,
  warnings       TEXT[] NOT NULL DEFAULT '{}'::text[],
  duration_ms    INTEGER NOT NULL DEFAULT 0,
  ran_at         TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_collector_health_logs_recent
  ON public.collector_health_logs (collector_name, ran_at DESC);

ALTER TABLE public.collector_health_logs ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "collector_health_logs_service_only" ON public.collector_health_logs;
CREATE POLICY "collector_health_logs_service_only"
  ON public.collector_health_logs
  FOR ALL
  TO service_role
  USING (true)
  WITH CHECK (true);

-- ── 8. 계층화 뉴스 풀 조회 RPC (get_stratified_news_pool) ──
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
  region_matched boolean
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
      (
        COALESCE(array_length(p_preferred_regions, 1), 0) > 0
        AND en.regions && p_preferred_regions
      ) AS is_region_matched,
      CASE en.source_tier
        WHEN 'official_kogl1' THEN 3
        WHEN 'research_house' THEN 2
        ELSE 1
      END AS tier_rank
    FROM public.external_news en
    WHERE COALESCE(en.is_truncated_title, false) = false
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
    r.is_region_matched AS region_matched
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
