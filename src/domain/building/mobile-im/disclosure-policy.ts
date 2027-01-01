import { CapRateBasis } from '../financials';

export interface DisclosurePolicy {
  dcf: 'hidden' | 'summary' | 'full';
  irr: 'hidden' | 'summary' | 'full';
  sensitivity: 'hidden' | 'full';
  totalReturn: 'hidden' | 'summary' | 'full';
  capRateBases: CapRateBasis[];
}

export const DISCLOSURE_DEFAULT: Record<'basic' | 'pro', DisclosurePolicy> = {
  basic: {
    dcf: 'hidden',
    irr: 'hidden',
    sensitivity: 'hidden',
    totalReturn: 'hidden',
    capRateBases: ['broker_equity', 'noi_price'],
  },
  pro: {
    dcf: 'summary',
    irr: 'summary',
    sensitivity: 'full',
    totalReturn: 'full',
    capRateBases: ['broker_price', 'broker_equity', 'noi_price', 'noi_total_cost'],
  },
};

export const IM_DISCLOSURE_POLICY_IMPL_VERSION = '2026-12-27-full-im-v5-seller-contact-hidden-default';

export interface ImDisclosurePolicy {
  hideAddressDetail: boolean;
  hideTenantNames: boolean;
  hideBuildingName?: boolean;
  hideOwnerContact?: boolean;
}

export const DEFAULT_IM_DISCLOSURE_POLICY: ImDisclosurePolicy = {
  hideAddressDetail: false,
  hideTenantNames: false,
  hideBuildingName: false,
  hideOwnerContact: true,
};

export const STRICT_BLIND_IM_DISCLOSURE_POLICY: ImDisclosurePolicy = {
  hideAddressDetail: true,
  hideTenantNames: true,
  hideBuildingName: true,
  hideOwnerContact: true,
};

function resolveStrictBooleanFlag(
  primary: unknown,
  secondary: unknown,
  defaultVal: boolean,
): boolean {
  if (primary === true || secondary === true) return true;
  if (primary === false && (secondary === undefined || secondary === false)) return false;
  if (secondary === false && primary === undefined) return false;
  return defaultVal;
}

export function resolveImDisclosurePolicy(
  raw?: Partial<ImDisclosurePolicy> | Record<string, unknown> | null,
): ImDisclosurePolicy {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
    return { ...DEFAULT_IM_DISCLOSURE_POLICY };
  }
  const obj = raw as Record<string, unknown>;
  const hideAddressDetail = resolveStrictBooleanFlag(
    obj.hideAddressDetail,
    obj.hide_address_detail,
    DEFAULT_IM_DISCLOSURE_POLICY.hideAddressDetail,
  );
  const hideTenantNames = resolveStrictBooleanFlag(
    obj.hideTenantNames,
    obj.hide_tenant_names,
    DEFAULT_IM_DISCLOSURE_POLICY.hideTenantNames,
  );
  const hideBuildingName = resolveStrictBooleanFlag(
    obj.hideBuildingName,
    obj.hide_building_name,
    hideAddressDetail,
  );
  const hideOwnerContact = hideAddressDetail
    ? true
    : resolveStrictBooleanFlag(
        obj.hideOwnerContact,
        obj.hide_owner_contact,
        Boolean(DEFAULT_IM_DISCLOSURE_POLICY.hideOwnerContact),
      );
  return { hideAddressDetail, hideTenantNames, hideBuildingName, hideOwnerContact };
}

/**
 * Masks explicit building names and/or lot numbers from public-facing IM titles
 * according to `policy` (default Option A-2: full property disclosure).
 * When `policy.hideBuildingName === true`, strips proper building names;
 * when `policy.hideAddressDetail === true`, strips lot numbers.
 */
