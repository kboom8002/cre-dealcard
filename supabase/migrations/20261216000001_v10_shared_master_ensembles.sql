-- CRE DealCard v10: Shared Master Ensemble Batch + 1-Second Real-Time Broker Customization
-- Idempotent migration (safe to re-run, wrapped in BEGIN/COMMIT).
-- Security: RLS enabled on all tables; service_role writes batches, authenticated brokers read 'verified' only.

BEGIN;

-- ── 1. 검증 완료 공용 이슈 원자 (Layer A) ─────────────────────────────────
CREATE TABLE IF NOT EXISTS public.newsletter_issue_atoms (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  cadence TEXT NOT NULL CHECK (cadence IN ('daily', 'weekly', 'monthly', 'special')),
  period_key TEXT NOT NULL,
  event_cluster_id TEXT NOT NULL,
  channel TEXT NOT NULL CHECK (
    channel IN ('real_estate', 'economy_finance', 'tax_wealth', 'culture_lifestyle', 'commercial_trend')
  ),
  memo_tone TEXT NOT NULL DEFAULT 'sky',
  regions TEXT[] NOT NULL DEFAULT '{}'::text[],
  license_kind TEXT NOT NULL DEFAULT 'publisher_link_only',
  sources JSONB NOT NULL DEFAULT '[]'::jsonb,
  claim_ir JSONB NOT NULL DEFAULT '{}'::jsonb,
  title TEXT NOT NULL,
  fact_line TEXT NOT NULL,
  action_variants JSONB NOT NULL DEFAULT '{}'::jsonb,
  ending_tags JSONB NOT NULL DEFAULT '{}'::jsonb,
  quality_status TEXT NOT NULL DEFAULT 'draft' CHECK (quality_status IN ('draft', 'verified', 'rejected')),
  invariant_summary JSONB NOT NULL DEFAULT '{}'::jsonb,
  source_published_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  CONSTRAINT uq_newsletter_issue_atoms_slot UNIQUE (cadence, period_key, event_cluster_id)
);

CREATE INDEX IF NOT EXISTS idx_nl_atoms_lookup
  ON public.newsletter_issue_atoms (cadence, period_key, quality_status, channel);
CREATE INDEX IF NOT EXISTS idx_nl_atoms_regions_gin
  ON public.newsletter_issue_atoms USING GIN (regions);

-- ── 2. 사전 조립·검증된 공용 마스터 앙상블 (Layer B) ─────────────────────────
CREATE TABLE IF NOT EXISTS public.newsletter_master_ensembles (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  cadence TEXT NOT NULL CHECK (cadence IN ('daily', 'weekly', 'monthly', 'special')),
  period_key TEXT NOT NULL,
  region_key TEXT NOT NULL,
  audience_role TEXT NOT NULL CHECK (audience_role IN ('buyer', 'owner')),
  tone_stance TEXT NOT NULL CHECK (tone_stance IN ('positive', 'neutral', 'negative')),
  headline TEXT NOT NULL,
  alternative_headlines TEXT[] NOT NULL DEFAULT '{}'::text[],
  briefing_bullets TEXT[] NOT NULL DEFAULT '{}'::text[],
  default_atom_ids UUID[] NOT NULL DEFAULT '{}'::uuid[],
  unit_issues_snapshot JSONB NOT NULL DEFAULT '[]'::jsonb,
  monthly_charts JSONB,
  monthly_dashboard JSONB,
  grounding_context TEXT NOT NULL DEFAULT '',
  quality_status TEXT NOT NULL DEFAULT 'draft' CHECK (quality_status IN ('draft', 'verified', 'rejected')),
  s0_violations INTEGER NOT NULL DEFAULT 0,
  s1_violations INTEGER NOT NULL DEFAULT 0,
  batch_run_id UUID,
  verified_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  CONSTRAINT uq_newsletter_master_ensembles_key
    UNIQUE (cadence, period_key, region_key, audience_role, tone_stance)
);

CREATE INDEX IF NOT EXISTS idx_nl_ensembles_active_lookup
  ON public.newsletter_master_ensembles (
    cadence,
    region_key,
    audience_role,
    tone_stance,
    quality_status,
    period_key DESC
  );

-- ── 3. 배치 실행 감사 로그 ───────────────────────────────────────────────────
CREATE TABLE IF NOT EXISTS public.newsletter_batch_runs (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  cadence TEXT NOT NULL CHECK (cadence IN ('daily', 'weekly', 'monthly', 'special')),
  period_key TEXT NOT NULL,
  status TEXT NOT NULL CHECK (status IN ('running', 'ok', 'partial', 'failed')),
  atoms_verified INTEGER NOT NULL DEFAULT 0,
  atoms_rejected INTEGER NOT NULL DEFAULT 0,
  ensembles_verified INTEGER NOT NULL DEFAULT 0,
  ensembles_rejected INTEGER NOT NULL DEFAULT 0,
  total_tokens INTEGER NOT NULL DEFAULT 0,
  duration_ms INTEGER NOT NULL DEFAULT 0,
  warnings TEXT[] NOT NULL DEFAULT '{}'::text[],
  started_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  finished_at TIMESTAMPTZ
);

-- ── 4. RLS 및 최소 권한 정책 ──────────────────────────────────────────────────
ALTER TABLE public.newsletter_issue_atoms ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.newsletter_master_ensembles ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.newsletter_batch_runs ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS nl_atoms_auth_read_verified ON public.newsletter_issue_atoms;
CREATE POLICY nl_atoms_auth_read_verified ON public.newsletter_issue_atoms
  FOR SELECT TO authenticated
  USING (quality_status = 'verified');

DROP POLICY IF EXISTS nl_ensembles_auth_read_verified ON public.newsletter_master_ensembles;
CREATE POLICY nl_ensembles_auth_read_verified ON public.newsletter_master_ensembles
  FOR SELECT TO authenticated
  USING (quality_status = 'verified');

-- ── 5. 최신 verified 앙상블 + 안전 폴백 조회 RPC ────────────────────────────
CREATE OR REPLACE FUNCTION public.get_verified_master_ensemble(
  p_cadence text,
  p_region_key text,
  p_audience_role text,
  p_tone_stance text,
  p_preferred_period_key text DEFAULT NULL
)
RETURNS SETOF public.newsletter_master_ensembles
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT e.*
  FROM public.newsletter_master_ensembles e
  WHERE e.cadence = p_cadence
    AND e.region_key IN (p_region_key, 'seoul_all')
    AND e.audience_role = p_audience_role
    AND e.tone_stance = p_tone_stance
    AND e.quality_status = 'verified'
  ORDER BY
    (e.region_key = p_region_key) DESC,
    (p_preferred_period_key IS NOT NULL AND e.period_key = p_preferred_period_key) DESC,
    e.period_key DESC,
    e.verified_at DESC NULLS LAST
  LIMIT 1;
$$;

REVOKE ALL ON FUNCTION public.get_verified_master_ensemble(text, text, text, text, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.get_verified_master_ensemble(text, text, text, text, text)
  TO service_role, authenticated;

COMMIT;
