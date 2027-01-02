/**
 * @file private-entity-extractor.ts
 * @description Cycle 1 Structural Eradication (Lever ④) — Strict JSON Entity Extraction +
 * Deterministic Fail-Closed Enforcement.
 *
 * Separates entity extraction (union of deterministic regex extractors + optional isolated
 * JSON-only LLM extraction) from blocking (100% deterministic token/stem matching over
 * every free-text field before public DealCard publish).
 */
import { z } from 'zod';
import { callLLM } from '@/ai/llm-client';
import { getModel } from '@/ai/model-selector';
import {
  buildRedactionChipsWithEntities,
  extractMemoRedactionChips,
  extractMemoTenantNames,
} from './memo-redaction-chips';
export { buildRedactionChipsWithEntities };
import { findExactLeaseAmountLeakages, type BlindViolation } from './blind-guard';

export const ExtractedPrivateEntitiesSchema = z.object({
  tenants: z.array(z.string().trim().min(1).max(60)).max(40).default([]),
  buildingNames: z.array(z.string().trim().min(1).max(60)).max(20).default([]),
  addresses: z.array(z.string().trim().min(1).max(100)).max(20).default([]),
  ownerContacts: z.array(z.string().trim().min(1).max(40)).max(20).default([]),
  owners: z.array(z.string().trim().min(1).max(60)).max(20).default([]),
  roadNames: z.array(z.string().trim().min(1).max(60)).max(20).default([]),
  exactAmounts: z.array(z.string().trim().min(1).max(40)).max(30).default([]),
});

export type ExtractedPrivateEntities = z.infer<typeof ExtractedPrivateEntitiesSchema>;

const PROTECTED_MEDICAL_STEM_RE =
  /(?:치|내|외|안|피부|정형외|산부인|비뇨기|이비인후|소아|제)$/;

const PROTECTED_NOUN_SUFFIX_RE =
  /(?:치과|내과|외과|안과|피부과|정형외과|산부인과|비뇨기과|이비인후과|소아과|제과|상가|식당가|빌라|태권도|합기도|검도|유도|권도|요가|스파|사우나|파스타|피자|플라자|프라자|오페라|카메라|시네마|파르마|스튜디오|오디오|라디오|아보카도|아틀리에|까페|카페|뷔페|파르페|크레페|라떼)$/;

const GENERIC_CRE_ENTITY_RE =
  /^(?:브랜드사옥|스포츠센터|피트니스센터|근생빌딩|근린생활시설|근린생활|근생|업무시설|상업용빌딩|오피스빌딩|임대빌딩|사옥빌딩|꼬마빌딩|중소형빌딩|오피스|빌딩|사옥|신축부지|나대지|단독주택|다가구주택|카페|커피|음식점|식당|병원|의원|치과|약국|은행|편의점|사무실|학원|미용실|세탁소|꽃집|상가|점포|매장|소매점|임차인|임차인들|세입자|세입자들|들하고|하고|소유주|소유자|건물주|토지주|주인|매도인|매수인|사장님|대표님|원장님|회장님|직접|비공개|미확인|확인중|공실|임대|전세|월세|보증금|관리비|렌트프리|무상임대|명도|철거|신축|주차|승강기|엘리베이터|도로|대지|연면적|토지|업무공간|상업공간|사무공간|공용공간|전용공간|주차공간|임대공간|유휴공간|생활공간|휴게공간|수납공간|여유공간|독립공간|복합공간|내부공간|외부공간|중심|위주|기반|주력|특화|밀집|집객|상권|배후|유동|안정|우수|전반|대표|고급|프리미엄|인기|트렌디|생활|밀착|지역|권역|구역|일대|인근|주변|가까움|인접함|정면|전면|후면|측면|좌측|우측|앞쪽|뒤쪽|안쪽|바깥쪽|코너|각지|대로변|이면|역세권|초역세권|도보권|접근|가시성|희소성|공원|숲길|경의선|경의선숲길|홍대|한강|탄천|가로수길|연트럴파크|단차|레벨|공부상|출입|진출입|동선|복층|고층|저층|기준층|상층부|하층부|지상층|지하층|전층만실|만실|옥외|자주식|기계식|개별|통합|일괄|잔금|즉시|미정|미합의|미완료|진행|검토|활용|확보|형성|일부|절반|반만|반은|나머지|일부분|반층|전부|모두|사용중|거주중|입주중|임대중|공실중|운영중|영업중|본사|창고|제\d+종일반주거지역|준주거지역|일반상업지역|중심상업지역|근린상업지역|전용주거지역)$/;