export function formatImPublicTitle(
  rawTitle: string,
  policy?: Partial<ImDisclosurePolicy> | null,
): string {
  const trimmed = String(rawTitle ?? '').trim();
  if (!trimmed) return '';
  const resolved = resolveImDisclosurePolicy(policy);
  if (!resolved.hideBuildingName && !resolved.hideAddressDetail) return trimmed;

  let masked = trimmed;

  if (resolved.hideBuildingName) {
    // Strip parenthesized proper building names like "(웰빙프라자)", "(동아빌딩)" while preserving asset-type hints like "(근생, 58억)"
    masked = masked.replace(/\(\s*([^()]+?)\s*\)/g, (full, inner: string) => {
      const cleanInner = inner.trim();
      if (/(?:억|만|평|㎡|근생|오피스|사옥|호텔|상가|매각|임대|수익형|개발|상호\s*비공개|비공개|무상|렌트프리|전세|공실)/.test(cleanInner)) {
        return full;
      }
      if (/(?:빌딩|프라자|타워|스퀘어|센터|하우스|펠리스|팰리스|호텔|파크|몰|회관|플라자|plaza|tower|building|park)$/i.test(cleanInner) || /^[A-Za-z0-9\s가-힣]{2,14}$/.test(cleanInner)) {
        return '';
      }
      return full;
    });

    // Mask standalone proper building names before generic type/price tokens (e.g. "동아빌딩", "청림빌딩", "THE PARK 빌딩")
    const GENERIC_BLDG_PREFIXES =
      /^(?:올근생|근생|꼬마|신축|신축급|수익형|수익|상업용|업무용|업무시설|오피스|사옥형|사옥용|임대형|임대수익형|개발형|투자형|밸류애드|리모델링|코너|역세권|초역세권|역도보권|대로변|소형|중소형|대형|메디컬|근린생활|근린생활시설|근린상가|상가|매각|임대|공실|일부공실|전층공실|부분공실|만실|명도|단독|복합|구축|주거용|다세대|다층|해당|본건|샘플|예시|테스트|중인|운영중인|임대중인|위치한|인접한|구성된|자리한|확보된|마련된|완비된|준공된|신축된)$/;
    const ADMIN_REGION_PREFIX_RE = /^[가-힣0-9]{1,10}(?:동(?:\d+가)?|구|시|군|읍|면|리|역|역세권|도보권)$/;
    const NUMERIC_UNIT_PREFIX_RE = /^\d[\d,.~-]*(?:평|평대|㎡|m2|m²|층|F|억|만|원|년|년대|호|대|%)?$/i;
    masked = masked.replace(
      /(?<![가-힣])(?:(?:THE|The)[\s.]+)?[A-Za-z가-힣0-9.·-]{2,14}\s*(?:빌딩|프라자|플라자|타워|스퀘어|센터|하우스|펠리스|팰리스|캐슬|맨션|파크|몰|회관)/gi,
      (match) => {
        const suffixMatch = match.match(/(빌딩|프라자|플라자|타워|스퀘어|센터|하우스|펠리스|팰리스|캐슬|맨션|파크|몰|회관)$/i);
        const base = match
          .replace(/\s*(?:빌딩|프라자|플라자|타워|스퀘어|센터|하우스|펠리스|팰리스|캐슬|맨션|파크|몰|회관)$/i, '')
          .trim();
        if (
          !base ||
          GENERIC_BLDG_PREFIXES.test(base) ||
          ADMIN_REGION_PREFIX_RE.test(base) ||
          NUMERIC_UNIT_PREFIX_RE.test(base)
        ) {
          return match;
        }
        return suffixMatch && /오피스텔/.test(suffixMatch[1]) ? '오피스텔' : '빌딩';
      },
    );
  }

  if (resolved.hideAddressDetail) {
    // Strip street/jibun lot numbers after dong/ri/ro/gil (e.g. "서교동 395-12", "서교동 산 12-3", "잔다리로 48")
    masked = masked.replace(
      /([가-힣0-9]+(?:동(?:\d+가)?|가|리|읍|면))\s+(?:산\s*)?\d{1,4}(?:-\d{1,4})?(?:\s*번지)?(?:\s*외\s*\d+\s*필지)?/g,
      '$1',
    );
    // Do NOT strip ISO/calendar dates like "2019-05-30" (F-09)
    masked = masked.replace(
      /(?<![0-9-])(?:산\s*)?\d{1,4}-\d{1,4}(?![0-9-])(?:\s*번지)?/g,
      '',
    );
  }

  return masked.replace(/\s{2,}/g, ' ').replace(/\(\s*\)/g, '').trim() || trimmed;
}

export function extractExplicitImDisclosurePolicyFromBody(
  body?: Record<string, unknown> | null,
): ImDisclosurePolicy | null {
  if (!body || typeof body !== 'object' || Array.isArray(body)) {
    return null;
  }
  const ssotSummary =
    (body.ssot_summary as Record<string, unknown> | undefined) ??
    (body.ssotSummary as Record<string, unknown> | undefined);
  const brokerExtras =
    (body.broker_extras as Record<string, unknown> | undefined) ??
    (body.brokerExtrasForm as Record<string, unknown> | undefined);
  const basicDoc = body.basicImDocument as Record<string, unknown> | undefined;

  const rawCandidates: unknown[] = [
    body.disclosurePolicy,
    body.disclosure_policy,
    ssotSummary?.disclosure_policy,
    ssotSummary?.disclosurePolicy,
    brokerExtras?.disclosure_policy,
    brokerExtras?.disclosurePolicy,
    basicDoc?.disclosurePolicy,
    basicDoc?.disclosure_policy,
  ].filter((v) => v !== undefined && v !== null);

  if (rawCandidates.length === 0) {
    return null;
  }

  // Fail-closed: if any policy key exists and is malformed (non-object) or conflicting,
  // combine all candidates with OR semantics (any true or invalid -> true).
  const resolved = rawCandidates.map((c) =>
    c && typeof c === 'object' && !Array.isArray(c)
      ? resolveImDisclosurePolicy(c as Record<string, unknown>)
      : { ...DEFAULT_IM_DISCLOSURE_POLICY },
  );

  return {
    hideAddressDetail: resolved.some((r) => r.hideAddressDetail),
    hideTenantNames: resolved.some((r) => r.hideTenantNames),
    hideBuildingName: resolved.some((r) => Boolean(r.hideBuildingName)),
    hideOwnerContact: resolved.some((r) => Boolean(r.hideOwnerContact)),
  };
}

export function extractImDisclosurePolicyFromBody(
  body?: Record<string, unknown> | null,
): ImDisclosurePolicy {
  return extractExplicitImDisclosurePolicyFromBody(body) ?? { ...DEFAULT_IM_DISCLOSURE_POLICY };
}

export function formatImDisclosureScopeLabel(policy?: Partial<ImDisclosurePolicy> | null): string {
  const p = resolveImDisclosurePolicy(policy);
  if (!p.hideAddressDetail && !p.hideBuildingName && !p.hideTenantNames) {
    return p.hideOwnerContact ? '상세 공개' : '상세 공개 · 소유주 연락처 포함';
  }
  if (p.hideAddressDetail && p.hideBuildingName && p.hideTenantNames && p.hideOwnerContact) {
    return '동까지만 비공개';
  }
  const parts: string[] = [p.hideAddressDetail ? '번지만 비공개' : '상세 번지'];
  if (p.hideBuildingName) parts.push('건물명 비공개');
  if (p.hideTenantNames) parts.push('임차상호 비공개');
  if (!p.hideOwnerContact) parts.push('소유주 연락처 포함');
  return parts.join(' · ');
}

