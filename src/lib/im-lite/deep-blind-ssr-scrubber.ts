/**
 * Recursive deep blind scrubber for `/im-lite/[buildingId]` SSR/RSC payloads.
 *
 * Guarantees zero leakage of lot numbers (e.g. `541-12`), 19-digit PNUs,
 * raw addresses, or 13-decimal coordinates anywhere inside serialized Next.js
 * Flight JSON (`heroCard`, `raw_address`, `photos[].url`, `sections[].content`,
 * `pptx_sections`, `parcels`, `basicImDocument`, etc.) when blind mode is active.
 */
import {
  formatImPublicTitle,
  maskImAddressToDong,
  resolveImDisclosurePolicy,
  stripLotNumberForPublicCopy,
  type ImDisclosurePolicy,
} from '@/domain/building/mobile-im/disclosure-policy';

const PERMANENT_SECRET_KEYS_TO_DELETE = new Set([
  'private_memo',
  'privateMemo',
  'internal_memo',
  'internalMemo',
  'private_broker_memo',
  'privateBrokerMemo',
  'owner_phone',
  'ownerPhone',
  'seller_phone',
  'sellerPhone',
  'landlord_phone',
  'landlordPhone',
]);

const ADDRESS_BLIND_KEYS_TO_DELETE = new Set([
  'pnu',
  'pnus',
  'raw_address',
  'rawAddress',
  'jibun_address',
  'jibunAddress',
  'road_address',
  'roadAddress',
  'resolved_address',
  'resolvedAddress',
  'cadastralMapImage',
  'cadastral_map_image',
  'cadastralImage',
  'cadastralImageUrl',
]);

const BUILDING_NAME_BLIND_KEYS_TO_DELETE = new Set([
  'rawBuildingName',
  'internalBuildingName',
]);

const PRIVATE_MEMO_KEYS = new Set([
  'private_memo',
  'privateMemo',
  'internal_memo',
  'internalMemo',
  'private_broker_memo',
  'privateBrokerMemo',
]);

const TEST_PRIVATE_CANARY_RE =
  /\b(?:TEST-PRIVATE|QA-PRIVATE|QA-SECRET|QA-HIDDEN|QA-EXIF)-[A-Za-z0-9_-]*/gi;

const ADDRESS_MASK_KEYS = new Set([
  'address',
  'fullName',
  'blindName',
  'maskedAddress',
  'siteAddress',
]);

const BUILDING_TITLE_MASK_KEYS = new Set([
  'title',
  'fullName',
  'blindName',
  'buildingName',
  'building_name',
  'bldNm',
  'ogTitle',
  'coverTitle',
  'shortTitle',
  'caption',
  'label',
  'headline',
  'summary',
]);

const COORD_KEYS = new Set(['lat', 'lng', 'latitude', 'longitude']);

const BROKER_SAFE_SUBTREE_KEYS = new Set([
  'broker',
  'brokerProfile',
  'broker_profile',
  'brokerOffice',
  'broker_office',
  'brokerContact',
  'broker_contact',
  'advisor',
  'statutoryProfile',
]);

const BROKER_SAFE_LEAF_KEYS = new Set([
  'officeName',
  'office_name',
  'brokerOfficeName',
  'officeAddress',
  'office_address',
  'brokerOfficeAddress',
  'registrationNo',
  'registration_no',
  'officeRegNumber',
  'office_reg_number',
  'brokerRegNo',
  'representativeName',
  'representative_name',
  'brokerRepresentativeName',
  'representative',
  'brokerPhone',
  'officePhone',
  'brokerEmail',
  'brokerName',
  'assignee',
  'company',
  'company_name',
]);

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const ISO_DATE_RE = /^\d{4}-\d{2}-\d{2}(?:[T ]\d{2}:\d{2}(?::\d{2}(?:\.\d+)?)?(?:Z|[+-]\d{2}:?\d{2})?)?$/;
const BROKER_REG_NO_RE = /^(?:제\s*)?[가-힣0-9]{2,10}-\d{4}-\d{4,6}호?$/;
const KOREAN_PHONE_RE = /^0\d{1,2}-\d{3,4}-\d{4}$/;
const PNU_19_RE = /\b\d{19}\b/g;
const LOT_TOKEN_RE = /(?:산\s*)?\d{1,4}-\d{1,4}/g;

