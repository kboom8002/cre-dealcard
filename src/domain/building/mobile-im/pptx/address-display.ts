/**
 * @file address-display.ts
 * @description R4 — 지번 우선 + 도로명 병기 주소 해석기 (Basic IM 표지·물건 개요·토지 정보·입지 정보·모바일 IM 공용)
 *
 * 원칙:
 * 1. 지번주소와 도로명주소가 모두 확인되면 지적도(번지수) 기준으로 우선 표기한다:
 *    - twoLine:    `시도 시군구 동/리 번지 [외 N필지]\n(도로명 건물번호)`
 *    - singleLine: `시도 시군구 동/리 번지 [외 N필지] (도로명 건물번호)`
 * 2. 지번주소가 명시 필드에 없더라도 19자리 PNU의 본번·부번·산 여부와
 *    중개인 메모/본문 텍스트 내 지번 표기가 100% 일치하면 결정론적으로 복원한다.
 * 3. 확인되지 않은 지번이나 도로명은 절대 추정·생성하지 않으며 단일 줄로 폴백한다 (Rule 34).
 */

interface ParsedJibun {
  dong: string;
  isMount: boolean;
  bun: string;
  ji: string;
}

function parseJibunAddress(address: string): ParsedJibun | null {
  if (!address) return null;
  const regex = /([가-힣0-9]+(?:동(?:\d+가)?|읍|면|리|가))\s+(산)?\s*(\d+)(?:-(\d+))?(?:\s|$)/;
  const match = address.trim().match(regex);
  if (!match) return null;
  return {
    dong: match[1],
    isMount: match[2] === '산',
    bun: match[3],
    ji: match[4] || '0',
  };
}

export interface DualLineAddressInput {
  roadAddress?: string | null;
  jibunAddress?: string | null;
  pnu?: string | null;
  parcelCount?: number | null;
  landUsePlan?: Record<string, any> | null;
  buildingRegister?: Record<string, any> | null;
  memoTexts?: Array<string | null | undefined>;
}

export interface DualLineAddressResult {
  roadLine: string;
  jibunLine: string | null;
  fullJibunLine?: string | null;
  shortRoadLine?: string | null;
  twoLine: string;
  singleLine: string;
}

const PARCEL_SUFFIX_RE = /\s+외\s+(\d+)\s*필지\s*$/;
const ROAD_TOKEN_RE = /[가-힣0-9]+(?:로|길)\s+\d+(?:-\d+)?/;
const SIDO_PREFIX_RE =
  /^(?:서울특별시|서울시|서울|부산광역시|부산시|부산|대구광역시|대구시|대구|인천광역시|인천시|인천|광주광역시|광주시|광주|대전광역시|대전시|대전|울산광역시|울산시|울산|세종특별자치시|세종시|세종|경기도|경기|강원특별자치도|강원도|강원|충청북도|충북|충청남도|충남|전북특별자치도|전라북도|전북|전라남도|전남|경상북도|경북|경상남도|경남|제주특별자치도|제주도|제주)\s+/;

/**
 * 전체 주소(도로명 또는 지번)에서 `시도 + 시군구(+ 읍/면)` 행정구역 접두부를 추출한다.
 * 예: `"경기도 용인시 기흥구 죽전로 57"` → `"경기도 용인시 기흥구"`
 */
function extractAdminPrefix(addr: string): string {
  const trimmed = String(addr || '').trim();
  if (!trimmed) return '';
  const roadMatch = ROAD_TOKEN_RE.exec(trimmed);
  if (roadMatch && roadMatch.index > 0) {
    return trimmed.slice(0, roadMatch.index).trim();
  }
  const sidoMatch = SIDO_PREFIX_RE.exec(trimmed);
  const restAfterSido = sidoMatch ? trimmed.slice(sidoMatch[0].length) : trimmed;
  const sigunguMatch = /^((?:[가-힣]+(?:시|군|구)\s+)+)/.exec(restAfterSido);
  if (sidoMatch && sigunguMatch) {
    return `${sidoMatch[0].trim()} ${sigunguMatch[1].trim()}`.trim();
  }
  if (sigunguMatch) {
    return sigunguMatch[1].trim();
  }
  return sidoMatch ? sidoMatch[0].trim() : '';
}

/**
 * 도로명주소에서 앞쪽 시·도/시·군·구 행정구역 접두를 제거해 `죽전로 57`, `서운로6길 22` 형태의 간결한 도로명을 반환한다.
 */
