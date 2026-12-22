/**
 * @file src/lib/qa/telemetry-scrubber.ts
 * @description Pure deterministic PII & Blind-Location Scrubber shared across Co-Evolution Loop and Frontier Council.
 *   Zero Node/React/Next imports — universal browser + server + CLI safe.
 */

export const EMAIL_SCRUB_RE = /[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}/gi;
export const KR_PHONE_SCRUB_RE =
  /(?:\+?82[-\s]?|0)1[0-9][-\s]?\d{3,4}[-\s]?\d{4}|\b0[2-6][0-9]?-\d{3,4}-\d{4}\b|\b\d{3}-\d{3,4}-\d{4}\b/g;
export const SHARE_TOKEN_SCRUB_RE = /(?:slk\.|Bearer\s+)[A-Za-z0-9._-]+/gi;
export const RAW_UUID_SCRUB_RE =
  /[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/gi;
export const BROKER_REG_NO_SCRUB_RE =
  /\b\d{4,6}-(?:20\d{2}|\d{4})-\d{4,6}\b/g;
export const LABELED_BROKER_REG_NO_RE =
  /(등록번호\s*:?\s*)(?:제\s*)?\d{2,6}(?:-\d{2,6})+(?:\s*호)?/g;
export const UNMASKED_LOT_SCRUB_RE =
  /(\S+(?:동|[1-9]가|(?<!끝자|앞자|뒷자)리)\s+)(?:산\s*)?[1-9]\d{0,3}(?:-[1-9]\d{0,3})?(?:\s*번지)?(?![\d.,·~×x*-]|\s*(?:층|호|호실|단계|조|천|백|십|억|만|원|%|년|월|일(?!대)|건|실|대|평|㎡|km|cm|mm|m|분|초|배|점|세|인|회|개|곳|개소|단지|필지|블록|세대|가구|채|명))/g;
export const UNMASKED_JIBUN_DASH_RE =
  /(?<![-\d.])\b\d{1,4}-\d{1,4}\b(?![-\d.]|\s*(?:층|F|f|단계|문항))/g;
export const UNMASKED_ROAD_BLDG_RE =
  /(?:^|(?<=[\s(·,/]))(?![가-힣]+으로\s)(?!(?:메모로|주소로|카톡으로|문자로|링크로|파일로|사진으로|자동으로|바로|하나로|따로|서로|새로|앞으로|뒤로|위로|아래로|배로|수치로|기준으로|규모로|비중으로)\s)([가-힣][가-힣0-9]{0,14}(?:대로|로|길)\s+)\d+(?:-\d+)?(?![\d.,·~×x*-]|\s*(?:길|번길|일대|인근|권역|단계|조|천|백|십|억|만|원|%|년|월|일(?!대)|주|시간|분|초|건(?![가-힣])|실|대(?![가-힣])|평|㎡|km|cm|mm|m|배|점|회|개국|개(?![가-힣])|국(?![가-힣])|위(?![가-힣])|곳(?![가-힣])|명(?![가-힣])|번(?![가-힣])|자(?![가-힣])|줄|장|호선|층|F|가구|세대))/g;

export function scrubTelemetryString(raw: unknown, maxLen = 240): string {
  if (typeof raw !== 'string') return '';
  return raw
    .replace(SHARE_TOKEN_SCRUB_RE, '[TOKEN]')
    .replace(EMAIL_SCRUB_RE, '[EMAIL]')
    .replace(KR_PHONE_SCRUB_RE, '[PHONE]')
    .replace(RAW_UUID_SCRUB_RE, '[UUID]')
    .replace(LABELED_BROKER_REG_NO_RE, '$1[등록번호비공개]')
    .replace(BROKER_REG_NO_SCRUB_RE, '[등록번호비공개]')
    .replace(UNMASKED_LOT_SCRUB_RE, '$1[지번비공개]')
    .replace(UNMASKED_ROAD_BLDG_RE, '$1[건물번호비공개]')
    .replace(UNMASKED_JIBUN_DASH_RE, '[번지비공개]')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, maxLen);
}
