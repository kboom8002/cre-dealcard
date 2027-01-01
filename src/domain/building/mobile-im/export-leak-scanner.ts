import {
  extractPrivateBrokerMemoTokens,
} from './broker-extras';
import {
  DEFAULT_IM_DISCLOSURE_POLICY,
  hasSafeTenantMatchBoundary,
  maskImAddressInProse,
  maskImAddressToDong,
  replaceTenantBrandInKoreanProse,
  resolveImDisclosurePolicy,
  type ImDisclosurePolicy,
} from './disclosure-policy';
import { normalizePhoneDigitsForCompare, readSellerContactFromBody } from '@/lib/deal-card/seller-contact';
import { stripTrailingKoreanParticle } from '@/lib/deal-card/memo-redaction-chips';

type UnknownRecord = Record<string, unknown>;

export interface DisclosureDenyTokens {
  addressDetailTokens: string[];
  buildingNameTokens: string[];
  tenantNameTokens: string[];
  ownerPhoneTokens: string[];
  privateMemoTokens: string[];
  allowedBrokerTokens: string[];
}

export interface ExtraDenyTokensInput {
  addressDetailTokens?: string[];
  buildingNameTokens?: string[];
  tenantNameTokens?: string[];
  ownerPhoneTokens?: string[];
  privateMemoTokens?: string[];
}

export interface ExportLeakHit {
  category:
    | 'addressDetail'
    | 'buildingName'
    | 'tenantName'
    | 'ownerPhone'
    | 'privateMemo'
    | 'testPrivateCanary'
    | 'detailLotPattern'
    | 'scanFailure';
  token: string;
  location: string;
  excerpt?: string;
}

export interface ExportLeakScanResult {
  ok: boolean;
  format: 'pptx' | 'html' | 'pdf';
  hits: ExportLeakHit[];
  errorCode?:
    | 'EXPORT_LEAK_DETECTED'
    | 'EXPORT_SCAN_FAILED'
    | 'EMPTY_OR_UNREADABLE_ARTIFACT';
  reason?: string;
  scannedUnits: number;
}

const GENERIC_BUILDING_NAMES = new Set([
  '빌딩',
  '상업용 빌딩',
  '상업용빌딩',
  '근생 빌딩',
  '근생빌딩',
  '꼬마 빌딩',
  '꼬마빌딩',
  '오피스 빌딩',
  '오피스빌딩',
  '상가 빌딩',
  '상가빌딩',
  '상가주택',
  '상가 주택',
  '신축 빌딩',
  '신축빌딩',
  '수익형 빌딩',
  '수익형빌딩',
  '사옥 빌딩',
  '사옥빌딩',
  '사옥용 빌딩',
  '근린생활시설',
  '제1종근린생활시설',
  '제2종근린생활시설',
  '제1·2종 근린생활시설',
  '업무시설',
  '업무빌딩',
  '판매시설',
  '숙박시설',
  '근생',
  '오피스',
  '상가',
  '사옥',
  '건물',
  '본건',
  '대상 건물',
  '매물',
  '매물 im',
  '새 im',
  '투자설명서',
  'basic im',
  'mobile im',
  'pro im',
  'credeal',
  'credeal 투자설명서',
  'credeal 모바일 투자설명서',
]);

/**
 * Returns true when a title/building_name consists ONLY of administrative region tokens
 * (시/도/군/구/동/읍/면/리) plus a generic asset-type label (e.g. "마포구 동교동 근생빌딩",
 * "마포구 서교동 꼬마빌딩", "강남구 신사동 상가주택") with NO proprietary building name.
 * Such generic descriptors must NOT be added to buildingNameSet (otherwise hideAddressDetail
 * collapses the cover slide title down to "상업용 빌딩").
 */
export function isGenericAssetOrRegionBuildingLabel(raw: string): boolean {
  const collapsed = String(raw ?? '')
    .replace(/\s*\([^)]*(?:억|만|근생|오피스|상가|빌딩|시설)[^)]*\)\s*/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  if (!collapsed) return true;
  if (GENERIC_BUILDING_NAMES.has(collapsed.toLowerCase())) return true;
  const withoutRegion = collapsed
    .replace(
      /^(?:(?:서울특별시|서울시|서울|부산광역시|부산시|부산|대구광역시|대구시|대구|인천광역시|인천시|인천|광주광역시|광주시|광주|대전광역시|대전시|대전|울산광역시|울산시|울산|세종특별자치시|세종시|세종|경기도|경기|강원특별자치도|강원도|강원|충청북도|충북|충청남도|충남|전북특별자치도|전라북도|전북|전라남도|전남|경상북도|경북|경상남도|경남|제주특별자치도|제주도|제주)\s+)*(?:[가-힣0-9]+(?:시|도|군|구|동(?:\d+가)?|읍|면|리)\s+)+/,
      '',
    )
    .trim();
  if (!withoutRegion) return true;
  const compact = withoutRegion.replace(/\s+/g, '').toLowerCase();
  if (
    GENERIC_BUILDING_NAMES.has(withoutRegion.toLowerCase()) ||
    GENERIC_BUILDING_NAMES.has(compact)
  ) {
    return true;
  }
  return /^(?:(?:제?[12·,ㆍ\s종]+)?(?:근린생활|근생|꼬마|상업용?|수익형?|임대형?|사옥용?|오피스|업무용?|상가|신축|개발형?|복합|매각용?)[\s·]*)*(?:빌딩|건물|시설|주택|타워|매물|부지)(?:\s*(?:매각|매매))?(?:\s*(?:제안서|투자설명서|요약서|브리핑|IM))?$/i.test(
    withoutRegion,
  );
}

const GENERIC_TENANT_NAMES = new Set([
  '자가',
  '자가사용',
  '공실',
  '임대',
  '임대중',
  '상호 비공개',
  '임차업종',
  '근린생활',
  '근린생활시설',
  '근생',
  '사무실',
  '오피스',
  '상가',
  '학원',
  '약국',
  '병원',
  '의원',
  '카페',
  '음식점',
  '식당',
  '미용실',
  '제과점',
  '편의점',
  '은행',
  '주차장',
  '창고',
  '고시원',
  '소매점',
  '매장',
  '점포',
  '기타',
  '업무시설',
  '판매시설',
  '교육연구시설',
  '의료시설',
  '미확인',
  '확인 중',
  '확인중',
  '미입력',
  '미기재',
  '해당없음',
  '해당 없음',
  '전세',
  '전세(월세 없음)',
  '무상',
  '임대료 미확인',
  '임대 여부 미확인',
  '임대 중',
  '-',
  '—',
]);

const GENERIC_ROAD_WORDS = new Set([
  '도로',
  '대로',
  '차로',
  '진입로',
  '보행로',
  '산책로',
  '출입로',
  '일방통행로',
  '이면도로',
]);

const TEST_PRIVATE_CANARY_RE =
  /\b(?:TEST-PRIVATE-[A-Za-z0-9_-]+|QA-(?:PRIVATE|SECRET|HIDDEN|EXIF)-[A-Za-z0-9_-]+)/gi;
const PHONE_IN_MEMO_RE = /(?:\+?82[- ]?)?0\d{1,2}[-.\s]\d{3,4}[-.\s]\d{4}/g;

const NON_ADMIN_MYEON_OR_GA =
  '(?!(?:대지|연|건축|전용|공용|임대|계약|바닥|전|측|이|후|양|정|배|단|평|방|표|지|도|화)면(?![가-힣A-Za-z0-9]))(?!(?:매매|평당|분양|감정|공시지|실거래|상|자|단|호)가(?![가-힣A-Za-z0-9]))(?!(?:렌트프|프|관|수|권|금|복|유|불|정|처|분|심|원|합|세|감|영|대|격|괴|성)리(?![가-힣A-Za-z0-9]))';
const NON_UNIT_AFTER_NUM =
  '(?![0-9.,-]*(?:F|f|m|cm|mm|km|㎡|평|차선|차로|층|호|분|초|%|년|월|일|억|만|원|배|개|대|곳|개소|건|실|명|세대|필지))';
