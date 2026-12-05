-- WP-M7 (M7.2): Add offline_inquiry_count for senior offline phone/Kakao meaningful replies
ALTER TABLE public.magazine_editions
  ADD COLUMN IF NOT EXISTS offline_inquiry_count integer NOT NULL DEFAULT 0;
