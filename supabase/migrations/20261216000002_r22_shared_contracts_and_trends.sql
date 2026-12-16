-- CRE DealCard R2.2: Shared Source->Snapshot->Fact->Editorial->Approval->Dispatch Ledger & Market Trends
-- LOCAL ADDITIVE MIGRATION ONLY (NOT pushed to production DB in this task).
-- Idempotent, wrapped in BEGIN/COMMIT, RLS enabled on all tables.

BEGIN;

-- ── 1. 원천 관측 & 사건 수정판 원장 (P02) ─────────────────────────────────────
CREATE TABLE IF NOT EXISTS public.newsletter_source_observations (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  source_id TEXT NOT NULL,
  native_id TEXT NOT NULL,
  revision INTEGER NOT NULL DEFAULT 1,
  license_kind TEXT NOT NULL,
  allowed_purposes TEXT[] NOT NULL DEFAULT '{}'::text[],
  observed_period TEXT,
  published_at TIMESTAMPTZ,
  revised_at TIMESTAMPTZ,
  collected_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  content_digest TEXT NOT NULL,
  meta JSONB NOT NULL DEFAULT '{}'::jsonb,
  status TEXT NOT NULL DEFAULT 'collecting'
    CHECK (status IN ('collecting', 'staged', 'checked', 'active', 'superseded', 'revoked')),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  CONSTRAINT uq_nl_source_observation UNIQUE (source_id, native_id, revision)
);

CREATE TABLE IF NOT EXISTS public.newsletter_event_revisions (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  event_cluster_id TEXT NOT NULL,
  revision INTEGER NOT NULL DEFAULT 1,
  event_stage TEXT NOT NULL DEFAULT 'reported',
  scope_version TEXT NOT NULL DEFAULT 'v1',
  observed_period TEXT,
  published_at TIMESTAMPTZ,
  revised_at TIMESTAMPTZ,
  source_observation_ids UUID[] NOT NULL DEFAULT '{}'::uuid[],
  status TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'superseded', 'revoked')),
  payload JSONB NOT NULL DEFAULT '{}'::jsonb,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  CONSTRAINT uq_nl_event_revision UNIQUE (event_cluster_id, revision)
);

-- ── 2. 시장동향 공용 분석 판본 (P04 / P07) ────────────────────────────────────
CREATE TABLE IF NOT EXISTS public.trend_analysis_revisions (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  analysis_id TEXT NOT NULL,
  revision INTEGER NOT NULL DEFAULT 1,
  contract_version TEXT NOT NULL DEFAULT 'p1.tx.v1',
  analysis_kind TEXT NOT NULL,
  region_key TEXT NOT NULL,
  scope_version TEXT NOT NULL DEFAULT 'r22.1',
  population TEXT NOT NULL DEFAULT 'whole_ge5',
  as_of TIMESTAMPTZ NOT NULL,
  review_after TIMESTAMPTZ NOT NULL,
  input_digest TEXT NOT NULL,
  sample_count INTEGER NOT NULL DEFAULT 0,
  is_provisional BOOLEAN NOT NULL DEFAULT false,
  state TEXT NOT NULL CHECK (state IN ('candidate', 'verified', 'withheld', 'superseded')),
  reason_codes TEXT[] NOT NULL DEFAULT '{}'::text[],
  payload JSONB NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  CONSTRAINT uq_trend_analysis_rev UNIQUE (analysis_id, revision)
);

-- ── 3. 공용 원자·마스터 불변 판본 & 활성 포인터 (P04 / P09) ───────────────────
CREATE TABLE IF NOT EXISTS public.newsletter_issue_atom_revisions (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  atom_key TEXT NOT NULL,
  atom_revision INTEGER NOT NULL DEFAULT 1,
  cycle_id TEXT NOT NULL,
  cadence TEXT NOT NULL CHECK (cadence IN ('daily', 'weekly', 'monthly', 'special')),
  period_key TEXT NOT NULL,
  event_cluster_id TEXT NOT NULL,
  event_revision INTEGER NOT NULL DEFAULT 1,
  channel TEXT NOT NULL,
  regions TEXT[] NOT NULL DEFAULT '{}'::text[],
  license_kind TEXT NOT NULL,
  source_digest TEXT NOT NULL,
  fact_line TEXT NOT NULL,
  fact_line_sha256 TEXT NOT NULL,
  action_variants JSONB NOT NULL DEFAULT '{}'::jsonb,
  claim_ids TEXT[] NOT NULL DEFAULT '{}'::text[],
  critic_status TEXT NOT NULL DEFAULT 'pending',
  quality_status TEXT NOT NULL CHECK (quality_status IN ('candidate', 'verified', 'withheld', 'rejected', 'superseded')),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  CONSTRAINT uq_nl_atom_rev UNIQUE (atom_key, atom_revision)
);

