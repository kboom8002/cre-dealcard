/**
 * Sanitizes raw upload filenames (e.g. "다운로드", "IMG_9115", "KakaoTalk_20261220_1234",
 * "ㅁㅁ", "Screenshot_2026") so they never leak as customer-facing photo captions in Web IM or PPTX.
 */

const RAW_UPLOAD_FILENAME_RE =
  /^(?:다운로드|download|image|img|photo|pic|picture|screenshot|스크린샷|캡처|capture|kakaotalk|bandphoto|pxl|dcim|dsc|mvimg|untitled|제목\s*없음|새\s*이미지|사진|파일)(?:[\s_-]*\d[\w\s().-]*)?$/i;

const CAMERA_OR_MESSENGER_PREFIX_RE =
  /^(?:img|dsc|pxl|mvimg|vid|kakaotalk|bandphoto|screenshot|screen\s*shot|photo|image|capture|다운로드|스크린샷|캡처)[\s_-]*[\d()_-]+$/i;

const PURE_DIGITS_OR_UUID_RE =
  /^(?:[\d\s_.-]+|[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}|[0-9a-f]{16,})$/i;

const JAMO_ONLY_RE = /^[ㄱ-ㅎㅏ-ㅣ\s\d_.-]+$/;

export function isRawUploadFilenameCaption(raw: string): boolean {
  const cleaned = String(raw || "")
    .replace(/\.(?:jpe?g|jfif|png|webp|gif|heic|heif|bmp|tiff?)$/i, "")
    .replace(/[_]+/g, " ")
    .replace(/\s+/g, " ")
    .trim();

  if (!cleaned) return true;
  if (cleaned.length <= 1) return true;
  if (JAMO_ONLY_RE.test(cleaned)) return true;
  if (PURE_DIGITS_OR_UUID_RE.test(cleaned)) return true;
  if (RAW_UPLOAD_FILENAME_RE.test(cleaned)) return true;
  if (CAMERA_OR_MESSENGER_PREFIX_RE.test(cleaned)) return true;
  // Trailing duplicate counter like "다운로드 (1)" or "image (2)"
  const withoutCopyNum = cleaned.replace(/\s*\(\d+\)\s*$/, "").trim();
  if (withoutCopyNum && RAW_UPLOAD_FILENAME_RE.test(withoutCopyNum)) return true;
  return false;
}

/**
 * Returns a clean broker-authored caption, or `""` if the text is only a raw upload filename.
 */
export function sanitizePhotoCaption(raw: unknown): string {
  if (typeof raw !== "string") return "";
  const normalized = raw
    .replace(/\.(?:jpe?g|jfif|png|webp|gif|heic|heif|bmp|tiff?)$/i, "")
    .replace(/[_]+/g, " ")
    .replace(/\s+/g, " ")
    .trim();
  if (!normalized || isRawUploadFilenameCaption(normalized)) {
    return "";
  }
  return normalized;
}

/**
 * Strips trailing Korean conversational/declarative endings from cover photo badge captions
 * (e.g. "건물전경입니다" -> "건물전경", "외관 사진이에요" -> "외관 사진") for institutional tone.
 */
export function sanitizeCoverPhotoBadgeCaption(raw: unknown): string {
  const base = sanitizePhotoCaption(raw);
  if (!base) return "";
  const stripped = base
    .replace(/[.。!！~]+$/g, "")
    .replace(/\s*(?:입니다|이에요|예요|해요|합니다|됩니다|보입니다|있음|함|임)$/u, "")
    .trim();
  return stripped || base;
}
