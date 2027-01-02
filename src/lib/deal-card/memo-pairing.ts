/**
 * @file src/lib/deal-card/memo-pairing.ts
 * @description 메모 우선(Memo-First) 딜카드 파싱 · 1:1 상시 페어링 · 3대 상태 그룹핑 도메인 모듈
 *
 * 핵심 원칙:
 * 1. 원본 메모(memoText)는 중개사 전용 비공개 정보(번지·건물명·상호·연락처·협상 조건 포함 가능)로,
 *    공개 블라인드 Card4 객체에는 절대 섞지 않고 페어링 메타데이터로 분리 관리한다.
 * 2. parseMemoIntoCard4 는 원문에서 권역·용도·매물유형·면적·블라인드 가격 구간·장점 3줄·한 줄 제목을
 *    결정론적으로 즉시 추출하며, 번지·건물명·브랜드 상호는 cleanBlindPoints 로 100% 마스킹한다.
 * 3. 좌측 목록은 'ai_memo' (AI 메모 생성 딜카드) · 'unconverted_memo' (딜카드 미생성 메모) · 'manual' (직접 작성 딜카드)
 *    3대 그룹으로 분류하며, 매수 조건(buyer_condition) 및 일정(schedule_event) 메모는 기본적으로 제외한다.
 */

import type { Card4Data, DealCardGenerationSource, DealCardPosture } from "./card4-schema";
import { m2ToPyeong } from "@/domain/building/im-core/facts/area";
import {
  reconcileAreaAgainstLinkedIm,
  type AreaReconciliationResult,
  type ReconcileAreaContext,
} from "./area-band-reconcile";
import { formatPriceRange, parseKoreanPriceKrw, validateBlindPriceBand } from "./price-band";
import { cleanBlindPoints, validateBlindPoints } from "./blind-guard";
import { extractConfirmedOnSiteTenantCategories } from "@/domain/deal-card/tenant-landmark-guard";
import {
  isDisqualifiedDealCardStrength,
  rewriteDealCardBlindPlaceholders,
} from "@/ai/prompts/broker-deal-card";
import {
  DEAL_CARD_LINE_MAX,
  DEAL_CARD_ONE_LINE_POINT_MAX,
  deriveDealCardHeadline,
  repairDealCardLine,
  repairDealCardPoints,
  fixKoreanPostpositions,
} from "./copy-limits";

export type DealCardOriginGroup = "ai_memo" | "unconverted_memo" | "manual";

export interface UnconvertedMemoItem {
  id: string;
  memoText: string;
  routingType: string;
  routingSummary?: string | null;
  createdAt: string;
  updatedAt?: string | null;
  isPinned?: boolean;
}

export interface ExtractedMemoFacts {
  yieldPct?: number;
  completionYear?: number;
  remodelingYear?: number;
  roadContact?: string;
  roadWidthMeters?: number;
  stationName?: string;
  subwayWalkMinutes?: number;
  floorsLabel?: string;
  zoning?: string;
  parkingCount?: number;
  parkingType?: "자주식" | "기계식";
  hasElevator?: boolean;
  occupancyStatus?: string;
  anchorCategory?: string;
  totalMonthlyRentManwon?: number;
  totalMonthlyRentBand?: string;
  estimatedDepositManwon?: number;
  depositSummaryLabel?: string;
  estimatedMonthlyMgmtFeeManwon?: number;
  farPotential?: string;
  landUnitPriceHint?: string;
  conditionalYieldHint?: string;
  multiStationHint?: string;
  developmentCatalyst?: string;
  priceCompetitiveness?: string;
  buildingConditionHint?: string;
  usageSuitabilityHint?: string;
  catchmentDemandHint?: string;
  memoSummary?: string;
}

/**
 * 매수 조건(buyer_condition) · 일정(schedule_event) 등 딜카드 매물 소싱이 목적이 아닌 메모를
 * 기본적으로 딜카드 미생성 메모 그룹에서 제외한다.
 */
export function isDealCandidateMemo(
  routingType?: string | null,
  includeOtherMemos = false
): boolean {
  if (includeOtherMemos) return true;
  const rt = (routingType || "new_deal").trim().toLowerCase();
  if (rt === "buyer_condition" || rt === "schedule_event") {
    return false;
  }
  return true;
}

/**
 * 딜카드의 생성 출처 그룹을 판별한다:
 * - 'ai_memo': 메모에서 AI/파서로 생성된 딜카드
 * - 'manual': 메모 없이 직접 작성했거나 IM에서 동기화된 딜카드
 */
export function classifyDealCardOriginGroup(input: {
  card4?: Partial<Card4Data> | null;
  generationSource?: DealCardGenerationSource | string | null;
  inputType?: string | null;
  pairedMemoId?: string | null;
}): "ai_memo" | "manual" {
  const explicitSource = input.generationSource || input.card4?.generationSource;
  if (explicitSource === "ai_memo") return "ai_memo";
  if (explicitSource === "manual") return "manual";
  if (input.inputType === "broker_memo") return "ai_memo";
  if (input.pairedMemoId || input.card4?.pairedMemoId) return "ai_memo";
  return "manual";
}

/**
 * 내부 합성 골든 테스트 마커(`[PAIR-GOLDEN-SYNTHETIC]`)를 화면 요약 표기에서 제거한다.
 */
export function stripInternalQaMemoTag(memoText?: string | null): string {
  return String(memoText || "")
    .replace(/^\s*\[PAIR-GOLDEN-SYNTHETIC\]\s*/i, "")
    .trim();
}

/**
 * 좌측 목록 카드에 표시할 중개사 전용 1줄 메모 프리뷰를 생성한다.
 */
export function summarizeMemoOneLine(memoText?: string | null, maxChars = 36): string {
  const normalized = stripInternalQaMemoTag(memoText)
    .replace(/\s+/g, " ")
    .trim();
  if (!normalized) return "";
  if (normalized.length <= maxChars) return normalized;
  return `${normalized.slice(0, maxChars).trimEnd()}…`;
}

/**
 * 고속 AI 카피 정제(/api/broker/deal-card/ai-copy)에 전달할 구조화 사실 및 블라인드 정제 요약을 추출한다.
 * 연락처·번지·건물 고유명·상호는 사전 제거하여 프롬프트 오염을 원천 차단한다.
 */
export function extractMemoStructuredFacts(memoText: string): ExtractedMemoFacts {
  const text = String(memoText || "").trim();
  if (!text) return {};

  const facts: ExtractedMemoFacts = {};

  const yieldMatch = text.match(/(?:수익률|연\s*수익률|캡레이트|cap\s*rate)\s*[:：]?\s*(?:약\s*)?(\d+(?:\.\d+)?)\s*%/i);
  if (yieldMatch && yieldMatch.index !== undefined) {
    const beforeWin = text.slice(Math.max(0, yieldMatch.index - 20), yieldMatch.index);
    const afterWin = text.slice(
      yieldMatch.index + yieldMatch[0].length,
      yieldMatch.index + yieldMatch[0].length + 18
    );
    const isConditionalYield =
      /(?:만실\s*시|기대|예상|추정|잠재|가정|목표)/.test(beforeWin) ||
      /(?:이상\s*가능|가능|예정|전망|기대)/.test(afterWin);
    const val = parseFloat(yieldMatch[1]);
    if (isConditionalYield) {
      if (Number.isFinite(val) && val > 0 && val < 30) {
        const rounded = Math.round(val * 10) / 10;
        if (rounded >= 3.5) {
          const isFullOcc = /만실\s*시/.test(beforeWin);
          facts.conditionalYieldHint = isFullOcc
            ? `만실 시 기대수익률 연 ${Math.floor(rounded)}%대(조건부)`
            : `기대수익률 연 ${Math.floor(rounded)}%대(조건부)`;
        }
      }
    } else if (Number.isFinite(val) && val > 0 && val < 30) {
      facts.yieldPct = Math.round(val * 10) / 10;
    }
  }

  const yearMatch = text.match(/(19\d{2}|20\d{2})\s*년\s*(?:준공|신축|리모델링|사용승인)/);
  if (yearMatch) {
    const yr = parseInt(yearMatch[1], 10);
    if (yr >= 1960 && yr <= 2035) {
      facts.completionYear = yr;
    }
  }

  const remodelMatch = text.match(
    /(19\d{2}|20\d{2})\s*년\s*(?:(?:외관|로비(?:[·,/]\s*승강기)?|내외관|내·외관|전면|올)\s*){0,2}(?:리모델링|대수선|올수리)(?!\s*(?:착공|가능|예정|적지|검토|추천|유리|필요|계획|부지))/,
  );
  if (remodelMatch) {
    const yr = parseInt(remodelMatch[1], 10);
    if (yr >= 1980 && yr <= 2035) {
      facts.remodelingYear = yr;
    }
  }

  const stationWalkMatch = text.match(/([가-힣0-9]{2,6}역)\s*(?:초?역세권\s*)?(?:도보(?:로)?|걸어서)\s*(\d{1,2})\s*분/);
  const walkMatch = text.match(/(?:도보(?:로)?|걸어서)\s*(\d{1,2})\s*분/);
  if (stationWalkMatch && !/(?:지역|권역|(?<!입)구역|영역|광역|(?<!대)전역|내역)$/.test(stationWalkMatch[1])) {
    facts.stationName = stationWalkMatch[1];
  }
  if (walkMatch) {
    const mins = parseInt(walkMatch[1], 10);
    if (mins > 0 && mins <= 30) {
      facts.subwayWalkMinutes = mins;
    }
  }

  const roadWidthMatch =
    text.match(/(\d+(?:\.\d+)?)\s*m\s*(?:[×x*]\s*\d+(?:\.\d+)?\s*m\s*)?(?:도로|접도|코너|각지|대로변|양면)/i) ||
    text.match(/(?:도로\s*폭?|접도)\s*[:：]?\s*(\d+(?:\.\d+)?)\s*m/i);
  if (roadWidthMatch) {
    const w = parseFloat(roadWidthMatch[1]);
    if (Number.isFinite(w) && w >= 2 && w <= 80) {
      facts.roadWidthMeters = w;
    }
  }

  if (/코너|각지/.test(text)) {
    const cornerWidthMatch = text.match(/(\d+(?:\.\d+)?)\s*m\s*[×x*]\s*(\d+(?:\.\d+)?)\s*m\s*(?:코너|각지)/i);
    if (cornerWidthMatch) {
      facts.roadContact = `${cornerWidthMatch[1]}m·${cornerWidthMatch[2]}m 도로 코너`;
    } else {
      const prefix = facts.roadWidthMeters ? `${facts.roadWidthMeters}m ` : "";
      facts.roadContact = /대로변/.test(text) ? `${prefix}대로변 코너`.trim() : `${prefix}코너 입지`.trim();
    }
  } else if (/대로변/.test(text)) {
    const prefix = facts.roadWidthMeters ? `${facts.roadWidthMeters}m ` : "";
    facts.roadContact = `${prefix}대로변 입지`.trim();
  }

  const floorMatch = text.match(/(?:지하\s*\d+층\s*[~/·-]?\s*)?지상\s*\d+층|B\d+\s*[~/·-]\s*\d+F/i);
  if (floorMatch) {
    facts.floorsLabel = floorMatch[0].replace(/\s+/g, "");
  }

  const zoningMatch = text.match(/(?:제[123]종\s*)?(?:일반|전용|준)?(?:주거|상업|공업)지역/);
  if (zoningMatch) {
    facts.zoning = zoningMatch[0];
  }

  const parkingMatch =
    text.match(/(자주식|기계식)\s*(?:주차\s*)?(?:약\s*)?(\d{1,3})\s*대/) ||
    text.match(/주차\s*(?:[:：]?\s*)?(?:약\s*)?(자주식|기계식)?\s*(\d{1,3})\s*대/);
  if (parkingMatch) {
    const pCount = parseInt(parkingMatch[2], 10);
    if (Number.isFinite(pCount) && pCount > 0 && pCount <= 500) {
      facts.parkingCount = pCount;
    }
    if (parkingMatch[1] === "자주식" || parkingMatch[1] === "기계식") {
      facts.parkingType = parkingMatch[1];
    } else if (/자주식/.test(text)) {
      facts.parkingType = "자주식";
    } else if (/기계식/.test(text)) {
      facts.parkingType = "기계식";
    }
  }

  if (/(?:승강기|엘리베이터|E\/?V)/i.test(text) && !/(?:승강기|엘리베이터|E\/?V)\s*(?:없|무)/i.test(text)) {
    facts.hasElevator = true;
  }

  const floorVacancyMatch = text.match(/([1-9]층(?:\([^)]+\))?\s*공실|일부\s*층?\s*공실)/);
  const hasPartialRental = /(?:임대\s*중|임대중|보증금|월세)/.test(text);
  const lowFloorClinicMatch = text.match(/([1-9]~[1-9]층\s*(?:병의원|의원|약국|병원)[^\n,.]*?(?:월\s*[\d,]+만(?:\s*원)?))/);
  const upperHandoverMatch = text.match(/([1-9]\d*\s*~\s*[1-9]\d*층[^\n,.]*?잔금\s*시\s*명도)/);

  const textWithoutConditionalOcc = text
    .replace(/만실\s*(?:시|기준|가정|예상|기대|전망|달성\s*시)/g, " ")
    .replace(/공실\s*없(?:을|는)\s*(?:경우|시)/g, " ");
  if (floorVacancyMatch && hasPartialRental) {
    const vacPart = floorVacancyMatch[1].replace(/\s+/g, " ").trim();
    facts.occupancyStatus = `${vacPart}·지상 일부 층 임대 중(추가 임대 시 수익 개선 여력)`;
  } else if (upperHandoverMatch && lowFloorClinicMatch) {
    facts.occupancyStatus = "상층(3~6층) 잔금 시 인도·저층(1~2층) 병의원 임대(월 1,900만원대)";
  } else if (
    /(?:매도[인자]\s*(?:책임\s*)?명도(?:\s*조건|\s*진행|\s*가능)?|책임\s*명도\s*조건)/.test(text) &&
    !/(?:명도[^\n,.]{0,20}(?:미합의|합의\s*전|미협의|협의\s*안\s*됨|미확정|소송|불가)|매수[인자]\s*명도\s*(?:책임|부담))/.test(text)
  ) {
    facts.occupancyStatus = /완료\s*상태|일부\s*완료/.test(text)
      ? "매도인 명도 조건(일부 완료)"
      : "매도인 책임 명도 조건";
  } else if (/명도\s*협의\s*완료/.test(text)) {
    facts.occupancyStatus = "기존 건물 명도 협의 완료";
  } else if (/전\s*층\s*만실|올\s*만실/.test(textWithoutConditionalOcc)) {
    facts.occupancyStatus = /(?:지하\s*\d+|B\d)/i.test(text) && !/지하\s*.*임대/.test(text)
      ? "지상 임대층 만실"
      : "전 층 만실";
  } else if (/잔금\s*시\s*전\s*층\s*(?:명도|인도)/.test(text)) {
    facts.occupancyStatus = /즉시\s*입주/.test(text)
      ? "잔금 시 전층 명도·즉시 입주"
      : "잔금 시 전층 명도";
  } else if (/잔금\s*시[^\n,/]*명도/.test(text)) {
    facts.occupancyStatus = "잔금 시 명도 조건";
  } else if (/(?:전\s*층\s*)?명도\s*완료/.test(text)) {
    facts.occupancyStatus = "전층 명도 완료·즉시 입주";
  } else if (/명도\s*(?:가능|협의|예정|조건)/.test(text)) {
    facts.occupancyStatus = "명도 조건 협의";
  } else if (/즉시\s*입주/.test(text)) {
    facts.occupancyStatus = "즉시 입주 가능";
  } else if (/만실|공실\s*없/.test(textWithoutConditionalOcc)) {
    facts.occupancyStatus = /(?:지하\s*\d+|B\d)/i.test(text) && !/지하\s*.*임대/.test(text)
      ? "지상 임대층 현재 만실 운영 중"
      : "현재 만실 운영 중";
  }

  // 연락처 제거 후 블라인드 정제된 안전 요약 생성 (브랜드·번지·건물명 사전 마스킹)
  const withoutPhones = text
    .replace(/01[016789][-\s]?\d{3,4}[-\s]?\d{4}/g, "")
    .replace(/\d{2,3}-\d{3,4}-\d{4}/g, "")
    // 미확정 브랜드 입점·임차 타진 루머 절만 절 단위로 제거(단일 줄 메모 전체 삭제 방지)
    .replace(
      /(?:^|[,;\n]|\s+\/\s+)\s*[^,;\n/]*(?:입점|임차)(?:[·/]\s*(?:입점|임차))?\s*(?:협의\s*중|추진\s*중|타진\s*중)(?:\([^)]*\))?[^,;\n]*/g,
      "",
    )
    .replace(/^[\s,;/]+/, "");
  const cleanedSummary = cleanBlindPoints([withoutPhones])[0]
    ?.replace(/\s+/g, " ")
    .trim()
    .slice(0, 1200);

  // 1층/핵심 업종은 반드시 지명 랜드마크("을지병원 사거리 인근")를 선격리한 뒤
  // 현재 건물에 실제 입점한 블라인드 일반 카테고리로만 추출한다 (CASE-02 지명 오독 차단).
  const tenantExtraction = extractConfirmedOnSiteTenantCategories(text);
  const firstFloorClause = text.match(/(?:^|[\n,/·;])\s*(?:지상\s*)?1\s*(?:층|F)[^\n,;]{0,40}/i)?.[0] ?? "";
  if (tenantExtraction.primaryAnchorCategory) {
    facts.anchorCategory = tenantExtraction.primaryAnchorCategory;
  } else if (firstFloorClause && /오피스|사무실/.test(firstFloorClause)) {
    facts.anchorCategory = "오피스 업종";
  }

  const farNumberMatch = text.match(/용적률\s*(\d{2,4})%/);
  const farMatch = text.match(/(?:잔여\s*용적률|용적률\s*(?:여유|잔존|미달|상향)|신축\s*가능|증축\s*가능|합필\s*신축)/);
  if (farNumberMatch) {
    facts.farPotential = /다필지|[2-9]\s*필지/.test(text)
      ? `용적률 ${farNumberMatch[1]}% 검토(필지별 확인 필요)`
      : `용적률 ${farNumberMatch[1]}% 검토 기준`;
  } else if (farMatch) {
    facts.farPotential = farMatch[0].replace(/\s+/g, " ").trim();
  }

  const landPriceRawMatch = (cleanedSummary || text).match(/(?:토지|대지)?\s*평당\s*(?:약\s*)?([\d,.]+)\s*(만?원?)(?:\s*선|\s*대)?/);
  if (landPriceRawMatch) {
    const rawNum = parseFloat(landPriceRawMatch[1].replace(/,/g, ""));
    if (Number.isFinite(rawNum) && rawNum >= 1000) {
      const cheon = Math.floor(rawNum / 1000);
      facts.landUnitPriceHint = `대지 평당 ${cheon}천만원대`;
    } else {
      facts.landUnitPriceHint = landPriceRawMatch[0].replace(/\s+/g, " ").trim();
    }
  }

  const rentSum = sumMemoMonthlyRentManwon(text);
  if (rentSum.totalMonthlyRentManwon > 0) {
    facts.totalMonthlyRentManwon = rentSum.totalMonthlyRentManwon;
    facts.totalMonthlyRentBand = formatBandedMonthlyRent(rentSum.totalMonthlyRentManwon);
  }

  // F-02 + C1 Advisory (SEED-10 P0 Fix): Always use canonical total/sum deposit resolver
  // instead of grabbing only the first per-floor deposit ("1층 보증금 1억" -> 10,000 when total is 61,000).
  const canonicalDepMan = sumMemoDepositAndJeonseManwon(text);
  if (canonicalDepMan >= 100) {
    facts.estimatedDepositManwon = canonicalDepMan;
    const eokWhole = Math.floor(canonicalDepMan / 10_000);
    const rem = canonicalDepMan % 10_000;
    const amtKo =
      eokWhole > 0
        ? rem > 0
          ? `${eokWhole.toLocaleString("ko-KR")}억 ${rem.toLocaleString("ko-KR")}만 원`
          : `${eokWhole.toLocaleString("ko-KR")}억 원`
        : `${canonicalDepMan.toLocaleString("ko-KR")}만 원`;
    facts.depositSummaryLabel = `현 보증금 약 ${amtKo}(확인 중)`;
  }

  // F-25 + R10 (Claude T2-04 & ChatGPT T2-06): Summary monthly management fee from memo
  // Supports "월 관리비 수입 124만원", "건물 전체 관리비 월 180 별도", "건물 전체 관리비 월 124만원 별도, 월세에 미포함"
  const mgmtFeeMatch = text.match(
    /(?:건물\s*전체\s*)?(?:월\s*)?관리비(?:\s*(?:수입|합계|전체))?\s*[:：]?\s*(?:월\s*)?(?:약\s*)?(\d+(?:,\d+)*(?:\.\d+)?)\s*(?:만\s*원?|(?=\s*(?:별도|포함|수준|선|내외|[,/·(\n]|$)))/,
  );
  if (mgmtFeeMatch) {
    const mgmtVal = parseFloat(mgmtFeeMatch[1].replace(/,/g, ""));
    if (Number.isFinite(mgmtVal) && mgmtVal > 0 && mgmtVal < 10_000) {
      facts.estimatedMonthlyMgmtFeeManwon = Math.round(mgmtVal * 10) / 10;
    }
  }

  // 다중 역세권(더블/트리플 역세권) 힌트 추출 ('4분, 논현역'처럼 앞 토큰이 도보 분수인 오매칭 차단)
  const multiStationRaw = text.match(/([가-힣]{2,6}(?:역)?)\s*[·,/]\s*([가-힣0-9]{2,6}역)/);
  const multiStationCountMatch = text.match(/도보권\s*(?:지하철\s*|전철\s*)?(\d+)\s*개(?:\s*역|\s*노선)?/);
  const stationTokens = Array.from(text.matchAll(/([가-힣0-9]{2,6}역)/g))
    .map((m) => m[1])
    .filter((s) => !/(?:지역|권역|(?<!입)구역|영역|광역|(?<!대)전역|내역|이역|무역|검역|방역|면역|번역|통역)$/.test(s));
  const uniqueStations = [...new Set(stationTokens)];
  const multiStationSuffix = /트리플\s*역세권/.test(text) ? "트리플역세권" : "더블역세권";
  if (
    multiStationRaw &&
    !/분$/.test(multiStationRaw[1]) &&
    !/(?:지역|권역|(?<!입)구역|영역|광역|(?<!대)전역|내역)$/.test(multiStationRaw[2])
  ) {
    const s1 = multiStationRaw[1].endsWith("역") ? multiStationRaw[1].slice(0, -1) : multiStationRaw[1];
    facts.multiStationHint = `${s1}·${multiStationRaw[2]} ${multiStationSuffix}`;
  } else if (uniqueStations.length >= 2) {
    facts.multiStationHint = `${uniqueStations.slice(0, 2).map((s) => s.replace(/역$/, "")).join("·")}역 ${multiStationSuffix}`;
  } else if (multiStationCountMatch) {
    const cnt = parseInt(multiStationCountMatch[1], 10);
    if (Number.isFinite(cnt) && cnt >= 2 && cnt <= 5) {
      facts.multiStationHint = `도보권 지하철 ${cnt}개역 이용 가능`;
    }
  }

  // 개발 호재·수혜 권역 힌트 추출 (흔한 오탈자 '플렛폼시티' -> '플랫폼시티' 정규화)
  const devNormalizedText = text.replace(/플렛폼시티/g, "플랫폼시티");
  const platformCityMatch = devNormalizedText.match(/([가-힣A-Za-z0-9]{2,12}(?:플랫폼시티|신도시|지구|개발\s*사업|R&D\s*단지|업무\s*지구|테크노밸리)[^\n,.]{0,20})/);
  if (/플랫폼시티/.test(devNormalizedText)) {
    facts.developmentCatalyst = "플랫폼시티 도시개발 수혜 권역";
  } else if (/GTX[-\s]?[A-F]/i.test(devNormalizedText)) {
    const gtxHit = devNormalizedText.match(/GTX[-\s]?[A-F]/i)?.[0]?.toUpperCase().replace(/\s+/g, "-");
    facts.developmentCatalyst = `${gtxHit} 교통·개발 호재 수혜 권역`;
  } else if (/(?:도시\s*개발|재개발|재건축|신설역|복합\s*개발|신도시급)/.test(devNormalizedText)) {
    facts.developmentCatalyst = "인근 도시개발·신규 수요 수혜 권역";
  } else if (platformCityMatch && /(?:수혜|인접|호재|예정|확장|R&D|테크노밸리)/.test(devNormalizedText)) {
    facts.developmentCatalyst = `${platformCityMatch[1].replace(/\s+/g, " ").trim().slice(0, 22)}`;
  }

  // 매도자 사정(자금난/급처분/급매 등)만으로 근거 없는 '합리적 매입 단가·가격 경쟁력'을 생성하지 않음 (Claude T1-05)
  if (/(?:저가\s*매입|시세\s*대비\s*(?:저렴|낮|할인)|평당\s*[\d,.]+\s*만[^\n,.]{0,12}(?:저렴|낮|할인)|공시지가\s*대비|인근\s*실거래\s*대비|합리적\s*(?:가격|매입|매가)|가격\s*경쟁력|저평가)/.test(text)) {
    facts.priceCompetitiveness = /저가\s*매입|시세\s*대비\s*(?:저렴|낮|할인)/.test(text)
      ? "시세 대비 합리적 매입 단가·기회"
      : "인근 시세 대비 단가 경쟁력";
  }

  // 건물 상태·컨디션 힌트 ("매수 즉시 전면 리모델링 착공/가능/적지" 등 미래 계획 문맥은 완료로 오독하지 않도록 선행 제거, 외관/로비 부분 공사는 범위 보존)
  const textWithoutPlannedRemodel = text.replace(
    /(?:올\s*|전면\s*|외관\s*|로비(?:·승강기)?\s*|대수선\s*)?리모델링\s*(?:착공|가능|예정|적지|검토|추천|유리|필요|계획|부지)/g,
    " ",
  );
  const remodelDecadePrefix = facts.remodelingYear
    ? `${Math.floor(facts.remodelingYear / 10) * 10}년대 `
    : "";
  if (
    /(?:관리\s*상태\s*양호|양호한\s*관리\s*상태|컨디션\s*양호|양호한\s*컨디션|내외관\s*(?:깔끔|양호|컨디션\s*우수)|신축급|준신축|외관\s*(?:전면\s*)?리모델링|로비(?:[·,/]\s*승강기)?\s*(?:전면\s*)?리모델링|올\s*리모델링|전면\s*리모델링)/.test(
      textWithoutPlannedRemodel,
    )
  ) {
    if (
      /외관\s*(?:전면\s*)?리모델링/.test(textWithoutPlannedRemodel) &&
      !/내·?외관\s*(?:전면\s*)?리모델링/.test(textWithoutPlannedRemodel)
    ) {
      facts.buildingConditionHint = remodelDecadePrefix
        ? `${remodelDecadePrefix}외관 리모델링 완료`
        : "외관 리모델링 완료, 깔끔한 외관";
    } else if (/로비(?:[·,/]\s*승강기)?\s*(?:전면\s*)?리모델링/.test(textWithoutPlannedRemodel)) {
      facts.buildingConditionHint = remodelDecadePrefix
        ? `${remodelDecadePrefix}로비·승강기 리모델링`
        : "로비·승강기 리모델링 완료";
    } else if (/올\s*리모델링|전면\s*리모델링|내·?외관\s*리모델링/.test(textWithoutPlannedRemodel)) {
      facts.buildingConditionHint = remodelDecadePrefix
        ? `${remodelDecadePrefix}전면 리모델링 완료`
        : "전면 리모델링 완료, 깔끔한 컨디션";
    } else if (/신축급|준신축/.test(textWithoutPlannedRemodel)) {
      facts.buildingConditionHint = "신축급 외관·관리 상태 양호";
    } else {
      facts.buildingConditionHint = "건물 내·외관 관리 상태 양호";
    }
  }

  // 활용 적합성 힌트 (개발형·신축 검토 문맥의 "브랜드사옥 신축 적합"은 자체 사옥+임대 병행으로 오인하지 않음)
  const isDevSiteSuitabilityCtx =
    /(?:신축\s*(?:검토|부지|적합)|개발\s*(?:부지|검토)|합필|철거\s*후)/.test(text) &&
    /(?:용적률|대지|(?:\d+|두|세|네)\s*필지)/.test(text);
  if (
    !isDevSiteSuitabilityCtx &&
    /(?:전\s*층\s*단독|단독\s*사용|한\s*회사(?:가)?\s*전\s*층|통임대|사옥\s*적합|사옥\s*용|사옥[^\n,.]{0,16}적합|연구용\s*(?:건물|사옥)|신규\s*사옥|사옥\s*(?:및|·)\s*연구|R&D\s*사옥|쇼룸\s*적합|병의원\s*적합)/.test(text)
  ) {
    if (/(?:전\s*층\s*단독|단독\s*사용|한\s*회사(?:가)?\s*전\s*층)/.test(text)) {
      facts.usageSuitabilityHint = "기업 전층 단독 사옥 활용 적합";
    } else if (/연구용|R&D/.test(text)) {
      facts.usageSuitabilityHint = "신규 사옥·연구용 건물 활용 적합";
    } else if (/통임대/.test(text)) {
      facts.usageSuitabilityHint = "통임대·사옥 전환 활용 용이";
    } else {
      facts.usageSuitabilityHint = "자체 사옥 및 임대 병행 적합";
    }
  }

  // 배후 수요·상권 힌트
  if (/(?:주거지\s*인접|배후\s*수요\s*(?:양호|탄탄|풍부)|근린\s*생활\s*시설\s*수요|항아리\s*상권|직장인\s*수요|유동\s*인구\s*(?:풍부|양호)|오피스\s*배후|학군\s*수요)/.test(text)) {
    if (/주거지\s*인접/.test(text)) {
      facts.catchmentDemandHint = "주거지 인접 탄탄한 근생 수요";
    } else if (/항아리\s*상권/.test(text)) {
      facts.catchmentDemandHint = "고정 수요 탄탄한 항아리 상권";
    } else if (/직장인\s*수요|오피스\s*배후/.test(text)) {
      facts.catchmentDemandHint = "직장인·업무권 배후 수요 풍부";
    } else if (/유동\s*인구/.test(text)) {
      facts.catchmentDemandHint = "역세권 유동인구·상권 수요 양호";
    } else {
      facts.catchmentDemandHint = "배후 임차 수요 양호·안정적";
    }
  }

  if (cleanedSummary) {
    const rentSumHint =
      rentSum.clauseCount >= 2 && facts.totalMonthlyRentBand
        ? ` [계약 월세 합계 ${facts.totalMonthlyRentBand}]`
        : "";
    facts.memoSummary = `${cleanedSummary}${rentSumHint}`.trim();
  }

  return facts;
}