const GENERIC_TENANT_DESC_SUFFIX_RE =
  /(?:중심|위주|기반|주력|특화|상권|배후|권역|일대|인근|주변|역세권|도보권|숲길|공원|업종|시설|임대|임차|수익|운영|구성|현황|조건|수요|입지|동선|규모|만실|공실|명도|승계|협의|확인|검토|활용|확보|형성)$/;

const KNOWN_KR_GU_RE =
  /^(?:강남|서초|송파|마포|성동|용산|영등포|강서|강동|강북|광진|동작|관악|은평|노원|도봉|중랑|양천|구로|금천|동대문|서대문|성북|종로|중|동|서|남|북|분당|수정|중원|기흥|수지|처인|원미|소사|오정|덕양|일산동|일산서|장안|권선|팔달|영통|만안|동안|상록|단원|연수|남동|부평|계양|미추홀|해운대|수영|부산진|동래|연제|사하|금정|사상|수성|달서|달성|유성|대덕|청원|상당|서원|흥덕|덕진|완산|동남|서북|성산|의창|마산합포|마산회원|진해|포항남|포항북)구$/;

const NON_ADMIN_FOOD_OR_BRAND_SUFFIX_RE =
  /(?:스시|사시|택시|전시|입시|낚시|문시|접시|아저씨|냉면|라면|쫄면|소면|당면|밀면|국수면|우동면|짜장면|짬뽕면|비빔면|온면|제면|식면|우동|규동|텐동|카츠동|사케동|호르몬동|문구|가구|공구|완구|침구|청구|식구|누리|소리|거리|자리|무리|우리|유리|수리|도리|고리|베리|체리|메리|페리|케리|테리|프리|트리|그리|드리|브리|스리|마리)$/;

const ADMIN_REGION_OR_STATION_RE =
  /^[가-힣0-9]+(?:특별시|광역시|시|군|동(?:\d+가)?|읍|면|(?<!(?:베이커|갤러|팩토|로스터|브루어|라이브러|스토리|주얼|악세서|액세서|파티세|인테|패밀|델|크|모|소|두|주|보))리|역)$/;

function isAdminRegionOrStationToken(compact: string): boolean {
  if (!compact) return false;
  if (NON_ADMIN_FOOD_OR_BRAND_SUFFIX_RE.test(compact)) return false;
  if (KNOWN_KR_GU_RE.test(compact)) return true;
  return ADMIN_REGION_OR_STATION_RE.test(compact);
}

const SPECIFIC_ADDRESS_NUMBER_RE =
  /(?:(?:산\s*)?\d{1,4}-\d{1,4}(?:번지)?|\d{1,4}\s*번지|(?:[가-힣0-9]+(?:로|길))\s*\d{1,4}(?:-\d{1,3})?)/;

const BAND_AMOUNT_SUFFIX_RE = /(?:대|미만|이상|초과|내외|전후)$/;

const ROAD_WIDTH_RE = /^(?:도로|전면도로|인접도로|진입도로|이면도로|소로|중로|대로)\s*\d+(?:\.\d+)?\s*(?:m|미터)?$/i;

/**
 * Strips 20+ Korean particles & role suffixes (`으로부터`, `측에서`, `과는`, `이랑`, etc.)
 * while preserving medical/retail noun suffixes (`서연치과는` → `서연치과`, `별잎공방과는` → `별잎공방`).
 */