const NON_ROAD_COMMON_SUFFIX =
  '(?!(?:[0-9]+차로|왕복[0-9]*차로|일방통행로|진입로|보행로|산책로|출입로|이면도로)(?![가-힣A-Za-z0-9]))';

const DETAIL_LOT_IN_TEXT_RE = new RegExp(
  `(?<![가-힣A-Za-z0-9])${NON_ADMIN_MYEON_OR_GA}([가-힣0-9]{1,12}(?:동(?:\\d+가)?|읍|면|리|가))\\s+(?:산\\s*)?[1-9]\\d*(?:-\\d+)?(?!\\.\\d)${NON_UNIT_AFTER_NUM}(?:\\s*번지)?`,
  'g',
);
const DETAIL_ROAD_IN_TEXT_RE = new RegExp(
  `(?<![가-힣A-Za-z0-9])${NON_ROAD_COMMON_SUFFIX}([가-힣0-9]{2,15}(?:로|길))\\s+[1-9]\\d*(?:-\\d+)?(?!\\.\\d)${NON_UNIT_AFTER_NUM}`,
  'g',
);

function asRecord(v: unknown): UnknownRecord | null {
  return v && typeof v === 'object' && !Array.isArray(v) ? (v as UnknownRecord) : null;
}

function escapeRegExp(s: string): string {
  return s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function addUniqueToken(set: Set<string>, raw: unknown, minLen = 2): void {
  if (typeof raw !== 'string') return;
  const trimmed = raw.trim();
  if (trimmed.length >= minLen) {
    set.add(trimmed);
  }
}

function collectTestPrivateCanaries(value: unknown, out: Set<string>, depth = 0): void {
  if (depth > 8 || value == null) return;
  if (typeof value === 'string') {
    const matches = value.match(TEST_PRIVATE_CANARY_RE);
    if (matches) {
      for (const m of matches) out.add(m);
    }
    return;
  }
  if (Array.isArray(value)) {
    for (const item of value) collectTestPrivateCanaries(item, out, depth + 1);
    return;
  }
  if (typeof value === 'object') {
    for (const val of Object.values(value as UnknownRecord)) {
      collectTestPrivateCanaries(val, out, depth + 1);
    }
  }
}

function extractAddressDetailFragments(
  rawAddress: string,
  hasAnyDongInProperty: boolean,
  out: Set<string>,
): void {
  const trimmed = rawAddress.trim();
  if (!trimmed || trimmed === '-') return;
  const masked = maskImAddressToDong(trimmed, { hideAddressDetail: true, hideTenantNames: true });
  if (masked && masked !== trimmed && trimmed.length >= 4) {
    out.add(trimmed);
  }

  // Hyphenated lot numbers (e.g. 123-45, 648-23)
  for (const m of trimmed.matchAll(/(?<![0-9-])\d{1,5}-\d{1,5}(?![0-9-])/g)) {
    out.add(m[0]);
  }

  // Dong + lot number (e.g. "가상동 123-45", "양평동4가 117")
  for (const m of trimmed.matchAll(
    new RegExp(
      `${NON_ADMIN_MYEON_OR_GA}([가-힣0-9]{1,12}(?:동(?:\\d+가)?|읍|면|리|가))\\s+(?:산\\s*)?(\\d+(?:-\\d+)?)${NON_UNIT_AFTER_NUM}`,
      'g',
    ),
  )) {
    out.add(`${m[1]} ${m[2]}`);
  }

  // Road + building number (e.g. "예시로 123", "동교로 123")
  for (const m of trimmed.matchAll(
    new RegExp(
      `${NON_ROAD_COMMON_SUFFIX}([가-힣0-9]{2,15}(?:로|길))\\s+(\\d+(?:-\\d+)?)${NON_UNIT_AFTER_NUM}`,
      'g',
    ),
  )) {
    const roadName = m[1];
    out.add(`${roadName} ${m[2]}`);
    if (roadName.length >= 3 && !GENERIC_ROAD_WORDS.has(roadName)) {
      out.add(roadName);
    }
  }

  // Trailing explicit building name in address strings (e.g. "123-45 가상빌딩" or "(가상빌딩)")
  for (const m of trimmed.matchAll(
    /([가-힣A-Za-z0-9]{2,20}(?:빌딩|타워|프라자|플라자|센터|오피스텔|팰리스|스퀘어|메디컬|하우스))/g,
  )) {
    if (!GENERIC_BUILDING_NAMES.has(m[1].toLowerCase())) {
      out.add(m[1]);
    }
  }
}

export function buildDisclosureDenyTokens(params: {
  docBody?: Record<string, unknown> | null;
  building?: Record<string, unknown> | null;
  title?: string | null;
  broker?: Record<string, unknown> | null;
  policy?: Partial<ImDisclosurePolicy> | null;
  extra?: ExtraDenyTokensInput;
}): DisclosureDenyTokens {
  const policy = resolveImDisclosurePolicy(params.policy);
  const body = asRecord(params.docBody) ?? {};
  const ssot = asRecord(body.ssot_summary) ?? asRecord(body.ssotSummary) ?? {};
  const hero = asRecord(body.heroCard) ?? {};
  const extras = asRecord(body.broker_extras) ?? asRecord(body.brokerExtrasForm) ?? {};
  const enrichment = asRecord(body.enrichment) ?? {};
  const br = asRecord(enrichment.buildingRegister) ?? {};
  const lup = asRecord(enrichment.landUsePlan) ?? {};
  const luc = asRecord(body.landUseConfirm) ?? {};
  const building = asRecord(params.building) ?? {};
  const broker = asRecord(params.broker) ?? asRecord(body.broker_contact) ?? {};

  const allowedBrokerSet = new Set<string>();
  const rawBrokerOfficeAddresses: string[] = [];
  for (const val of [
    broker.office_address,
    broker.officeAddress,
    broker.address,
  ]) {
    if (typeof val === 'string' && val.trim().length >= 4) {
      rawBrokerOfficeAddresses.push(val.trim());
    }
  }
  for (const val of [
    broker.office_address,
    broker.officeAddress,
    broker.address,
    broker.phone,
    broker.brokerPhone,
    broker.company_name,
    broker.company,
    broker.brokerageName,
    broker.registration_no,
    broker.registrationNo,
    broker.licenseNumber,
    broker.display_name,
    broker.displayName,
    broker.brokerName,
    broker.representative_name,
    broker.representativeName,
    broker.representative,
    broker.email,
  ]) {
    addUniqueToken(allowedBrokerSet, val, 2);
  }
  // Pre-collect property raw address text so broker office road sub-tokens NEVER whitelist the subject property
  const propertyRawAddressesLower = [
    ssot.address,
    ssot.road_address,
    ssot.jibun_address,
    body.address,
    body.road_address,
    body.jibun_address,
    body.resolved_address,
    hero.address,
    building.address,
    building.raw_address,
    building.road_address,
    building.jibun_address,
    br.platPlc,
    br.newPlatPlc,
  ]
    .filter((v): v is string => typeof v === 'string' && v.trim().length >= 4)
    .map((s) => s.replace(/\s+/g, '').toLowerCase());
  const isPropertyAddressFragment = (seg: string): boolean => {
    const compact = seg.replace(/\s+/g, '').toLowerCase();
    if (compact.length < 3) return true;
    return propertyRawAddressesLower.some((pa) => pa.includes(compact));
  };
  for (const officeAddr of rawBrokerOfficeAddresses) {
    const normSpace = officeAddr.replace(/\s+/g, ' ').trim();
    const compactAddr = officeAddr.replace(/\s+/g, '');
    if (!isPropertyAddressFragment(normSpace)) {
      addUniqueToken(allowedBrokerSet, normSpace, 4);
      addUniqueToken(allowedBrokerSet, compactAddr, 4);
    }
    // Extract sub-road variants like "당산로 41길 11", "당산로41길 11", "41길 11" so XML run splits/spacing never false-positive
    for (const m of normSpace.matchAll(
      /([가-힣0-9]{2,15}(?:대로|로))\s*(\d+\s*길)\s*(\d+(?:-\d+)?)/g,
    )) {
      const candidates = [
        `${m[1]} ${m[2]} ${m[3]}`,
        `${m[1]}${m[2].replace(/\s+/g, '')} ${m[3]}`,
        `${m[1]} ${m[2]}`,
        `${m[2]} ${m[3]}`,
      ];
      for (const c of candidates) {
        if (!isPropertyAddressFragment(c)) {
          addUniqueToken(allowedBrokerSet, c, 4);
        }
      }
    }
    for (const m of normSpace.matchAll(
      /([가-힣0-9]{2,15}(?:대로|번길|로|길))\s+(\d+(?:-\d+)?)/g,
    )) {
      const c = `${m[1]} ${m[2]}`;
      if (!isPropertyAddressFragment(c)) {
        addUniqueToken(allowedBrokerSet, c, 4);
      }
    }
  }
  const allowedBrokerTokens = Array.from(allowedBrokerSet).sort((a, b) => b.length - a.length);

  const addressSet = new Set<string>();
  const buildingNameSet = new Set<string>();
  const tenantNameSet = new Set<string>();
  const ownerPhoneSet = new Set<string>();
  const privateMemoSet = new Set<string>();

  // Always collect TEST-PRIVATE-* canary tokens anywhere in the docBody/building/title
  collectTestPrivateCanaries(body, privateMemoSet);
  collectTestPrivateCanaries(building, privateMemoSet);
  collectTestPrivateCanaries(params.title, privateMemoSet);

  // Private memos & owner phones are ALWAYS internal (never customer-facing)
  const rawMemoValues = [
    body.private_memo,
    body.privateMemo,
    body.internal_memo,
    body.internalMemo,
    body.management_name,
    body.managementName,
    body.internal_name,
    body.internalName,
    body.internal_title,
    body.internalTitle,
    ssot.private_memo,
    ssot.privateMemo,
    ssot.internal_memo,
    ssot.internalMemo,
    ssot.management_name,
    ssot.managementName,
    extras.private_memo,
    extras.privateMemo,
    building.private_memo,
    building.privateMemo,
    building.management_name,
    building.managementName,
    building.internal_name,
    building.internalName,
  ];
  for (const val of rawMemoValues) {
    if (typeof val !== 'string') continue;
    const trimmed = val.trim();
    if (trimmed.length < 3) continue;
    if (!allowedBrokerSet.has(trimmed)) {
      privateMemoSet.add(trimmed);
    }
    for (const part of trimmed.split(/[·\n|;/]+/)) {
      const p = part.trim();
      if (p.length >= 4 && !allowedBrokerSet.has(p)) {
        privateMemoSet.add(p);
      }
    }
    for (const phoneMatch of trimmed.matchAll(PHONE_IN_MEMO_RE)) {
      if (!allowedBrokerSet.has(phoneMatch[0])) {
        ownerPhoneSet.add(phoneMatch[0]);
      }
    }
  }

  for (const structuredMemo of [
    body.private_broker_memo,
    body.privateBrokerMemo,
    ssot.private_broker_memo,
    ssot.privateBrokerMemo,
    extras.private_broker_memo,
    extras.privateBrokerMemo,
    building.private_broker_memo,
    building.privateBrokerMemo,
  ]) {
    for (const tok of extractPrivateBrokerMemoTokens(structuredMemo)) {
      if (!allowedBrokerSet.has(tok)) {
        privateMemoSet.add(tok);
      }
      for (const phoneMatch of tok.matchAll(PHONE_IN_MEMO_RE)) {
        if (!allowedBrokerSet.has(phoneMatch[0])) {
          ownerPhoneSet.add(phoneMatch[0]);
        }
      }
    }
  }

  for (const val of [
    body.owner_phone,
    body.ownerPhone,
    body.landlord_phone,
    body.landlordPhone,
    ssot.owner_phone,
    ssot.ownerPhone,
    ssot.landlord_phone,
    extras.owner_phone,
    extras.ownerPhone,
    building.owner_phone,
    building.ownerPhone,
    building.landlord_phone,
  ]) {
    if (typeof val === 'string') {
      const t = val.trim();
      if (t.length >= 6 && !allowedBrokerSet.has(t)) {
        ownerPhoneSet.add(t);
      }
    }
  }

  if (policy.hideAddressDetail) {
    const rawAddrCandidates: string[] = [];
    const pushAddr = (v: unknown) => {
      if (typeof v === 'string' && v.trim().length >= 4) {
        rawAddrCandidates.push(v.trim());
      }
    };

    for (const val of [
      ssot.address,
      ssot.road_address,
      ssot.jibun_address,
      body.address,
      body.road_address,
      body.jibun_address,
      body.resolved_address,
      hero.address,
      building.address,
      building.raw_address,
      building.road_address,
      building.jibun_address,
      br.platPlc,
      br.newPlatPlc,
      lup.jibunAddress,
      luc.jibunAddress,
    ]) {
      pushAddr(val);
    }

    const parcels = [
      ...(Array.isArray(body.parcels) ? body.parcels : []),
      ...(Array.isArray(ssot.parcels) ? ssot.parcels : []),
    ];
    for (const p of parcels) {
      const rec = asRecord(p);
      if (rec) {
        pushAddr(rec.jibun);
        pushAddr(rec.address);
      }
    }

    const hasAnyDongInProperty = rawAddrCandidates.some((addr) =>
      new RegExp(
        `(?<![가-힣A-Za-z0-9])${NON_ADMIN_MYEON_OR_GA}[가-힣0-9]+(?:동(?:\\d+가)?|읍|면|리)(?![가-힣A-Za-z0-9])`,
      ).test(addr.replace(/\([^)]*\)/g, '')),
    );

    for (const addr of rawAddrCandidates) {
      if (!allowedBrokerSet.has(addr)) {
        extractAddressDetailFragments(addr, hasAnyDongInProperty, addressSet);
      }
    }
  }

  if (policy.hideAddressDetail || policy.hideBuildingName) {
    for (const val of [
      ssot.building_name,
      ssot.buildingName,
      body.building_name,
      body.buildingName,
      building.building_name,
      building.name,
      br.bldNm,
    ]) {
      if (typeof val !== 'string') continue;
      const trimmed = val.trim();
      if (!trimmed || trimmed.length < 2) continue;
      if (isGenericAssetOrRegionBuildingLabel(trimmed)) continue;
      if (allowedBrokerSet.has(trimmed)) continue;
      buildingNameSet.add(trimmed);
      // If building name is prefixed with region tokens (e.g. "마포구 동교동 가상 강변빌딩"),
      // also add the trailing building-name core without the region prefix.
      const strippedRegion = trimmed
        .replace(/^(?:[가-힣]+(?:시|도|군|구|동(?:\d+가)?|읍|면|리)\s+)+/, '')
        .trim();
      if (
        strippedRegion.length >= 2 &&
        strippedRegion !== trimmed &&
        !isGenericAssetOrRegionBuildingLabel(strippedRegion) &&
        !allowedBrokerSet.has(strippedRegion)
      ) {
        buildingNameSet.add(strippedRegion);
      }
    }
  }

  if (policy.hideTenantNames) {
    const isGenericTenantOrFloorToken = (tok: string): boolean =>
      !tok ||
      tok.length < 2 ||
      GENERIC_TENANT_NAMES.has(tok) ||
      /^(?:지하|지상|전층|복층|옥탑|임차인|상호\s*비공개|B?\d+(?:[~-]\d+)?층?)$/i.test(tok);

    const leaseArrays = [
      ...(Array.isArray(body.floor_leases) ? body.floor_leases : []),
      ...(Array.isArray(body.rent_roll) ? body.rent_roll : []),
      ...(Array.isArray(body.rentRoll) ? body.rentRoll : []),
      ...(Array.isArray(body.expected_rent_roll) ? body.expected_rent_roll : []),
      ...(Array.isArray(body.expectedRentRoll) ? body.expectedRentRoll : []),
    ];
    for (const item of leaseArrays) {
      const rec = asRecord(item);
      if (!rec) continue;
      const rawName = String(rec.tenant_name ?? rec.tenantName ?? rec.tenant ?? '').trim();
      const rawUse = String(rec.use ?? rec.tenant_type ?? rec.sector ?? '').trim();
      const addTenantVariant = (candRaw: string) => {
        const trimmed = candRaw.trim();
        if (!trimmed || trimmed.length < 2) return;
        const strippedArea = trimmed
          .replace(/^\d+(?:,\d{3})*(?:\.\d+)?\s*(?:평|㎡|m2|m²)\s*/i, '')
          .trim();
        const coreParticle = stripTrailingKoreanParticle(strippedArea);
        for (const variant of [trimmed, strippedArea, coreParticle]) {
          if (
            variant.length >= 2 &&
            !isGenericTenantOrFloorToken(variant) &&
            !GENERIC_TENANT_NAMES.has(variant) &&
            !(rawUse && variant === rawUse && GENERIC_TENANT_NAMES.has(rawUse))
          ) {
            tenantNameSet.add(variant);
          }
        }
      };
      if (
        rawName.length >= 2 &&
        !GENERIC_TENANT_NAMES.has(rawName) &&
        !(rawUse && rawName === rawUse && GENERIC_TENANT_NAMES.has(rawUse))
      ) {
        addTenantVariant(rawName);
        const coreName = rawName.replace(/\s*\([^)]*\)\s*/g, '').trim();
        if (
          !isGenericTenantOrFloorToken(coreName) &&
          !(rawUse && coreName === rawUse && GENERIC_TENANT_NAMES.has(rawUse))
        ) {
          addTenantVariant(coreName);
        }
      }

      const rawGroup = String(rec.contract_group ?? rec.contractGroup ?? '').trim();
      if (rawGroup) {
        const coreGroup = rawGroup
          .replace(/(?:\s*(?:통합\s*계약|통합\s*임대|일괄\s*계약|일괄\s*임대|통합|그룹|계약))+$/g, '')
          .trim();
        if (
          !isGenericTenantOrFloorToken(coreGroup) &&
          !(rawUse && coreGroup === rawUse && GENERIC_TENANT_NAMES.has(rawUse))
        ) {
          tenantNameSet.add(coreGroup);
        }
      }

      const rawNote = String(rec.note ?? rec.memo ?? rec.remarks ?? '').trim();
      if (rawNote) {
        for (const m of rawNote.matchAll(
          /(?:^|[\s·,(])([가-힣A-Za-z0-9&]{2,20})\s+(?:통합\s*(?:계약|임대)|일괄\s*(?:계약|임대))/g,
        )) {
          const cand = String(m[1] ?? '').trim();
          if (
            !isGenericTenantOrFloorToken(cand) &&
            !(rawUse && cand === rawUse && GENERIC_TENANT_NAMES.has(rawUse))
          ) {
            tenantNameSet.add(cand);
          }
        }
      }
    }
  }

  // Merge caller-supplied extra deny tokens
  if (params.extra) {
    for (const t of params.extra.addressDetailTokens ?? []) addUniqueToken(addressSet, t);
    for (const t of params.extra.buildingNameTokens ?? []) addUniqueToken(buildingNameSet, t);
    for (const t of params.extra.tenantNameTokens ?? []) addUniqueToken(tenantNameSet, t);
    for (const t of params.extra.ownerPhoneTokens ?? []) addUniqueToken(ownerPhoneSet, t);
    for (const t of params.extra.privateMemoTokens ?? []) addUniqueToken(privateMemoSet, t);
  }

  // Remove any exact broker-allowed tokens from deny sets
  for (const allowed of allowedBrokerTokens) {
    addressSet.delete(allowed);
    buildingNameSet.delete(allowed);
    tenantNameSet.delete(allowed);
    ownerPhoneSet.delete(allowed);
    privateMemoSet.delete(allowed);
  }

  // 헌법 §1 (v1.1): IM에서 hideOwnerContact=false이면 sellerContact.phone 정확 일치 번호는 허용한다.
  if (!policy.hideOwnerContact) {
    const disclosedSeller = readSellerContactFromBody(body) ?? readSellerContactFromBody(ssot);
    if (disclosedSeller?.phone) {
      const allowedDigits = normalizePhoneDigitsForCompare(disclosedSeller.phone);
      for (const tok of Array.from(ownerPhoneSet)) {
        if (normalizePhoneDigitsForCompare(tok) === allowedDigits) {
          ownerPhoneSet.delete(tok);
        }
      }
    }
  } else {
    const hiddenSeller = readSellerContactFromBody(body) ?? readSellerContactFromBody(ssot);
    if (hiddenSeller?.phone) {
      addUniqueToken(ownerPhoneSet, hiddenSeller.phone);
    }
  }

  const sortLongest = (s: Set<string>) => Array.from(s).sort((a, b) => b.length - a.length);

  return {
    addressDetailTokens: sortLongest(addressSet),
    buildingNameTokens: sortLongest(buildingNameSet),
    tenantNameTokens: sortLongest(tenantNameSet),
    ownerPhoneTokens: sortLongest(ownerPhoneSet),
    privateMemoTokens: sortLongest(privateMemoSet),
    allowedBrokerTokens,
  };
}

