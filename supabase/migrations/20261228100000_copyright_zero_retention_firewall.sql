-- V-CR-02: Copyright Zero-Retention Firewall on public.external_news
-- 1) Ensures official DART / Onbid / KOGL-1 government notice rows carry `gov_notice_fact`.
-- 2) Permanently clears full-text `content` on all non-official (`publisher_link_only`, `kogl_type4_restricted`) rows.
-- 3) Purges ephemeral API `summary` snippets older than 14 days on `publisher_link_only` rows (preserving bibliographic link + non-copyrightable `fact_atoms`).
-- 4) Enforces DB-level CHECK constraint preventing any future non-official full-text storage.

BEGIN;

-- 1. Backfill official statutory/KOGL-1 domains (`dart.fss.or.kr`, `onbid.co.kr`, `.go.kr`, `bok.or.kr`, `reb.or.kr`, `korea.kr`)
UPDATE public.external_news
SET license_kind = 'gov_notice_fact'
WHERE license_kind = 'publisher_link_only'
  AND (
    source_tier = 'official_kogl1'
    OR COALESCE(url, '') ~* '(?:^|//|.)(?:go\.kr|korea\.kr|bok\.or\.kr|reb\.or\.kr|dart\.fss\.or\.kr|onbid\.co\.kr)(?:/|$|#)'
    OR COALESCE(source, '') ~ '서울시|서울특별시|국토교통부|국토부|기획재정부|기재부|국세청|금융위원회|금융위|금융감독원|전자공시\(DART\)|한국은행|한국부동산원|정책브리핑|세움터|온비드'
  );

-- 2. Zero Full-Text Retention: clear `content` on all commercial / restricted rows
UPDATE public.external_news
SET content = NULL
WHERE COALESCE(license_kind, 'publisher_link_only') NOT IN (
  'gov_notice_fact',
  'public_stat_open',
  'publisher_contracted'
)
  AND content IS NOT NULL;

-- 3. Ephemeral Snippet Hygiene (14-day TTL on `publisher_link_only` raw API summaries)
UPDATE public.external_news
SET summary = NULL
WHERE COALESCE(license_kind, 'publisher_link_only') = 'publisher_link_only'
  AND COALESCE(published_at, created_at) < (now() - interval '14 days')
  AND summary IS NOT NULL;

-- 4. Hard DB CHECK constraint blocking future commercial full-text writes
DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1
    FROM pg_constraint
    WHERE conname = 'external_news_no_commercial_fulltext_check'
  ) THEN
    ALTER TABLE public.external_news
      ADD CONSTRAINT external_news_no_commercial_fulltext_check
      CHECK (
        content IS NULL
        OR license_kind IN ('gov_notice_fact', 'public_stat_open', 'publisher_contracted')
      );
  END IF;
END $$;

COMMIT;