export function stripKoreanParticlesExtended(raw: string): string {
  const token = String(raw || '').trim().replace(/[.,;:()[\]·/"'“”‘’]+$/g, '');
  if (!token) return '';

  // 3–5 char particles / compound postpositions (e.g. "한빛제과에서는요", "누리온텍으로부터는", "청운빌딩이라고")
  const longStripped = token.replace(
    /(?:으로부터는|로부터는|에서는요|에게는요|한테서는|으로부터|로부터|에서는|에게서|한테서|측에서|측으로|측과는|에게는|한테는|과는요|와는요|이라고|이라는)$/,
    '',
  );
  if (longStripped !== token && longStripped.length >= 2) {
    return longStripped;
  }

  // 2-char particles with medical suffix guard (`과는` / `와는`)
  if (/(?:과는|와는)$/.test(token)) {
    const stem = token.slice(0, -2);
    if (token.endsWith('과는') && PROTECTED_MEDICAL_STEM_RE.test(stem)) {
      return `${stem}과`;
    }
    if (stem.length >= 2) return stem;
  }

  const twoChar = token.replace(
    /(?:에서|으로|부터|까지|이랑|하고|측이|측은|측는|측과|측와|에게|한테|에는|에도|과는|와는|라고|라는)$/,
    '',
  );
  if (twoChar !== token && twoChar.length >= 2) {
    return twoChar;
  }

  if (PROTECTED_NOUN_SUFFIX_RE.test(token)) {
    return token;
  }

  const oneChar = token.replace(/(?:은|는|이|가|을|를|와|과|랑|에|의|도)$/, '');
  if (oneChar !== token && oneChar.length >= 2) {
    return oneChar;
  }

  return token;
}

function normalizeEntityKey(s: string): string {
  return stripKoreanParticlesExtended(s).toLowerCase().replace(/\s+/g, '');
}

const BUILDING_STEM_SUFFIX_RE =
  /(?:스퀘어빌딩|메디컬빌딩|오피스빌딩|빌딩|타워|스퀘어|팰리스|펠리스|프라자|플라자|센터|캐슬|하우스|맨션|빌라|오피스텔|파크|몰|회관|사옥|여관|모텔|호텔|홀딩스|파트너스|자산운용|인베스트먼트|에셋|개발|건설|산업|디앤씨|디엔씨)$/;

const SAFE_STEM_DENY_RE =
  /^(?:근생|근린|상업|업무|주거|신축|구축|꼬마|소형|대형|중소형|단독|자체|브랜드|스포츠|피트니스|메디컬|오피스|사옥|임대|투자|수익|매각|개발|전층|통임대|본사|서울|강남|서초|송파|마포|성동|용산|중구|종로|영등포|강서|강동|강북|광진|동작|관악|은평|노원|도봉|중랑|양천|구로|금천|동대문|서대문|성북|홍대|성수|여의도|판교|분당|잠실|역삼|논현|신사|청담|삼성|서교|동교|합정|연남|망원|공덕|한남|이태원|명동|을지로)$/;

const ROAD_CURRENCY_PARTICLE_RE = /^(?:억|천|만|원|평|㎡|년|개월|일|대|층|호)으?로$|\d\s*(?:억|천|만|원|평|㎡|년|개월|일|대|층|호)으?로$/;

const FLOOR_TOKEN_RE =
  /^(?:지하|지상)?\s*B?\d+(?:\s*[~,-]\s*(?:지하|지상)?\s*B?\d+)?\s*(?:F|층)?$|^(?:지하|지상)\d*(?:층|F)?$/i;

const LEASE_AMOUNT_SHORTHAND_RE =
  /^(?:보증금|임대보증금|임대료|월세|전세|관리비|보|월|전|관)\s*\d[\d,.]*(?:\s*(?:억|천|백|만|원))?$/;

function extractUniqueBuildingStem(name: string): string | null {
  const compact = String(name || '').trim().replace(/\s+/g, '');
  if (!BUILDING_STEM_SUFFIX_RE.test(compact)) return null;
  const stem = compact.replace(BUILDING_STEM_SUFFIX_RE, '').trim();
  if (stem.length < 2) return null;
  if (GENERIC_CRE_ENTITY_RE.test(stem)) return null;
  if (isAdminRegionOrStationToken(stem)) return null;
  if (SAFE_STEM_DENY_RE.test(stem)) return null;
  if (/^\d+$/.test(stem)) return null;
  return stem;
}

function sanitizeEntityList(
  items: ReadonlyArray<unknown>,
  kind: keyof ExtractedPrivateEntities,
): string[] {
  const out: string[] = [];
  const seen = new Set<string>();
  for (const raw of items) {
    if (typeof raw !== 'string') continue;
    const trimmed = raw.trim();
    if (!trimmed) continue;
    const cleaned =
      kind === 'tenants' || kind === 'buildingNames' || kind === 'owners'
        ? stripKoreanParticlesExtended(trimmed)
        : trimmed;
    if (kind === 'tenants' || kind === 'buildingNames' || kind === 'owners') {
      const compact = cleaned.replace(/\s+/g, '');
      if (cleaned.length < 2) continue;
      if (GENERIC_CRE_ENTITY_RE.test(compact)) continue;
      if (
        kind === 'tenants' &&
        (GENERIC_CRE_ENTITY_RE.test(compact.replace(/(?:으)?로$/, '')) ||
          /^(?:공실|명도|전세|월세|임대|매각|매매|철거|신축)(?:으)?로$/.test(compact))
      ) {
        continue;
      }
      if (isAdminRegionOrStationToken(compact)) continue;
      if (kind === 'tenants' && GENERIC_TENANT_DESC_SUFFIX_RE.test(compact)) continue;
      if (kind === 'owners' && /^(?:책임|부담|협의|소유|보유|법인|개인|임대|매도|매수|진행|완료|예정|가능|불가|직접|동의|사용|사용중|거주|거주중|직영|입주중|운영중|영업중|본인)$/.test(compact)) continue;
      if (ROAD_WIDTH_RE.test(cleaned)) continue;
      if (FLOOR_TOKEN_RE.test(compact)) continue;
      if (LEASE_AMOUNT_SHORTHAND_RE.test(compact)) continue;
      if (/^\d+(?:[.,]\d+)?(?:평|㎡|억|천|만|원|개월|년|대|분|m)?$/i.test(cleaned)) continue;
    }
    if (kind === 'addresses') {
      if (ROAD_WIDTH_RE.test(cleaned)) continue;
      if (ROAD_CURRENCY_PARTICLE_RE.test(cleaned.replace(/\s+\d+(?:-\d+)?$/, ''))) continue;
      if (!SPECIFIC_ADDRESS_NUMBER_RE.test(cleaned)) continue;
    }
    if (kind === 'roadNames') {
      const compact = cleaned.replace(/\s+/g, '');
      if (compact.length < 3) continue;
      if (!/(?:대로|로|길)$/.test(compact)) continue;
      // Claude T1-08 (R10) + IMP-039: Redact local side-streets ('~길', e.g. 연무장길, 테헤란로25길) and numbered road tokens,
      // while sparing numberless major arterial boulevards ('서초대로', '강남대로').
      if (!/길$/.test(compact) && !/\d/.test(compact)) continue;
      if (/^(?:도로|전면도로|인접도로|진입도로|이면도로|광대로|중로|소로|세로|대로|차도로|보도로|주도로)$/.test(compact)) continue;
      if (ROAD_CURRENCY_PARTICLE_RE.test(compact)) continue;
    }
    if (kind === 'exactAmounts') {
      if (!/\d/.test(cleaned)) continue;
      if (BAND_AMOUNT_SUFFIX_RE.test(cleaned.replace(/\s+/g, ''))) continue;
      if (findExactLeaseAmountLeakages(cleaned).length === 0) continue;
    }
    if (kind === 'ownerContacts' && cleaned.replace(/\D/g, '').length < 7) continue;
    const key = cleaned.toLowerCase().replace(/\s+/g, '');
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(cleaned);
  }
  return out;
}

export function extractPrivateEntitiesDeterministic(memoText: string): ExtractedPrivateEntities {
  const source = String(memoText || '').trim();
  if (!source) {
    return {
      tenants: [],
      buildingNames: [],
      addresses: [],
      ownerContacts: [],
      owners: [],
      roadNames: [],
      exactAmounts: [],
    };
  }

  const chips = extractMemoRedactionChips(source);
  const tenants: string[] = [...extractMemoTenantNames(source)];
  const buildingNames: string[] = [];
  const addresses: string[] = [];
  const ownerContacts: string[] = [];
  const owners: string[] = [];
  const roadNames: string[] = [];

  for (const chip of chips) {
    if (chip.kind === 'tenant') tenants.push(chip.token);
    else if (chip.kind === 'building') buildingNames.push(chip.token);
    else if (chip.kind === 'jibun') addresses.push(chip.token);
    else if (chip.kind === 'phone') ownerContacts.push(chip.token);
    else if (chip.kind === 'owner') owners.push(chip.token);
  }

  // Catch owner/building label prefixes & existing buildings before "건물 있음/철거"
  const bldgLabelRe = /(?:매물명|건물명|빌딩명)\s*[:：]\s*([가-힣A-Za-z0-9.\s&_-]{2,30})/g;
  let m: RegExpExecArray | null;
  while ((m = bldgLabelRe.exec(source)) !== null) {
    const val = (m[1] || '').split(/[\n(/·]/)[0]?.trim() || '';
    if (val) buildingNames.push(val);
  }
  const existingBldgRe =
    /(?:^|[\s,(·/])([가-힣A-Za-z0-9]{2,15})\s*(?:건물\s*(?:있음|존재|소재|철거)|철거\s*후)/g;
  while ((m = existingBldgRe.exec(source)) !== null) {
    const val = stripKoreanParticlesExtended((m[1] || '').trim());
    if (
      val.length >= 2 &&
      !/^(?:기존|노후|구옥|단독|근생|상가|본|해당|현재|신축|철거|건물|다세대|다가구|주택|빌딩|상업)$/.test(val)
    ) {
      buildingNames.push(val);
    }
  }

  // Spaced proper building/facility phrases (e.g. "별하온 스포츠센터", "해온누리 스포츠센터는")
  const spacedFacilityRe =
    /(?:^|[\s,(·/:：])([가-힣A-Za-z0-9]{2,12})\s+(스포츠센터|피트니스센터|메디컬센터|브랜드사옥|비즈니스센터)(?=(?:이라고|라고|은|는|이|가|을|를|의|에서|로|으로|와|과|도)?(?:[\s,(·/.]|$))/g;
  while ((m = spacedFacilityRe.exec(source)) !== null) {
    const prefix = stripKoreanParticlesExtended((m[1] || '').trim());
    const facility = (m[2] || '').trim();
    if (
      prefix.length >= 2 &&
      !/^B?\d+(?:\s*[~,-]\s*B?\d+)?(?:F|층)?$/i.test(prefix) &&
      !/^(?:지하(?:\d+층?)?|지상(?:\d+층?)?|전층|옥상|루프탑)$/i.test(prefix) &&
      !GENERIC_CRE_ENTITY_RE.test(prefix) &&
      !isAdminRegionOrStationToken(prefix)
    ) {
      buildingNames.push(`${prefix} ${facility}`);
      if (prefix.length >= 3) buildingNames.push(prefix);
    }
  }

  // Derive unique stems from proper building names and corporate owner names (e.g. 세르빈홀딩스 -> 세르빈)
  for (const bName of [...buildingNames, ...owners]) {
    const stem = extractUniqueBuildingStem(bName);
    if (stem && stem.length >= 3) {
      buildingNames.push(stem);
    }
  }

  // Prefix building role + proper name (e.g. "브랜드사옥 모노그라운드 매각")
  const prefixRoleBldgRe =
    /(?:^|[\s,(·/:：])(?:브랜드사옥|단독사옥|사옥|건물|빌딩)\s+([가-힣A-Za-z0-9]{2,15})(?=\s*(?:매각|매매|임대|인수|소재|위치|전층|신축|철거|[,/·.\n]|$))/g;
  while ((m = prefixRoleBldgRe.exec(source)) !== null) {
    const val = stripKoreanParticlesExtended((m[1] || '').trim());
    if (
      val.length >= 2 &&
      !GENERIC_CRE_ENTITY_RE.test(val) &&
      !isAdminRegionOrStationToken(val)
    ) {
      buildingNames.push(val);
    }
  }
  const corpPrefixTenantRe = /(?:㈜|\(주\)|주식회사\s*)([가-힣A-Za-z][가-힣A-Za-z0-9&]{1,18})/g;
  while ((m = corpPrefixTenantRe.exec(source)) !== null) {
    if (m[1]) tenants.push(stripKoreanParticlesExtended(m[1]));
  }

  // Derive local side-street ('~길', e.g. 연무장길, 테헤란로25길) names from specific road-address tokens.
  // Claude T1-08 (R10): Do NOT emit numberless major arterial boulevards (서초대로, 강남대로) into roadNames.
  for (const addr of addresses) {
    const roadM = addr.match(/^([가-힣]{2,12}(?:(?:대로|로|길)\s*\d{1,4}(?:번)?길|길))\s+\d{1,5}(?:-\d{1,5})?$/);
    if (roadM && roadM[1]) {
      const bareRoad = roadM[1].replace(/\s+/g, '');
      if (!ROAD_CURRENCY_PARTICLE_RE.test(bareRoad)) {
        roadNames.push(bareRoad);
      }
    }
  }
  // Also extract standalone numbered sub-street alleys directly from memo (e.g. 테헤란로25길)
  const subGilRe = /[가-힣]{2,10}(?:대로|로|길)\s*\d{1,4}(?:번)?길(?![가-힣0-9])/g;
  while ((m = subGilRe.exec(source)) !== null) {
    roadNames.push((m[0] || '').replace(/\s+/g, ''));
  }

  // Catch standalone brand tokens followed by extended particles + lease/sales context
  const extendedTenantRe =
    /(?:^|[\s,(·/])([가-힣A-Za-z][가-힣A-Za-z0-9&]{2,20})(?:으로부터|로부터|측에서|측이|측은|측과|에서는|에서|에게|에|이랑|과는|와는|이|가)\s*(?:임차|임대|입점|영업|운영|사용|쓰고|쓰는(?:\s*중)?|본사로|창고로|사무실로|매장으로|전세|월세|월\s*\d|보증금|보\s*\d|렌트프리|명도|계약|약정|만기)/g;
  while ((m = extendedTenantRe.exec(source)) !== null) {
    if (m[1]) tenants.push(m[1]);
  }

  return {
    tenants: sanitizeEntityList(tenants, 'tenants'),
    buildingNames: sanitizeEntityList(buildingNames, 'buildingNames'),
    addresses: sanitizeEntityList(addresses, 'addresses'),
    ownerContacts: sanitizeEntityList(ownerContacts, 'ownerContacts'),
    owners: sanitizeEntityList(owners, 'owners'),
    roadNames: sanitizeEntityList(roadNames, 'roadNames'),
    exactAmounts: [],
  };
}

/**
 * Optional isolated JSON-only LLM entity extractor.
 * Never throws or blocks callers; returns `null` on timeout/error/test/mock.
 */
export async function extractPrivateEntitiesWithLlm(
  memoText: string,
): Promise<Partial<ExtractedPrivateEntities> | null> {
  const source = String(memoText || '').trim();
  if (source.length < 12) return null;
  if (process.env.NODE_ENV === 'test' || process.env.VITEST === 'true') return null;

  try {
    const llmRes = await callLLM(
      {
        systemPrompt: [
          '당신은 한국 상업용 부동산 비정형 메모에서 비공개 식별 엔티티만 추출하는 보안 분류기입니다.',
          '반드시 순수 JSON 객체만 반환하십시오.',
          '스키마: {"tenants":[],"buildingNames":[],"addresses":[],"roadNames":[],"owners":[],"ownerContacts":[],"exactAmounts":[]}',
          '규칙:',
          '- tenants: 특정 상호/브랜드/임차인명(조사 및 ㈜/(주)/주식회사 접두어 제거, 일반 업종명 "카페/치과/사무실/브랜드사옥/스포츠센터/절반/전면/후면" 제외)',
          '- buildingNames: 고유 건물명(공백 포함 고유 시설명 예: "별하온 스포츠센터", 숙박/사옥 예: "금화장여관"/"한결브랜드사옥" 포함, 일반어 "근생빌딩/사옥/신축부지" 제외)',
          '- addresses: 지번·도로명 건물번호("도로 4m" 같은 도로 폭, "월 880만으로 2028" 같은 금액 제외)',
          '- roadNames: 번호를 뗀 고유 도로명/골목명(예: "테헤란로25길", "연무장길", 일반어 "도로/대로변" 제외)',
          '- owners: 건물주/토지주 성명 및 법인명(예: "박정호", "최다온", "이영숙", "세르빈홀딩스")',
          '- ownerContacts: 소유주/담당자 전화번호(숫자 7자리 이상)',
          '- exactAmounts: 층별 정밀 보증금/월세/전세 금액 원문(예: "월 210만원", "전세 8천만원")',
        ].join('\n'),
        userPrompt: source.slice(0, 2000),
        model: getModel('sol'),
        reasoningEffort: 'low',
        temperature: 0,
        maxTokens: 900,
        responseFormat: 'json_object',
      },
      { allowMock: false, timeoutMs: 12_000 },
    );
    if ((llmRes as { isMock?: boolean }).isMock) return null;
    const rawContent = typeof llmRes.content === 'string' ? llmRes.content.trim() : '';
    if (!rawContent) return null;
    const jsonMatch = rawContent.match(/\{[\s\S]*\}/);
    if (!jsonMatch) return null;
    const parsedJson = JSON.parse(jsonMatch[0]) as unknown;
    const parsed = ExtractedPrivateEntitiesSchema.safeParse(parsedJson);
    if (parsed.success) return parsed.data;
    if (parsedJson && typeof parsedJson === 'object' && !Array.isArray(parsedJson)) {
      const rec = parsedJson as Record<string, unknown>;
      const salvaged: Partial<ExtractedPrivateEntities> = {};
      for (const k of [
        'tenants',
        'buildingNames',
        'addresses',
        'ownerContacts',
        'owners',
        'roadNames',
        'exactAmounts',
      ] as const) {
        if (Array.isArray(rec[k])) {
          salvaged[k] = (rec[k] as unknown[])
            .filter((x): x is string => typeof x === 'string' && x.trim().length > 0 && x.trim().length <= 100)
            .map((x) => x.trim())
            .slice(0, 40);
        }
      }
      return salvaged;
    }
    return null;
  } catch {
    return null;
  }
}

export function readExtractedPrivateEntitiesFromRecord(
  raw: unknown,
): Partial<ExtractedPrivateEntities> | null {
  if (!raw || typeof raw !== 'object') return null;
  const parsed = ExtractedPrivateEntitiesSchema.partial().safeParse(raw);
  return parsed.success ? parsed.data : null;
}

export function mergePrivateEntities(
  memoText: string,
  extra?: Partial<ExtractedPrivateEntities> | null,
): ExtractedPrivateEntities {
  const det = extractPrivateEntitiesDeterministic(memoText);
  return {
    tenants: sanitizeEntityList([...det.tenants, ...(extra?.tenants ?? [])], 'tenants'),
    buildingNames: sanitizeEntityList(
      [...det.buildingNames, ...(extra?.buildingNames ?? [])],
      'buildingNames',
    ),
    addresses: sanitizeEntityList([...det.addresses, ...(extra?.addresses ?? [])], 'addresses'),
    ownerContacts: sanitizeEntityList(
      [...det.ownerContacts, ...(extra?.ownerContacts ?? [])],
      'ownerContacts',
    ),
    owners: sanitizeEntityList([...det.owners, ...(extra?.owners ?? [])], 'owners'),
    roadNames: sanitizeEntityList([...det.roadNames, ...(extra?.roadNames ?? [])], 'roadNames'),
    exactAmounts: sanitizeEntityList(
      [...det.exactAmounts, ...(extra?.exactAmounts ?? [])],
      'exactAmounts',
    ),
  };
}

export function hasAnyExtractedPrivateEntity(entities: ExtractedPrivateEntities): boolean {
  return (
    entities.tenants.length > 0 ||
    entities.buildingNames.length > 0 ||
    entities.addresses.length > 0 ||
    entities.ownerContacts.length > 0 ||
    entities.owners.length > 0 ||
    entities.roadNames.length > 0 ||
    entities.exactAmounts.length > 0
  );
}

/**
 * Deterministic fail-closed leakage scanner over free-text public copy entries.
 */
export function findExtractedEntityLeakages(
  entries: ReadonlyArray<{ text: string; pointIndex: number }>,
  entities: ExtractedPrivateEntities,
  options?: { region?: string },
): BlindViolation[] {
  const regionTokens = new Set(
    String(options?.region || '')
      .split(/\s+/)
      .map((tok) => normalizeEntityKey(tok))
      .filter((tok) => tok.length >= 2),
  );
  const violations: BlindViolation[] = [];
  const checkEntityList = (
    list: ReadonlyArray<string>,
    label: string,
    mode: 'stem' | 'exact_digits' | 'substring',
    skipRegionTokens = false,
  ) => {
    for (const rawEntity of list) {
      const cleanEntity = rawEntity.trim();
      if (!cleanEntity) continue;
      const entityNorm =
        mode === 'exact_digits'
          ? cleanEntity.replace(/\D/g, '')
          : mode === 'stem'
            ? normalizeEntityKey(cleanEntity)
            : cleanEntity.toLowerCase().replace(/\s+/g, '');
      if (entityNorm.length < (mode === 'exact_digits' ? 7 : 2)) continue;
      if (skipRegionTokens && regionTokens.has(entityNorm)) continue;

      for (const entry of entries) {
        const txt = String(entry.text || '').trim();
        if (!txt) continue;

        let matched = false;
        if (mode === 'exact_digits') {
          matched = txt.replace(/\D/g, '').includes(entityNorm);
        } else if (mode === 'stem') {
          const compactTxt = txt.toLowerCase().replace(/\s+/g, '');
          if (compactTxt.includes(entityNorm)) {
            matched = true;
          } else {
            const tokens = txt.split(/[\s,·/|()[\]:;]+/);
            matched = tokens.some((tok) => normalizeEntityKey(tok) === entityNorm);
          }
        } else {
          matched = txt.toLowerCase().replace(/\s+/g, '').includes(entityNorm);
        }

        if (matched) {
          const cleanLast = cleanEntity.replace(/[^가-힣0-9A-Za-z]/g, '');
          const lastCode = cleanLast.charCodeAt(cleanLast.length - 1);
          const josa =
            lastCode >= 0xac00 && lastCode <= 0xd7a3
              ? (lastCode - 0xac00) % 28 !== 0
                ? '이'
                : '가'
              : /[013678]$/.test(cleanLast)
                ? '이'
                : '가';
          violations.push({
            pointIndex: entry.pointIndex,
            pointText: txt,
            keyword: cleanEntity,
            reason: `${label}(${cleanEntity})${josa} 공개 문구에 포함되어 발행할 수 없습니다.`,
            severity: 'error',
          });
          break;
        }
      }
    }
  };

  checkEntityList(entities.tenants, '비공개 임차인 상호', 'stem', true);
  checkEntityList(entities.buildingNames, '비공개 건물명', 'stem', true);
  checkEntityList(entities.addresses, '비공개 지번/주소', 'substring', true);
  checkEntityList(entities.roadNames, '비공개 도로명', 'substring', true);
  checkEntityList(entities.owners, '비공개 소유주명', 'stem', true);
  checkEntityList(entities.ownerContacts, '비공개 연락처', 'exact_digits', false);
  checkEntityList(entities.exactAmounts, '비공개 정밀 임대금액', 'substring', false);

  return violations;
}
