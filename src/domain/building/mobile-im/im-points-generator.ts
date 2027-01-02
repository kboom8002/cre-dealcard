/**
 * @file src/domain/building/mobile-im/im-points-generator.ts
 * @description Shared Neuro-Symbolic IM 3-Point Generator (`ai-points` + `from-dealcard`).
 *
 * Supports `seedHeadlines` (e.g. from DealCard's 3 core points) so DealCard -> IM
 * generation keeps the broker's selected highlight themes as headlines while
 * enriching each point's 2~3 line SSOT-grounded body (`brief`).
 */

import { z } from "zod";
import { callLLM, LLMMockNotAllowedError } from "@/ai/llm-client";
import { isDeterministicLLMMode } from "@/ai/llm-determinism";
import { getModel } from "@/ai/model-selector";
import { evaluateEditorialCraftHardBlocks } from "@/domain/editorial";
import { findNumbersNotInContext } from "@/lib/magazine/ai-comment-schema";
import { createModuleLogger } from "@/lib/logger";
import {
  buildAuthoritativeImFactSheet,
  buildDeterministicImPointsFallback,
  buildImRepairFeedback,
  fetchDynamicImReferenceBlock,
  polishImCopyWithLexicon,
  polishImCopyWithLexiconSync,
  stripLotNumberForPublicCopy,
  trimImHeadlineSafely,
  validateImGeneratedCopy,
  type WorkspaceImFactInput,
} from "@/domain/building/mobile-im/workspace-ai-enhancer";
import { normalizeTerminology } from "@/domain/building/mobile-im/terminology-normalizer";
import {
  detectStaleHighlightNumbers,
  hasStaleFinancialHighlight,
  type LiveImNumericFacts,
} from "@/domain/building/mobile-im/highlight-number-parity";
import {
  rerankImInvestmentPoints,
  type ImPointCandidateInput,
} from "@/domain/building/mobile-im/im-points-reranker";
import { inspectImCopyStyle } from "@/domain/building/mobile-im/im-style-linter";
import type { DealCardSubPosture } from "@/domain/deal-card/fact-frame";

const log = createModuleLogger("im-points-generator");

export const imAiPointsRequestSchema = z.object({
  address: z.string().trim().max(200).optional().default(""),
  title: z.string().trim().max(100).optional().default(""),
  posture: z.string().trim().max(40).optional().default("core_income"),
  askingPriceManwon: z.number().nonnegative().optional(),
  gfaSqm: z.union([z.number(), z.string().trim().max(60)]).optional(),
  landAreaSqm: z.union([z.number(), z.string().trim().max(60)]).optional(),
  zoning: z.string().trim().max(80).optional(),
  completionDate: z.string().trim().max(40).optional(),
  rentRollSummary: z.string().trim().max(1200).optional(),
  totalDepositManwon: z.number().nonnegative().optional(),
  totalRentManwon: z.number().nonnegative().optional(),
  calculatedYieldPct: z.number().nonnegative().optional(),
  floorsAbove: z.number().int().nonnegative().optional(),
  floorsBelow: z.number().int().nonnegative().optional(),
  bcrPct: z.number().nonnegative().optional(),
  farPct: z.number().nonnegative().optional(),
  parkingSpaces: z.number().int().nonnegative().optional(),
  elevators: z.number().int().nonnegative().optional(),
  officialLandPriceWonSqm: z.number().nonnegative().optional(),
  handoverNote: z.string().trim().max(300).optional(),
  parcelsCount: z.number().int().nonnegative().optional(),
  landCategoryLabel: z.string().trim().max(40).optional(),
  tenantNames: z.array(z.string().trim().max(80)).max(40).optional(),
  vacantCount: z.number().int().nonnegative().optional(),
  ownerUseCount: z.number().int().nonnegative().optional(),
  nearbyStationText: z.string().trim().max(120).optional(),
  rentFreeAnnualDeductionManwon: z.number().nonnegative().optional(),
  hasCornerRoad: z.boolean().optional(),
  memoHighlights: z.string().trim().max(900).optional(),
  seedHeadlines: z.array(z.string().trim().max(80)).max(3).optional(),
  /** DC→IM 1급 내러티브 에스컬레이션: 딜카드 서브포스처·중대 거래 참고(dealNote) 전달 */
  dealCardSubPosture: z.string().trim().max(40).optional(),
  dealCardDealNote: z.string().trim().max(80).optional(),
  disclosureMode: z.enum(["detailed_a2", "strict_blind"]).optional(),
  isBlind: z.boolean().optional(),
});

export type ImAiPointsInput = z.infer<typeof imAiPointsRequestSchema>;

export interface GeneratedImPoint {
  title: string;
  body: string;
}

export interface GenerateImPointsResult {
  source: "llm" | "deterministic_fallback";
  points: GeneratedImPoint[];
  /** Wave 2: 6후보 과생성 후 Top-3 밖의 스튜디오 1탭 교체용 검증 예비 후보 */
  reservePoints?: GeneratedImPoint[];
  /** Wave 1~2: 7대 서브포스처 및 Slide 4~10 교차 직교성 전달용 요약 */
  subPosture?: DealCardSubPosture;
  alreadyCoveredSlide2Summary?: string[];
  warnings: string[];
}

const AI_PROMPT_ARTIFACT_RE =
  /(?:\s*·\s*)?(?:소제목\s*유지|앵커\s*유지|특성\s*부각|핵심\s*주제\s*유지|취지\s*유지|강조\s*유지)(?:\s*·\s*)?/g;

export function stripAiPromptArtifacts(text: string): string {
  return String(text ?? "")
    .replace(AI_PROMPT_ARTIFACT_RE, " · ")
    .replace(/(?:\s*·\s*){2,}/g, " · ")
    .replace(/^\s*·\s*|\s*·\s*$/g, "")
    .replace(/\s{2,}/g, " ")
    .trim();
}