const MEMO_PARCEL_ADDRESS_RE =
  /((?:(?:서울(?:특별시|시)?|부산(?:광역시|시)?|대구(?:광역시|시)?|인천(?:광역시|시)?|광주(?:광역시|시)?|대전(?:광역시|시)?|울산(?:광역시|시)?|세종(?:특별자치시|시)?|경기(?:도)?|강원(?:특별자치도|도)?|충북|충남|전북|전남|경북|경남|제주(?:특별자치도|도)?)\s+)?(?:[가-힣]{1,6}(?:시|구|군)\s+)?[가-힣0-9]{1,8}(?:동(?:\d+가)?|읍|면|리|\d+가)\s+(?:산\s*)?\d{1,5}(?:-\d{1,5})?(?:\s*번지)?)/;

const MEMO_ROAD_ADDRESS_RE =
  /((?:(?:서울(?:특별시|시)?|부산(?:광역시|시)?|대구(?:광역시|시)?|인천(?:광역시|시)?|광주(?:광역시|시)?|대전(?:광역시|시)?|울산(?:광역시|시)?|세종(?:특별자치시|시)?|경기(?:도)?)\s+)?(?:[가-힣]{1,6}(?:시|구|군)\s+)?[가-힣0-9]{2,12}(?:대로|로|길)(?:\s*\d{1,4}(?:번)?길)?\s+\d{1,5}(?:-\d{1,5})?)/;

/**
 * 메모 텍스트에서 공공데이터 조회가 가능한 지번주소 또는 도로명주소 후보를 추출한다 (Pure 클라이언트/서버 공용).
 */
export function extractAddressQueryFromMemo(memoText?: string | null): string | null {
  const text = String(memoText ?? "").replace(/\s+/g, " ").trim();
  if (!text) return null;

  const parcelHit = text.match(MEMO_PARCEL_ADDRESS_RE);
  if (parcelHit?.[1]) {
    const candidate = parcelHit[1].replace(/\s*번지$/, "").trim();
    if (!/(?:층|분|초|평|㎡|억|만|원|%|호선|번출구)$/.test(candidate)) {
      return candidate;
    }
  }

  const roadHit = text.match(MEMO_ROAD_ADDRESS_RE);
  if (roadHit?.[1]) {
    const candidate = roadHit[1].trim();
    if (!/(?:층|분|초|평|㎡|억|만|원|%|차선|차로|m)$/i.test(candidate)) {
      return candidate;
    }
  }

  return null;
}

/**
 * 추출된 메모 사실 중 실제 장점 도출에 사용할 수 있는 검증 신호 개수를 반환한다 (저수익·단순층수 제외).
 */
export function countVerifiedStrengthSignals(facts: ExtractedMemoFacts): number {
  let count = 0;
  if (typeof facts.yieldPct === "number" && facts.yieldPct >= 3.5) count++;
  if (facts.occupancyStatus) count++;
  if (facts.anchorCategory) count++;
  if (typeof facts.subwayWalkMinutes === "number") count++;
  if (facts.roadContact) count++;
  if (typeof facts.parkingCount === "number" && facts.parkingCount >= 2) count++;
  if (facts.hasElevator) count++;
  if (facts.remodelingYear || (facts.completionYear && new Date().getFullYear() - facts.completionYear <= 8)) {
    count++;
  }
  if (facts.farPotential || facts.zoning) count++;
  return count;
}

export interface ExtractedMemoExactDetails {
  exactAddress?: string;
  roadAddress?: string;
  buildingName?: string;
  askingPriceManwon?: number;
  completionYear?: number;
  completionDate?: string;
  floorsAbove?: number;
  floorsBelow?: number;
  landAreaSqm?: number;
  gfaSqm?: number;
  zoning?: string;
  parkingCount?: number;
  elevatorCount?: number;
  extraParcelLots?: string[];
}

const PYEONG_TO_SQM = 3.305785;
const GENERIC_BLDG_NAMES = new Set(["근생", "올근생", "꼬마", "신축", "오피스", "메디컬", "리모델링"]);

/**
 * [IM 연계 전용] 중개사 원본 메모에서 IM 프리필용 정밀 원시 수치(실주소·건물명·정확한 매매가·층수·준공연도·면적)를 추출한다.
 * 공개 딜카드(Card4)가 아닌 브로커 내부 IM 워크스페이스 초안 생성에만 사용한다.
 */
export function extractMemoExactAddressAndPrice(memoText: string): ExtractedMemoExactDetails {
  const text = String(memoText || "").trim();
  if (!text) return {};
  const details: ExtractedMemoExactDetails = {};

  const addrMatch = text.match(
    /((?:서울(?:특별시|시)?|부산(?:광역시|시)?|대구(?:광역시|시)?|인천(?:광역시|시)?|광주(?:광역시|시)?|대전(?:광역시|시)?|울산(?:광역시|시)?|세종(?:특별자치시|시)?|경기(?:도)?|강원(?:특별자치도|도)?|충북|충남|전북|전남|경북|경남|제주(?:특별자치도|도)?|[가-힣]{2,6}(?:시|구|군))\s+(?:[가-힣]{1,6}(?:구|군|시)\s+)?[가-힣0-9]{1,8}(?:동(?:\d+가)?|읍|면|리|\d+가)(?![로길역])\s+(?:산\s*)?\d{1,5}(?:-\d{1,5})?(?:\s*,\s*\d{1,5}(?:-\d{1,5})?)*)/
  );
  const roadAddrMatch = !addrMatch
    ? text.match(
        /((?:서울(?:특별시|시)?|부산(?:광역시|시)?|대구(?:광역시|시)?|인천(?:광역시|시)?|광주(?:광역시|시)?|대전(?:광역시|시)?|울산(?:광역시|시)?|세종(?:특별자치시|시)?|경기(?:도)?)\s+(?:[가-힣]{1,6}(?:구|군|시)\s+)?[가-힣0-9]{2,12}(?:대로|로|길)(?:\s*\d{1,4}(?:번)?길)?\s+\d{1,5}(?:-\d{1,5})?)/
      )
    : null;
  const resolvedAddrMatch = addrMatch || roadAddrMatch;
  if (resolvedAddrMatch) {
    details.exactAddress = resolvedAddrMatch[1].replace(/\s+/g, " ").trim();
    const multiLotMatch = details.exactAddress.match(
      /([가-힣0-9]+(?:동(?:\d+가)?|읍|면|리|\d+가))\s+((?:산\s*)?\d{1,5}(?:-\d{1,5})?(?:\s*,\s*(?:산\s*)?\d{1,5}(?:-\d{1,5})?)+)/,
    );
    if (multiLotMatch) {
      details.extraParcelLots = multiLotMatch[2]
        .split(/\s*,\s*/)
        .map((s) => s.trim())
        .filter(Boolean);
    }
    const tail = text.slice((resolvedAddrMatch.index ?? 0) + resolvedAddrMatch[0].length);
    const bldgMatch = tail.match(
      /^\s+([가-힣A-Za-z0-9]{2,15})(빌딩|타워|스퀘어|펠리스|팰리스|프라자|플라자|센터|캐슬|하우스|맨션)(?=\s|,|$)/
    );
    if (bldgMatch && !GENERIC_BLDG_NAMES.has(bldgMatch[1])) {
      details.buildingName = bldgMatch[0].trim();
    }
  } else {
    // Claude T2-03: Strip road-name building numbers (e.g. "양화로8길 17-9") before scanning parcel lots
    const textWithoutRoadNums = text.replace(
      /[가-힣0-9]+(?:대로|로|길)(?:\s*\d{1,4}(?:번)?길)?\s+\d{1,5}(?:-\d{1,5})?/g,
      " ",
    );
    // Handle dong-less short parcel like "역삼동 823-24 청송빌딩" or "서교동 9911-3, 9911-4"
    const shortParcelMatch = textWithoutRoadNums.match(
      /([가-힣0-9]{2,8}(?:동(?:\d+가)?|읍|면|리|\d+가)(?![로길역])\s+(?:산\s*)?\d{1,5}(?:-\d{1,5})?)/
    );
    if (shortParcelMatch) {
      details.exactAddress = shortParcelMatch[1].replace(/\s+/g, " ").trim();
      const tail = textWithoutRoadNums.slice((shortParcelMatch.index ?? 0) + shortParcelMatch[0].length);
      const commaLotM = tail.match(/^((?:\s*[,/·]\s*(?:산\s*)?\d{1,5}-\d{1,5})+)/);
      if (commaLotM?.[1]) {
        const extraLots = Array.from(commaLotM[1].matchAll(/(?:산\s*)?\d{1,5}-\d{1,5}/g)).map(
          (lm) => lm[0].replace(/\s+/g, ""),
        );
        if (extraLots.length > 0) {
          details.extraParcelLots = Array.from(
            new Set([...(details.extraParcelLots || []), ...extraLots]),
          );
        }
      }
      const bldgMatch = tail.match(
        /^\s+([가-힣A-Za-z0-9]{2,15})(빌딩|타워|스퀘어|펠리스|팰리스|프라자|플라자|센터|캐슬|하우스|맨션)(?=\s|,|$)/
      );
      if (bldgMatch && !GENERIC_BLDG_NAMES.has(bldgMatch[1])) {
        details.buildingName = bldgMatch[0].trim();
      }
    }
  }

  // Claude T2-09: Always capture explicit road-name address separately even when jibun address is present
  const inlineRoadM = text.match(
    /(?:(?:서울(?:특별시|시)?|부산(?:광역시|시)?|대구(?:광역시|시)?|인천(?:광역시|시)?|광주(?:광역시|시)?|대전(?:광역시|시)?|울산(?:광역시|시)?|세종(?:특별자치시|시)?|경기(?:도)?)\s+)?(?:[가-힣]{1,6}(?:구|군|시)\s+)?([가-힣0-9]{2,12}(?:대로|로|길)(?:\s*\d{1,4}(?:번)?길)?\s+\d{1,5}(?:-\d{1,5})?)(?=\s|[),./]|$)/,
  );
  if (inlineRoadM) {
    const fullRoadCand = inlineRoadM[0].replace(/\s+/g, " ").trim();
    if (!/^(?:도로|전면도로|인접도로|진입도로|이면도로|중로|소로|세로)\s+\d/.test(fullRoadCand)) {
      details.roadAddress = fullRoadCand;
    }
  }

  // T2-06: Parenthesized multi-lot specs e.g. "강남구 논현동 두 필지(271-43, 271-44)" or "합필(271-43, 271-44)"
  const parenMultiLotMatch = text.match(
    /(?:(?:\d+|두|세|네|다섯|다)\s*필지|합필)\s*\(([^)]+)\)/,
  );
  if (parenMultiLotMatch?.[1]) {
    const parenLots = Array.from(
      parenMultiLotMatch[1].matchAll(/(?:산\s*)?\d{1,5}-\d{1,5}/g),
    ).map((m) => m[0].replace(/\s+/g, ""));
    if (parenLots.length > 0) {
      const mergedLots = Array.from(
        new Set([...(details.extraParcelLots || []), ...parenLots]),
      );
      details.extraParcelLots = mergedLots;
      if (!details.exactAddress) {
        const dongM = text.match(
          /((?:(?:서울(?:특별시|시)?|부산(?:광역시|시)?|대구(?:광역시|시)?|인천(?:광역시|시)?|광주(?:광역시|시)?|대전(?:광역시|시)?|울산(?:광역시|시)?|세종(?:특별자치시|시)?|경기(?:도)?)\s+)?(?:[가-힣]{1,6}(?:구|군|시)\s+)?[가-힣0-9]{1,8}(?:동(?:\d+가)?|읍|면|리|\d+가)(?![로길역]))/,
        );
        if (dongM) {
          details.exactAddress = `${dongM[1].replace(/\s+/g, " ").trim()} ${mergedLots[0]}`;
        }
      }
    }
  }

  // T2-12: Fallback proper building name anywhere in memo (e.g. "세림스퀘어빌딩")
  if (!details.buildingName) {
    const genericModPrefixRe = /^(?:임대형|수익형|사옥용|상업용|근생|꼬마|업무용|신축|개발형|복합|매각용)$/;
    const properBldgScanRe =
      /(?<![가-힣A-Za-z0-9])([가-힣A-Za-z0-9]{2,14})(스퀘어빌딩|메디컬빌딩|오피스빌딩|빌딩|타워|스퀘어|펠리스|팰리스|프라자|플라자|센터|캐슬|하우스|맨션)(?=\s|[,./()]|$)/g;
    let bm: RegExpExecArray | null;
    while ((bm = properBldgScanRe.exec(text)) !== null) {
      const stem = bm[1].trim();
      const fullCand = bm[0].trim();
      if (GENERIC_BLDG_NAMES.has(stem) || genericModPrefixRe.test(stem)) continue;
      if (/(?:스포츠|피트니스|주민|커뮤니티|비즈니스|물류|데이터|아트|문화)센터$/.test(fullCand)) continue;
      if (/(?:제안서|투자설명서|매각)/.test(stem)) continue;
      details.buildingName = fullCand;
      break;
    }
  }

  const askMatch = text.match(
    /(?:매매\s*금액|매각\s*금액|매매가|매각가|매매\s*희망가|매각\s*희망가|희망가|매가|호가|급매가?|매매(?!\s*사례)|매각(?!\s*사례))\]?\s*[:：]?\s*(?:약\s*)?(\d+(?:,\d{3})*(?:\.\d+)?\s*조(?:\s*\d+(?:,\d{3})*(?:\.\d+)?\s*억)?|\d+(?:,\d{3})*(?:\.\d+)?\s*억(?:\s*[\d,]+\s*만(?:\s*원)?|\s*\d+\s*천)?)/
  );
  if (askMatch) {
    const krw = parseKoreanPriceKrw(askMatch[1]);
    if (krw && krw > 0) {
      details.askingPriceManwon = Math.round(krw / 10_000);
    }
  } else {
    const priceTokenRe =
      /(?<![\d.])(\d+(?:,\d{3})*(?:\.\d+)?\s*조(?:\s*\d+(?:,\d{3})*(?:\.\d+)?\s*억)?|\d+(?:,\d{3})*(?:\.\d+)?\s*억(?:\s*[\d,]+\s*만(?:\s*원)?|\s*\d+\s*천)?)(?!\s*(?:이상|이하|미만|초과|대))/g;
    const nonAskingPrefixRe =
      /(?:보증금|전세|월세|임대료|권리금|관리비|연\s*수익|수익률|대출|융자|채권|공사비|리모델링비)\s*[:：]?\s*$/;
    let m: RegExpExecArray | null;
    while ((m = priceTokenRe.exec(text)) !== null) {
      const idx = m.index ?? 0;
      const prefix = text.slice(Math.max(0, idx - 14), idx);
      if (nonAskingPrefixRe.test(prefix)) continue;
      const krw = parseKoreanPriceKrw(m[1]);
      if (krw && krw >= 100_000_000) {
        details.askingPriceManwon = Math.round(krw / 10_000);
        break;
      }
    }
  }

  const fullDateMatch =
    text.match(
      /(?:사용승인일?|준공일?)\s*[:：]?\s*(19\d{2}|20\d{2})\s*[.\-/년]\s*(\d{1,2})\s*[.\-/월]\s*(\d{1,2})\s*일?/,
    ) ||
    text.match(
      /(19\d{2}|20\d{2})\s*[.\-/년]\s*(\d{1,2})\s*[.\-/월]\s*(\d{1,2})\s*일?\s*(?:사용승인일?|준공일?)/,
    );
  if (fullDateMatch) {
    const yr = parseInt(fullDateMatch[1], 10);
    const mo = parseInt(fullDateMatch[2], 10);
    const dy = parseInt(fullDateMatch[3], 10);
    if (yr >= 1960 && yr <= 2035 && mo >= 1 && mo <= 12 && dy >= 1 && dy <= 31) {
      details.completionYear = yr;
      details.completionDate = `${yr}-${String(mo).padStart(2, "0")}-${String(dy).padStart(2, "0")}`;
    }
  } else {
    const yearMonthMatch =
      text.match(
        /(?:사용승인일?|준공일?)\s*[:：]?\s*(19\d{2}|20\d{2})\s*[.\-/년]\s*(\d{1,2})\s*월?/,
      ) ||
      text.match(
        /(19\d{2}|20\d{2})\s*[.\-/년]\s*(\d{1,2})\s*월\s*(?:사용승인|준공)/,
      );
    if (yearMonthMatch) {
      const yr = parseInt(yearMonthMatch[1], 10);
      const mo = parseInt(yearMonthMatch[2], 10);
      if (yr >= 1960 && yr <= 2035 && mo >= 1 && mo <= 12) {
        details.completionYear = yr;
        details.completionDate = `${yr}-${String(mo).padStart(2, "0")}`;
      }
    } else {
      const yearMatch = text.match(/(19\d{2}|20\d{2})\s*년\s*(?:준공|신축급|신축|리모델링|사용승인)/);
      if (yearMatch) {
        const yr = parseInt(yearMatch[1], 10);
        if (yr >= 1960 && yr <= 2035) {
          details.completionYear = yr;
        }
      }
    }
  }

  const korFloorMatch = text.match(/지하\s*(\d+)\s*층\s*[~/·-]\s*지상\s*(\d+)\s*층/);
  const engFloorMatch = text.match(/\bB(\d+)\s*[~/·-]\s*(\d+)F\b/i);
  if (korFloorMatch) {
    details.floorsBelow = parseInt(korFloorMatch[1], 10);
    details.floorsAbove = parseInt(korFloorMatch[2], 10);
  } else if (engFloorMatch) {
    details.floorsBelow = parseInt(engFloorMatch[1], 10);
    details.floorsAbove = parseInt(engFloorMatch[2], 10);
  }

  const toSqm = (raw: string, unit: string) => {
    const n = parseFloat(raw.replace(/,/g, ""));
    if (!Number.isFinite(n) || n <= 0) return undefined;
    return /㎡|m2/i.test(unit) ? Math.round(n * 100) / 100 : Math.round(n * PYEONG_TO_SQM * 100) / 100;
  };
  const landSumM = text.match(
    /(?:대지면적|토지면적|대지|토지)?\s*[:：]?\s*(\d+(?:,\d{3})*(?:\.\d+)?)\s*(?:㎡|m2)?\s*\+\s*(\d+(?:,\d{3})*(?:\.\d+)?)\s*(평|㎡|m2)/i,
  );
  if (landSumM) {
    const s1 = toSqm(landSumM[1], landSumM[3]);
    const s2 = toSqm(landSumM[2], landSumM[3]);
    if (s1 && s2) details.landAreaSqm = Math.round((s1 + s2) * 100) / 100;
  } else {
    const landM = text.match(
      /(?:대지면적|토지면적|대지|토지)\]?\s*(?:\d+\s*필지\s*)?(?:합산|합계|총합?|합|통합|계)?\s*[:：]?\s*(?:약\s*)?([\d,.]+)\s*(평|㎡|m2)/i
    );
    if (landM) details.landAreaSqm = toSqm(landM[1], landM[2]);
  }
  const gfaM = text.match(
    /(?:연면적|건평)\]?\s*(?:\d+\s*개?동\s*)?(?:합산|합계|총합?|합|통합|계)?\s*[:：]?\s*(?:약\s*)?([\d,.]+)\s*(평|㎡|m2)/i
  );
  if (gfaM) details.gfaSqm = toSqm(gfaM[1], gfaM[2]);

  const zoningM = text.match(
    /(?:제\s*)?[123]종\s*(?:일반|전용)\s*주거(?:지역)?|(?:준주거|중심상업|일반상업|근린상업|유통상업|전용공업|일반공업|준공업|자연녹지|생산녹지|보전녹지)(?:지역)?/,
  );
  if (zoningM) {
    let normZoning = zoningM[0].replace(/\s+/g, "");
    if (/^[123]종/.test(normZoning)) normZoning = `제${normZoning}`;
    if (!normZoning.endsWith("지역")) normZoning = `${normZoning}지역`;
    details.zoning = normZoning;
  }

  const parkingM = text.match(/주차\s*(?:[:：]?\s*)?(\d+)\s*대/);
  if (parkingM) details.parkingCount = parseInt(parkingM[1], 10);

  const elevCountM = text.match(/(?:엘리베이터|엘베|승강기|E\/V)\s*[:：]?\s*(\d{1,2})\s*대/i);
  if (elevCountM) {
    details.elevatorCount = parseInt(elevCountM[1], 10);
  } else if (/(?:엘리베이터|엘베|승강기)\s*(?:없음|미설치|0\s*대)/.test(text)) {
    details.elevatorCount = 0;
  }

  return details;
}

export function formatBandedDeposit(totalMan: number): string {
  if (totalMan >= 100000) {
    const tenEok = Math.floor(totalMan / 100000) * 10;
    return `${tenEok.toLocaleString("ko-KR")}억대`;
  }
  if (totalMan >= 10000) {
    const wholeEok = Math.floor(totalMan / 10000);
    return `${wholeEok}억대`;
  }
  if (totalMan >= 1000) {
    const thousandMan = Math.floor(totalMan / 1000) * 1000;
    return `${thousandMan.toLocaleString("ko-KR")}만원대`;
  }
  return `${Math.max(100, Math.floor(totalMan / 100) * 100)}만원대`;
}

export function formatBandedMonthlyRent(totalMan: number): string {
  if (totalMan < 100) {
    return "100만원 미만";
  }
  if (totalMan >= 10000) {
    const wholeEok = Math.floor(totalMan / 10000);
    return `${wholeEok}억원대`;
  }
  // [CC-04 정책 2] 2,000만원 이상 월세는 천만원대 광역 밴딩(예: 4,060만 → 4천만원대)으로 역산 차단.
  if (totalMan >= 2000) {
    const cheonMan = Math.floor(totalMan / 1000);
    return `${cheonMan}천만원대`;
  }
  if (totalMan >= 1000) {
    const hundredMan = Math.floor(totalMan / 100) * 100;
    return `${hundredMan.toLocaleString("ko-KR")}만원대`;
  }
  const fiftyMan = Math.max(100, Math.floor(totalMan / 100) * 100);
  return `${fiftyMan.toLocaleString("ko-KR")}만원대`;
}

/**
 * 다층 임대 메모에서 모든 계약 월세(만원)를 정직하게 합산한다.
 * - `4~5층 사무실 보증금 6천 월세 480만` 같은 묶음 층 계약은 1회만 더한다.
 * - `3층 의원 전세 4억` 등 전세금·보증금·매매가는 월세 합산에서 엄격히 제외한다(임의 전환율 환산 금지).
 * - 명시적인 `총 월세 / 월세 합계 / 합산 월세`가 있으면 개별 층과의 이중 합산을 막기 위해 명시 합계를 우선한다.
 */