const NON_ADMIN_MYEON_OR_GA =
  '(?!(?:대지|연|건축|전용|공용|임대|계약|바닥|전|측|이|후|양|정|배|단|평|방|표|지|도|화)면(?![가-힣A-Za-z0-9]))(?!(?:매매|평당|분양|감정|공시지|실거래|상|자|단|호)가(?![가-힣A-Za-z0-9]))(?!(?:렌트프|프|관|수|권|금|복|유|불|정|처|분|심|원|합|세|감|영|대|격|괴|성)리(?![가-힣A-Za-z0-9]))';
const NON_UNIT_AFTER_NUM =
  '(?![0-9.,-]*(?:F|f|m|cm|mm|km|㎡|평|차선|차로|층|호|분|초|%|년|월|일|억|만|원|배|개|대|곳|개소|건|실|명|세대|필지))';
const NON_ROAD_COMMON_SUFFIX =
  '(?!(?:[0-9]+차로|왕복[0-9]*차로|일방통행로|진입로|보행로|산책로|출입로|이면도로)(?![가-힣A-Za-z0-9]))';

export function maskImAddressToDong(
  rawAddress: string | null | undefined,
  policy?: Partial<ImDisclosurePolicy> | null,
): string {
  const raw = String(rawAddress ?? '').trim();
  if (!raw || raw === '-') return raw;
  const resolved = resolveImDisclosurePolicy(policy);
  if (!resolved.hideAddressDetail) return raw;

  let parenDongFallback = '';
  const parenMatches = raw.match(/\(([^()]+)\)/g);
  if (parenMatches) {
    for (const p of parenMatches) {
      const inner = p.slice(1, -1).split(',')[0].trim();
      if (
        /^[가-힣]{1,6}(?:동(?:\d+가)?|읍|면|리)$/.test(inner) &&
        !/(?:빌딩|타워|프라자|플라자|센터|오피스|상가|아파트|단지|사무소|사옥|동호)/.test(inner)
      ) {
        parenDongFallback = inner;
        break;
      }
    }
  }

  let cleaned = raw
    .replace(/\b(?:TEST-PRIVATE-[A-Za-z0-9_-]*|QA-(?:PRIVATE|SECRET|HIDDEN|EXIF)-[A-Za-z0-9_-]*)/gi, '')
    .replace(/\s*\([^)]*(?:로|길|번지|빌딩|타워|프라자|플라자|센터|사옥|오피스|상가|호|층|\d)[^)]*\)/g, '')
    .replace(/\s*\([^)]*(?:동(?:\d+가)?|읍|면|리)\s*\)/g, '')
    .replace(/\s+외\s+\d+\s*필지\s*$/g, '')
    .replace(/\s+/g, ' ')
    .trim();

  const beforeDongMask = cleaned;
  cleaned = cleaned.replace(
    new RegExp(
      `(?<![가-힣A-Za-z0-9])${NON_ADMIN_MYEON_OR_GA}([가-힣0-9]+(?:동(?:\\d+가)?|읍|면|리|가))\\s+(?:산\\s*)?\\d+(?:-\\d+)?${NON_UNIT_AFTER_NUM}(?:\\s*번지)?(?:\\s*[,/·]\\s*(?:산\\s*)?\\d+(?:-\\d+)?(?:\\s*번지)?)*.*$`,
    ),
    '$1',
  );

  const beforeRoadMask = cleaned;
  cleaned = cleaned
    .replace(
      new RegExp(
        `(?:^|\\s+)${NON_ROAD_COMMON_SUFFIX}([가-힣0-9]+(?:로|길))\\s+\\d+(?:-\\d+)?${NON_UNIT_AFTER_NUM}(?:\\s+.*)?$`,
      ),
      '',
    )
    .trim();

  if (
    cleaned !== beforeRoadMask &&
    parenDongFallback &&
    !/(?:동(?:\d+가)?|읍|면|리)\s*$/.test(cleaned)
  ) {
    cleaned = cleaned ? `${cleaned} ${parenDongFallback}` : parenDongFallback;
  }

  cleaned = cleaned
    .replace(/\s+(?:산\s*)?\d+(?:-\d+)?(?:\s*번지)?$/, '')
    .replace(/\s*\(\s*[가-힣0-9]+(?:동(?:\d+가)?|읍|면|리)\s*,?\s*\)/g, '')
    .replace(/\s*,\s*(?=외\s*\d+\s*필지|\)|$)/g, ' ')
    .replace(/\s+외\s+\d+\s*필지\s*$/g, '')
    .replace(/[,·\s]+$/g, '')
    .replace(/\s{2,}/g, ' ')
    .trim();

  if (!cleaned) {
    return beforeDongMask || beforeRoadMask ? '상세 위치 비공개' : raw;
  }
  return cleaned;
}