function toShortRoad(road: string): string {
  const trimmed = String(road || '').trim();
  if (!trimmed) return '';
  const m = /([가-힣0-9]+(?:로|길)\s+\d+(?:-\d+)?(?:\s+[가-힣0-9-]+)?)$/.exec(trimmed);
  if (m) return m[1].trim();
  return trimmed
    .replace(SIDO_PREFIX_RE, '')
    .replace(/^(?:[가-힣]+(?:시|군|구)\s+)+/, '')
    .trim();
}

function stripParcelSuffix(addr: string): { clean: string; inferredCount: number | null } {
  const trimmed = String(addr || '').trim();
  const m = PARCEL_SUFFIX_RE.exec(trimmed);
  if (!m) return { clean: trimmed, inferredCount: null };
  const extra = parseInt(m[1], 10);
  return {
    clean: trimmed.slice(0, m.index).trim(),
    inferredCount: Number.isFinite(extra) && extra >= 1 ? extra + 1 : null,
  };
}

/**
 * 지번주소에서 시도·시군구 접두사를 제거하여 `당산동5가 11-47` 형태의 축약 지번을 반환한다.
 */
function toShortJibun(jibun: string): string {
  const { clean } = stripParcelSuffix(jibun);
  const parsed = parseJibunAddress(clean);
  if (parsed && parsed.dong && parsed.bun) {
    const lot = `${parsed.isMount ? '산 ' : ''}${parsed.bun}${parsed.ji && parsed.ji !== '0' ? `-${parsed.ji}` : ''}`;
    return `${parsed.dong} ${lot}`;
  }
  // 시도/시군구 접두 제거 폴백
  return clean
    .replace(/^(?:서울특별시|서울시|서울|부산광역시|부산시|부산|대구광역시|대구시|대구|인천광역시|인천시|인천|광주광역시|광주시|광주|대전광역시|대전시|대전|울산광역시|울산시|울산|세종특별자치시|세종시|세종|경기도|경기|강원특별자치도|강원도|강원|충청북도|충북|충청남도|충남|전북특별자치도|전라북도|전북|전라남도|전남|경상북도|경북|경상남도|경남|제주특별자치도|제주도|제주)\s+/, '')
    .replace(/^(?:[가-힣]+(?:시|군|구)\s+)+/, '')
    .trim();
}

/**
 * 19자리 PNU에서 산 여부·본번·부번을 파싱한다.
 * PNU 구조: 법정동코드(10) + 필지구분(1: '1'일반, '2'산) + 본번(4) + 부번(4)
 */
function parsePnuLot(pnu: string | null | undefined): {
  isMount: boolean;
  bun: string;
  ji: string;
  lotText: string;
} | null {
  const raw = String(pnu || '').trim();
  if (!/^\d{19}$/.test(raw)) return null;
  const sanFlag = raw[10];
  const bunNum = parseInt(raw.slice(11, 15), 10);
  const jiNum = parseInt(raw.slice(15, 19), 10);
  if (!Number.isFinite(bunNum) || bunNum <= 0) return null;
  const isMount = sanFlag === '2';
  const bun = String(bunNum);
  const ji = Number.isFinite(jiNum) && jiNum > 0 ? String(jiNum) : '0';
  const lotText = `${isMount ? '산 ' : ''}${bun}${ji !== '0' ? `-${ji}` : ''}`;
  return { isMount, bun, ji, lotText };
}

/**
 * 명시적 지번 필드가 없을 때 PNU(본번·부번)와 텍스트(메모·원문·도로명 괄호 법정동)를 대조하여
 * 결정론적으로 확인된 지번만 복원한다.
 */