CREATE TABLE IF NOT EXISTS public.newsletter_master_revisions (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  master_key TEXT NOT NULL,
  master_revision INTEGER NOT NULL DEFAULT 1,
  cycle_id TEXT NOT NULL,
  cadence TEXT NOT NULL CHECK (cadence IN ('daily', 'weekly', 'monthly', 'special')),
  period_key TEXT NOT NULL,
  region_key TEXT NOT NULL,
  audience_role TEXT NOT NULL CHECK (audience_role IN ('buyer', 'owner')),
  tone_stance TEXT NOT NULL CHECK (tone_stance IN ('positive', 'neutral', 'negative')),
  format TEXT NOT NULL DEFAULT 'standard' CHECK (format IN ('standard', 'simple')),
  policy_version TEXT NOT NULL DEFAULT 'r22.1',
  atom_revisions JSONB NOT NULL DEFAULT '[]'::jsonb,
  charts_snapshot JSONB NOT NULL DEFAULT '[]'::jsonb,
  snapshot_payload JSONB NOT NULL DEFAULT '{}'::jsonb,
  critic_summary JSONB NOT NULL DEFAULT '{}'::jsonb,
  quality_status TEXT NOT NULL CHECK (quality_status IN ('candidate', 'verified', 'withheld', 'rejected', 'superseded')),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  CONSTRAINT uq_nl_master_rev UNIQUE (master_key, master_revision)
);

CREATE TABLE IF NOT EXISTS public.newsletter_active_masters (
  cadence TEXT NOT NULL CHECK (cadence IN ('daily', 'weekly', 'monthly', 'special')),
  period_key TEXT NOT NULL,
  region_key TEXT NOT NULL,
  audience_role TEXT NOT NULL CHECK (audience_role IN ('buyer', 'owner')),
  tone_stance TEXT NOT NULL CHECK (tone_stance IN ('positive', 'neutral', 'negative')),
  format TEXT NOT NULL DEFAULT 'standard' CHECK (format IN ('standard', 'simple')),
  policy_version TEXT NOT NULL DEFAULT 'r22.1',
  active_master_revision_id UUID REFERENCES public.newsletter_master_revisions(id) ON DELETE RESTRICT,
  previous_master_revision_id UUID REFERENCES public.newsletter_master_revisions(id) ON DELETE SET NULL,
  cycle_id TEXT NOT NULL,
  activated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  PRIMARY KEY (cadence, period_key, region_key, audience_role, tone_stance, format, policy_version)
);

-- ── 4. 중개인 초안 근거, 승인판 & 발송 바인딩 (P08) ───────────────────────────
CREATE TABLE IF NOT EXISTS public.newsletter_edition_evidence (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  broker_user_id UUID NOT NULL,
  edition_id UUID NOT NULL,
  draft_version INTEGER NOT NULL,
  stable_slot_id TEXT NOT NULL,
  claim_ids TEXT[] NOT NULL DEFAULT '{}'::text[],
  analysis_id TEXT,
  analysis_revision INTEGER,
  atom_revision INTEGER,
  chart_digest TEXT,
  visible_copy_sha256 TEXT NOT NULL,
  fact_line_sha256 TEXT,
  manual_edited BOOLEAN NOT NULL DEFAULT false,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  CONSTRAINT uq_nl_edition_evidence UNIQUE (broker_user_id, edition_id, draft_version, stable_slot_id)
);

CREATE TABLE IF NOT EXISTS public.newsletter_approved_revisions (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  broker_user_id UUID NOT NULL,
  edition_id UUID NOT NULL,
  approval_version INTEGER NOT NULL,
  draft_version INTEGER NOT NULL,
  evidence_digest TEXT NOT NULL,
  template_version TEXT NOT NULL,
  audience_hash TEXT NOT NULL,
  public_projection JSONB NOT NULL,
  surface_digests JSONB NOT NULL DEFAULT '{}'::jsonb,
  status TEXT NOT NULL DEFAULT 'approved' CHECK (status IN ('approved', 'published', 'superseded', 'held')),
  approved_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  CONSTRAINT uq_nl_approved_rev UNIQUE (edition_id, approval_version)
);

CREATE TABLE IF NOT EXISTS public.newsletter_dispatch_bindings (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  broker_user_id UUID NOT NULL,
  edition_id UUID NOT NULL,
  approval_version INTEGER NOT NULL,
  binding_digest TEXT NOT NULL,
  audience_hash TEXT NOT NULL,
  approved_subscriber_ids UUID[] NOT NULL DEFAULT '{}'::uuid[],
  channel TEXT NOT NULL,
  schedule_at TIMESTAMPTZ,
  idempotency_key TEXT NOT NULL UNIQUE,
  status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'queued', 'sent', 'cancelled', 'held')),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- ── 5. 중개인 시장동향 별표 & 작업 인계 contextId (P07) ───────────────────────