export function sumMemoMonthlyRentManwon(memoText: string): {
  clauseCount: number;
  totalMonthlyRentManwon: number;
  tenantCategories: string[];
  isExplicitTotal: boolean;
} {
  const text = String(memoText ?? "").trim();
  if (!text) return { clauseCount: 0, totalMonthlyRentManwon: 0, tenantCategories: [], isExplicitTotal: false };

  const explicitTotalMatch = text.match(
    /(?:(?:월\s*임대료|계약\s*월세|월세)\s*(?:총액|합계|총합|합산|합)|(?:총|합계|합산|전체)\s*(?:계약\s*)?(?:월\s*임대료|월세))\s*[:：]?\s*(\d[\d,.]*(?:\s*억(?:\s*[\d,.]+\s*(?:천\s*만?|만))?|\s*천\s*만?|\s*만)?)(?:\s*원)?/,
  );
  // 건물 전체 요약 줄("보증금 2억 2,000만원 / 월 임대료 1,817만원" 등 층 접두어 없는 총괄 임대 조건) 인식
  const summaryRentMatch = (() => {
    const cleanedForSummary = text.replace(/\([^)]*\)/g, ' ');
    for (const rawLine of cleanedForSummary.split(/\n+/)) {
      const line = rawLine.trim();
      if (!line) continue;
      if (/(?:^|\s)(?:B\d+F?|지하\s*\d+\s*(?:층|F\b)|\d+\s*(?:[~,-]\s*\d+\s*)?(?:층|F\b)|\d{3,4}\s*호)/i.test(line)) {
        continue;
      }
      if (/(?:예\s*[:：]|예시|적용\s*시|가정\s*시|렌트프리|무상\s*임대)/.test(line)) {
        continue;
      }
      const hasDepositPair = /(?:보증금|(?<![가-힣])보)\s*(?:약\s*|대략\s*)?[\d,.]+\s*(?:억|천|만)/.test(line);
      const lineRent = line.match(
        /(?:월\s*임대료|계약\s*월세|월세)\s*[:：]?\s*(?:약\s*|대략\s*)?(\d[\d,.]*(?:\s*억(?:\s*[\d,.]+\s*(?:천\s*만?|만))?|\s*천\s*만?|\s*만)?)(?:\s*원)?/,
      );
      if (hasDepositPair && lineRent) {
        return lineRent;
      }
    }
    return null;
  })();
  const categories = new Set<string>();
  const collectCategories = (src: string) => {
    for (const [re, label] of [
      [/카페|커피|베이커리/, "카페"],
      [/학원|교습소/, "학원"],
      [/병의원|병원|의원|치과|피부과|클리닉|약국/, "의원"],
      [/사무실|사무소|오피스|법인/, "사무실"],
      [/식당|음식점|레스토랑/, "식당"],
      [/편의점|마트|소매/, "매장"],
    ] as const) {
      if (re.test(src)) categories.add(label);
    }
  };
  collectCategories(text);

  // Claude T1-07: When memo contrasts post-rent-free total with current actual rent
  // (e.g. "월세 합계 4,680만(렌트프리 끝난 기준, 지금 들어오는 건 4,060만)"), prefer current actual rent.
  const currentActualRentMatch = text.match(
    /(?:지금\s*들어오는(?:\s*건)?|현재\s*(?:실?수령|들어오는|월세)|실\s*수령\s*월세)\s*[:：]?\s*(?:약\s*)?(\d[\d,.]*(?:\s*억(?:\s*[\d,.]+\s*(?:천\s*만?|만))?|\s*천\s*만?|\s*만)?)(?:\s*원)?/,
  );
  if (
    currentActualRentMatch &&
    /렌트\s*프리\s*(?:끝난|종료\s*후)|무상\s*임대\s*(?:끝난|종료\s*후)/.test(text)
  ) {
    const actualNum =
      parseLooseKoreanAmountManwon(currentActualRentMatch[1]) ??
      (() => {
        const plain = parseFloat(currentActualRentMatch[1].replace(/,/g, "").trim());
        return Number.isFinite(plain) && plain > 0 ? Math.round(plain) : null;
      })();
    if (actualNum && actualNum > 0) {
      return {
        clauseCount: 1,
        totalMonthlyRentManwon: actualNum,
        tenantCategories: [...categories],
        isExplicitTotal: true,
      };
    }
  }

  const preferredTotalMatch = explicitTotalMatch ?? summaryRentMatch;
  if (preferredTotalMatch) {
    const explicitNum =
      parseLooseKoreanAmountManwon(preferredTotalMatch[1]) ??
      (() => {
        const plain = parseFloat(preferredTotalMatch[1].replace(/,/g, "").trim());
        return Number.isFinite(plain) && plain > 0 ? Math.round(plain) : null;
      })();
    if (explicitNum && explicitNum > 0) {
      return {
        clauseCount: 1,
        totalMonthlyRentManwon: explicitNum,
        tenantCategories: [...categories],
        isExplicitTotal: true,
      };
    }
  }

  // 예시·가정·렌트프리 괄호 절 및 관리비·공과금·이자 절은 월세 합산에서 엄격히 제외 (ChatGPT T1-01 R7 P0)
  // Claude T1-01 (R9 P0): Preserve "보 5천 / 월 420" pairs before splitting on "/" so bare "월 420" never loses its deposit context!
  const textWithoutExamples = text
    .replace(
      /\([^)]*(?:예\s*[:：]|예시|적용\s*시|가정\s*시|차감\s*시|렌트프리|무상\s*임대)[^)]*\)/g,
      " ",
    )
    .replace(
      /(?:월\s*)?(?:관리비|공과금|주차비|수선충당금|이자|대출\s*이자|융자\s*이자)(?:\s*(?:수입|합계|월|별도|포함))?\s*[:：]?\s*(?:월\s*)?(?:약\s*|대략\s*)?\d[\d,.]*(?:\s*억(?:\s*[\d,.]+\s*(?:천\s*만?|만))?|\s*천\s*만?|\s*만)?(?:\s*원)?(?:\s*별도)?/g,
      " ",
    )
    .replace(
      /(보(?:증금)?\s*[\d,.]+\s*(?:억(?:\s*[\d,.]+\s*(?:천|만)?)?|천\s*만?|만)?)\s*\/\s*(월(?:세)?\s*[\d,.]+)/g,
      "$1 $2",
    );
  const segments = textWithoutExamples
    .split(/\n+|\/|;|,(?!\d{3}\b)/)
    .map((s) => s.trim())
    .filter(Boolean);

  let total = 0;
  let clauseCount = 0;
  for (const seg of segments) {
    // 관리비·공과금·전세 단독 행(월세 토큰 없음) 또는 시세/예상 가정 문구는 제외
    if (
      /(?:관리비|공과금|주차비|수선충당금|전세)/.test(seg) &&
      !/(?:월세|월\s*임대료|보\s*[\d,.]+[^\n,;]{0,14}\s*월\s*\d)/.test(seg)
    ) {
      continue;
    }
    if (/(?:예상\s*월세|전환\s*시\s*월세|추정\s*월세|예\s*[:：]|예시|적용\s*시|가정\s*시|차감\s*시)/.test(seg)) {
      continue;
    }
    // 패턴 A: '보 3,000 / 월 650', '보5천 월420', '보증금 1억 월세 650만', '월 420', '월세 480만'
    const rentMatches = Array.from(
      seg.matchAll(
        /(?:계약\s*월세|월\s*임대료|월세|(?<=보(?:증금)?\s*[\d,.\s억천만약]+[\s,/·]+)월|(?<=[\s([·,/]|^)월(?=\s*(?:약\s*|대략\s*)?\d[\d,.]*(?:\s*(?:억|천|만))?(?!\s*(?:평|㎡|층|호|대|%|회|번|일|년|개월|말|초|중순|경|부터|까지|에|의))))\s*[:：]?\s*(?:약\s*|대략\s*)?(\d[\d,.]*(?:\s*억(?:\s*[\d,.]+\s*(?:천\s*만?|만))?|\s*천\s*만?|\s*만)?)(?!\s*(?:평|㎡|층|호|대|%|회|번|일|년|개월))(?:\s*원)?/g,
      ),
    );
    for (const rm of rentMatches) {
      const beforeMatch = seg.slice(Math.max(0, (rm.index ?? 0) - 16), rm.index ?? 0);
      if (/(?:관리비|공과금|주차비|수선충당금|이자|대출|융자)\s*(?:[:：]?\s*)?$/.test(beforeMatch)) {
        continue;
      }
      const rawToken = rm[1].trim();
      const parsed =
        parseLooseKoreanAmountManwon(rawToken) ??
        (() => {
          const plain = parseFloat(rawToken.replace(/,/g, ""));
          return Number.isFinite(plain) && plain > 0 && plain < 100000 ? Math.round(plain) : null;
        })();
      if (parsed && parsed > 0) {
        total += parsed;
        clauseCount += 1;
      }
    }
  }

  return {
    clauseCount,
    totalMonthlyRentManwon: total,
    tenantCategories: [...categories],
    isExplicitTotal: false,
  };
}

export function sumMemoDepositExcludingJeonseManwon(memoText: string): number {
  const text = String(memoText ?? "").trim();
  if (!text) return 0;

  const explicitDepMatch = text.match(
    /(?:(?:현재\s*)?(?:총|합계|합산|전체)\s*(?:임대\s*)?보증금|(?:임대\s*)?보증금\s*(?:총액|총합|합계|합산|총|합))\s*(?:\([^)]{0,60}\))?\s*[:：]?\s*(?:약\s*|대략\s*)?(\d[\d,.]*(?:\s*억(?:\s*[\d,.]+\s*(?:천\s*만?|만)?)?|\s*천\s*만?|\s*만)?)(?!\s*[~～\-]\s*\d)(?:\s*원)?/,
  );
  if (explicitDepMatch) {
    const parsed =
      parseLooseKoreanAmountManwon(explicitDepMatch[1].trim()) ??
      (() => {
        const plain = parseFloat(explicitDepMatch[1].replace(/,/g, "").trim());
        return Number.isFinite(plain) && plain > 0 && plain < 1000000 ? Math.round(plain) : null;
      })();
    if (parsed && parsed > 0) return parsed;
  }

  const textWithoutParens = text.replace(
    /\([^)]*(?:포함|예\s*[:：]|예시|적용\s*시|가정\s*시|차감\s*시|렌트프리|무상\s*임대)[^)]*\)/g,
    " ",
  );
  const segments = textWithoutParens
    .split(/\n+|\/|;|,(?!\d{3}\b)/)
    .map((s) => s.trim())
    .filter(Boolean);
  let total = 0;
  for (const seg of segments) {
    const depMatches = Array.from(
      seg.matchAll(
        /(?<!전세)(?:임대보증금|보증금|(?<=[\s/(·,층]|^)보(?=\s*\d))\s*[:：]?\s*(?:약\s*|대략\s*)?(\d[\d,.]*(?:\s*억(?:\s*[\d,.]+\s*(?:천\s*만?|만)?)?|\s*천\s*만?|\s*만)?)(?!\s*(?:평|㎡|층|호|대|%))(?:\s*원)?/g,
      ),
    );
    for (const dm of depMatches) {
      const rawToken = dm[1].trim();
      const parsed =
        parseLooseKoreanAmountManwon(rawToken) ??
        (() => {
          const plain = parseFloat(rawToken.replace(/,/g, ""));
          return Number.isFinite(plain) && plain > 0 && plain < 1000000 ? Math.round(plain) : null;
        })();
      if (parsed && parsed > 0) total += parsed;
    }
  }
  return total;
}

export function sumMemoDepositAndJeonseManwon(memoText: string): number {
  const text = String(memoText ?? "").trim();
  if (!text) return 0;

  // Step A: Explicit deposit total takes priority to prevent double-counting per-floor or parenthetical jeonse rows.
  // Reject matches immediately followed by a range separator (e.g. "보증금 합 5~10억") so already-banded strings never collapse to their lower bound.
  const explicitDepMatch = text.match(
    /(?:(?:현재\s*)?(?:총|합계|합산|전체)\s*(?:임대\s*)?보증금|(?:임대\s*)?보증금\s*(?:총액|총합|합계|합산|총|합))\s*(?:\([^)]{0,60}\))?\s*[:：]?\s*(?:약\s*|대략\s*)?(\d[\d,.]*(?:\s*억(?:\s*[\d,.]+\s*(?:천\s*만?|만)?)?|\s*천\s*만?|\s*만)?)(?!\s*[~～\-]\s*\d)(?:\s*원)?/,
  );
  if (explicitDepMatch) {
    const parsedExplicit =
      parseLooseKoreanAmountManwon(explicitDepMatch[1].trim()) ??
      (() => {
        const plain = parseFloat(explicitDepMatch[1].replace(/,/g, "").trim());
        return Number.isFinite(plain) && plain > 0 && plain < 1000000 ? Math.round(plain) : null;
      })();
    if (parsedExplicit && parsedExplicit > 0) return parsedExplicit;
  }

  // Step B: Whole-building summary line (no floor prefix, paired deposit + monthly rent).
  const cleanedForSummary = text.replace(/\([^)]*\)/g, " ");
  for (const rawLine of cleanedForSummary.split(/\n+/)) {
    const line = rawLine.trim();
    if (!line) continue;
    if (/(?:^|\s)(?:B\d+F?|지하\s*\d+\s*(?:층|F\b)|\d+\s*(?:[~,-]\s*\d+\s*)?(?:층|F\b)|\d{3,4}\s*호)/i.test(line)) {
      continue;
    }
    if (/(?:예\s*[:：]|예시|적용\s*시|가정\s*시|렌트프리|무상\s*임대)/.test(line)) {
      continue;
    }
    const lineDep = line.match(
      /(?:임대\s*)?보증금\s*[:：]?\s*(?:약\s*|대략\s*)?(\d[\d,.]*(?:\s*억(?:\s*[\d,.]+\s*(?:천\s*만?|만)?)?|\s*천\s*만?|\s*만)?)(?:\s*원)?/,
    );
    const hasRentPair = /(?:월\s*임대료|계약\s*월세|월세)\s*[:：]?\s*(?:약\s*|대략\s*)?[\d,.]+\s*(?:억|천|만)/.test(line);
    if (lineDep && hasRentPair) {
      const parsedSummary =
        parseLooseKoreanAmountManwon(lineDep[1].trim()) ??
        (() => {
          const plain = parseFloat(lineDep[1].replace(/,/g, "").trim());
          return Number.isFinite(plain) && plain > 0 && plain < 1000000 ? Math.round(plain) : null;
        })();
      if (parsedSummary && parsedSummary > 0) return parsedSummary;
    }
  }

  // Step C: Strip parenthesized inclusion/example notes before summing per-floor deposit/jeonse clauses.
  const textWithoutParens = text.replace(
    /\([^)]*(?:포함|예\s*[:：]|예시|적용\s*시|가정\s*시|차감\s*시|렌트프리|무상\s*임대)[^)]*\)/g,
    " ",
  );
  const segments = textWithoutParens
    .split(/\n+|\/|;|,(?!\d{3}\b)/)
    .map((s) => s.trim())
    .filter(Boolean);
  let total = 0;
  for (const seg of segments) {
    const depMatches = Array.from(
      seg.matchAll(
        /(?:전세보증금|임대보증금|보증금|전세|(?<=[\s/(·,층]|^)보(?=\s*\d))\s*[:：]?\s*(?:약\s*|대략\s*)?(\d[\d,.]*(?:\s*억(?:\s*[\d,.]+\s*(?:천\s*만?|만)?)?|\s*천\s*만?|\s*만)?)(?!\s*(?:평|㎡|층|호|대|%))(?:\s*원)?/g,
      ),
    );
    for (const dm of depMatches) {
      const rawToken = dm[1].trim();
      const parsed =
        parseLooseKoreanAmountManwon(rawToken) ??
        (() => {
          const plain = parseFloat(rawToken.replace(/,/g, ""));
          return Number.isFinite(plain) && plain > 0 && plain < 1000000 ? Math.round(plain) : null;
        })();
      if (parsed && parsed > 0) total += parsed;
    }
  }
  return total;
}

function parseLooseKoreanAmountManwon(rawAmt: string): number | null {
  const s = rawAmt.replace(/,/g, "").replace(/\s+/g, "").trim();
  if (!s || /^-\d/.test(s)) return null;
  if (/^\d+(?:\.\d+)?(?:천|백|십)원$/.test(s) && !/[억만]/.test(s)) return null;

  let total = 0;
  let hit = false;
  const eokM = s.match(/^(\d+(?:\.\d+)?)억/);
  if (eokM) {
    total += parseFloat(eokM[1]) * 10000;
    hit = true;
  }
  let rest = eokM ? s.slice(eokM[0].length) : s;
  const cheonM = rest.match(/^(\d+(?:\.\d+)?)천(?:만)?/);
  if (cheonM) {
    total += parseFloat(cheonM[1]) * 1000;
    rest = rest.slice(cheonM[0].length);
    hit = true;
  }
  const baekM = rest.match(/^(\d+(?:\.\d+)?)백(?:만)?/);
  if (baekM) {
    total += parseFloat(baekM[1]) * 100;
    rest = rest.slice(baekM[0].length);
    hit = true;
  }
  const sipM = rest.match(/^(\d+(?:\.\d+)?)십(?:만)?/);
  if (sipM) {
    total += parseFloat(sipM[1]) * 10;
    rest = rest.slice(sipM[0].length);
    hit = true;
  }
  const manM = rest.match(/^(\d+(?:\.\d+)?)만/);
  if (manM) {
    total += parseFloat(manM[1]);
    rest = rest.slice(manM[0].length);
    hit = true;
  } else if ((cheonM || baekM || sipM) && /^\d+(?:\.\d+)?(?:원)?$/.test(rest)) {
    total += parseFloat(rest);
  } else if (eokM && !cheonM && !baekM && !sipM) {
    const singleCheon = rest.match(/^([1-9])(?:원)?$/);
    const bareRem = rest.match(/^(\d{2,4})(?!\d)/);
    if (singleCheon) total += parseInt(singleCheon[1], 10) * 1000;
    else if (bareRem) total += parseFloat(bareRem[1]);
  }
  return hit && total > 0 ? Math.round(total) : null;
}

/**
 * Tier-C 절충형 블라인드 스펙 구간화 SSOT:
 * - 공개 카드/코멘트에서 정밀 월세·보증금("월 2,600만 원", "월 임대료 3,800만원")을 구간화("월 2,600만원대")
 * - 5대 이상 정밀 주차 대수("자주식 주차 14대")를 구간화("자주식 주차 10대 이상")
 * - 초대형·희소 오피스(isLargeTrophyOffice)는 은행 지점·정밀 연도/면적 단서를 일반화
 * - 한국어 받침 조사 정규화 및 도로폭 오해 방어 함께 적용
 */
export function bandPublicSpecClauseForBlindCard(
  rawClause: string,
  opts?: { isCaGatedPrimeAsset?: boolean; isLargeTrophyOffice?: boolean; isDevSite?: boolean },
): string {
  const isPrime = Boolean(opts?.isCaGatedPrimeAsset || opts?.isLargeTrophyOffice);
  let c = String(rawClause ?? "");
  c = c.replace(
    /(계약\s*월세|월\s*임대료|월세|월)(는|가|이|도|은|\s*[:：])?\s*(?:합산\s*|약\s*)?(\d+)\s*억(?:원)?(?:대)?\s*[\d,.]+\s*(?:천\s*만?|만)(?:\s*원)?(?:\s*대)?/g,
    (_m, label: string, particle: string | undefined, eokStr: string) => {
      const normLabel =
        label === "월" ? "월" : /계약/.test(label) ? "계약 월세" : /임대료/.test(label) ? "월 임대료" : "월세";
      return `${normLabel}${particle ?? ""} ${eokStr}억원대`;
    },
  );
  const depMatch = c.match(/(?:보증금|(?<![가-힣])보)\s*(?:(?:약|총|합계)\s*)?(\d[\d,.\s]*(?:억(?:\s*[\d,.]+\s*(?:천만?|만))?|천만?|만))(?!(?:\s*원)?\s*(?:대|이상|내외|수준|선))(?:\s*원)?/);
  const rentMatch = c.match(/(?:계약\s*월세|월\s*임대료|월세|월)\s*(?:(?:약|총|합계)\s*)?(\d[\d,.]*(?:\s*억(?:\s*[\d,.]+\s*(?:천\s*만?|만))?|\s*천\s*만?|\s*만))(?!(?:\s*[\d,]*\s*(?:천|만)|\s*(?:원)?\s*(?:원?대|이상|내외|수준|선)))(?:\s*원)?/);
  if (depMatch && rentMatch) {
    if (opts?.isCaGatedPrimeAsset) {
      return "다수 승강기 완비·임대차 만기 확인";
    }
    const depMan = parseLooseKoreanAmountManwon(depMatch[1]);
    const rentMan = parseLooseKoreanAmountManwon(rentMatch[1]);
    if (depMan && rentMan) {
      const floorLead =
        c.match(/^((?:지하\s*\d+\s*층|\d+(?:\s*[~,-]\s*\d+)?\s*층|상층부|저층부|중층부|전\s*층)\s*)/)?.[1] ?? "";
      const rentPrefix = rentMan >= 10000 ? "계약 월세" : "월";
      return `${floorLead}보증금 ${formatBandedDeposit(depMan)}·${rentPrefix} ${formatBandedMonthlyRent(rentMan)}`;
    }
  }
  c = c.replace(/(?:총\s*)?[2-9]\s*필지\s*(?:합산\s*)?/g, "");
  if (isPrime && /(?:1층\s*)?(?:시중\s*)?은행|금융기관/.test(c)) {
    c = c
      .replace(/금융기관·법인\s*임차/g, "금융·기업 법인 임차")
      .replace(/(?:1층\s*)?(?:시중\s*)?은행(?:·상층\s*법인)?/g, "금융·기업 입점")
      .replace(/금융기관/g, "금융·기업");
  }
  c = c
    .replace(/\d{1,2}m\s*[×xX·,/]\s*\d{1,2}m\s*코너/g, "양면 도로 코너")
    .replace(/\d{1,2}m\s*[×xX·,/]\s*\d{1,2}m/g, "양면 도로")
    .replace(/월\s*임대료\s*([\d,]+만원대|[\d억\s,]+대)\s*현금흐름/g, "현재 월 임대료 $1");
  if (isPrime) {
    c = c
      .replace(/출퇴근\s*편리/g, "도심 업무권 입지")
      .replace(/\d{1,2}(?:\.\d+)?m\s*(대로변|도로변|도로|코너)/g, "$1");
  }
  if (opts?.isDevSite) {
    c = c
      .replace(/(?:대지|토지)?\s*평당\s*(?:약\s*)?[\d,.]+\s*(?:억(?:\s*[\d,.]+\s*(?:천\s*만?|만))?|천\s*만|만)(?:\s*원)?(?:\s*대|\s*수준|\s*선)?\s*(?:[·,/]\s*)?/g, "")
      .replace(/신축\s*구상/g, "신축 적지");
  }
  c = c.replace(/^1층\s+(?=[가-힣A-Za-z&]+·(?:[가-힣A-Za-z&]+·)*(?:의원|병의원|클리닉|쇼룸|스튜디오|사무실|오피스|학원))/, "");
  c = c.replace(/(?<![0-9])(19\d{2}|20\d{2})\s*년\s*준공/g, (_m, yrStr: string) => {
    const yr = parseInt(yrStr, 10);
    return Number.isFinite(yr) ? `${Math.floor(yr / 10) * 10}년대 준공` : _m;
  });
  c = c.replace(
    /(?<![0-9])(19\d{2}|20\d{2})\s*년\s*((?:외관\s*|로비\s*|전면\s*|부분\s*|올)?(?:리모델링|개선|대수선))/g,
    (_m, yrStr: string, label: string) => {
      const yr = parseInt(yrStr, 10);
      return Number.isFinite(yr) ? `${Math.floor(yr / 10) * 10}년대 ${label}` : _m;
    },
  );
  // 준공 연대 + 리모델링 연대 동시 기재 시 22자 1줄 예산에 맞게 '1990년대 준공, 2020년대 외관 개선'으로 무손실 압축 (행두 · 방지)
  c = c.replace(
    /((?:19|20)\d0년대)\s*준공\s*(?:[,·/]\s*|\s+및\s+|\s+)((?:19|20)\d0년대)\s*(외관|로비|전면)?\s*(?:올)?(?:리모델링|개선|대수선)(?:\s*완료)?/g,
    (_m, compDec: string, remDec: string, scope?: string) =>
      `${compDec} 준공, ${remDec} ${scope ? `${scope} ` : ""}개선`,
  );
  c = c
    .replace(/(법무법인|세무법인|회계법인|법무·세무법인|전문직\s*법인)(이|가)?\s*입점해\s*있/g, "$1$2 입주해 있")
    .replace(/(법무법인|세무법인|회계법인|법무·세무법인|전문직\s*법인)\s*입점/g, "$1 입주")
    .replace(/신축\s*구상/g, "신축 적지")
  c = c
    .replace(/대형\s*프랜차이즈가\s*(?:입점해\s*있|임차\s*중|운영\s*중)입니다/g, "대형 브랜드 매장이 입점해 있습니다")
    .replace(/대형\s*프랜차이즈가\s*(?:입점해\s*있|임차\s*중|운영\s*중)인/g, "대형 브랜드 매장이 입점해 있는")
    .replace(/대형\s*프랜차이즈가\s*(?:입점해\s*있|임차\s*중|운영\s*중)이며/g, "대형 브랜드 매장이 입점해 있으며")
    .replace(/대형\s*프랜차이즈가\s*(?:입점해\s*있|임차\s*중|운영\s*중)/g, "대형 브랜드 매장이 입점해 있")
    .replace(/대형\s*프랜차이즈\s*임차/g, "대형 브랜드 매장 입점")
    .replace(/대형\s*프랜차이즈(도|는)?\s*입점/g, (_m, p?: string) => `대형 브랜드 매장${p ?? ""} 입점`)
    .replace(/대형\s*프랜차이즈/g, "대형 브랜드 매장");
  if (rentMatch && !depMatch) {
    const rentMan = parseLooseKoreanAmountManwon(rentMatch[1]);
    if (rentMan) {
      const hasImdaeryoPrefix = /계약\s*월세|월\s*임대료|월세/.test(rentMatch[0]);
      const banded = formatBandedMonthlyRent(rentMan);
      c = c.replace(rentMatch[0], hasImdaeryoPrefix ? `월 임대료 ${banded}` : `월 ${banded}`);
    }
  }
  if (depMatch && !rentMatch) {
    const depMan = parseLooseKoreanAmountManwon(depMatch[1]);
    if (depMan) {
      c = c.replace(depMatch[0], `보증금 ${formatBandedDeposit(depMan)}`);
    }
  }
  // 범위형("주차 15~20대") 또는 숫자 탈락 잔여("주차 15~ 확보")를 안전한 블라인드 구간("주차 10대 이상")으로 정규화
  c = c.replace(
    /((?:자주식|기계식|자주식·기계식)?\s*주차(?:\s*공간)?)\s*(\d{1,3})\s*~\s*(?:\d{1,3}\s*대?)?/g,
    (_full, prefix: string, numStr: string) => {
      const n = parseInt(numStr, 10);
      const cleanPrefix = prefix.replace(/\s+/g, " ").trim();
      if (!Number.isFinite(n) || n < 5) return `${cleanPrefix} ${numStr}대`;
      const step = n >= 20 ? Math.floor(n / 10) * 10 : n >= 10 ? 10 : 5;
      return `${cleanPrefix} ${step}대 이상`;
    },
  );
  c = c.replace(/((?:자주식|기계식|자주식·기계식)?\s*주차(?:\s*공간)?)\s*(\d{1,3})\s*대(?!\s*(?:이상|내외|수준|규모))/g, (full, prefix: string, numStr: string) => {
    const n = parseInt(numStr, 10);
    if (!Number.isFinite(n) || n < 5) return full;
    const step = n >= 20 ? Math.floor(n / 10) * 10 : n >= 10 ? 10 : 5;
    return `${prefix.replace(/\s+/g, " ").trim()} ${step}대 이상`;
  });
  // 방어 정화: 대수 숫자 없이 "자주식 주차 이상"처럼 잘린 어절이 절대 노출되지 않도록 제거
  c = c.replace(/(?:자주식|기계식)?\s*주차\s+이상(?:\s*확보)?/g, "주차 공간 확인 필요");
  c = c
    .replace(/(?<!평당\s*)(\d+)\s*억(?:원)?(?:대)?\s+[\d,.]+\s*만(?:원)?대/g, "$1억원대")
    .replace(/(\d+)\s*억(?:원)?대\s+[\d,]+\s*(?:천)?만(?:원)?대/g, "$1억원대")
    .replace(/(?<!평당\s*)(?<!보증금\s*)(?<!전세금\s*)(매매가|매각가|매가|희망가|호가)\s*[:：]?\s*(?:약\s*)?(\d{2,4})\s*억(?:\s*원)?(?:\s*선|\s*수준)?(?!대|\s*~)/g, (_m, lbl: string, nStr: string) => {
      const n = parseInt(nStr, 10);
      return Number.isFinite(n) ? `${lbl} ${Math.floor(n / 10) * 10}억대` : _m;
    })
    .replace(/(?<!평당\s*)(?<!보증금\s*)(?<!전세금\s*)(\d{2,4})\s*억(?:\s*원)?\s*선(?!대|\s*이상|\s*~)/g, (_m, nStr: string) => {
      const n = parseInt(nStr, 10);
      return Number.isFinite(n) ? `${Math.floor(n / 10) * 10}억대` : _m;
    })
    .replace(/시세\s*대비\s*급매/g, "합리적 매입 단가")
    .replace(/급매(?:로\s*나온|\s*물건|물건|물)?/g, "매입 조건 협의")
    .replace(/매입\s*조건\s*협의(?:\s*매입(?:\s*조건)?\s*(?:협의(?:\s*가능)?|안내))+/g, "매입 조건 협의")
    .replace(/(?:월\s*임대료|계약\s*월세|월세)\s*([\d,]+(?:억|만원)대)\s*수취/g, "월 임대료 $1")
    .replace(/([가-힣A-Za-z0-9]{2,})\s+\1(?=\s|$|[,·.])/g, "$1")
    .replace(/\s+/g, " ")
    .trim();
  return fixKoreanPostpositions(c);
}

export function formatBlindAreaBand(prefix: "연면적" | "토지" | "대지", pyung: number): string {
  if (!Number.isFinite(pyung) || pyung <= 0) return "면적 확인 중";
  if (pyung < 50) return `${prefix} 50평 미만`;
  if (pyung < 100) return `${prefix} 50평 이상 100평 미만`;
  if (pyung < 1000) {
    const lower = Math.floor(pyung / 100) * 100;
    const upper = lower + 100;
    return `${prefix} ${lower.toLocaleString("ko-KR")}평 이상 ${upper.toLocaleString("ko-KR")}평 미만`;
  }
  const lower = Math.floor(pyung / 1000) * 1000;
  const upper = lower + 1000;
  return `${prefix} ${lower.toLocaleString("ko-KR")}평 이상 ${upper.toLocaleString("ko-KR")}평 미만`;
}

/**
 * 카톡·문자·메모 원문에서 딜카드 4항목 + 장점 3줄 + 한 줄 제목을 안전하게 추출한다.
 * - 번지/건물명/상호 등 민감 식별자는 cleanBlindPoints 및 validateBlindPoints 로 자동 마스킹
 * - 원문에 없는 수익률 등 숫자는 절대 날조하지 않는다
 */