const DEALCARD_VAGUE_TEASER_BAND_RE =
  /\d[\d,.]*\s*(?:만\s*원?|억\s*원?|평)\s*대(?!비|출|지|금|상|표|응|로변)|\d[\d,]*\s*대\s*이상|(?:19|20)\d0년대/u;
const GENERIC_BLIND_STATION_RE = /^(?:도심\s*)?(?:환승|지하철|전철|인근)\s*역$/;

function escapeRegExp(s: string): string {
  return s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

function maskSpecificStationNamesForStrictBlind(raw: string): string {
  return String(raw ?? "").replace(
    /([가-힣0-9]{2,10}역)(?:[·,/]\s*[가-힣0-9]{2,10}역)*/gu,
    (matched, firstStation: string) => {
      if (
        GENERIC_BLIND_STATION_RE.test(firstStation) ||
        /(?:역세권|더블역세권|트리플역세권|역할|역량|역사|역산)/.test(matched)
      ) {
        return matched;
      }
      return matched.includes("·") || matched.includes(",") || matched.includes("/")
        ? "인근 환승역"
        : "인근 지하철역";
    },
  );
}

function sanitizeGeneratedPointsForBlind(
  points: GeneratedImPoint[],
  strictBlindCtx?: {
    isStrictBlind: boolean;
    rawBuildingTitle?: string;
    rawTenantNames?: readonly string[];
  },
): GeneratedImPoint[] {
  const scrubJargon = (t: string) => {
    let out = stripAiPromptArtifacts(stripLotNumberForPublicCopy(t))
      .replace(/(?:인컴형|수익형)\s*투자\s*포스처(?:\s*부합)?/g, "안정적인 임대수익형 매물")
      .replace(/투자\s*포스처/g, "투자 유형")
      .replace(/포스처/g, "유형");
    if (strictBlindCtx?.isStrictBlind) {
      const rawTitle = String(strictBlindCtx.rawBuildingTitle ?? "").trim();
      if (rawTitle.length >= 2 && !/^(?:본건\s*빌딩|대상\s*자산|대상\s*건물|비공개)$/.test(rawTitle)) {
        out = out.replace(new RegExp(escapeRegExp(rawTitle), "g"), "대상 빌딩");
      }
      for (const tn of strictBlindCtx.rawTenantNames ?? []) {
        const cleanTn = String(tn ?? "").trim();
        if (cleanTn.length >= 2) {
          out = out.replace(new RegExp(escapeRegExp(cleanTn), "g"), "임차 업종");
        }
      }
      out = maskSpecificStationNamesForStrictBlind(out);
    }
    return out.replace(/\s{2,}/g, " ").trim();
  };
  return points.map((pt) => ({
    title: trimImHeadlineSafely(scrubJargon(pt.title), 28),
    body: scrubJargon(pt.body),
  }));
}

function classifyImPointTopic(
  text: string,
): "facility" | "tenant" | "spec" | "yield" | "lease" | "location" {
  const s = String(text || "");
  if (/수익률|월세|임대료|보증금|렌트프리|무상\s*임대|현금흐름/.test(s)) return "yield";
  if (/전세|공실|명도|만기|퇴거|승계|철거|인허가|건축허가|토지거래허가/.test(s)) return "lease";
  if (/주차|승강기|엘리베이터/.test(s) && !/임차|입점|업종|임대차\s*명부/.test(s)) return "facility";
  if (/임차|입점|업종|임대차\s*명부/.test(s)) return "tenant";
  if (/외관|리모델링|준공|규모|연면적/.test(s)) return "spec";
  return "location";
}

function applySeedHeadlinesToFallback(
  fallback: GeneratedImPoint[],
  seedHeadlines: string[],
  tenantPoolObjects: Array<{ tenant_name: string }>,
  isStrictBlind = false,
): GeneratedImPoint[] {
  const usedFallbackIdx = new Set<number>();
  return fallback.map((pt, idx) => {
    const rawSeed = (seedHeadlines[idx] || "").trim();
    if (!rawSeed) return pt;
    if (!isStrictBlind && DEALCARD_VAGUE_TEASER_BAND_RE.test(rawSeed)) {
      return pt;
    }
    const seedTopic = classifyImPointTopic(rawSeed);
    const bodyTopic = classifyImPointTopic(`${pt.title} ${pt.body}`);
    // Claude T2-05: Keep headline and body on the same topic instead of grafting an unrelated seed headline
    let matchedPt = pt;
    if (seedTopic !== bodyTopic) {
      const altIdx = fallback.findIndex(
        (cand, ci) =>
          !usedFallbackIdx.has(ci) &&
          classifyImPointTopic(`${cand.title} ${cand.body}`) === seedTopic,
      );
      if (altIdx >= 0) {
        matchedPt = fallback[altIdx];
        usedFallbackIdx.add(altIdx);
      } else {
        // No matching fallback body exists for this seed topic; keep fallback title+body coherent together
        usedFallbackIdx.add(idx);
        return pt;
      }
    } else {
      usedFallbackIdx.add(idx);
    }
    const polishedSeed = trimImHeadlineSafely(
      polishImCopyWithLexiconSync(rawSeed, {
        tenantPoolSource: tenantPoolObjects,
        isCompactHeadline: true,
      }),
      28,
    );
    return {
      title: polishedSeed || matchedPt.title,
      body: matchedPt.body,
    };
  });
}

function buildImAiPointsSystemPrompt(params: {
  postureOverlay: string;
  fewShotBlock: string;
  ragStyleSnippet: string;
  seedHeadlines?: string[];
  dealCardDealNote?: string;
  isStrictBlind?: boolean;
}): string {
  const seeds = (params.seedHeadlines ?? []).map((s) => s.trim()).filter(Boolean);
  return [
    `당신은 강남 대형 빌딩중개법인에서 30억~300억 원 상업용 빌딩 투자제안서(IM)를 총괄 집필하는 수석팀장(gpt-6.2-sol)입니다.`,
    `이 제안서는 열람 승인을 받은 매수 검토 고객에게 전달됩니다. 제공된 [본건 사전 연산 SSOT 팩트 시트]만을 유일한 수치 근거로 삼아, 고객이 고개를 끄덕이며 검토할 핵심 장점 3가지를 작성하십시오.`,
    ``,
    `[핵심 작성 규율 — 단문 장점화(Benefit-First) 편집 표준]`,
    `1. 응답은 정확히 3개 항목의 JSON 배열 "points"로 반환합니다:`,
    `   - "title": 공백 포함 10~26자 이내의 **사실·장점 직결 소제목** (마침표 '.'·말줄임표 '…'·줄표 '—' 금지; 두 항목을 나란히 둘 때는 가운뎃점 ' · ' 사용 — 예: '강남역 도보 6분 · 주차 12대', '계약 월세 합계 1,550만 원 · 렌트프리 1개월', '3층 전세보증금 4억 원 구성', '잔금 시 전층 명도 조건', '지하 2층~지상 8층 · 980평 단독 사옥', '기존 지상 2층 건물(연면적 약 60평)'). '전 층'은 띄어 쓰지 않고 **'전층'**으로 통일합니다. **title에 쓴 핵심 수치를 body 첫머리에 똑같이 동어반복하지 마십시오!**`,
    `   - "body": **공백 포함 42~95자 이내(절대 110자 초과 금지), 모바일 2~3줄 안에 읽히는 1~2문장**의 완결 경어체('~구조입니다 / ~조건입니다 / ~구성입니다 / ~입지입니다'). 세 항목의 문장 끝맺음이 모두 '~할 수 있습니다' 하나로 똑같이 끝나지 않도록 명사+이다형과 동사형을 자연스럽게 변주하십시오.`,
    `   - [절대 환각·과장 금지 — 위반 시 즉시 반려]:`,
    `     ① **팩트 시트에 렌트프리 조건이 1개월이라도 있으면 '잔금일부터 월세 X원 수령 / 전액 수령'이라고 절대 단정하지 마십시오!** 반드시 '렌트프리'로 용어를 통일('무상임대' 혼용 금지)하고, 일회성·첫해 한정·종료일 조건은 '첫해 N개월' 또는 '1회 N개월(종료일)' 및 '첫해 렌트프리 반영 시 Y%'로, 매년 반복 조건만 '연 M개월'로 엄격히 구분하여 기재하십시오(일회성 조건에 '연 N개월'·'연 X원 차감' 표기 금지).`,
    `     ② **신축부지(development)에서 철거 대상 기존 건물의 층수·연면적을 '지상 2층 약 60평 신축부지'처럼 부지 면적으로 오독되게 쓰지 마십시오!** 반드시 '기존 지상 2층 건물(연면적 약 60평)'으로 기존 건물임을 명시하고, 철거비 견적이 없으면 '철거 부담이 낮다/적다'고 단정하지 마십시오.`,
    `     ③ **용도지역의 조례 용적률 상한(예: 서울시 조례 일반상업지역 800%)을 '확인된 용적률'이나 '법정 확정치'라고 과장하지 마십시오!** 반드시 '일반상업지역(조례 용적률 상한 800%)'처럼 조례 기준임을 밝히고 실제 적용 용적률은 전면 도로 폭·일조·지구단위계획을 대조해 산정한다고 서술하십시오.`,
    `     ④ **팩트 시트에 층별 계약 만기일(YYYY.MM)이 명시되어 있지 않으면 '만기가 시차를 두고 분산돼', '장기 계약' 등 만기 구조를 절대 창작하지 마십시오!** 반대로 팩트 시트에 공실 호실, 임대 내역 미확인 층(예: 지하 1층), 연구시설 의무 비율, 또는 단기 만기 도래 건수가 있으면 절대 누락하지 말고 반드시 포인트에 해당 사실과 비중을 정직하게 고지하십시오. 전세 층이 있으면 월세 전환 여지보다 **'만기 시 전세보증금 X원 반환 조건'**을 먼저 명시하십시오.`,
    `     ⑤ **중개 메모 핵심 특장점(예: 경의선 숲길, 공원 정면, 공원 레벨 진출입 등 고유 물리·입지 사실)이 제공되면 반드시 1번 포인트에 선별 반영하십시오.**`,
    `     ⑥ **공시지가 비율로 '하방을 탄탄히 지지합니다'처럼 시세 보장을 단정하지 마십시오.**`,
    `   - 명사 토막 개조식('~확보 · ~검토'), 등기부 말투('포괄 승계', '양면 접도 기반', '두 면 도로 접면' → '양면 도로 코너' 사용), 숙제형 종결('~검토해야 합니다 / ~필요합니다')은 절대 쓰지 마십시오.`,
    `2. [매물 유형별 3대 장점 소구 포인트]:`,
    `   - 임대수익용(income): ① 역 도보 입지와 구체 임차 업종들이 층을 나눠 쓰는 임차 구성 ② 확정 보증금 승계 및 계약 월세 합계 구조(무상임대 조건이 있으면 반드시 병기, 실투자 수익률과 렌트프리 반영 시 수익률 제시) ③ 전세 층(있을 때)의 전세보증금 반환 조건 및 임차인 협의 시 월세 전환 검토 여지`,
    `   - 사옥용(owner_occupied): ① 명도 조건(원문이 '잔금 시 전층 명도'이면 '잔금 시 전층 명도 조건'으로 시제 엄수, '이전 일정 확정' 과장 금지) ② 지하~지상 전층과 연면적 전체를 한 회사가 단독 사용하는 공간 규모 ③ 역 도보 거리와 확정 주차 대수('역 도보 N분 · 주차 M대')`,
    `   - 가치개선·개발용(development): 처음부터 끝까지 '신축부지'로 호칭 — ① 역세권·코너 도로 접면 여건 ② 대지 면적·대지 평당가 및 용도지역(법정 용적률 상한 명시, 도로·지구단위계획 대조 안내) ③ 기존 건물의 층수·연면적 현황('기존 지상 N층 건물(연면적 약 M평)', 철거 견적·명도 일정 확인 안내)`,
    `3. [암산·날조 0% & 헌법 §2 수익률 명칭 엄수]:`,
    `   - 모든 숫자는 반드시 [본건 사전 연산 SSOT 팩트 시트]에 적힌 값만 그대로 인용하십시오.`,
    `   - 수익률 명칭은 오직 **'실투자 수익률'**과 무상임대 병기용 **'렌트프리 반영 시 X%'**(임대 미적용 시 **'산출 대기'**)만 쓰십시오. '명목 수익률', '실수령 수익률', '연 임대수익률', '보증금 차감 총수익률', 'Cap Rate' 표기는 본문에서 금지합니다.`,
    `   - 천 단위 쉼표를 반드시 찍고 '0.xx억' 표기 및 10억 원 이상의 소수점 억 표기(예: '91.9억 원' 금지 → '91억 9,000만 원')를 금지합니다.`,
    `   - 인접한 두 문장에서 똑같은 주어('이 신축부지는… 신축부지의…')를 기계적으로 반복하지 말고 자연스럽게 생략하거나 변주하십시오.`,
    `4. [서술문 지번 미반복(헌법 §1) & 상호 정직성]:`,
    `   - 상세 지번은 표지와 물건 개요 표에 이미 기재되므로, 핵심 장점 제목·본문 서술문 안에서는 지번 숫자(예: 72-1, 832-7, 12-41)를 반복하지 말고 구·동 이름과 역 이름까지만 자연스럽게 쓰십시오.`,
    `   - 실제 렌트롤에 적힌 업종·상호만 쓰고 없는 유명 브랜드를 창작하지 마십시오. '60대 자산가', '법인 대표 맞춤' 같은 노골적 독자 호명도 금지합니다.`,
    params.isStrictBlind
      ? `5. [동까지만 비공개(STRICT_BLIND) 모드 필수 준칙]:\n   - 중개인이 비공개 모드를 설정한 매물이므로 고유 건물명, 구체적 지하철역명(예: '○○역' 대신 '인근 지하철역/도심 환승역'으로만 표기), 임차 상호명, 상세 지번을 제목과 본문에 절대 노출하지 마십시오.`
      : "",
    seeds.length > 0
      ? `\n[중개인이 딜카드에서 선택한 참고 주제 — 주제의 핵심 의도는 살리되 딜카드용 구간화 표현 대신 제안서 정밀 수치와 완결 문장으로 새로 집필할 것]\n${seeds.map((s, i) => `${i + 1}. ${s}`).join("\n")}`
      : "",
    params.dealCardDealNote
      ? `\n[딜카드 거래 참고 조건 — IM에서는 은폐하지 말고 해당 슬롯의 투명한 언더라이팅 근거로 정직하게 설명할 것]\n- ${params.dealCardDealNote}`
      : "",
    params.postureOverlay ? `\n[투자 유형 참고]\n${params.postureOverlay}` : "",
    params.fewShotBlock
      ? `\n[참고 예시 (탈어휘화 문장 골격만 참고하고 예시 속 수치·상호는 본건에 절대 복사 금지)]\n${params.fewShotBlock}`
      : "",
    params.ragStyleSnippet ? `\n${params.ragStyleSnippet}` : "",
    ``,
    `응답 JSON 형식 (추천 3선 points + 스튜디오 교체·검증 보강용 예비 reservePoints 2~3개 포함 총 5~6개 후보):`,
    `{`,
    `  "points": [`,
    `    { "title": "...", "body": "..." },`,
    `    { "title": "...", "body": "..." },`,
    `    { "title": "...", "body": "..." }`,
    `  ],`,
    `  "reservePoints": [`,
    `    { "title": "...", "body": "..." },`,
    `    { "title": "...", "body": "..." }`,
    `  ]`,
    `}`,
  ]
    .filter(Boolean)
    .join("\n");
}

export async function generateImPointsWithSsotFallback(
  input: ImAiPointsInput,
  options?: { timeoutMs?: number },
): Promise<GenerateImPointsResult> {
  // 도메인 헌법 v1.2 (2027-01-01): IM은 항상 지번 전체·상세 공개 단일 모드이므로 레거시 strict_blind 요청이 들어와도 항상 상세 공개로 강제 정규화한다.
  const isStrictBlind = false;
  const strictBlindCtx = {
    isStrictBlind,
    rawBuildingTitle: input.title,
    rawTenantNames: input.tenantNames,
  };
  const scrubForBlindPrompt = (s?: string): string | undefined => {
    if (!s) return s;
    let out = stripLotNumberForPublicCopy(s);
    if (!isStrictBlind) return out;
    const rawTitle = String(input.title ?? "").trim();
    if (rawTitle.length >= 2) {
      out = out.replace(new RegExp(escapeRegExp(rawTitle), "g"), "대상 빌딩");
    }
    for (const tn of input.tenantNames ?? []) {
      const cleanTn = String(tn ?? "").trim();
      if (cleanTn.length >= 2) {
        out = out.replace(new RegExp(escapeRegExp(cleanTn), "g"), "임차 업종");
      }
    }
    return maskSpecificStationNamesForStrictBlind(out);
  };
  const factInput: WorkspaceImFactInput = isStrictBlind
    ? {
        ...input,
        title: "대상 빌딩",
        tenantNames: [],
        nearbyStationText: scrubForBlindPrompt(input.nearbyStationText),
        rentRollSummary: scrubForBlindPrompt(input.rentRollSummary),
        memoHighlights: scrubForBlindPrompt(input.memoHighlights),
      }
    : input;
  const factSheet = buildAuthoritativeImFactSheet(factInput);
  const rfContextText = `${String(input.rentRollSummary ?? "")} ${String(input.memoHighlights ?? "")}`;
  const hasOneTimeRfCue =
    factSheet.rentFreeAnnualDeductionManwon > 0 &&
    /(?:렌트\s*프리|무상\s*임대)[^|\n]{0,48}(?:최초|첫해|입주\s*첫해|일회성|1회성|1회\s*\d|\d{1,2}월\s*(?:말|초|중순|\d{1,2}일)?\s*까지|(?:20)?\d{2}[-./]\d{1,2}[-./]\d{1,2}\s*(?:까지|종료))|(?:최초|첫해|입주\s*첫해|일회성|1회성)[^|\n]{0,24}(?:렌트\s*프리|무상\s*임대)/.test(
      rfContextText,
    );
  const hasAnnualRfCue =
    factSheet.rentFreeAnnualDeductionManwon > 0 &&
    /(?:매년|(?:^|[\s(·,/|])연\s*\d+\s*개월)[^|\n]{0,24}(?:렌트\s*프리|무상\s*임대)|(?:렌트\s*프리|무상\s*임대)[^|\n]{0,24}(?:매년|(?:^|[\s(·,/|])연\s*\d+\s*개월)/.test(
      rfContextText,
    );
  const publishGateLiveFacts: LiveImNumericFacts = {
    askingPriceManwon: factSheet.askingPriceManwon,
    totalDepositManwon: factSheet.totalDepositManwon,
    totalRentManwon: factSheet.totalRentManwon,
    calculatedYield: factSheet.grossYieldPct,
    rentFreeAnnualDeductionManwon: factSheet.rentFreeAnnualDeductionManwon,
    rentFreeAdjustedYieldPct: factSheet.rentFreeAdjustedYieldPct,
    rentFreeIsOneTimeOrFirstYear: hasOneTimeRfCue,
    rentFreeHasMixedRecurrence: hasOneTimeRfCue && hasAnnualRfCue,
    capRatePct: factSheet.netYieldPct,
    gfaSqm: factSheet.gfaSqm,
  };
  const rawFallback = buildDeterministicImPointsFallback(factInput, factSheet);
  const seedHeadlines = (input.seedHeadlines ?? [])
    .map((s) => (isStrictBlind ? scrubForBlindPrompt(s) || "" : s).trim())
    .filter(Boolean)
    .slice(0, 3);
  const deterministicFallback =
    seedHeadlines.length > 0
      ? applySeedHeadlinesToFallback(rawFallback, seedHeadlines, factSheet.tenantPoolObjects, isStrictBlind)
      : rawFallback;

  const refBlock = await fetchDynamicImReferenceBlock({
    assetType: factSheet.inferredAssetType,
    priceBand: factSheet.goldenPriceBand,
    posture: factSheet.canonicalPosture,
    sectionType: "investment_thesis",
    address: input.address,
    buildingName: factInput.title,
    hasDealCardSeeds: seedHeadlines.length > 0,
    isStrictBlind,
    factHints: {
      hasRentFree: factSheet.rentFreeAnnualDeductionManwon > 0,
      hasJeonse: /전세(?!\s*(?:없|0|제외|미포함|아님))/.test(String(input.rentRollSummary ?? "")),
      hasPartialVacancy: Number(input.vacantCount ?? 0) > 0,
      isLowYield: factSheet.netYieldPct > 0 && factSheet.netYieldPct < 3.5,
      isMultiParcel: Number(input.parcelsCount ?? 0) >= 2,
      hasCornerRoad: Boolean(input.hasCornerRoad),
    },
  });

  const systemPrompt = buildImAiPointsSystemPrompt({
    ...refBlock,
    seedHeadlines,
    dealCardDealNote: input.dealCardDealNote,
    isStrictBlind,
  });
  const baseUserPrompt = [
    `[본건 사전 연산 SSOT 팩트 시트]`,
    factSheet.factSheetPromptBlock || `- 소재지: ${stripLotNumberForPublicCopy(input.address) || "미상"}`,
    factInput.memoHighlights
      ? `\n[중개 메모 핵심 특장점 (지번·연락처 제거 원문 — 입지/단차/공원 정면 등 고유 사실만 선별 반영)]\n${stripLotNumberForPublicCopy(factInput.memoHighlights).slice(0, 700)}`
      : "",
    seedHeadlines.length > 0
      ? `\n[딜카드 참고 주제 힌트 (문구는 정밀 제안서용으로 새로 작성)]\n${seedHeadlines.map((s, i) => `${i + 1}) ${s}`).join("\n")}`
      : "",
    ``,
    `위 본건 SSOT 팩트 시트에 근거하여 핵심 장점 3가지를 완결된 경어체 문장 JSON으로 작성하세요.`,
  ]
    .filter(Boolean)
    .join("\n");

  const temperature = isDeterministicLLMMode() ? 0 : 0.45;

  try {
    let repairFeedback = "";
    let candidatePoints: GeneratedImPoint[] | null = null;
    let candidateReservePoints: GeneratedImPoint[] = [];
    const deadline = options?.timeoutMs ? Date.now() + options.timeoutMs : 0;

    for (let attempt = 1; attempt <= 2; attempt++) {
      const remainingMs = deadline ? Math.max(3000, deadline - Date.now()) : undefined;
      if (attempt === 2 && deadline && deadline - Date.now() < 4500) {
        break;
      }
      const userPrompt = repairFeedback
        ? `${baseUserPrompt}\n\n${repairFeedback}`
        : baseUserPrompt;

      const llmResult = await callLLM(
        {
          systemPrompt,
          userPrompt,
          model: getModel("sol"),
          reasoningEffort: "low",
          temperature,
          maxTokens: 2000,
          responseFormat: "json_object",
        },
        { allowMock: false, ...(remainingMs ? { timeoutMs: remainingMs } : {}) },
      );

      if ((llmResult as { isMock?: boolean }).isMock) {
        return {
          source: "deterministic_fallback",
          points: sanitizeGeneratedPointsForBlind(deterministicFallback, strictBlindCtx),
          subPosture: factSheet.subPosture,
          warnings: [],
        };
      }

      const content = typeof llmResult.content === "string" ? llmResult.content.trim() : "";
      if (!content) {
        repairFeedback = "[자가 교정 지시] 직전 응답이 비어 있었습니다. 반드시 유효한 JSON 객체를 반환하세요.";
        continue;
      }

      let jsonObj: {
        points?: Array<{ title?: string; body?: string }>;
        reservePoints?: Array<{ title?: string; body?: string }>;
      };
      try {
        jsonObj = JSON.parse(content);
      } catch {
        repairFeedback = "[자가 교정 지시] 직전 응답이 유효한 JSON이 아니었습니다. 순수 JSON만 반환하세요.";
        continue;
      }

      const rawPoints = Array.isArray(jsonObj.points) ? jsonObj.points : [];
      if (rawPoints.length < 3) {
        repairFeedback = "[자가 교정 지시] 반드시 정확히 3개의 points 배열 원소를 반환하세요.";
        continue;
      }

      const normalizeRawPoint = (p: { title?: string; body?: string } | undefined, fallbackTitle: string, fallbackBody: string) => ({
        title: String(p?.title || fallbackTitle)
          .replace(/\s*[—–]\s*/g, " · ")
          .replace(/[.。]+$/u, "")
          .trim(),
        body: String(p?.body || fallbackBody)
          .replace(/\s+[—–]\s+/g, ", ")
          .trim(),
      });

      const normalizedPoints = rawPoints.slice(0, 3).map((p, idx) => {
        const ownBody = String(p?.body ?? "").trim();
        const hasOwnBody = ownBody.length >= 10;
        const rawSeed = (seedHeadlines[idx] || "").trim();
        // Wave 14B (ChatGPT T2-02 & Claude T2-05): Atomic { topic, headline, body } lock —
        // never graft a DealCard seedHeadline onto an unrelated topic body!
        const seedMatchesOwnBody =
          Boolean(rawSeed) &&
          hasOwnBody &&
          classifyImPointTopic(rawSeed) === classifyImPointTopic(ownBody);
        const fallbackTitle = seedMatchesOwnBody
          ? rawSeed
          : deterministicFallback[idx]?.title || `핵심 장점 ${idx + 1}`;
        return normalizeRawPoint(
          p,
          fallbackTitle,
          deterministicFallback[idx]?.body || "",
        );
      });
      const rawReserves = Array.isArray(jsonObj.reservePoints) ? jsonObj.reservePoints : [];
      candidateReservePoints = rawReserves
        .slice(0, 3)
        .map((p) => normalizeRawPoint(p, "", ""))
        .filter((p) => p.title.length >= 6 && p.body.length >= 20);

      const allUngrounded: string[] = [];
      const allFabricated: string[] = [];
      const allForbidden: string[] = [];
      let lengthExceeded = false;

      for (const pt of normalizedPoints) {
        const titleVal = validateImGeneratedCopy(pt.title, {
          numberContext: factSheet.numberAllowlistContext,
          tenantPoolSource: factSheet.tenantPoolObjects,
          maxChars: 28,
        });
        const bodyVal = validateImGeneratedCopy(pt.body, {
          numberContext: factSheet.numberAllowlistContext,
          tenantPoolSource: factSheet.tenantPoolObjects,
          maxChars: 110,
        });
        allUngrounded.push(...titleVal.ungroundedNumbers, ...bodyVal.ungroundedNumbers);
        allFabricated.push(...titleVal.fabricatedBrands, ...bodyVal.fabricatedBrands);
        allForbidden.push(...titleVal.forbiddenHits, ...bodyVal.forbiddenHits);
        const staleParity = detectStaleHighlightNumbers(
          { headline: pt.title, brief: pt.body },
          publishGateLiveFacts,
        );
        if (staleParity.unresolvedStale) {
          for (const st of staleParity.items) {
            allForbidden.push(
              `수치·문맥 불일치(${st.targetLabel}: '${st.token}' → '${st.expectedDisplay}'로 정확히 표기하세요)`,
            );
          }
        }
        if (
          publishGateLiveFacts.rentFreeIsOneTimeOrFirstYear &&
          hasStaleFinancialHighlight([{ headline: pt.title, brief: pt.body }], publishGateLiveFacts)
        ) {
          allForbidden.push(
            "일회성/첫해 렌트프리를 '연 N개월'·'연 X만 원 차감'으로 반복 표기 금지 — '첫해 N개월'·'첫해 X만 원 차감'으로 표기하세요",
          );
        }
        if (titleVal.exceedsLength || bodyVal.exceedsLength) {
          lengthExceeded = true;
        }
      }

      const craftCheck = evaluateEditorialCraftHardBlocks({
        kind: "im",
        hasRentFree: factSheet.rentFreeAnnualDeductionManwon > 0,
        highlights: normalizedPoints,
      });
      for (const d of craftCheck.defects) {
        allForbidden.push(`${d.reason} ("${d.quote}")`);
      }

      candidatePoints = normalizedPoints;

      const hasDefects =
        allUngrounded.length > 0 ||
        allFabricated.length > 0 ||
        allForbidden.length > 0 ||
        lengthExceeded;

      if (!hasDefects || attempt === 2) {
        break;
      }

      repairFeedback = buildImRepairFeedback({
        ungroundedNumbers: Array.from(new Set(allUngrounded)),
        fabricatedBrands: Array.from(new Set(allFabricated)),
        forbiddenHits: Array.from(new Set(allForbidden)),
        lengthNote: lengthExceeded
          ? "title은 10~26자(최대 28자) 이내 소제목으로, body는 42~95자(최대 110자) 이내 '~입니다/~습니다' 완결 경어체 1~2문장으로 작성하세요."
          : undefined,
      });
    }

    if (!candidatePoints || candidatePoints.length < 3) {
      return {
        source: "deterministic_fallback",
        points: sanitizeGeneratedPointsForBlind(deterministicFallback, strictBlindCtx),
        warnings: [],
      };
    }

    const expandedAllowlistContext = `${factSheet.numberAllowlistContext}\n${normalizeTerminology(factSheet.numberAllowlistContext).text}`;
    const warnings: string[] = [];

    const validateAndPolishSingle = async (
      pt: GeneratedImPoint,
    ): Promise<ImPointCandidateInput | null> => {
      const prePolishUngrounded = findNumbersNotInContext(
        `${pt.title} ${pt.body}`,
        expandedAllowlistContext,
      );
      if (prePolishUngrounded.length > 0) {
        warnings.push(
          `미근거 수치(${prePolishUngrounded.join(", ")})가 감지되어 검증 후보로 자동 대체되었습니다.`,
        );
        return null;
      }

      const polishedTitle = (
        await polishImCopyWithLexicon(pt.title, {
          tenantPoolSource: factSheet.tenantPoolObjects,
          isCompactHeadline: true,
          maxChars: 28,
        })
      ).replace(/[.。]+$/u, "");
      const polishedBody = await polishImCopyWithLexicon(pt.body, {
        tenantPoolSource: factSheet.tenantPoolObjects,
        isCompactHeadline: false,
        maxChars: 120,
      });
      if (!polishedTitle || !polishedBody) return null;

      const strippedSqmConversions = `${polishedTitle} ${polishedBody}`.replace(
        /\((?:약\s*)?[\d,.]+\s*㎡\)/g,
        "",
      );
      const residualUngrounded = findNumbersNotInContext(
        strippedSqmConversions,
        expandedAllowlistContext,
      );
      if (residualUngrounded.length > 0) {
        warnings.push(
          `미근거 수치(${residualUngrounded.join(", ")})가 감지되어 검증 후보로 자동 대체되었습니다.`,
        );
        return null;
      }

      const candidateTitleNorm =
        factSheet.rentFreeAnnualDeductionManwon > 0
          ? polishedTitle.replace(/무상임대/g, "렌트프리")
          : polishedTitle;
      const candidateBodyNorm =
        factSheet.rentFreeAnnualDeductionManwon > 0
          ? polishedBody.replace(/무상임대/g, "렌트프리")
          : polishedBody;

      const finalStaleParity = detectStaleHighlightNumbers(
        { headline: candidateTitleNorm, brief: candidateBodyNorm },
        publishGateLiveFacts,
      );
      if (
        finalStaleParity.unresolvedStale ||
        (publishGateLiveFacts.rentFreeIsOneTimeOrFirstYear &&
          hasStaleFinancialHighlight(
            [{ headline: candidateTitleNorm, brief: candidateBodyNorm }],
            publishGateLiveFacts,
          ))
      ) {
        warnings.push(
          `발행 게이트 수치·렌트프리 정합성 불일치(${finalStaleParity.staleTokens.join(", ") || "일회성 렌트프리 연간 오표기"})가 감지되어 검증 후보로 자동 대체되었습니다.`,
        );
        return null;
      }

      const styleCheck = inspectImCopyStyle({
        title: candidateTitleNorm,
        body: candidateBodyNorm,
      });
      if (styleCheck.hasHardBlock) {
        return null;
      }
      // Wave 14B (ChatGPT T2-02 & Claude T2-05): Atomic { topic, headline, body } coherence gate
      // Reject ANY mismatch where headline promises one domain topic while body discusses another.
      const titleIsRentFreeTopic = /렌트\s*프리|무상\s*임대/.test(candidateTitleNorm);
      const bodyMentionsRentFreeOrYield = /렌트\s*프리|무상|차감|수익률|월세|임대료/.test(candidateBodyNorm);
      const bodyIsPureJeonse = /전세\s*보증금/.test(candidateBodyNorm) && !/렌트\s*프리|무상/.test(candidateBodyNorm);
      if (titleIsRentFreeTopic && (!bodyMentionsRentFreeOrYield || bodyIsPureJeonse)) {
        return null;
      }
      const titleExplicitLocation =
        /(?:역\s*도보|역세권|더블역세권|도로\s*코너|양면\s*도로|대로변|입지|접근성)/.test(candidateTitleNorm) &&
        !/수익률|월세|보증금|전세|공실|명도|렌트\s*프리/.test(candidateTitleNorm);
      const bodyHasLocationAnchor =
        /(?:역|도보|도로|코너|입지|권역|대로|접면|접근|상권|거리|동\s|구\s|소재)/.test(candidateBodyNorm);
      if (titleExplicitLocation && !bodyHasLocationAnchor) {
        return null;
      }
      const titleExplicitYield =
        /(?:수익률|월세|월\s*임대료|임대수입|보증금)/.test(candidateTitleNorm) &&
        !/역\s*도보|입지|주차|승강기|명도/.test(candidateTitleNorm);
      const bodyHasYieldAnchor =
        /(?:수익률|월세|임대료|임대수입|보증금|렌트\s*프리|무상|현금흐름|전세)/.test(candidateBodyNorm);
      if (titleExplicitYield && !bodyHasYieldAnchor) {
        return null;
      }
      const titleExplicitLeaseRisk =
        /(?:명도|전세|공실|철거|인허가|퇴거)/.test(candidateTitleNorm) &&
        !/수익률|역세권|주차/.test(candidateTitleNorm);
      const bodyHasLeaseRiskAnchor =
        /(?:명도|전세|공실|철거|인허가|퇴거|만기|승계|임차|입주|착공|자가|미확인)/.test(candidateBodyNorm);
      if (titleExplicitLeaseRisk && !bodyHasLeaseRiskAnchor) {
        return null;
      }
      // ChatGPT T2-10 (R10): Do not pair a '전세·직접 사용' title with a pure '명도 소송' body that ignores both facts.
      if (
        /전세/.test(candidateTitleNorm) &&
        !/명도|소송/.test(candidateTitleNorm) &&
        !/전세|보증금/.test(candidateBodyNorm)
      ) {
        return null;
      }
      if (
        /(?:직접\s*사용|자가\s*사용)/.test(candidateTitleNorm) &&
        !/명도|소송/.test(candidateTitleNorm) &&
        !/(?:직접\s*사용|자가\s*사용|사옥|실사용)/.test(candidateBodyNorm)
      ) {
        return null;
      }
      const titleFloorM = candidateTitleNorm.match(/^(지하\s*\d+층|B\d+F?|\d+층)\b/);
      if (titleFloorM) {
        const tfNorm = titleFloorM[1].replace(/\s+/g, "").replace(/F$/i, "층");
        const bodyFloors = Array.from(candidateBodyNorm.matchAll(/(지하\s*\d+층|B\d+F?|\d+층)/g)).map((m) =>
          m[1].replace(/\s+/g, "").replace(/F$/i, "층"),
        );
        if (bodyFloors.length > 0 && !bodyFloors.includes(tfNorm)) {
          return null;
        }
      }

      return {
        title: candidateTitleNorm,
        body: candidateBodyNorm,
        source: "llm",
      };
    };

    const allLlmPoolRaw = [...candidatePoints.slice(0, 3), ...candidateReservePoints];
    const validatedLlmCandidates = (
      await Promise.all(allLlmPoolRaw.map((pt) => validateAndPolishSingle(pt)))
    ).filter((x): x is ImPointCandidateInput => x !== null);

    const fallbackInputs: [ImPointCandidateInput, ImPointCandidateInput, ImPointCandidateInput] = [
      { ...deterministicFallback[0], source: "fallback" },
      { ...deterministicFallback[1], source: "fallback" },
      { ...deterministicFallback[2], source: "fallback" },
    ];

    const effectiveSubPosture =
      (input.dealCardSubPosture as DealCardSubPosture | undefined) ??
      factSheet.subPosture ??
      "income_core";

    const reranked = rerankImInvestmentPoints({
      candidates: validatedLlmCandidates,
      fallbackPoints: fallbackInputs,
      subPosture: effectiveSubPosture,
      mandatoryConstraints: factSheet.mandatoryConstraints ?? [],
      injectedFewShotPhrases: refBlock.injectedFewShotPhrases ?? [],
    });

    const normalizedFinalPoints: GeneratedImPoint[] = reranked.top3.map((pt) => ({
      title: pt.title,
      body: pt.body,
    }));
    // ChatGPT T2-09 (R8): Deduplicate identical or near-identical bodies across Points 1~3
    const seenBodies = new Set<string>();
    for (let i = 0; i < normalizedFinalPoints.length; i++) {
      const bKey = normalizedFinalPoints[i].body.replace(/[\s·,.'"-]+/g, "");
      if (seenBodies.has(bKey)) {
        const unusedFallback = deterministicFallback.find((fb) => {
          const fk = fb.body.replace(/[\s·,.'"-]+/g, "");
          return fk.length > 0 && !seenBodies.has(fk);
        });
        if (unusedFallback) {
          normalizedFinalPoints[i] = { ...unusedFallback };
          seenBodies.add(unusedFallback.body.replace(/[\s·,.'"-]+/g, ""));
          continue;
        }
      }
      seenBodies.add(bKey);
    }
    const hasExpiryRiskInFacts = /만기\s*경과|30일\s*내\s*만기/.test(factSheet.factSheetPromptBlock || "");
    const combinedFinalText = normalizedFinalPoints.map((p) => `${p.title} ${p.body}`).join(" ");
    const hasExpiryInOutput = /만기\s*경과|단기\s*만기|30일\s*내\s*만기/.test(combinedFinalText);
    const fallbackPoint3 = deterministicFallback[2];
    if (
      hasExpiryRiskInFacts &&
      !hasExpiryInOutput &&
      fallbackPoint3 &&
      /만기\s*경과|단기\s*만기|30일\s*내\s*만기/.test(`${fallbackPoint3.title} ${fallbackPoint3.body}`)
    ) {
      normalizedFinalPoints[2] = fallbackPoint3;
    }

    const finalSanitized = sanitizeGeneratedPointsForBlind(normalizedFinalPoints, strictBlindCtx);
    const finalReserves = sanitizeGeneratedPointsForBlind(
      reranked.reserves.map((r) => ({ title: r.title, body: r.body })),
      strictBlindCtx,
    );

    return {
      source: "llm",
      points: finalSanitized,
      ...(finalReserves.length > 0 ? { reservePoints: finalReserves } : {}),
      subPosture: effectiveSubPosture,
      alreadyCoveredSlide2Summary: finalSanitized.map((p) => `${p.title}: ${p.body}`),
      warnings,
    };
  } catch (error: unknown) {
    if (error instanceof LLMMockNotAllowedError) {
      log.warn("[im/ai-points] Mock 응답 거부 — 결정론적 SSOT 폴백 전환:", error.message);
      return {
        source: "deterministic_fallback",
        points: sanitizeGeneratedPointsForBlind(deterministicFallback, strictBlindCtx),
        warnings: [],
      };
    }
    log.error("[im/ai-points] LLM 오류 — 결정론적 SSOT 폴백 전환:", error);
    return {
      source: "deterministic_fallback",
      points: sanitizeGeneratedPointsForBlind(deterministicFallback, strictBlindCtx),
      warnings: [],
    };
  }
}