CREATE TABLE IF NOT EXISTS public.broker_trend_bookmarks (
  broker_user_id UUID NOT NULL,
  analysis_id TEXT NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  PRIMARY KEY (broker_user_id, analysis_id)
);

CREATE TABLE IF NOT EXISTS public.broker_trend_handoffs (
  context_id TEXT PRIMARY KEY,
  broker_user_id UUID NOT NULL,
  source_workspace TEXT NOT NULL CHECK (source_workspace IN ('home', 'magazine', 'dealcards', 'im', 'inbox', 'trends')),
  return_path TEXT NOT NULL,
  edition_id TEXT,
  building_id TEXT,
  draft_version INTEGER,
  stable_slot_id TEXT,
  state_snapshot JSONB NOT NULL DEFAULT '{}'::jsonb,
  applied_requests JSONB NOT NULL DEFAULT '{}'::jsonb,
  expires_at TIMESTAMPTZ NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- ── 6. RLS 정책 ───────────────────────────────────────────────────────────────
ALTER TABLE public.newsletter_source_observations ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.newsletter_event_revisions ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.trend_analysis_revisions ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.newsletter_issue_atom_revisions ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.newsletter_master_revisions ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.newsletter_active_masters ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.newsletter_edition_evidence ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.newsletter_approved_revisions ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.newsletter_dispatch_bindings ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.broker_trend_bookmarks ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.broker_trend_handoffs ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS trend_analysis_auth_read ON public.trend_analysis_revisions;
CREATE POLICY trend_analysis_auth_read ON public.trend_analysis_revisions
  FOR SELECT TO authenticated
  USING (state IN ('verified', 'withheld', 'superseded'));

DROP POLICY IF EXISTS nl_atom_rev_auth_read ON public.newsletter_issue_atom_revisions;
CREATE POLICY nl_atom_rev_auth_read ON public.newsletter_issue_atom_revisions
  FOR SELECT TO authenticated
  USING (quality_status = 'verified');

DROP POLICY IF EXISTS nl_master_rev_auth_read ON public.newsletter_master_revisions;
CREATE POLICY nl_master_rev_auth_read ON public.newsletter_master_revisions
  FOR SELECT TO authenticated
  USING (quality_status = 'verified');

DROP POLICY IF EXISTS nl_active_masters_auth_read ON public.newsletter_active_masters;
CREATE POLICY nl_active_masters_auth_read ON public.newsletter_active_masters
  FOR SELECT TO authenticated
  USING (true);

DROP POLICY IF EXISTS nl_edition_evidence_owner ON public.newsletter_edition_evidence;
CREATE POLICY nl_edition_evidence_owner ON public.newsletter_edition_evidence
  FOR ALL TO authenticated
  USING (broker_user_id = auth.uid())
  WITH CHECK (broker_user_id = auth.uid());

DROP POLICY IF EXISTS nl_approved_rev_owner ON public.newsletter_approved_revisions;
CREATE POLICY nl_approved_rev_owner ON public.newsletter_approved_revisions
  FOR ALL TO authenticated
  USING (broker_user_id = auth.uid())
  WITH CHECK (broker_user_id = auth.uid());

DROP POLICY IF EXISTS nl_dispatch_binding_owner ON public.newsletter_dispatch_bindings;
CREATE POLICY nl_dispatch_binding_owner ON public.newsletter_dispatch_bindings
  FOR ALL TO authenticated
  USING (broker_user_id = auth.uid())
  WITH CHECK (broker_user_id = auth.uid());

DROP POLICY IF EXISTS broker_trend_bookmarks_owner ON public.broker_trend_bookmarks;
CREATE POLICY broker_trend_bookmarks_owner ON public.broker_trend_bookmarks
  FOR ALL TO authenticated
  USING (broker_user_id = auth.uid())
  WITH CHECK (broker_user_id = auth.uid());

DROP POLICY IF EXISTS broker_trend_handoffs_owner ON public.broker_trend_handoffs;
CREATE POLICY broker_trend_handoffs_owner ON public.broker_trend_handoffs
  FOR ALL TO authenticated
  USING (broker_user_id = auth.uid())
  WITH CHECK (broker_user_id = auth.uid());

-- ── 7. 엄격한 기간 일치 + 활성 마스터 조회 RPC ───────────────────────────────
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
    AND (p_preferred_period_key IS NULL OR e.period_key = p_preferred_period_key)
  ORDER BY
    (e.region_key = p_region_key) DESC,
    e.period_key DESC,
    e.verified_at DESC NULLS LAST
  LIMIT 1;
$$;

REVOKE ALL ON FUNCTION public.get_verified_master_ensemble(text, text, text, text, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.get_verified_master_ensemble(text, text, text, text, text)
  TO service_role, authenticated;

COMMIT;