export function maskImAddressInProse(
  prose: string,
  policy: Partial<ImDisclosurePolicy> | null = DEFAULT_IM_DISCLOSURE_POLICY,
): string {
  const raw = String(prose || '');
  const resolved = resolveImDisclosurePolicy(policy);
  if (!raw || !resolved.hideAddressDetail) return raw;
  const lotInProseRe = new RegExp(
    `(?<![가-힣A-Za-z0-9])${NON_ADMIN_MYEON_OR_GA}([가-힣0-9]{1,12}(?:동(?:\\d+가)?|읍|면|리|가))\\s+(?:산\\s*)?\\d+(?:-\\d+)?${NON_UNIT_AFTER_NUM}(?:\\s*번지)?(?:\\s*[,/·]\\s*(?:산\\s*)?\\d+(?:-\\d+)?(?:\\s*번지)?)*(?:\\s*외\\s*\\d+\\s*필지)?`,
    'g',
  );
  const roadInProseRe = new RegExp(
    `(?:^|\\s+)${NON_ROAD_COMMON_SUFFIX}([가-힣0-9]+(?:로|길))\\s+\\d+(?:-\\d+)?${NON_UNIT_AFTER_NUM}(?:\\s*번지)?`,
    'g',
  );
  return raw
    .replace(/\b(?:TEST-PRIVATE-[A-Za-z0-9_-]*|QA-(?:PRIVATE|SECRET|HIDDEN|EXIF)-[A-Za-z0-9_-]*)/gi, '')
    .replace(lotInProseRe, '$1')
    .replace(roadInProseRe, '')
    .replace(/[ \t]{2,}/g, ' ')
    .trim();
}