export function sanitizeTextWithDisclosurePolicy(
  rawText: string,
  kind: 'address' | 'prose' | 'title' | 'caption',
  policyInput?: Partial<ImDisclosurePolicy> | null,
  deny?: DisclosureDenyTokens,
): string {
  const text = String(rawText ?? '');
  if (!text) return text;
  const policy = resolveImDisclosurePolicy(policyInput);

  // Protect legitimate broker tokens during replacement so broker office/phone stay intact
  const brokerPlaceholders: Array<{ token: string; placeholder: string }> = [];
  let out = text;
  if (deny?.allowedBrokerTokens?.length) {
    deny.allowedBrokerTokens.forEach((tok, idx) => {
      if (tok.length >= 4 && out.includes(tok)) {
        const placeholder = `__CRE_BROKER_SAFE_${idx}__`;
        brokerPlaceholders.push({ token: tok, placeholder });
        out = out.split(tok).join(placeholder);
      }
    });
  }

  // Always strip private memos, owner phones, and TEST-PRIVATE-* canaries
  if (deny?.privateMemoTokens?.length) {
    for (const tok of deny.privateMemoTokens) {
      if (tok.length >= 3 && out.includes(tok)) {
        out = out.split(tok).join('');
      }
    }
  }
  if (deny?.ownerPhoneTokens?.length) {
    for (const tok of deny.ownerPhoneTokens) {
      if (tok.length >= 6 && out.includes(tok)) {
        out = out.split(tok).join('');
      }
    }
  }
  out = out.replace(TEST_PRIVATE_CANARY_RE, '');

  if (policy.hideAddressDetail) {
    const stripBareRoadTok = (src: string, tok: string, preferRoadLabel: boolean): string => {
      const roadEsc = escapeRegExp(tok);
      let next = src;
      if (preferRoadLabel) {
        next = next.replace(
          new RegExp(`(?<![가-힣A-Za-z0-9])${roadEsc}(?=(?:\\s*\\([^)]*\\))?\\s*접면)`, 'g'),
          '인접 도로',
        );
      }
      return next
        .replace(
          new RegExp(`(?<![가-힣A-Za-z0-9])${roadEsc}(?![가-힣A-Za-z0-9])`, 'g'),
          '',
        )
        .replace(/[ \t]{2,}/g, ' ')
        .trim();
    };

    if (kind === 'address') {
      if (deny?.addressDetailTokens?.length) {
        for (const tok of deny.addressDetailTokens) {
          const isBareRoadTok = tok.length >= 3 && /(?:로|길)$/.test(tok) && !/\s/.test(tok);
          if ((tok.length >= 4 || isBareRoadTok) && out.includes(tok) && !tok.includes('__CRE_BROKER_SAFE_')) {
            const maskedTok = maskImAddressToDong(tok, policy);
            if (isBareRoadTok && maskedTok === tok) {
              out = stripBareRoadTok(out, tok, false);
            } else if (maskedTok !== tok) {
              if (/^\d+(?:-\d+)?$/.test(tok)) {
                out = out.replace(
                  new RegExp(`(?<![0-9.-])${escapeRegExp(tok)}(?![0-9.-])`, 'g'),
                  '',
                );
              } else {
                out = out.split(tok).join(maskedTok === '상세 위치 비공개' ? '' : maskedTok);
              }
            }
          }
        }
      }
      const lines = out.split('\n').map((line) => {
        const trimmed = line.trim();
        if (!trimmed) return '';
        if (/^\([^)]*(?:로|길)\s+\d+(?:-\d+)?[^)]*\)$/.test(trimmed)) {
          const maskedInner = maskImAddressToDong(trimmed.slice(1, -1), policy);
          return maskedInner && maskedInner !== '상세 위치 비공개' ? `(${maskedInner})` : '';
        }
        return maskImAddressToDong(trimmed, policy);
      });
      out = lines.filter(Boolean).join('\n');
    } else {
      if (deny?.addressDetailTokens?.length) {
        for (const tok of deny.addressDetailTokens) {
          const isBareRoadTok = tok.length >= 3 && /(?:로|길)$/.test(tok) && !/\s/.test(tok);
          if ((tok.length >= 4 || isBareRoadTok) && out.includes(tok) && !tok.includes('__CRE_BROKER_SAFE_')) {
            if (/^\d+(?:-\d+)?$/.test(tok)) {
              out = out.replace(
                new RegExp(`(?<![0-9.-])${escapeRegExp(tok)}(?![0-9.-])`, 'g'),
                '',
              );
            } else {
              const maskedTok = maskImAddressToDong(tok, policy);
              if (isBareRoadTok && maskedTok === tok) {
                out = stripBareRoadTok(out, tok, true);
              } else {
                const rep =
                  maskedTok === tok || maskedTok === '상세 위치 비공개' ? '' : maskedTok;
                out = out.split(tok).join(rep);
              }
            }
          }
        }
      }
      out = maskImAddressInProse(out, policy);
    }
  }

  if ((policy.hideAddressDetail || policy.hideBuildingName) && deny?.buildingNameTokens?.length) {
    for (const bName of deny.buildingNameTokens) {
      if (bName.length < 2 || !out.includes(bName)) continue;
      const rep = kind === 'title' ? '상업용 빌딩' : '';
      out = out.split(bName).join(rep);
    }
  }

  if (policy.hideTenantNames && deny?.tenantNameTokens?.length) {
    for (const tName of deny.tenantNameTokens) {
      if (tName.length < 2) continue;
      out = replaceTenantBrandInKoreanProse(out, tName, '임차업종');
    }
  }

  // Clean up residual punctuation/spacing from stripped segments
  out = out
    .replace(/\(\s*\)/g, '')
    .replace(/(?:^|\s+)[·•]\s*(?=$|\s+[·•])/g, ' ')
    .replace(/^\s*[·,/]\s*|\s*[·,/]\s*$/g, '')
    .replace(/[ \t]{2,}/g, ' ')
    .trim();

  // Restore protected broker tokens
  for (const { token, placeholder } of brokerPlaceholders) {
    out = out.split(placeholder).join(token);
  }

  return out;
}