function resolveVerifiedJibunFromPnuAndTexts(
  pnu: string | null | undefined,
  texts: Array<string | null | undefined>,
  roadOrNewPlatPlc: string,
): string | null {
  const pnuLot = parsePnuLot(pnu);
  if (!pnuLot) return null;

  // 1) 텍스트 내 `동/읍/면/리/가 + 본번(-부번)` 패턴 전수 검사 후 PNU 본번·부번 일치 검증
  const candidateRe = /([가-힣0-9]+(?:동(?:\d+가)?|읍|면|리|가))\s+(산?\s*\d+(?:-\d+)?)/g;
  for (const t of texts) {
    if (!t || typeof t !== 'string') continue;
    candidateRe.lastIndex = 0;
    let m: RegExpExecArray | null;
    while ((m = candidateRe.exec(t)) !== null) {
      const dong = m[1].trim();
      const lotRaw = m[2].replace(/\s+/g, ' ').trim();
      const candidate = `${dong} ${lotRaw}`;
      const parsed = parseJibunAddress(candidate);
      if (
        parsed &&
        parsed.bun === pnuLot.bun &&
        parsed.ji === pnuLot.ji &&
        parsed.isMount === pnuLot.isMount
      ) {
        return `${parsed.dong} ${pnuLot.lotText}`;
      }
    }
  }

  // 2) 도로명주소 괄호 표기 법정동 예: `(당산동5가)` 또는 `(역삼동, ...)` + PNU 본번-부번
  const parenMatch = /\(([가-힣0-9]+(?:동(?:\d+가)?|읍|면|리|가))(?:[,，\s][^)]*)?\)/.exec(roadOrNewPlatPlc);
  if (parenMatch) {
    const dong = parenMatch[1].trim();
    return `${dong} ${pnuLot.lotText}`;
  }

  return null;
}

function appendLotParcelSuffix(address: string, count: number): string {
  if (!address || count <= 1 || /필지/.test(address)) return address;
  const hasExplicitMultiLots = /\d+(?:-\d+)?\s*[,/·]\s*(?:산\s*)?\d+/.test(address);
  if (hasExplicitMultiLots) return address;
  return `${address} 외 ${count - 1}필지`;
}