function escapeRegExpLiteral(s: string): string {
  return s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function extractCleanUseWithoutTenant(rawUse: string, rawTenant: string): string {
  let cleanUse = String(rawUse || '').trim();
  const tenant = String(rawTenant || '').trim();
  if (cleanUse && /\s+\/\s+/.test(cleanUse)) {
    const parts = cleanUse.split(/\s+\/\s+/).map((p) => p.trim()).filter(Boolean);
    if (parts.length >= 2) {
      if (tenant && parts[0] === tenant) {
        cleanUse = parts.slice(1).join(' / ');
      } else if (tenant && parts[parts.length - 1] === tenant) {
        cleanUse = parts.slice(0, -1).join(' / ');
      } else {
        cleanUse = parts[0];
      }
    }
  }
  if (tenant && cleanUse) {
    cleanUse = cleanUse
      .replace(new RegExp(`\\s*[（(]\\s*${escapeRegExpLiteral(tenant)}\\s*[)）]`, 'g'), '')
      .replace(new RegExp(escapeRegExpLiteral(tenant), 'g'), '')
      .replace(/^\s*[-·/]\s*|\s*[-·/]\s*$/g, '')
      .trim();
  }
  cleanUse = cleanUse
    .replace(/\b(?:TEST-PRIVATE-[A-Za-z0-9_-]*|QA-(?:PRIVATE|SECRET|HIDDEN|EXIF)-[A-Za-z0-9_-]*)/gi, '')
    .replace(/^\s*[-·/]\s*|\s*[-·/]\s*$/g, '')
    .trim();
  if (cleanUse === '-') return '';
  return cleanUse;
}

export function maskImTenantDisplay(
  row: {
    tenantName?: unknown;
    tenant_name?: unknown;
    tenant?: unknown;
    use?: unknown;
    tenant_type?: unknown;
    business_type?: unknown;
    businessType?: unknown;
    sector?: unknown;
    purpose?: unknown;
    status?: unknown;
    lease_state?: unknown;
    is_vacant?: unknown;
    isVacant?: unknown;
  },
  policy?: Partial<ImDisclosurePolicy> | null,
  fallback = '—',
): string {
  const resolved = resolveImDisclosurePolicy(policy);
  const rawTenant = String(row.tenantName ?? row.tenant_name ?? row.tenant ?? '').trim();
  const rawUse = String(
    row.use ??
      row.tenant_type ??
      row.business_type ??
      row.businessType ??
      row.sector ??
      row.purpose ??
      '',
  ).trim();
  const stateStr = String(row.lease_state ?? row.status ?? '').trim();
  const isVacant =
    Boolean(row.is_vacant) ||
    stateStr === 'vacant' ||
    stateStr === '공실' ||
    rawTenant === '공실';
  const isOwner =
    stateStr === 'owner' || stateStr === '자가사용' || rawTenant === '자가사용';

  if (isVacant) return '공실';
  if (isOwner) {
    const cleanUse = extractCleanUseWithoutTenant(rawUse, rawTenant);
    return cleanUse && cleanUse !== '자가사용' ? `자가사용 (${cleanUse})` : '자가사용';
  }

  const cleanUse = extractCleanUseWithoutTenant(rawUse, rawTenant);
  if (!resolved.hideTenantNames) {
    if (rawTenant && cleanUse && rawTenant !== cleanUse) {
      return `${rawTenant} (${cleanUse})`;
    }
    return rawTenant || cleanUse || fallback;
  }

  return cleanUse || '임대중';
}

export function maskImTenantCellPair(
  row: {
    tenant?: unknown;
    tenantName?: unknown;
    tenant_name?: unknown;
    use?: unknown;
    tenant_type?: unknown;
    business_type?: unknown;
    businessType?: unknown;
    status?: unknown;
    lease_state?: unknown;
    is_vacant?: unknown;
    isVacant?: unknown;
  },
  policy?: Partial<ImDisclosurePolicy> | null,
): { tenant: string; use: string } {
  const resolved = resolveImDisclosurePolicy(policy);
  const rawTenant = String(row.tenantName ?? row.tenant_name ?? row.tenant ?? '').trim();
  const rawUse = String(
    row.use ?? row.tenant_type ?? row.business_type ?? row.businessType ?? '',
  ).trim();
  const stateStr = String(row.lease_state ?? row.status ?? '').trim();
  const isVacant =
    Boolean(row.is_vacant) ||
    stateStr === 'vacant' ||
    stateStr === '공실' ||
    rawTenant === '공실';
  const isOwner =
    stateStr === 'owner' || stateStr === '자가사용' || rawTenant === '자가사용';
  const isUnconfirmed =
    stateStr === 'unconfirmed' ||
    stateStr === '미확인' ||
    /미확인/.test(rawTenant) ||
    /미확인/.test(rawUse);

  if (isVacant) {
    return { tenant: '공실', use: extractCleanUseWithoutTenant(rawUse, rawTenant) || '-' };
  }
  if (isOwner) {
    const cu = extractCleanUseWithoutTenant(rawUse, rawTenant);
    return { tenant: '자가사용', use: cu && cu !== '자가사용' ? cu : '-' };
  }
  if (isUnconfirmed) {
    return { tenant: '임대 현황 미확인', use: '-' };
  }

  const cleanUse = extractCleanUseWithoutTenant(rawUse, rawTenant);
  if (!resolved.hideTenantNames) {
    return {
      tenant: rawTenant || cleanUse || '-',
      use: rawTenant && cleanUse && cleanUse !== rawTenant ? cleanUse : '-',
    };
  }

  return {
    tenant: '상호 비공개',
    use: cleanUse || (rawTenant || /occupied|임대/i.test(stateStr) ? '임대중' : '-'),
  };
}

/**
 * 단일 표준 비공개 면적 구간 경계(평) — Web IM · 편집기 미리보기 · PPTX 공통 SSoT (P01 F-16 · P07 G-01)
 * - 50평 미만: `50평 미만` (10~50평)
 * - 50~200평: 50평 단위 (`50~100평`, `100~150평`, `150~200평`)
 * - 200평 이상: 100평 단위 (`200~300평`, `300~400평`, `400~500평` …)
 */
export function getCanonicalBlindAreaBoundsPy(sqmInput: number | string | null | undefined): {
  label: string;
  minPy: number;
  maxPy: number;
  sqmLabel: string;
} | null {
  const sqm = Number(String(sqmInput ?? '').replace(/,/g, ''));
  if (!Number.isFinite(sqm) || sqm <= 0) return null;
  const py = sqm / 3.305785;
  let minPy: number;
  let maxPy: number;
  let label: string;
  if (py < 50) {
    minPy = Math.max(10, Math.floor(py / 10) * 10);
    maxPy = 50;
    label = '약 50평 미만';
  } else if (py < 200) {
    minPy = Math.floor(py / 50) * 50;
    maxPy = minPy + 50;
    label = `약 ${minPy.toLocaleString('ko-KR')}~${maxPy.toLocaleString('ko-KR')}평`;
  } else {
    minPy = Math.floor(py / 100) * 100;
    maxPy = minPy + 100;
    label = `약 ${minPy.toLocaleString('ko-KR')}~${maxPy.toLocaleString('ko-KR')}평`;
  }
  const sqmStep = sqm >= 1000 ? 100 : sqm >= 100 ? 50 : 10;
  const sqmLo = Math.max(sqmStep, Math.floor(sqm / sqmStep) * sqmStep);
  const sqmHi = sqmLo + sqmStep;
  const sqmLabel = `약 ${sqmLo.toLocaleString('ko-KR')}~${sqmHi.toLocaleString('ko-KR')}㎡`;
  return { label, minPy, maxPy, sqmLabel };
}

/**
 * Formats an exact area in sqm into a blind-safe rounded range so `'동까지만 공개'`
 * mode never exposes exact cadastral decimal figures (e.g. `4,593.1㎡` -> `약 4,500㎡대 (약 1,300평대)`).
 * Preserves locked legacy contract (`wave-e7-graduation-seal.test.tsx`).
 */
export function formatBlindAreaBand(sqmInput: number | string | null | undefined): string {
  const sqm = Number(String(sqmInput ?? '').replace(/,/g, ''));
  if (!Number.isFinite(sqm) || sqm <= 0) return '';
  const py = sqm / 3.305785;
  const sqmStep = sqm >= 1000 ? 100 : sqm >= 100 ? 50 : 10;
  const roundedSqm = Math.max(sqmStep, Math.floor(sqm / sqmStep) * sqmStep);
  const pyStep = py >= 1000 ? 100 : py >= 300 ? 50 : 10;
  const roundedPy = Math.max(pyStep, Math.floor(py / pyStep) * pyStep);
  return `약 ${roundedSqm.toLocaleString('ko-KR')}㎡대 (약 ${roundedPy.toLocaleString('ko-KR')}평대)`;
}

/**
 * Formats an exact area in sqm into the canonical 50/100-pyeong blind range
 * (`약 100~150평`, `약 300~400평`) shared across Web IM, Editor Preview, and PPTX (P01 F-16 · P07 G-01).
 */
export function formatCanonicalBlindAreaBand(sqmInput: number | string | null | undefined): string {
  const b = getCanonicalBlindAreaBoundsPy(sqmInput);
  return b ? b.label : '';
}

/**
 * Formats an exact area in pyeong into the canonical 50/100-pyeong blind range.
 */
export function formatBlindAreaBandFromPy(pyInput: number | string | null | undefined): string {
  const py = Number(String(pyInput ?? '').replace(/,/g, ''));
  if (!Number.isFinite(py) || py <= 0) return '';
  return formatCanonicalBlindAreaBand(py * 3.305785);
}

/**
 * Formats a blind-safe unit price range per pyeong from askingPrice (KRW or manwon)
 * and exact area (sqm), preventing back-calculation of exact land/GFA area.
 */
export function formatCanonicalBlindUnitPriceRangePerPy(
  askingPriceManwon: number | string | null | undefined,
  sqmInput: number | string | null | undefined,
): string {
  const askMan = Number(String(askingPriceManwon ?? '').replace(/,/g, ''));
  const bounds = getCanonicalBlindAreaBoundsPy(sqmInput);
  if (!Number.isFinite(askMan) || askMan <= 0 || !bounds || bounds.minPy <= 0 || bounds.maxPy < bounds.minPy) {
    return '상세 공개 시 제공';
  }
  const rawLo = askMan / bounds.maxPy;
  const rawHi = askMan / bounds.minPy;
  const fmtBound = (v: number, mode: 'floor' | 'ceil'): string => {
    if (v >= 10_000) {
      const eok = mode === 'floor' ? Math.floor((v / 10_000) * 10) / 10 : Math.ceil((v / 10_000) * 10) / 10;
      const whole = Math.floor(eok);
      const remMan = Math.round((eok - whole) * 10) * 1000;
      return remMan > 0 ? `${whole.toLocaleString('ko-KR')}억 ${remMan.toLocaleString('ko-KR')}만` : `${whole.toLocaleString('ko-KR')}억`;
    }
    const man = mode === 'floor' ? Math.max(100, Math.floor(v / 100) * 100) : Math.max(200, Math.ceil(v / 100) * 100);
    return `${man.toLocaleString('ko-KR')}만`;
  };
  return `약 ${fmtBound(rawLo, 'floor')}~${fmtBound(rawHi, 'ceil')} 원/평`;
}

/**
 * Scrubs compound and standalone exact area tokens (`약 360평(1,190.08㎡)`,
 * `396.69㎡ (약 120평)`, `연면적 약 420평`, `연 360평`, `1,388.43㎡`) into the single
 * canonical blind area band without leaving duplicate preceding `약 N평`.
 */
export function scrubExactAreasInProse(text: string): string {
  let out = String(text || '');
  if (!out) return out;
  const sqmBand = (numRaw: string): string | null => {
    const sqm = parseFloat(String(numRaw).replace(/,/g, ''));
    if (!Number.isFinite(sqm) || sqm < 20) return null;
    return formatCanonicalBlindAreaBand(sqm) || null;
  };
  const pyBand = (numRaw: string): string | null => {
    const py = parseFloat(String(numRaw).replace(/,/g, ''));
    if (!Number.isFinite(py) || py < 5) return null;
    return formatBlindAreaBandFromPy(py) || null;
  };

  // 1) "약 360평(1,190.08㎡)" or "약 420평(약 400~500평)"
  out = out.replace(
    /(?:약\s*)?([\d,]+(?:\.\d+)?)\s*평\s*\(\s*(?:약\s*)?(?:[\d,]+(?:\.\d+)?\s*(?:㎡|m2|m²)|[\d,]+\s*~\s*[\d,]+\s*평(?:\s*대)?)\s*\)/gi,
    (_m, pyNum: string) => pyBand(pyNum) ?? _m,
  );
  // 2) "396.69㎡ (약 120평)" or "1,388.43㎡(420평)"
  out = out.replace(
    /(?:약\s*)?([\d,]+(?:\.\d+)?)\s*(?:㎡|m2|m²)\s*\(\s*(?:약\s*)?[\d,]+(?:\.\d+)?\s*평\s*\)/gi,
    (_m, sqmNum: string) => sqmBand(sqmNum) ?? _m,
  );
  // 3) Standalone "1,388.43㎡"
  out = out.replace(
    /(?:약\s*)?([\d,]+(?:\.\d+)?)\s*(?:㎡|m2|m²)(?!\s*[~])/gi,
    (_m, sqmNum: string) => sqmBand(sqmNum) ?? _m,
  );
  // 4) Standalone "연면적 약 420평", "대지 120평", "연 360평", "약 360평" (skip ranges/bounds like "300~400평", "400평대", "50평 미만")
  out = out.replace(
    /(연면적|대지면적|대지|연)?(\s*)(?:약\s*)?([\d,]+(?:\.\d+)?)\s*평(?!\s*(?:[~대]|당|미만|이상|초과|이하))/gi,
    (_m, prefix: string | undefined, sp: string, pyNum: string, offset: number, full: string) => {
      const prevChar = offset > 0 ? full[offset - 1] : '';
      if (prevChar === '~' || prevChar === '-') return _m;
      const b = pyBand(pyNum);
      if (!b) return _m;
      return `${prefix || ''}${sp || ''}${b}`;
    },
  );
  return out
    .replace(/(\b약\s*[\d,]+\s*~\s*[\d,]+\s*평)\s*\(\s*\1\s*\)/g, '$1')
    .replace(/약\s+약\s+/g, '약 ');
}

/**
 * Formats an exact official land price (KRW/sqm) into a blind-safe rounded band
 * (e.g. `26,880,000원/㎡` -> `㎡당 약 2,600만 원대 (평당 약 8,800만 원대)`).
 */
export function formatBlindOfficialLandPriceBand(wonSqmInput: number | string | null | undefined): string {
  const wonSqm = Number(String(wonSqmInput ?? '').replace(/,/g, ''));
  if (!Number.isFinite(wonSqm) || wonSqm <= 0) return '';
  const sqmMan = wonSqm / 10_000;
  const pyMan = (wonSqm * 3.305785) / 10_000;
  const step = sqmMan >= 1000 ? 100 : sqmMan >= 100 ? 50 : 10;
  const roundedSqmMan = Math.max(step, Math.floor(sqmMan / step) * step);
  const pyStep = pyMan >= 1000 ? 100 : pyMan >= 100 ? 50 : 10;
  const roundedPyMan = Math.max(pyStep, Math.floor(pyMan / pyStep) * pyStep);
  return `㎡당 약 ${roundedSqmMan.toLocaleString('ko-KR')}만 원대 (평당 약 ${roundedPyMan.toLocaleString('ko-KR')}만 원대)`;
}

/**
 * 공개 카피(IM 핵심 장점·AI 팩트시트·서술문)에서 상세 지번/번지/외 N필지를 제거합니다.
 * 면적(435㎡)·층수·주차·도보·가격·연도 수치는 보존합니다. (브라우저·서버 공용 순수 함수)
 */
export function stripLotNumberForPublicCopy(raw?: string | null): string {
  const input = String(raw ?? '');
  if (!input) return '';
  return input
    .replace(
      /(?!(?:렌트프|프|관|수|권|금|복|유|불|정|처|분|심|원|합|세|감|영|대|격|괴|성)리(?=\s))([가-힣0-9]+(?:동|로)\s*\d+가|[가-힣]+(?:동|읍|면|리|대로|번길|로|길))\s+(?:산\s*)?\d+(?:-\d+)?(?:\s*번지)?(?:\s*[,/·]\s*(?:산\s*)?\d+(?:-\d+)?(?:\s*번지)?)*(?:\s*외\s*\d*\s*필지)?(?!\s*(?:~|～|개월|년|일|평|㎡|%|대|호|층))/g,
      '$1',
    )
    // Do NOT strip ISO/calendar dates like "2019-05-30" or "2019-05" fragments (F-09)
    .replace(
      /(?<![가-힣0-9.,-])(?:산\s*)?\d{1,5}-\d{1,5}(?![0-9-])(?:\s*번지)?(?!\s*(?:층|평|억|만|원|%|년|월|일|호|대|개월|m|㎡))/g,
      (match) => (/^(?:19|20)\d{2}-(?:0?[1-9]|1[0-2])$/.test(match) ? match : ''),
    )
    .replace(/(?<![가-힣0-9])(?:산\s*)?\d{1,5}\s*번지/g, '')
    .replace(/\s{2,}/g, ' ')
    .trim();
}

const KOREAN_PARTICLE_TAIL_RE =
  /^(?:에서|으로|부터|까지|이나|처럼|보다|마저|조차|밖에|와|과|은|는|이|가|을|를|의|에|도|로|만|등|및|외|나)(?=$|[^가-힣A-Za-z0-9])/;

function hasHangulBatchim(ch: string): boolean | null {
  if (!ch) return null;
  const code = ch.charCodeAt(0);
  if (code < 0xac00 || code > 0xd7a3) return null;
  return (code - 0xac00) % 28 !== 0;
}

/**
 * Shared boundary guard for matching tenant brand tokens in Korean prose (R-01 / PRED2-01).
 * - Blocks matching inside the middle of a longer word (`한그랑핸드`).
 * - Allows Hangul particles (`그랑핸드가`, `그랑핸드의`, `스타벅스는`, `올리브영에서`) immediately after Hangul/mixed brands.
 */
export function hasSafeTenantMatchBoundary(
  full: string,
  offset: number,
  matchLen: number,
  token: string,
): boolean {
  const prevChar = offset > 0 ? (full[offset - 1] ?? '') : '';
  if (/[가-힣A-Za-z0-9]/.test(prevChar)) return false;
  const nextSlice = full.slice(offset + matchLen);
  const nextChar = nextSlice[0] ?? '';
  if (!nextChar || !/[가-힣A-Za-z0-9]/.test(nextChar)) return true;
  if (/[가-힣]/.test(token) && KOREAN_PARTICLE_TAIL_RE.test(nextSlice)) {
    return true;
  }
  return false;
}

/**
 * Formats an ISO timestamp, Date, or YYYY-MM-DD calendar string as KST `YYYY.MM.DD` (or custom sep).
 * Prevents UTC timestamps in `00:00~08:59 KST` from rendering as the previous day (PRED3-01).
 */
export function formatDateYmdKst(raw?: string | Date | null, sep = '.'): string {
  if (typeof raw === 'string') {
    const trimmed = raw.trim();
    if (/^\d{4}[-./]\d{2}[-./]\d{2}$/.test(trimmed)) {
      return trimmed.replace(/[-./]/g, sep);
    }
    if (trimmed) {
      const ms = Date.parse(trimmed);
      if (Number.isFinite(ms)) {
        return new Date(ms + 9 * 3_600_000).toISOString().slice(0, 10).replace(/-/g, sep);
      }
    }
  } else if (raw instanceof Date && Number.isFinite(raw.getTime())) {
    return new Date(raw.getTime() + 9 * 3_600_000).toISOString().slice(0, 10).replace(/-/g, sep);
  }
  return new Date(Date.now() + 9 * 3_600_000).toISOString().slice(0, 10).replace(/-/g, sep);
}

/**
 * Masks an exact completion year or ISO date (`2019-05-30` -> `2010년대 후반`) for blind disclosure.
 */
export function bracketYearDecadeLabel(input: number | string | null | undefined): string {
  const yr =
    typeof input === 'number'
      ? input
      : (() => {
          const m = String(input ?? '').match(/(19\d{2}|20\d{2})/);
          return m ? Number(m[1]) : NaN;
        })();
  if (!Number.isFinite(yr) || yr < 1900 || yr > 2100) return '';
  const decade = Math.floor(yr / 10) * 10;
  const rem = yr % 10;
  const half = rem <= 3 ? '초반' : rem <= 6 ? '중반' : '후반';
  return `${decade}년대 ${half}`;
}

/**
 * Collapses repeated blind tenant placeholder tokens (e.g. `임차업종·임차업종·임차업종` -> `복수 임차인`).
 * Client-safe SSOT shared by Web IM, Editor preview, and PPTX/PDF renderers.
 */
export function collapseRepeatedBlindTenantPlaceholders(text: string): string {
  if (!text) return text;
  return text
    .replace(
      /(?:약\s*\d[\d,~-]*평\s*)?(?:임차업종|상호\s*비공개)(?:\s*[·,/]\s*(?:약\s*\d[\d,~-]*평\s*)?(?:임차업종|상호\s*비공개))+(?:에게|이|가|은|는|을|를)?/g,
      (m) => {
        const tailM = m.match(/(에게|이|가|은|는|을|를)$/);
        return `복수 임차인${tailM ? tailM[1] : ''}`;
      },
    )
    .replace(/임차업종(?:\s+임차업종)+/g, '임차업종');
}

/**
 * Index-safe tenant replacement that adjusts batchim-sensitive Korean particles
 * (e.g. `그랑핸드가` -> `임차업종이`, `스타벅스는` -> `임차업종은`).
 */
export function replaceTenantBrandInKoreanProse(
  raw: string,
  token: string,
  replacement: string,
): string {
  const trimmed = token.trim();
  if (!raw || trimmed.length < 2) return raw;
  const escaped = trimmed.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const re = new RegExp(escaped, 'gi');
  const repHasBatchim = hasHangulBatchim(replacement.trim().slice(-1));
  let result = '';
  let lastIdx = 0;
  for (const m of raw.matchAll(re)) {
    const idx = m.index ?? 0;
    const matchText = m[0];
    if (idx < lastIdx) continue;
    if (!hasSafeTenantMatchBoundary(raw, idx, matchText.length, trimmed)) continue;
    result += raw.slice(lastIdx, idx) + replacement;
    let endIdx = idx + matchText.length;
    const nextSlice = raw.slice(endIdx);
    const pMatch = nextSlice.match(KOREAN_PARTICLE_TAIL_RE);
    if (pMatch && repHasBatchim !== null) {
      const p = pMatch[0];
      let adjusted = p;
      if (p === '가' || p === '이') adjusted = repHasBatchim ? '이' : '가';
      else if (p === '는' || p === '은') adjusted = repHasBatchim ? '은' : '는';
      else if (p === '를' || p === '을') adjusted = repHasBatchim ? '을' : '를';
      else if (p === '와' || p === '과') adjusted = repHasBatchim ? '과' : '와';
      else if (p === '로' || p === '으로') adjusted = repHasBatchim ? '으로' : '로';
      else if (p === '나' || p === '이나') adjusted = repHasBatchim ? '이나' : '나';
      result += adjusted;
      endIdx += p.length;
    }
    lastIdx = endIdx;
  }
  result += raw.slice(lastIdx);
  return result;
}

/**
 * Non-inflating lower-bound blind parking label (never rounds UP e.g. 7 -> 10 or 12 -> 15).
 * `< 5 -> '5대 미만'`, `5..9 -> '5대 이상'`, `>= 10 -> '${Math.floor(n/5)*5}대 이상'`.
 */
export function formatNonInflatingBlindParking(count: number): string {
  const cnt = Math.round(Number(count) || 0);
  if (!Number.isFinite(cnt) || cnt <= 0) return '';
  if (cnt < 5) return '5대 미만';
  if (cnt < 10) return '5대 이상';
  return `${Math.floor(cnt / 5) * 5}대 이상`;
}

/**
 * Masks exact parking counts (including `차량 N대 수용`), exact approval years, and exact areas
 * inside blind IM highlight prose (ChatGPT T2-06, Claude T2-03/T2-04).
 * Already-banded ranges (e.g. `50~100평`, `5대 미만`, `10대 이상`) are preserved.
 */
export function maskBlindHighlightSpecProse(raw?: string | null): string {
  const input = String(raw ?? '');
  if (!input) return '';
  return input
    // Exact approval year -> decade half label (e.g. "2019년 준공" -> "2010년대 후반 사용승인")
    .replace(
      /\b(19\d{2}|20\d{2})\s*년(?:\s*\d{1,2}\s*월(?:\s*\d{1,2}\s*일)?)?\s*(준공|사용승인|신축)/g,
      (_m, yrStr: string, tail: string) => {
        const yr = parseInt(yrStr, 10);
        const dl = bracketYearDecadeLabel(yr);
        if (!dl) return _m;
        return `${dl} ${tail === '신축' ? '준공' : '사용승인'}`;
      },
    )
    // Exact parking / vehicle counts (skip already-banded "5대 미만" / "N대 이상" / "약 N대 내외")
    .replace(
      /((?:주차|차량)\s*(?:가능\s*|총\s*)?)(\d+)\s*대(?!\s*(?:미만|이상|내외|대))/g,
      (_m, prefix: string, cntStr: string) => {
        const cnt = parseInt(cntStr, 10);
        const label = formatNonInflatingBlindParking(cnt);
        if (!label) return _m;
        return `${prefix}${label}`;
      },
    )
    // Exact parenthesized or standalone sqm values inside prose (skip ranges with ~)
    .replace(
      /(?<![~～\-]\s*)(\d[\d,.]*)\s*(?:㎡|m²|m2)(?!\s*(?:[~～\-]|대\b))/gi,
      (_m, numStr: string) => {
        const sqm = parseFloat(numStr.replace(/,/g, ''));
        if (!Number.isFinite(sqm) || sqm <= 0) return _m;
        return formatCanonicalBlindAreaBand(sqm);
      },
    );
}