function decodeXmlEntities(s: string): string {
  return s
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'")
    .replace(/&#(\d+);/g, (_, dec) => String.fromCharCode(Number(dec)))
    .replace(/&#x([0-9a-fA-F]+);/g, (_, hex) => String.fromCharCode(parseInt(hex, 16)));
}

function redactAllowedBrokerText(text: string, allowedTokens: readonly string[]): string {
  let out = text;
  for (const tok of allowedTokens) {
    if (tok.length < 3) continue;
    if (out.includes(tok)) {
      out = out.split(tok).join(' __BROKER_SAFE__ ');
      continue;
    }
    // Flexible whitespace match for Korean broker statutory addresses split across PPTX XML runs
    if (/\s/.test(tok) && tok.length >= 6) {
      const flexPattern = tok
        .trim()
        .split(/\s+/)
        .map((part) => escapeRegExp(part))
        .join('\\s*');
      out = out.replace(new RegExp(flexPattern, 'g'), ' __BROKER_SAFE__ ');
    }
  }
  return out;
}

function checkTokenHitInText(
  rawText: string,
  location: string,
  deny: DisclosureDenyTokens,
  policy: ImDisclosurePolicy,
  hits: ExportLeakHit[],
  seenKeys: Set<string>,
  opts?: { checkGenericPatterns?: boolean },
): void {
  if (!rawText) return;
  const text = redactAllowedBrokerText(rawText, deny.allowedBrokerTokens);

  const pushHit = (
    category: ExportLeakHit['category'],
    token: string,
    excerptSource: string,
    idx: number,
  ) => {
    const key = `${category}|${token}|${location}`;
    if (seenKeys.has(key)) return;
    seenKeys.add(key);
    const start = Math.max(0, idx - 20);
    const end = Math.min(excerptSource.length, idx + token.length + 20);
    hits.push({
      category,
      token,
      location,
      excerpt: excerptSource.slice(start, end),
    });
  };

  for (const m of text.matchAll(TEST_PRIVATE_CANARY_RE)) {
    pushHit('testPrivateCanary', m[0], text, m.index ?? 0);
  }

  for (const tok of deny.privateMemoTokens) {
    const idx = text.indexOf(tok);
    if (idx !== -1) pushHit('privateMemo', tok, text, idx);
  }

  for (const tok of deny.ownerPhoneTokens) {
    const idx = text.indexOf(tok);
    if (idx !== -1) pushHit('ownerPhone', tok, text, idx);
  }

  if (policy.hideAddressDetail) {
    for (const tok of deny.addressDetailTokens) {
      if (/^\d+(?:-\d+)?$/.test(tok)) {
        const lotRe = new RegExp(`(?<![0-9.-])${escapeRegExp(tok)}(?![0-9.-])`);
        const match = lotRe.exec(text);
        if (match) pushHit('addressDetail', tok, text, match.index);
      } else {
        const idx = text.indexOf(tok);
        if (idx !== -1) pushHit('addressDetail', tok, text, idx);
      }
    }

    if (opts?.checkGenericPatterns !== false) {
      for (const m of text.matchAll(DETAIL_LOT_IN_TEXT_RE)) {
        pushHit('detailLotPattern', m[0], text, m.index ?? 0);
      }
      for (const m of text.matchAll(DETAIL_ROAD_IN_TEXT_RE)) {
        pushHit('detailLotPattern', m[0], text, m.index ?? 0);
      }
    }
  }

  if (policy.hideAddressDetail || policy.hideBuildingName) {
    for (const tok of deny.buildingNameTokens) {
      const idx = text.indexOf(tok);
      if (idx !== -1) pushHit('buildingName', tok, text, idx);
    }
  }

  if (policy.hideTenantNames) {
    for (const tok of deny.tenantNameTokens) {
      if (!tok || tok.length < 2) continue;
      const re = new RegExp(escapeRegExp(tok), 'gi');
      for (const match of text.matchAll(re)) {
        const matchIdx = match.index ?? 0;
        if (hasSafeTenantMatchBoundary(text, matchIdx, match[0].length, tok)) {
          pushHit('tenantName', tok, text, matchIdx);
        }
      }
    }
  }
}

export async function scanPptxBufferForLeaks(
  buffer: Buffer | Uint8Array | null | undefined,
  deny: DisclosureDenyTokens,
  policyInput?: Partial<ImDisclosurePolicy> | null,
): Promise<ExportLeakScanResult> {
  const policy = resolveImDisclosurePolicy(policyInput);
  if (!buffer || buffer.byteLength === 0) {
    return {
      ok: false,
      format: 'pptx',
      hits: [{ category: 'scanFailure', token: 'EMPTY_PPTX_BUFFER', location: 'buffer' }],
      errorCode: 'EMPTY_OR_UNREADABLE_ARTIFACT',
      reason: '생성된 PPTX 파일이 비어 있어 검사를 통과할 수 없습니다.',
      scannedUnits: 0,
    };
  }

  try {
    const JSZip = (await import('jszip')).default;
    const zip = await JSZip.loadAsync(buffer);
    const entryNames = Object.keys(zip.files).filter((name) => !zip.files[name].dir);

    const slideEntries = entryNames
      .filter((n) => /^ppt\/slides\/slide\d+\.xml$/i.test(n))
      .sort((a, b) => {
        const na = Number(a.match(/slide(\d+)\.xml/i)?.[1] || 0);
        const nb = Number(b.match(/slide(\d+)\.xml/i)?.[1] || 0);
        return na - nb;
      });

    if (slideEntries.length === 0) {
      return {
        ok: false,
        format: 'pptx',
        hits: [{ category: 'scanFailure', token: 'NO_SLIDES_FOUND', location: 'zip' }],
        errorCode: 'EMPTY_OR_UNREADABLE_ARTIFACT',
        reason: 'PPTX 슬라이드 XML을 찾을 수 없어 검사를 완료하지 못했습니다.',
        scannedUnits: 0,
      };
    }

    const inspectEntries = entryNames.filter(
      (n) =>
        /^ppt\/slides\/slide\d+\.xml$/i.test(n) ||
        /^ppt\/notesSlides\/notesSlide\d+\.xml$/i.test(n) ||
        /^docProps\/.*\.xml$/i.test(n) ||
        /^_rels\/.*\.rels$/i.test(n) ||
        /^ppt\/.*\/_rels\/.*\.rels$/i.test(n) ||
        /^ppt\/(?:charts|diagrams|comments)\/.*\.xml$/i.test(n),
    );

    const hits: ExportLeakHit[] = [];
    const seenKeys = new Set<string>();

    // Check ZIP entry names (including ppt/media/* filenames)
    for (const entryName of entryNames) {
      checkTokenHitInText(entryName, `zipEntry:${entryName}`, deny, policy, hits, seenKeys, {
        checkGenericPatterns: false,
      });
    }

    for (const entryName of inspectEntries) {
      const xml = await zip.files[entryName].async('string');

      // 1. Paragraph-concatenated <a:t> runs (catches split runs like <a:t>123</a:t><a:t>-45</a:t>)
      const paragraphs = xml.match(/<a:p\b[^>]*>[\s\S]*?<\/a:p>/g) ?? [];
      for (let pIdx = 0; pIdx < paragraphs.length; pIdx++) {
        const para = paragraphs[pIdx];
        const runs = Array.from(para.matchAll(/<a:t(?:\s[^>]*)?>([\s\S]*?)<\/a:t>/g)).map((m) =>
          decodeXmlEntities(m[1]),
        );
        if (runs.length === 0) continue;
        const joinedTight = runs.join('');
        const joinedSpaced = runs.join(' ');
        checkTokenHitInText(joinedTight, `${entryName}#p${pIdx + 1}:tight`, deny, policy, hits, seenKeys);
        if (joinedSpaced !== joinedTight) {
          checkTokenHitInText(
            joinedSpaced,
            `${entryName}#p${pIdx + 1}:spaced`,
            deny,
            policy,
            hits,
            seenKeys,
          );
        }
      }

      // 2. Full-entry concatenated <a:t> runs
      const allRuns = Array.from(xml.matchAll(/<a:t(?:\s[^>]*)?>([\s\S]*?)<\/a:t>/g)).map((m) =>
        decodeXmlEntities(m[1]),
      );
      if (allRuns.length > 0) {
        checkTokenHitInText(allRuns.join(' '), `${entryName}#allRuns`, deny, policy, hits, seenKeys);
        checkTokenHitInText(allRuns.join(''), `${entryName}#allRunsTight`, deny, policy, hits, seenKeys, {
          checkGenericPatterns: false,
        });
      }

      // 3. Alt-text, relationship targets, and document metadata attributes/tags
      const attrMatches = Array.from(
        xml.matchAll(/\b(?:descr|title|name|alt|Target|tooltip)="([^"]*)"/g),
      ).map((m) => decodeXmlEntities(m[1]));
      if (attrMatches.length > 0) {
        checkTokenHitInText(
          attrMatches.join(' '),
          `${entryName}#attrs`,
          deny,
          policy,
          hits,
          seenKeys,
          { checkGenericPatterns: true },
        );
      }

      // 4. Tag-stripped text (catches docProps/<dc:title> etc.)
      const stripped = decodeXmlEntities(xml.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim());
      if (stripped) {
        checkTokenHitInText(stripped, `${entryName}#stripped`, deny, policy, hits, seenKeys);
      }
    }

    return {
      ok: hits.length === 0,
      format: 'pptx',
      hits,
      ...(hits.length > 0
        ? {
            errorCode: 'EXPORT_LEAK_DETECTED',
            reason: `PPTX 산출물에서 비공개 정보 ${hits.length}건이 감지되어 반출을 중단했습니다.`,
          }
        : {}),
      scannedUnits: inspectEntries.length,
    };
  } catch (err) {
    return {
      ok: false,
      format: 'pptx',
      hits: [
        {
          category: 'scanFailure',
          token: err instanceof Error ? err.message : 'PPTX_PARSE_ERROR',
          location: 'zip',
        },
      ],
      errorCode: 'EXPORT_SCAN_FAILED',
      reason: 'PPTX 파일 무결성 검사 중 오류가 발생하여 반출을 차단했습니다.',
      scannedUnits: 0,
    };
  }
}

export function scanHtmlForLeaks(
  html: string | null | undefined,
  deny: DisclosureDenyTokens,
  policyInput?: Partial<ImDisclosurePolicy> | null,
): ExportLeakScanResult {
  const policy = resolveImDisclosurePolicy(policyInput);
  if (!html || typeof html !== 'string' || html.trim().length === 0) {
    return {
      ok: false,
      format: 'html',
      hits: [{ category: 'scanFailure', token: 'EMPTY_HTML', location: 'html' }],
      errorCode: 'EMPTY_OR_UNREADABLE_ARTIFACT',
      reason: '생성된 HTML 문서가 비어 있어 반출을 차단했습니다.',
      scannedUnits: 0,
    };
  }

  try {
    const hits: ExportLeakHit[] = [];
    const seenKeys = new Set<string>();

    // Strip base64 image data URIs before scanning attributes/HTML so binary image bytes never false-trigger
    const htmlWithoutDataUris = html.replace(/data:image\/[a-zA-Z0-9+.-]+;base64,[A-Za-z0-9+/=]+/g, 'data:image/redacted');

    const titleMatches = Array.from(htmlWithoutDataUris.matchAll(/<title[^>]*>([\s\S]*?)<\/title>/gi)).map(
      (m) => decodeXmlEntities(m[1]),
    );
    if (titleMatches.length > 0) {
      checkTokenHitInText(titleMatches.join(' '), 'html:title', deny, policy, hits, seenKeys);
    }

    const attrMatches = Array.from(
      htmlWithoutDataUris.matchAll(/\b(?:alt|title|content|href|src|data-[a-z0-9-]+)="([^"]*)"/gi),
    ).map((m) => decodeXmlEntities(m[1]));
    if (attrMatches.length > 0) {
      checkTokenHitInText(attrMatches.join(' '), 'html:attrs', deny, policy, hits, seenKeys);
    }

    const bodyNoScripts = htmlWithoutDataUris
      .replace(/<style[\s\S]*?<\/style>/gi, ' ')
      .replace(/<script[\s\S]*?<\/script>/gi, ' ');
    const visibleSpaced = decodeXmlEntities(bodyNoScripts.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim());
    const visibleTight = decodeXmlEntities(bodyNoScripts.replace(/<[^>]+>/g, '').replace(/\s+/g, ' ').trim());

    checkTokenHitInText(visibleSpaced, 'html:text', deny, policy, hits, seenKeys);
    if (visibleTight !== visibleSpaced) {
      checkTokenHitInText(visibleTight, 'html:textTight', deny, policy, hits, seenKeys);
    }

    return {
      ok: hits.length === 0,
      format: 'html',
      hits,
      ...(hits.length > 0
        ? {
            errorCode: 'EXPORT_LEAK_DETECTED',
            reason: `HTML 산출물에서 비공개 정보 ${hits.length}건이 감지되어 반출을 중단했습니다.`,
          }
        : {}),
      scannedUnits: 1,
    };
  } catch (err) {
    return {
      ok: false,
      format: 'html',
      hits: [
        {
          category: 'scanFailure',
          token: err instanceof Error ? err.message : 'HTML_SCAN_ERROR',
          location: 'html',
        },
      ],
      errorCode: 'EXPORT_SCAN_FAILED',
      reason: 'HTML 검사 중 오류가 발생하여 반출을 차단했습니다.',
      scannedUnits: 0,
    };
  }
}