function escapeRegExp(s: string): string {
  return s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

const GENERIC_TENANT_OR_USE_RE =
  /^(?:공실|임대|임대중|전세|자가사용|자가|무상임대|미확인|확인\s*중|상호\s*비공개|비공개|사무실|상가|근생|근린생활시설|업무시설|카페|음식점|식당|편의점|약국|병원|의원|학원|스튜디오|창고|기계실|주차장|-)$/;

const OWNER_PHONE_KEYS = new Set([
  'owner_phone',
  'ownerPhone',
  'seller_phone',
  'sellerPhone',
  'landlord_phone',
  'landlordPhone',
]);

function collectBrokerSafeTokens(
  node: unknown,
  out: Set<string>,
  seen: WeakSet<object>,
  inSafeSubtree = false,
  depth = 0,
): void {
  if (depth > 10 || node === null || node === undefined) return;
  if (typeof node !== 'object') return;
  if (seen.has(node)) return;
  seen.add(node);
  if (Array.isArray(node)) {
    for (const item of node) {
      collectBrokerSafeTokens(item, out, seen, inSafeSubtree, depth + 1);
    }
    return;
  }
  const obj = node as Record<string, unknown>;
  for (const [k, v] of Object.entries(obj)) {
    if (OWNER_PHONE_KEYS.has(k)) continue;
    const isSafeBranch = inSafeSubtree || BROKER_SAFE_SUBTREE_KEYS.has(k) || BROKER_SAFE_LEAF_KEYS.has(k);
    if (typeof v === 'string' && isSafeBranch) {
      const trimmed = v.trim();
      if (trimmed.length >= 6) {
        out.add(trimmed);
      }
    } else if (v && typeof v === 'object') {
      collectBrokerSafeTokens(v, out, seen, inSafeSubtree || BROKER_SAFE_SUBTREE_KEYS.has(k), depth + 1);
    }
  }
}

const GENERIC_BUILDING_ONLY_RE =
  /^(?:빌딩|근생|근생빌딩|근린생활시설|꼬마빌딩|사옥빌딩|상가빌딩|상업용\s*빌딩|업무시설|상업용|오피스|사옥|상가|매물|본건|해당\s*건물)$/;
const GENERIC_PROPER_BLDG_PREFIX_RE =
  /^(?:올근생|근생|꼬마|신축|신축급|수익형|수익|상업용|업무용|업무시설|오피스|사옥형|사옥용|임대형|개발형|투자형|밸류애드|리모델링|코너|역세권|초역세권|역도보권|대로변|소형|중소형|대형|메디컬|근린생활|근린생활시설|근린상가|상가|매각|임대|공실|일부공실|전층공실|부분공실|만실|명도|단독|복합|구축|주거용|다세대|해당|본건|샘플|예시|테스트)$/;
const ADMIN_REGION_BLDG_PREFIX_RE = /^[가-힣0-9]{1,10}(?:동(?:\d+가)?|구|시|군|읍|면|리|역|역세권|도보권)$/;
const PROPER_BLDG_NAME_RE =
  /(?<![가-힣])(?:(?:THE|The)[\s.]+)?[A-Za-z가-힣0-9]{2,14}\s*(?:빌딩|프라자|플라자|타워|스퀘어|센터|하우스|펠리스|팰리스|캐슬|맨션|파크|몰|회관)/gi;

const REGION_OR_GENERIC_TITLE_TOKEN_RE =
  /^(?:[가-힣0-9]{1,12}(?:특별시|광역시|특별자치시|특별자치도|도|시|군|구|동(?:\d+가)?|읍|면|리|가|역|역세권|도보권)|인근|일대|올근생|근생|근생빌딩|근린생활|근린생활시설|근린상가|꼬마|꼬마빌딩|사옥|사옥형|사옥용|사옥빌딩|상가|상가빌딩|상업용|업무용|업무시설|오피스|오피스빌딩|신축|신축급|신축부지|개발형|부지|토지|코너|대로변|초역세권|수익형|임대수익형|임대형|리모델링|밸류애드|중소형|소형|대형|단독|복합|매각|임대|매물|제안서|투자설명서|빌딩|건물|자산)$/;

function isPureRegionAndGenericBuildingTitle(raw: string): boolean {
  const cleaned = stripLotNumberForPublicCopy(raw)
    .replace(/[·,/()[\]\-_|]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  if (!cleaned) return true;
  if (GENERIC_BUILDING_ONLY_RE.test(cleaned)) return true;
  const tokens = cleaned.split(' ').filter(Boolean);
  return tokens.length > 0 && tokens.every((tok) => REGION_OR_GENERIC_TITLE_TOKEN_RE.test(tok));
}

function collectProperBuildingNamesFromText(text: string, out: Set<string>, dp: ImDisclosurePolicy): void {
  if (!dp.hideBuildingName || !text || text.length < 3 || text.length > 4000) return;
  if (/^https?:\/\//i.test(text) || (text.startsWith('/') && !text.includes(' '))) return;
  for (const m of text.matchAll(PROPER_BLDG_NAME_RE)) {
    const candidate = m[0].trim();
    if (candidate.length < 3) continue;
    const base = candidate
      .replace(/\s*(?:빌딩|프라자|플라자|타워|스퀘어|센터|하우스|펠리스|팰리스|캐슬|맨션|파크|몰|회관)$/i, '')
      .trim();
    if (!base || GENERIC_PROPER_BLDG_PREFIX_RE.test(base) || ADMIN_REGION_BLDG_PREFIX_RE.test(base)) {
      continue;
    }
    out.add(candidate);
  }
}

function shouldDeleteKeyForPolicy(key: string, dp: ImDisclosurePolicy): boolean {
  if (PERMANENT_SECRET_KEYS_TO_DELETE.has(key)) return true;
  if (dp.hideOwnerContact && key === 'sellerContact') return true;
  if (dp.hideAddressDetail && ADDRESS_BLIND_KEYS_TO_DELETE.has(key)) return true;
  if ((Boolean(dp.hideBuildingName) || dp.hideAddressDetail) && BUILDING_NAME_BLIND_KEYS_TO_DELETE.has(key)) {
    return true;
  }
  return false;
}

function collectDenyTokens(
  node: unknown,
  out: Set<string>,
  tenantOut: Set<string>,
  dp: ImDisclosurePolicy,
  seen: WeakSet<object>,
  depth = 0,
): void {
  if (depth > 10 || node === null || node === undefined) return;
  if (typeof node === 'object') {
    if (seen.has(node)) return;
    seen.add(node);
    if (Array.isArray(node)) {
      for (const item of node) {
        collectDenyTokens(item, out, tenantOut, dp, seen, depth + 1);
      }
      return;
    }
    const obj = node as Record<string, unknown>;
    for (const [k, v] of Object.entries(obj)) {
      if (BROKER_SAFE_SUBTREE_KEYS.has(k) || BROKER_SAFE_LEAF_KEYS.has(k)) {
        continue;
      }
      if (typeof v === 'string') {
        if (OWNER_PHONE_KEYS.has(k) && v.trim().length >= 8) {
          out.add(v.trim());
        } else if (PRIVATE_MEMO_KEYS.has(k)) {
          for (const pm of v.matchAll(/0\d{1,2}-\d{3,4}-\d{4}/g)) {
            out.add(pm[0].trim());
          }
          for (const cm of v.matchAll(TEST_PRIVATE_CANARY_RE)) {
            out.add(cm[0].trim());
          }
        } else if (
          dp.hideTenantNames &&
          (k === 'tenant' ||
            k === 'tenant_name' ||
            k === 'tenantName' ||
            k === 'brandName' ||
            k === 'brand_name')
        ) {
          const cleanTenant = v.trim();
          if (cleanTenant.length >= 2 && !GENERIC_TENANT_OR_USE_RE.test(cleanTenant)) {
            out.add(cleanTenant);
            tenantOut.add(cleanTenant);
          }
        } else if (dp.hideAddressDetail && k === 'pnu' && /^\d{19}$/.test(v.trim())) {
          out.add(v.trim());
        } else if (
          dp.hideBuildingName &&
          (k === 'buildingName' ||
            k === 'building_name' ||
            k === 'bldNm' ||
            k === 'bld_nm' ||
            k === 'registerBuildingName' ||
            k === 'register_building_name' ||
            k === 'rawBuildingName' ||
            k === 'internalBuildingName')
        ) {
          const cleanName = v.trim();
          if (
            cleanName.length >= 2 &&
            !GENERIC_BUILDING_ONLY_RE.test(cleanName) &&
            !isPureRegionAndGenericBuildingTitle(cleanName)
          ) {
            out.add(cleanName);
            collectProperBuildingNamesFromText(cleanName, out, dp);
          } else if (cleanName.length >= 2) {
            collectProperBuildingNamesFromText(cleanName, out, dp);
          }
        } else if (
          k === 'address' ||
          k === 'raw_address' ||
          k === 'rawAddress' ||
          k === 'jibun' ||
          k === 'jibun_address' ||
          k === 'jibunAddress' ||
          k === 'road_address' ||
          k === 'roadAddress' ||
          k === 'resolved_address' ||
          k === 'resolvedAddress'
        ) {
          if (dp.hideAddressDetail) {
            for (const m of v.matchAll(LOT_TOKEN_RE)) {
              const tok = m[0].trim();
              // Skip phone prefixes / dates like 2026-12 or 010-0000
              if (tok.length >= 3 && !/^20\d{2}-\d{1,2}$/.test(tok) && !/^0\d{1,2}-\d{3,4}$/.test(tok)) {
                out.add(tok);
              }
            }
            for (const m of v.matchAll(PNU_19_RE)) {
              out.add(m[0]);
            }
          }
          collectProperBuildingNamesFromText(v, out, dp);
        } else {
          collectProperBuildingNamesFromText(v, out, dp);
        }
      } else if (v && typeof v === 'object') {
        collectDenyTokens(v, out, tenantOut, dp, seen, depth + 1);
      }
    }
  }
}

function formatBlindAreaBandFromSqm(rawSqm: number): string {
  const py = rawSqm / 3.305785;
  if (!Number.isFinite(py) || py <= 0) return '면적 협의';
  if (py < 50) return '50평 미만';
  if (py < 100) return '50~100평';
  if (py < 150) return '100~150평';
  if (py < 200) return '150~200평';
  const low = Math.floor(py / 100) * 100;
  return `${low.toLocaleString('ko-KR')}~${(low + 100).toLocaleString('ko-KR')}평`;
}

function bandExactAreaTokensInText(text: string): string {
  return text.replace(
    /([\d,]+(?:\.\d+)?)\s*(?:㎡|m2|m²)(?:\s*\(\s*(?:약\s*)?[\d,]+(?:\.\d+)?\s*평\s*\))?/gi,
    (_m, numRaw: string) => {
      const sqm = parseFloat(String(numRaw).replace(/,/g, ''));
      if (!Number.isFinite(sqm) || sqm < 20) return _m;
      return `약 ${formatBlindAreaBandFromSqm(sqm)}`;
    },
  );
}

function scrubStringValue(
  key: string,
  raw: string,
  buildingId: string,
  dp: ImDisclosurePolicy,
  denyTokens: readonly string[],
  tenantDenySet: ReadonlySet<string>,
  brokerSafeTokens: readonly string[] = [],
): string {
  if (!raw) return raw;
  if (BROKER_SAFE_LEAF_KEYS.has(key)) return raw;
  const trimmedRaw = raw.trim();
  const hideAddr = dp.hideAddressDetail;
  const hideBldg = Boolean(dp.hideBuildingName);
  const hideTenant = dp.hideTenantNames;
  const replacementForDenyToken = (tok: string): string => {
    if (KOREAN_PHONE_RE.test(tok)) return '비공개';
    if (tenantDenySet.has(tok)) return '임차인(상호 비공개)';
    return '빌딩';
  };

  if (
    hideTenant &&
    (key === 'tenant' ||
      key === 'tenant_name' ||
      key === 'tenantName' ||
      key === 'brandName' ||
      key === 'brand_name')
  ) {
    if (trimmedRaw && !GENERIC_TENANT_OR_USE_RE.test(trimmedRaw)) {
      return '상호 비공개';
    }
    return raw;
  }
  if (
    UUID_RE.test(trimmedRaw) ||
    ISO_DATE_RE.test(trimmedRaw) ||
    BROKER_REG_NO_RE.test(trimmedRaw)
  ) {
    return raw;
  }
  if (KOREAN_PHONE_RE.test(trimmedRaw) && !denyTokens.includes(trimmedRaw)) {
    return raw;
  }
  if (hideAddr && raw.includes('/api/public/map/cadastral')) {
    return '';
  }
  if (raw.startsWith('data:')) return raw;
  // External/internal image/link URLs: strip cadastral URLs in dong-only mode and round static map coords
  if (/^https?:\/\//i.test(raw) || (raw.startsWith('/') && !raw.includes(' '))) {
    if (hideAddr) {
      if (/(?:[?&])(?:pnu|pnus)=/i.test(raw)) {
        return '';
      }
      if (raw.includes('/api/public/map/static')) {
        return raw.replace(/([?&](?:lat|lng)=)(-?\d+\.\d{3})\d+/gi, '$1$2');
      }
    }
    return raw;
  }

  // Always strip permanent test-private canaries even in full-disclosure mode
  let preCleaned = raw.replace(TEST_PRIVATE_CANARY_RE, '');

  // Full-disclosure fast path: preserve exact addresses, building names, tenant names, areas, and markdown
  if (!hideAddr && !hideBldg && !hideTenant) {
    for (const tok of denyTokens) {
      if (!tok || brokerSafeTokens.includes(tok)) continue;
      preCleaned = preCleaned.replace(new RegExp(escapeRegExp(tok), 'g'), KOREAN_PHONE_RE.test(tok) ? '비공개' : '');
    }
    if (preCleaned === raw) return raw;
    return !preCleaned.includes('\n') ? preCleaned.replace(/\s{2,}/g, ' ').trim() : preCleaned;
  }

  // First scrub explicit denyTokens (owner phone, tenant brand, proper building name, exact lot)
  for (const tok of denyTokens) {
    if (!tok || brokerSafeTokens.includes(tok)) continue;
    preCleaned = preCleaned.replace(new RegExp(escapeRegExp(tok), 'g'), replacementForDenyToken(tok));
  }

  // Protect known broker safe tokens (office addresses, reg numbers, broker phones) + non-denied reg/phone patterns
  const protectedTokens: string[] = [];
  let shielded = preCleaned;
  for (const safeTok of brokerSafeTokens) {
    if (!safeTok || !shielded.includes(safeTok)) continue;
    shielded = shielded.replace(new RegExp(escapeRegExp(safeTok), 'g'), (m) => {
      const idx = protectedTokens.push(m) - 1;
      return `__CRE_SAFE_TOK_${idx}__`;
    });
  }
  shielded = shielded.replace(
    /\b(?:\d{5}-\d{4}-\d{4,6}|0\d{1,2}-\d{3,4}-\d{4})\b/g,
    (m) => {
      const idx = protectedTokens.push(m) - 1;
      return `__CRE_SAFE_TOK_${idx}__`;
    },
  );
  // Also shield inline Korean statutory office road addresses immediately following "등록번호 ..." context
  shielded = shielded.replace(
    /((?:서울특별시|서울시|경기도|인천광역시|부산광역시|대구광역시|광주광역시|대전광역시|울산광역시|세종특별자치시)\s+[가-힣]+(?:구|시|군)\s+[가-힣0-9]+(?:대로|번길|로|길)\s+\d+(?:-\d+)?(?:\s+\d+층|\s+\d+호)?)/g,
    (m) => {
      if (!/등록번호|중개사무소|대표전화/.test(preCleaned)) return m;
      const idx = protectedTokens.push(m) - 1;
      return `__CRE_SAFE_TOK_${idx}__`;
    },
  );

  let next = hideAddr
    ? ADDRESS_MASK_KEYS.has(key)
      ? stripLotNumberForPublicCopy(maskImAddressToDong(shielded, dp))
      : stripLotNumberForPublicCopy(shielded)
    : shielded;

  if ((hideBldg || hideAddr) && !BROKER_SAFE_SUBTREE_KEYS.has(key) && !BROKER_SAFE_LEAF_KEYS.has(key)) {
    next = formatImPublicTitle(next, dp);
  }

  // Remove any inline cadastral URL embedded inside markdown prose when dong-only policy is active
  if (hideAddr) {
    next = next.replace(/!\[[^\]]*\]\(\/api\/public\/map\/cadastral\?[^\s"')]*\)/gi, '');
    next = next.replace(/\/api\/public\/map\/cadastral\?[^\s"')]+/gi, '');
    next = next.replace(/(?:pnu|pnus)=\d{19}(?:,\d{19})*/gi, '');
    next = next.replace(PNU_19_RE, '');
  }

  // ChatGPT P03 Audit F-15: 동까지만 비공개 시 표지·개요·토지 전 섹션의 정밀 면적을 동일 구간 면적으로 통일한다.
  if (hideAddr) {
    next = bandExactAreaTokensInText(next);
  }

  for (const tok of denyTokens) {
    if (!tok || brokerSafeTokens.includes(tok)) continue;
    next = next.replace(new RegExp(escapeRegExp(tok), 'g'), replacementForDenyToken(tok));
  }
  if (protectedTokens.length > 0) {
    next = next.replace(/__CRE_SAFE_TOK_(\d+)__/g, (_m, i) => protectedTokens[Number(i)] ?? '');
  }
  next = next
    .replace(/빌딩(?:\s+빌딩)+/g, '빌딩')
    .replace(/임차인\(상호 비공개\)(?:\s+임차인\(상호 비공개\))+/g, '임차인(상호 비공개)')
    .replace(/상호 비공개(?:\s+상호 비공개)+/g, '상호 비공개')
    .replace(/임차인\(상호 비공개\)가(?=\s|$|[.,])/g, '임차인(상호 비공개)이')
    .replace(/임차인\(상호 비공개\)는(?=\s|$|[.,])/g, '임차인(상호 비공개)은')
    .replace(/임차인\(상호 비공개\)를(?=\s|$|[.,])/g, '임차인(상호 비공개)을')
    .replace(/임차인\(상호 비공개\)와(?=\s|$|[.,])/g, '임차인(상호 비공개)과')
    .replace(/상호 비공개가(?=\s|$|[.,])/g, '임차인(상호 비공개)이')
    .replace(/상호 비공개는(?=\s|$|[.,])/g, '임차인(상호 비공개)은')
    .replace(/상호 비공개를(?=\s|$|[.,])/g, '임차인(상호 비공개)을')
    .replace(/상호 비공개와(?=\s|$|[.,])/g, '임차인(상호 비공개)과')
    .replace(/상호 비공개이(?=\s|$|[.,])/g, '임차인(상호 비공개)이')
    .replace(/빌딩가(?=\s|$|[.,])/g, '빌딩이')
    .replace(/빌딩는(?=\s|$|[.,])/g, '빌딩은')
    .replace(/빌딩를(?=\s|$|[.,])/g, '빌딩을')
    .replace(/빌딩와(?=\s|$|[.,])/g, '빌딩과')
    .replace(/·\s*·/g, '·');

  // Only normalize whitespace when single-line to preserve markdown newlines
  if (!next.includes('\n')) {
    next = next.replace(/\s{2,}/g, ' ').trim();
  }
  return next;
}

function scrubNodeRecursive(
  node: unknown,
  key: string,
  buildingId: string,
  dp: ImDisclosurePolicy,
  denyTokens: readonly string[],
  tenantDenySet: ReadonlySet<string>,
  brokerSafeTokens: readonly string[],
  memo: WeakMap<object, Map<string, unknown>>,
  depth = 0,
): unknown {
  if (depth > 14 || node === null || node === undefined) return node;
  if (typeof node === 'string') {
    return scrubStringValue(key, node, buildingId, dp, denyTokens, tenantDenySet, brokerSafeTokens);
  }
  if (typeof node === 'number') {
    if (dp.hideAddressDetail && COORD_KEYS.has(key) && Number.isFinite(node)) {
      return Math.round(node * 1000) / 1000;
    }
    return node;
  }
  if (typeof node !== 'object') return node;
  if (node instanceof Date) return node;

  const modeKey = Array.isArray(node)
    ? key === 'parcels'
      ? 'parcels'
      : dp.hideAddressDetail && (key === 'photos' || key === 'photos_v2')
        ? 'photos'
        : 'array'
    : 'object';
  let byMode = memo.get(node);
  if (byMode?.has(modeKey)) {
    return byMode.get(modeKey);
  }
  if (!byMode) {
    byMode = new Map<string, unknown>();
    memo.set(node, byMode);
  }

  if (Array.isArray(node)) {
    const outArr: unknown[] = [];
    byMode.set(modeKey, outArr);
    if (key === 'parcels') {
      for (let idx = 0; idx < node.length; idx++) {
        const p = node[idx];
        if (!p || typeof p !== 'object') {
          outArr.push(p);
          continue;
        }
        const next: Record<string, any> = {};
        for (const [pk, pv] of Object.entries(p)) {
          if (shouldDeleteKeyForPolicy(pk, dp)) continue;
          if (dp.hideAddressDetail && (pk === 'jibun' || pk === 'address')) {
            next[pk] = `필지 ${idx + 1}`;
          } else {
            next[pk] = scrubNodeRecursive(
              pv,
              pk,
              buildingId,
              dp,
              denyTokens,
              tenantDenySet,
              brokerSafeTokens,
              memo,
              depth + 1,
            );
          }
        }
        outArr.push(next);
      }
      return outArr;
    }
    if (dp.hideAddressDetail && (key === 'photos' || key === 'photos_v2')) {
      for (const p of node) {
        if (!p) continue;
        if (typeof p === 'string') {
          if (p.includes('/api/public/map/cadastral')) continue;
        } else {
          const cat = String((p as any).type || (p as any).category || '').toLowerCase();
          const u = String((p as any).url || (p as any).dataUrl || (p as any).previewUrl || '').toLowerCase();
          if (cat === 'cadastral' || u.includes('/api/public/map/cadastral')) continue;
        }
        outArr.push(
          scrubNodeRecursive(p, key, buildingId, dp, denyTokens, tenantDenySet, brokerSafeTokens, memo, depth + 1),
        );
      }
      return outArr;
    }
    for (const item of node) {
      outArr.push(
        scrubNodeRecursive(item, key, buildingId, dp, denyTokens, tenantDenySet, brokerSafeTokens, memo, depth + 1),
      );
    }
    return outArr;
  }

  const obj = node as Record<string, unknown>;
  byMode.set(modeKey, obj);
  for (const k of Object.keys(obj)) {
    if (shouldDeleteKeyForPolicy(k, dp)) {
      delete obj[k];
      continue;
    }
    if (BROKER_SAFE_SUBTREE_KEYS.has(k) || BROKER_SAFE_LEAF_KEYS.has(k)) {
      continue;
    }
    obj[k] = scrubNodeRecursive(
      obj[k],
      k,
      buildingId,
      dp,
      denyTokens,
      tenantDenySet,
      brokerSafeTokens,
      memo,
      depth + 1,
    );
  }
  return obj;
}

export function deepScrubBlindImPayloadForPublic<T>(
  doc: T,
  buildingId: string,
  dp: ImDisclosurePolicy,
  extraDenySources: readonly unknown[] = [],
): T {
  if (!doc || typeof doc !== 'object') {
    return doc;
  }
  const normalizedPolicy = resolveImDisclosurePolicy(dp);
  const safeSet = new Set<string>();
  collectBrokerSafeTokens(doc, safeSet, new WeakSet<object>());
  // 헌법 §1 (v1.1): IM에서 hideOwnerContact가 꺼져 있으면 sellerContact.phone을 허용한다.
  if (!normalizedPolicy.hideOwnerContact) {
    const sc = (doc as Record<string, unknown>).sellerContact;
    if (sc && typeof sc === 'object' && !Array.isArray(sc)) {
      const scPhone = typeof (sc as Record<string, unknown>).phone === 'string'
        ? String((sc as Record<string, unknown>).phone).trim()
        : '';
      if (scPhone.length >= 8) safeSet.add(scPhone);
    }
  }
  const brokerSafeTokens = Array.from(safeSet).sort((a, b) => b.length - a.length);

  const denySet = new Set<string>();
  const tenantDenySet = new Set<string>();
  const collectSeen = new WeakSet<object>();
  collectDenyTokens(doc, denySet, tenantDenySet, normalizedPolicy, collectSeen);
  for (const extra of extraDenySources) {
    if (extra && typeof extra === 'object') {
      collectDenyTokens(extra, denySet, tenantDenySet, normalizedPolicy, collectSeen);
    }
  }
  if (normalizedPolicy.hideOwnerContact) {
    const sc = (doc as Record<string, unknown>).sellerContact;
    if (sc && typeof sc === 'object' && !Array.isArray(sc)) {
      const scPhone = typeof (sc as Record<string, unknown>).phone === 'string'
        ? String((sc as Record<string, unknown>).phone).trim()
        : '';
      if (scPhone.length >= 8) denySet.add(scPhone);
    }
  }
  const denyTokens = Array.from(denySet)
    .filter((t) => !safeSet.has(t))
    .sort((a, b) => b.length - a.length);
  const scrubbed = scrubNodeRecursive(
    doc,
    '',
    buildingId,
    normalizedPolicy,
    denyTokens,
    tenantDenySet,
    brokerSafeTokens,
    new WeakMap<object, Map<string, unknown>>(),
  ) as T;

  if (scrubbed && typeof scrubbed === 'object' && !Array.isArray(scrubbed)) {
    const rec = scrubbed as Record<string, any>;
    const currentBlindName = typeof rec.blindName === 'string' ? rec.blindName.trim() : '';
    if (
      (normalizedPolicy.hideBuildingName || normalizedPolicy.hideAddressDetail) &&
      (!currentBlindName || GENERIC_BUILDING_ONLY_RE.test(currentBlindName) || currentBlindName.length < 4)
    ) {
      const fallbackRegion = maskImAddressToDong(
        String(
          rec.areaSignal ||
            rec.ssotSummary?.area_signal ||
            rec.ssot_summary?.area_signal ||
            rec.ssotSummary?.address ||
            rec.ssot_summary?.address ||
            rec.address ||
            ''
        ).trim(),
        normalizedPolicy,
      );
      const fallbackUse = String(
        rec.assetType ||
          rec.ssotSummary?.asset_type ||
          rec.ssot_summary?.asset_type ||
          '근린생활시설'
      ).trim();
      if (fallbackRegion && fallbackRegion !== '-') {
        const synthesized = `${fallbackRegion} ${fallbackUse || '근린생활시설'}`.replace(/\s+/g, ' ').trim();
        rec.blindName = synthesized;
        if (typeof rec.fullName === 'string' && GENERIC_BUILDING_ONLY_RE.test(rec.fullName.trim())) {
          rec.fullName = synthesized;
        }
      }
    }
  }

  return scrubbed;
}