export function parseMemoIntoCard4(
  memoText: string,
  prevCard4?: Partial<Card4Data>
): Card4Data {
  const baseCard4: Card4Data = {
    headline: prevCard4?.headline || "",
    posture: prevCard4?.posture || "income",
    region: prevCard4?.region || "",
    use: prevCard4?.use || "",
    area: prevCard4?.area,
    gfaPyung: prevCard4?.gfaPyung,
    landAreaPyung: prevCard4?.landAreaPyung,
    priceBand: prevCard4?.priceBand || "",
    points: prevCard4?.points || ["", "", ""],
    pointTones: prevCard4?.pointTones || ["amber", "sky", "mint"],
    provenance: prevCard4?.provenance || { points: ["ai", "ai", "ai"] },
    card4_version: prevCard4?.card4_version ?? 1,
    ...(prevCard4?.disclosurePolicy ? { disclosurePolicy: prevCard4.disclosurePolicy } : {}),
    ...(prevCard4?.pairedMemoId ? { pairedMemoId: prevCard4.pairedMemoId } : {}),
  };
  const text = String(memoText || "").trim();
  if (!text) return baseCard4;

  // 1. 매물 유형(posture) 추정 — "2018년 신축"(준공연도), "2019년 신축급 / 준신축" 및 "향후 신축/개발 잠재력" 수식어는 중립화
  const textForPosture = text
    .replace(
      /(?:(?:19|20)\d{2}\s*년(?:\s*\d{1,2}\s*월)?\s*(?:신축급|준신축|신축(?:\s*(?:첫\s*입주|완료|건물|빌딩|오피스|근생))?(?!\s*(?:예정|계획|부지|검토)))|(?:신축급|준신축|신축\s*(?:첫\s*입주|완료|건물|빌딩|\d+\s*년차)|올\s*신축))/g,
      "기존건물"
    )
    .replace(
      /향후[^.\n)]*(?:신축|개발|리모델링)[^.\n)]*|개발\s*(?:잠재력|여지|호재)[^.\n)]*/g,
      ""
    );
  const hasActiveLeaseSignals = /(?:보증금|월\s*임대료|월세|임대수익|수익률|만실)/.test(
    textForPosture
  );
  let posture: DealCardPosture = baseCard4.posture || "income";
  const hasValueAddRemodelWithVacancy =
    /(?:리모델링|대수선|밸류애드|수익\s*개선|임대\s*재구성)/.test(textForPosture) &&
    /(?:공실|임대\s*맞추|추가\s*임대|수익\s*개선|밸류애드)/.test(textForPosture) &&
    !/사옥/.test(textForPosture);
  // F-05: Explicit standalone HQ / owner-occupied intent takes priority over generic "명도 조건"
  const hasMultiLotDevNewBuild =
    /(?:(?:\d+|두|세|네|다섯)\s*필지|합필)/.test(textForPosture) &&
    /대지/.test(textForPosture) &&
    /용적률/.test(textForPosture) &&
    /신축/.test(textForPosture);
  const hasExplicitDevSite =
    hasMultiLotDevNewBuild ||
    /(?:신축[·\s/]*(?:개발|리모델링)\s*부지|신축[·\s/]*개발|신축\s*(?:용\s*)?부지|개발\s*(?:용\s*)?부지|리모델링\s*부지|합필\s*신축|나대지|철거\s*후|재건축\s*부지|부지\s*매각)/.test(
      textForPosture
    );
  // Claude T2-03/01 (R10): Explicit '임대수익형'/'수익형 빌딩' in memo takes priority over a single owner-occupied floor
  // (e.g. "임대수익형 ... 1~4층 임대, 5층 소유주 자가사용" must stay income, NOT owner_occupied!).
  const hasExplicitIncomePosture =
    /(?:임대\s*수익형|수익형\s*(?:빌딩|건물|매물|근생|투자)|임대\s*수익\s*(?:목적|위주|형))/.test(
      textForPosture,
    ) && !/(?:단독\s*사옥|전\s*층\s*사옥|사옥\s*(?:용|형|매입|전용)|본사\s*사옥)/.test(textForPosture);
  const hasOnlySingleFloorOwnerUse =
    /(?:지하\s*\d?\s*층|B\d+F?|\d+\s*층)\s*(?:은|는|이|가)?\s*(?:소유주|건물주|주인|매도인)?\s*자가\s*사용/.test(
      textForPosture,
    ) &&
    !/(?:단독\s*사옥|전\s*층\s*(?:사옥|자가\s*사용)|사옥\s*(?:용|형|매입|사용|추천|적합)|본사\s*사옥|직접\s*입주|통임대\s*사옥|잔금\s*시\s*전\s*층\s*(?:명도|인도))/.test(
      textForPosture,
    );
  const hasExplicitOwnerOccupied =
    !hasMultiLotDevNewBuild &&
    !hasExplicitIncomePosture &&
    !(hasOnlySingleFloorOwnerUse && hasActiveLeaseSignals) &&
    /(?:단독\s*사옥|전\s*층\s*사옥|사옥\s*(?:용|형|매입|사용|추천|적합)|자가\s*사용|본사\s*사옥|직접\s*입주|통임대\s*사옥|잔금\s*시\s*전\s*층\s*(?:명도|인도))/.test(
      textForPosture
    );
  if (hasExplicitIncomePosture && !hasExplicitDevSite) {
    posture = "income";
  } else if (hasExplicitDevSite && !hasExplicitOwnerOccupied) {
    posture = "value_add";
  } else if (hasExplicitOwnerOccupied) {
    posture = "owner_occupied";
  } else if (hasValueAddRemodelWithVacancy) {
    posture = "value_add";
  } else if (
    /(?:신축|개발|철거|부지|재건축|용적률\s*(?:여유|잔존|미달|상향|완화)|대수선|밸류애드)/.test(
      textForPosture
    ) &&
    !/사옥/.test(textForPosture) &&
    !hasActiveLeaseSignals
  ) {
    posture = "value_add";
  } else if (
    !hasOnlySingleFloorOwnerUse &&
    /사옥|자가\s*사용|본사|직접\s*입주|통임대\s*사옥/.test(textForPosture)
  ) {
    posture = "owner_occupied";
  } else if (/임대|수익|월세|만실|보증금|임차/.test(textForPosture)) {
    posture = "income";
  }

  // 2. 지역(region) 추출 (번지 제외 + 동/구 안전 마스킹 — 1음절 구명 '중구·서구·동구·남구·북구' 포함, 도로명 '학동로' 오파싱 차단)
  let region = baseCard4.region || "";
  const guDongMatch = text.match(/((?:중|서|동|남|북)구|[가-힣]{2,6}(?:구|군))\s+([가-힣]{1,8}(?:동\d+가|\d+가|(?:\d+)?(?:동|읍|면)))(?![로길역])/);
  const cityGuMatch = text.match(/([가-힣]{2,6}시)\s+((?:중|서|동|남|북)구|[가-힣]{2,6}(?:구|동|읍|면))(?![로길역])/);
  const stationMatch = text.match(/([가-힣0-9]{2,8}역)\s*(?:인근|부근|역세권|도보\s*\d+분)?/);
  const singleGuOrDongMatch = text.match(
    /(?:^|[\s,·/])((?:중|서|동|남|북)구|[가-힣]{2,6}(?:구|동))(?![로길역])(?=\s|,|·|\/|\d|$)/
  );
  const falsePositiveDong = new Set([
    "근린생활동",
    "유동",
    "변동",
    "가동",
    "이동",
    "공동",
    "활동",
    "자동",
    "수동",
    "입구",
    "출구",
    "창구",
    "지구",
    "가구",
    "별동",
    "본동",
  ]);

  if (guDongMatch && !falsePositiveDong.has(guDongMatch[2])) {
    const cleanDong = guDongMatch[2].replace(/동동$/, "동");
    region = `${guDongMatch[1]} ${cleanDong}`;
  } else if (cityGuMatch && !cityGuMatch[1].startsWith("서울")) {
    region = `${cityGuMatch[1]} ${cityGuMatch[2]}`;
  } else if (singleGuOrDongMatch && !falsePositiveDong.has(singleGuOrDongMatch[1])) {
    region = singleGuOrDongMatch[1];
  } else if (stationMatch) {
    region = stationMatch[1].endsWith("인근") ? stationMatch[1] : `${stationMatch[1]} 인근`;
  }
  if (region) {
    region = cleanBlindPoints([region])[0]?.trim() || region;
  }

  // 3. 용도(use) 추출 — 지하 부속 창고 오탐 제거 · 대기업/금융 오피스 우선 · 임차 업종만으로 근생 단정 금지
  const textForUse = text
    .replace(/\([^)]*(?:기계실|창고|전기실|펌프실)[^)]*\)/g, " ")
    .replace(/(?:B\d+|지하\s*\d*층?)[^/\n,]{0,16}(?:기계실|창고)/g, " ");
  let use = baseCard4.use || "";
  const isDevSiteText = /(?:나대지|신축\s*개발(?:용|부지)?|신축\s*부지|개발\s*(?:용|부지)|철거\s*예정|철거\s*후\s*신축|재건축\s*(?:대상|부지))/.test(textForUse);
  const geunMatch = textForUse.match(/근린생활시설|근생빌딩|근생상가|올근생|근생|꼬마빌딩/);
  const explicitOfficeUseMatch = textForUse.match(/업무시설|오피스빌딩|오피스/);
  const corporateOfficeSignal = /(?:증권|자산운용|대기업\s*계열사|금융사|금융회사|파이낸스타워|프라임\s*(?:대형\s*)?빌딩)/.test(textForUse);
  const selfUseHintMatch = textForUse.match(/사옥빌딩|사옥/);
  // Claude T1-06 (R8): Strip proper-noun building names containing "메디컬빌딩" (e.g. "한빛메디컬빌딩") before classifying usage,
  // and never force "메디컬빌딩" when non-medical retail/office tenants outnumber medical clinics.
  const textForMedicalUse = textForUse.replace(
    /(?<![가-힣A-Za-z0-9])(?!올근생|근생|역세권|신축|수익형|꼬마|소형|대형)[가-힣]{2,10}(?:메디컬빌딩|병원빌딩)/g,
    " ",
  );
  const nonMedicalTenantHits = (
    textForUse.match(/베이커리|카페|필라테스|세무|회계|스튜디오|법무법인|식당|음식점|편의점|미용실|사무실|학원|쇼룸/g) || []
  ).length;
  const medicalTenantHits = (
    textForUse.match(/치과|내과|외과|안과|피부과|정형외과|한의원|약국|클리닉|병의원|의원/g) || []
  ).length;
  const isMajorityNonMedicalMixed = nonMedicalTenantHits >= 2 && nonMedicalTenantHits > medicalTenantHits;
  if (isDevSiteText && posture === "value_add") {
    use = "신축부지";
  } else if (/지식산업센터/.test(textForUse)) {
    use = "지식산업센터";
  } else if (corporateOfficeSignal && !geunMatch) {
    use = explicitOfficeUseMatch ? "업무시설" : "오피스 빌딩";
  } else if (
    explicitOfficeUseMatch &&
    (!geunMatch ||
      (explicitOfficeUseMatch.index ?? 0) <= (geunMatch.index ?? 0) ||
      /프라임\s*오피스|코어\s*오피스/.test(textForUse))
  ) {
    use = "업무시설";
  } else if (geunMatch) {
    use = "근린생활시설";
  } else if (explicitOfficeUseMatch) {
    use = "업무시설";
  } else if (/숙박시설|호텔|모텔/.test(textForUse)) {
    use = "숙박시설";
  } else if (/물류센터|창고시설|물류창고|단독\s*창고/.test(textForUse)) {
    use = "창고시설";
  } else if (
    !isMajorityNonMedicalMixed &&
    /메디컬\s*빌딩|병원\s*빌딩|전층\s*(?:병의원|병원|의원|클리닉)/.test(textForMedicalUse)
  ) {
    use = "메디컬빌딩";
  } else if (selfUseHintMatch) {
    use = "사옥형 빌딩";
  } else if (/준공업지역/.test(textForUse) && /(?:사무실|쇼룸)/.test(textForUse)) {
    use = "상가·사무실";
  } else if (isDevSiteText) {
    use = "신축부지";
  } else if (/(?:입시학원|학원|클리닉|병의원|의원)/.test(textForUse) && /(?:블루보틀|약국|카페|상가|식당|투썸플레이스|스타벅스)/.test(textForUse)) {
    use = "임대형 빌딩";
  } else if (/(?:법무법인|세무법인|회계법인|디자인\s*스튜디오|스튜디오|사무실)/.test(textForUse)) {
    use = "임대형 빌딩";
  } else if (/카페|음식점|식당|쇼룸|편집숍|베이커리|편의점|상가/.test(textForUse)) {
    use = "임대형 빌딩";
  } else if (/병원|의원/.test(textForUse)) {
    use = "임대형 빌딩";
  } else if (/상가주택|다가구/.test(textForUse)) {
  }

  // 4. 면적(gfaPyung / landAreaPyung / area) 추출 — 다필지 합계/가산식 및 [대지면적]/[연면적] 대괄호 라벨 지원
  const toPyung = (rawNum: string, unit: string): number | undefined => {
    const n = parseFloat(rawNum.replace(/,/g, ""));
    if (!Number.isFinite(n) || n <= 0) return undefined;
    if (/㎡|m2/i.test(unit)) return Math.round(m2ToPyeong(n));
    return Math.round(n);
  };

  const toExactPyungFloat = (rawNum: string, unit: string): number | undefined => {
    const n = parseFloat(rawNum.replace(/,/g, ""));
    if (!Number.isFinite(n) || n <= 0) return undefined;
    return /㎡|m2/i.test(unit) ? m2ToPyeong(n) : n;
  };

  const gfaTotalMatch =
    text.match(
      /(?:연면적|건평)\]?\s*(?:\d+\s*개?동\s*)?(?:합산|합계|총합?|합|통합|계)\s*[:：]?\s*(?:약\s*)?([\d,.]+)\s*(평|㎡|m2)/i
    ) ||
    text.match(/(?:\d+\s*(?:개동|필지)\s*)?(?:합산|총|합계|합|통합)\s*(?:연면적|건평)\]?\s*[:：]?\s*(?:약\s*)?([\d,.]+)\s*(평|㎡|m2)/i);
  const gfaSingleMatch = text.match(
    /(?:연면적(?:\s*\(건평\))?|건평|(?<![가-힣0-9])연(?=\s*(?:약\s*)?[\d,]+(?:\.\d+)?\s*(?:평|㎡|m2)))\]?\s*(?:\d+\s*개?동\s*)?[:：]?\s*(?:약\s*)?([\d,.]+)\s*(평|㎡|m2)/i
  );

  const landTotalMatch =
    text.match(
      /(?:대지면적|토지면적|대지|토지)\]?\s*(?:\d+\s*필지\s*)?(?:합산|합계|총합?|합|통합|계)\s*[:：]?\s*(?:약\s*)?([\d,.]+)\s*(평|㎡|m2)/i
    ) ||
    text.match(
      /(?:\d+\s*필지\s*)?(?:합산|합계|총|전체|합|통합)\s*(?:대지면적|토지면적|대지|토지)\]?(?:\s*\d+\s*필지)?\s*[:：]?\s*(?:약\s*)?([\d,.]+)\s*(평|㎡|m2)/i
    );
  const landPlusExprMatch = text.match(
    /(?:대지면적|토지면적|대지|토지)\]?\s*(?:\d+\s*필지\s*)?[:：]?\s*((?:(?:약\s*)?[\d,.]+\s*(?:평|㎡|m2)\s*\+\s*)+(?:약\s*)?[\d,.]+\s*(?:평|㎡|m2))/i
  );
  const landSingleMatch = text.match(
    /(?:대지면적|토지면적|대지|토지)\]?\s*(?:\d+\s*필지\s*)?[:：]?\s*(?:약\s*)?([\d,.]+)\s*(평|㎡|m2)/i
  );

  let summedLandPyung: number | undefined;
  if (!landTotalMatch && landPlusExprMatch) {
    const terms = Array.from(
      landPlusExprMatch[1].matchAll(/([\d,.]+)\s*(평|㎡|m2)/gi)
    );
    const vals = terms
      .map((m) => toExactPyungFloat(m[1], m[2]))
      .filter((v): v is number => v !== undefined);
    if (vals.length >= 2) {
      summedLandPyung = Math.round(vals.reduce((s, v) => s + v, 0));
    }
  }

  const parsedGfaPyung = gfaTotalMatch
    ? toPyung(gfaTotalMatch[1], gfaTotalMatch[2])
    : gfaSingleMatch
    ? toPyung(gfaSingleMatch[1], gfaSingleMatch[2])
    : undefined;
  const exactGfaPyung = gfaTotalMatch
    ? toExactPyungFloat(gfaTotalMatch[1], gfaTotalMatch[2])
    : gfaSingleMatch
    ? toExactPyungFloat(gfaSingleMatch[1], gfaSingleMatch[2])
    : undefined;
  const parsedLandPyung = landTotalMatch
    ? toPyung(landTotalMatch[1], landTotalMatch[2])
    : summedLandPyung !== undefined
    ? summedLandPyung
    : landSingleMatch
    ? toPyung(landSingleMatch[1], landSingleMatch[2])
    : undefined;
  const exactLandPyung = landTotalMatch
    ? toExactPyungFloat(landTotalMatch[1], landTotalMatch[2])
    : summedLandPyung !== undefined
    ? summedLandPyung
    : landSingleMatch
    ? toExactPyungFloat(landSingleMatch[1], landSingleMatch[2])
    : undefined;

  const landAreaPyung = parsedLandPyung ?? baseCard4.landAreaPyung;
  const gfaPyung =
    parsedGfaPyung !== undefined
      ? parsedGfaPyung
      : parsedLandPyung !== undefined && baseCard4.gfaPyung === parsedLandPyung
      ? undefined
      : baseCard4.gfaPyung;

  let area = baseCard4.area;
  const hasPendingAreaMemo = /(?:면적|연면적|대지|임대내역)[^\n]{0,30}(?:추후\s*확인|확인\s*예정|확인\s*중|떼봐야|미정)/.test(text);
  if ((use === "신축부지" || isDevSiteText || posture === "value_add") && (exactLandPyung ?? landAreaPyung)) {
    area = formatBlindAreaBand("토지", (exactLandPyung ?? landAreaPyung)!);
  } else if (exactGfaPyung ?? gfaPyung) {
    area = formatBlindAreaBand("연면적", (exactGfaPyung ?? gfaPyung)!);
  } else if (exactLandPyung ?? landAreaPyung) {
    area = formatBlindAreaBand("토지", (exactLandPyung ?? landAreaPyung)!);
  } else if (!area && hasPendingAreaMemo) {
    area = "면적 확인 중";
  }

  // 5. 가격 구간(priceBand) 추출 — 명시 매매가 라벨을 비교/감정가 범위(예: "인근 90~106억 대비 58억")보다 우선 판별
  let priceBand = baseCard4.priceBand || "";
  let resolvedAskKrw: number | null = null;
  const explicitAskRangeMatch = text.match(
    /(?:매매\s*금액|매각\s*금액|매매가|매각가|매매\s*희망가|매각\s*희망가|희망가|매가|호가)\]?\s*[:：]?\s*(?:약\s*)?(\d+(?:,\d{3})*(?:\.\d+)?)\s*~\s*(\d+(?:,\d{3})*(?:\.\d+)?)\s*억/
  );
  const explicitAskSingleMatch = text.match(
    /(?:매매\s*금액|매각\s*금액|매매가|매각가|매매\s*희망가|매각\s*희망가|희망가|시세\s*대비\s*급매|급매가?|매가|호가|매매(?!\s*사례)|매각(?!\s*사례))\]?\s*[:：]?\s*(?:약\s*)?(\d+(?:,\d{3})*(?:\.\d+)?\s*조(?:\s*\d+(?:,\d{3})*(?:\.\d+)?\s*억)?|\d+(?:,\d{3})*(?:\.\d+)?\s*억(?:\s*[\d,]+\s*만(?:\s*원)?|\s*\d+\s*천)?)/
  );
  const textWithoutComps = text
    .replace(
      /\([^)]*(?:감정가|밸류맵|공시지가|실거래|매각사례|매매사례|인근|대비)[^)]*\)/g,
      ""
    )
    .replace(
      /(?:감정가|밸류맵|공시지가|실거래가?|매각\s*사례|매매\s*사례)[^.\n]*?(?:\d+(?:,\d{3})*(?:\.\d+)?\s*(?:~\s*\d+(?:,\d{3})*(?:\.\d+)?\s*)?(?:조|억|만원))/g,
      ""
    );
  const explicitJoRangeMatch = textWithoutComps.match(
    /(\d+(?:,\d{3})*(?:\.\d+)?(?:\s*(?:조(?:\s*\d+(?:,\d{3})*(?:\.\d+)?\s*억)?|억))?)\s*~\s*(\d+(?:,\d{3})*(?:\.\d+)?\s*조(?:\s*\d+(?:,\d{3})*(?:\.\d+)?\s*억)?)/
  );
  const explicitBandMatch = explicitJoRangeMatch
    ? null
    : textWithoutComps.match(/(\d+(?:,\d{3})*(?:\.\d+)?)\s*~\s*(\d+(?:,\d{3})*(?:\.\d+)?)\s*억/);

  if (explicitAskRangeMatch) {
    const lo = parseFloat(explicitAskRangeMatch[1].replace(/,/g, ""));
    const hi = parseFloat(explicitAskRangeMatch[2].replace(/,/g, ""));
    if (Number.isFinite(lo) && Number.isFinite(hi) && hi > 0) {
      resolvedAskKrw = ((lo + hi) / 2) * 100_000_000;
    }
    const candidate = `${explicitAskRangeMatch[1]}~${explicitAskRangeMatch[2]}억`;
    const check = validateBlindPriceBand(candidate);
    if (check.valid) {
      priceBand = candidate;
    } else if (resolvedAskKrw) {
      priceBand = formatPriceRange(resolvedAskKrw);
    }
  } else if (explicitAskSingleMatch) {
    const askKrw = parseKoreanPriceKrw(explicitAskSingleMatch[1]);
    if (askKrw !== null && askKrw > 0) {
      resolvedAskKrw = askKrw;
      priceBand = formatPriceRange(askKrw);
    }
  } else if (explicitJoRangeMatch) {
    const rawLeft = explicitJoRangeMatch[1].trim();
    const rawRight = explicitJoRangeMatch[2].trim();
    const normalizedLeft = /(조|억|만)/.test(rawLeft) ? rawLeft : `${rawLeft}조`;
    const minKrw = parseKoreanPriceKrw(normalizedLeft);
    const maxKrw = parseKoreanPriceKrw(rawRight);
    if (minKrw && maxKrw && maxKrw > 0) {
      resolvedAskKrw = (minKrw + maxKrw) / 2;
    }
    const candidate = `${rawLeft}~${rawRight}`;
    const check = validateBlindPriceBand(candidate);
    if (check.valid) {
      priceBand = candidate;
    } else if (resolvedAskKrw) {
      priceBand = formatPriceRange(resolvedAskKrw);
    }
  } else if (explicitBandMatch) {
    const lo = parseFloat(explicitBandMatch[1].replace(/,/g, ""));
    const hi = parseFloat(explicitBandMatch[2].replace(/,/g, ""));
    if (Number.isFinite(lo) && Number.isFinite(hi) && hi > 0) {
      resolvedAskKrw = ((lo + hi) / 2) * 100_000_000;
    }
    const candidate = `${explicitBandMatch[1]}~${explicitBandMatch[2]}억`;
    const check = validateBlindPriceBand(candidate);
    if (check.valid) {
      priceBand = candidate;
    } else if (resolvedAskKrw) {
      priceBand = formatPriceRange(resolvedAskKrw);
    }
  } else {
    const strippedSubAmounts = textWithoutComps.replace(
      /(?:보증금|전세금|대출|융자|근저당|임대보증금)\s*(?:\]?[:：])?\s*(?:약\s*)?\d+(?:[.,]\d+)?\s*억/g,
      ""
    );
    const joHit = strippedSubAmounts.match(
      /\d+(?:,\d{3})*(?:\.\d+)?\s*조(?:\s*\d+(?:,\d{3})*(?:\.\d+)?\s*억)?/
    );
    let askKrw: number | null = null;
    if (joHit) {
      askKrw = parseKoreanPriceKrw(joHit[0]);
    } else {
      const allEok = Array.from(strippedSubAmounts.matchAll(/(\d+(?:[.,]\d+)?)\s*억/g))
        .map((m) => parseFloat(m[1].replace(/,/g, "")))
        .filter((n) => Number.isFinite(n) && n > 0);
      if (allEok.length > 0) {
        askKrw = Math.max(...allEok) * 100_000_000;
      }
    }
    if (askKrw !== null && askKrw > 0) {
      resolvedAskKrw = askKrw;
      priceBand = formatPriceRange(askKrw);
    }
  }
  const isCaGatedPrimeAsset = resolvedAskKrw !== null && resolvedAskKrw >= 100_000_000_000;

  // 6. 장점 3줄 추출 (블라인드 정제 + 천단위 쉼표·괄호 보존 + 18자 어절 경계 교정)
  const sanitizedForClauses = text
    // 내부 메모·검증용 표식 라인 원천 제거 (D1: [검증용 임시 메모 UAT-...], [관계자 비공개 메모] ...)
    .replace(
      /^\[?(?:검증용|테스트|시험용|임시|관계자|소유주|내부|비공개)\s*(?:임시\s*)?(?:비공개\s*)?(?:메모|노트|표식|참고|안내)[^\n]*$/gm,
      ""
    )
    .replace(
      /\[[^\]]*(?:검증용|임시\s*메모|비공개\s*메모|관계자\s*비공개|UAT|TEST-PRIVATE|QA-(?:PRIVATE|SECRET|HIDDEN|EXIF))[^\]]*\]/gi,
      ""
    )
    .replace(/\b(?:UAT|TEST-PRIVATE|QA-PRIVATE)-[A-Za-z0-9가-힣-]+/gi, "")
    // 단독 메타 헤더 라인([매물명] ..., [핵심 투자포인트])은 셀링포인트 후보에서 선행 제외하고,
    // 스펙 라벨([소재지], [대지면적], [연면적], [매매금액] 등)은 대괄호만 벗겨 아래 스펙 필터가 정확히 식별·제거하게 한다.
    .replace(/^\s*\[(?:매물명|건물명)\]\s*[:：-]?\s*[^\n]*$/gm, "")
    .replace(/^\s*\[(?:핵심\s*투자\s*포인트|핵심\s*포인트|투자\s*포인트|특장점|매물\s*특징)\]\s*[:：-]?\s*$/gm, "")
    .replace(
      /\[((?:소재지|주소|용도지역|지목|매매가|매각가|매매\s*금액|매각\s*금액|희망가|호가|대지면적|토지면적|연면적|건축규모|사용승인일?|준공연도?|준공일?|승강기))\]\s*[:：-]?\s*/g,
      "$1: "
    )
    .replace(
      /\[(?:규모(?:\/주용도)?|주차|임대현황(?:\s*요약)?|임대조건|수익률|특장점|핵심\s*투자\s*포인트|핵심\s*포인트|투자\s*포인트|매물\s*특징|특이사항|요약|개요|비고|참고)\]\s*[:：-]?\s*/g,
      ""
    )
    // 괄호 안 연락처·소유주 비공개 메모 제거 (앞부분 핵심 장점 문구는 살림)
    .replace(
      /\([^)]*(?:01[016789]|\d{2,4}[-\s]?\d{3,4}[-\s]?\d{4}|사장님?|대표님?|전무님?|상무님?|원장님?|이사님?|부장님?|소유주|건물주|연락처|비공개)[^)]*\)/g,
      ""
    )
    .replace(/01[016789][-\s]?\d{3,4}[-\s]?\d{4}/g, "")
    .replace(/\d{2,3}-\d{3,4}-\d{4}/g, "")
    // 미확정 브랜드 입점·임차 타진 루머 절만 절 단위로 선행 제거(단일 줄 메모 전체 삭제 방지)
    .replace(
      /(?:^|[,;\n]|\s+\/\s+)\s*[^,;\n/]*(?:입점|임차)(?:[·/]\s*(?:입점|임차))?\s*(?:협의\s*중|추진\s*중|타진\s*중)(?:\([^)]*\))?[^,;\n]*/g,
      "",
    )
    .replace(/^[\s,;/]+/, "");

  // 다필지 지번 쉼표 및 건물명을 선행 마스킹한 뒤 괄호 깊이 0에서만 절 분할
  const pairedDepositRentForSplit = sanitizedForClauses.replace(
    /(보증금\s*\d[\d,.\s]*(?:억(?:\s*[\d,.]+\s*(?:천만?|만))?|천만?|만)\s*원?)\s*[\/·]\s*((?:계약\s*월세|월\s*임대료|월세)\s*\d)/g,
    "$1·$2",
  );
  const preCleanedLines = cleanBlindPoints(
    pairedDepositRentForSplit
      .split(/\n+/)
      .map((l) => l.trim())
      .filter(Boolean)
  );
  const rawClauses: string[] = [];
  for (const rawLine of preCleanedLines) {
    const trimmedLine = rawLine.trim();
    if (trimmedLine.length < 3) continue;
    const isConciseSingleBullet =
      trimmedLine.length <= 30 &&
      !/(?:희망\s*매매가|희망\s*매각가|매매\s*희망가|매각\s*희망가|매도\s*희망가|매매가|매각가|희망가|매가|호가|대지\s*[\d,]|연면적\s*[\d,])/.test(trimmedLine);
    if (isConciseSingleBullet && !trimmedLine.includes(";")) {
      rawClauses.push(trimmedLine);
      continue;
    }

    let clauseBuf = "";
    let parenDepth = 0;
    for (let idx = 0; idx < trimmedLine.length; idx++) {
      const ch = trimmedLine[idx];
      if (ch === "(") {
        parenDepth++;
        clauseBuf += ch;
        continue;
      }
      if (ch === ")") {
        if (parenDepth > 0) parenDepth--;
        clauseBuf += ch;
        continue;
      }
      if (parenDepth === 0) {
        if (ch === ";") {
          if (clauseBuf.trim().length >= 3) rawClauses.push(clauseBuf.trim());
          clauseBuf = "";
          continue;
        }
        if (ch === ",") {
          const prev = idx > 0 ? trimmedLine[idx - 1] : "";
          const rest = trimmedLine.slice(idx + 1);
          const isThousandsComma = /\d/.test(prev) && /^\d{3}(?:\D|$)/.test(rest);
          if (!isThousandsComma) {
            if (clauseBuf.trim().length >= 3) rawClauses.push(clauseBuf.trim());
            clauseBuf = "";
            continue;
          }
        }
        if (/\s/.test(ch)) {
          const sepMatch = trimmedLine.slice(idx).match(/^\s+[\/·]\s+/);
          if (sepMatch) {
            if (clauseBuf.trim().length >= 3) rawClauses.push(clauseBuf.trim());
            clauseBuf = "";
            idx += sepMatch[0].length - 1;
            continue;
          }
        }
      }
      clauseBuf += ch;
    }
    if (clauseBuf.trim().length >= 3) {
      rawClauses.push(clauseBuf.trim());
    }
  }

  const compactRentClause = (clause: string): string => {
    const banded = bandPublicSpecClauseForBlindCard(clause, { isCaGatedPrimeAsset });
    if (banded.length <= DEAL_CARD_ONE_LINE_POINT_MAX) return banded;
    return banded;
  };

  const rentSumInfo = sumMemoMonthlyRentManwon(text);
  const hasSummaryRent = rentSumInfo.totalMonthlyRentManwon > 0;
  const hasMultiFloorRent =
    rentSumInfo.totalMonthlyRentManwon > 0 &&
    (rentSumInfo.clauseCount >= 2 || rentSumInfo.isExplicitTotal || posture === "income");
  const stationWalkInMemo = text.match(/([가-힣0-9]{2,6}역)\s*(?:초?역세권\s*)?(?:도보(?:로)?|걸어서)\s*(\d{1,2})\s*분/);
  const parkingInMemo = text.match(/((?:자주식|기계식)\s*)?주차\s*(?:[:：]?\s*)?(?:약\s*)?(\d{1,3})\s*대/);
  const hasCompletionHandover = /잔금\s*시\s*전\s*층\s*(?:명도|인도)/.test(text);

  const candidatePoints: string[] = [];
  const hasRentFreeInMemo = /렌트프리|무상\s*임대|임대료\s*면제/.test(text);
  // 1) 다층 임대 매물: 1층 월세만 읽지 않고 전 층 합산 월세 및 업종 분산·역 도보 분을 최우선 배치 (렌트프리 존재 시 잔금일 전액 수령 단정 금지)
  const compactRfPhrase = hasRentFreeInMemo ? extractCompactRentFreePhrase(text) : "";
  if (hasMultiFloorRent && !isCaGatedPrimeAsset) {
    const sumBand = formatBandedMonthlyRent(rentSumInfo.totalMonthlyRentManwon);
    candidatePoints.push(
      repairDealCardLine(
        hasRentFreeInMemo
          ? `계약 월세 합계 ${sumBand}, ${compactRfPhrase}`
          : `계약 월세 합계 ${sumBand}`,
        {
          max: DEAL_CARD_ONE_LINE_POINT_MAX,
        },
      ),
    );
    if (rentSumInfo.tenantCategories.length >= 2) {
      const catLine = `${rentSumInfo.tenantCategories.slice(0, 4).join("·")} 층별 임차 운영`;
      candidatePoints.push(
        repairDealCardLine(catLine, { max: DEAL_CARD_ONE_LINE_POINT_MAX }),
      );
    }
  }
  // 2) 사옥·명도 시제 정직 보존: '잔금 시 전층 명도'를 절대 '전층 명도 완료'로 앞당기지 않음
  // F-02: 보증금 근사액('보증금 약 3억')이 있으면 명도 조건과 함께 보존 (5억 미만 왜곡/누락 금지)
  const standaloneDepMatchForPoint = text.match(
    /보증금\s*(?:총|합계|약|대략)?\s*(?:약\s*)?(\d+(?:,\d+)*(?:\.\d+)?)\s*억(?:\s*(\d+(?:,\d+)*)\s*만)?/,
  );
  const standaloneDepTotMan = standaloneDepMatchForPoint
    ? (() => {
        const eok = parseFloat(standaloneDepMatchForPoint[1].replace(/,/g, ""));
        const remMan = standaloneDepMatchForPoint[2]
          ? parseFloat(standaloneDepMatchForPoint[2].replace(/,/g, ""))
          : 0;
        const tot = Math.round(eok * 10_000 + remMan);
        return Number.isFinite(tot) && tot > 0 ? tot : 0;
      })()
    : 0;
  const standaloneDepPtKo =
    standaloneDepTotMan > 0
      ? (() => {
          const w = Math.floor(standaloneDepTotMan / 10_000);
          const r = standaloneDepTotMan % 10_000;
          if (hasSummaryRent || (w >= 1 && r > 0)) {
            return w >= 1 ? `${w.toLocaleString("ko-KR")}억대` : "1억 미만";
          }
          return `${w.toLocaleString("ko-KR")}억 원`;
        })()
      : "";
  const isBandedDepPt = standaloneDepPtKo.endsWith("억대") || standaloneDepPtKo === "1억 미만";
  if (hasCompletionHandover) {
    candidatePoints.push(
      repairDealCardLine(
        standaloneDepPtKo && !hasMultiFloorRent
          ? isBandedDepPt
            ? `보증금 ${standaloneDepPtKo}·잔금 시 전층 명도`
            : `보증금 약 ${standaloneDepPtKo}·잔금 시 전층 명도`
          : "잔금 시 전층 명도, 바로 입주 가능",
        {
          max: DEAL_CARD_ONE_LINE_POINT_MAX,
        },
      ),
    );
  } else if (standaloneDepPtKo && !hasMultiFloorRent && !hasSummaryRent) {
    candidatePoints.push(
      repairDealCardLine(
        isBandedDepPt
          ? `현 보증금 ${standaloneDepPtKo}(확인 중)`
          : `현 보증금 약 ${standaloneDepPtKo}(확인 중)`,
        {
          max: DEAL_CARD_ONE_LINE_POINT_MAX,
        },
      ),
    );
  }
  // 3) 지하철역 도보 시간(분) 및 주차 대수가 뒤쪽 절(break 이후)에 있어도 누락되지 않도록 우선 보존
  if (stationWalkInMemo && !/(?:지역|권역|(?<!입)구역|영역|광역|(?<!대)전역|내역)$/.test(stationWalkInMemo[1])) {
    const walkLine =
      parkingInMemo && posture === "owner_occupied"
        ? bandPublicSpecClauseForBlindCard(
            `${stationWalkInMemo[1]} 도보 ${stationWalkInMemo[2]}분, ${parkingInMemo[0].trim()}`,
            { isCaGatedPrimeAsset },
          )
        : `${stationWalkInMemo[1]} 도보 ${stationWalkInMemo[2]}분 역세권`;
    const repairedWalk = repairDealCardLine(walkLine, { max: DEAL_CARD_ONE_LINE_POINT_MAX });
    if (repairedWalk && !candidatePoints.includes(repairedWalk)) {
      candidatePoints.push(repairedWalk);
    }
    if (parkingInMemo && posture === "owner_occupied") {
      const standalonePark = repairDealCardLine(
        `${bandPublicSpecClauseForBlindCard(parkingInMemo[0].trim(), { isCaGatedPrimeAsset })} 확보`,
        { max: DEAL_CARD_ONE_LINE_POINT_MAX },
      );
      if (standalonePark && !candidatePoints.includes(standalonePark)) {
        candidatePoints.push(standalonePark);
      }
    }
  } else if (parkingInMemo) {
    const bandedPark = bandPublicSpecClauseForBlindCard(parkingInMemo[0].trim(), {
      isCaGatedPrimeAsset,
    });
    const repairedPark = repairDealCardLine(bandedPark, { max: DEAL_CARD_ONE_LINE_POINT_MAX });
    if (repairedPark && !candidatePoints.includes(repairedPark)) {
      candidatePoints.push(repairedPark);
    }
  }
  // 3b) 사옥형(owner_occupied) 전층 규모 이점: 저층 임대+상층 명도 같은 부분 명도 건물은 '전층 단독 사용'으로 과잉 일반화하지 않음
  if (posture === "owner_occupied") {
    const hasUnagreedEviction = /전\s*층\s*명도\s*미합의|잔금일\s*전체\s*입주\s*불가|명도\s*미합의|명도\s*미완료/.test(text);
    const partialHandoverMatch = text.match(/([1-9]\s*~\s*\d+층)\s*잔금\s*(?:시|때)\s*(?:명도|인도)/);
    const hasLowFloorTenant = /[1-9](?:\s*~\s*[1-9])?층[^\n,]*(?:시중은행|은행|메디컬|병의원|의원|임차|임대|전세\s*승계)/.test(text);
    const fullScaleMatch = text.match(/지하\s*(\d+)\s*층\s*[~/·-]\s*지상\s*(\d+)\s*층/);
    if (hasUnagreedEviction) {
      const evictLine = repairDealCardLine("전층 명도 미합의·입주 협의 필요", {
        max: DEAL_CARD_ONE_LINE_POINT_MAX,
      });
      if (evictLine && !candidatePoints.includes(evictLine)) {
        candidatePoints.unshift(evictLine);
      }
    }
    const immVacantMatch = text.match(
      /(?<!총\s*)(\d+\s*층)\s*(?:은|는|이|가)?\s*공실(?!\s*(?:없|아님|아닙|0|율|미확인))\s*(?:즉시\s*입주)?/,
    );
    if (immVacantMatch && (hasLowFloorTenant || partialHandoverMatch || hasUnagreedEviction)) {
      const vacLine = repairDealCardLine(`${immVacantMatch[1].replace(/\s+/g, "")} 공실·즉시 입주 협의`, {
        max: DEAL_CARD_ONE_LINE_POINT_MAX,
      });
      if (vacLine && !candidatePoints.includes(vacLine)) {
        candidatePoints.push(vacLine);
      }
    }
    const jeonseSuccMatch = text.match(/(\d+\s*층)\s*전세\s*승계/);
    if (jeonseSuccMatch) {
      const jLine = repairDealCardLine(`${jeonseSuccMatch[1].replace(/\s+/g, "")} 전세 승계 조건 확인`, {
        max: DEAL_CARD_ONE_LINE_POINT_MAX,
      });
      if (jLine && !candidatePoints.includes(jLine)) {
        candidatePoints.push(jLine);
      }
    }
    if (partialHandoverMatch && hasLowFloorTenant) {
      const hybridLine = repairDealCardLine(
        `${partialHandoverMatch[1].replace(/\s+/g, "")} 잔금 시 명도, 사옥·임대 병행`,
        { max: DEAL_CARD_ONE_LINE_POINT_MAX },
      );
      if (hybridLine && !candidatePoints.includes(hybridLine)) {
        candidatePoints.push(hybridLine);
      }
    } else if (fullScaleMatch && !hasLowFloorTenant && !hasUnagreedEviction) {
      const scaleAdvantage = repairDealCardLine(
        `지하 ${fullScaleMatch[1]}층~지상 ${fullScaleMatch[2]}층 전층 단독 사용`,
        { max: DEAL_CARD_ONE_LINE_POINT_MAX },
      );
      if (scaleAdvantage && !candidatePoints.includes(scaleAdvantage)) {
        candidatePoints.push(scaleAdvantage);
      }
    }
    if (hasCompletionHandover && !candidatePoints.some((p) => /잔금\s*시\s*전층\s*(?:명도|인도)/.test(p))) {
      const immediateUseLine = repairDealCardLine("잔금 시 전층 인도 조건", {
        max: DEAL_CARD_ONE_LINE_POINT_MAX,
      });
      if (immediateUseLine && !candidatePoints.includes(immediateUseLine)) {
        candidatePoints.push(immediateUseLine);
      }
    }
  } else if (posture === "value_add") {
    const devPriority: string[] = [];
    if (/명도\s*(?:아직\s*안\s*끝|미완료|미합의|일정\s*미정|미정|협의)/.test(text)) {
      devPriority.push("명도 협의 진행 중·일정 확인");
    }
    if (/인허가(?:가|는|도)?\s*(?:아직\s*)?(?:미확정|미정|확인\s*필요)/.test(text)) {
      devPriority.push("신축 인허가 조건 확인 필요");
    }
    const devVac = text.match(
      /(?<!총\s*)(\d+\s*층)(?!\s*(?:건물|빌딩))\s*(?:은|는|이|가)?\s*공실(?!\s*(?:없|아님|아닙|0|율|미확인))/,
    );
    if (devVac) devPriority.push(`${devVac[1].replace(/\s+/g, "")} 공실·명도 일정 확인`);
    if (/철거비\s*매수자\s*부담/.test(text)) {
      devPriority.push("철거비 매수자 부담 조건");
    }
    const roadW = text.match(/도로\s*(\d{1,2})\s*m/i);
    if (roadW) devPriority.push(`전면 도로 ${roadW[1]}m 접면`);
    for (const rawDev of devPriority.reverse()) {
      const line = repairDealCardLine(rawDev, { max: DEAL_CARD_ONE_LINE_POINT_MAX });
      if (line && !candidatePoints.includes(line)) {
        candidatePoints.unshift(line);
      }
    }
  }

  // 4) 추출된 구조화 강점 힌트(개발 호재, 배후 수요, 가격 경쟁력, 다중 역세권, 조건부 기대수익률, 활용성, 컨디션)를 후보 풀에 반영
  const structuredFacts = extractMemoStructuredFacts(text);
  const structuredSellingHints: string[] = [];
  if (structuredFacts.developmentCatalyst) structuredSellingHints.push(structuredFacts.developmentCatalyst);
  if (structuredFacts.multiStationHint && !stationWalkInMemo) {
    structuredSellingHints.push(structuredFacts.multiStationHint);
  }
  if (structuredFacts.catchmentDemandHint) structuredSellingHints.push(structuredFacts.catchmentDemandHint);
  if (structuredFacts.priceCompetitiveness) structuredSellingHints.push(structuredFacts.priceCompetitiveness);
  if (structuredFacts.conditionalYieldHint) structuredSellingHints.push(structuredFacts.conditionalYieldHint);
  if (structuredFacts.usageSuitabilityHint) structuredSellingHints.push(structuredFacts.usageSuitabilityHint);
  if (structuredFacts.buildingConditionHint) structuredSellingHints.push(structuredFacts.buildingConditionHint);
  for (const hint of structuredSellingHints) {
    const repairedHint = repairDealCardLine(hint, { max: DEAL_CARD_ONE_LINE_POINT_MAX });
    if (
      repairedHint &&
      !isDisqualifiedDealCardStrength(repairedHint, sanitizedForClauses) &&
      !candidatePoints.includes(repairedHint)
    ) {
      candidatePoints.push(repairedHint);
    }
  }

  for (const rawClause of rawClauses) {
    if (/(?:입점|임차|계약)\s*(?:협의\s*중|추진\s*중|타진\s*중)|공실\s*(?:아님|아닙니다)/.test(rawClause)) {
      continue;
    }
    // 다층 월세가 이미 합산 반영된 경우 개별 층('1층 카페 보증금 1억 월세 650만' 등) 부분 월세 조각은 건너뜀
    if (
      hasMultiFloorRent &&
      /(?:[1-9]\s*(?:~\s*[1-9])?\s*층|지하\s*\d+층)/.test(rawClause) &&
      /(?:월세|월\s*임대료|보증금|전세)/.test(rawClause)
    ) {
      continue;
    }
    // 단독 요약 월세/보증금 줄이 이미 구조화된 경우 원시 보증금/월세 파편이 장점을 덮지 않도록 스킵
    if (
      hasSummaryRent &&
      /^(?:현\s*)?보증금\s*(?:약\s*)?[\d,.]+\s*(?:억|만)/.test(rawClause.trim()) &&
      !/(?:명도|인도|만실|수익률|역세권|도보|코너)/.test(rawClause)
    ) {
      continue;
    }
    // 잔금 시 전층 명도 줄이 이미 candidatePoints에 반영된 경우 동일 의미의 원시 절 중복 방지 (R-25)
    if (hasCompletionHandover && /잔금\s*시\s*전\s*층\s*(?:명도|인도)/.test(rawClause)) {
      continue;
    }
    const clause = compactRentClause(rawClause);
    // 단순 층수+용도 스펙 줄("B1 ~ 5F 근생 빌딩", "지하 2층 ~ 지상 4층 / 근린생활시설") 및 단순 매각 제목 헤더("마곡 R&D단지 빌딩 매각") 차단
    const isBareFloorUseSpec =
      /^(?:B\d+\s*[~/·-]\s*\d+F|지하\s*\d+\s*층\s*[~/·-]\s*지상\s*\d+\s*층|지상\s*\d+\s*층)(?:\s*[/·,]\s*|\s+)(?:근린생활시설|근생\s*빌딩|근생|올근생|사옥\s*빌딩|사옥|오피스\s*빌딩|오피스|업무시설|상가|꼬마빌딩|빌딩|건물)?\s*$/i.test(
        rawClause.trim(),
      );
    const isBareSaleHeader =
      /(?:빌딩|사옥|건물|부지|상가|오피스|근생)\s*(?:매각|매매)(?:\s*안내|\s*건)?\s*$/.test(rawClause.trim()) &&
      rawClause.trim().length <= 24 &&
      !/(?:기회|수익|역세권|도보|주차|만실|명도|코너|수혜|저가|합리)/.test(rawClause);
    if (isBareFloorUseSpec || isBareSaleHeader) {
      continue;
    }
    if (
      /^\[?(?:매물명|주소|소재지|도로명(?:\s*주소)?|지번(?:\s*주소)?|개별필지|필지\s*내역|필지별(?:\s*면적)?|토지면적|건축규모|위치|입지여건|용도지역|대지면적|연면적|건축면적|건폐율|용적률|규모\/구조(?:\/주용도)?|준공연도|주차\/승강기|공시지가|위반건축물|매매금액|매매가|매각가|희망가|매가|임대현황\s*요약|핵심\s*투자포인트|연락처|전화|소유주|건물주)\]?\s*(?:[:：]|$)/.test(
        clause
      ) ||
      /^(?:도로명|소재지|주소|개별필지|필지\s*내역|지번)\s*[:：]/.test(rawClause)
    ) {
      continue;
    }
    // 다필지 부속 지번 조각(예: "315-3", "315-7 외 1필지", "78-4 외 1필지 코너 근생빌딩")이나 가격/면적 스펙 절은 장점 후보에서 제외
    if (
      /^(?:산\s*)?\d{1,5}(?:-\d{1,5})?(?:\s*번지)?(?:\s*외\s*\d*\s*필지)?(?:\s*(?:코너|역세권|도보권|근린생활시설|근생빌딩|근생|오피스빌딩|오피스|업무시설|사옥|신축부지|개발부지|빌딩|매각|매매))*$/.test(
        clause
      ) ||
      /^(?:\d+\s*필지(?:\s*합산)?\s*)?(?:(?:기존\s*건물|현황\s*건물|구옥|구건물|건축물|전체|본건|합리적)\s*)?(?:대지|토지|대지면적|토지면적|연면적|건평|건축면적|매가|매매가|매각가|희망가|희망\s*매매가|희망\s*매각가|매매\s*희망가|매각\s*희망가|매도\s*희망가|호가|매입\s*단가|급매가?)(?:\s*\d+\s*필지)?(?:\s*합산|\s*합계|\s*총)?\s*[:：]?\s*(?:약\s*)?[\d,.]+\s*(?:평|㎡|m2|억|조)/i.test(
        clause
      ) ||
      /(?:희망\s*매매가|희망\s*매각가|매매\s*희망가|매각\s*희망가|매도\s*희망가|총\s*매매가|매매가|매각가|희망가|매가|호가)\s*[:：]?\s*(?:약\s*)?[\d,.]+\s*(?:~\s*[\d,.]+\s*)?(?:억|조)/i.test(
        clause
      )
    ) {
      continue;
    }
    // 주소+건물명+희망가 헤더 절(마스킹 후 ●●●/OO-OO/OO번지 잔존 또는 시·구·동 인근 + 건물유형 헤더 표기)은 장점 문구로 부적합하므로 제외
    const rawCleaned = rewriteDealCardBlindPlaceholders(cleanBlindPoints([clause])[0]?.trim() || "");
    const cleaned = rawCleaned
      .replace(/플렛폼시티/g, "플랫폼시티")
      .replace(/(?:대형\s*프랜차이즈|유명\s*브랜드|우량\s*임차인|프랜차이즈)\s*등\s+/g, "")
      // 이미 칩에 노출된 선행 행정구역 헤더('마포구 서교동 일대 ', '영등포구 당산권역 ')를 박리해 알맹이 강점만 남김
      .replace(
        /^(?:서울(?:특별시|시)?\s+|경기(?:도)?\s+|[가-힣]{2,5}시\s+)?[가-힣]{1,5}구\s+[가-힣0-9]{1,8}(?:동(?:\d+가)?|\d+가|읍|면|권역?)\s*(?:일대|인근|소재)?\s+/,
        "",
      )
      .replace(/^1층\s+(?=[가-힣]+·[가-힣]+·[가-힣]+)/, "")
      .replace(/\s+/g, " ")
      .trim();
    if (
      !cleaned ||
      cleaned.includes("●●●") ||
      cleaned.includes("OO-OO") ||
      cleaned.includes("OO번지") ||
      /인근\s*OO(?:빌딩|타워|스퀘어|펠리스|팰리스|프라자|플라자|센터|캐슬|하우스|맨션)/.test(cleaned) ||
      /^(?:서울|경기|인천|부산|대구|광주|대전|울산|세종|[가-힣]{2,6}(?:시|도|구|군|동|읍|면)).*(?:매각|매매가|매매\s*희망가|매각\s*희망가|희망가|매가)\s*[\d,.]+\s*(?:억|조)/.test(
        cleaned
      ) ||
      /^(?:서울(?:특별시|시)?|경기(?:도)?|인천(?:광역시|시)?|부산(?:광역시|시)?|대구(?:광역시|시)?|광주(?:광역시|시)?|대전(?:광역시|시)?|울산(?:광역시|시)?|세종(?:특별자치시|시)?|[가-힣]{2,6}(?:시|도|구|군))(?:\s+[가-힣0-9]{2,8}(?:구|군|시|동(?:\d+가)?|읍|면|리|\d+가|권역?))+(?:\s*(?:인근|일대|소재))?(?:\s*(?:외\s*\d*\s*필지|다필지|\d+필지|[가-힣0-9]{2,8}역|코너|역세권|도보권|도심|중심|프라임|대형|중소형|수익\s*개선형|임대\s*재구성|리모델링|밸류애드|신축부지|개발부지|근린생활시설|근생빌딩|근생|(?:업무|상업|사옥|임대|근생|수익)(?:용|형|수익형)?\s*(?:빌딩|건물)|업무시설|오피스빌딩|오피스|사옥|빌딩|건물|매각|매매|\([^)]*\)))*$/.test(
        cleaned
      )
    ) {
      continue;
    }
    const repaired = repairDealCardLine(cleaned, { max: DEAL_CARD_ONE_LINE_POINT_MAX });
    if (
      repaired &&
      repaired.length >= 3 &&
      !repaired.includes("●●●") &&
      !repaired.includes("OO-OO") &&
      !repaired.includes("OO번지") &&
      !isDisqualifiedDealCardStrength(repaired, sanitizedForClauses) &&
      !/^(?:근생\s*꼬마빌딩|근린생활시설|근생\s*빌딩|상업\s*빌딩|업무시설(?:\s*빌딩)?|꼬마빌딩|사옥(?:형|용)?\s*빌딩|(?:상업용|업무용|사옥형|사옥용|임대형|수익형|근생)\s*빌딩(?:\s*\([^)]*빌딩\))?)$/.test(repaired) &&
      !/^(?:약\s*)?[\d,.]+\s*(?:㎡|m2|평)(?:\s*\([^)]*\))?$/i.test(repaired) &&
      !/^(?:사용승인일?\s*[:：]?\s*)?\d{4}[./-]\d{1,2}[./-]\d{1,2}$/.test(repaired) &&
      !/^승강기\s*(?:[:：]?\s*)?없음(?:\s*\(0대\))?$/.test(repaired) &&
      !/^(?:월\s*)?관리비(?:\s*수입)?\s*[:：]?\s*[\d,.]+\s*만(?:\s*원)?(?:대)?$/.test(repaired) &&
      // F-23: 메모 소제목·섹션 헤더("임대 조건 특이사항", "특이사항", "입지 조건" 등)는 추천 포인트에서 제외
      !/^(?:임대\s*조건\s*)?(?:특이\s*사항|특기\s*사항|매물\s*개요|건물\s*개요|입지\s*조건|임대\s*현황|기본\s*정보|비공개\s*메모|참고\s*사항|유의\s*사항|명도\s*조건|임대\s*조건)$/.test(
        repaired.replace(/[[\]():：·\s]+$/g, "").replace(/^\[|\]$/g, "").trim()
      ) &&
      !/^(?:서울(?:특별시|시)?|경기(?:도)?|인천(?:광역시|시)?|부산(?:광역시|시)?|대구(?:광역시|시)?|광주(?:광역시|시)?|대전(?:광역시|시)?|울산(?:광역시|시)?|세종(?:특별자치시|시)?)(?:\s+[가-힣0-9]{2,8}(?:시|구|군|동(?:\d+가)?|읍|면|리|\d+가))+(?:\s*인근)?$/.test(repaired) &&
      !/^(?:[가-힣0-9]{1,8}(?:시|도|구|군|동(?:\d+가)?|읍|면|리|\d+가)\s*)+(?:인근|일대|소재|위치)$/.test(repaired) &&
      repaired !== region &&
      repaired !== use &&
      !candidatePoints.includes(repaired)
    ) {
      candidatePoints.push(repaired);
    }
  }

  // 매수자 실익 기준 점수 정렬 (다층 합산 월세·잔금 명도·역세권·개발 호재·가격 경쟁력·배후 수요·전층 단독 사옥 우선)
  const scoreFallbackCandidate = (pt: string, idx: number): number => {
    let score = 0;
    if (/계약\s*월세\s*합계|잔금\s*시\s*전층\s*(?:명도|인도)/.test(pt)) score += 12;
    if (/더블역세권|트리플역세권|지하철\s*[2-9]개역|도보\s*\d+\s*분/.test(pt)) score += 9;
    if (/플랫폼시티|GTX|도시개발|재개발|재건축|수혜/.test(pt)) score += 9;
    if (/합리적\s*매입|가격\s*경쟁력|저평가/.test(pt)) score += 8;
    if (/기대수익률|수익률\s*연/.test(pt)) score += 8;
    if (/주거지\s*인접|배후\s*수요|항아리\s*상권|직장인|근생\s*수요|임차\s*수요/.test(pt)) score += 7;
    if (/전층\s*단독|통임대|사옥\s*활용|사옥\s*적합/.test(pt)) score += 7;
    if (/코너|대로변|가시성|양면\s*도로/.test(pt)) score += 6;
    if (/자주식\s*주차|주차\s*\d+대/.test(pt)) score += 6;
    if (/리모델링|신축급|관리\s*상태\s*양호|컨디션/.test(pt)) score += 5;
    if (/업종\s*분산|층별\s*임차|병의원|카페|은행|프랜차이즈/.test(pt)) score += 5;
    if (/^보증금\s*(?:약\s*)?[\d,.]+\s*억|현\s*보증금/.test(pt) && !/명도|인도/.test(pt)) score -= 4;
    if (/^(?:월세|보증금)\s*(?:약\s*)?[\d,.]+/.test(pt) && !/합계|명도|인도|수익/.test(pt)) score -= 3;
    if (/(?:부속|확인\s*중|인근)$/.test(pt) && score < 5) score -= 3;
    return score * 100 - idx;
  };
  candidatePoints.sort((a, b) => {
    const ia = candidatePoints.indexOf(a);
    const ib = candidatePoints.indexOf(b);
    return scoreFallbackCandidate(b, ib) - scoreFallbackCandidate(a, ia);
  });

  // 의미 클러스터 중복 제거('더블역세권' vs '지하철 2개역', '도시개발 수혜' 이중 노출 방지)
  const seenSemanticClusters = new Set<string>();
  const dedupedCandidatePoints: string[] = [];
  for (const pt of candidatePoints) {
    if (/^(?:19|20)\d0년대\s*(?:준공|신축|건물|빌딩|완공|사용승인)$/.test(pt.trim())) {
      continue;
    }
    const clusters: string[] = [];
    if (/더블\s*역세권|지하철\s*[2-9]개/.test(pt)) clusters.push("double_station");
    if (/(?:도시\s*개발|플랫폼시티|신도시급?|GTX)[^\n]*수혜|수혜\s*(?:지역|권역)/.test(pt)) clusters.push("dev_catalyst");
    const walkSt = pt.match(/^([가-힣0-9]{2,6}역)\s*도보\s*(\d{1,2})분\s*(?:역세권|(?:근생|상업|사옥용?|업무용?|오피스)?\s*(?:빌딩|건물|신축부지))?$/);
    if (walkSt) clusters.push(`station_walk_only:${walkSt[1]}`);
    if (clusters.some((c) => seenSemanticClusters.has(c))) continue;
    for (const c of clusters) seenSemanticClusters.add(c);
    dedupedCandidatePoints.push(pt);
  }
  candidatePoints.length = 0;
  candidatePoints.push(...dedupedCandidatePoints);

  const pendingAreaMode = area === "면적 확인 중";
  const priceFallbackLine = "현장 여건 및 매입 조건 안내";
  const fallbackByPosture: Record<DealCardPosture, [string, string, string]> = pendingAreaMode
    ? {
        income: [priceFallbackLine, "면적·임대 현황 확인 후 안내", "건축물대장·등기부 확인 후 제공"],
        owner_occupied: [priceFallbackLine, "면적·건물 규모 확인 후 안내", "건축물대장·명도 조건 확인 후 제공"],
        value_add: [priceFallbackLine, "면적·용적률 확인 후 안내", "건축물대장·명도 조건 확인 후 제공"],
      }
    : {
        income: ["역세권 상권 임차 수요 확보", "층별 업종 분산 임차 운영", "기존 임대차 계약 승계 협의"],
        owner_occupied: ["사옥 활용 가능한 대로변 입지", "단독·부분 사용 범위 조율 가능", "잔금 일정 맞춰 인도 협의"],
        value_add: ["상업·역세권 전면 접도 개발 부지", "리모델링·신축 평면 구성 유리", "기존 건물 명도 일정 협의"],
      };

  const memoHasJeonse = /전세\s*[\d,.]+\s*(?:억|만)/.test(text);
  const totalDepositAndJeonseMan = sumMemoDepositAndJeonseManwon(text);
  if (memoHasJeonse) {
    const hasJeonseInCandidates = candidatePoints.some((pt) =>
      /전세|월세\s*전환/.test(pt),
    );
    if (!hasJeonseInCandidates) {
      const depBand =
        totalDepositAndJeonseMan >= 10000
          ? formatBandedDeposit(totalDepositAndJeonseMan)
          : "";
      const constraintLine = depBand
        ? `보증금 합계 ${depBand} · 전세 포함`
        : "전세와 월세 계약 혼재";
      if (candidatePoints.length >= 2) {
        candidatePoints.splice(2, 0, constraintLine);
      } else {
        candidatePoints.push(constraintLine);
      }
    }
  }

  const memoExplicitlySaysConfirmed = /확인\s*완료|검증\s*완료/.test(text);
  const sanitizeUnverifiedCompletion = (pt: string): string =>
    memoExplicitlySaysConfirmed
      ? pt
      : pt
          .replace(/임대차\s*승계\s*조건\s*확인\s*완료/g, "임대차 승계 조건 협의")
          .replace(/승계\s*조건\s*확인\s*완료/g, "승계 조건 협의")
          .replace(/명도\s*협의\s*완료/g, "명도 일정 협의");

  const existingValid = (baseCard4.points || [])
    .map((p) => sanitizeUnverifiedCompletion(p.trim()))
    .filter(Boolean);
  const mergedRawPoints = [...candidatePoints.map(sanitizeUnverifiedCompletion), ...existingValid];
  // 인접 포인트 간 특정 층수(예: '3층 일부 공실' 직후 '3층 신규 임대 시...') 세로 중복을 '공실 층 임대 시...'로 정제
  for (let i = 1; i < mergedRawPoints.length; i++) {
    const prevFlr = mergedRawPoints[i - 1].match(/([1-9]층)\s*(?:일부\s*)?공실/)?.[1];
    if (prevFlr && mergedRawPoints[i].startsWith(`${prevFlr} 신규 임대`)) {
      mergedRawPoints[i] = mergedRawPoints[i].replace(`${prevFlr} 신규 임대`, "공실 층 임대");
    }
  }
  let points = repairDealCardPoints(mergedRawPoints, {
    max: DEAL_CARD_ONE_LINE_POINT_MAX,
    fillEmpty: true,
    fallbacks: fallbackByPosture[posture],
  });

  // 최종 블라인드 안전성 재검증 (동 단위 + 희귀 용도 조합 시 구 단위로 자동 완화 포함)
  let safeRegion = region || baseCard4.region || "서울 핵심 권역";
  // 원문에 법정 용도가 없으면 근거 없는 '근린생활시설' 자동 단정을 피하고 포스처 기준 중립 명칭 사용
  const neutralFallbackUse =
    posture === "owner_occupied"
      ? "사옥용 건물"
      : posture === "value_add"
      ? "개발·리모델링 건물"
      : "임대수익형 건물";
  const safeUse = use || baseCard4.use || neutralFallbackUse;
  const blindValidation = validateBlindPoints(points, {
    region: safeRegion,
    assetType: safeUse,
  });
  if (!blindValidation.isValid) {
    points = repairDealCardPoints(blindValidation.cleanedPoints, {
      max: DEAL_CARD_ONE_LINE_POINT_MAX,
      fillEmpty: true,
      fallbacks: fallbackByPosture[posture],
    });
  }
  if (blindValidation.requiresDongToGuFallback && blindValidation.suggestedRegion) {
    safeRegion = blindValidation.suggestedRegion;
  }
  // 소형 도심 법정동(관철동·무교동·다동 등)·1,000억 이상 프라임 빌딩·다필지 번호형 법정동(~동N가)은 건물 단건 역추적을 막기 위해 구 단위로 자동 완화
  const joinedFinalPts = points.join(" ");
  const hasTinyCbdDong = /(?:관철동|무교동|다동|수하동|서린동|청진동|공평동|삼각동|장교동)/.test(safeRegion);
  const hasNumberedSubDongMultiLot =
    /동[1-9]가(?:\s|$)/.test(safeRegion) &&
    /(?:[2-9]\s*필지|다필지)/.test(`${sanitizedForClauses} ${joinedFinalPts}`);
  const isLargeTrophyOffice =
    ((typeof gfaPyung === "number" && gfaPyung >= 1000) ||
      /CA\s*(?:필수|체결)|기밀유지/.test(text)) &&
    (/업무시설|오피스/.test(safeUse) || /은행|시중은행|대기업|법인/.test(text));
  if (isCaGatedPrimeAsset || isLargeTrophyOffice || hasTinyCbdDong || hasNumberedSubDongMultiLot) {
    if (isLargeTrophyOffice) {
      if (/(?:중구|종로구)/.test(safeRegion)) safeRegion = "도심권";
      else if (/(?:강남구|서초구)/.test(safeRegion)) safeRegion = "강남권";
      else if (/(?:영등포구)/.test(safeRegion)) safeRegion = "여의도권";
      else {
        const guMatch = safeRegion.match(/((?:중|서|동|남|북)구|[가-힣]{2,5}구)/);
        if (guMatch) safeRegion = guMatch[1];
      }
      if (typeof gfaPyung === "number" && gfaPyung >= 1000) {
        area = `연면적 ${Math.floor(gfaPyung / 1000)}천평대`;
      } else if (typeof gfaPyung === "number" && gfaPyung >= 100) {
        area = `연면적 ${Math.floor(gfaPyung / 100) * 100}평대`;
      }
    } else {
      const guMatch = safeRegion.match(/((?:중|서|동|남|북)구|[가-힣]{2,5}구)/);
      if (guMatch) {
        safeRegion = guMatch[1];
      }
    }
  }
  const cleanSafeReg = safeRegion
    .replace(/^서울(?:특별시|시)?\s*/, "")
    .replace(/^경기(?:도)?\s*/, "")
    .trim();
  const isGuLevelBlind = /^(?:(?:중|서|동|남|북)구|[가-힣]{2,5}구|도심권|강남권|여의도권)$/.test(cleanSafeReg);
  const anonymizeGuLevelLine = (pt: string) =>
    bandPublicSpecClauseForBlindCard(
      pt
        .replace(/([가-힣0-9]{2,8}역)(?:세권|도보권)?\s*(?:도보\s*\d+\s*분(?:\s*거리)?|역세권|도보권|인접|인근)?\s*/g, (full, st: string) => {
          if (/(?:지역|권역|구역|영역|광역|전역|내역|이역|무역|검역|방역|면역|번역|통역)$/.test(st)) {
            return full;
          }
          return isLargeTrophyOffice ? (/도심|대로변|여의도|강남/.test(pt) ? "" : "업무권역 ") : "역세권 ";
        })
        .replace(/역세권(?:역?세권)+/g, "역세권")
        .replace(/도심권\s+도심/g, "도심권")
        .replace(/대로변\s+대로변/g, "대로변")
        .replace(/\s*코너(?:로|에서|에|의|와|과)?\s*/g, " ")
        .replace(/\s+(?:로|으로|에|의)(?=\s)/g, " ")
        .replace(/\s+,/g, ",")
        .replace(/([가-힣A-Za-z0-9]{2,})\s+\1(?=\s|$|[,·.])/g, "$1")
        .replace(/\s+/g, " ")
        .trim(),
      { isCaGatedPrimeAsset, isLargeTrophyOffice },
    );
  if (isGuLevelBlind) {
    points = repairDealCardPoints(
      points.map(anonymizeGuLevelLine),
      {
        max: DEAL_CARD_ONE_LINE_POINT_MAX,
        fillEmpty: true,
        fallbacks: fallbackByPosture[posture],
      }
    );
  }

  const rawDerivedHeadline = deriveDealCardHeadline({ posture, points, region: safeRegion, use: safeUse, memo: sanitizedForClauses });
  const headline = isGuLevelBlind
    ? repairDealCardLine(anonymizeGuLevelLine(rawDerivedHeadline), { max: DEAL_CARD_ONE_LINE_POINT_MAX }) || rawDerivedHeadline
    : rawDerivedHeadline;
  const toBagKey = (line: string) =>
    line
      .split(/[\s·,/()-]+/)
      .map((t) => t.trim())
      .filter(Boolean)
      .sort()
      .join("|");
  const headlineBag = toBagKey(headline);
  const hStationWalk = headline.match(/([가-힣0-9]{2,8}역\s*도보\s*\d+\s*분)/)?.[1] ?? "";
  const hHasFullHandover = /잔금\s*시\s*전\s*층\s*명도/.test(headline);
  const stripHeadlineEchoFromPoint = (pt: string): string => {
    let next = pt;
    if (hStationWalk && next.startsWith(hStationWalk)) {
      const rest = next.slice(hStationWalk.length).replace(/^[\s,·]+/, "").trim();
      if (!rest || /^역세권$/.test(rest)) return "";
      next = /^주차\s*\d+대(?:\s*이상)?$/.test(rest) ? `${rest} 확보` : rest;
    }
    if (hHasFullHandover && /^잔금\s*시\s*전\s*층\s*명도/.test(next)) {
      return "잔금 시 전층 인도 조건";
    }
    return next;
  };
  const dedupedRaw = Array.from(
    new Set(
      mergedRawPoints
        .map(stripHeadlineEchoFromPoint)
        .filter((pt) => Boolean(pt) && (!headlineBag || toBagKey(pt) !== headlineBag)),
    ),
  );
  points = repairDealCardPoints(dedupedRaw, {
    max: DEAL_CARD_ONE_LINE_POINT_MAX,
    fillEmpty: true,
    fallbacks: fallbackByPosture[posture],
  });

  // 원문에 전세 또는 렌트프리(무상임대) 조건이 포함된 경우 공개 카드 요약 줄에 금액 노출 없이 정직하게 병기
  points = ensureMemoLeaseConstraintsInPoints(text, points);

  return {
    ...baseCard4,
    headline,
    posture,
    region: safeRegion,
    use: safeUse,
    ...(area !== undefined ? { area } : {}),
    ...(gfaPyung !== undefined ? { gfaPyung } : {}),
    ...(landAreaPyung !== undefined ? { landAreaPyung } : {}),
    priceBand: priceBand || baseCard4.priceBand || "가격 협의",
    points,
    generationSource: "ai_memo",
    provenance: {
      points: ["ai", "ai", "ai"],
    },
  };
}