export function resolveDualLineAddress(input: DualLineAddressInput): DualLineAddressResult {
  const br = input.buildingRegister ?? {};
  const lup = input.landUsePlan ?? {};

  // 1. 도로명 후보 추출 (roadAddress가 지번 전용 문자열일 때는 건축물대장 newPlatPlc 도로명 폴백 활용)
  const normalizeRoadCandidate = (raw: unknown): { clean: string; inferredCount: number | null; raw: string } => {
    const s = String(raw || '').trim();
    const { clean: stripped, inferredCount } = stripParcelSuffix(s);
    const noParen = stripped
      .replace(/\s*\([^)]*\)\s*$/, '')
      .replace(/([가-힣0-9]+(?:로|길)\s+\d+(?:-\d+)?)번지$/, '$1')
      .trim();
    return { clean: noParen, inferredCount, raw: s };
  };
  const primaryRoadCand = normalizeRoadCandidate(input.roadAddress);
  const brRoadCand = normalizeRoadCandidate(br.newPlatPlc);
  const primaryHasRoadToken = Boolean(primaryRoadCand.clean) && ROAD_TOKEN_RE.test(primaryRoadCand.clean);
  const brHasRoadToken = Boolean(brRoadCand.clean) && ROAD_TOKEN_RE.test(brRoadCand.clean);

  const rawRoadInput = primaryHasRoadToken
    ? primaryRoadCand.raw
    : brHasRoadToken
      ? brRoadCand.raw
      : primaryRoadCand.raw || brRoadCand.raw;
  const cleanRoad = primaryHasRoadToken
    ? primaryRoadCand.clean
    : brHasRoadToken
      ? brRoadCand.clean
      : primaryRoadCand.clean || brRoadCand.clean;
  const roadInferredCount = primaryRoadCand.inferredCount ?? brRoadCand.inferredCount;
  const jibunFromRoadProp =
    !primaryHasRoadToken &&
    Boolean(primaryRoadCand.clean) &&
    Boolean(parseJibunAddress(primaryRoadCand.clean))
      ? primaryRoadCand.clean
      : '';

  // 2. 명시적 지번 후보 추출 (공부/SSoT 정본 vs landUsePlan 폴백 분리)
  const lupCombined =
    lup.ldCodeNm && lup.mnnmSlno
      ? `${String(lup.ldCodeNm).trim()} ${String(lup.mnnmSlno).trim()}`
      : '';
  const authJibunRaw = String(
    input.jibunAddress ||
    br.platPlc ||
    ''
  ).trim();
  const lupJibunRaw = String(
    lup.jibunAddress ||
    lup.address ||
    lupCombined ||
    ''
  ).trim();
  const { clean: cleanAuthJibun, inferredCount: authJibunInferredCount } = stripParcelSuffix(authJibunRaw);
  const { clean: cleanLupJibun, inferredCount: lupJibunInferredCount } = stripParcelSuffix(lupJibunRaw);
  const jibunInferredCount = authJibunInferredCount ?? lupJibunInferredCount;

  // 만약 roadAddress로 들어온 문자열이 실제로는 지번주소이고 명시적 지번이 비어 있는 경우
  const roadLooksLikeJibunOnly =
    Boolean(cleanRoad) &&
    !ROAD_TOKEN_RE.test(cleanRoad) &&
    Boolean(parseJibunAddress(cleanRoad));

  const roadLine = roadLooksLikeJibunOnly ? '' : cleanRoad;
  let resolvedJibun: string | null = null;
  let rawFullJibunSource = '';

  if (cleanAuthJibun && !ROAD_TOKEN_RE.test(cleanAuthJibun)) {
    resolvedJibun = toShortJibun(cleanAuthJibun);
    rawFullJibunSource = cleanAuthJibun;
  } else if (jibunFromRoadProp) {
    resolvedJibun = toShortJibun(jibunFromRoadProp);
    rawFullJibunSource = jibunFromRoadProp;
  } else if (roadLooksLikeJibunOnly) {
    resolvedJibun = toShortJibun(cleanRoad);
    rawFullJibunSource = cleanRoad;
  } else if (cleanLupJibun && !ROAD_TOKEN_RE.test(cleanLupJibun)) {
    resolvedJibun = toShortJibun(cleanLupJibun);
    rawFullJibunSource = cleanLupJibun;
  } else {
    const searchTexts: Array<string | null | undefined> = [
      ...(input.memoTexts ?? []),
      rawRoadInput,
      typeof br.newPlatPlc === 'string' ? br.newPlatPlc : null,
    ];
    resolvedJibun = resolveVerifiedJibunFromPnuAndTexts(input.pnu, searchTexts, rawRoadInput || String(br.newPlatPlc || ''));
  }

  const effectiveParcelCount =
    (typeof input.parcelCount === 'number' && Number.isFinite(input.parcelCount) && input.parcelCount >= 2)
      ? Math.floor(input.parcelCount)
      : (roadInferredCount ?? jibunInferredCount ?? 1);

  const adminPrefix = extractAdminPrefix(rawFullJibunSource) || extractAdminPrefix(roadLine);
  // Juso API의 jibunAddr 끝에 붙는 기존 공부 건물명('역삼동 832-7 황화빌딩', '대흥동 12-41 이대역스타힐스')이
  // 중개인 지정 표지 건물명('한빛타워'·'신축부지')과 충돌하지 않도록 항상 순수 행정구역+번지(resolvedJibun)로 조립한다.
  const fullJibunBase = resolvedJibun
    ? adminPrefix
      ? `${adminPrefix} ${resolvedJibun}`
      : resolvedJibun
    : null;

  // 지번과 도로명이 모두 존재하고 서로 다른 경우 → 지적도 기준: `지번주소 (도로명)`
  if (roadLine && resolvedJibun && fullJibunBase && roadLine !== resolvedJibun) {
    const jibunWithParcel = appendLotParcelSuffix(resolvedJibun, effectiveParcelCount);
    const fullJibunWithParcel = appendLotParcelSuffix(fullJibunBase, effectiveParcelCount);
    const shortRoad = toShortRoad(roadLine) || roadLine;
    return {
      roadLine,
      jibunLine: jibunWithParcel,
      fullJibunLine: fullJibunWithParcel,
      shortRoadLine: shortRoad,
      twoLine: `${fullJibunWithParcel}\n(${shortRoad})`,
      singleLine: `${fullJibunWithParcel} (${shortRoad})`,
    };
  }

  // 지번만 있거나 도로명만 있는 경우 (정식 시·도/시·군·구 보존)
  const fallbackBase = fullJibunBase || roadLine || cleanRoad || stripParcelSuffix(rawRoadInput).clean || '';
  const fallbackWithParcel = fallbackBase ? appendLotParcelSuffix(fallbackBase, effectiveParcelCount) : '';
  const shortJibunFallback = resolvedJibun ? appendLotParcelSuffix(resolvedJibun, effectiveParcelCount) : null;
  return {
    roadLine: roadLine ? appendLotParcelSuffix(roadLine, effectiveParcelCount) : fallbackWithParcel,
    jibunLine: shortJibunFallback,
    fullJibunLine: fullJibunBase ? appendLotParcelSuffix(fullJibunBase, effectiveParcelCount) : null,
    shortRoadLine: roadLine ? toShortRoad(roadLine) : null,
    twoLine: fallbackWithParcel,
    singleLine: fallbackWithParcel,
  };
}
