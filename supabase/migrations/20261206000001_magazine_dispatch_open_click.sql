-- Phase 0 ~ Phase 1 Newsletter Commercialization Additive Schema Migration
-- Safe & idempotent: nullable / default columns only, zero breaking changes to existing queries.

-- 1. WP-P0-3: Resend Svix webhook delivery / open / click tracking on magazine_dispatch_logs
ALTER TABLE IF EXISTS public.magazine_dispatch_logs
  ADD COLUMN IF NOT EXISTS delivered_at timestamptz,
  ADD COLUMN IF NOT EXISTS opened_at timestamptz,
  ADD COLUMN IF NOT EXISTS clicked_at timestamptz,
  ADD COLUMN IF NOT EXISTS open_count integer NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS click_count integer NOT NULL DEFAULT 0;

CREATE INDEX IF NOT EXISTS idx_magazine_dispatch_logs_provider_msg_id
  ON public.magazine_dispatch_logs (provider_msg_id)
  WHERE provider_msg_id IS NOT NULL;

-- 2. WP-P1-4: Broker BYOD editorial style DNA memory on magazine_settings
ALTER TABLE IF EXISTS public.magazine_settings
  ADD COLUMN IF NOT EXISTS style_profile jsonb NOT NULL DEFAULT '{}'::jsonb;