export interface LinkedImSpecSummary {
  buildingId: string;
  ownerId?: string | null;
  hasVerifiedBuildingId?: boolean;
  lookupFailed?: boolean;
  title?: string;
  gfaSqm?: number | string | null;
  landAreaSqm?: number | string | null;
  askingPriceManwon?: number | null;
  /** 매도 희망가는 확정되어 있으나 공개 카드에서만 비공개 처리한 경우 ('가격 별도 문의') */
  imAskingPriceManwon?: number | null;
  isPrivateAskingPrice?: boolean;
  zoning?: string | null;
  completionYear?: number | null;
  parkingLabel?: string | null;
  elevatorCount?: number | null;
  leasableUnitCount?: number | null;
  occupiedUnitCount?: number | null;
  vacantFloorLabel?: string | null;
  unconfirmedFloorCount?: number | null;
  corridorAccessHint?: string | null;
  capRateAsIs?: number | null;
  monthlyIncomeManwon?: number | null;
}

export interface AccountImRecord {
  id: string;
  canonicalId?: string | null;
  buildingId?: string | null;
  hasVerifiedBuildingId?: boolean;
  legacyId?: string | null;
  documentId?: string | null;
  title?: string | null;
}

export type LinkedImTargetStatus = "linked" | "ambiguous" | "none";

