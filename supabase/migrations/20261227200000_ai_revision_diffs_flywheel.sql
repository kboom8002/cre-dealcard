-- ============================================================================
-- Migration: 20261227200000_ai_revision_diffs_flywheel.sql
-- Purpose:   Human-in-the-Loop Evolutionary Flywheel Ledger (Phase 1~3)
--            Stores PII-scrubbed (AI Baseline -> Broker Edited / Verified)
--            slot-level revision diffs and < 80% confidence calibration signals
--            across Newsletter, DealCard, and Proposal (IM).
-- ============================================================================

create table if not exists public.ai_revision_diffs (
  id uuid primary key default gen_random_uuid(),
  broker_user_id uuid not null references auth.users(id) on delete cascade,
  surface text not null check (surface in ('newsletter', 'dealcard', 'im')),
  entity_id text not null check (char_length(entity_id) between 1 and 128),
  slot_key text not null check (char_length(slot_key) between 1 and 128),
  cadence_or_posture text check (cadence_or_posture is null or char_length(cadence_or_posture) <= 40),
  region_key text check (region_key is null or char_length(region_key) <= 64),
  confidence_pct smallint not null default 90 check (confidence_pct between 0 and 100),
  confidence_reasons text[] not null default '{}',
  edit_kind text not null check (
    edit_kind in (
      'number_fix',
      'headline_hook',
      'tone_polish',
      'fact_addition',
      'deletion',
      'verified_without_edit'
    )
  ),
  feedback_tag text check (
    feedback_tag is null or feedback_tag in ('fact_mismatch', 'awkward_tone', 'good_as_is')
  ),
  before_text_scrubbed text not null,
  after_text_scrubbed text not null,
  char_delta integer not null default 0,
  edit_distance_ratio numeric(5, 4) not null default 0 check (edit_distance_ratio between 0 and 1),
  edit_origin text not null default 'form_save' check (
    edit_origin in ('inline_preview', 'form_save', 'publish', 'confidence_ack')
  ),
  prompt_or_engine_version text check (
    prompt_or_engine_version is null or char_length(prompt_or_engine_version) <= 64
  ),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint ai_revision_diffs_unique_slot_origin
    unique (broker_user_id, surface, entity_id, slot_key, edit_origin)
);

-- Indexes for RLS ownership lookup, evolutionary digest clustering, and < 80% calibration
create index if not exists idx_ai_revision_diffs_broker_created
  on public.ai_revision_diffs (broker_user_id, created_at desc);

create index if not exists idx_ai_revision_diffs_surface_kind_created
  on public.ai_revision_diffs (surface, edit_kind, created_at desc);

create index if not exists idx_ai_revision_diffs_low_confidence
  on public.ai_revision_diffs (surface, confidence_pct, edit_kind)
  where confidence_pct < 80;

-- Enable Row Level Security (Supabase security-rls-basics & security-rls-performance)
alter table public.ai_revision_diffs enable row level security;

grant select, insert, update on public.ai_revision_diffs to authenticated;
grant all on public.ai_revision_diffs to service_role;

drop policy if exists ai_revision_diffs_select_own on public.ai_revision_diffs;
create policy ai_revision_diffs_select_own
  on public.ai_revision_diffs
  for select
  to authenticated
  using ((select auth.uid()) = broker_user_id);

drop policy if exists ai_revision_diffs_insert_own on public.ai_revision_diffs;
create policy ai_revision_diffs_insert_own
  on public.ai_revision_diffs
  for insert
  to authenticated
  with check ((select auth.uid()) = broker_user_id);

drop policy if exists ai_revision_diffs_update_own on public.ai_revision_diffs;
create policy ai_revision_diffs_update_own
  on public.ai_revision_diffs
  for update
  to authenticated
  using ((select auth.uid()) = broker_user_id)
  with check ((select auth.uid()) = broker_user_id);