function extractRawPdfMetadataText(buffer: Buffer): string {
  const latin = buffer.toString('latin1');
  const utf8 = buffer.toString('utf8');
  const fragments: string[] = [];

  // XMP metadata blocks
  for (const m of utf8.matchAll(/<x:xmpmeta[\s\S]*?<\/x:xmpmeta>/gi)) {
    fragments.push(decodeXmlEntities(m[0].replace(/<[^>]+>/g, ' ')));
  }

  // Common PDF Info dictionary & URI entries
  for (const m of latin.matchAll(/\/(?:Title|Subject|Author|Keywords|Creator|Producer|URI)\s*\(([^()]*)\)/g)) {
    const raw = m[1];
    // Handle UTF-16BE BOM (\xfe\xff) if present
    if (raw.startsWith('\xfe\xff')) {
      const bytes = Buffer.from(raw.slice(2), 'latin1');
      let decoded = '';
      for (let i = 0; i + 1 < bytes.length; i += 2) {
        decoded += String.fromCharCode((bytes[i] << 8) | bytes[i + 1]);
      }
      fragments.push(decoded);
    } else {
      fragments.push(raw);
    }
  }

  return fragments.join(' ').replace(/\s+/g, ' ').trim();
}

function ensurePdfJsNodeGlobals(): void {
  const g = globalThis as Record<string, unknown>;
  if (typeof g.DOMMatrix === 'undefined') {
    g.DOMMatrix = class DOMMatrixPolyfill {
      a = 1;
      b = 0;
      c = 0;
      d = 1;
      e = 0;
      f = 0;
      is2D = true;
      isIdentity = true;
      constructor(init?: number[] | string) {
        if (Array.isArray(init) && init.length >= 6) {
          [this.a, this.b, this.c, this.d, this.e, this.f] = init;
        }
      }
      multiply() {
        return new (g.DOMMatrix as new () => object)();
      }
      translate() {
        return new (g.DOMMatrix as new () => object)();
      }
      scale() {
        return new (g.DOMMatrix as new () => object)();
      }
      transformPoint(pt?: { x?: number; y?: number }) {
        const x = Number(pt?.x ?? 0);
        const y = Number(pt?.y ?? 0);
        return {
          x: this.a * x + this.c * y + this.e,
          y: this.b * x + this.d * y + this.f,
          z: 0,
          w: 1,
        };
      }
    };
  }
}

