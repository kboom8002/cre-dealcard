const TAX_TOPIC_RE = /(?:세수|세금|종부세|재산세|상속세|증여세|양도세|취득세|세법|세부담|세\s*부담)/;

/**
 * 표지 제목에 세금/세수 주제가 포함됐으나 본문 이슈 어디에도 세금 근거가 없을 경우
 * 1번 본문 기사 제목으로 표지 제목을 자동 정합화한다 (L9-P05-F08 / L9-P01-F14).
 */
export function ensureNewsletterCoverTopicCoherence(
  patch: Record<string, unknown> | null | undefined,
): boolean {
  if (!patch || typeof patch !== 'object') return false;
  const rawCover = String(patch.headline ?? patch.coverTitle ?? patch.title ?? '').trim();
  if (!rawCover || !TAX_TOPIC_RE.test(rawCover)) return false;
  const issues = Array.isArray(patch.issues)
    ? (patch.issues as Array<Record<string, unknown>>)
    : [];
  if (issues.length === 0) return false;
  const bodyBlob = issues
    .map((iss) => {
      const v115 =
        iss?.v115 && typeof iss.v115 === 'object'
          ? (iss.v115 as Record<string, unknown>)
          : {};
      return [iss?.title, iss?.brief, iss?.subtitle, v115.zoneABody, v115.zoneBAction]
        .filter((x) => typeof x === 'string')
        .join(' ');
    })
    .join(' ');
  if (TAX_TOPIC_RE.test(bodyBlob)) return false;
  const firstTitle = String(issues[0]?.title || '').trim();
  if (!firstTitle) return false;
  if (typeof patch.headline === 'string') patch.headline = firstTitle;
  if (typeof patch.coverTitle === 'string') patch.coverTitle = firstTitle;
  if (typeof patch.title === 'string') patch.title = firstTitle;
  return true;
}