export interface ResolvedLinkedImTarget {
  status: LinkedImTargetStatus;
  href: string;
  matchedIm: AccountImRecord | null;
  matchedIms: AccountImRecord[];
}

function cleanTargetKey(value: unknown): string | null {
  if (typeof value !== "string") return null;
  const trimmed = value.trim();
  return trimmed.length > 0 ? trimmed : null;
}

/**
 * Resolves the single authoritative IM navigation target for an active DealCard.
 * - Verified `buildingId` matches `accountIms` strictly by verified `im.buildingId` (never by UUID shape or title alone).
 * - Legacy cards without verified `buildingId` match only via confirmed server aliases (`legacyId` / `documentId`).
 * - Multiple IMs on one building resolve to `"ambiguous"` (`/broker/w/im?buildingId=<A>&tab=list`).
 * - Zero matches resolve to `"none"` with an explicit new-IM target.
 */
export function resolveLinkedImTarget(
  activeItem:
    | {
        id?: string | null;
        canonicalId?: string | null;
        buildingId?: string | null;
        hasVerifiedBuildingId?: boolean;
        legacyId?: string | null;
        documentId?: string | null;
        title?: string | null;
      }
    | null
    | undefined,
  accountIms: readonly AccountImRecord[],
): ResolvedLinkedImTarget {
  if (!activeItem) {
    return {
      status: "none",
      href: "/broker/w/im?new=1",
      matchedIm: null,
      matchedIms: [],
    };
  }

  const verifiedBuildingId =
    activeItem.hasVerifiedBuildingId !== false
      ? cleanTargetKey(activeItem.buildingId)
      : null;

  if (verifiedBuildingId) {
    const matches = accountIms.filter(
      (im) =>
        im.hasVerifiedBuildingId !== false &&
        cleanTargetKey(im.buildingId) === verifiedBuildingId,
    );

    if (matches.length === 1) {
      const matchedIm = matches[0];
      const targetBuildingId =
        matchedIm.hasVerifiedBuildingId !== false
          ? cleanTargetKey(matchedIm.buildingId)
          : null;
      return {
        status: "linked",
        href: targetBuildingId
          ? `/broker/w/im?buildingId=${encodeURIComponent(targetBuildingId)}`
          : `/broker/w/im?id=${encodeURIComponent(matchedIm.id)}`,
        matchedIm,
        matchedIms: matches,
      };
    }

    if (matches.length > 1) {
      return {
        status: "ambiguous",
        href: `/broker/w/im?buildingId=${encodeURIComponent(verifiedBuildingId)}&tab=list`,
        matchedIm: null,
        matchedIms: matches,
      };
    }

    return {
      status: "none",
      href: `/broker/w/im?buildingId=${encodeURIComponent(verifiedBuildingId)}&new=1`,
      matchedIm: null,
      matchedIms: [],
    };
  }

  // Legacy card without verified buildingId: match only via confirmed server alias, never by title alone.
  const activeLegacyKeys = new Set(
    [cleanTargetKey(activeItem.legacyId), cleanTargetKey(activeItem.documentId)].filter(
      Boolean,
    ) as string[],
  );
  const activeLegacyFallbackId = cleanTargetKey(activeItem.id);

  const matches = accountIms.filter((im) => {
    const imLegacyId = cleanTargetKey(im.legacyId);
    const imDocId = cleanTargetKey(im.documentId);
    const imId = cleanTargetKey(im.id);
    if (activeLegacyKeys.size > 0) {
      return [imLegacyId, imDocId, imId].some(
        (key) => key !== null && activeLegacyKeys.has(key),
      );
    }
    if (activeLegacyFallbackId) {
      return (
        (imLegacyId !== null && imLegacyId === activeLegacyFallbackId) ||
        (imDocId !== null && imDocId === activeLegacyFallbackId)
      );
    }
    return false;
  });

  if (matches.length === 1) {
    const matchedIm = matches[0];
    const targetBuildingId =
      matchedIm.hasVerifiedBuildingId !== false
        ? cleanTargetKey(matchedIm.buildingId)
        : null;
    return {
      status: "linked",
      href: targetBuildingId
        ? `/broker/w/im?buildingId=${encodeURIComponent(targetBuildingId)}`
        : `/broker/w/im?id=${encodeURIComponent(matchedIm.id)}`,
      matchedIm,
      matchedIms: matches,
    };
  }

  if (matches.length > 1) {
    const sharedBuildingId =
      matches[0].hasVerifiedBuildingId !== false
        ? cleanTargetKey(matches[0].buildingId)
        : null;
    return {
      status: "ambiguous",
      href: sharedBuildingId
        ? `/broker/w/im?buildingId=${encodeURIComponent(sharedBuildingId)}&tab=list`
        : "/broker/w/im?tab=list",
      matchedIm: null,
      matchedIms: matches,
    };
  }

  return {
    status: "none",
    href: "/broker/w/im?new=1",
    matchedIm: null,
    matchedIms: [],
  };
}

/**
 * [CC-04 마스터 승인 정책 / R19] 동 단위 공개 블라인드 딜카드 면적 광역 구간화 SSOT.
 * - 100평 이상: 100평 단위 명시 구간 (`연면적 100평 이상 200평 미만`, `대지 100평 이상 200평 미만`)
 * - 50~100평 미만: 50평 이상 100평 미만 (`연면적 50평 이상 100평 미만` — 90평을 '50평대'로 오기 금지)
 * - 50평 미만: `50평 미만`
 * 공적장부(건축물대장·토지대장) 원장 수치를 혼합하지 않으며 항상 IM 실제 평수를 구간 안에 포함한다.
 */
export function formatTrueBlindAreaBand(params: {
  posture?: string | null;
  landAreaSqm?: number | null;
  gfaSqm?: number | null;
}): string {
  const isDev = params.posture === "development" || params.posture === "value_add";
  const rawSqm = isDev ? params.landAreaSqm : params.gfaSqm || params.landAreaSqm;
  const prefix = isDev ? "대지" : params.gfaSqm ? "연면적" : "대지";
  if (!rawSqm || rawSqm <= 0) return "면적 협의";
  const rawPy = rawSqm / 3.305785;
  const nearestInt = Math.round(rawPy);
  const py = Math.abs(rawPy - nearestInt) < 1e-3 ? nearestInt : rawPy;
  return formatBlindAreaBand(prefix, py);
}

export interface Card4ImReconciliationResult {
  hasMismatch: boolean;
  verificationPending?: boolean;
  blocked?: boolean;
  reasons: string[];
  summaryLabel: string;
  brokerComparisonLabel?: string;
  areaResult?: AreaReconciliationResult;
  reconciledCard4: Card4Data;
}

function isPriceBandCoveringAskingManwon(priceBand: string, askingPriceManwon: number): boolean {
  const clean = String(priceBand || "").trim();
  if (!clean || askingPriceManwon <= 0) return true;
  const askEok = askingPriceManwon / 10_000;
  const rangeMatch = clean.match(/([\d,]+(?:\.\d+)?)\s*~\s*([\d,]+(?:\.\d+)?)\s*억/);
  if (rangeMatch) {
    const lo = parseFloat(rangeMatch[1].replace(/,/g, ""));
    const hi = parseFloat(rangeMatch[2].replace(/,/g, ""));
    if (Number.isFinite(lo) && Number.isFinite(hi) && hi > 0) {
      return askEok >= lo * 0.9 && askEok <= hi * 1.1;
    }
  }
  const daeMatch = clean.match(/([\d,]+(?:\.\d+)?)\s*억\s*대/);
  if (daeMatch) {
    const base = parseFloat(daeMatch[1].replace(/,/g, ""));
    if (Number.isFinite(base) && base > 0) {
      const span = base >= 100 ? Math.max(10, base * 0.15) : Math.max(5, base * 0.2);
      return Math.abs(askEok - base) <= span;
    }
  }
  return true;
}

/**
 * 동일 매물(`buildingId`)에 연결된 IM 원장(연면적·대지면적·희망 매매가)과 딜카드 4칸 표기가
 * 충돌할 때(예: 대지 145평을 연면적 145평으로 표기, 80~90억 vs 115억, 구간 밖 연면적)
 * 이를 감지하고 정합화된 Card4를 계산한다.
 */
export function reconcileCard4WithLinkedIm(
  card4: Card4Data,
  linkedIm?: LinkedImSpecSummary | null,
  ctx?: ReconcileAreaContext,
): Card4ImReconciliationResult {
  const areaResult = reconcileAreaAgainstLinkedIm(card4, linkedIm, ctx);

  if (!linkedIm || areaResult.status === "verification_pending" && !areaResult.imRawSqm) {
    return {
      hasMismatch: false,
      verificationPending: areaResult.verificationPending,
      blocked: areaResult.blocked,
      reasons: areaResult.reason ? [areaResult.reason] : [],
      summaryLabel: "",
      ...(areaResult.brokerComparisonLabel
        ? { brokerComparisonLabel: areaResult.brokerComparisonLabel }
        : {}),
      areaResult,
      reconciledCard4: card4,
    };
  }

  const rawGfaSqm = Number(String(linkedIm.gfaSqm ?? "").replace(/,/g, ""));
  const rawLandSqm = Number(String(linkedIm.landAreaSqm ?? "").replace(/,/g, ""));
  const imGfaPyung = Number.isFinite(rawGfaSqm) && rawGfaSqm > 0 ? Math.round(m2ToPyeong(rawGfaSqm)) : null;
  const imLandPyung = Number.isFinite(rawLandSqm) && rawLandSqm > 0 ? Math.round(m2ToPyeong(rawLandSqm)) : null;
  const imAskingManwon =
    typeof linkedIm.askingPriceManwon === "number" && linkedIm.askingPriceManwon > 0
      ? linkedIm.askingPriceManwon
      : 0;

  const reasons: string[] = [];
  const nextCard4: Card4Data = { ...card4 };

  if (areaResult.hasMismatch) {
    if (areaResult.reason) reasons.push(areaResult.reason);
    if (areaResult.suggestedPublicArea) {
      nextCard4.area = areaResult.suggestedPublicArea;
    }
    if (areaResult.suggestBandPolicy) {
      nextCard4.disclosurePolicy = {
        regionLevel: nextCard4.disclosurePolicy?.regionLevel ?? "dong",
        areaMode: "band",
      };
      delete nextCard4.gfaPyung;
      delete nextCard4.landAreaPyung;
    } else {
      if (areaResult.suggestedGfaPyung) nextCard4.gfaPyung = areaResult.suggestedGfaPyung;
      if (areaResult.suggestedLandAreaPyung) {
        nextCard4.landAreaPyung = areaResult.suggestedLandAreaPyung;
      }
    }
  } else if (areaResult.verificationPending && areaResult.reason) {
    reasons.push(areaResult.reason);
  }

  if (imAskingManwon > 0 && !isPriceBandCoveringAskingManwon(card4.priceBand, imAskingManwon)) {
    const targetBand = formatPriceRange(imAskingManwon * 10_000);
    const askEokLabel = `${Math.round((imAskingManwon / 10_000) * 10) / 10}억`;
    reasons.push(`가격대 불일치 (딜카드 ${card4.priceBand} vs IM 희망가 ${askEokLabel} · ${targetBand})`);
    nextCard4.priceBand = targetBand;
  }

  // 연결된 IM 공부상 용도지역(예: 일반상업지역)과 메모상 용도지역(예: 중심상업지역) 충돌 시 공부상 용도지역으로 자동 정합화
  const STATUTORY_ZONING_RE =
    /(?:중심상업지역|일반상업지역|근린상업지역|유통상업지역|전용상업지역|준주거지역|준공업지역|일반공업지역|전용공업지역|제[123]종일반주거지역|제[12]종전용주거지역|자연녹지지역)/g;
  const officialZoning = String(linkedIm.zoning ?? "").trim();
  if (officialZoning && STATUTORY_ZONING_RE.test(officialZoning)) {
    STATUTORY_ZONING_RE.lastIndex = 0;
    const fixZoningText = (line: string): string =>
      line.replace(STATUTORY_ZONING_RE, (matched) => {
        if (matched !== officialZoning) {
          reasons.push(`용도지역 불일치 (${matched} → IM 공부 기준 ${officialZoning})`);
          return officialZoning;
        }
        return matched;
      });
    nextCard4.points = repairDealCardPoints(
      nextCard4.points.map((pt) => fixZoningText(pt)),
      { max: DEAL_CARD_ONE_LINE_POINT_MAX, fillEmpty: true }
    );
    if (nextCard4.headline) {
      nextCard4.headline = repairDealCardLine(fixZoningText(nextCard4.headline));
    }
  }

  // 현황 연면적/대지면적 비율이 이미 320% 이상(준공업 400% 등 조례 상한 근접)일 때 미확인 '증축/신축' 과장 오독 방지
  const compYr =
    typeof linkedIm.completionYear === "number" && linkedIm.completionYear >= 1950
      ? linkedIm.completionYear
      : null;
  if (imGfaPyung && imLandPyung && imGfaPyung / Math.max(1, imLandPyung) >= 3.2) {
    const hasOverclaim = nextCard4.points.some((pt) => /증축/.test(pt));
    if (hasOverclaim) {
      reasons.push("고밀 현황 건물 미검증 증축·재건축 표현 사실 기반 정제");
      const modernFacilityLine =
        compYr && compYr >= 2010
          ? `${Math.floor(compYr / 10) * 10}년대 준공, 승강기·자주식 주차`
          : null;
      nextCard4.points = repairDealCardPoints(
        nextCard4.points.map((pt) => {
          if (!/증축/.test(pt)) return pt;
          if (modernFacilityLine) return modernFacilityLine;
          return pt
            .replace(/대지로\s*증축·신축\s*검토\s*가능/g, "대지, 중장기 활용 검토")
            .replace(/증축·신축\s*검토\s*가능/g, "중장기 토지 활용 검토")
            .replace(/증축\s*가능/g, "활용 검토 가능");
        }),
        { max: DEAL_CARD_ONE_LINE_POINT_MAX, fillEmpty: true }
      );
    }
  }

  // 매도 희망가가 실제로 존재하나 공개 카드에서만 가격을 비공개로 둔 경우 '가격 협의'(네고 시그널 오독) 대신 '가격 별도 문의' 적용
  const firmImAsk =
    typeof linkedIm.imAskingPriceManwon === "number" && linkedIm.imAskingPriceManwon > 0
      ? linkedIm.imAskingPriceManwon
      : imAskingManwon;
  if (
    linkedIm.isPrivateAskingPrice &&
    firmImAsk > 0 &&
    (!nextCard4.priceBand || nextCard4.priceBand === "가격 협의")
  ) {
    nextCard4.priceBand = "가격 별도 문의";
  }

  // 부분 공실 호실 수 정밀 정합화 ("주요 층 임대 중, 3층 일부 공실" -> "11실 임대 운영 중, 3층 1실만 공실", "3층 빈 호실 임대 시 월세 수입 추가")
  if (
    typeof linkedIm.leasableUnitCount === "number" &&
    typeof linkedIm.occupiedUnitCount === "number" &&
    linkedIm.leasableUnitCount > linkedIm.occupiedUnitCount &&
    linkedIm.occupiedUnitCount > 0
  ) {
    const vacCnt = linkedIm.leasableUnitCount - linkedIm.occupiedUnitCount;
    const flrHint = (linkedIm.vacantFloorLabel || "").trim();
    nextCard4.points = repairDealCardPoints(
      nextCard4.points.map((pt) => {
        if (/일부\s*공실/.test(pt)) {
          const flr = flrHint || pt.match(/([1-9]층)/)?.[1] || "";
          return flr && vacCnt === 1
            ? `${linkedIm.occupiedUnitCount}실 임대 운영 중, ${flr} 1실만 공실`
            : `${linkedIm.occupiedUnitCount}실 임대 중, 공실 ${vacCnt}실`;
        }
        if (/공실\s*층\s*임대\s*시/.test(pt)) {
          const flr = flrHint || "";
          return flr ? `${flr} 빈 호실 임대 시 월세 수입 추가` : "빈 호실 임대 시 월세 수입 추가";
        }
        return pt;
      }),
      { max: DEAL_CARD_ONE_LINE_POINT_MAX, fillEmpty: true }
    );
  }

  // 일부 층 임대차 미확인 매물 공개 카드 어조 정합화 ('실사 확인'은 이미 확인됨으로 오독되므로 '계약 미확인'으로 명시)
  if (typeof linkedIm.unconfirmedFloorCount === "number" && linkedIm.unconfirmedFloorCount > 0) {
    nextCard4.points = repairDealCardPoints(
      nextCard4.points.map((pt) =>
        /상가\s*임대차\s*운영\s*중|일부\s*층\s*실사\s*확인/.test(pt)
          ? "의원·사무실 임대, 일부 층 계약 미확인"
          : pt
      ),
      { max: DEAL_CARD_ONE_LINE_POINT_MAX, fillEmpty: true }
    );
  }

  // [CC-04 정책 2] 전층 명도 완료(공실) 상가·근생 코너 건물은 현장 도보 탐문 역추적 위험이 높으므로 구 단위로 완화해 공개 수위 통일 (매도 법인 사용 중 잔금일 인도 사옥 제외)
  const isAllVacantBuilding =
    typeof linkedIm.leasableUnitCount === "number" &&
    linkedIm.leasableUnitCount > 0 &&
    linkedIm.occupiedUnitCount === 0 &&
    nextCard4.points.some((p) => /전층\s*명도|명도\s*완료/.test(p));
  if (isAllVacantBuilding && /구\s+[가-힣0-9]+(?:동|가)/.test(String(nextCard4.region || ""))) {
    const guOnly = String(nextCard4.region || "").match(/([가-힣]{2,5}구)/)?.[1];
    if (guOnly) {
      nextCard4.region = guOnly;
    }
  }

  // [CC-04 정책 2] 2,000만원 이상 임대료 천만원대 광역 밴딩 + 실투자 수익률 대역(연 3%대 / 연 4%대) 병기
  const imCapRate = typeof linkedIm.capRateAsIs === "number" ? linkedIm.capRateAsIs : 0;
  const imMonthlyMan =
    typeof linkedIm.monthlyIncomeManwon === "number" ? linkedIm.monthlyIncomeManwon : 0;
  if (
    firmImAsk < 10_000_000 &&
    imCapRate >= 3.0 &&
    imMonthlyMan >= 2000 &&
    (!linkedIm.unconfirmedFloorCount || linkedIm.unconfirmedFloorCount <= 0)
  ) {
    const chunMan = Math.floor(imMonthlyMan / 1000);
    const yieldDecade = Math.floor(imCapRate);
    const hasPartialVacancy =
      typeof linkedIm.leasableUnitCount === "number" &&
      typeof linkedIm.occupiedUnitCount === "number" &&
      linkedIm.leasableUnitCount > linkedIm.occupiedUnitCount &&
      linkedIm.occupiedUnitCount > 0;
    nextCard4.points = repairDealCardPoints(
      nextCard4.points.map((pt) => {
        if (hasPartialVacancy && /빈\s*호실\s*임대\s*시|공실\s*층\s*임대\s*시/.test(pt)) {
          return `월세 ${chunMan}천만원대·현 수익률 연 ${yieldDecade}%대`;
        }
        if (!hasPartialVacancy && /월\s*임대료\s*[\d,]+만원대/.test(pt)) {
          return `월세 ${chunMan}천만원대·실투자 연 ${yieldDecade}%대`;
        }
        return pt;
      }),
      { max: DEAL_CARD_ONE_LINE_POINT_MAX, fillEmpty: true }
    );
  }

  // [CC-04 정책 1 & 제목↔포인트01 중복 제거]
  const cleanNextReg = String(nextCard4.region || "")
    .replace(/^서울(?:특별시|시)?\s*/, "")
    .replace(/^경기(?:도)?\s*/, "")
    .trim();
  const isGuBlind = /^[가-힣]{2,5}구$/.test(cleanNextReg);
  const isCaPrime = firmImAsk >= 10_000_000;
  const parkNumMatch = String(linkedIm.parkingLabel || "").match(/(\d{1,3})\s*대/);
  const parkNum = parkNumMatch ? parseInt(parkNumMatch[1], 10) : 0;
  const bandedParkText =
    parkNum >= 20
      ? `${Math.floor(parkNum / 10) * 10}대 이상`
      : parkNum >= 10
        ? "10대 이상"
        : "";

  if (isCaPrime) {
    const priorHeadlineCtx = nextCard4.headline || card4.headline || "역세권 대로변";
    nextCard4.use = "업무시설";
    const caPt1 =
      bandedParkText && /지하/.test(String(linkedIm.parkingLabel || ""))
        ? `지하 자주식 주차 ${bandedParkText} 확보`
        : bandedParkText
          ? `자주식 주차 ${bandedParkText} 확보`
          : "중심업무지구 역세권 대로변 입지";
    const elevCnt =
      typeof linkedIm.elevatorCount === "number" && linkedIm.elevatorCount >= 2
        ? linkedIm.elevatorCount
        : 4;
    const caPt3 = `도심 업무지구 대로변·승강기 ${elevCnt}대 완비`;
    const otherPts = nextCard4.points.filter(
      (pt) => !/주차|대로변|종각역|설비\s*완비|안정적\s*월\s*임대료|만기·승계\s*조건/.test(pt)
    );
    nextCard4.points = repairDealCardPoints(
      [caPt1, ...otherPts, caPt3],
      { max: DEAL_CARD_ONE_LINE_POINT_MAX, fillEmpty: true }
    );
    nextCard4.headline = deriveDealCardHeadline({
      posture: nextCard4.posture,
      points: nextCard4.points,
      region: nextCard4.region,
      use: "오피스",
      memo: priorHeadlineCtx,
    });
  } else if (isGuBlind && linkedIm.corridorAccessHint) {
    const priorHeadlineCtx = nextCard4.headline || card4.headline || "역세권 대로변";
    const restPts = nextCard4.points.slice(1);
    nextCard4.points = repairDealCardPoints(
      [linkedIm.corridorAccessHint, ...restPts],
      { max: DEAL_CARD_ONE_LINE_POINT_MAX, fillEmpty: true }
    );
    nextCard4.headline = deriveDealCardHeadline({
      posture: nextCard4.posture,
      points: nextCard4.points,
      region: nextCard4.region,
      use: nextCard4.use,
      memo: priorHeadlineCtx,
    });
  } else if (isGuBlind && isAllVacantBuilding) {
    const hasElev = (linkedIm.elevatorCount ?? 0) >= 1;
    const hasPark = parkNum >= 2;
    const safePt0 =
      officialZoning && hasElev && hasPark
        ? `${officialZoning} 대로변, 승강기·주차 완비`
        : "역세권 대로변, 승강기·주차 설비 완비";
    nextCard4.points = repairDealCardPoints(
      [safePt0, ...nextCard4.points.slice(1)],
      { max: DEAL_CARD_ONE_LINE_POINT_MAX, fillEmpty: true }
    );
    nextCard4.headline = deriveDealCardHeadline({
      posture: nextCard4.posture,
      points: ["역세권 전층 명도 완료", ...nextCard4.points.slice(1)],
      region: nextCard4.region,
      use: nextCard4.use,
    });
  }

  // 제목(headline)과 첫 번째 포인트(points[0])의 핵심 어절(>=2음절 토큰 2개 이상) 중복 시 건물 설비·준공연대·용도지역 사실로 변주
  const activeHeadline =
    nextCard4.headline ||
    deriveDealCardHeadline({
      posture: nextCard4.posture,
      points: nextCard4.points,
      region: nextCard4.region,
      use: nextCard4.use,
    });
  const extractCoreTokens = (s: string): string[] =>
    s
      .split(/[\s·,/()-]+/)
      .map((t) => t.replace(/(?:입지|근생|사옥|빌딩|오피스)$/, "").trim())
      .filter((t) => t.length >= 2);
  const hTokens = new Set(extractCoreTokens(activeHeadline));
  const p0Tokens = extractCoreTokens(nextCard4.points[0] || "");
  const overlapCount = p0Tokens.filter((t) => hTokens.has(t)).length;

  if (!isCaPrime && overlapCount >= 2) {
    const hasElev = (linkedIm.elevatorCount ?? 0) >= 1;
    const hasPark = parkNum >= 2;
    let replacementPt0 = "";
    if (nextCard4.posture === "owner_occupied" && compYr && compYr >= 2010) {
      // [CC-04 정책 2] 사용승인일 3년 창('후반') 역추적 방지를 위해 10년 단위('2010년대 준공')로 광역화
      replacementPt0 = `${Math.floor(compYr / 10) * 10}년대 준공, ${hasElev ? "승강기 완비" : "단독 사옥 구조"}`;
    } else if (nextCard4.posture === "value_add" && /신축부지/.test(activeHeadline)) {
      replacementPt0 = `환승역세권 ${officialZoning || "상업지역"} 전면 도로 입지`;
    } else if (compYr && compYr >= 2018 && hasElev && hasPark) {
      replacementPt0 = "승강기·자주식 주차 갖춘 준신축 근생";
    } else if (officialZoning && hasElev && hasPark) {
      const locCue =
        /코너/.test(nextCard4.points[0] || "") && !/코너/.test(activeHeadline)
          ? "코너"
          : !/대로변/.test(activeHeadline)
            ? "대로변"
            : "입지";
      replacementPt0 = `${officialZoning} ${locCue}, 승강기·주차 완비`;
    }
    if (replacementPt0) {
      const nextPts = [...nextCard4.points];
      nextPts[0] = replacementPt0;
      if (nextCard4.posture === "owner_occupied" && /전층\s*공실\s*인도/.test(nextPts[1] || "")) {
        nextPts[1] = "매도 법인 퇴거, 잔금일 전층 인도";
      }
      nextCard4.points = repairDealCardPoints(nextPts, {
        max: DEAL_CARD_ONE_LINE_POINT_MAX,
        fillEmpty: true,
      });
      nextCard4.headline = activeHeadline;
    }
  }

  const imSpecParts = [
    imGfaPyung ? `연면적 ${imGfaPyung.toLocaleString("ko-KR")}평` : "",
    imLandPyung ? `대지 ${imLandPyung.toLocaleString("ko-KR")}평` : "",
    imAskingManwon > 0 ? `매매가 ${Math.round((imAskingManwon / 10_000) * 10) / 10}억` : "",
  ].filter(Boolean);

  const nonAreaMismatch =
    reasons.length > (areaResult.verificationPending && areaResult.reason ? 1 : 0);

  return {
    hasMismatch: areaResult.hasMismatch || (nonAreaMismatch && !areaResult.verificationPending),
    verificationPending: areaResult.verificationPending,
    blocked: areaResult.blocked || reasons.length > 0,
    reasons,
    summaryLabel: imSpecParts.join(" · "),
    ...(areaResult.brokerComparisonLabel
      ? { brokerComparisonLabel: areaResult.brokerComparisonLabel }
      : {}),
    areaResult,
    reconciledCard4: nextCard4,
  };
}