async function resolvePdfJsWorkerSrcUrl(): Promise<string | null> {
  try {
    const [{ existsSync }, pathMod, { pathToFileURL }, { createRequire }] = await Promise.all([
      import('node:fs'),
      import('node:path'),
      import('node:url'),
      import('node:module'),
    ]);
    const candidates: string[] = [
      pathMod.join(process.cwd(), 'node_modules/pdfjs-dist/legacy/build/pdf.worker.mjs'),
      pathMod.join(process.cwd(), 'node_modules/pdf-parse/dist/worker/esm/pdf.worker.mjs'),
    ];
    try {
      const req = createRequire(pathMod.join(process.cwd(), 'package.json'));
      candidates.unshift(req.resolve('pdfjs-dist/legacy/build/pdf.worker.mjs'));
    } catch {
      // ignore resolve failure
    }
    for (const candidate of candidates) {
      if (candidate && existsSync(candidate)) {
        return pathToFileURL(candidate).href;
      }
    }
  } catch {
    // ignore fs/module unavailable
  }
  return null;
}

export async function extractPdfPagesText(
  buf: Buffer,
): Promise<{ extractedPages: string[]; pageCount: number }> {
  ensurePdfJsNodeGlobals();
  const workerUrl = await resolvePdfJsWorkerSrcUrl();
  let tier1Err: unknown = null;

  try {
    const pdfMod = (await import('pdf-parse')) as {
      PDFParse?: (new (opts: { data: Uint8Array; verbosity?: number }) => {
        getText: () => Promise<{
          text?: string;
          total?: number;
          pages?: Array<{ text?: string; num?: number }>;
        }>;
        destroy?: () => Promise<void>;
      }) & { setWorker?: (workerSrc?: string) => string };
      default?: (buf: Buffer) => Promise<{ text?: string; numpages?: number }>;
    };

    if (typeof pdfMod.PDFParse === 'function') {
      if (workerUrl && typeof pdfMod.PDFParse.setWorker === 'function') {
        pdfMod.PDFParse.setWorker(workerUrl);
      }
      const parser = new pdfMod.PDFParse({ data: new Uint8Array(buf), verbosity: 0 });
      try {
        const res = await parser.getText();
        if (Array.isArray(res?.pages) && res.pages.length > 0) {
          return {
            extractedPages: res.pages.map((p) => String(p?.text ?? '')),
            pageCount: Number(res?.total ?? res.pages.length) || res.pages.length,
          };
        }
        const stripped = String(res?.text ?? '').replace(/^\s*--\s*\d+\s+of\s+\d+\s*--\s*$/gm, '');
        const splitPages = stripped.split('\f');
        return {
          extractedPages: splitPages,
          pageCount: Number(res?.total ?? 0) || splitPages.filter((p) => p.trim().length > 0).length,
        };
      } finally {
        await parser.destroy?.().catch(() => {});
      }
    }

    if (typeof pdfMod.default === 'function') {
      const res = await pdfMod.default(buf);
      const rawText = String(res?.text ?? '');
      const splitPages = rawText.split('\f');
      return {
        extractedPages: splitPages,
        pageCount: Number(res?.numpages ?? 0) || splitPages.filter((p) => p.trim().length > 0).length,
      };
    }
    throw new Error('PDF_PARSER_UNAVAILABLE');
  } catch (err) {
    tier1Err = err;
  }

  // Tier 2: direct pdfjs-dist legacy extraction with explicit workerSrc or workerless parameters
  let tier2Err: unknown = null;
  try {
    const pdfjs = (await import('pdfjs-dist/legacy/build/pdf.mjs')) as {
      GlobalWorkerOptions?: { workerSrc?: string };
      getDocument: (params: Record<string, unknown>) => {
        promise: Promise<{
          numPages: number;
          getPage: (n: number) => Promise<{
            getTextContent: () => Promise<{ items: Array<{ str?: string }> }>;
            cleanup?: () => void;
          }>;
          destroy?: () => Promise<void>;
        }>;
      };
    };
    if (workerUrl && pdfjs.GlobalWorkerOptions) {
      pdfjs.GlobalWorkerOptions.workerSrc = workerUrl;
    }
    const task = pdfjs.getDocument({
      data: new Uint8Array(buf),
      verbosity: 0,
      disableWorker: true,
      isEvalSupported: false,
      useWorkerFetch: false,
    });
    const doc = await task.promise;
    try {
      const extractedPages: string[] = [];
      for (let i = 1; i <= doc.numPages; i++) {
        const page = await doc.getPage(i);
        try {
          const content = await page.getTextContent();
          const line = (content.items || [])
            .map((it) => (typeof it?.str === 'string' ? it.str : ''))
            .join(' ');
          extractedPages.push(line);
        } finally {
          page.cleanup?.();
        }
      }
      return { extractedPages, pageCount: doc.numPages };
    } finally {
      await doc.destroy?.().catch(() => {});
    }
  } catch (err) {
    tier2Err = err;
  }

  const m1 = tier1Err instanceof Error ? tier1Err.message : String(tier1Err ?? '');
  const m2 = tier2Err instanceof Error ? tier2Err.message : String(tier2Err ?? '');
  console.error('[export-leak-scanner] PDF text extraction failed:', { tier1: m1, tier2: m2 });
  throw new Error(m2 || m1 || 'PDF_EXTRACT_ERROR');
}

