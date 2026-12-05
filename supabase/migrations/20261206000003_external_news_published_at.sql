-- W1: external_news 원문 발행 시각 보존 및 최신 기사 조회 인덱스 추가
ALTER TABLE public.external_news
  ADD COLUMN IF NOT EXISTS published_at TIMESTAMPTZ;

CREATE INDEX IF NOT EXISTS idx_external_news_published_at
  ON public.external_news (published_at DESC NULLS LAST);