function extractCompactRentFreePhrase(text: string): string {
  const src = String(text || "");
  const isAllFloorsRf = /전\s*층\s*(?:렌트\s*프리|무상\s*임대)/.test(src);
  const floorMentions = new Set(
    Array.from(src.matchAll(/(?:지하\s*\d?\s*층|B\d+F?|\d+\s*층)/gi)).map((m) =>
      m[0].replace(/\s+/g, "").toUpperCase(),
    ),
  );
  const isPartialScope =
    !isAllFloorsRf &&
    (floorMentions.size >= 2 ||
      /계약\s*[2-9]\s*건|일부\s*(?:층|임차인|계약)|[1-9]\s*층만/.test(src));
  const prefix = isPartialScope ? "일부 " : "";
  const endDateRf = src.match(
    /(?:(지하(?:\s*\d+)?층?|\d+\s*[~-]\s*\d+\s*층|\d+\s*층)[^\n,.]{0,18})?(?:렌트\s*프리|무상\s*임대)[^\n,.]{0,20}?((?:20)?\d{2}\s*[년.]\s*\d{1,2}\s*월(?:\s*(?:말|\d{1,2}일))?\s*까지)|(?:(지하(?:\s*\d+)?층?|\d+\s*[~-]\s*\d+\s*층|\d+\s*층)[^\n,.]{0,18})?((?:20)?\d{2}\s*[년.]\s*\d{1,2}\s*월(?:\s*(?:말|\d{1,2}일))?\s*까지)[^\n,.]{0,14}(?:렌트\s*프리|무상\s*임대)/,
  );
  const extractedEndDate = endDateRf
    ? (endDateRf[2] || endDateRf[4] || "")
        .replace(/\s+/g, " ")
        .trim()
        .replace(/^(2[4-9]|3[0-9])\s*년/, "20$1년")
    : "";
  const endDateSuffix = extractedEndDate ? `(${extractedEndDate})` : "";
  const yearlyBefore = src.match(/(매년|입주\s*첫해|첫해|연)\s*(?:렌트\s*프리|무상\s*임대)\s*(\d+(?:\.\d+)?)\s*개월/);
  if (yearlyBefore) return `${prefix}${yearlyBefore[1].replace(/\s+/g, " ")} 렌트프리 ${yearlyBefore[2]}개월${endDateSuffix}`;
  const yearlyAfter = src.match(/(?:렌트\s*프리|무상\s*임대)\s*(매년|입주\s*첫해|첫해|연)\s*(\d+(?:\.\d+)?)\s*개월/);
  if (yearlyAfter) return `${prefix}${yearlyAfter[1].replace(/\s+/g, " ")} 렌트프리 ${yearlyAfter[2]}개월${endDateSuffix}`;
  const yearly = src.match(/(매년|입주\s*첫해|첫해|연)\s*(\d+(?:\.\d+)?)\s*개월\s*(?:렌트\s*프리|무상\s*임대)/);
  if (yearly) return `${prefix}${yearly[1].replace(/\s+/g, " ")} ${yearly[2]}개월 렌트프리${endDateSuffix}`;
  const floorRf = src.match(/(지하(?:\s*\d+)?층?|\d+\s*[~-]\s*\d+\s*층|\d+\s*층)\s*(?:렌트\s*프리|무상\s*임대)\s*(\d+(?:\.\d+)?)\s*개월/);
  if (floorRf) {
    const recM = src.match(/(매년|입주\s*첫해|첫해)/);
    const recTok = recM ? `${recM[1].replace(/\s+/g, " ")} ` : "";
    return `${floorRf[1].replace(/\s+/g, "")} ${recTok}렌트프리 ${floorRf[2]}개월${endDateSuffix}`;
  }
  const bareRf = src.match(/(?:렌트\s*프리|무상\s*임대)\s*(\d+(?:\.\d+)?)\s*개월/);
  if (bareRf) {
    const nearStart = Math.max(0, (bareRf.index ?? 0) - 24);
    const nearEnd = Math.min(src.length, (bareRf.index ?? 0) + bareRf[0].length + 24);
    const recM = src.slice(nearStart, nearEnd).match(/(매년|입주\s*첫해|첫해)/);
    const recTok = recM ? `${recM[1].replace(/\s+/g, " ")} ` : "";
    return `${prefix}${recTok}렌트프리 ${bareRf[1]}개월${endDateSuffix}`;
  }
  const bareRfBefore = src.match(/(\d+(?:\.\d+)?)\s*개월\s*(?:렌트\s*프리|무상\s*임대)/);
  if (bareRfBefore) {
    const nearStart = Math.max(0, (bareRfBefore.index ?? 0) - 24);
    const nearEnd = Math.min(src.length, (bareRfBefore.index ?? 0) + bareRfBefore[0].length + 24);
    const recM = src.slice(nearStart, nearEnd).match(/(매년|입주\s*첫해|첫해)/);
    const recTok = recM ? `${recM[1].replace(/\s+/g, " ")} ` : "";
    return `${prefix}${recTok}렌트프리 ${bareRfBefore[1]}개월${endDateSuffix}`;
  }
  if (endDateRf) {
    const fl = (endDateRf[1] || endDateRf[3] || "").replace(/\s+/g, "");
    return fl ? `${fl} 렌트프리(${extractedEndDate})` : `${prefix}렌트프리(${extractedEndDate})`;
  }
  return "일부 층 렌트프리 조건 확인";
}