export async function scanPdfBufferForLeaks(
  buffer: Buffer | Uint8Array | null | undefined,
  deny: DisclosureDenyTokens,
  policyInput?: Partial<ImDisclosurePolicy> | null,
): Promise<ExportLeakScanResult> {
  const policy = resolveImDisclosurePolicy(policyInput);
  if (!buffer || buffer.byteLength < 32) {
    return {
      ok: false,
      format: 'pdf',
      hits: [{ category: 'scanFailure', token: 'EMPTY_PDF_BUFFER', location: 'pdf' }],
      errorCode: 'EMPTY_OR_UNREADABLE_ARTIFACT',
      reason: '생성된 PDF 파일이 비어 있어 검사를 통과할 수 없습니다.',
      scannedUnits: 0,
    };
  }

  const buf = Buffer.isBuffer(buffer) ? buffer : Buffer.from(buffer);
  const header = buf.subarray(0, 5).toString('ascii');
  if (header !== '%PDF-') {
    return {
      ok: false,
      format: 'pdf',
      hits: [{ category: 'scanFailure', token: 'INVALID_PDF_HEADER', location: 'pdf' }],
      errorCode: 'EMPTY_OR_UNREADABLE_ARTIFACT',
      reason: '유효하지 않은 PDF 형식이 감지되어 반출을 차단했습니다.',
      scannedUnits: 0,
    };
  }

  let extractedPages: string[] = [];
  let pageCount = 0;

  try {
    const extracted = await extractPdfPagesText(buf);
    extractedPages = extracted.extractedPages;
    pageCount = extracted.pageCount;
  } catch (err) {
    return {
      ok: false,
      format: 'pdf',
      hits: [
        {
          category: 'scanFailure',
          token: err instanceof Error ? err.message : 'PDF_EXTRACT_ERROR',
          location: 'pdf-parse',
        },
      ],
      errorCode: 'EXPORT_SCAN_FAILED',
      reason: 'PDF 텍스트 추출에 실패하여 안전을 확인할 수 없으므로 반출을 차단했습니다.',
      scannedUnits: 0,
    };
  }

  const combinedExtractedText = extractedPages.join('\n').trim();
  if (combinedExtractedText.length === 0 || pageCount < 1) {
    return {
      ok: false,
      format: 'pdf',
      hits: [{ category: 'scanFailure', token: 'EMPTY_PDF_TEXT', location: 'pdf-parse' }],
      errorCode: 'EMPTY_OR_UNREADABLE_ARTIFACT',
      reason: '텍스트를 읽을 수 없는 빈 PDF가 생성되어 반출을 차단했습니다.',
      scannedUnits: pageCount,
    };
  }

  const hits: ExportLeakHit[] = [];
  const seenKeys = new Set<string>();

  extractedPages.forEach((pageText, idx) => {
    const trimmed = pageText.trim();
    if (!trimmed) return;
    checkTokenHitInText(trimmed, `pdf:page${idx + 1}`, deny, policy, hits, seenKeys);
    const compact = trimmed.replace(/\s+/g, '');
    if (compact !== trimmed) {
      checkTokenHitInText(compact, `pdf:page${idx + 1}:compact`, deny, policy, hits, seenKeys, {
        checkGenericPatterns: false,
      });
    }
  });

  const rawMeta = extractRawPdfMetadataText(buf);
  if (rawMeta) {
    checkTokenHitInText(rawMeta, 'pdf:metadata', deny, policy, hits, seenKeys);
  }

  return {
    ok: hits.length === 0,
    format: 'pdf',
    hits,
    ...(hits.length > 0
      ? {
          errorCode: 'EXPORT_LEAK_DETECTED',
          reason: `PDF 산출물에서 비공개 정보 ${hits.length}건이 감지되어 반출을 중단했습니다.`,
        }
      : {}),
    scannedUnits: Math.max(pageCount, extractedPages.filter((p) => p.trim().length > 0).length),
  };
}

