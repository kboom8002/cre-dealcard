/**
 * @file src/lib/qa/frontier-council/egress-guard.ts
 * @description External Web-App Egress Gate (`CC-05` — Zero Real Property / PII Leak).
 *   Audits every generated bundle, grounding catalog, prompt, and fictionalized snapshot
 *   before any file is written for external LLM upload.
 */

import { scanForPII } from '../../../domain/guardrails/disclosure-guard';
import {
  EMAIL_SCRUB_RE,
  KR_PHONE_SCRUB_RE,
  RAW_UUID_SCRUB_RE,
  SHARE_TOKEN_SCRUB_RE,
  UNMASKED_JIBUN_DASH_RE,
  UNMASKED_LOT_SCRUB_RE,
  UNMASKED_ROAD_BLDG_RE,
} from '../telemetry-scrubber';
import { DEMO_SYNTHETIC_UUIDS } from './vocab';

export type EgressHitKind =
  | 'needle'
  | 'jibun_lot'
  | 'jibun_dash'
  | 'road_no'
  | 'phone'
  | 'email'
  | 'uuid'
  | 'token'
  | 'pnu'
  | 'latlng'
  | 'broker_regno'
  | 'pii_scan';

export interface EgressHit {
  kind: EgressHitKind;
  sample: string;
  where: string;
}

export interface AuditEgressOptions {
  needles?: readonly string[];
  allowDemoSeedUuids?: boolean;
}

// Strip benign ISO dates (even after alphabetic prefixes like `cre-council-2026-12-06`, while preserving `11680-2025-04719` already checked above)
const SAFE_ISO_DATE_RE =
  /(?<!\d)(?:19|20)\d{2}[./-](?:0?[1-9]|1[0-2])(?:[./-](?:0?[1-9]|[12]\d|3[01]))?(?![-\d])/g;
const SAFE_PACK_ID_RE = /\bpack-\d{8}-t\d{4,6}\b/gi;
const SAFE_CLOCK_OR_RATIO_RE = /\b\d{1,2}:\d{2}(?::\d{2})?\b|\b16:9\b/g;
const SAFE_MODEL_OR_SCORE_RANGE_RE = /\b(?:NC|PC|UX|BRK|Sample|R1|R2|R3|A\d{2}|P\d)-[A-Za-z0-9_-]+\b/g;
const SAFE_PIXEL_DIM_RE = /\b\d{3,4}x\d{3,4}\b/gi;
const SAFE_YEAR_QUARTER_RE = /\b20\d{2}-\d{1,2}(?:분기|월|호)\b/g;
const SAFE_FLOOR_RANGE_RE = /(?:지하|지상|B)?\d{1,2}\s*[-~]\s*\d{1,2}\s*(?:층|F|호)/gi;

const EGRESS_LOT_RE =
  /([가-힣0-9]{1,12}(?:동|[1-9]가|(?<!끝자|앞자|뒷자)리)\s+)(?:산\s*)?[1-9]\d{0,3}(?:-[1-9]\d{0,3})?(?:\s*번지)?(?![\d.,·~×x*-]|\s*(?:층|호|호실|단계|억|만|원|%|년|월|일(?!대)|건|실|대|평|㎡|km|cm|mm|m|분|초|배|점|세|인|회|개|곳|개소|단지|필지|블록|세대|가구|채|명|줄|장|자|번))/g;