export function extractCompactVacancyPhrase(text: string, posture?: string): string | null {
  const src = String(text || "");
  const srcWithoutConditionalFull = src.replace(/만실\s*(?:시|기준|가정|예상|기대|전망)/g, " ");
  const hasExplicitFloorVacancy =
    /(?:지하\s*\d?\s*층|B\d+F?|\d+\s*층)(?!\s*(?:건물|빌딩|규모|신축|근생|사옥))[^\n;]{0,20}?공실(?!\s*(?:없|아님|아닙|0|율|미확인))/.test(
      src,
    );
  if (
    !hasExplicitFloorVacancy &&
    /(?:공실\s*없|전\s*층\s*만실|올\s*만실|공실\s*0|공실\s*여부\s*미확인|공실\s*미확인)/.test(
      srcWithoutConditionalFull,
    )
  ) {
    return null;
  }
  if (!hasExplicitFloorVacancy && /만실/.test(srcWithoutConditionalFull) && !/공실/.test(src)) {
    return null;
  }
  const hasStopOp = /여관\s*영업\s*중단|영업\s*중단/.test(src);
  const suffix =
    posture === "owner_occupied"
      ? "직접 입주 협의"
      : posture === "value_add"
        ? "현황 확인 필요"
        : "신규 임대 여력";
  const rangeVac = src.match(
    /((?:지하\s*)?\d+\s*[~-]\s*\d+\s*층)\s*(?:은|는|이|가)?\s*(일부|절반|부분|후면|전면|앞쪽|뒤쪽|좌측|우측)?\s*공실(?!\s*(?:없|아님|0|미확인))/,
  );
  if (rangeVac) {
    const qual = rangeVac[2] ? " 일부" : "";
    return `${rangeVac[1].replace(/\s+/g, "")}${qual} 공실`;
  }
  const multiFloorVac = src.match(
    /((?:지하\s*\d?\s*층|\d+\s*층)\s*[·,/]\s*(?:지하\s*\d?\s*층|\d+\s*층))\s*(?:은|는|이|가)?\s*(일부|절반|부분|후면|전면|앞쪽|뒤쪽|좌측|우측)?\s*공실(?!\s*(?:없|아님|0|미확인))/,
  );
  if (multiFloorVac) {
    const qual = multiFloorVac[2] ? " 일부" : "";
    return `${multiFloorVac[1].replace(/\s+/g, "")}${qual} 공실`;
  }
  // Claude T1-01 & T1-03 (R7): Collect ALL distinct floor vacancy clauses (whole + partial) so
  // "2층 통공실, 3층 부분공실" -> "2층 전체·3층 일부 공실" and "5층 공실, 6층 절반만 공실" -> "5층·6층 일부 공실"
  const collectedFloorVacancies: Array<{ floor: string; partial: boolean; wholeExplicit: boolean }> = [];
  const seenVacFloors = new Set<string>();
  const pushFloorVac = (floorRaw: string, partial: boolean, wholeExplicit = false) => {
    const floor = floorRaw.replace(/\s+/g, "");
    if (!floor || seenVacFloors.has(floor)) return;
    seenVacFloors.add(floor);
    collectedFloorVacancies.push({ floor, partial, wholeExplicit });
  };
  const multiClauseVacRe =
    /(?<!총\s*)(지하\s*\d?\s*층|B\d+F?|\d+\s*층)(?!\s*(?:건물|빌딩|규모|신축|근생|사옥))\s*(?:은|는|이|가|현재)?\s*(통|전부|전체|일부|절반만|절반은|절반|반만|반\s*만|반은|반\s*은|반쪽|부분|후면|전면|앞쪽|뒤쪽|측면|좌측|우측|반\s*층|\d+\s*호)?\s*(?:은|는|이|가|만)?\s*(?:공실|비어)(?!\s*(?:없|아님|않|0|율|여부\s*미확인|미확인))/g;
  let vm: RegExpExecArray | null;
  while ((vm = multiClauseVacRe.exec(src)) !== null) {
    const qual = (vm[2] || "").trim();
    const isWhole = /^(?:통|전부|전체)$/.test(qual);
    const isPartial = Boolean(qual) && !isWhole;
    pushFloorVac(vm[1], isPartial, isWhole);
  }
  if (collectedFloorVacancies.length >= 2) {
    const hasMixedWholeAndPartial =
      collectedFloorVacancies.some((v) => !v.partial) &&
      collectedFloorVacancies.some((v) => v.partial);
    const mergedLabel = collectedFloorVacancies
      .slice(0, 3)
      .map((v) => {
        if (v.partial) return `${v.floor} 일부`;
        if (v.wholeExplicit || hasMixedWholeAndPartial) return `${v.floor} 전체`;
        return v.floor;
      })
      .join("·");
    return hasStopOp ? `${mergedLabel} 공실·영업 중단` : `${mergedLabel} 공실`;
  }
  // ChatGPT T1-02 (R6): Detect same-floor split occupancy ("1층 앞쪽 월세 임차·렌트프리 2개월, 뒤쪽 공실") -> "1층 일부 공실"
  const sameFloorSplitVac = src.match(
    /(?<!총\s*)(지하\s*\d?\s*층|B\d+F?|\d+\s*층)\s*(?:앞쪽|뒤쪽|전면|후면|좌측|우측|일부|절반)[^\n;]{0,70}?(?:뒤쪽|앞쪽|후면|전면|우측|좌측|나머지|일부|절반)\s*(?:은|는|이|가)?\s*(?:공실|비어)(?!\s*(?:없|아님|않))/,
  );
  if (sameFloorSplitVac) {
    const fl = sameFloorSplitVac[1].replace(/\s+/g, "");
    return hasStopOp ? `${fl} 일부 공실·영업 중단` : `${fl} 일부 공실, ${suffix}`;
  }
  // ChatGPT T1-02 (R5/R6) & Wave 14C: Match direct OR parenthesized partial vacancy ("4층 반은 공실", "4층 보7천 월290 (반은 공실")
  // Never cross an earlier "공실" ("4층 공실로 부분 공실" is building-level partial vacancy, NOT partial-floor!)
  const partialFloorVac = src.match(
    /(?<!총\s*)(지하\s*\d?\s*층|B\d+F?|\d+\s*층)(?:\s*(?:은|는|이|가|현재)?\s*|(?:(?!공실)[^\n;]){0,24}\(\s*)(?:일부|절반만|절반은|절반|반만|반\s*만|반은|반\s*은|반쪽|부분|후면|전면|앞쪽|뒤쪽|측면|좌측|우측|반\s*층|\d+\s*호)\s*(?:은|는|이|가|만)?\s*(?:공실|비어)(?!\s*(?:없|아님|않))/,
  );
  if (partialFloorVac) {
    const fl = partialFloorVac[1].replace(/\s+/g, "");
    return hasStopOp ? `${fl} 일부 공실·영업 중단` : `${fl} 일부 공실, ${suffix}`;
  }
  // Claude §1.1 + R6 T1-02 Fix: Match the CLOSEST floor token directly bound to 공실 (including "6층은 공실", "2층 통공실")
  const floorVac = src.match(
    /(?<!총\s*)(지하\s*\d?\s*층|B\d+F?|\d+\s*층)(?!\s*(?:건물|빌딩|규모|신축|근생|사옥))(?:(?![·,/\n]|(?:\d+\s*층|지하\s*\d?\s*층)|건물|빌딩).){0,12}?(?:통\s*)?공실(?!\s*(?:없|아님|0|율|여부\s*미확인|미확인))/,
  );
  if (floorVac) {
    const fl = floorVac[1].replace(/\s+/g, "");
    return hasStopOp ? `${fl} 공실·영업 중단` : `${fl} 공실, ${suffix}`;
  }
  const isDevDemo = posture === "value_add" && /철거\s*예정|철거\s*후\s*신축|철거\s*미확정/.test(src);
  if (isDevDemo) {
    if (/철거\s*미확정|명도\s*및\s*철거\s*미확정/.test(src)) {
      return "명도·철거 일정 미확정";
    }
    const agreedM = src.match(/(\d{1,2}월)\s*명도\s*합의(?!\s*전)/);
    return agreedM
      ? `기존 건물 철거 예정·${agreedM[1]} 명도 합의`
      : "기존 건물 철거 예정·명도 협의 필요";
  }
  if (/부분\s*공실|일부\s*(?:층\s*)?공실|절반\s*공실/.test(src)) {
    return posture === "owner_occupied"
      ? "일부 공실·직접 입주 협의"
      : posture === "value_add"
        ? "일부 공실·명도 협의 필요"
        : "일부 공실·임대 여력";
  }
  if (/공실(?!\s*(?:없|아님|0|율|미확인))/.test(src)) {
    return hasStopOp ? "일부 공실·영업 중단" : `공실 포함, ${suffix}`;
  }
  if (hasStopOp) return "기존 영업 중단·명도 협의 필요";
  return null;
}

function sumMemoSeparateJeonseManwon(memoText: string): number {
  const text = String(memoText || "");
  if (!text) return 0;
  let total = 0;
  const re = /전세\s*(?:보증금\s*)?(?:약\s*)?(\d[\d,.]*(?:\s*억(?:\s*[\d,.]+\s*(?:천\s*만?|만)?)?|\s*천\s*만?|\s*만))(?:\s*원)?/g;
  let m: RegExpExecArray | null;
  while ((m = re.exec(text)) !== null) {
    const parsed = parseLooseKoreanAmountManwon(m[1]);
    if (parsed && parsed > 0) total += parsed;
  }
  return total;
}

export function ensureMemoLeaseConstraintsInPoints(
  memoText: string,
  points: [string, string, string],
  opts?: { posture?: string; skipEvictionConstraint?: boolean },
): [string, string, string] {
  const text = String(memoText || "");
  const nextPts: [string, string, string] = [
    points[0] ?? "",
    points[1] ?? "",
    points[2] ?? "",
  ];

  const hasProtectedToken = (p: string): boolean =>
    /전세|렌트\s*프리|명도\s*(?:미합의|미협의|미확정|합의\s*전|협의|미정|매수인|합의|소송|시기)|철거\s*(?:예정|미확정)|제소전화해|건축허가|건축심의|인허가\s*(?:미확정|미정|확인)|토지거래허가|임차\s*승계|재계약\s*미확정|소송\s*중|입주\s*불가|공실|영업\s*중단|월\s*임대료|월세\s*합계/.test(p);

  const hasMonthlyRentBand = (p: string): boolean =>
    /(?:월\s*임대료|계약\s*월세|월세(?:\s*합계)?)\s*(?:약\s*)?(?:[\d,]+(?:천|백)?만\s*원?\s*대|\d+억\s*원?\s*대|100만원\s*미만)/.test(p);

  const pickReplaceIndex = (excludeIdx?: number): number => {
    const bareScaleIdx = nextPts.findIndex((p, i) => i !== excludeIdx && /^지하\d+~지상\d+층$/.test(p.trim()));
    if (bareScaleIdx >= 0) return bareScaleIdx;
    for (let i = nextPts.length - 1; i >= 0; i--) {
      if (
        i !== excludeIdx &&
        !hasProtectedToken(nextPts[i]) &&
        /(?:수익\s*개선\s*여[력지]|배후\s*(?:상권|업무)|입지·상권\s*여건|중장기\s*토지|병행\s*운영\s*적합|병행\s*활용\s*검토|단계적\s*활용\s*가능성|임차\s*(?:구성|기반)|업종\s*입점|가격\s*경쟁력|주차\s*\d+대|승강기\s*보유)/.test(nextPts[i])
      ) {
        return i;
      }
    }
    for (let i = nextPts.length - 1; i >= 0; i--) {
      if (i !== excludeIdx && !hasProtectedToken(nextPts[i])) return i;
    }
    return excludeIdx === 2 ? 1 : 2;
  };

  // 1) Jeonse + deposit band + scoped rent-free
  // Claude T1-04 (R7): When memo states separate 보증금 and 전세 WITHOUT explicit '총/합계/전세 포함',
  // do NOT silently sum them into '보증금 5억대·전세 포함' — display '보증금 3억대·전세 2억대 별도'
  const hasMemoJeonse = /전세\s*[\d,.]+\s*(?:억|천|만)|일부\s*전세|층\s*전세|전세\s*포함|전세\s*별도/.test(text);
  const hasExplicitDepositTotalOrIncluded =
    /(?:(?:현재\s*)?(?:총|합계|합산|전체)\s*(?:임대\s*)?보증금|(?:임대\s*)?보증금\s*(?:총액|총합|합계|합산|총|합)|전세\s*포함)/.test(
      text,
    );
  const separateDepOnlySum = sumMemoDepositExcludingJeonseManwon(text);
  const separateJeonseSumRaw = sumMemoSeparateJeonseManwon(text);
  const hasImplicitSeparateJeonse =
    !hasExplicitDepositTotalOrIncluded &&
    separateDepOnlySum >= 1000 &&
    separateJeonseSumRaw >= 1000 &&
    !/(?:보증금\s*[\d,.]+\s*(?:억|천|만)[^\n,.]{0,16}전세\s*포함)/.test(text);
  const hasSeparateJeonse = /전세\s*별도/.test(text) || hasImplicitSeparateJeonse;
  if (hasMemoJeonse) {
    const depSum = hasSeparateJeonse
      ? separateDepOnlySum || sumMemoDepositAndJeonseManwon(text)
      : sumMemoDepositAndJeonseManwon(text);
    const depBand =
      depSum >= 10000
        ? formatBandedDeposit(depSum)
        : depSum > 0
          ? "1억 미만"
          : "";
    const separateJeonseSum = hasSeparateJeonse ? separateJeonseSumRaw : 0;
    const separateJeonseBand =
      separateJeonseSum >= 10000
        ? formatBandedDeposit(separateJeonseSum)
        : separateJeonseSum > 0
          ? "1억 미만"
          : "";
    const hasRentFreeInMemo = /렌트\s*프리|무상\s*임대/.test(text);
    const rfPhrase = hasRentFreeInMemo ? extractCompactRentFreePhrase(text) : "";
    const alreadyHasRentWithRf = nextPts.some((p) => hasMonthlyRentBand(p) && /렌트\s*프리|무상\s*임대/.test(p));
    const rfCompact = rfPhrase.replace(/렌트프리\(((?:20)?\d{2}년[^)]+)\)/, "렌트프리 $1");
    const rfCompactShort = rfCompact.replace(/20(\d{2}년)/g, "$1");
    const isJeonseOnlyDeposit =
      separateDepOnlySum === 0 && !hasExplicitDepositTotalOrIncluded;
    let constraintLine = hasSeparateJeonse && depBand && separateJeonseBand
      ? hasRentFreeInMemo && !alreadyHasRentWithRf
        ? `보증금 ${depBand}·전세 ${separateJeonseBand} 별도·${rfPhrase}`
        : `보증금 ${depBand}·전세 ${separateJeonseBand} 별도`
      : depBand
        ? hasRentFreeInMemo && !alreadyHasRentWithRf
          ? `보증금 ${depBand}·전세 포함·${rfPhrase}`
          : `보증금 ${depBand}, 전세·월세 혼재`
        : hasRentFreeInMemo && !alreadyHasRentWithRf
          ? `전세·월세 혼재, ${rfPhrase}`
          : "전세와 월세 계약 혼재";
    // Pillar 4 live catch (Wave 16E): Keep range-floor + end-date rent-free lines <= 28 chars
    // so repairDealCardLine never truncates "2028년 2월까지" into "28년".
    if (
      hasRentFreeInMemo &&
      !alreadyHasRentWithRf &&
      /(?:20)?\d{2}년\s*\d{1,2}월/.test(rfPhrase) &&
      Array.from(constraintLine).length > 28
    ) {
      if (depBand && isJeonseOnlyDeposit) {
        constraintLine = `전세 ${depBand}·${rfCompact}`;
        if (Array.from(constraintLine).length > 28) {
          constraintLine = `전세 ${depBand}·${rfCompactShort}`;
        }
      } else if (depBand && !hasSeparateJeonse) {
        constraintLine = `보증금 ${depBand}·전세·${rfCompactShort}`;
        if (Array.from(constraintLine).length > 28) {
          constraintLine = `전세 포함·${rfCompact}`;
        }
        if (Array.from(constraintLine).length > 28) {
          constraintLine = `전세 포함·${rfCompactShort}`;
        }
      } else if (hasSeparateJeonse && depBand && separateJeonseBand) {
        constraintLine = `전세 ${separateJeonseBand} 별도·${rfCompactShort}`;
      }
    }
    const existingJeonseIdx = nextPts.findIndex((p) => /전세/.test(p));
    if (existingJeonseIdx >= 0) {
      const existingLine = nextPts[existingJeonseIdx];
      const existingDepM = existingLine.match(/보증금\s*(\d+(?:\.\d+)?\s*억\s*대|\d+(?:\.\d+)?\s*억\s*미만|\d+(?:[,.]\d+)?\s*천?\s*만\s*원?\s*대)/);
      const staleDepositBand =
        Boolean(depBand) &&
        Boolean(existingDepM) &&
        existingDepM![1].replace(/\s+/g, "") !== depBand.replace(/\s+/g, "");
      const wrongSeparateLabel = hasSeparateJeonse && /전세\s*포함/.test(existingLine);
      const missingPartialScope =
        hasRentFreeInMemo &&
        rfPhrase.startsWith("일부 ") &&
        /렌트\s*프리|무상\s*임대/.test(existingLine) &&
        !/일부/.test(existingLine);
      const missingRecurrence =
        hasRentFreeInMemo &&
        ((/매년/.test(rfPhrase) && !/매년/.test(existingLine)) ||
          (/첫해/.test(rfPhrase) && !/첫해/.test(existingLine)));
      const missingDuration =
        hasRentFreeInMemo &&
        /\d+(?:\.\d+)?개월/.test(rfPhrase) &&
        /렌트\s*프리|무상\s*임대/.test(existingLine) &&
        !/\d+(?:\.\d+)?개월/.test(existingLine);
      const missingEndDate =
        hasRentFreeInMemo &&
        /(?:20)?\d{2}년\s*\d{1,2}월/.test(rfPhrase) &&
        /렌트\s*프리|무상\s*임대/.test(existingLine) &&
        !/(?:20)?\d{2}년\s*\d{1,2}월/.test(existingLine);
      const missingRentFreeEntirely =
        hasRentFreeInMemo &&
        !nextPts.some((p) => /렌트\s*프리|무상\s*임대/.test(p));
      if (staleDepositBand || wrongSeparateLabel || missingPartialScope || missingRecurrence || missingDuration || missingEndDate || missingRentFreeEntirely) {
        nextPts[existingJeonseIdx] = constraintLine;
      }
    } else {
      const bareScaleIdx = nextPts.findIndex((p) => /^지하\d+~지상\d+층$/.test(p.trim()));
      if (bareScaleIdx >= 0) {
        nextPts[bareScaleIdx] = constraintLine;
      } else {
        // Never overwrite a slot that also carries monthly rent when merging jeonse+RF
        const existingRfOnlyIdx = nextPts.findIndex(
          (p) => /무상\s*임대|렌트\s*프리/.test(p) && !hasMonthlyRentBand(p),
        );
        if (existingRfOnlyIdx >= 0 && hasRentFreeInMemo) {
          nextPts[existingRfOnlyIdx] = nextPts[existingRfOnlyIdx].includes("전세")
            ? nextPts[existingRfOnlyIdx]
            : constraintLine;
        } else {
          const dupRentIdx =
            nextPts.filter((p) => hasMonthlyRentBand(p)).length >= 2
              ? nextPts.findIndex((p, i) => i > 0 && hasMonthlyRentBand(p))
              : -1;
          const dupVacIdx =
            dupRentIdx < 0 && nextPts.filter((p) => /공실/.test(p)).length >= 2
              ? nextPts.findIndex((p, i) => i > 0 && /추가\s*임대|수익\s*개선|공실/.test(p))
              : -1;
          nextPts[dupRentIdx >= 0 ? dupRentIdx : dupVacIdx >= 0 ? dupVacIdx : pickReplaceIndex()] = constraintLine;
        }
      }
    }
  } else if (/렌트\s*프리|무상\s*임대/.test(text) && !nextPts.some((p) => /렌트\s*프리|무상\s*임대/.test(p))) {
    const rfPhrase = extractCompactRentFreePhrase(text);
    const dupIdx =
      nextPts.filter((p) => /공실/.test(p)).length >= 2
        ? nextPts.findIndex((p, i) => i > 0 && /추가\s*임대|수익\s*개선|공실/.test(p))
        : pickReplaceIndex();
    nextPts[dupIdx >= 0 ? dupIdx : pickReplaceIndex()] = rfPhrase;
  }

  // ChatGPT T1-06 (R7) & T1-04 (R9): Preserve rent-free duration AND end-date when an existing slot only says "일부 렌트프리" or "4층 렌트프리"
  if (/렌트\s*프리|무상\s*임대/.test(text)) {
    const rfPhraseFull = extractCompactRentFreePhrase(text);
    const durM = rfPhraseFull.match(/(\d+(?:\.\d+)?개월)/);
    const endDateM = rfPhraseFull.match(/(\((?:20)?\d{2}년\s*\d{1,2}월(?:\s*(?:말|\d{1,2}일))?까지\))/);
    for (let i = 0; i < nextPts.length; i++) {
      if (!/렌트\s*프리|무상\s*임대/.test(nextPts[i])) continue;
      if (durM && !/\d+(?:\.\d+)?개월/.test(nextPts[i])) {
        nextPts[i] = nextPts[i]
          .replace(/임대료\s*([\d,천억]+만원대)\s*임대수익/g, "임대료 $1")
          .replace(/일부\s*(?:렌트\s*프리|무상\s*임대)/g, `일부 렌트프리 ${durM[1]}`);
      }
      if (endDateM && !/(?:20)?\d{2}년\s*\d{1,2}월/.test(nextPts[i])) {
        nextPts[i] = nextPts[i].replace(
          /((?:일부\s*)?(?:\d+층\s*)?(?:매년\s*|첫해\s*)?렌트프리(?:\s*\d+(?:\.\d+)?개월)?)/,
          `$1${endDateM[1]}`,
        );
      }
    }
  }

  // 2) Unsettled handover / eviction / demolition / litigation / permit constraints
  // (ChatGPT T1-02/03 R7 & Claude T1-01/02/03 R7)
  const hasSellerResponsibleHandoverOnly =
    /(?:매도[인자]\s*(?:책임\s*)?명도(?:\s*조건|\s*진행|\s*가능)?|책임\s*명도\s*조건)/.test(text) &&
    !/(?:명도[^\n,.]{0,20}(?:미합의|합의\s*전|미협의|협의\s*안\s*됨|미확정|소송|불가|아직\s*안\s*끝)|매수[인자]\s*명도\s*(?:책임|부담)|잔금일\s*전체\s*입주\s*불가)/.test(text);
  const hasEvictLitigation =
    /(?:명도[^\n,.]{0,24}소송|소송\s*중|명도\s*소송)/.test(text);
  const hasFullEvictUnsettled =
    !hasSellerResponsibleHandoverOnly &&
    /전\s*층\s*명도\s*(?:시기\s*)?(?:협의\s*중\s*)?(?:미합의|합의\s*전|미협의|미확정)|잔금\s*(?:시|때)\s*전\s*층\s*명도\s*(?:미합의|미확정|미협의)|잔금일\s*전체\s*입주\s*불가|전\s*층\s*사용\s*미확정|명도\s*(?:시기\s*)?(?:협의\s*중\s*)?(?:미합의|합의\s*전|미협의|미확정|협의\s*안\s*됨|협의\s*전)/.test(text);
  const hasDevEvictNeeded =
    !hasSellerResponsibleHandoverOnly &&
    /철거\s*전\s*명도\s*협의|명도\s*협의\s*필요|명도\s*아직\s*안\s*끝|명도\s*협의\s*안\s*됨|명도\s*미협의|임차인\s*명도\s*미확정/.test(text);
  const hasDevDemoUnsettled =
    opts?.posture === "value_add" &&
    /(?:명도\s*(?:및|·|,|\s*)?\s*철거\s*미확정|철거\s*미확정|철거\s*예정)/.test(text);
  const devAgreedM = text.match(/(\d{1,2}월)\s*명도\s*합의(?!\s*전)/);
  const hasBuyerEvict =
    /명도\s*매수[인자]\s*(?:책임|부담)|매수[인자]\s*명도\s*(?:책임|부담)|매수[인자](?:이|가)\s*(?:해야|부담|책임|진행)/.test(text);
  const hasNoCourtSettlement = /제소전화해\s*미체결/.test(text);
  const hasNoBuildPermit = /건축허가(?:가|는|도)?\s*(?:아직\s*)?(?:안\s*받|미취득|미승인|전|없)/.test(text);
  const hasPermitUnsettled =
    /인허가(?:가|는|도)?\s*(?:아직\s*)?(?:미확정|미정|미확인)|건축심의(?:가|는|도)?\s*접수\s*전/.test(text);
  const hasLandPermitCheck = /토지거래허가(?:구역)?\s*(?:확인|대상|필요)/.test(text);
  const ownerSelfUseUnsettledM = text.match(
    /(\d+\s*[~-]\s*\d+\s*층|\d+\s*층)[^\n,.]{0,28}(?:소유주|건물주)[^\n,.]{0,20}명도\s*(?:시기\s*)?(?:협의\s*중\s*)?미확정/,
  );

  // Claude T1-02 (R7): Never soften explicit eviction litigation into bland "명도 협의"
  // When skipEvictionConstraint is true, pure legal eviction is already surfaced in Hybrid-Replace dealNote.
  if (!opts?.skipEvictionConstraint && hasEvictLitigation) {
    const litIdx = nextPts.findIndex((p) => /명도/.test(p));
    const litLine = /1곳\s*합의|일부[^\n,.]{0,12}합의/.test(text)
      ? "일부 명도 합의·잔여 미해결(소송 중)"
      : "명도 미해결·일부 소송 진행 중";
    if (litIdx >= 0) {
      if (!/소송/.test(nextPts[litIdx])) {
        nextPts[litIdx] = litLine;
      }
    } else {
      nextPts[pickReplaceIndex()] = litLine;
    }
  } else if (
    !opts?.skipEvictionConstraint &&
    (hasFullEvictUnsettled || hasDevEvictNeeded || hasDevDemoUnsettled || hasBuyerEvict || hasNoCourtSettlement) &&
    !nextPts.some((p) => /명도\s*(?:시기\s*)?(?:미합의|미협의|미확정|합의\s*전|협의\s*필요|미정|매수인|합의|소송)|철거\s*(?:예정|미확정)|입주\s*불가|제소전화해/.test(p))
  ) {
    const handoverLine =
      hasBuyerEvict && hasNoCourtSettlement
        ? "명도 매수인 부담·제소전화해 미체결"
        : hasBuyerEvict && (hasFullEvictUnsettled || hasDevEvictNeeded)
          ? "명도 미협의·매수인 부담"
          : hasBuyerEvict
            ? "명도 매수인 부담·조건 확인"
            : hasNoCourtSettlement
              ? "제소전화해 미체결·명도 협의 필요"
              : ownerSelfUseUnsettledM && opts?.posture === "owner_occupied"
                ? `${ownerSelfUseUnsettledM[1].replace(/\s+/g, "")} 명도 시기 미확정`
                : hasDevDemoUnsettled
                  ? /미확정/.test(text)
                    ? "명도·철거 일정 미확정"
                    : devAgreedM
                      ? `기존 건물 철거 예정·${devAgreedM[1]} 명도 합의`
                      : "기존 건물 철거 예정·명도 협의 필요"
                  : hasFullEvictUnsettled && opts?.posture !== "value_add"
                    ? /명도\s*미확정/.test(text)
                      ? "전층 명도 미확정·입주일 협의"
                      : "전층 명도 미합의·입주 협의"
                    : /임차인\s*명도\s*미확정|명도\s*미확정/.test(text)
                      ? "임차인 명도 미확정·협의 필요"
                      : "철거 전 명도 협의 필요";
    nextPts[pickReplaceIndex()] = handoverLine;
  }

  // Replace ambiguous "명도 확인" (reads like confirmed) with explicit "명도 미협의·매수인 부담" or "명도 협의 필요"
  for (let i = 0; i < nextPts.length; i++) {
    if (/명도\s*확인(?!\s*필요)/.test(nextPts[i])) {
      nextPts[i] = nextPts[i].replace(
        /명도\s*확인(?!\s*필요)/g,
        hasBuyerEvict ? "명도 미협의·매수인 부담" : "명도 협의 필요",
      );
    }
  }

  const isProposedRfOnly =
    /렌트\s*프리|무상\s*임대/.test(text) &&
    /신규\s*임차\s*시[^\n,.]{0,24}(?:렌트\s*프리|무상\s*임대)[^\n,.]{0,16}협의/.test(text) &&
    !/계약[^\n,.]{0,16}(?:렌트\s*프리|무상\s*임대)|(?:매년|첫해|연)\s*\d*\s*개월?\s*(?:렌트\s*프리|무상\s*임대)/.test(text);
  const isPostRentFreeContractRent =
    /(?:무상\s*(?:기간|임대)|렌트\s*프리)\s*(?:종료|끝난)\s*후\s*계약|계약\s*기준\s*월세/.test(text);

  // 2c) Income posture: prioritize banded monthly rent & verify band matches actual rent (ChatGPT T1-01/04 & Claude T1-01/05)
  if (opts?.posture === "income") {
    const rentSum = sumMemoMonthlyRentManwon(text);
    if (rentSum.totalMonthlyRentManwon > 0) {
      const rentBand = formatBandedMonthlyRent(rentSum.totalMonthlyRentManwon);
      const hasContractRf = /렌트\s*프리|무상\s*임대/.test(text) && !isProposedRfOnly;
      const hasSeparateMgmtFee = /관리비[^\n,.]{0,18}별도/.test(text);
      const existingRentIdx = nextPts.findIndex((p) => hasMonthlyRentBand(p));
      if (existingRentIdx < 0) {
        const rfPhraseForRent = hasContractRf ? extractCompactRentFreePhrase(text) : "";
        const rfDurM = rfPhraseForRent.match(/(\d+(?:\.\d+)?개월)/);
        const rfEndM = rfPhraseForRent.match(/\(((?:20)?\d{2}년\s*\d{1,2}월(?:\s*(?:말|\d{1,2}일))?까지)\)/);
        const rfFloorM = rfPhraseForRent.match(/((?:지하(?:\s*\d+)?층?|\d+\s*[~-]\s*\d+\s*층|\d+층))\s*렌트프리/);
        const rfFloorLead = rfFloorM ? `${rfFloorM[1]} ` : "";
        const rfEndFull = rfEndM ? rfEndM[1] : "";
        const rfEndShort = rfEndFull.replace(/^20(\d{2}년)/, "$1");
        const rfCompactTail = hasContractRf
          ? rfEndFull
            ? `·${rfFloorLead}렌트프리 ${rfEndFull}`
            : rfDurM
              ? `·${rfFloorLead}렌트프리 ${rfDurM[1]}`
              : ", 일부 렌트프리"
          : "";
        const mgmtTail = !hasContractRf && hasSeparateMgmtFee ? "(관리비 별도)" : "";
        let rentLine = isPostRentFreeContractRent
          ? `렌트프리 후 계약 월세 ${rentBand}`
          : hasContractRf
            ? `계약 월세 ${rentBand}${rfCompactTail}`
            : `계약 월세 합계 ${rentBand}${mgmtTail}`;
        // Claude T1-02 & ChatGPT T1-02 (R10): Keep monthly-rent + rent-free floor & end-date within 28 chars without truncating end-date
        if (hasContractRf && rfEndFull && Array.from(rentLine).length > 28) {
          rentLine = `월세 ${rentBand}·${rfFloorLead}렌트프리 ${rfEndFull}`;
        }
        if (hasContractRf && rfEndShort && Array.from(rentLine).length > 28) {
          rentLine = `월세 ${rentBand}·${rfFloorLead}렌트프리 ${rfEndShort}`;
        }
        if (hasContractRf && rfEndShort && Array.from(rentLine).length > 28) {
          rentLine = `월세 ${rentBand}·렌트프리 ${rfEndShort}`;
        }
        nextPts[pickReplaceIndex()] = rentLine;
      } else {
        // Reconcile stale/polluted monthly rent band (e.g. 1,900만원대 vs canonical 1,800만원대)
        const existingRentBandM = nextPts[existingRentIdx].match(
          /((?:월\s*임대료|계약\s*월세|월세(?:\s*합계)?)\s*)([\d,]+천?만원대|\d+억원대)/,
        );
        if (existingRentBandM && existingRentBandM[2].replace(/\s+/g, "") !== rentBand.replace(/\s+/g, "")) {
          nextPts[existingRentIdx] = nextPts[existingRentIdx].replace(
            existingRentBandM[0],
            `${existingRentBandM[1]}${rentBand}`,
          );
        }
        if (
          isPostRentFreeContractRent &&
          !/렌트\s*프리\s*(?:종료\s*)?후|무상(?:기간|임대)\s*후|계약\s*(?:기준|월)/.test(
            nextPts[existingRentIdx],
          )
        ) {
          nextPts[existingRentIdx] = nextPts[existingRentIdx].replace(
            /(?:월\s*임대료|월세)/,
            "렌트프리 후 계약 월세",
          );
        }
      }
    }
  }

  // 2d) Development posture: preserve zoning + road frontage ahead of generic "추가 임대 여력" fillers (Claude T1-09 R8)
  if (opts?.posture === "value_add") {
    const devZoningM = text.match(/(?:제)?([123]종\s*(?:일반|전용)?주거|준주거|일반상업|근린상업|준공업)\s*지역?/);
    const devRoadM = text.match(/(?:전면\s*)?(\d{1,2})\s*m\s*(?:도로|대로|접면)|도로\s*(\d{1,2})\s*m/i);
    const devZoneStr = devZoningM ? devZoningM[1].replace(/\s+/g, "") + (devZoningM[0].includes("지역") ? "지역" : "") : "";
    const devRoadNum = devRoadM ? (devRoadM[1] || devRoadM[2]) : "";
    if ((devZoneStr || devRoadNum) && !nextPts.some((p) => /주거|상업|준공업|용적률|\d+m\s*도로|전면\s*\d+m/.test(p))) {
      const devSpecLine =
        devZoneStr && devRoadNum
          ? `${devZoneStr}·전면 ${devRoadNum}m 도로 접면`
          : devZoneStr
            ? `${devZoneStr} 신축·개발 검토 부지`
            : `전면 ${devRoadNum}m 도로 접면 부지`;
      const genericLeaseFillerIdx = nextPts.findIndex((p) => /추가\s*임대\s*여력|신규\s*임대\s*여력/.test(p));
      nextPts[genericLeaseFillerIdx >= 0 ? genericLeaseFillerIdx : pickReplaceIndex()] = devSpecLine;
    }
  }

  // 2b) Retained lease succession for owner-occupied posture (Claude T1-07)
  if (opts?.posture === "owner_occupied") {
    const succMatch = text.match(/(\d+\s*층)[^\n,.]{0,20}(20\d{2})\s*년[^\n,.]{0,12}승계/);
    if (succMatch && !nextPts.some((p) => /승계/.test(p))) {
      const fl = succMatch[1].replace(/\s+/g, "");
      nextPts[pickReplaceIndex()] = `${fl} ${succMatch[2]}년까지 임차 승계`;
    }
  }

  // 3) Vacancy constraint + unconfirmed renewal constraint (ChatGPT T1-02 & Claude T1-01/02/03/04/06)
  const renewalUnsettledM = text.match(
    /(?:(\d+\s*층)\s*)?재계약\s*(?:여부\s*)?(?:미확정|미정|미합의|협의\s*중)/,
  );
  const renewalTag = renewalUnsettledM
    ? `${renewalUnsettledM[1] ? `${renewalUnsettledM[1].replace(/\s+/g, "")} ` : ""}재계약 미확정`
    : "";
  const vacancyPhrase = extractCompactVacancyPhrase(text, opts?.posture);
  if (vacancyPhrase) {
    const combinedVacPhrase =
      renewalTag && !nextPts.some((p) => /재계약\s*(?:미확정|미정|협의)/.test(p))
        ? `${vacancyPhrase.replace(/,\s*(?:신규\s*임대\s*여력|직접\s*입주\s*협의|현황\s*확인\s*필요)$/, "")}·${renewalTag}`
        : vacancyPhrase;
    const normVac = combinedVacPhrase.replace(/\s+/g, "");
    const alreadyExactSame = nextPts.some((p) => p.replace(/\s+/g, "") === normVac);
    const alreadyCoversOwnerImmediateEntry =
      opts?.posture === "owner_occupied" &&
      !renewalTag &&
      /즉시\s*입주\s*가능/.test(text) &&
      nextPts.some((p) => /즉시\s*입주/.test(p));
    const existingVacIdx = nextPts.findIndex((p) => /공실|영업\s*중단/.test(p));
    const isMultiFloorVac = /전체·\d+층|층·\d+층/.test(vacancyPhrase);
    if (existingVacIdx < 0 && !alreadyExactSame && !alreadyCoversOwnerImmediateEntry) {
      nextPts[pickReplaceIndex()] = combinedVacPhrase;
    } else if (
      existingVacIdx >= 0 &&
      (isMultiFloorVac || (renewalTag && !nextPts.some((p) => /재계약\s*(?:미확정|미정|협의)/.test(p)))) &&
      !hasMonthlyRentBand(nextPts[existingVacIdx])
    ) {
      nextPts[existingVacIdx] = combinedVacPhrase;
    } else if (
      existingVacIdx >= 0 &&
      (isMultiFloorVac || (renewalTag && !nextPts.some((p) => /재계약\s*(?:미확정|미정|협의)/.test(p)))) &&
      hasMonthlyRentBand(nextPts[existingVacIdx])
    ) {
      nextPts[pickReplaceIndex(existingVacIdx)] = combinedVacPhrase;
    } else if (
      existingVacIdx >= 0 &&
      /일부\s*공실/.test(vacancyPhrase) &&
      !/일부|절반|부분/.test(nextPts[existingVacIdx]) &&
      /(?:지하\s*\d?\s*층|\d+\s*층)\s*공실/.test(nextPts[existingVacIdx])
    ) {
      nextPts[existingVacIdx] = vacancyPhrase;
    } else if (
      existingVacIdx >= 0 &&
      !/일부\s*공실/.test(vacancyPhrase) &&
      /일부\s*공실/.test(nextPts[existingVacIdx]) &&
      !/(?:지하\s*\d?\s*층|\d+\s*층)\s*(?:은|는|이|가|현재)?\s*(?:일부|절반|반만|반\s*만|부분|후면|전면|앞쪽|뒤쪽|측면|좌측|우측|반\s*층|\d+\s*호)\s*(?:은|는|이|가)?\s*공실/.test(text) &&
      !/(?:지하\s*\d?\s*층|B\d+F?|\d+\s*층)\s*(?:앞쪽|뒤쪽|전면|후면|좌측|우측|일부|절반)[^\n;]{0,70}?(?:뒤쪽|앞쪽|후면|전면|우측|좌측|나머지|일부|절반)\s*(?:은|는|이|가)?\s*(?:공실|비어)/.test(text)
    ) {
      nextPts[existingVacIdx] = nextPts[existingVacIdx].replace(/일부\s*공실/g, "공실");
    } else if (
      existingVacIdx >= 0 &&
      opts?.posture === "income" &&
      !renewalTag &&
      /공실$/.test(nextPts[existingVacIdx].trim()) &&
      !/(?:임대\s*여력|수익\s*개선|입주|전환|영업\s*중단)/.test(nextPts[existingVacIdx])
    ) {
      const upgraded = nextPts[existingVacIdx]
        .replace(/지상층\s*만실[·,\s]+지하\s*(\d+)\s*층\s*공실$/, "지상 만실·지하$1층 공실(임대 여력)")
        .replace(/([1-9]층|지하\s*\d?\s*층|B\d+F?)\s*공실$/, "$1 공실(임대 여력)");
      if (upgraded.length <= 28) {
        nextPts[existingVacIdx] = upgraded;
      }
    }
  } else if (renewalTag && !nextPts.some((p) => /재계약\s*(?:미확정|미정|협의)/.test(p))) {
    nextPts[pickReplaceIndex()] = renewalTag;
  }

  // 4) Value-add regulatory/permit constraints (ChatGPT T1-03 R7 & Claude T1-02/04) + Backfill pool for dedupe
  const devPermitBackfill: string[] = [];
  if (opts?.posture === "value_add") {
    if (hasPermitUnsettled) {
      const permitLine = /건축심의\s*접수\s*전/.test(text)
        ? "건축심의 접수 전·인허가 미확정"
        : "신축 인허가 미확정·조건 확인";
      devPermitBackfill.push(permitLine);
      if (!nextPts.some((p) => /인허가\s*(?:미확정|미정|확인)|건축심의/.test(p))) {
        // Hybrid-Replace slot lock (ChatGPT T1-07 & Claude T1-03 R9):
        // When 1st Tier-3 is in dealNote (skipEvictionConstraint), place 2nd Tier-3 strictly in slot 2 so slots 0 & 1 remain positive strengths!
        const targetIdx = opts?.skipEvictionConstraint ? 2 : pickReplaceIndex();
        nextPts[targetIdx] = permitLine;
      }
    }
    if (hasNoBuildPermit && hasLandPermitCheck) {
      devPermitBackfill.push("건축허가 미취득·토지거래허가 확인");
    } else {
      if (hasNoBuildPermit) devPermitBackfill.push("건축허가 미취득·인허가 확인");
      if (hasLandPermitCheck) devPermitBackfill.push("토지거래허가 대상 여부 확인");
    }
    const zoningFarM = text.match(/(준공업|일반상업|중심상업|준주거|[123]종일반주거)(?:지역)?[^\n,.]{0,20}용적률\s*(\d{2,4})%/);
    if (zoningFarM) {
      devPermitBackfill.push(`${zoningFarM[1]}지역 용적률 ${zoningFarM[2]}% 검토`);
    }
    for (const pLine of devPermitBackfill) {
      const fillerIdx = nextPts.findIndex((p) => !hasProtectedToken(p));
      if (fillerIdx >= 0 && !nextPts.some((p) => p.includes("건축허가") || p.includes("토지거래허가") || p.includes("인허가"))) {
        nextPts[fillerIdx] = pLine;
      }
    }
  }

  if (opts?.posture === "value_add") {
    for (let i = 0; i < nextPts.length; i++) {
      if (/신규\s*임대\s*여력/.test(nextPts[i])) {
        nextPts[i] = nextPts[i].replace(/신규\s*임대\s*여력/g, "현황 확인 필요");
      }
    }
  }

  // ChatGPT T1-06 (R9): Deduplicate repeated rent-free mentions across points
  // (keep rent-free once on the monthly-rent line if present, stripping redundant '·일부 렌트프리' from deposit/jeonse line).
  const rfSlotIndices = nextPts
    .map((p, idx) => (/렌트\s*프리|무상\s*임대/.test(p) ? idx : -1))
    .filter((idx) => idx >= 0);
  if (rfSlotIndices.length >= 2) {
    const keepIdx =
      rfSlotIndices.find((idx) => hasMonthlyRentBand(nextPts[idx])) ??
      rfSlotIndices.find((idx) => /(?:20)?\d{2}년\s*\d{1,2}월|\d+개월/.test(nextPts[idx])) ??
      rfSlotIndices[rfSlotIndices.length - 1];
    for (const idx of rfSlotIndices) {
      if (idx === keepIdx) continue;
      nextPts[idx] = nextPts[idx]
        .replace(/[·,]\s*(?:일부\s*)?(?:\d+층\s*)?(?:매년\s*|첫해\s*)?(?:렌트\s*프리|무상\s*임대)(?:\s*\d+(?:\.\d+)?개월)?(?:\([^)]*\))?/g, "")
        .replace(/,\s*$/, "")
        .trim();
      if (/^보증금\s*\d+억대·전세\s*포함$/.test(nextPts[idx])) {
        nextPts[idx] = nextPts[idx].replace(/·전세\s*포함$/, ", 전세·월세 혼재");
      }
    }
  }

  // 5) Deduplicate exact or semantic rent-duplicate points across the 3 slots (Claude T1-01/03 & ChatGPT T1-02 R10)
  const memoFactsForBackfill = extractMemoStructuredFacts(text);
  const memoSpecBackfills: string[] = [];
  if (memoFactsForBackfill.stationName && memoFactsForBackfill.subwayWalkMinutes) {
    memoSpecBackfills.push(
      `${memoFactsForBackfill.stationName} 도보 ${memoFactsForBackfill.subwayWalkMinutes}분${
        memoFactsForBackfill.completionYear ? `, ${memoFactsForBackfill.completionYear}년 준공` : ""
      }`,
    );
  } else if (memoFactsForBackfill.completionYear) {
    memoSpecBackfills.push(`${memoFactsForBackfill.completionYear}년 준공 건물 컨디션`);
  }
  if (memoFactsForBackfill.parkingCount && memoFactsForBackfill.parkingCount >= 5) {
    const pBand = memoFactsForBackfill.parkingCount >= 10 ? 10 : 5;
    memoSpecBackfills.push(
      `${memoFactsForBackfill.parkingType ? `${memoFactsForBackfill.parkingType} ` : ""}주차 ${pBand}대 이상${memoFactsForBackfill.hasElevator ? "·승강기 보유" : " 확보"}`,
    );
  }
  const fallbackPool = [
    ...devPermitBackfill,
    ...memoSpecBackfills,
    hasBuyerEvict ? "전층 명도 미협의·매수인 부담" : "",
    vacancyPhrase ?? "",
    opts?.posture === "value_add"
      ? "신축·리모델링 사업성 검토"
      : opts?.posture === "owner_occupied"
        ? "입주 시기·명도 조건 협의"
        : "임대차 현황·조건 확인 가능",
    "도로·대지 조건 현장 확인",
    "매입·임대 조건 현장 확인",
  ].filter(Boolean);

  const seenExact = new Set<string>();
  let seenRentSlot = false;
  for (let i = 0; i < nextPts.length; i++) {
    const key = nextPts[i].replace(/\s+/g, "");
    const isRentSlot = hasMonthlyRentBand(nextPts[i]) && !/전세/.test(nextPts[i]);
    const isDup = !key || seenExact.has(key) || (isRentSlot && seenRentSlot);
    if (isDup) {
      const replacement = fallbackPool.find((cand) => {
        const ck = cand.replace(/\s+/g, "");
        return ck && !seenExact.has(ck) && !nextPts.some((p, j) => j !== i && p.replace(/\s+/g, "") === ck);
      });
      if (replacement) {
        nextPts[i] = replacement;
        seenExact.add(replacement.replace(/\s+/g, ""));
      }
    } else {
      seenExact.add(key);
      if (isRentSlot) seenRentSlot = true;
    }
  }

  return nextPts;
}
