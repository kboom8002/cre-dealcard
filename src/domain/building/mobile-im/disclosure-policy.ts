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
      /^(?:올근생|근생|꼬마|신축|신축급|수익형|수익|상업용|업무용|업무시설|오피스|사옥형|사옥용|임대형|개발형|투자형|밸류애드|리모델링|코너|역세권|초역세권|역도보권|대로변|소형|중소형|대형|메디컬|근린생활|근린생활시설|근린상가|상가|매각|임대|공실|일부공실|전층공실|부분공실|만실|명도|단독|복합|구축|주거용|다세대|해당|본건|샘플|예시|테스트)$/;
    const ADMIN_REGION_PREFIX_RE = /^[가-힣0-9]{1,10}(?:동(?:\d+가)?|구|시|군|읍|면|리|역|역세권|도보권)$/;
    masked = masked.replace(
      /(?<![가-힣])(?:(?:THE|The)[\s.]+)?[A-Za-z가-힣0-9.·-]{2,14}\s*(?:빌딩|프라자|플라자|타워|스퀘어|센터|하우스|펠리스|팰리스|캐슬|맨션|파크|몰|회관)/gi,
      (match) => {
        const suffixMatch = match.match(/(빌딩|프라자|플라자|타워|스퀘어|센터|하우스|펠리스|팰리스|캐슬|맨션|파크|몰|회관)$/i);
        const base = match
          .replace(/\s*(?:빌딩|프라자|플라자|타워|스퀘어|센터|하우스|펠리스|팰리스|캐슬|맨션|파크|몰|회관)$/i, '')
          .trim();
        if (!base || GENERIC_BLDG_PREFIXES.test(base) || ADMIN_REGION_PREFIX_RE.test(base)) {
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
    masked = masked.replace(/\b(?:산\s*)?\d{1,4}-\d{1,4}(?:\s*번지)?\b/g, '');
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
  '(?!(?:전|측|이|후|양|정|배|단|평|방|표|지|도|화)면(?![가-힣A-Za-z0-9]))(?!(?:매매|평당|분양|감정|공시지|실거래|상|자|단|호)가(?![가-힣A-Za-z0-9]))';
const NON_UNIT_AFTER_NUM =
  '(?![0-9.,-]*(?:m|cm|mm|km|㎡|평|차선|차로|층|호|분|초|%|년|월|일|억|만|원|배|개|대|곳|개소|건|실|명|세대|필지))';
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
    .replace(/\s+외\s+\d+\s*필지\s*$/g, '')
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

  if (isVacant) {
    return { tenant: '공실', use: extractCleanUseWithoutTenant(rawUse, rawTenant) || '-' };
  }
  if (isOwner) {
    const cu = extractCleanUseWithoutTenant(rawUse, rawTenant);
    return { tenant: '자가사용', use: cu && cu !== '자가사용' ? cu : '-' };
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
 * Formats an exact area in sqm into a blind-safe rounded range so `'동까지만 공개'`
 * mode never exposes exact cadastral decimal figures (e.g. `4,593.1㎡` -> `약 4,500㎡대 (약 1,300평대)`).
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
      /([가-힣0-9]+(?:동|로)\s*\d+가|[가-힣]+(?:동|읍|면|리|대로|번길|로|길))\s+(?:산\s*)?\d+(?:-\d+)?(?:\s*번지)?(?:\s*[,/·]\s*(?:산\s*)?\d+(?:-\d+)?(?:\s*번지)?)*(?:\s*외\s*\d*\s*필지)?/g,
      '$1',
    )
    .replace(
      /(?<![가-힣0-9.,])(?:산\s*)?\d{1,5}-\d{1,5}(?:\s*번지)?(?!\s*(?:층|평|억|만|원|%|년|월|일|호|대|개월|m|㎡))/g,
      '',
    )
    .replace(/(?<![가-힣0-9])(?:산\s*)?\d{1,5}\s*번지/g, '')
    .replace(/\s{2,}/g, ' ')
    .trim();
}