const EGRESS_ROAD_RE =
  /(?:^|(?<=[\s(·,/]))(?!(?:거리로|[가-힣]+으로)\s)([가-힣0-9]{1,14}(?:대로|로|길)\s+)\d+(?:-\d+)?(?![\d.,·~×x*-]|\s*(?:길|번길|일대|인근|권역|단계|조|천|백|십|억|만|원|%|년|월|일(?!대)|주|시간|분|초|건|실|대|평|㎡|km|cm|mm|m|배|점|회|개|명|번|자|줄|장|호선|층|F))/g;
const PNU_19_RE = /\b\d{19}\b/g;
const KOREA_LAT_RE = /\b3[3-8]\.\d{4,}\b/g;
const KOREA_LNG_RE = /\b12[4-9]\.\d{4,}\b/g;
const BROKER_REGNO_RE = /\b\d{5}-20\d{2}-\d{5}\b/g;

function collectRegexSamples(text: string, re: RegExp, maxSamples = 5): string[] {
  const flags = re.flags.includes('g') ? re.flags : `${re.flags}g`;
  const clone = new RegExp(re.source, flags);
  const out: string[] = [];
  let match: RegExpExecArray | null;
  while ((match = clone.exec(text)) !== null) {
    const s = match[0].trim();
    if (s && !out.includes(s)) {
      out.push(s.slice(0, 64));
      if (out.length >= maxSamples) break;
    }
  }
  return out;
}

export function auditEgressText(
  rawText: string,
  where: string,
  options: AuditEgressOptions = {},
): EgressHit[] {
  if (!rawText) return [];
  const hits: EgressHit[] = [];
  const needles = options.needles ?? [];
  const allowDemoUuids = options.allowDemoSeedUuids ?? true;
  const demoUuidSet = new Set(DEMO_SYNTHETIC_UUIDS.map((u) => u.toLowerCase()));

  // 1) Exact needle check (case-insensitive, min length 2)
  const lowerRaw = rawText.toLowerCase();
  for (const needle of needles) {
    const clean = needle.trim();
    if (clean.length < 2) continue;
    if (lowerRaw.includes(clean.toLowerCase())) {
      hits.push({ kind: 'needle', sample: clean.slice(0, 48), where });
    }
  }

  // Check brokerage regno BEFORE date stripping so `-2025-` inside `11680-2025-04719` is never eaten
  for (const s of collectRegexSamples(rawText, BROKER_REGNO_RE)) {
    hits.push({ kind: 'broker_regno', sample: s, where });
  }
  const withoutRegnoRaw = rawText.replace(BROKER_REGNO_RE, ' [REGNO] ');

  // 2) Pre-strip benign dates/codes so jibun dash regex does not false-positive on `2026-12-06` or `BRK-UX-01`
  const dateStripped = withoutRegnoRaw
    .replace(SAFE_PACK_ID_RE, ' [PACKID] ')
    .replace(SAFE_ISO_DATE_RE, ' [DATE] ')
    .replace(SAFE_YEAR_QUARTER_RE, ' [YQ] ')
    .replace(SAFE_FLOOR_RANGE_RE, ' [FLR] ')
    .replace(SAFE_CLOCK_OR_RATIO_RE, ' [TIME] ')
    .replace(SAFE_PIXEL_DIM_RE, ' [DIM] ')
    .replace(SAFE_MODEL_OR_SCORE_RANGE_RE, ' [CODE] ');

  for (const s of collectRegexSamples(dateStripped, SHARE_TOKEN_SCRUB_RE)) {
    hits.push({ kind: 'token', sample: s, where });
  }
  for (const s of collectRegexSamples(dateStripped, EMAIL_SCRUB_RE)) {
    hits.push({ kind: 'email', sample: s, where });
  }

  // Strip HTML tags after token/email checks so CSS attributes (`style="...padding-bottom:16px"`) don't false-match Korean lot regexes
  const htmlStripped = dateStripped.replace(/<[^>]+>/g, ' ');

  // Check 19-digit PNU BEFORE phone regex so `0108...` inside a PNU is classified as `pnu`, not `phone`
  for (const s of collectRegexSamples(htmlStripped, PNU_19_RE)) {
    hits.push({ kind: 'pnu', sample: s, where });
  }
  const withoutPnu = htmlStripped.replace(PNU_19_RE, ' [PNU] ');

  for (const s of collectRegexSamples(withoutPnu, KR_PHONE_SCRUB_RE)) {
    hits.push({ kind: 'phone', sample: s, where });
  }
  const withoutPhone = withoutPnu.replace(KR_PHONE_SCRUB_RE, ' [PHONE] ');

  for (const s of collectRegexSamples(withoutPhone, RAW_UUID_SCRUB_RE)) {
    if (allowDemoUuids && demoUuidSet.has(s.toLowerCase())) continue;
    hits.push({ kind: 'uuid', sample: s, where });
  }
  const withoutUuid = withoutPhone.replace(RAW_UUID_SCRUB_RE, ' [UUID] ');
  for (const s of [
    ...collectRegexSamples(withoutUuid, KOREA_LAT_RE),
    ...collectRegexSamples(withoutUuid, KOREA_LNG_RE),
  ]) {
    hits.push({ kind: 'latlng', sample: s, where });
  }
  for (const s of collectRegexSamples(withoutUuid, EGRESS_LOT_RE)) {
    hits.push({ kind: 'jibun_lot', sample: s, where });
  }
  const withoutLot = withoutUuid.replace(EGRESS_LOT_RE, ' [LOT] ');

  for (const s of collectRegexSamples(withoutLot, EGRESS_ROAD_RE)) {
    hits.push({ kind: 'road_no', sample: s, where });
  }
  const withoutRoad = withoutLot.replace(EGRESS_ROAD_RE, ' [ROAD] ');

  for (const s of collectRegexSamples(withoutRoad, UNMASKED_JIBUN_DASH_RE)) {
    hits.push({ kind: 'jibun_dash', sample: s, where });
  }

  // 3) Secondary disclosure-guard PII scan (catches resident IDs, landlines, etc.)
  // Strip already-checked floats (`0.07590732142857143`) and SHA hex digests so fractional digits don't false-match 13-digit RRN
  const forPiiScan = withoutRoad
    .replace(/\b\d+\.\d{5,}\b/g, ' [FLOAT] ')
    .replace(/\b[0-9a-f]{40,64}\b/gi, ' [HEXHASH] ');
  const piiResults = scanForPII(forPiiScan);
  for (const r of piiResults) {
    if (r.patternName === 'phone_kr' || r.patternName === 'email') continue; // already recorded above
    for (const m of r.matches.slice(0, 3)) {
      hits.push({ kind: 'pii_scan', sample: `${r.patternName}:${m}`, where });
    }
  }

  return hits;
}

export function auditEgressPack(
  files: ReadonlyArray<{ where: string; text: string }>,
  options: AuditEgressOptions = {},
): { passed: boolean; hits: EgressHit[] } {
  const allHits: EgressHit[] = [];
  for (const f of files) {
    allHits.push(...auditEgressText(f.text, f.where, options));
  }
  return {
    passed: allHits.length === 0,
    hits: allHits,
  };
}