function formatLeakCategoryKo(category: ExportLeakHit['category']): string {
  switch (category) {
    case 'addressDetail':
      return '상세 지번·도로명';
    case 'buildingName':
      return '건물명';
    case 'tenantName':
      return '임차 상호';
    case 'ownerPhone':
      return '소유주 연락처';
    case 'privateMemo':
      return '비공개 메모';
    case 'detailLotPattern':
      return '상세 지번·도로명 패턴';
    case 'testPrivateCanary':
      return '비공개 식별자';
    default:
      return '비공개 항목';
  }
}

function formatLeakLocationKo(location: string): string {
  const slideM = location.match(/slide(\d+)/i);
  if (slideM) return `${slideM[1]}면`;
  const pageM = location.match(/page(\d+)/i);
  if (pageM) return `${pageM[1]}쪽`;
  if (/metadata|core\.xml|app\.xml/i.test(location)) return '문서 정보';
  return location;
}

export function buildExportLeakBlockedPayload(scan: ExportLeakScanResult) {
  // T2-05: Diversify reported hit categories so buildingName hits never crowd out tenantName hits.
  const diversifiedHits: ExportLeakHit[] = [];
  const pickedIndices = new Set<number>();
  const seenCats = new Set<string>();
  for (let i = 0; i < scan.hits.length && diversifiedHits.length < 10; i++) {
    const h = scan.hits[i];
    if (!seenCats.has(h.category)) {
      seenCats.add(h.category);
      diversifiedHits.push(h);
      pickedIndices.add(i);
    }
  }
  for (let i = 0; i < scan.hits.length && diversifiedHits.length < 10; i++) {
    if (!pickedIndices.has(i)) {
      diversifiedHits.push(scan.hits[i]);
    }
  }
  const uniqueDetails = Array.from(
    new Set(
      diversifiedHits.slice(0, 6).map(
        (h) => `${formatLeakLocationKo(h.location)} ${formatLeakCategoryKo(h.category)}`,
      ),
    ),
  );
  const detailSuffix = uniqueDetails.length > 0 ? ` (${uniqueDetails.join(', ')})` : '';
  const baseReason = scan.reason
    ? `${scan.reason.replace(/\.$/, '')}${detailSuffix}.`
    : `공개 범위를 확인할 수 없거나 비공개 정보가 남아 있어 파일을 만들지 않았어요${detailSuffix}.`;
  return {
    ok: false,
    error: scan.errorCode || 'EXPORT_LEAK_DETECTED',
    code: scan.errorCode || 'EXPORT_LEAK_DETECTED',
    reason: baseReason,
    suggestion: '공개 설정 확인하기 후 다시 받을 수 있어요.',
    format: scan.format,
    violationCount: scan.hits.length,
    locations: diversifiedHits.map((h) => ({
      category: h.category,
      location: h.location,
    })),
  };
}

export { DEFAULT_IM_DISCLOSURE_POLICY };
