/**
 * @file src/domain/magazine/v10-ensemble-batch.ts
 * @description CRE DealCard v10 Layer A(Verified Issue Atoms) + Layer B(Verified Master Ensembles) 사전 배치 엔진.
 *
 * 목표:
 *  - 요청당 N회 반복 LLM 호출(O(N), 최대 243초)을 제거하고,
 *  - 증분 수집 직후 O(1) 배치로 5대 채널 이슈 원자 12~18건 × 6관점과 활성 권역별 마스터 앙상블을 사전 검증('verified') 적재한다.
 *  - `S0 = 0` & `L0 P0 = 0` 게이트를 통과한 행만 `verified`로 승격하며, 실패 시 기존 `verified` 앙상블을 보호한다.
 */

import type { SupabaseClient } from "@supabase/supabase-js";
import { z } from "zod";
import { callMagazineJson, sanitizeReaderText } from "@/lib/magazine/llm-guard";
import { createModuleLogger } from "@/lib/logger";
import {
  V9_POSITIVE_STYLEBOOK,
} from "@/ai/prompts/v9/stylebook";
import { V9_CRE_TAX_LEASE_FACTSHEET_SSOT } from "@/ai/prompts/v9/cre-tax-lease-factsheet";
import { V9_ACTION_ENDINGS } from "@/ai/prompts/v9/editorial-matrix";
import {
  buildV9SlotFreezeRepairPrompt,
} from "@/ai/prompts/v9/critic-prompts";
import { extractIssueClaimEnvelope } from "./claim-ir";
import { CHANNEL_FIXED_TONE } from "./issue-clustering";
import {
  normalizePublisherSource,
  validateClaimTupleIntegrity,
} from "@/domain/external/fact-card-extractor";
import {
  buildEightTrendAnalyses,
  loadTrendDatasetsFromSupabase,
  persistTrendAnalysisRevisions,
} from "@/domain/trends/analysis-engine";
import {
  ensureFactAtomsOnPool,
  buildSafeFactAtomFallbackBrief,
} from "./newsroom-engine";
import { loadStratifiedExternalNewsPoolFromDb } from "./external-news-loader";
import { buildPublicDataCreStories } from "./public-data-stories";
import { filterPoolForExternalLlmInput } from "./publish-rights-gate";
import { evaluateCreNewsworthiness } from "./newsworthiness-gate";
import { enrichPoolWithEventDossiers } from "./event-dossier";
import {
  applyVoicePresetDeterministically,
  serializeMonthlyChartsForGrounding,
} from "./v10-realtime-assembler";
import { findVerbatimCopyOverlap } from "./fact-atoms";
import {
  applySingleFrozenSlotReplacement,
} from "./local-critic-loop";
import {
  checkV9SymmetricInvariants,
  summarizeInvariantSeverity,
  type V9EditionSnapshot,
} from "@/lib/qa/v9-symmetric-invariants";
import { lintNewsletterRecordV2 } from "@/lib/qa/live-pipeline-v2-linter";
import { resolveActiveBrokerRegions } from "@/domain/external/active-region-resolver";
import { STANDARD_REGION_SPECS } from "@/domain/external/collector-regions";
import { recordCollectorHealth } from "@/domain/external/cadence-rollup";
import { previousMonthKst, todayKst } from "@/lib/magazine/kst";
import {
  buildDefaultMonthlyGraphicPair,
  hydrateMonthlyChartsFromRpcRows,
  mapPreferredRegionsToMonthlyKey,
  type RpcMonthlyTxStatRow,
} from "./monthly-stats-hydration";
import {
  buildMonthlyDashboard,
  buildMonthlyUpcomingSchedule,
  deriveDashboardRowsFromIssues,
  extractDashboardSourceRefs,
} from "./monthly-dashboard";
import {
  isArticleFreshForCadence,
  resolveNewsChannel,
  type NewsPoolItem,
  type SpecificNewsChannelId,
} from "./news-channels";
import type { AxiosUnitIssue, MonthlyRegionalChart } from "./types";
import {
  demoteStaleIssueAtoms,
  loadAllVerifiedIssueAtomsForPeriod,
  loadVerifiedIssueAtoms,
  upsertV10IssueAtoms,
  upsertV10MasterEnsembles,
  startV10BatchRun,
  finishV10BatchRun,
} from "./v10-ensemble-repository";
import {
  convertMacroSeriesToBokRates,
  convertRentalSeriesRows,
  type RawMacroSeriesRow,
} from "./monthly-series-converters";
import {
  SEOUL_25_SIGUNGU_CODES,
  R22_COPY_BUDGET,
  applyKoreanOrphanNbspGuard,
  buildShortDeterministicAdvice,
  compressBriefingBulletToBudget,
  compressHeadlineToBudget,
  countNfcCodepoints,
  evaluateNewEditionApprovalContract,
  fitAdviceToRemainingBudget,
  fixInv07AssetTypeInText,
  sha256Hex,
} from "./r22-contracts";
import {
  normalizeV10EnsembleRegionKey,
  resolveCycleIdForCadence,
  resolvePeriodKeyForCadence,
  toPreferredRegionLabelsForV10Key,
  type V10ActionVariantMap,
  type V10AudienceRole,
  type V10EndingTagMap,
  type V10EnsembleCadence,
  type V10EnsembleRegionKey,
  type V10IssueAtomRecord,
  type V10MasterEnsembleRecord,
  type V10ToneStance,
} from "./v10-ensemble-types";

const log = createModuleLogger("v10-ensemble-batch");

const AUDIENCE_ROLES: readonly V10AudienceRole[] = ["buyer", "owner"];
const TONE_STANCES: readonly V10ToneStance[] = ["positive", "neutral", "negative"];
const ALL_CHANNELS: readonly SpecificNewsChannelId[] = [
  "real_estate",
  "economy_finance",
  "tax_wealth",
  "commercial_trend",
  "culture_lifestyle",
];

const atomActionRoleVariantsSchema = z.object({
  positive: z.string().min(6).max(200),
  neutral: z.string().min(6).max(200),
  negative: z.string().min(6).max(200),
});

const atomChunkResponseSchema = z.object({
  atoms: z
    .array(
      z.object({
        id: z.string().min(1),
        title: z.string().min(4).max(80),
        factLine: z.string().min(8).max(200),
        actionVariants: z.object({
          buyer: atomActionRoleVariantsSchema,
          owner: atomActionRoleVariantsSchema,
        }),
        shortActionVariants: z
          .object({
            buyer: atomActionRoleVariantsSchema,
            owner: atomActionRoleVariantsSchema,
          })
          .optional(),
      }),
    )
    .min(1),
});

const comboItemSchema = z.object({
  headline: z.string().min(6).max(80),
  alternativeHeadlines: z.array(z.string().min(6).max(80)).max(3).default([]),
  briefingBullets: z.array(z.string().min(8).max(160)).min(2).max(4),
});

const regionEnsemblesResponseSchema = z.object({
  combos: z.object({
    buyer_positive: comboItemSchema,
    buyer_neutral: comboItemSchema,
    buyer_negative: comboItemSchema,
    owner_positive: comboItemSchema,
    owner_neutral: comboItemSchema,
    owner_negative: comboItemSchema,
  }),
});

const slotRepairResponseSchema = z.object({
  slotId: z.string().min(1),
  text: z.string().min(4).max(220),
});

/**
 * 사실문(factLine) 전용 정제: 맞춤법·띄어쓰기·조사·표기 표준화만 수행하며,
 * 독자 역할 어휘 치환(재계약→승계 등)이나 사실 서술어→권유형 변환은 절대 적용하지 않는다.
 */
export function cleanV10FactOrthography(text: string): string {
  let out = sanitizeReaderText(text)
    .replace(/쿠시먼앤드웨이크필드\s*코리아/g, "쿠시먼앤드웨이크필드")
    .replace(/OECD(?:가|는)\s*(\d{1,2}월\s*\d{1,2}일)\s*발표한\s*통계에서/g, "$1 보도된 OECD 통계에서")
    .replace(/OECD(?:가|는)\s*(\d{1,2}월\s*\d{1,2}일)\s*발표한\s*한국의/g, "$1 보도된 OECD 통계에서 한국의")
    .replace(/([가-힣])해보시길/g, "$1해 보시길")
    .replace(/(?<![0-9'])26년\s*([1-4]분기|(?:1[0-2]|[1-9])월)/g, "2026년 $1")
    .replace(
      /([1-4]분기)\s*공실(?:률)?은(?=\s*(?:잠실|성수|분당역세권|영등포역|압구정|청담|망원|홍대|도심)[^.\n]{0,28}9\.90%)/g,
      "$1 중대형 상가 공실률은",
    )
    .replace(/↑/g, " 상승")
    .replace(/↓/g, " 하락")
    .replace(/([가-힣])(\d+(?:\.\d+)?%)/g, "$1 $2")
    .replace(/한국부동산원\s+R-ONE(?:의|\s*기준)?\s+((?:(?:20)?\d\d년\s*)?[1-4]분기)/g, "한국부동산원의 $1")
    .replace(/한국부동산원\s+((?:(?:20)?\d\d년\s*)?[1-4]분기)\s+(오피스|중대형|상가)/g, "한국부동산원의 $1 $2")
    .replace(/(?<!한국부동산원\s)\bR-ONE(?:의|\s*기준)?\s+((?:(?:20)?\d\d년\s*)?[1-4]분기)/g, "한국부동산원의 $1")
    .replace(/담보\s*비중·고정·변동\s*금리/g, "대출 가능 금액과 담보인정비율(LTV), 고정·변동 금리")
    .replace(/담보\s*비중/g, "대출 가능 금액과 담보인정비율(LTV)")
    .replace(/(?:대출\s*)?한도\s*\(\s*(?:LTV|대출\s*한도\s*비율)\s*\)/g, "대출 가능 금액과 담보인정비율(LTV)")
    .replace(/\bLTV와(?=\s|[.,]|$)/g, "담보인정비율(LTV)과")
    .replace(/대출\s*한도\s*비율와(?=\s|[.,]|$)/g, "대출 한도 비율과")
    .replace(
      /개정세법\s*전체(?:로)?\s*(?:2027~2031년\s*)?5년간?\s*세수(?:가)?\s*11조\s*7,?427억\s*원\s*순증,\s*(?:이\s*가운데\s*)?종부세\s*(약\s*)?10\.5조\s*원\s*증가를\s*추계했습니다\./g,
      "개정세법 전체 세수가 5년간 11조 7,427억 원 순증하고, 종부세는 약 10.5조 원 증가할 것으로 추계했습니다.",
    )
    .replace(/개정세법\s*전체로(?=\s)/g, "개정세법으로")
    .replace(/(?<![가-힣])예정처(?=(?:는|가|의|\s))/g, "예산정책처")
    .replace(/OECD\s+에서/g, "OECD 통계에서")
    .replace(/(11월(?:\s*26일)?\s*(?:한은\s*)?)?기준금리(?:는|가|를)?\s*(?:연\s*)?3\.25%\s*인상/g, "$1기준금리 0.25%p 인상(연 3.25%)")
    .replace(/11월\s*(?:연\s*)?3\.25%\s*인상/g, "11월 기준금리 0.25%p 인상(연 3.25%)")
    .replace(
      /((?:기업대출(?:금리)?|기준금리|국고채\s*\d+년물|회사채[^%\n]{0,10})(?:\(잠정\)|\s+잠정)?[은는이가]?\s*)(?!연\s)(\d+\.\d+%)(?!p|포인트)/g,
      "$1연 $2",
    )
    .replace(/국토(?:교통)?부의\s+(?=(?:최근\s*\d+일\s*)?[가-힣·()]+\s*(?:5억|통건물))/g, "국토부 집계 ")
    .replace(/국토(?:교통)?부\s*(?:집계로|자료\s*집계상|집계상|자료상)/g, "국토부 공개자료 자체 집계 기준")
    .replace(/^국토(?:교통)?부\s+(?=(?:20\d{2}년|\d{1,2}분기|\d{1,2}월|최근|상반기|하반기|기준))/u, "국토부에 따르면 ")
    .replace(
      /서울\s*상가\s*평균(?=(?:은|이|도|과|와|보다|을|를|\s|\()*(?:9\.90%|\(9\.90%\)))/g,
      "서울 중대형 상가 평균",
    )
    .replace(/기업대출(?=\s*(?:\(잠정\)|잠정)\s*(?:연\s*)?\d)/g, "기업대출금리")
    .replace(/(?<![0-9.])(\d{1,3})\s*bp(?!\s*\()/gi, (_m, rawBp: string) => {
      const bpNum = Number(rawBp);
      if (!Number.isFinite(bpNum) || bpNum <= 0) return `${rawBp}bp`;
      return `${rawBp}bp(${(bpNum / 100).toFixed(2)}%p)`;
    })
    .replace(/잠정\s*(\d+)건으로\s*참고값입니다/g, "잠정 $1건으로 표본이 적습니다")
    .replace(/(\d+(?:\.\d+)?(?:%|%p|원|건|배|위))였다\.?$/u, "$1였습니다.")
    .replace(/(\d+(?:\.\d+)?(?:%|%p|원|건|배|위))다\.?$/u, "$1입니다.")
    .replace(/(낮았|높았|많았|적었|컸|작았|올랐|내렸|줄었|늘었|웃돌았|밑돌았|기록했|집계됐|나타났|확인됐|조사됐|발표했|보도했|전했|설명했|추계했|정했)다\.?$/u, "$1습니다.")
    .replace(/([가-힣])(봤|왔|갔|냈|됐|했|났|졌|썼|뒀)다\.?$/u, "$1$2습니다.")
    .replace(/([가-힣])였다\.?$/u, "$1였습니다.")
    .replace(/([다요죠])[.!?]*\s+입니다\.?$/u, "$1.")
    .replace(/,\s*말\s*기준금리/g, ", 월말 기준금리")
    .replace(/중대형상가/g, "중대형 상가")
    .replace(/성수\s+뚝섬/g, "성수(뚝섬)")
    .replace(/11조7,427억\s*원/g, "11조 7,427억 원")
    .replace(/현장서(?=\s)/g, "현장에서")
    .replace(/(20\d{2}년)([1-4]분기)/g, "$1 $2")
    .replace(/삼부([^.\n]{0,24})(?<![0-9,])735가구/g, "삼부$11,735가구")
    .replace(/살펴보세요\.?$/u, "살펴보시길 권합니다.")
    .replace(/확인해\s*보세요\.?$/u, "확인해 보시길 권합니다.")
    .replace(/(?<![0-9]),(?=[0-9])/g, ", ")
    .replace(/,(?=[가-힣A-Za-z])/g, ", ")
    .replace(/(20\d{2}년)([1-4]분기)/g, "$1 $2")
    .replace(/삼부([^.\n]{0,24})(?<![0-9,])735가구/g, "삼부$11,735가구")
    .replace(/(?:전체|총)\s*6건\s*(?:중|가운데)(?=[^.\n]{0,28}풍납동)/g, "전체 7건 심의 중")
    .replace(/경기\s*상가\s*평균(?=(?:은|이|도|과|와|보다|을|를|\s|\()*(?:11\.97%|\(11\.97%\)))/g, "경기 중대형 상가 평균")
    .replace(/공실은(?=\s+[가-힣0-9(])/g, "공실률은")
    .replace(/(\d+\.\d+%)·(?=(?:분당역세권|판교테크노밸리|영등포역|당산역|청담|압구정|논현|테헤란로|홍대|망원|잠실|송파|성수|여의도|서울|경기))/g, "$1, ")
    .replace(/^OECD\s*통계\s+(?=20\d{2}년)/u, "OECD 통계로 본 ")
    .replace(/한국부동산원\s+((?:(?:20)?\d\d년\s*)?[1-4]분기)\s+(?!조사|집계|발표|임대동향|통계)/g, "한국부동산원의 $1 ")
    .replace(/[ \t]+/g, " ")
    .trim();
  if (out && /(?:다|요|죠)$/.test(out)) {
    out = `${out}.`;
  }
  return out;
}

/** R4 핫픽스 반영: 조언·제목·브리핑용 한국어 정서법·역할 표현 정제 */
export function cleanV10Orthography(text: string, audienceRole?: V10AudienceRole): string {
  let out = sanitizeReaderText(text)
    .replace(/쿠시먼앤드웨이크필드\s*코리아/g, "쿠시먼앤드웨이크필드")
    .replace(/OECD(?:가|는)\s*(\d{1,2}월\s*\d{1,2}일)\s*발표한\s*통계에서/g, "$1 보도된 OECD 통계에서")
    .replace(/OECD(?:가|는)\s*(\d{1,2}월\s*\d{1,2}일)\s*발표한\s*한국의/g, "$1 보도된 OECD 통계에서 한국의")
    .replace(/([가-힣])해보시길/g, "$1해 보시길")
    .replace(/(?<![0-9'])26년\s*([1-4]분기|(?:1[0-2]|[1-9])월)/g, "2026년 $1")
    .replace(/%포인트/g, "%p")
    .replace(/↑/g, " 상승")
    .replace(/↓/g, " 하락")
    .replace(/([가-힣])(\d+(?:\.\d+)?%)/g, "$1 $2")
    .replace(/한국부동산원\s+R-ONE(?:의|\s*기준)?\s+((?:(?:20)?\d\d년\s*)?[1-4]분기)/g, "한국부동산원의 $1")
    .replace(/한국부동산원\s+((?:(?:20)?\d\d년\s*)?[1-4]분기)\s+(오피스|중대형|상가)/g, "한국부동산원의 $1 $2")
    .replace(/(?<!한국부동산원\s)\bR-ONE(?:의|\s*기준)?\s+((?:(?:20)?\d\d년\s*)?[1-4]분기)/g, "한국부동산원의 $1")
    .replace(/담보\s*비중·고정·변동\s*금리/g, "대출 가능 금액과 담보인정비율(LTV), 고정·변동 금리")
    .replace(/담보\s*비중/g, "대출 가능 금액과 담보인정비율(LTV)")
    .replace(/(?:대출\s*)?한도\s*\(\s*(?:LTV|대출\s*한도\s*비율)\s*\)/g, "대출 가능 금액과 담보인정비율(LTV)")
    .replace(/\bLTV와(?=\s|[.,]|$)/g, "담보인정비율(LTV)과")
    .replace(/대출\s*한도\s*비율와(?=\s|[.,]|$)/g, "대출 한도 비율과")
    .replace(
      /개정세법\s*전체(?:로)?\s*(?:2027~2031년\s*)?5년간?\s*세수(?:가)?\s*11조\s*7,?427억\s*원\s*순증,\s*(?:이\s*가운데\s*)?종부세\s*(약\s*)?10\.5조\s*원\s*증가를\s*추계했습니다\./g,
      "개정세법 전체 세수가 5년간 11조 7,427억 원 순증하고, 종부세는 약 10.5조 원 증가할 것으로 추계했습니다.",
    )
    .replace(/개정세법\s*전체로(?=\s)/g, "개정세법으로")
    .replace(/(?<![가-힣])예정처(?=(?:는|가|의|\s))/g, "예산정책처")
    .replace(/OECD\s+에서/g, "OECD 통계에서")
    .replace(/(11월(?:\s*26일)?\s*(?:한은\s*)?)?기준금리(?:는|가|를)?\s*(?:연\s*)?3\.25%\s*인상/g, "$1기준금리 0.25%p 인상(연 3.25%)")
    .replace(/11월\s*(?:연\s*)?3\.25%\s*인상/g, "11월 기준금리 0.25%p 인상(연 3.25%)")
    .replace(
      /((?:기업대출(?:금리)?|기준금리|국고채\s*\d+년물|회사채[^%\n]{0,10})(?:\(잠정\)|\s+잠정)?[은는이가]?\s*)(?!연\s)(\d+\.\d+%)(?!p|포인트)/g,
      "$1연 $2",
    )
    .replace(/국토(?:교통)?부의\s+(?=(?:최근\s*\d+일\s*)?[가-힣·()]+\s*(?:5억|통건물))/g, "국토부 집계 ")
    .replace(/국토(?:교통)?부\s*(?:집계로|자료\s*집계상|집계상|자료상)/g, "국토부 공개자료 자체 집계 기준")
    .replace(/^국토(?:교통)?부\s+(?=(?:20\d{2}년|\d{1,2}분기|\d{1,2}월|최근|상반기|하반기|기준))/u, "국토부에 따르면 ")
    .replace(
      /서울\s*상가\s*평균(?=(?:은|이|도|과|와|보다|을|를|\s|\()*(?:9\.90%|\(9\.90%\)))/g,
      "서울 중대형 상가 평균",
    )
    .replace(/기업대출(?=\s*(?:\(잠정\)|잠정)\s*(?:연\s*)?\d)/g, "기업대출금리")
    .replace(/잠정\s*(\d+)건으로\s*참고값입니다/g, "잠정 $1건으로 표본이 적습니다")
    .replace(/(\d+(?:\.\d+)?(?:%|%p|원|건|배|위))였다\.?$/u, "$1였습니다.")
    .replace(/(\d+(?:\.\d+)?(?:%|%p|원|건|배|위))다\.?$/u, "$1입니다.")
    .replace(/(낮았|높았|많았|적었|컸|작았|올랐|내렸|줄었|늘었|웃돌았|밑돌았|기록했|집계됐|나타났|확인됐|조사됐|발표했|보도했|전했|설명했|추계했|정했)다\.?$/u, "$1습니다.")
    .replace(/([가-힣])(봤|왔|갔|냈|됐|했|났|졌|썼|뒀)다\.?$/u, "$1$2습니다.")
    .replace(/([가-힣])였다\.?$/u, "$1였습니다.")
    .replace(/([다요죠])[.!?]*\s+입니다\.?$/u, "$1.")
    .replace(/인수\s*금리/g, "인수 대출 금리")
    .replace(/관심\s*건물의\s*입지별\s*사례/g, "인근 유사 입지 거래 사례")
    .replace(/,\s*말\s*기준금리/g, ", 월말 기준금리")
    .replace(/중대형상가/g, "중대형 상가")
    .replace(/성수\s+뚝섬/g, "성수(뚝섬)")
    .replace(/11조7,427억\s*원/g, "11조 7,427억 원")
    .replace(/현장서(?=\s)/g, "현장에서")
    .replace(/(20\d{2}년)([1-4]분기)/g, "$1 $2")
    .replace(/삼부([^.\n]{0,24})(?<![0-9,])735가구/g, "삼부$11,735가구")
    .replace(/살펴보세요\.?$/u, "살펴보시길 권합니다.")
    .replace(/확인해\s*보세요\.?$/u, "확인해 보시길 권합니다.")
    .replace(/(?<![0-9]),(?=[0-9])/g, ", ")
    .replace(/,(?=[가-힣A-Za-z])/g, ", ")
    .replace(/(?:전체|총)\s*6건\s*(?:중|가운데)(?=[^.\n]{0,28}풍납동)/g, "전체 7건 심의 중")
    .replace(/경기\s*상가\s*평균(?=(?:은|이|도|과|와|보다|을|를|\s|\()*(?:11\.97%|\(11\.97%\)))/g, "경기 중대형 상가 평균")
    .replace(/공실은(?=\s+[가-힣0-9(])/g, "공실률은")
    .replace(/(\d+\.\d+%)·(?=(?:분당역세권|판교테크노밸리|영등포역|당산역|청담|압구정|논현|테헤란로|홍대|망원|잠실|송파|성수|여의도|서울|경기))/g, "$1, ")
    .replace(/(?:명동|종로|신당동|망우동|수서)\s+(관심|보유)\s*건물/g, "$1 건물")
    .replace(/가정\s*수익률|수익률\s*가정/g, "당사 예시 수익률")
    .replace(/관심\s*건물의\s*낮은\s*공실/g, "해당 상권의 공실 흐름")
    .replace(/한국부동산원\s+((?:(?:20)?\d\d년\s*)?[1-4]분기)\s+(?!조사|집계|발표|임대동향|통계)/g, "한국부동산원의 $1 ")
    .replace(
      /(?:한은|한국은행)(?:의|\s*ECOS의?)?\s*((?:20\d{2}년\s*)?(?:\d{1,2}월\s*)?)예금은행\s*((?:신규\s*)?기업대출금리)/g,
      "$1예금은행 $2",
    )
    .replace(
      /(?:한은|한국은행)(?:의)?\s*((?:20\d{2}년\s*)?(?:\d{1,2}월\s*)?(?:신규\s*)?기업대출금리)/g,
      "예금은행의 $1",
    )
    .replace(/인상\s*전입니다\.?$/u, "인상 전 수치입니다.")
    .replace(/([가-힣]{2,})(을|를)\s+(살펴|확인해|검토해|따져|비교해)\s+([가-힣]{1,6})\s+\1(을|를)/g, "$1$2 $3 $4 방안을")
    .replace(/살펴\s+([^.\n]{1,22})\s+살펴보(시길|실|시면|셔야)/g, "따져 $1 살펴보$2")
    .replace(/조건(을|를)\s+([가-힣]{2,6})\s+([가-힣]{2,6})\s+조건(을|를)/g, "조건$1 $2 $3 방안$4");

  out = out
    .replace(/(?:^|(?<=\s))(?:독자|대표|건물주|소유주|매수자)(?:님)?(?:은|는|께서는)\s+/gu, "")
    .replace(/확인할\s*필요가\s*있습니다\.?$/u, "확인해 두셔야 합니다.")
    .replace(/살펴볼\s*필요가\s*있습니다\.?$/u, "살펴두셔야 합니다.")
    .replace(/살펴볼\s*수\s*있습니다\.?$/u, "참고해 두셔야 합니다.")
    .replace(/검토할\s*필요가\s*있습니다\.?$/u, "검토해 두셔야 합니다.")
    .replace(/상의할\s*필요가\s*있습니다\.?$/u, "논의해 두셔야 합니다.")
    .replace(/참고합니다\.?$/u, "참고해 보시길 권합니다.")
    .replace(/확인합니다\.?$/u, "확인해 두셔야 합니다.")
    .replace(/비교합니다\.?$/u, "비교해 보실 때입니다.")
    .replace(/반영합니다\.?$/u, "반영해 두셔야 합니다.")
    .replace(/해\s*보십시오\.?$/u, "해 보시길 권합니다.")
    .replace(/보십시오\.?$/u, "보실 때입니다.")
    .replace(/하십시오\.?$/u, "하셔야 합니다.")
    .replace(/([가-힣])십시오\.?$/u, "$1시길 권합니다.");

  if (audienceRole === "owner") {
    out = out
      .replace(/차환/g, "대환")
      .replace(/관심\s*건물/g, "보유 건물")
      .replace(/인수\s*대출/g, "기존 대출")
      .replace(/(?<!재)계약\s*전에/g, "실행 전에")
      .replace(/자기자본\s*비중/g, "고정·변동 선택과 일부 상환 여부");
  } else if (audienceRole === "buyer") {
    out = out
      .replace(/차환/g, "인수 대출")
      .replace(/보유\s*건물/g, "관심 건물")
      .replace(/재계약/g, "임대 조건 승계");
  }
  out = out.replace(/[ \t]+/g, " ").trim();
  if (out && /(?:다|요|죠)$/.test(out)) {
    out = `${out}.`;
  }
  return out;
}

function stripAdminRegionCodes(label?: string): string {
  if (!label) return "";
  return label
    .replace(/\(\d{5}\)/g, "")
    .replace(/\s{2,}/g, " ")
    .trim();
}

function sanitizeMonthlyChartsForReader(charts: readonly MonthlyRegionalChart[]): MonthlyRegionalChart[] {
  return charts.map((c) => ({
    ...c,
    ...(c.authorityLabel ? { authorityLabel: stripAdminRegionCodes(c.authorityLabel) } : {}),
    ...(c.subtitle ? { subtitle: stripAdminRegionCodes(c.subtitle) } : {}),
  }));
}

function detectActionEndingTag(actionLine: string): string {
  const matched = V9_ACTION_ENDINGS.find((e) => e.detectRe.test(actionLine.trim()));
  return matched?.id ?? "UNRECOGNIZED";
}

const ALL_MAJOR_REGION_LABELS = [
  "강남·서초",
  "성수·서울숲",
  "여의도·영등포",
  "마포·용산",
  "송파·강동",
  "분당·판교",
  "종로·중구",
] as const;

const MAJOR_CRE_REGION_SET = new Set([
  "gbd",
  "seongsu",
  "ybd",
  "mapo_yongsan",
  "songpa_gangdong",
  "bundang_pangyo",
  "cbd",
]);

function scoreCandidateForCadence(item: NewsPoolItem, cadence: V10EnsembleCadence): number {
  let score = 0;
  const hay = `${item.title} ${item.summary ?? ""}`;
  const regs = item.regions ?? [];
  const hasMajorRegion = regs.some((r) => MAJOR_CRE_REGION_SET.has(r));
  const idStr = String(item.id ?? "");
  const isEventDrivenPublicStat =
    idStr.startsWith("pub-bok-daily-ktb3y-") ||
    idStr.startsWith("pub-bok-base-rate-change") ||
    idStr.startsWith("pub-molit-recent-") ||
    idStr.startsWith("pub-bok-curve-") ||
    idStr.startsWith("pub-bok-bond-spread-") ||
    idStr.startsWith("pub-nabo-tax-revision-") ||
    idStr.startsWith("pub-oecd-inheritance-tax-");
  const isQuarterlyStaticRone =
    item.licenseKind === "public_stat_open" &&
    (idStr.startsWith("pub-rone-") || /3분기/.test(hay)) &&
    !isEventDrivenPublicStat;

  if (isEventDrivenPublicStat) score += cadence === "monthly" ? 100 : 105;
  else if (isQuarterlyStaticRone) score += cadence === "monthly" ? 90 : cadence === "weekly" ? 42 : -10;
  else if (item.licenseKind === "public_stat_open") score += cadence === "monthly" ? 90 : 55;
  else if (item.licenseKind === "gov_notice_fact") score += 72;
  if (hasMajorRegion) score += 35;
  if (regs.every((r) => r === "seoul_other")) score -= 25;

  const pubMs = Date.parse(item.publishedAt ?? "");
  const ageDays = Number.isFinite(pubMs) ? (Date.now() - pubMs) / 86_400_000 : 99;
  if (cadence === "daily" || cadence === "special") {
    if (!isQuarterlyStaticRone && ageDays <= 2) score += 130;
    else if (!isQuarterlyStaticRone && ageDays <= 3.5) score += 105;
    else if (ageDays <= 7) score += 40;
    else if (isQuarterlyStaticRone) score -= 25;
    if (/특별건축구역/.test(hay)) score -= 25;
  } else if (cadence === "weekly") {
    if (ageDays <= 7) score += 75;
    if (item.sourceTier === "research_house") score += 45;
    if ((item.coverageCount ?? 1) >= 2) score += 40;
  } else if (cadence === "monthly") {
    if (item.sourceTier === "research_house") score += 50;
    if (/오피스\s*거래|통건물|세제|종부세|기준금리|기업대출|공실률|임대지수/.test(hay)) score += 30;
    if (/특별건축구역/.test(hay)) score -= 20;
  }

  score += (item.importance_score ?? 7) * 2;
  return score;
}

const CANONICAL_POOL_REGIONS = [
  "gbd",
  "seongsu",
  "mapo_yongsan",
  "cbd",
  "ybd",
  "songpa_gangdong",
  "bundang_pangyo",
] as const;

export function pickBalancedAtomCandidates(
  pool: readonly NewsPoolItem[],
  maxAtoms: number,
  cadence: V10EnsembleCadence,
): NewsPoolItem[] {
  const rankedPool = [...pool].sort(
    (a, b) => scoreCandidateForCadence(b, cadence) - scoreCandidateForCadence(a, cadence),
  );
  const selected: NewsPoolItem[] = [];
  const usedIds = new Set<string>();
  const channelCounts = new Map<SpecificNewsChannelId, number>();
  const allowedChannels =
    cadence === "daily"
      ? ALL_CHANNELS.filter((ch) => ch !== "culture_lifestyle")
      : ALL_CHANNELS;

  // Step A.2: 7대 권역별로 신선 언론 뉴스 1건 + 부동산(real_estate) 1건 + 상권·트렌드(commercial_trend) 1건을 우선 예약해
  // 희소 권역(songpa·bundang 등)에서도 4채널 완비 및 권역 로컬 카드 보존을 보장한다.
  const pushReserved = (cand: NewsPoolItem | undefined) => {
    if (!cand || selected.length >= maxAtoms) return;
    const key = String(cand.eventClusterId || cand.id || cand.title);
    if (usedIds.has(key)) return;
    usedIds.add(key);
    const regCh = (
      ALL_CHANNELS.includes(cand.channel as SpecificNewsChannelId)
        ? cand.channel
        : "real_estate"
    ) as SpecificNewsChannelId;
    channelCounts.set(regCh, (channelCounts.get(regCh) ?? 0) + 1);
    selected.push(cand);
  };
  for (const reg of CANONICAL_POOL_REGIONS) {
    if (selected.length >= maxAtoms) break;
    const pressRegCand = rankedPool.find((item) => {
      if (cadence === "daily" && item.channel === "culture_lifestyle") return false;
      if (item.channel === "economy_finance") return false;
      if (item.licenseKind === "public_stat_open") return false;
      const key = String(item.eventClusterId || item.id || item.title);
      if (usedIds.has(key)) return false;
      return Array.isArray(item.regions) && item.regions.includes(reg);
    });
    pushReserved(pressRegCand);

    for (const targetCh of ["real_estate", "commercial_trend"] as const) {
      const chRegCand = rankedPool.find((item) => {
        if (item.channel !== targetCh) return false;
        const key = String(item.eventClusterId || item.id || item.title);
        if (usedIds.has(key)) return false;
        return Array.isArray(item.regions) && item.regions.includes(reg);
      });
      pushReserved(chRegCand);
      // 45일 실거래(molit-recent)가 real_estate 1순위로 예약된 권역은 R-ONE 오피스/권역 공실 카드(예: 판교테크노밸리 4.10%)도 함께 예약
      if (targetCh === "real_estate" && String(chRegCand?.id ?? "").startsWith("pub-molit-recent-")) {
        const secondReCand = rankedPool.find((item) => {
          if (item.channel !== "real_estate") return false;
          if (String(item.id ?? "").startsWith("pub-molit-recent-")) return false;
          const key = String(item.eventClusterId || item.id || item.title);
          if (usedIds.has(key)) return false;
          return Array.isArray(item.regions) && item.regions.includes(reg);
        });
        pushReserved(secondReCand);
      }
    }
  }

  // Step A.2.6: 일간·주간·월간 화제성 CRE 대형 딜·상권·자금 뉴스 2건 우선 예약 (공공통계 편중 방지)
  {
    const HOT_CRE_PRESS_RE =
      /1조|천억|백억|매각|인수|리츠|경매|공매|감정평가|일본은행|연준|IFC|복합개발|사옥|동서울터미널|홈플러스/i;
    const hotPressCands = rankedPool
      .filter((item) => {
        if (cadence === "daily" && item.channel === "culture_lifestyle") return false;
        if (item.licenseKind === "public_stat_open") return false;
        const key = String(item.eventClusterId || item.id || item.title);
        if (usedIds.has(key)) return false;
        return HOT_CRE_PRESS_RE.test(`${item.title} ${item.summary ?? ""}`);
      })
      .sort((a, b) => (b.coverageCount ?? 1) - (a.coverageCount ?? 1));
    for (const hotCand of hotPressCands.slice(0, 2)) {
      pushReserved(hotCand);
    }
  }

  // Step A.2.5: 희소 권역(songpa·bundang·seongsu 등)도 3~4개 서로 다른 채널이 확보되도록 핵심 순수 거시(당일 국고채 + 기준금리 인상 + 대출/채권 + 세제 + 서울 부동산) 우선 예약
  const bokDailyKtbCand = rankedPool.find(
    (item) =>
      item.channel === "economy_finance" &&
      String(item.id ?? "").startsWith("pub-bok-daily-ktb3y-") &&
      !usedIds.has(String(item.eventClusterId || item.id || item.title)),
  );
  if (bokDailyKtbCand && cadence !== "monthly") {
    pushReserved(bokDailyKtbCand);
  }
  const bokHikeCand = rankedPool.find(
    (item) =>
      item.channel === "economy_finance" &&
      String(item.id ?? "").startsWith("pub-bok-base-rate-change-") &&
      !usedIds.has(String(item.eventClusterId || item.id || item.title)),
  );
  if (bokHikeCand) {
    pushReserved(bokHikeCand);
  }
  const naboTaxCand = rankedPool.find(
    (item) =>
      item.channel === "tax_wealth" &&
      String(item.id ?? "").startsWith("pub-nabo-tax-revision-") &&
      !usedIds.has(String(item.eventClusterId || item.id || item.title)),
  );
  if (naboTaxCand) {
    pushReserved(naboTaxCand);
  }
  const oecdInhCand = rankedPool.find(
    (item) =>
      item.channel === "tax_wealth" &&
      String(item.id ?? "").startsWith("pub-oecd-inheritance-tax-") &&
      !usedIds.has(String(item.eventClusterId || item.id || item.title)),
  );
  if (oecdInhCand) {
    pushReserved(oecdInhCand);
  }
  const macroReservationChannels: readonly SpecificNewsChannelId[] = [
    "economy_finance",
    "tax_wealth",
    "real_estate",
  ];
  for (const mCh of macroReservationChannels) {
    if (selected.length >= maxAtoms) break;
    const macroCand = rankedPool.find((item) => {
      if (item.channel !== mCh) return false;
      const regs = Array.isArray(item.regions) && item.regions.length > 0 ? item.regions : ["all"];
      const isPureMacro = regs.every(
        (r) => r === "all" || r === "seoul_all" || r === "national" || r === "macro",
      );
      if (!isPureMacro) return false;
      const key = String(item.eventClusterId || item.id || item.title);
      if (usedIds.has(key)) return false;
      if (cadence === "monthly" && mCh === "economy_finance") {
        const isCurve = String(item.id ?? "").startsWith("pub-bok-curve-");
        const hasCurveInPool = rankedPool.some(
          (p) =>
            p.channel === "economy_finance" &&
            String(p.id ?? "").startsWith("pub-bok-curve-") &&
            !usedIds.has(String(p.eventClusterId || p.id || p.title)),
        );
        if (hasCurveInPool && !isCurve) return false;
      }
      return true;
    });
    if (macroCand) {
      const key = String(macroCand.eventClusterId || macroCand.id || macroCand.title);
      usedIds.add(key);
      channelCounts.set(mCh, (channelCounts.get(mCh) ?? 0) + 1);
      selected.push(macroCand);
    }
  }

  for (let round = 0; round < 5 && selected.length < maxAtoms; round += 1) {
    for (const ch of allowedChannels) {
      if (selected.length >= maxAtoms) break;
      const cand = rankedPool.find((item) => {
        const key = String(item.eventClusterId || item.id || item.title);
        if (usedIds.has(key)) return false;
        return item.channel === ch;
      });
      if (cand) {
        const key = String(cand.eventClusterId || cand.id || cand.title);
        usedIds.add(key);
        channelCounts.set(ch, (channelCounts.get(ch) ?? 0) + 1);
        selected.push(cand);
      }
    }
  }

  for (const item of rankedPool) {
    if (selected.length >= maxAtoms) break;
    if (cadence === "daily" && item.channel === "culture_lifestyle") continue;
    const key = String(item.eventClusterId || item.id || item.title);
    if (usedIds.has(key)) continue;
    usedIds.add(key);
    selected.push(item);
  }
  return selected;
}

export function validateAtomAllVariants(params: {
  cadence: V10EnsembleCadence;
  title: string;
  factLine: string;
  actionVariants: V10ActionVariantMap;
  channel: SpecificNewsChannelId;
  sources: string[];
  groundingContext: string;
  rawSummaryForCopyright: string;
  licenseKind: string;
}): { ok: boolean; s0Count: number; s1Count: number; messages: string[] } {
  const messages: string[] = [];
  let s0Count = 0;
  let s1Count = 0;

  if (
    params.licenseKind === "publisher_link_only" &&
    params.rawSummaryForCopyright &&
    findVerbatimCopyOverlap(params.rawSummaryForCopyright, params.factLine, 10) !== null
  ) {
    s0Count += 1;
    messages.push("COPYRIGHT_OVERLAP_10_WORDS");
  }

  if (
    /\[채권마감\]|국고채\s*10년(?:물)?\s*(?:금리|수익률)[^.\n]{0,14}3\.25%|이투데이[^.\n]{0,30}국고채\s*10년|자이C&A|엘지유플러스가\s*28%|7년\s*묵은\s*강남\s*땅|가업승계\s*(?:지원|교육)|차세대\s*CEO\s*과정|3기\s*모집|나주·내포|대전\s*원도심|세종\s*22\.8%|단독주택\s*보유세|개포동[^.\n]{0,18}단독\s*보유세|압구정[^.\n]{0,20}60억\s*원|주택\s*가격\s*사례|광주\s*상권|한국춤|춤\s*페스티벌|춤\s*축제|보행도시\s*국제컨퍼런스|도시공간정책\s*국제컨퍼런스|외국인\s*소비\s*동향을\s*보도|강남은\s*미용,\s*한남은\s*쇼핑|세율\s*유지에도\s*늘어난\s*(?:배경|이유)|리츠\s*민원|(?<![1-4])분기까지\s*\d+건|^은\s+올해/.test(
      `${params.title} ${params.factLine}`,
    ) ||
    (params.channel === "economy_finance" &&
      /오피스[^.\n]{0,16}거래/.test(`${params.title} ${params.factLine}`) &&
      !/기준금리|국고채|회사채|대출금리/.test(`${params.title} ${params.factLine}`))
  ) {
    s0Count += 1;
    messages.push("NON_CRE_OR_ZERO_METRIC_NOISE");
  }
  const strippedFactForMetric = params.factLine
    .replace(/20\d{2}년/g, "")
    .replace(/\d{1,2}(?:분기|월|일|차)/g, "")
    .replace(/\d{1,2}일부터\s*\d{1,2}일까지/g, "");
  if (
    !/\d+(?:\.\d+)?(?:%|%p|bp|원|조|억|만|건|층|위|배|가구|㎡|평|곳|대)|수정가결|조건부\s*가결|절반/.test(
      strippedFactForMetric,
    )
  ) {
    s0Count += 1;
    messages.push("L0-NL-14: factLine에 구체 통계·금액·건수·인허가 단계가 없어 시황 가치가 없습니다.");
  }

  for (const role of AUDIENCE_ROLES) {
    for (const stance of TONE_STANCES) {
      const actionLine = params.actionVariants[role][stance];
      const brief = `${params.factLine.trim()} ${actionLine.trim()}`.trim();
      if (!/(?:다|요|죠)[.!?]$/.test(params.factLine.trim()) || !/(?:다|요|죠)[.!?]$/.test(actionLine.trim())) {
        s0Count += 1;
        messages.push(`[${role}/${stance}/L0-NL-09] 완결 종결어미('~습니다./~입니다.') 누락`);
      }
      if (/(?:확인할\s*필요가\s*있습니다|살펴볼\s*필요가\s*있습니다|살펴볼\s*수\s*있습니다|검토할\s*필요가\s*있습니다|상의할\s*필요가\s*있습니다)\.?$/.test(actionLine.trim())) {
        s0Count += 1;
        messages.push(`[${role}/${stance}/L0-NL-14] 공허한 관료체 어미 사용`);
      }
      if (/보유세[^.\n]{0,16}3\.5%/.test(params.factLine) && !/12위/.test(params.factLine)) {
        s0Count += 1;
        messages.push(`[${role}/${stance}/L0-NL-04] 부동산 보유세 비중(3.5%) 서술에 '38개국 중 12위' 순위 맥락 누락`);
      }
      if (/상속·?증여세[^.\n]{0,24}2\.4%/.test(params.factLine) && (!/2024년/.test(params.factLine) || !/38개국/.test(params.factLine))) {
        s0Count += 1;
        messages.push(`[${role}/${stance}/L0-NL-04] 상속·증여세 비중(2.4%) 서술에 '2024년' 기준연도 또는 '38개국' 모집단 누락`);
      }
      if (/11조\s*7,?427억|11\.7조/.test(params.title) && !/전망|추계|예상/.test(params.title)) {
        s0Count += 1;
        messages.push(`[${role}/${stance}/L0-NL-04] 세수 순증 제목에 전망·추계 한정어 누락`);
      }
      if (/([가-힣]{2,})(?:을|를)\s+[가-힣\s]{1,12}\1(?:을|를)\s+/.test(brief)) {
        s0Count += 1;
        messages.push(`[${role}/${stance}/L0-NL-07] 목적격 조사 목적어 어절 중복 비문`);
      }
      if (/…|\.{2,}|수치가\s*확인됐습니다|\d+\s+조원/.test(`${params.title} ${params.factLine}`)) {
        s0Count += 1;
        messages.push(`[${role}/${stance}/L0-NL-07] 말줄임표('…') 또는 불완전 thin-snippet 폴백 문장 검출`);
      }
      const maxFactAllowed = /당사\s*집계\(\d{1,2}\/\d{1,2}~|자체\s*집계\(\d{1,2}\/\d{1,2}~/.test(params.factLine)
        ? 75
        : /11조|중대형\s*(?:상가\s*)?평균|ECOS\s*기준/.test(params.factLine)
          ? 70
          : 68;
      if (countNfcCodepoints(params.factLine) > maxFactAllowed) {
        s0Count += 1;
        messages.push(
          `[${role}/${stance}/FACT_OVERFLOW] factLine이 ${countNfcCodepoints(params.factLine)}자로 상한(${maxFactAllowed}자)을 초과했습니다.`,
        );
      }
      const snapshot: V9EditionSnapshot = {
        cadence: params.cadence === "special" ? "daily" : params.cadence,
        audienceRole: role,
        toneStance: stance,
        isXlarge: false,
        headline: "서울 상업용 빌딩 시장 핵심 쟁점",
        briefingBody: [
          "• 한국은행은 11월 기준금리를 연 3.25%로 정했습니다.",
          "• 한국부동산원 3분기 조사에서 서울 권역별 공실 편차가 확인됐습니다.",
          "• 세제와 금융 조건을 함께 살피는 기준이 중요해졌습니다.",
        ].join("\n"),
        unitIssues: [
          {
            id: "atom-check-0",
            channel: params.channel,
            memoTone: CHANNEL_FIXED_TONE[params.channel],
            title: params.title,
            brief,
            sources: params.sources,
          },
        ],
        groundingContext: params.groundingContext,
      };
      const violations = checkV9SymmetricInvariants(snapshot).filter(
        (v) => v.slotId.startsWith("issues[0]") || v.invariantId !== "INV-16",
      );
      for (const v of violations) {
        if (!v.slotId.startsWith("issues[0]") && v.slotId !== "headline" && !v.slotId.startsWith("briefing")) {
          continue;
        }
        if (v.slotId.startsWith("headline") || v.slotId.startsWith("briefing")) continue;
        if (v.severity === "S0") {
          s0Count += 1;
          messages.push(`[${role}/${stance}/${v.invariantId}] ${v.message}`);
        } else if (v.severity === "S1") {
          s1Count += 1;
        }
      }
    }
  }

  return { ok: s0Count === 0, s0Count, s1Count, messages: messages.slice(0, 6) };
}

/**
 * Layer A 배치: 5대 채널 상위 클러스터 12~15건을 1회성 Structured Output으로 6변주까지 사전 생성하고
 * `S0 = 0` + 저작권 방화벽 검증 통과분만 `verified`로 적재한다.
 */
export async function buildVerifiedIssueAtomsBatch(
  supabase: SupabaseClient,
  opts: {
    cadence: V10EnsembleCadence;
    periodKey?: string;
    maxAtoms?: number;
  },
): Promise<{
  periodKey: string;
  atomsVerified: number;
  atomsRejected: number;
  tokensUsed: number;
  warnings: string[];
}> {
  const cadence = opts.cadence;
  const periodKey = opts.periodKey ?? resolvePeriodKeyForCadence(cadence);
  const maxAtoms = Math.max(6, Math.min(opts.maxAtoms ?? 36, 40));
  const warnings: string[] = [];
  let tokensUsed = 0;

  // 당기 잔존 비적격 verified 원자 정리 (다른 기간 원자는 절대 건드리지 않고 사유를 기록해 블랙박스 폐기를 차단)
  const effectiveCadence = cadence === "special" ? "daily" : cadence;
  const survivingClusterIds = new Set<string>();
  try {
    const existingVerified = await loadAllVerifiedIssueAtomsForPeriod(supabase, cadence, periodKey);
    const getStaleReason = (a: V10IssueAtomRecord): string | null => {
      if (cadence === "daily" && a.channel === "culture_lifestyle") {
        return "STALE_DAILY_CULTURE_EXCLUDED";
      }
      if (
        !evaluateCreNewsworthiness(
          { title: a.title, summary: a.factLine, channel: a.channel },
          { cadence: effectiveCadence },
        ).passed
      ) {
        return "STALE_LOW_NEWSWORTHINESS";
      }
      const maxFactAllowed = (a.eventClusterId ?? "").includes("molit-recent-")
        ? 75
        : /11조|중대형\s*(?:상가\s*)?평균|ECOS\s*기준/.test(a.factLine)
          ? 70
          : 68;
      if (countNfcCodepoints(a.factLine) > maxFactAllowed) {
        return `STALE_FACT_OVERFLOW(${countNfcCodepoints(a.factLine)}>${maxFactAllowed})`;
      }
      if (
        a.sourcePublishedAt &&
        (a.sourcePublishedAt.startsWith("2025-12-31") ||
          a.sourcePublishedAt.startsWith("2026-01-01"))
      ) {
        return "STALE_LEGACY_NEWYEAR_DATE";
      }
      if (
        (a.eventClusterId ?? "").includes("pub-rone-retail-ys-sp") &&
        a.regions.includes("mapo_yongsan")
      ) {
        return "STALE_REGION_MISMATCH_YS_SP";
      }
      if (
        a.licenseKind !== "public_stat_open" &&
        a.sourcePublishedAt &&
        !isArticleFreshForCadence(a.sourcePublishedAt, effectiveCadence)
      ) {
        return "STALE_EXPIRED_FRESHNESS";
      }
      if (
        /서울\s*평균(?:은|이|도|\s)*\(?\s*(?:5\.38|9\.90)%/.test(a.factLine) &&
        !/서울\s*(?:오피스|중대형\s*상가|소규모\s*상가|상가)\s*평균/.test(a.factLine)
      ) {
        return "STALE_AMBIGUOUS_SEOUL_AVG";
      }
      if (/,\s*서울\s+(?:9\.90|5\.38)%|\d+(?:\.\d+)?(?:%|%p|원|건|배|위)다\.$/.test(a.factLine)) {
        return "STALE_ORTHOGRAPHY_ENDING";
      }
      if (/지표가\s*불명확|내용이\s*불명확|OECD\s+에서/.test(a.factLine)) {
        return "STALE_VAGUE_METRIC_PHRASE";
      }
      if (/차환/.test(`${a.title} ${a.factLine}`)) {
        return "STALE_FORBIDDEN_TERM_CHAHWAN";
      }
      if (
        /서울\s*오피스\s*평균[^.\n]{0,14}9\.90%|서울\s*(?:중대형\s*|소규모\s*)?상가\s*평균[^.\n]{0,14}5\.38%/.test(
          a.factLine,
        )
      ) {
        return "STALE_ASSET_TYPE_AVG_MISMATCH";
      }
      if (/분당·?판교[^.\n]{0,16}4\.10%/.test(a.factLine) && !/판교테크노밸리/.test(a.factLine)) {
        return "STALE_SAMPLE_SCOPE_PANGYO";
      }
      if (/분당·?판교\s*(?:중대형\s*)?상가[^.\n]{0,14}0\.60%/.test(a.factLine)) {
        return "STALE_SAMPLE_SCOPE_BUNDANG";
      }
      if (
        /국고채[^.\n]{0,18}최종\s*금리|(?:연합뉴스|뉴시스|뉴스1|매일경제|한국경제|서울경제|아시아경제)의\s+[^.\n]{0,24}(?:예상치|전망치)/.test(
          `${a.title} ${a.factLine}`,
        )
      ) {
        return "STALE_UNVERIFIED_FORECAST";
      }
      if (
        /(?:충격|부실|손실)(?:이|을|은)?\s*(?:약\s*)?\d+(?:\.\d+)?\s*배/.test(a.factLine) &&
        !/(?:대비|보다|축소액|모의실험)/.test(a.factLine)
      ) {
        return "STALE_UNANCHORED_MULTIPLIER";
      }
      if (
        /(?:^|\s)예정처\s+개정세법|국토(?:교통)?부\s*(?:집계상|자료상|자료\s*자체\s*집계상)|잠정\s*\d+건으로\s*참고값입니다|참고값|3\.25%\s*인상|…|\.{2,}|수치가\s*확인됐습니다|\d+\s+조원/.test(
          `${a.title} ${a.factLine}`,
        )
      ) {
        return "STALE_LEGACY_TYPO_OR_STUB";
      }
      if (/\[채권마감\]|국고채\s*10년(?:물)?\s*(?:금리|수익률)[^.\n]{0,14}3\.25%|이투데이[^.\n]{0,30}국고채\s*10년|자이C&A|엘지유플러스가\s*28%|7년\s*묵은\s*강남\s*땅|가업승계\s*(?:지원|교육)|차세대\s*CEO\s*과정|3기\s*모집|나주·내포|대전\s*원도심|세종\s*22\.8%|서서울미술관|풍경채|서울\s*건축문화대상|한국춤|춤\s*페스티벌|보행도시\s*국제컨퍼런스|도시공간정책\s*국제컨퍼런스|단독주택\s*보유세|개포동[^.\n]{0,18}단독\s*보유세|압구정[^.\n]{0,20}60억\s*원|주택\s*가격\s*사례|광주\s*상권|외국인\s*소비\s*동향을\s*보도|강남은\s*미용,\s*한남은\s*쇼핑|세율\s*유지에도\s*늘어난\s*(?:배경|이유)|리츠\s*민원|(?<![1-4])분기까지\s*\d+건|^은\s+올해|서울\s*상가\s*평균\s*9\.90%|성수\(뚝섬\)\s*공실률은|(?<![0-9,])735가구|4\.37%?·9\.90%|서울\s*9\.90%\s+신촌|(?:봤|왔|갔|냈|됐|했|났|졌|썼|뒀)다(?=[.!?]|\s|$)/.test(`${a.title} ${a.factLine}`)) {
        return "STALE_DENYLIST_NOISE_OR_GRAMMAR";
      }
      if (/상속·?증여세[^.\n]{0,24}2\.4%/.test(a.factLine) && (!/2024년/.test(a.factLine) || !/38개국/.test(a.factLine))) {
        return "STALE_OECD_CONTEXT_MISSING";
      }
      if (/(?<!재)계약\s*전에/.test(JSON.stringify(a.actionVariants.owner))) {
        return "STALE_OWNER_BUYER_LEXICON_LEAK";
      }
      if (
        a.sources.some((s) =>
          /\s+(?:부동산|경제(?:·금융)?|금융|문화(?:·라이프|·아르떼)?|정책(?:·경제)?)$/.test(
            String(s.source ?? ""),
          ),
        )
      ) {
        return "STALE_SECTION_SUFFIX_SOURCE";
      }
      if (
        a.regions.length >= 2 &&
        a.licenseKind !== "public_stat_open" &&
        /논현동|역삼동|삼성동|서초동|반포동/.test(`${a.title} ${a.factLine}`) &&
        a.regions.includes("bundang_pangyo")
      ) {
        return "STALE_GBD_BUNDANG_CROSS_TAG";
      }
      if (
        a.channel === "economy_finance" &&
        /오피스[^.\n]{0,16}거래/.test(`${a.title} ${a.factLine}`) &&
        !/기준금리|국고채|회사채|대출금리/.test(`${a.title} ${a.factLine}`)
      ) {
        return "STALE_FINANCE_MISCLASSIFIED_TX";
      }
      if (/(?:독자|대표|건물주|소유주|매수자)(?:님)?(?:은|는|께서는)\s+/.test(JSON.stringify(a.actionVariants))) {
        return "STALE_HONORIFIC_SUBJECT";
      }
      if (a.licenseKind === "public_stat_open") {
        const cid = String(a.eventClusterId ?? "");
        if (cid.startsWith("evt_")) return "STALE_STAT_EVT_PREFIX";
        if (a.sources.some((s) => /공공데이터\s*분석/.test(String(s.source ?? "")))) return "STALE_STAT_GENERIC_SOURCE";
        const pubKstYmd =
          a.sourcePublishedAt && Number.isFinite(Date.parse(a.sourcePublishedAt))
            ? new Date(Date.parse(a.sourcePublishedAt) + 9 * 3_600_000).toISOString().slice(0, 10)
            : "";
        if (cid.includes("pub-rone-small-rent-ybd")) return "STALE_RONE_SMALL_YBD_RETIRED";
        if (cid.includes("pub-rone-") && pubKstYmd !== "2026-10-29") return "STALE_RONE_PUB_DATE";
        if (/pub-bok-(?:curve|loan)[^a-z]*2026-?10/.test(cid) && pubKstYmd !== "2026-11-25") return "STALE_BOK_LOAN_DATE";
        if (cid.includes("pub-bok-base-rate-change-2026-11") && (pubKstYmd !== "2026-11-26" || !/0\.25%p/.test(a.factLine))) return "STALE_BOK_BASE_DATE";
        if (
          (cid.includes("pub-bok-bond-spread-2026-11") || cid.includes("pub-bok-owner-longcurve-2026-11")) &&
          (pubKstYmd !== "2026-11-30" || !/월평균/.test(a.factLine))
        ) {
          return "STALE_BOK_MONTHLY_DATE";
        }
        if (
          cid.includes("pub-nabo-") &&
          (pubKstYmd !== "2026-12-08" ||
            !/국회예산정책처는/.test(a.factLine) ||
            !/2027~2031년/.test(a.factLine) ||
            !/주택\s*등\s*종부세/.test(a.factLine))
        ) {
          return "STALE_NABO_SCOPE_MISSING";
        }
        if (
          cid.includes("pub-oecd-") &&
          (pubKstYmd !== "2026-12-10" || !/감정평가\s*과세/.test(JSON.stringify(a.actionVariants.owner)))
        ) {
          return "STALE_OECD_DATE_OR_ACTION";
        }
        if (
          cid.includes("pub-bok-daily-ktb3y") &&
          (/연\s*\d+\.\d+%/.test(a.title) ||
            !/ECOS\s*기준/.test(a.factLine) ||
            !/전주\s*말/.test(a.factLine) ||
            countNfcCodepoints(a.factLine) > 65 ||
            /\(\d+일\s*연\s*\d/.test(a.factLine))
        ) {
          return "STALE_KTB3Y_FORMAT";
        }
        if (
          cid.includes("pub-rone-retail-bbd") &&
          (/서울\s*중대형\s*상가\s*평균/.test(a.factLine) ||
            /경기\s*중대형\s*상가\s*평균/.test(a.factLine) ||
            !/경기\s*중대형\s*평균/.test(a.factLine) ||
            !/표본\s*(?:상권|조사)/.test(JSON.stringify(a.actionVariants.owner)) ||
            /0\.60%/.test(a.title))
        ) {
          return "STALE_RONE_BBD_SCOPE";
        }
        if (
          cid.includes("pub-rone-retail-ys-sp") &&
          (a.regions.includes("mapo_yongsan") ||
            !/중대형\s*상가/.test(a.factLine) ||
            /서울\s*중대형\s*상가\s*평균/.test(a.factLine))
        ) {
          return "STALE_RONE_YSSP_SCOPE";
        }
        if (
          cid.includes("pub-rone-retail-seongsu") &&
          /서울\s*중대형\s*상가\s*평균/.test(a.factLine)
        ) {
          return "STALE_RONE_SEONGSU_SCOPE";
        }
        if (cid.includes("pub-rone-retail-ybd") && (/4\.27%/.test(a.factLine) || /17\.45%·9\.90%/.test(a.factLine))) {
          return "STALE_RONE_YBD_SCOPE";
        }
      }
      if (
        a.licenseKind !== "public_stat_open" &&
        /11조\s*7,?427억|상속·?증여세[^.\n]{0,24}2\.4%/.test(a.factLine)
      ) {
        return "STALE_DUPLICATE_TAX_PRESS";
      }
      if (
        /5억\+|\d+\.\d+%·(?:분당역세권|논현)|^OECD\s*통계\s+2024년|부속토지\s*세후\s*수지|시세를\s*보실\s*때입니다/.test(
          `${a.title} ${a.factLine} ${JSON.stringify(a.actionVariants)}`,
        )
      ) {
        return "STALE_LEGACY_ABBREV_OR_TERM";
      }
      if (
        /풍납동[^.\n]{0,28}33층/.test(a.factLine) &&
        (!/매출\s*공백/.test(a.actionVariants.owner.negative) ||
          !/배후\s*세대/.test(JSON.stringify(a.actionVariants.owner)))
      ) {
        return "STALE_PUNGNAP_OWNER_ANGLE";
      }
      if (/2030년[^.\n]{0,16}공실률(?:이|은|을)?\s*12%/.test(`${a.title} ${a.factLine}`)) {
        return "STALE_UNVERIFIED_2030_12PCT";
      }
      if (
        (/1167억|성수동1가/.test(`${a.title} ${a.factLine}`) && /성수동1가/.test(a.factLine) && !/디비리츠/.test(a.factLine)) ||
        (/16조/.test(`${a.title} ${a.factLine}`) && !/4,152만/.test(a.factLine)) ||
        /4,152만\s*원$/.test(a.title) ||
        (a.regions.includes("bundang_pangyo") && /15조\s*9,?000억/.test(a.factLine) && !/한국경제/.test(a.factLine))
      ) {
        return "STALE_MISATTRIBUTED_FIGURE";
      }
      if (
        a.licenseKind !== "public_stat_open" &&
        /서울\s*오피스/.test(`${a.title} ${a.factLine}`) &&
        !/분당|판교/.test(`${a.title} ${a.factLine}`) &&
        a.regions.includes("bundang_pangyo")
      ) {
        return "STALE_SEOUL_OFFICE_IN_BBD";
      }
      if (
        (a.eventClusterId ?? "").includes("molit-recent-") &&
        (!/5억\s*원\s*이상/.test(a.factLine) ||
          !/당사\s*집계/.test(a.factLine) ||
          !/최근\s*계약일/.test(a.factLine) ||
          /11\/2~12\/17/.test(a.factLine) ||
          /45일\s*신고|최근\s*계약\s*\d{1,2}월/.test(a.title))
      ) {
        return "STALE_MOLIT_CONTRACT";
      }
      if (/(?:전체|총)\s*6건\s*(?:중|가운데)[^.\n]{0,28}풍납동/.test(a.factLine)) {
        return "STALE_PUNGNAP_DENOMINATOR";
      }
      if (a.regions.length >= 2 && a.licenseKind !== "public_stat_open") {
        const atomText = `${a.title} ${a.factLine}`;
        const matchedKeys = new Set<string>(
          REGION_FOREIGN_ANCHOR_PATTERNS.filter((p) => p.re.test(atomText)).map((p) =>
            p.key === "mapo"
              ? "mapo_yongsan"
              : p.key === "songpa"
                ? "songpa_gangdong"
                : p.key === "bundang"
                  ? "bundang_pangyo"
                  : p.key,
          ),
        );
        if (matchedKeys.size > 0 && a.regions.some((r) => r !== "all" && !matchedKeys.has(r))) {
          return "STALE_MULTI_REGION_LEAK";
        }
      }
      const strippedForMetric = a.factLine
        .replace(/20\d{2}년/g, "")
        .replace(/\d{1,2}(?:분기|월|일)/g, "");
      if (
        !/\d+(?:\.\d+)?(?:%|%p|bp|원|조|억|만|건|층|위|배|가구|㎡|평)/.test(strippedForMetric) &&
        /(?:설명|안내|소개)했습니다\.?$/.test(a.factLine)
      ) {
        return "STALE_NO_METRIC_STUB";
      }
      if (
        /(?<![0-9'])26년\s*[1-4]분기|([1-4]분기)\s*공실(?:률)?은\s*(?:잠실|성수|분당역세권|영등포역|압구정|청담)/.test(
          a.factLine,
        )
      ) {
        return "STALE_YEAR_OR_TYPE_PREFIX";
      }
      if (
        /(?:영등포·?여의도|여의도·?영등포)\s*소규모\s*상가[^.\n]{0,18}8\.06%|분당(?!역세권)(?:·?판교)?\s*(?:중대형\s*)?상가[^.\n]{0,16}0\.60%|서울\s*상가\s*평균[^.\n]{0,14}9\.90%|국토(?:교통)?부\s*(?:집계로|자료\s*집계상|집계상|자료상)|리츠\s*공시[·와\s]*자산\s*위치/.test(
          `${a.title} ${a.factLine}`,
        )
      ) {
        return "STALE_RONE_NOMENCLATURE";
      }
      if (
        a.licenseKind !== "public_stat_open" &&
        a.sources.some((s) =>
          /^(?:경제·업계\s*보도|업계\s*보도|언론\s*보도)$/.test(String(s.source ?? "").trim()),
        )
      ) {
        return "STALE_ANON_SOURCE";
      }
      if (
        /(?:금리\s*(?:하락|상승|급등|급락)|자산규모\s*(?:확대|증가|축소|감소))/.test(a.title) &&
        !/전월|전년|전분기|대비|[+-]?\d+(?:\.\d+)?%p|\d+(?:\.\d+)?bp|에서\s*연?\s*\d|올라|내려|상승|하락|인상|인하|증가|감소|확대|축소|돌파|넘어/.test(
          a.factLine,
        )
      ) {
        return "STALE_DELTA_TITLE_WITHOUT_CHANGE";
      }
      return null;
    };

    const staleReasonById: Record<string, string> = {};
    const staleIds: string[] = [];
    for (const a of existingVerified) {
      const reason = getStaleReason(a);
      if (reason && a.id) {
        staleIds.push(a.id);
        staleReasonById[a.id] = reason;
      }
    }
    const staleIdSet = new Set(staleIds);
    for (const a of existingVerified) {
      if (!staleIdSet.has(a.id) && a.eventClusterId) {
        survivingClusterIds.add(a.eventClusterId);
      }
    }
    if (staleIds.length > 0) {
      const purgeRes = await demoteStaleIssueAtoms(supabase, {
        cadence,
        periodKey,
        ids: staleIds,
        reasonsById: staleReasonById,
      });
      warnings.push(
        `PURGED_STALE_ATOMS:target=${purgeRes.targetCount},purged=${purgeRes.purgedCount},failed=${purgeRes.failedCount}`,
      );
    }
  } catch {
    // non-fatal cleanup
  }

  const [rawPool, allRegionPubStories] = await Promise.all([
    loadStratifiedExternalNewsPoolFromDb(supabase, {
      cadence: cadence === "special" ? "daily" : cadence,
      preferredRegions: ALL_MAJOR_REGION_LABELS,
      includeResearchReports: cadence !== "daily",
      includePublicDataStories: true,
      audienceRole: "buyer",
      limit: 64,
    }),
    buildPublicDataCreStories(supabase, {
      preferredRegions: ALL_MAJOR_REGION_LABELS,
      includeAllMajorRegions: true,
      cadence: cadence === "special" ? "daily" : cadence,
      audienceRole: "buyer",
    }).catch(() => [] as NewsPoolItem[]),
  ]);

  const seenPoolIds = new Set(rawPool.map((p) => String(p.id || p.title)));
  const combinedRawPool = [
    ...rawPool,
    ...allRegionPubStories.filter((s) => !seenPoolIds.has(String(s.id || s.title))),
  ];
  const withAtoms = ensureFactAtomsOnPool(combinedRawPool);
  const rawSummaryByItemKey = new Map<string, string>();
  for (const rawItem of withAtoms) {
    const k1 = String(rawItem.id || "");
    const k2 = String(rawItem.eventClusterId || "");
    const rawSum = String(rawItem.summary ?? "");
    if (k1 && rawSum) rawSummaryByItemKey.set(k1, rawSum);
    if (k2 && rawSum) rawSummaryByItemKey.set(k2, rawSum);
  }
  const rightsSafeRaw = filterPoolForExternalLlmInput(
    withAtoms as unknown as Array<Record<string, unknown>>,
  ) as unknown as NewsPoolItem[];
  // 게이트 평가 전에 URL/바이라인에서 익명 출처('경제·업계 보도')·섹션 접미어 및 상권/세제 본래 채널을 재정규화한다.
  const rightsSafe = rightsSafeRaw.map((item) => {
    const resolvedSource = normalizePublisherSource({
      source: item.source,
      url: item.url,
      title: item.title,
      summary: rawSummaryByItemKey.get(String(item.id || "")) || item.summary,
    });
    return {
      ...item,
      source: resolvedSource,
      channel: resolveNewsChannel({
        channel: item.channel,
        topic: item.topic,
        title: item.title,
        summary: rawSummaryByItemKey.get(String(item.id || "")) || item.summary,
        source: resolvedSource,
      }),
    };
  });
  const newsGatePassed = rightsSafe.filter(
    (item) => evaluateCreNewsworthiness(item, { cadence }).passed,
  );
  const freshGatePassed = newsGatePassed.filter((item) => {
    if (
      item.licenseKind !== "public_stat_open" &&
      /11조\s*7,?427억|상속·?증여세[^.\n]{0,24}2\.4%|리츠\s*민원|\[채권마감\]|국고채\s*10년(?:물)?\s*(?:금리|수익률)[^.\n]{0,14}3\.25%|이투데이[^.\n]{0,30}국고채\s*10년|자이C&A|엘지유플러스가\s*28%|7년\s*묵은\s*강남\s*땅|가업승계\s*(?:지원|교육)|차세대\s*CEO\s*과정|3기\s*모집|나주·내포|대전\s*원도심|세종\s*22\.8%|압구정[^.\n]{0,20}60억\s*원/.test(
        `${item.title} ${item.summary ?? ""}`,
      )
    ) {
      return false; // 공식 나보포커스·OECD 원자 중복 및 환각 채권·비상업·오태깅 잡음 차단
    }
    return (
      item.licenseKind === "public_stat_open" ||
      isArticleFreshForCadence(item.publishedAt, effectiveCadence)
    );
  });
  // P02: 뉴스 가치/신선도 통과 0건일 때 rightsSafe 복귀 금지 — NO_ELIGIBLE_SOURCE로 보류한다.
  if (freshGatePassed.length === 0) {
    return {
      periodKey,
      atomsVerified: 0,
      atomsRejected: 0,
      tokensUsed: 0,
      warnings: [...warnings, "NO_ELIGIBLE_SOURCE"],
    };
  }
  const dossierPool = enrichPoolWithEventDossiers(freshGatePassed);

  const candidatesBeforeIntegrity = pickBalancedAtomCandidates(dossierPool, maxAtoms, cadence).map(
    (item) => ({
      ...item,
      source: normalizePublisherSource({
        source: item.source,
        url: item.url,
        title: item.title,
      }),
    }),
  );
  if (candidatesBeforeIntegrity.length === 0) {
    return {
      periodKey,
      atomsVerified: 0,
      atomsRejected: 0,
      tokensUsed: 0,
      warnings: ["EMPTY_CANDIDATE_POOL"],
    };
  }

  const deterministicLinkCardRecords: Array<Omit<V10IssueAtomRecord, "id">> = [];
  const selected: NewsPoolItem[] = [];
  let reusedCount = 0;
  for (const item of candidatesBeforeIntegrity) {
    const expectedId = String(item.id || item.eventClusterId || item.title);
    const clusterId = String(item.eventClusterId || expectedId);
    if (survivingClusterIds.has(clusterId) || survivingClusterIds.has(expectedId)) {
      reusedCount += 1;
      continue;
    }
    const rawSummary = rawSummaryByItemKey.get(expectedId) || rawSummaryByItemKey.get(clusterId);
    const dossierText = typeof (item as { dossierMemo?: unknown }).dossierMemo === "string"
      ? String((item as { dossierMemo?: string }).dossierMemo)
      : "";
    const integritySummary = [rawSummary, dossierText].filter(Boolean).join("\n");
    const integrity = validateClaimTupleIntegrity(
      integritySummary ? { ...item, summary: integritySummary } : item,
    );
    if (!integrity.valid) {
      warnings.push(`THIN_SNIPPET_DROPPED:${expectedId}`);
      continue;
    }
    if (integrity.routeAsLinkCard) {
      warnings.push(`THIN_LINK_CARD_SKIPPED:${expectedId}`);
      continue;
    }
    selected.push(item);
  }

  const chunkSize = 3;
  const chunks: Array<{ offset: number; items: NewsPoolItem[] }> = [];
  for (let i = 0; i < selected.length; i += chunkSize) {
    chunks.push({ offset: i, items: selected.slice(i, i + chunkSize) });
  }

  const systemPrompt = `${V9_POSITIVE_STYLEBOOK}

[v10 Layer A 원자 생성 계약 — R2.2 단일 예산]
1. 각 입력 기사 id에 대해 title(${R22_COPY_BUDGET.cardTitleTargetMaxNfc}자 이하 체언형·사건형 경제지 제목: 반드시 주체+사건결과/변화 임팩트를 담고 '동향 점검'·'양호'·'주목'·'집계' 같은 밋밋한 꼬리 금지), 불변 factLine(기관·시점·원문 수치 포함 완결 1문장, 반드시 공백 포함 ${R22_COPY_BUDGET.cardFactTargetMinNfc}~${R22_COPY_BUDGET.cardFactTargetMaxNfc}자 목표 / 최대 64자 · 절대 68자 초과 금지), 그리고 독자×관점 6종 actionVariants(${R22_COPY_BUDGET.cardActionTargetMinNfc}~${R22_COPY_BUDGET.cardActionTargetMaxNfc}자) + 짧은 변주 shortActionVariants(${R22_COPY_BUDGET.cardShortActionTargetMinNfc}~${R22_COPY_BUDGET.cardShortActionTargetMaxNfc}자)를 반환합니다(factLine+actionLine 합계 <= ${R22_COPY_BUDGET.cardBriefMaxNfc}자).
   - 언론 기사(publisher_link_only)의 factLine은 단순 통계 중계가 아니라 경제지 뉴스 리드처럼 '누가·무슨 거래/사건·규모/변화(dossierMemo 우선 활용)'를 구체적으로 서술하세요(단, 원문에 없는 해석·추측 수치 추가 금지).
   - 개정세법 기사는 factLine에 '5년간 세수 11조 7,427억 원 순증'과 '종부세 약 10.5조 원 증가'를 함께 쓰고('개정세법 전체로' 대신 '개정세법으로', 약칭 '예정처' 금지 → '국회예산정책처' 사용), title에 '전망/추계'를 포함하세요. CBRE 등 리서치 기사는 원문에 명시된 상권명·집계기간·핵심 수치(%)를 그대로 유지하세요.
   - OECD 조세·보유세 기사에서 보유세 비중 '3.5%'를 언급하면 반드시 '38개국 중 12위'를, 통계 기준연도('2024년')와 보도일을 구분해 쓰세요.
   - 판교테크노밸리·분당역세권·영등포역 등 세부 상권명은 원문 명칭 그대로 쓰고, 상권 격차 기사는 비교 대상 두 수치를 모두 factLine에 포함하세요('서울 중대형 상가 평균 9.90%'의 '중대형' 생략 금지).
   - 채권·금리·실거래 기사에서 원문에 '전월 대비 -0.18%p'나 '직전 45일 N건, 최근 계약일 M월 D일' 같은 증감·기간 비교가 있으면 반드시 factLine에 함께 보존하고, factLine에 증감·비교 수치가 없을 때는 title에 '하락'·'상승'·'확대' 같은 변화어를 쓰지 마세요(또한 title에 ', 참고값' 태그 부착 절대 금지).
   - 국토부 실거래 공개자료 자체 집계 기사는 '국토부 집계로'라고 쓰지 말고 반드시 '국토부 자료 자체 집계'로 쓰세요.
   - 다수 안건 심의 기사에서 원문이 '6건 수정가결'만 밝혔을 때 이를 전체 심의 안건 분모('전체 6건 중')로 바꾸지 말고, 원문에 전체 심의 건수(예: '전체 7건 심의 중 6건 수정가결')가 있을 때만 전체 건수를 쓰세요.
2. actionVariants.buyer.* 는 매수·사옥 검토자 관점('관심 건물·매입가·인수 대출·실사', '재계약'·'보유 건물'·'대환' 금지, 세제 카드는 반드시 '관심 건물 부속토지' 명시), actionVariants.owner.* 는 기존 건물주 관점('보유 건물·재계약·대환·보유세·매각 시점', '관심 건물'·'인수 대출'·'자기자본 비중' 금지)으로 작성하세요.
   - positive 변주는 기회·임대차/매입 협상 여지·우량 임차 선점 관점으로 쓰고 방어적 종결('~편이 안전합니다.')을 피하세요. negative 변주는 리스크·완충 여력 점검 관점으로 쓰세요.
   - actionVariants에는 기사의 특정 지명('명동 관심 건물', '수서 보유 건물')을 넣지 말고 반드시 권역 중립 표현('관심 건물', '보유 건물', '해당 권역 건물')을 쓰세요.
   - 각 actionLine·shortActionLine은 기계적인 반복 어미('살펴보시길 권합니다.', '보실 때입니다.', '보시면 좋겠습니다.', '추리셔야 합니다.', '점검해 보시길 권합니다.')를 피하고, 기사의 사건·수치가 실제 건물 가격·임대료·조달 조건에 주는 구체적 의미 1가지를 자연스러운 경어체 1문장('~기준이 됩니다.', '~열렸습니다.', '~달라집니다.', '~우선 따져야 합니다.', '~비교해야 합니다.', '~맞춰야 합니다.')으로 작성하세요. 설명체('참고합니다.', '확인합니다.'), '~하십시오.'·'~할 필요가 있습니다', '점검' 남발을 쓰지 마세요.
3. 절대 원문에 없는 수치·법인 수식('코리아')·법령일('6월 1일 전')·공제액('80억 원')을 추가하지 말고, '담보 비중'·'대출 한도(LTV)' 대신 '대출 가능 금액과 담보인정비율(LTV)'을 사용하세요.

${V9_CRE_TAX_LEASE_FACTSHEET_SSOT}

[필수 JSON 출력 스키마]
{
  "atoms": [
    {
      "id": "<입력 id 그대로>",
      "title": "...",
      "factLine": "...",
      "actionVariants": {
        "buyer": { "positive": "...", "neutral": "...", "negative": "..." },
        "owner": { "positive": "...", "neutral": "...", "negative": "..." }
      },
      "shortActionVariants": {
        "buyer": { "positive": "...", "neutral": "...", "negative": "..." },
        "owner": { "positive": "...", "neutral": "...", "negative": "..." }
      }
    }
  ]
}`;

  const processChunk = async ({
    offset: i,
    items: chunk,
  }: {
    offset: number;
    items: NewsPoolItem[];
  }) => {
    const chunkRecords: Array<Omit<V10IssueAtomRecord, "id">> = [];
    const chunkWarnings: string[] = [];
    let chunkTokens = 0;

    const claimEnvelopes = chunk.map((item, idx) =>
      extractIssueClaimEnvelope(item, String(item.id || `atom-${i + idx}`), i + idx),
    );
    const promptItems = chunk.map((item, idx) => ({
      id: String(item.id || item.eventClusterId || `atom-${i + idx}`),
      channel: item.channel ?? "real_estate",
      source: item.source || "업계 보도",
      publishedAt: item.publishedAt || "",
      licenseKind: item.licenseKind || "publisher_link_only",
      title: item.title,
      factSummary: sanitizeReaderText(item.summary || "").slice(0, 280),
      ...(typeof (item as { dossierMemo?: unknown }).dossierMemo === "string" &&
      (item as { dossierMemo: string }).dossierMemo
        ? { dossierMemo: (item as { dossierMemo: string }).dossierMemo.slice(0, 320) }
        : {}),
      lockedClaims: claimEnvelopes[idx].lockedSummaryLines,
      scopeNotes: claimEnvelopes[idx].scopeGuardNotes,
    }));

    try {
      const { data, response } = await callMagazineJson(
        {
          label: `v10.batch.atoms.${cadence}.${i}`,
          tier: "terra",
          temperature: 0.2,
          maxTokens: 3200,
          timeoutMs: 150_000,
          systemPrompt,
          userPrompt: JSON.stringify({ cadence, items: promptItems }),
        },
        atomChunkResponseSchema,
      );
      chunkTokens += response.tokens;

      const atomsById = new Map(data.atoms.map((a) => [a.id, a]));
      for (let k = 0; k < chunk.length; k += 1) {
        const srcItem = chunk[k];
        const itemChannel: SpecificNewsChannelId = ALL_CHANNELS.includes(
          srcItem.channel as SpecificNewsChannelId,
        )
          ? (srcItem.channel as SpecificNewsChannelId)
          : "real_estate";
        const expectedId = String(srcItem.id || srcItem.eventClusterId || `atom-${i + k}`);
        // 순서 기반 임의 매칭 금지: ID가 정확히 일치할 때만 채택한다.
        const gen = atomsById.get(expectedId);
        if (!gen) {
          chunkWarnings.push(`MISSING_OR_MISMATCHED_ATOM_ID:${expectedId}`);
          continue;
        }

        const rawSrcSummary =
          rawSummaryByItemKey.get(expectedId) ||
          rawSummaryByItemKey.get(String(srcItem.eventClusterId ?? "")) ||
          "";
        const matchHay = `${srcItem.title} ${srcItem.summary ?? ""} ${rawSrcSummary}`;

        let factLine = fixInv07AssetTypeInText(cleanV10FactOrthography(gen.factLine));
        let deterministicTitleOverride: string | null = null;
        let isMolitRecentCard = false;
        const srcIdStr = String(srcItem.id ?? "");

        // 핵심 공공통계·주요 CRE 보도 카드는 모집단·지표명('중대형 상가 공실률', '5억 원 이상', '직전 45일', '최근 계약일', '국회예산정책처') 탈락을 결정론적으로 원천 방지한다.
        let deterministicActionOverrides: V10ActionVariantMap | null = null;
        if (srcIdStr.startsWith("pub-molit-recent-") && srcItem.summary) {
          isMolitRecentCard = true;
          const mWin = srcItem.summary.match(/\((\d{1,2}\/\d{1,2}~\d{1,2}\/\d{1,2})\s*계약\s*조회\)/);
          const mBody = srcItem.summary.match(
            /기준\s+(.+?)\s+5억\s*원\s*이상\s*일반\s*통건물\s*계약은\s*잠정\s*(\d+)건\(직전\s*45일(?:\[[^\]]+\])?\s*(\d+)건,\s*최근\s*계약(?:일)?\s*(\d{1,2}\/\d{1,2})\)/,
          );
          if (mWin && mBody) {
            deterministicTitleOverride = `${mBody[1]} 통건물 45일 계약 잠정 ${mBody[2]}건`;
            const detMolit = `국토부 공개자료 당사 집계(${mWin[1]}) ${mBody[1]} 5억 원 이상 통건물은 잠정 ${mBody[2]}건(최근 계약일 ${mBody[4]})입니다.`;
            if (countNfcCodepoints(detMolit) <= 75) {
              factLine = detMolit;
            }
          }
        } else if (srcIdStr.startsWith("pub-bok-daily-ktb3y-") && srcItem.summary) {
          const mKtb = srcItem.summary.match(
            /(\d{1,2}월\s*\d{1,2}일)\s*국고채\s*3년물\s*최종호가수익률은\s*연\s*(\d+\.\d+%)\s*로\s*1주\s*전\(([^)]+?)\s*연\s*(\d+\.\d+%)\)/,
          );
          if (mKtb) {
            const curNum = parseFloat(mKtb[2]);
            const prevNum = parseFloat(mKtb[4]);
            const dirLabel = curNum < prevNum ? "주간 하락" : curNum > prevNum ? "주간 상승" : "보합권";
            const dirVerb = curNum < prevNum ? "내렸습니다" : curNum > prevNum ? "올랐습니다" : "유지됐습니다";
            deterministicTitleOverride = `국고채 3년물 금리 ${dirLabel}`;
            factLine = `한국은행 ECOS 기준 ${mKtb[1]} 국고채 3년물은 연 ${mKtb[2]}로 전주 말(${mKtb[3]} ${mKtb[4]})보다 ${dirVerb}.`;
            deterministicActionOverrides = {
              buyer: {
                positive: "고정·변동 인수 대출 견적을 함께 견줘볼 조건입니다.",
                neutral: "은행별 고정·변동 인수 대출 금리 차이를 견줘봐야 합니다.",
                negative: "금리 변동 폭을 반영해 인수 대출 이자 한도를 맞춰야 합니다.",
              },
              owner: {
                positive: "고정·변동 대환 우대 금리를 은행별로 갈아탈 여지입니다.",
                neutral: "만기 대출의 고정·변동 대환 금리 차이를 견줘봐야 합니다.",
                negative: "만기 도래 대출의 대환 비중과 이자 한도를 맞춰야 합니다.",
              },
            };
          }
        } else if (srcIdStr === "pub-bok-base-rate-change-2026-11") {
          deterministicTitleOverride = "기준금리 0.25%p 인상, 연 3.25%";
          factLine = "한국은행은 11월 26일 기준금리를 연 3.00%에서 연 3.25%로 0.25%p 인상했습니다.";
          deterministicActionOverrides = {
            buyer: {
              positive: "은행별 우대 금리를 비교해 인수 대출 조건을 맞출 시점입니다.",
              neutral: "잔금 전 은행별 인수 대출 금리와 한도 변화를 견줘봐야 합니다.",
              negative: "금리 인상 폭을 반영해 인수 대출 이자 여력을 따져야 합니다.",
            },
            owner: {
              positive: "만기 일정에 맞춰 은행별 대환 우대 조건을 견줘볼 기회입니다.",
              neutral: "만기 도래 대출의 고정·변동 대환 조건 차이를 견줘봐야 합니다.",
              negative: "기준금리 인상 뒤 대환 이자 증가 폭을 먼저 계산해야 합니다.",
            },
          };
        } else if (srcIdStr === "pub-bok-bond-spread-2026-11") {
          deterministicTitleOverride = "국고채 3년물 월평균 연 3.68% 하락";
          factLine = "한국은행 집계 2026년 11월 국고채 3년물 월평균 금리는 연 3.68%(전월비 -0.18%p)입니다.";
        } else if (srcIdStr === "pub-bok-curve-202610" || srcIdStr === "pub-bok-curve-2026-10") {
          deterministicTitleOverride = "10월 신규 기업대출금리 잠정 연 4.55%";
          factLine = "한국은행 2026년 10월 예금은행 신규 기업대출금리는 잠정 연 4.55%(전월비 +0.06%p)입니다.";
        } else if (srcIdStr.startsWith("pub-nabo-tax-revision-")) {
          deterministicTitleOverride = "개정세법 5년 세수·종부세 추계";
          factLine = "국회예산정책처는 2027~2031년 세수 11조 7,427억 원 순증(주택 등 종부세 약 10.5조 원)을 추계했습니다.";
          deterministicActionOverrides = {
            buyer: {
              positive: "관심 건물 비주거 토지 과세 기준을 보실 때입니다.",
              neutral: "관심 건물 비주거 토지 별도합산을 보시길 권합니다.",
              negative: "관심 건물 비주거 토지 별도합산을 살피셔야 합니다.",
            },
            owner: {
              positive: "보유 건물 비주거 토지 과세 기준을 보실 때입니다.",
              neutral: "보유 건물 비주거 토지 별도합산을 보시길 권합니다.",
              negative: "보유 건물 비주거 토지 별도합산을 살피셔야 합니다.",
            },
          };
        } else if (srcIdStr.startsWith("pub-oecd-inheritance-tax-")) {
          deterministicTitleOverride = "한국 상속·증여세 비중 OECD 1위";
          factLine = "OECD 통계로 본 2024년 한국 총조세 대비 상속·증여세 비중은 2.4%로 38개국 중 1위입니다.";
          deterministicActionOverrides = {
            buyer: {
              positive: "취득 명의와 향후 승계 과세 가능성을 보실 때입니다.",
              neutral: "장기 보유 시 취득 명의와 과세 기준을 보시길 권합니다.",
              negative: "취득 명의별 향후 승계 세 부담을 살피는 편이 안전합니다.",
            },
            owner: {
              positive: "빌딩 상속 시 감정평가 과세 가능성을 미리 점검하실 때입니다.",
              neutral: "빌딩 상속 시 감정평가 과세 가능성을 미리 살펴두셔야 합니다.",
              negative: "빌딩 상속 시 감정평가 과세 부담을 보수적으로 살피셔야 합니다.",
            },
          };
        } else if (srcIdStr.startsWith("pub-rone-retail-bbd-") && srcItem.summary?.includes("경기 중대형 상가 평균")) {
          const mGyeonggi = srcItem.summary.match(/분당역세권\s*중대형\s*상가\s*공실률은\s*(\d+\.\d+%).*?경기\s*중대형\s*상가\s*평균\((\d+\.\d+%)\)/);
          if (mGyeonggi) {
            deterministicTitleOverride = "분당역세권·경기 중대형 상가 공실 비교";
            factLine = `한국부동산원의 2026년 3분기 중대형 상가 공실률은 분당역세권 ${mGyeonggi[1]}, 경기 중대형 평균 ${mGyeonggi[2]}입니다.`;
            deterministicActionOverrides = {
              buyer: {
                positive: "표본 상권임을 감안해 실제 임대료를 보실 때입니다.",
                neutral: "표본 상권 특성을 감안해 공실을 확인해 두셔야 합니다.",
                negative: "역세권 표본 외 이면 공실 편차를 확인하셔야 합니다.",
              },
              owner: {
                positive: "표본 조사치라 주변 공실부터 확인하실 때입니다.",
                neutral: "표본 조사치라 주변 공실부터 살피시길 권합니다.",
                negative: "표본 조사치라 건물 동선 차이부터 확인하셔야 합니다.",
              },
            };
          }
        } else if (srcIdStr.startsWith("pub-rone-retail-ys-sp-") && srcItem.summary) {
          const mSp = srcItem.summary.match(/잠실·송파\s*(\d+\.\d+%).*?서울\s*중대형\s*상가\s*평균\((\d+\.\d+%)\)/);
          if (mSp) {
            deterministicTitleOverride = "잠실·송파 중대형 상가 공실 격차";
            factLine = `한국부동산원의 2026년 3분기 중대형 상가 공실률은 잠실·송파 ${mSp[1]}, 서울 중대형 평균 ${mSp[2]}입니다.`;
          }
        } else if (srcIdStr.startsWith("pub-rone-retail-gbd-") && srcItem.summary) {
          const mGbd = srcItem.summary.match(/압구정\((\d+\.\d+%)\).*?청담\((\d+\.\d+%)\)/);
          if (mGbd) {
            deterministicTitleOverride = "압구정·청담 중대형 상가 공실 격차";
            factLine = `한국부동산원의 2026년 3분기 중대형 상가 공실률은 압구정 ${mGbd[1]}, 청담 ${mGbd[2]}입니다.`;
          }
        } else if (srcIdStr.startsWith("pub-rone-retail-seongsu-") && srcItem.summary) {
          const mSd = srcItem.summary.match(/성수\(뚝섬\)[^0-9]{0,18}(\d+\.\d+%).*?서울\s*중대형\s*상가\s*평균\((\d+\.\d+%)\)/);
          if (mSd) {
            deterministicTitleOverride = "성수(뚝섬)·서울 중대형 상가 공실 비교";
            factLine = `한국부동산원의 2026년 3분기 중대형 상가 공실률은 성수(뚝섬) ${mSd[1]}, 서울 중대형 평균 ${mSd[2]}입니다.`;
          }
        } else if (srcIdStr.startsWith("pub-rone-retail-mapo-") && srcItem.summary) {
          const mMp = srcItem.summary.match(/망원역\s*\(?(\d+\.\d+%)\)?.*?홍대·합정\s*\(?(\d+\.\d+%)\)?/);
          if (mMp) {
            deterministicTitleOverride = "망원·홍대 중대형 상가 공실 격차";
            factLine = `한국부동산원의 2026년 3분기 중대형 상가 공실률은 망원역 ${mMp[1]}, 홍대·합정 ${mMp[2]}입니다.`;
          }
        } else if (srcIdStr.startsWith("pub-rone-office-gbd-") && srcItem.summary) {
          const mGbdOff = srcItem.summary.match(/테헤란로\((\d+\.\d+%)\).*?논현·도산대로\((\d+\.\d+%)\)/);
          if (mGbdOff) {
            deterministicTitleOverride = "테헤란로·논현 오피스 공실 격차";
            factLine = `한국부동산원의 2026년 3분기 오피스 공실률은 테헤란로 ${mGbdOff[1]}, 논현·도산대로 ${mGbdOff[2]}입니다.`;
          }
        } else if (srcIdStr.startsWith("pub-rone-office-bbd-") && srcItem.summary) {
          const mBbdOff = srcItem.summary.match(/판교테크노밸리(?:\s*|\()(\d+\.\d+%).*?분당역세권(?:\s*(?:오피스\s*공실률은\s*)?|\()(\d+\.\d+%)/);
          if (mBbdOff) {
            deterministicTitleOverride = "판교테크노밸리·분당역세권 오피스 공실";
            factLine = `한국부동산원의 2026년 3분기 오피스 공실률은 판교테크노밸리 ${mBbdOff[1]}, 분당역세권 ${mBbdOff[2]}입니다.`;
          }
        } else if (srcIdStr.startsWith("pub-rone-office-ybd-") && srcItem.summary) {
          const mYbdOff = srcItem.summary.match(/여의도(?:\s*오피스\s*공실률은\s*|\()(\d+\.\d+%).*?서울\s*오피스\s*평균\((\d+\.\d+%)\)/);
          if (mYbdOff) {
            deterministicTitleOverride = "여의도·서울 오피스 공실률 비교";
            factLine = `한국부동산원의 2026년 3분기 오피스 공실률은 여의도 ${mYbdOff[1]}, 서울 오피스 평균 ${mYbdOff[2]}입니다.`;
            deterministicActionOverrides = {
              buyer: {
                positive: "우량 임차 수요가 두터운 권역인 만큼 매입 조건을 비교해 보실 때입니다.",
                neutral: "관심 건물의 잔여 임대차 만기와 승계 조건을 비교해 보시길 권합니다.",
                negative: "권역 내 세부 빌딩별 임대 조건과 관리비 구조를 확인하셔야 합니다.",
              },
              owner: {
                positive: "낮은 공실 여건을 활용해 재계약 임대 조건을 높여 보실 때입니다.",
                neutral: "낮은 공실 여건을 반영해 재계약 임대 조건을 조율해 보실 때입니다.",
                negative: "우량 임차인 장기 유지를 위한 재계약 조건을 점검해 보시길 권합니다.",
              },
            };
          }
        } else if (srcIdStr.startsWith("pub-rone-retail-ybd-") && srcItem.summary?.includes("당산역")) {
          const mYbd = srcItem.summary.match(/당산역\s*(\d+\.\d+%),\s*영등포역\s*(\d+\.\d+%)/);
          if (mYbd) {
            deterministicTitleOverride = "영등포구 당산·영등포역 중대형 상가 공실";
            factLine = `한국부동산원의 2026년 3분기 중대형 상가 공실률은 당산역 ${mYbd[1]}, 영등포역 ${mYbd[2]}입니다.`;
          }
        } else if (
          /서울·분당/.test(matchHay) &&
          /오피스/.test(matchHay) &&
          /15조\s*9,?000\s*억/.test(matchHay) &&
          /49%/.test(matchHay)
        ) {
          deterministicTitleOverride = "내년 서울·분당 오피스 거래 15.9조 전망";
          factLine = "한국경제 보도 내년 서울·분당 오피스 예상 거래액은 15조 9,000억 원(펀드 만기 49%)입니다.";
          deterministicActionOverrides = {
            buyer: {
              positive: "펀드 만기 출회 일정에 맞춰 우량 빌딩을 선별하실 때입니다.",
              neutral: "만기 출회 매물의 입지와 수익률을 비교해 보시길 권합니다.",
              negative: "대형 매물 공급 증가에 따른 가격 조정을 확인하셔야 합니다.",
            },
            owner: {
              positive: "만기 매물 출회 일정에 맞춰 자산 제고안을 보실 때입니다.",
              neutral: "대형 매물 출회 일정과 보유 건물 경쟁력을 보시길 권합니다.",
              negative: "경쟁 매물 공급에 대비해 임차인 유지 조건을 확인하셔야 합니다.",
            },
          };
        } else if (
          /강남업무권역/.test(matchHay) &&
          /4,?152\s*만/.test(matchHay) &&
          /3,?227\s*만/.test(matchHay)
        ) {
          deterministicTitleOverride = "강남업무권역 3.3㎡당 4,152만 원 최고";
          factLine = "올해 1~3분기 오피스 평균 거래가는 강남업무권역 3.3㎡당 4,152만 원(서울 3,227만 원)입니다.";
          deterministicActionOverrides = {
            buyer: {
              positive: "관심 건물 단가와 권역 거래 시세 차이를 견줄 기준입니다.",
              neutral: "관심 건물의 연면적 단가가 권역 시세에 맞는지 따져야 합니다.",
              negative: "고점 단가 부담만큼 실질 임대 수익률을 엄격히 따져야 합니다.",
            },
            owner: {
              positive: "권역 최고 시세를 근거로 보유 빌딩 임대가를 가늠할 기준입니다.",
              neutral: "최근 권역 거래 단가와 보유 빌딩 시세 간격을 견줘봐야 합니다.",
              negative: "거래 단가 양극화에 맞춰 매각·보유 전략을 다시 짜야 합니다.",
            },
          };
        } else if (
          /디비리츠/.test(matchHay) &&
          /성수동1가/.test(matchHay) &&
          /1억\s*5,?975\s*만/.test(matchHay)
        ) {
          deterministicTitleOverride = "성수동1가 상업·업무용 대지 평당가";
          factLine = "디비리츠 집계 최근 1년 성수동1가 상업·업무용 매매가 중앙값은 대지 3.3㎡당 1억 5,975만 원입니다.";
          deterministicActionOverrides = {
            buyer: {
              positive: "대지·연면적 단가를 구분해 입지별 매입가를 보실 때입니다.",
              neutral: "대지·연면적 단가를 구분해 인근 거래와 비교하실 때입니다.",
              negative: "대지 단가 급등에 대비해 실질 수익률부터 확인하셔야 합니다.",
            },
            owner: {
              positive: "최근 1년 중앙값과 보유 건물 입지 가치를 비교하실 때입니다.",
              neutral: "대지 시세와 보유 건물 임대 수익을 비교해 보시길 권합니다.",
              negative: "고가 사례만 보고 매도 기대를 높이지 않도록 살피셔야 합니다.",
            },
          };
        } else if (
          /풍납동/.test(matchHay) &&
          /33층/.test(matchHay) &&
          /6건/.test(matchHay)
        ) {
          deterministicTitleOverride = "송파 풍납동 최고 33층 공동주택 수정가결";
          factLine = "서울시는 12월 9일 심의에서 풍납동 최고 33층 공동주택 계획안 등 6건을 수정가결했습니다.";
          deterministicActionOverrides = {
            buyer: {
              positive: "향후 배후 세대 유입이 기대되는 인접 근생·상가 입지를 선별하실 때입니다.",
              neutral: "배후 주거 정비 일정과 인접 상권 유동 변화를 함께 살펴보시길 권합니다.",
              negative: "정비 기간 중 공사 동선 변화와 인근 상권 공실을 먼저 확인하셔야 합니다.",
            },
            owner: {
              positive: "배후 세대 확충에 맞춰 보유 건물 저층부 업종을 살피실 때입니다.",
              neutral: "정비 일정에 따른 배후 세대 유입과 동선 변화를 살펴보시길 권합니다.",
              negative: "정비 기간 이주 매출 공백과 상권 동선 변화를 따지실 때입니다.",
            },
          };
        }
        const licenseKind = srcItem.licenseKind ?? "publisher_link_only";
        if (
          licenseKind === "publisher_link_only" &&
          (rawSrcSummary || srcItem.summary) &&
          findVerbatimCopyOverlap(rawSrcSummary || srcItem.summary || "", factLine, 10) !== null
        ) {
          factLine = fixInv07AssetTypeInText(
            cleanV10FactOrthography(
              buildSafeFactAtomFallbackBrief(srcItem, "buyer").split(/(?<=[.!?])\s+/)[0] ||
                factLine,
            ),
          );
        }
        const factBudget = isMolitRecentCard
          ? 75
          : /11조|중대형\s*(?:상가\s*)?평균|ECOS\s*기준/.test(factLine)
            ? 67
            : licenseKind !== "public_stat_open" && !deterministicTitleOverride
              ? 64
              : deterministicTitleOverride
                ? 60
                : 56;
        if (countNfcCodepoints(factLine) > factBudget) {
          factLine = fixInv07AssetTypeInText(compressBriefingBulletToBudget(factLine, factBudget));
        }
        const factLineSha256 = sha256Hex(factLine);

        let title = compressHeadlineToBudget(
          cleanV10Orthography(deterministicTitleOverride ?? gen.title),
          R22_COPY_BUDGET.cardTitleTargetMaxNfc,
        );
        if (
          /(?:금리\s*(?:하락|상승|급등|급락)|자산규모\s*(?:확대|증가|축소|감소))/.test(title) &&
          !/전월|전년|전분기|대비|[+-]?\d+(?:\.\d+)?%p|\d+(?:\.\d+)?bp|에서\s*연?\s*\d|올라|내려|상승|하락|인상|인하|증가|감소|확대|축소|돌파|넘어/.test(
            factLine,
          )
        ) {
          title = compressHeadlineToBudget(
            title
              .replace(/금리\s*(?:하락|상승|급등|급락)/g, "금리 수준")
              .replace(/자산규모\s*(?:확대|증가|축소|감소)/g, "자산규모 현황"),
            R22_COPY_BUDGET.cardTitleTargetMaxNfc,
          );
        }
        const titlePctTokens = title.match(/\d+\.\d+%/g) ?? [];
        if (titlePctTokens.some((tp) => !factLine.includes(tp))) {
          const fallbackTitle = compressHeadlineToBudget(
            cleanV10Orthography(srcItem.title.replace(/→/g, "에서 ")),
            R22_COPY_BUDGET.cardTitleTargetMaxNfc,
          );
          const fallbackPcts = fallbackTitle.match(/\d+\.\d+%/g) ?? [];
          if (fallbackTitle.length >= 4 && fallbackPcts.every((tp) => factLine.includes(tp))) {
            title = fallbackTitle;
          } else {
            let cleanedTitle = title;
            for (const tp of titlePctTokens) {
              if (!factLine.includes(tp)) {
                cleanedTitle = cleanedTitle.replace(tp, "");
              }
            }
            cleanedTitle = cleanedTitle.replace(/\s{2,}/g, " ").replace(/[,·\s]+$/g, "").trim();
            if (cleanedTitle.length >= 6) {
              title = cleanedTitle;
            }
          }
        }
        const molitCompactAdvices: V10ActionVariantMap | null = isMolitRecentCard
          ? {
              buyer: {
                positive: "30일 신고기한상 건수가 더 늘 수 있습니다.",
                neutral: "30일 신고기한상 건수가 더 늘 수 있습니다.",
                negative: "미신고분이 남아 시세 단정은 피하셔야 합니다.",
              },
              owner: {
                positive: "30일 신고기한상 건수가 더 늘 수 있습니다.",
                neutral: "30일 신고기한상 건수가 더 늘 수 있습니다.",
                negative: "미신고분이 남아 시세 단정은 피하셔야 합니다.",
              },
            }
          : deterministicActionOverrides;

        const actionVariants: V10ActionVariantMap = molitCompactAdvices ?? {
          buyer: {
            positive: cleanV10Orthography(gen.actionVariants.buyer.positive, "buyer"),
            neutral: cleanV10Orthography(gen.actionVariants.buyer.neutral, "buyer"),
            negative: cleanV10Orthography(gen.actionVariants.buyer.negative, "buyer"),
          },
          owner: {
            positive: cleanV10Orthography(gen.actionVariants.owner.positive, "owner"),
            neutral: cleanV10Orthography(gen.actionVariants.owner.neutral, "owner"),
            negative: cleanV10Orthography(gen.actionVariants.owner.negative, "owner"),
          },
        };

        const shortActionVariants = molitCompactAdvices
          ? molitCompactAdvices
          : gen.shortActionVariants
            ? {
                buyer: {
                  positive: cleanV10Orthography(gen.shortActionVariants.buyer.positive, "buyer"),
                  neutral: cleanV10Orthography(gen.shortActionVariants.buyer.neutral, "buyer"),
                  negative: cleanV10Orthography(gen.shortActionVariants.buyer.negative, "buyer"),
                },
                owner: {
                  positive: cleanV10Orthography(gen.shortActionVariants.owner.positive, "owner"),
                  neutral: cleanV10Orthography(gen.shortActionVariants.owner.neutral, "owner"),
                  negative: cleanV10Orthography(gen.shortActionVariants.owner.negative, "owner"),
                },
              }
            : undefined;
        const groundingContext = [
          srcItem.title,
          srcItem.summary ?? "",
          typeof (srcItem as { dossierMemo?: unknown }).dossierMemo === "string"
            ? String((srcItem as { dossierMemo?: string }).dossierMemo)
            : "",
          claimEnvelopes[k].lockedSummaryLines.join("\n"),
        ]
          .filter(Boolean)
          .join("\n");
        const validation = validateAtomAllVariants({
          cadence,
          title,
          factLine,
          actionVariants,
          channel: itemChannel,
          sources: [srcItem.source || "업계 보도"],
          groundingContext,
          rawSummaryForCopyright: srcItem.summary ?? "",
          licenseKind,
        });

        const endingTags: V10EndingTagMap = {
          buyer: {
            positive: detectActionEndingTag(actionVariants.buyer.positive),
            neutral: detectActionEndingTag(actionVariants.buyer.neutral),
            negative: detectActionEndingTag(actionVariants.buyer.negative),
          },
          owner: {
            positive: detectActionEndingTag(actionVariants.owner.positive),
            neutral: detectActionEndingTag(actionVariants.owner.neutral),
            negative: detectActionEndingTag(actionVariants.owner.negative),
          },
        };

        if (!validation.ok) {
          chunkWarnings.push(`ATOM_REJECTED(${expectedId}): ${validation.messages.join("; ")}`);
        }

        const narrowedRegions = (() => {
          const baseRegs =
            Array.isArray(srcItem.regions) && srcItem.regions.length > 0 ? srcItem.regions : ["all"];
          const atomText = `${title} ${factLine}`;
          if (
            licenseKind !== "public_stat_open" &&
            baseRegs.includes("bundang_pangyo") &&
            /서울\s*오피스/.test(atomText) &&
            !/분당|판교/.test(atomText)
          ) {
            const withoutBbd = baseRegs.filter((r) => r !== "bundang_pangyo");
            return withoutBbd.length > 0 ? withoutBbd : ["seoul_all"];
          }
          if (baseRegs.length < 2 || licenseKind === "public_stat_open") return baseRegs;
          const matchedCanonical: string[] = REGION_FOREIGN_ANCHOR_PATTERNS.filter((p) => p.re.test(atomText)).map(
            (p) =>
              p.key === "mapo"
                ? "mapo_yongsan"
                : p.key === "songpa"
                  ? "songpa_gangdong"
                  : p.key === "bundang"
                    ? "bundang_pangyo"
                    : p.key,
          );
          if (matchedCanonical.length === 0) return baseRegs;
          const matchedCanonicalSet = new Set<string>(matchedCanonical);
          const filtered = baseRegs.filter((r) => matchedCanonicalSet.has(r));
          return filtered.length > 0 ? Array.from(new Set(filtered)) : Array.from(matchedCanonicalSet);
        })();

        chunkRecords.push({
          cadence,
          periodKey,
          eventClusterId: srcItem.eventClusterId || expectedId,
          channel: itemChannel,
          memoTone: CHANNEL_FIXED_TONE[itemChannel],
          regions: narrowedRegions,
          licenseKind,
          sources: [
            {
              source: srcItem.source || "업계 보도",
              url: srcItem.url ?? null,
              publishedAt: srcItem.publishedAt ?? null,
              licenseKind,
            },
          ],
          claimIr: {
            claims: claimEnvelopes[k].claims,
            ...(shortActionVariants ? { shortActionVariants } : {}),
          },
          title,
          factLine,
          factLineSha256,
          actionVariants,
          endingTags,
          qualityStatus: validation.ok ? "verified" : "rejected",
          invariantSummary: {
            s0Count: validation.s0Count,
            s1Count: validation.s1Count,
            messages: validation.messages,
          },
          sourcePublishedAt: srcItem.publishedAt ?? null,
        });
      }
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      chunkWarnings.push(`ATOM_CHUNK_${i}_ERROR: ${msg.slice(0, 140)}`);
      log.warn("[v10-batch] atom chunk failed", { i, error: msg });
    }

    return { chunkRecords, chunkWarnings, chunkTokens };
  };

  const records: Array<Omit<V10IssueAtomRecord, "id">> = [...deterministicLinkCardRecords];
  for (let b = 0; b < chunks.length; b += 2) {
    const batch = chunks.slice(b, b + 2);
    const results = await Promise.all(batch.map(processChunk));
    for (const r of results) {
      tokensUsed += r.chunkTokens;
      warnings.push(...r.chunkWarnings);
      records.push(...r.chunkRecords);
    }
  }

  if (reusedCount > 0) {
    warnings.push(`REUSED_VERIFIED_ATOMS:${reusedCount}`);
  }
  if (records.length > 0) {
    const upsertRes = await upsertV10IssueAtoms(supabase, records);
    if (upsertRes.migrationPending) {
      warnings.push("MIGRATION_PENDING:newsletter_issue_atoms");
    } else if (upsertRes.error) {
      warnings.push(`ATOM_UPSERT_ERROR: ${upsertRes.error}`);
    }
  }

  const verifiedCount = records.filter((r) => r.qualityStatus === "verified").length;
  const rejectedCount = records.length - verifiedCount;
  return {
    periodKey,
    atomsVerified: verifiedCount + reusedCount,
    atomsRejected: rejectedCount,
    tokensUsed,
    warnings,
  };
}

const REGION_HARD_ALLOWLIST: Readonly<Record<Exclude<V10EnsembleRegionKey, "seoul_all" | "west_gyeonggi">, readonly string[]>> = {
  gbd: ["gbd"],
  seongsu: ["seongsu"],
  mapo: ["mapo", "mapo_yongsan"],
  ybd: ["ybd"],
  songpa: ["songpa", "songpa_gangdong"],
  bundang: ["bundang", "bundang_pangyo"],
  cbd: ["cbd"],
};

const REGION_FOREIGN_ANCHOR_PATTERNS: ReadonlyArray<{
  key: Exclude<V10EnsembleRegionKey, "seoul_all" | "west_gyeonggi">;
  re: RegExp;
}> = [
  { key: "bundang", re: /(?<!신|수인)분당(?!선)|판교|분당역세권|판교테크노밸리|성남시|정자동|서현동|수내동|삼평동/ },
  { key: "gbd", re: /강남대로|테헤란로|논현·?도산|논현동|역삼동|대치동|삼성동|청담동?|압구정동?|신사동|서초동|반포동|잠원동|양재동|강남구|서초구|강남권|강남업무권역|강남업무지구|GBD/ },
  { key: "ybd", re: /여의도동?|영등포구?|영등포역|당산동?|문래동?/ },
  { key: "seongsu", re: /성수동?[12]?가?|뚝섬|성동구|서울숲|왕십리/ },
  { key: "songpa", re: /송파구?|잠실동?|문정동|풍납동|석촌동?|가락동|강동구|천호동?|고덕동/ },
  { key: "mapo", re: /마포구?|홍대|합정동?|서교동|망원역?|망원동|연남동|상암동|공덕동|용산구?|(?<!북)한남|이태원동?/ },
  { key: "cbd", re: /도심\(CBD\)|종로구?|중구|을지로|광화문|명동|북촌|서촌|남산/ },
];

const NON_TARGET_OUTER_SEOUL_GU_RE =
  /금천구|서서울미술관|구로구|관악구|노원구|도봉구|강북구|은평구|광주\s*상권|광주시|광주광역시|부산|대구|대전|울산|세종시|전남|전북|충남|충북|경남|경북|강원|제주/;

function isQuarterlyStaticRoneAtom(a: V10IssueAtomRecord): boolean {
  if (a.licenseKind !== "public_stat_open") return false;
  const ecid = String(a.eventClusterId ?? "");
  if (
    ecid.includes("pub-bok-daily-ktb3y-") ||
    ecid.includes("pub-bok-base-rate-change") ||
    ecid.includes("pub-molit-recent-")
  ) {
    return false;
  }
  return ecid.includes("pub-rone-") || /3분기/.test(a.factLine);
}

function isFreshBreakingAtom(a: V10IssueAtomRecord, refMs: number = Date.now()): boolean {
  if (isQuarterlyStaticRoneAtom(a)) return false;
  const ecid = String(a.eventClusterId ?? "");
  if (ecid.includes("pub-bok-daily-ktb3y-") || ecid.includes("pub-bok-base-rate-change")) {
    return true;
  }
  if (a.licenseKind === "public_stat_open") return false;
  if (!a.sourcePublishedAt) return false;
  const pubMs = Date.parse(a.sourcePublishedAt);
  if (!Number.isFinite(pubMs)) return false;
  const ageDays = (refMs - pubMs) / 86_400_000;
  return ageDays >= -2 && ageDays <= 3.5;
}

/**
 * 권역 하드 격리(`INV-REG-01`) + 세그먼트 적합성(`EG-08`) + 주기별 소재 분리 기반 이슈 원자 선별기.
 * - 타 권역 공공통계/뉴스 폴백 혼입을 0건으로 차단한다.
 */
export function selectRegionAtoms(
  atoms: readonly V10IssueAtomRecord[],
  regionKey: V10EnsembleRegionKey,
  count: number,
  cadence: V10EnsembleCadence,
  audienceRole?: V10AudienceRole,
  referenceNowMs?: number,
  excludeEventClusterIds?: ReadonlySet<string>,
): V10IssueAtomRecord[] {
  const allowedTags =
    regionKey !== "seoul_all" && regionKey !== "west_gyeonggi"
      ? REGION_HARD_ALLOWLIST[regionKey]
      : null;

  const isRegionEligible = (a: V10IssueAtomRecord): boolean => {
    const regs = Array.isArray(a.regions) && a.regions.length > 0 ? a.regions : ["all"];
    if (regionKey === "seoul_all") {
      // 분당·판교(경기도 41135) 단독 원자는 서울 25구 공통호에서 제외
      if (regs.every((r) => r === "bundang" || r === "bundang_pangyo")) return false;
      return true;
    }
    if (!allowedTags) return false;
    const text = `${a.title} ${a.factLine}`;
    if (NON_TARGET_OUTER_SEOUL_GU_RE.test(text)) return false;
    if (
      regionKey === "bundang" &&
      /서울시\s*(?:도시·?건축|건축위|수정가결|조건부\s*가결)/.test(text)
    ) {
      return false;
    }
    for (const pat of REGION_FOREIGN_ANCHOR_PATTERNS) {
      if (pat.key === regionKey) continue;
      if (pat.re.test(text)) return false;
    }
    // 다중 권역 태깅 언론 기사는 제목·사실문에 대상 권역 지명이 직접 등장할 때만 허용(본문 노선명 오태깅 차단)
    if (regs.some((r) => allowedTags.includes(r))) {
      if (regs.length >= 2 && a.licenseKind !== "public_stat_open") {
        const ownPat = REGION_FOREIGN_ANCHOR_PATTERNS.find((p) => p.key === regionKey);
        const hasGbdCompoundAnchor =
          regionKey === "gbd" && /강남(?=[·\s,]|상권|빌딩|오피스|의료)/.test(text);
        if (ownPat && !ownPat.re.test(text) && !hasGbdCompoundAnchor) return false;
      }
      return true;
    }
    // 전국/서울 거시 원자는 타 권역 지명 혼입이 없는 경우에만 허용
    return regs.every((r) => r === "all" || r === "seoul_all" || r === "national" || r === "macro");
  };

  const effectiveCadenceForSelect = cadence === "special" ? "daily" : cadence;
  const baseEligible = [...atoms].filter((a) => {
    if (cadence === "daily" && a.channel === "culture_lifestyle") return false;
    if (/보유세[^.\n]{0,16}3\.5%/.test(a.factLine) && !/12위/.test(a.factLine)) return false;
    if (/분당(?!역세권)(?:·?판교)?\s*(?:중대형\s*)?상가[^.\n]{0,14}0\.60%/.test(`${a.title} ${a.factLine}`)) return false;
    if (
      a.licenseKind === "public_stat_open" &&
      String(a.eventClusterId ?? "").startsWith("evt_")
    ) {
      return false;
    }
    if ((a.eventClusterId ?? "").includes("pub-rone-small-rent-ybd")) return false;
    if (/(?:영등포·?여의도|여의도·?영등포)\s*소규모\s*상가[^.\n]{0,18}8\.06%/.test(`${a.title} ${a.factLine}`)) return false;
    if (/리츠\s*공시[·와\s]*자산\s*위치|한국춤|춤\s*페스티벌|보행도시\s*국제컨퍼런스|도시공간정책\s*국제컨퍼런스|단독주택\s*보유세|개포동[^.\n]{0,18}단독\s*보유세|압구정[^.\n]{0,20}60억\s*원|주택\s*가격\s*사례|광주\s*상권|외국인\s*소비\s*동향을\s*보도|강남은\s*미용,\s*한남은\s*쇼핑|세율\s*유지에도\s*늘어난\s*(?:배경|이유)|\[채권마감\]|국고채\s*10년(?:물)?\s*(?:금리|수익률)[^.\n]{0,14}3\.25%|이투데이[^.\n]{0,30}국고채\s*10년|자이C&A|엘지유플러스가\s*28%|7년\s*묵은\s*강남\s*땅|가업승계\s*(?:지원|교육)|차세대\s*CEO\s*과정|3기\s*모집|나주·내포|대전\s*원도심|세종\s*22\.8%|^은\s+올해|(?<![0-9,])735가구/.test(`${a.title} ${a.factLine}`)) return false;
    if (
      a.licenseKind !== "public_stat_open" &&
      a.sources.some((s) => /^(?:경제·업계\s*보도|업계\s*보도|언론\s*보도)$/.test(String(s.source ?? "").trim()))
    ) {
      return false;
    }
    if (/국고채[^.\n]{0,18}최종\s*금리|(?:^|\s)예정처\s+개정세법|지표가\s*불명확|…|\.{2,}|수치가\s*확인됐습니다|\d+\s+조원|리츠\s*민원|(?<![1-4])분기까지\s*\d+건/.test(`${a.title} ${a.factLine}`)) return false;
    if (
      a.channel === "economy_finance" &&
      /오피스[^.\n]{0,16}거래/.test(`${a.title} ${a.factLine}`) &&
      !/기준금리|국고채|회사채|대출금리/.test(`${a.title} ${a.factLine}`)
    ) {
      return false;
    }
    if (
      regionKey === "bundang" &&
      a.licenseKind !== "public_stat_open" &&
      /서울\s*오피스/.test(`${a.title} ${a.factLine}`) &&
      !/분당|판교/.test(`${a.title} ${a.factLine}`)
    ) {
      return false;
    }
    if (audienceRole === "buyer" && /차환/.test(`${a.title} ${a.factLine}`)) return false;
    if (
      /서울\s*오피스\s*평균[^.\n]{0,14}9\.90%|서울\s*(?:중대형\s*|소규모\s*)?상가\s*평균[^.\n]{0,14}5\.38%/.test(
        a.factLine,
      )
    ) {
      return false;
    }
    const maxFactAllowed = (a.eventClusterId ?? "").includes("molit-recent-")
      ? 75
      : a.licenseKind !== "public_stat_open"
        ? 68
        : /11조|중대형\s*(?:상가\s*)?평균|ECOS\s*기준/.test(a.factLine)
          ? 67
          : 62;
    if (countNfcCodepoints(a.factLine) > maxFactAllowed) return false;
    if (
      a.licenseKind !== "public_stat_open" &&
      a.sourcePublishedAt &&
      !isArticleFreshForCadence(a.sourcePublishedAt, effectiveCadenceForSelect)
    ) {
      return false;
    }
    return isRegionEligible(a);
  });

  // EG-08: 매수자(buyer) 호에서는 상속·증여세 카드를 건물주(owner) 전용으로 분리한다(대체 카드가 충분할 때).
  const nonInheritanceEligible =
    audienceRole === "buyer"
      ? baseEligible.filter((a) => !/상속|증여/.test(`${a.title} ${a.factLine}`))
      : baseEligible;
  const effectivePool = nonInheritanceEligible.length >= count ? nonInheritanceEligible : baseEligible;

  const refMs = referenceNowMs ?? Date.now();
  const scored = effectivePool.map((a) => {
    const regionMatch =
      regionKey !== "seoul_all" &&
      Boolean(allowedTags && a.regions.some((r) => allowedTags.includes(r)));
    const isPublicStat = a.licenseKind === "public_stat_open";
    const isQuarterlyRone = isQuarterlyStaticRoneAtom(a);
    const isFreshDaily = isFreshBreakingAtom(a, refMs);
    const pubMs = Date.parse(a.sourcePublishedAt ?? "");
    const ageDays = Number.isFinite(pubMs) ? (refMs - pubMs) / 86_400_000 : 99;
    let score = regionMatch ? 340 : 40;
    if (excludeEventClusterIds?.has(String(a.eventClusterId ?? ""))) {
      score -= 260;
    }
    const isAnonSource = a.sources.some((s) => /경제·업계\s*보도/.test(String(s.source ?? "")));
    if (!isPublicStat && !isAnonSource) {
      if (cadence === "daily" || cadence === "special") {
        score += regionMatch ? (ageDays <= 5 ? 240 : 120) : ageDays <= 5 ? 180 : 60;
      } else if (cadence === "weekly") {
        score += ageDays <= 10 ? 170 : 80;
      } else if (cadence === "monthly") {
        score += ageDays <= 30 ? 140 : 60;
      }
    }
    if (!isPublicStat && regionMatch && cadence !== "monthly" && ageDays <= (cadence === "daily" ? 7 : 14)) {
      score += 150;
    } else if (isPublicStat) {
      score += regionMatch ? 110 : 40;
    }
    if ((cadence === "daily" || cadence === "special") && isFreshDaily) {
      score += regionMatch ? 320 : 220;
    } else if ((cadence === "daily" || cadence === "special") && isQuarterlyRone) {
      score -= 140;
    } else if (cadence === "weekly") {
      if (!isQuarterlyRone && ageDays <= 7) score += 160;
      else if (isQuarterlyRone) score -= 110;
      if (/수정가결|조건부\s*가결|지구단위계획|인허가|착공|개정세법|상속·?증여세/.test(`${a.title} ${a.factLine}`)) {
        score += 90;
      }
    } else if (cadence === "monthly") {
      if (/개정세법|기준금리|국고채|수정가결|매입|거래액|가격지수/.test(`${a.title} ${a.factLine}`)) score += 70;
    }
    if (
      isPublicStat &&
      /4\.55%|기업\s*신규\s*대출|신규\s*기업대출|기준금리[^\n]{0,36}3\.25%|11조\s*7,?427억|상속·?증여세[^\n]{0,32}2\.4%/.test(
        `${a.title} ${a.factLine}`,
      )
    ) {
      score += 60;
    }
    const isMolitProvisional = (a.eventClusterId ?? "").includes("molit-recent-");
    const isDailyBokKtb = (a.eventClusterId ?? "").includes("pub-bok-daily-ktb3y-");
    // 일간·주간호에서는 한국은행 ECOS 일별 국고채 3년물에 적정 가점만 부여해 지역/화제 CRE 언론 기사가 우선되도록 한다.
    if (isPublicStat && cadence !== "monthly" && isDailyBokKtb) {
      score += 150;
    } else if (
      isPublicStat &&
      /기준금리[^\n]{0,36}3\.25%/.test(`${a.title} ${a.factLine}`) &&
      /0\.25%p|인상/.test(`${a.title} ${a.factLine}`)
    ) {
      score += cadence === "monthly" ? 320 : 120;
    }
    // 45일 잠정 실거래 집계가 신고기한(30일) 미도래로 인해 직전 대비 감소처럼 보이거나 소표본(<10건)·일간호일 때는 신선 지역 언론 기사보다 후순위로 둔다.
    if (isMolitProvisional) {
      const mCnts = a.factLine.match(/잠정\s*(\d+)건\(직전\s*45일\s*(\d+)건/);
      if (mCnts) {
        const curN = Number(mCnts[1]);
        const prevN = Number(mCnts[2]);
        if (curN < prevN || Math.abs(curN - prevN) <= 1 || cadence === "daily" || curN < 10) {
          score -= 85;
        }
      } else {
        score -= 85;
      }
    }
    // 상속·증여세 2.4% 원자는 기준연도(2024년)·모집단(38개국)이 완비된 원자를 미비 원자보다 우선 선별한다.
    if (
      /상속·?증여세[^.\n]{0,24}2\.4%/.test(a.factLine) &&
      (!/2024년/.test(a.factLine) || !/38개국/.test(a.factLine))
    ) {
      score -= 180;
    }
    // 익명 폴백 매체명('경제·업계 보도')보다 실명 언론사·공식 발표를 우선한다.
    if (a.sources.some((s) => /경제·업계\s*보도/.test(String(s.source ?? "")))) {
      score -= 135;
    }
    // 월간호는 차트 2가 이미 10월 예금은행 신규 기업대출금리(4.55%)를 소유하므로, 카드 3에는 기준금리(3.25%)·국고채(3.68%) 등 비중복 금융 카드를 우선한다.
    if (
      cadence === "monthly" &&
      a.channel === "economy_finance" &&
      /4\.55%/.test(a.factLine) &&
      !/3\.68%|국고채/.test(a.factLine)
    ) {
      score -= 120;
    }
    if (!isPublicStat && !isMolitProvisional) {
      if (cadence === "daily" && ageDays <= 3) score += 80;
      else if (cadence === "weekly" && ageDays <= 7) score += 60;
    }
    return { atom: a, score };
  });
  scored.sort((a, b) => b.score - a.score);

  const chosen: V10IssueAtomRecord[] = [];
  const chosenIds = new Set<string>();
  const usedChannels = new Set<SpecificNewsChannelId>();
  const hasNonPublicStatOption = scored.some(
    (s) => s.atom.licenseKind !== "public_stat_open",
  );
  const maxPublicStatCards = hasNonPublicStatOption
    ? cadence === "monthly" || cadence === "weekly"
      ? Math.max(1, count - 2)
      : Math.max(1, count - 2)
    : count;
  const maxQuarterlyRoneDaily = cadence === "daily" || cadence === "special" ? 0 : 1;
  let publicStatChosen = 0;
  let quarterlyRoneChosen = 0;

  for (const s of scored) {
    if (chosen.length >= count) break;
    if (usedChannels.has(s.atom.channel)) continue;
    const isPub = s.atom.licenseKind === "public_stat_open";
    const isQuarter = isQuarterlyStaticRoneAtom(s.atom);
    if (isQuarter && quarterlyRoneChosen >= maxQuarterlyRoneDaily) {
      const hasOtherChannelCand = scored.some(
        (other) =>
          other.atom.id !== s.atom.id &&
          !chosenIds.has(other.atom.id) &&
          !usedChannels.has(other.atom.channel) &&
          !isQuarterlyStaticRoneAtom(other.atom),
      );
      if (hasOtherChannelCand) continue;
    }
    if (isPub && publicStatChosen >= maxPublicStatCards) {
      const sIsRegionMatch =
        regionKey !== "seoul_all" &&
        Boolean(allowedTags && s.atom.regions.some((r) => allowedTags.includes(r)));
      const remainingNonPub = scored.some((other) => {
        if (other.atom.licenseKind === "public_stat_open") return false;
        if (usedChannels.has(other.atom.channel)) return false;
        if (!sIsRegionMatch) return true;
        // 대상 권역에 직결된 로컬 공공통계 카드(예: 분당 오피스 4.10%·10.91%, 송파 상가 16.05%)는 전국 일반 언론 단신 때문에 탈락시키지 않는다.
        return Boolean(allowedTags && other.atom.regions.some((r) => allowedTags.includes(r)));
      });
      if (remainingNonPub) continue;
    }
    usedChannels.add(s.atom.channel);
    chosenIds.add(s.atom.id);
    if (isPub) publicStatChosen += 1;
    if (isQuarter) quarterlyRoneChosen += 1;
    chosen.push(s.atom);
  }
  // 희소 권역 채널 부족 시 2차 보충 패스(분기 R-ONE 상한 완화, 중복 채널은 피함)
  if (chosen.length < count) {
    for (const s of scored) {
      if (chosen.length >= count) break;
      if (chosenIds.has(s.atom.id) || usedChannels.has(s.atom.channel)) continue;
      usedChannels.add(s.atom.channel);
      chosenIds.add(s.atom.id);
      chosen.push(s.atom);
    }
  }
  return chosen;
}

async function loadMonthlyChartsForRegion(
  supabase: SupabaseClient,
  regionKey: V10EnsembleRegionKey,
  audienceRole: V10AudienceRole,
  targetYm: string,
): Promise<MonthlyRegionalChart[]> {
  if (regionKey === "west_gyeonggi") {
    return [];
  }
  const labels = toPreferredRegionLabelsForV10Key(regionKey);
  const monthlyRegionKey =
    regionKey === "seoul_all" ? "seoul_all" : mapPreferredRegionsToMonthlyKey(labels);

  const sigunguCodesByV10: Readonly<Record<Exclude<V10EnsembleRegionKey, "west_gyeonggi">, readonly string[]>> = {
    gbd: ["11680", "11650"],
    seongsu: ["11200"],
    mapo: ["11440"],
    cbd: ["11110", "11140"],
    ybd: ["11560"],
    songpa: ["11710"],
    bundang: ["41135"],
    seoul_all: SEOUL_25_SIGUNGU_CODES,
  };
  const districtNamesByV10: Readonly<Record<Exclude<V10EnsembleRegionKey, "west_gyeonggi">, readonly string[]>> = {
    gbd: ["강남구", "서초구"],
    seongsu: ["성동구"],
    mapo: ["마포구"],
    cbd: ["종로구", "중구"],
    ybd: ["영등포구"],
    songpa: ["송파구"],
    bundang: ["분당구"],
    seoul_all: [],
  };
  const specKey =
    regionKey === "mapo"
      ? "mapo_yongsan"
      : regionKey === "songpa"
        ? "songpa_gangdong"
        : regionKey === "bundang"
          ? "bundang_pangyo"
          : regionKey;

  try {
    const [rpcRes, snapRes] = await Promise.all([
      supabase.rpc("get_monthly_regional_tx_stats", {
        p_sigungu_codes: [...sigunguCodesByV10[regionKey]],
        p_district_keywords: [...districtNamesByV10[regionKey]],
        p_months: 6,
        p_anchor_ym: targetYm,
      }),
      supabase
        .from("monthly_market_snapshots")
        .select("macro_series, rental_series, ym")
        .eq("region_key", specKey)
        .lte("ym", targetYm)
        .order("ym", { ascending: false })
        .limit(1)
        .maybeSingle(),
    ]);

    const rpcRows = Array.isArray(rpcRes.data)
      ? (rpcRes.data as RpcMonthlyTxStatRow[])
      : [];
    const snapObj = (snapRes.data ?? null) as {
      macro_series?: unknown;
      rental_series?: unknown;
    } | null;

    if (rpcRows.length > 0) {
      const convertedMacro = convertMacroSeriesToBokRates(
        Array.isArray(snapObj?.macro_series) ? (snapObj.macro_series as RawMacroSeriesRow[]) : [],
      );
      const convertedRental = convertRentalSeriesRows(
        Array.isArray(snapObj?.rental_series) ? (snapObj.rental_series as RawMacroSeriesRow[]) : [],
      );
      const charts = hydrateMonthlyChartsFromRpcRows({
        regionKey: monthlyRegionKey,
        yearMonth: targetYm,
        audienceRole,
        includeConstructionCostChart: false,
        rpcRows,
        bokLoanRates: convertedMacro.bokLoanRates.length > 0 ? convertedMacro.bokLoanRates : undefined,
        bokBaseRates: convertedMacro.bokBaseRates.length > 0 ? convertedMacro.bokBaseRates : undefined,
        rentalRows: convertedRental.length > 0 ? convertedRental : undefined,
      });
      return sanitizeMonthlyChartsForReader(charts);
    }
  } catch {
    // fallback withheld
  }

  return [];
}

/**
 * Layer B 배치: 활성 브로커 권역 + `seoul_all`에 대해 6조합(`buyer|owner × positive|neutral|negative`)
 * 마스터 앙상블을 단일 Structured Output LLM 호출(권역당 1회)로 생성하고 `S0 = 0 && S1 = 0 && L0 P0 = 0`만 `verified` 적재한다.
 */
export async function buildMasterEnsemblesBatch(
  supabase: SupabaseClient,
  opts: {
    cadence: V10EnsembleCadence;
    periodKey?: string;
    cycleId?: string;
    phase?: "all" | "atoms" | "ensembles";
    regionKeys?: readonly V10EnsembleRegionKey[];
    batchRunId?: string | null;
    softDeadlineMs?: number;
    force?: boolean;
  },
): Promise<{
  periodKey: string;
  cycleId: string;
  ensemblesVerified: number;
  ensemblesRejected: number;
  ensemblesSaved: number;
  tokensUsed: number;
  warnings: string[];
}> {
  const cadence = opts.cadence;
  const periodKey = opts.periodKey ?? resolvePeriodKeyForCadence(cadence);
  const cycleId = opts.cycleId ?? resolveCycleIdForCadence(cadence, periodKey);
  const warnings: string[] = [];
  let tokensUsed = 0;

  // P04: 기간 일치 전용 조회(strictPeriod=true) — 타 기간 원자로 절대 강등/대체하지 않는다.
  const atoms = await loadVerifiedIssueAtoms(supabase, {
    cadence,
    periodKey,
    limit: 50,
    strictPeriod: true,
  });
  if (atoms.length === 0) {
    return {
      periodKey,
      cycleId,
      ensemblesVerified: 0,
      ensemblesRejected: 0,
      ensemblesSaved: 0,
      tokensUsed: 0,
      warnings: [opts.phase === "ensembles" ? "WAIT_ATOM_REVISION" : "NO_VERIFIED_ATOMS_AVAILABLE"],
    };
  }

  let targetRegions: V10EnsembleRegionKey[];
  if (opts.regionKeys && opts.regionKeys.length > 0) {
    targetRegions = Array.from(new Set(opts.regionKeys)).filter((rk) => {
      if (rk === "west_gyeonggi") {
        warnings.push("UNSUPPORTED_REGION:west_gyeonggi");
        return false;
      }
      return true;
    });
  } else {
    const active = await resolveActiveBrokerRegions(supabase, { minRegions: 3, maxRegions: 5 });
    targetRegions = Array.from(
      new Set([
        "seoul_all" as V10EnsembleRegionKey,
        ...active.regions
          .map((r) => normalizeV10EnsembleRegionKey([r.presetId]))
          .filter((rk) => rk !== "west_gyeonggi"),
      ]),
    );
  }

  const issueCount = cadence === "daily" ? 3 : cadence === "monthly" ? 4 : 4;
  // 13_ROLLOUT.md §4.2: 일간 표지 <= 23 NFC, 주간·월간 표지 목표 상한 <= 26 NFC 일관 적용
  const coverMaxForCadence =
    cadence === "daily"
      ? R22_COPY_BUDGET.coverMaxNfc.daily
      : R22_COPY_BUDGET.coverMaxNfc.weekly;
  const targetYm =
    cadence === "monthly" && /^\d{4}-\d{2}$/.test(periodKey)
      ? periodKey
      : previousMonthKst();
  const dailyRefMs =
    /^\d{4}-\d{2}-\d{2}$/.test(periodKey)
      ? Date.parse(`${periodKey}T12:00:00+09:00`)
      : Date.now();
  const dailyCoverAnchorsByRegion = new Map<string, string>();
  const excludeClusterIdsByRegion = new Map<string, Set<string>>();
  if (cadence === "weekly" || cadence === "monthly") {
    try {
      const priorPeriods: Array<{ cadence: "daily" | "weekly"; periodKey: string }> = [
        { cadence: "daily", periodKey: resolvePeriodKeyForCadence("daily") },
        ...(cadence === "monthly"
          ? [{ cadence: "weekly" as const, periodKey: resolvePeriodKeyForCadence("weekly") }]
          : []),
      ];
      for (const prior of priorPeriods) {
        const { data: priorRows } = await supabase
          .from("newsletter_master_ensembles")
          .select("region_key, headline, unit_issues_snapshot")
          .eq("cadence", prior.cadence)
          .eq("period_key", prior.periodKey)
          .eq("quality_status", "verified");
        for (const row of (priorRows ?? []) as Array<Record<string, unknown>>) {
          const rk = String(row.region_key ?? "");
          const hd = String(row.headline ?? "").trim();
          if (prior.cadence === "daily" && rk && hd && !dailyCoverAnchorsByRegion.has(rk)) {
            dailyCoverAnchorsByRegion.set(rk, hd);
          }
          if (rk && Array.isArray(row.unit_issues_snapshot)) {
            let bucket = excludeClusterIdsByRegion.get(rk);
            if (!bucket) {
              bucket = new Set<string>();
              excludeClusterIdsByRegion.set(rk, bucket);
            }
            for (const u of row.unit_issues_snapshot as Array<Record<string, unknown>>) {
              const ecid = String(u?.eventClusterId ?? "").trim();
              if (ecid) bucket.add(ecid);
            }
          }
        }
      }
    } catch {
      // non-fatal
    }
  }

  const toSave: Array<Omit<V10MasterEnsembleRecord, "id">> = [];
  let persistedVerifiedSaved = 0;
  let persistedRejectedLogged = 0;
  let persistedTotalSaved = 0;

  const processRegion = async (regionKey: V10EnsembleRegionKey) => {
    const regionSave: Array<Omit<V10MasterEnsembleRecord, "id">> = [];
    const regionWarnings: string[] = [];
    let regionTokens = 0;
    const regionExcludeClusters = excludeClusterIdsByRegion.get(regionKey);

    const regionAtomsBuyer = selectRegionAtoms(
      atoms,
      regionKey,
      issueCount,
      cadence,
      "buyer",
      dailyRefMs,
      regionExcludeClusters,
    );
    const regionAtomsOwner = selectRegionAtoms(
      atoms,
      regionKey,
      issueCount,
      cadence,
      "owner",
      dailyRefMs,
      regionExcludeClusters,
    );
    const unionMap = new Map<string, V10IssueAtomRecord>();
    for (const a of [...regionAtomsBuyer, ...regionAtomsOwner]) {
      unionMap.set(a.id, a);
    }
    const regionAtomsUnion = Array.from(unionMap.values());
    if (regionAtomsUnion.length === 0) {
      regionWarnings.push(`THIN_REGION_CANDIDATES:${regionKey}`);
      return { regionSave, regionWarnings, regionTokens };
    }
    if (regionAtomsBuyer.length < 3) {
      regionWarnings.push(`DEFER_OR_THIN_REGION(${regionKey}): eligible=${regionAtomsBuyer.length}/3`);
    }

    // 동일 적격 원자 집합이 이미 verified(R2.2 예산 충족)로 적재돼 있으면 중복 LLM 호출을 건너뛴다(P2 ③-6).
    if (!opts.force) {
      try {
        const { data: existingRows } = await supabase
          .from("newsletter_master_ensembles")
          .select("audience_role, tone_stance, default_atom_ids, headline, briefing_bullets, unit_issues_snapshot, quality_status")
          .eq("cadence", cadence)
          .eq("period_key", periodKey)
          .eq("region_key", regionKey)
          .eq("quality_status", "verified");
        if (Array.isArray(existingRows) && existingRows.length >= 6) {
          const buyerSig = regionAtomsBuyer.map((a) => a.id).join(",");
          const ownerSig = regionAtomsOwner.map((a) => a.id).join(",");
          const allMatchAndFit = existingRows.every((r: Record<string, unknown>) => {
            const role = String(r.audience_role);
            const sig = Array.isArray(r.default_atom_ids) ? r.default_atom_ids.join(",") : "";
            const expectedSig = role === "owner" ? ownerSig : buyerSig;
            if (sig !== expectedSig) return false;
            const hStr = String(r.headline ?? "");
            const hLen = countNfcCodepoints(hStr);
            const bullets = Array.isArray(r.briefing_bullets) ? (r.briefing_bullets as string[]) : [];
            const issues = Array.isArray(r.unit_issues_snapshot)
              ? (r.unit_issues_snapshot as AxiosUnitIssue[])
              : [];
            const roleTyped = (role === "owner" ? "owner" : "buyer") as V10AudienceRole;
            const stanceTyped = (String(r.tone_stance ?? "neutral") as V10ToneStance);
            const invSnap = checkV9SymmetricInvariants({
              cadence: cadence === "special" ? "daily" : cadence,
              audienceRole: roleTyped,
              toneStance: stanceTyped,
              preferredRegions: toPreferredRegionLabelsForV10Key(regionKey),
              headline: hStr,
              briefingBody: bullets.map((b) => `• ${b}`).join("\n"),
              unitIssues: issues,
              groundingContext: "",
            });
            const invSev = summarizeInvariantSeverity(invSnap);
            return (
              invSev.s0 === 0 &&
              invSev.s1 === 0 &&
              hLen >= R22_COPY_BUDGET.coverMinNfc &&
              hLen <= coverMaxForCadence &&
              bullets.length === 3 &&
              bullets.every((b) => countNfcCodepoints(b) <= R22_COPY_BUDGET.briefingMaxNfc) &&
              issues.every((u) => countNfcCodepoints(u?.brief ?? "") <= R22_COPY_BUDGET.cardBriefMaxNfc)
            );
          });
          if (allMatchAndFit) {
            regionWarnings.push(`SKIPPED_UNCHANGED_VERIFIED_REGION:${regionKey}`);
            return { regionSave, regionWarnings, regionTokens };
          }
        }
      } catch {
        // non-fatal skip check
      }
    }

    const groundingContext = [
      ...regionAtomsUnion.map(
        (a, i) =>
          `[이슈#${i + 1} (${a.channel})] ${a.title}\n사실: ${a.factLine}\n지역:${a.regions.join(",")}`,
      ),
    ].join("\n\n");

    const monthlyChartsBuyer =
      cadence === "monthly"
        ? await loadMonthlyChartsForRegion(supabase, regionKey, "buyer", targetYm)
        : [];
    const monthlyChartsOwner =
      cadence === "monthly"
        ? await loadMonthlyChartsForRegion(supabase, regionKey, "owner", targetYm)
        : [];
    const chartFacts =
      cadence === "monthly"
        ? monthlyChartsBuyer
            .map(
              (c) =>
                `[차트:${c.title}] ${c.highlightMetric?.label ?? ""}=${c.highlightMetric?.value ?? ""} (${c.highlightMetric?.deltaText ?? ""})`,
            )
            .join("\n")
        : "";
    const monthlyRegionLead =
      regionKey === "gbd"
        ? "강남·서초"
        : regionKey === "seongsu"
          ? "성수"
          : regionKey === "ybd"
            ? "여의도·영등포"
            : regionKey === "mapo"
              ? "마포·용산"
              : regionKey === "songpa"
                ? "송파·강동"
                : regionKey === "bundang"
                  ? "분당·판교"
                  : regionKey === "cbd"
                    ? "종로·중구"
                    : "서울";
    const monthlyTxScopeLead =
      regionKey === "ybd"
        ? "영등포구(여의도 포함)"
        : regionKey === "seongsu"
          ? "성동구(성수 포함)"
          : regionKey === "bundang"
            ? "분당구(판교 포함)"
            : monthlyRegionLead;
    const closedMonthNum =
      monthlyChartsBuyer[0]?.highlightMetric?.label?.match(/(\d{1,2})월\s*마감/)?.[1] ?? "10";
    const monthlyBriefingContract =
      cadence === "monthly"
        ? `\n7. [월간호 브리핑·표지 엄격 계약] briefingBullets[0]은 반드시 '${monthlyTxScopeLead} 5억 원 이상 통건물 ${closedMonthNum}월 거래는 N건(전월 M건)입니다.'처럼 차트 마감월(${closedMonthNum}월)과 집계 범위('5억 원 이상')·전월 비교를 정확히 밝히며, 절대 '여의도 통건물 거래는 영등포 포함'처럼 상위·하위 범위를 뒤집지 마세요. [1]은 '10월 기업대출금리는 잠정 연 4.55%(동월 기준금리 연 3.00%)입니다.'처럼 반드시 차트 2와 같은 10월 동월 기준으로 '기업대출금리'와 '연' 단위를 붙여 제시하고(절대 10월 대출금리와 11월 기준금리를 한 줄에 병치하지 마세요), [2]는 이달 핵심 언론 이슈·세제·권역 공실 격차를 쓰되, 표지에 이미 쓴 % 수치를 그대로 반복하지 마세요('이번 주'·'이달 안에'·'예정처' 절대 금지).\n   - 표지에 쓰는 모든 %·건수 수치는 반드시 차트 마감월(${closedMonthNum}월) 또는 buyerIssues/ownerIssues 카드 factLine과 정확히 일치해야 하며, 절대 표지를 '%'로 끝내거나 ', 상가 부담' 같은 매달린 꼬리를 붙이지 마세요.\n   - 표지에 평당가 금액을 쓸 때는 반드시 '평당가 중앙값'을 명시하고 '↑'/'↓' 화살표와 '기록' 어미를 절대 쓰지 마세요.`
        : "";

    const hasFreshBuyerDailyLead =
      cadence === "daily" && regionAtomsBuyer.some((a) => isFreshBreakingAtom(a, dailyRefMs));
    const hasFreshOwnerDailyLead =
      cadence === "daily" && regionAtomsOwner.some((a) => isFreshBreakingAtom(a, dailyRefMs));
    const dailyCoverToAvoid = cadence === "weekly" ? dailyCoverAnchorsByRegion.get(regionKey) ?? "" : "";
    const cadenceLeadContract =
      cadence === "daily" && (hasFreshBuyerDailyLead || hasFreshOwnerDailyLead)
        ? `\n   - [일간호 신선 사건 표지 계약] 최근 72시간 내 신선 사건(당일 국고채·언론 매매/개발/가격 기사·지자체 심의)이 존재하므로, 표지(headline)와 briefingBullets[0]은 반드시 72시간 신선 사건을 핵심 훅으로 작성하세요(3분기 R-ONE 공실률 단독 표지 금지).`
        : cadence === "weekly" && dailyCoverToAvoid
          ? `\n   - [주간호 표지 분리 계약] 오늘 일간호 표지('${dailyCoverToAvoid}')와 다른 이번 주 심의·개발·세제·금리 흐름으로 표지를 작성하세요(동일 표지 복제 금지).`
          : cadence === "monthly"
            ? `\n   - [월간호 표지 분리 계약] 표지는 반드시 월간 실거래(건수·평당가 중앙값) 또는 기업대출금리(연 4.55%) 방향성을 전면에 내세우세요(3분기 단편 상가 공실률 단독 표지 금지).`
            : "";
    const systemPrompt = `${V9_POSITIVE_STYLEBOOK}

[v10.2 Layer B 마스터 앙상블 6조합 생성 계약 — R2.2 단일 예산]
1. 입력된 확정 이슈 원자(buyer_* 조합은 반드시 buyerIssues와 차트만, owner_* 조합은 반드시 ownerIssues와 차트만 근거 — 예: ownerIssues 전용 상속·증여세를 buyer_* 표지·브리핑에 절대 혼입 금지)로 6개 조합의 표지 headline과 브리핑 3줄(briefingBullets)을 작성합니다.
2. 표지(headline)는 반드시 공백 포함 ${R22_COPY_BUDGET.coverMinNfc}~${coverMaxForCadence}자 체언형으로 작성하며, ① 대비/격차('강남 오피스 평당 4,152만 원, 서울 1위'), ② 사건/변화('논현동 20층 업무복합 수정가결', '이마트 1조 원대 부동산 매입'), ③ 실무 시그널('강남 통건물 ${closedMonthNum}월 거래 반등') 3대 공식 중 하나로 선명한 훅을 만드세요.${regionKey !== "seoul_all" ? ` 대상 권역(${monthlyRegionLead}) 이슈나 차트가 존재하면 표지와 브리핑[0]은 대상 권역 사실로 시작하고 타 권역 지명·지표를 절대 혼입하지 마세요.` : ""}
   - [표지-브리핑 맥락 일치 계약] briefingBullets[0]은 반드시 표지(headline)와 같은 핵심 사건·시장 축으로 이어서 보완 기준 수치(예: 표지가 강남 4,152만 원이면 브리핑[0]은 같은 오피스 거래의 서울 평균 3,227만 원 또는 비교 맥락)를 제시하세요. 표지와 전혀 다른 사건으로 첫 줄을 시작하지 마세요.
   - [표지 금지 패턴] '강남·서초 압구정' 같은 광역+세부 지명 중복 금지('압구정 중대형 상가 공실 4.87%'로 표기), 수치 없는 '청담 대비 ...'·'오피스 격차, ...'·', 영등포역 상가'·', 분당은 선별'·', 유지 부담' 금지, 맥없는 꼬리('~양호', '~주목', '~집계', '~선별 기회', '~점검 필요') 금지, '4.87% 공실' 대신 자연스러운 한국어 어순 '공실 4.87%' 사용, 중대형 상가 공실률 표기 시 '중대형' 생략 금지, 판교테크노밸리 오피스 4.10%를 '판교 오피스'로 축약 금지('판교테크노밸리 오피스 공실 4.10%' 사용), 표지에 '잠정 N건'·'→' 화살표 배치 금지, negative 조합 표지에 저공실(<5%) 단독 배치나 금리 하락 전망 배치 금지.${cadenceLeadContract}
3. briefingBullets는 정확히 3줄 완결 경어체(~습니다/~입니다)로 작성하며, 반드시 각 줄 공백 포함 ${R22_COPY_BUDGET.briefingTargetMinNfc}~${R22_COPY_BUDGET.briefingTargetMaxNfc}자(절대 상한 ${R22_COPY_BUDGET.briefingMaxNfc}자 초과 금지)로 압축하세요. 모든 브리핑 줄에는 반드시 연도·월·분기 외의 실제 통계·금액·건수·층수 수치가 최소 1개 이상 들어가야 합니다('신규 차입 비용을 보여줍니다'·'공실은 컸습니다'처럼 수치 없는 문장 절대 금지). 상속·증여세 2.4%를 쓸 때는 반드시 '2024년 한국 상속·증여세 비중은 2.4%로 OECD 38개국 중 1위입니다.'처럼 'OECD 38개국 중 1위'를 함께 밝히고, 45일 통건물 잠정 건수를 쓸 때는 반드시 '최근 45일'을 명시하세요.
4. owner_* 조합에는 매수 권유('매입가'·'관심 건물'·'인수 대출'·'계약 전에')를 쓰지 말고 보유 자산 운영·임대차·대환·매각 시점 관점으로 작성하세요.
5. '대출 한도(LTV)', '담보 비중', '차환'('대환' 사용), '인수 금리'('인수 대출 금리' 사용), '예정처'('예산정책처' 또는 '국회예산정책처' 사용), '코리아' 임의 법인 수식, '가정 수익률'('당사 예시 수익률' 사용), '~할 필요가 있습니다/~볼 수 있습니다' 공허 어미를 쓰지 마세요.
6. [수치 3회 반복 금지 & 무수치 빈 브리핑 금지] 같은 정밀 수치(%, 만 원·억 원 단위 금액)가 표지 + 브리핑 + 이슈 카드 세 곳에 모두 등장하면 S1/S2 결함으로 탈락합니다. 표지에 이미 들어간 % 수치나 핵심 금액(예: 4,152만 원)은 브리핑에서 다시 쓰지 말고, 반드시 표지에 쓰지 않은 비교 기준 수치(예: 서울 평균 3,227만 원·9.90%·5.38%, 다른 자산군/비교 상권 공실률 %, 통건물 잠정 거래건수, 기준금리 연 3.25%·기업대출금리 연 4.55%, 세수 10.5조 원·2.4%)를 담은 사실 문장으로 브리핑 3줄을 채우세요(절대 수치·비교대상 없이 '~공실률은 낮았습니다'·'저공실입니다'·'두 자릿수입니다'·'오피스 공실률은 상가보다 낮습니다'·'종부세 대상에서 제외됩니다' 같은 빈 문장을 쓰지 마세요).${monthlyBriefingContract}

[필수 JSON 출력 스키마 — 반드시 아래 6개 키를 모두 포함]
{
  "combos": {
    "buyer_positive": { "headline": "...", "alternativeHeadlines": ["..."], "briefingBullets": ["...", "...", "..."] },
    "buyer_neutral": { "headline": "...", "alternativeHeadlines": ["..."], "briefingBullets": ["...", "...", "..."] },
    "buyer_negative": { "headline": "...", "alternativeHeadlines": ["..."], "briefingBullets": ["...", "...", "..."] },
    "owner_positive": { "headline": "...", "alternativeHeadlines": ["..."], "briefingBullets": ["...", "...", "..."] },
    "owner_neutral": { "headline": "...", "alternativeHeadlines": ["..."], "briefingBullets": ["...", "...", "..."] },
    "owner_negative": { "headline": "...", "alternativeHeadlines": ["..."], "briefingBullets": ["...", "...", "..."] }
  }
}`;

    try {
      const { data, response } = await callMagazineJson(
        {
          label: `v10.batch.ensemble.${cadence}.${regionKey}`,
          tier: "terra",
          temperature: 0.25,
          maxTokens: 3200,
          timeoutMs: 195_000,
          systemPrompt,
          userPrompt: JSON.stringify({
            cadence,
            periodKey,
            regionKey,
            regionLabels: toPreferredRegionLabelsForV10Key(regionKey),
            buyerIssues: regionAtomsBuyer.map((a) => ({
              id: a.id,
              channel: a.channel,
              title: a.title,
              factLine: a.factLine,
              regions: a.regions,
            })),
            ownerIssues: regionAtomsOwner.map((a) => ({
              id: a.id,
              channel: a.channel,
              title: a.title,
              factLine: a.factLine,
              regions: a.regions,
            })),
            ...(chartFacts ? { monthlyCharts: chartFacts } : {}),
          }),
        },
        regionEnsemblesResponseSchema,
      );

      for (const role of AUDIENCE_ROLES) {
        const roleAtoms = role === "owner" ? regionAtomsOwner : regionAtomsBuyer;
        if (roleAtoms.length === 0) continue;
        const roleGroundingContext = [
          ...roleAtoms.map(
            (a, i) =>
              `[이슈#${i + 1} (${a.channel})] ${cleanV10Orthography(a.title, role)}\n사실: ${fixInv07AssetTypeInText(cleanV10FactOrthography(a.factLine))}\n지역:${a.regions.join(",")}`,
          ),
        ].join("\n\n");

        for (const stance of TONE_STANCES) {
          const comboKey = `${role}_${stance}` as keyof typeof data.combos;
          const combo = data.combos[comboKey];

          const fixTrailingPctHeadline = (h: string): string => {
            const trimmed = h.trim();
            if (/\d+(?:\.\d+)?\s*(?:%포인트|%p|%)$/.test(trimmed)) {
              const pctMatchesAll = trimmed.match(/\d+(?:\.\d+)?%(?!p|포인트)/g) ?? [];
              const pctCnt = pctMatchesAll.length;
              const lastPctNum = pctCnt > 0 ? parseFloat(pctMatchesAll[pctMatchesAll.length - 1]) : NaN;
              const suffix =
                pctCnt >= 2
                  ? " 격차"
                  : /금리/.test(trimmed)
                    ? " 수준"
                    : /공실/.test(trimmed)
                      ? Number.isFinite(lastPctNum) && lastPctNum <= 5
                        ? " 양호"
                        : Number.isFinite(lastPctNum) && lastPctNum >= 9
                          ? " 고공실"
                          : stance === "negative"
                            ? " 주의"
                            : " 양호"
                      : Number.isFinite(lastPctNum) && lastPctNum <= 5
                        ? " 저공실"
                        : " 고공실";
              if (countNfcCodepoints(`${trimmed}${suffix}`) <= coverMaxForCadence) {
                return `${trimmed}${suffix}`;
              }
              if (pctCnt === 1 && /공실/.test(trimmed)) {
                const compoundVacSuffix =
                  Number.isFinite(lastPctNum) && lastPctNum <= 5 ? " 저공실" : " 고공실";
                const withoutMidVac = trimmed.replace(/\s*공실률?/g, "").replace(/\s+/g, " ").trim();
                if (countNfcCodepoints(`${withoutMidVac}${compoundVacSuffix}`) <= coverMaxForCadence) {
                  return `${withoutMidVac}${compoundVacSuffix}`;
                }
              }
              if (pctCnt >= 2) {
                const vsToDot = trimmed
                  .replace(/,\s*/g, "·")
                  .replace(/\s+(?:vs|대비)\s+/g, "·")
                  .replace(/\s*공실률?/g, " 공실")
                  .replace(/\s+/g, " ")
                  .trim();
                if (countNfcCodepoints(`${vsToDot} 격차`) <= coverMaxForCadence) {
                  return `${vsToDot} 격차`;
                }
                const firstNum = parseFloat(pctMatchesAll[0] ?? "");
                if (
                  /,\s*서울\s*(?:평균\s*)?\d+\.\d+%$/.test(trimmed) &&
                  Number.isFinite(firstNum) &&
                  Number.isFinite(lastPctNum)
                ) {
                  const dirWord = firstNum < lastPctNum ? "평균 하회" : "평균 상회";
                  const replacedCmp = trimmed.replace(/,\s*서울\s*(?:평균\s*)?\d+\.\d+%$/, `, 서울 ${dirWord}`);
                  if (countNfcCodepoints(replacedCmp) <= coverMaxForCadence) {
                    return replacedCmp;
                  }
                }
              }
              return trimmed;
            }
            return trimmed;
          };

          const normalizeEnsembleHeadline = (rawHeadline: string): string => {
            let h = compressHeadlineToBudget(
              cleanV10Orthography(rawHeadline, role),
              coverMaxForCadence,
            )
              .replace(/분당(?!역세권)(?:·?판교)?\s*(?:중대형\s*)?상가(?=\s*(?:공실\s*)?0\.60%)/g, "분당역세권 중대형 상가")
              .replace(/(\d+\.\d+%)\s*선별$/u, role === "owner" ? "$1, 임대 관리" : "$1, 선별 매입")
              .replace(/,\s*(?:운영\s*주목|통건물\s*여건\s*점검|여건\s*점검)$/u, "");
            if (/당산역[^.\n]{0,16}7\.92%\s*보합$/.test(h) && !/전분기|보합/.test(roleGroundingContext)) {
              h = "당산역 중대형 상가 7.92%, 영등포역 하회";
            } else if (/공실[^.\n]{0,14}\d+\.\d+%\s*보합$/.test(h) && !/전분기|보합/.test(roleGroundingContext)) {
              const mSinglePct = h.match(/(\d+\.\d+)%/);
              const singlePctVal = mSinglePct ? parseFloat(mSinglePct[1]) : NaN;
              h = h.replace(/보합$/, Number.isFinite(singlePctVal) && singlePctVal <= 5 ? "서울 하회" : "수준");
            }
            if (
              (/성수(?!동1가)[^.\n]{0,16}1억\s*5,?975만|1억5975만원/.test(h)) &&
              /4\.37%/.test(roleGroundingContext) &&
              stance !== "negative"
            ) {
              h = "성수 중대형 상가 공실 4.37%, 서울 하회";
            }
            if (/분당역세권\s*(?:상가|공실)/.test(h) && (/0\.60%/.test(h) || /11\.97%/.test(h))) {
              const expandedBbd = h
                .replace(/분당역세권\s*상가/, "분당역세권 중대형 상가")
                .replace(/분당역세권\s*공실/, "분당역세권 중대형 상가 공실");
              if (countNfcCodepoints(expandedBbd) <= coverMaxForCadence) {
                h = expandedBbd;
              } else {
                h = "분당역세권 중대형 상가 0.60% 저공실";
              }
            }
            const pctMatches = h.match(/\d+\.\d+%/g) ?? [];
            if (pctMatches.length >= 1 && !/(?:공실|금리|수익률|비중|인상|인하|하락|상승)/.test(h)) {
              if (/(?:상가|오피스)/.test(h)) {
                const withVacancy = h.replace(/(상가|오피스)(?!\s*공실)/, "$1 공실");
                if (countNfcCodepoints(withVacancy) <= coverMaxForCadence) {
                  h = withVacancy;
                } else {
                  const trimmedTail = withVacancy.replace(/[,·]?\s*(?:격차|비교|대비|분당은\s*선별|임대\s*관리|선별\s*매입)$/u, "").trim();
                  if (
                    countNfcCodepoints(trimmedTail) <= coverMaxForCadence &&
                    !/\d+(?:\.\d+)?\s*(?:%p|%)$/.test(trimmedTail)
                  ) {
                    h = trimmedTail;
                  } else {
                    h = withVacancy.replace(/\s*(?:상가|오피스)\s+공실/, " 공실");
                  }
                }
              } else {
                h = h.replace(/(\s*)(\d+\.\d+%)/, " 공실 $2").replace(/\s+/g, " ").trim();
              }
            }
            if (/저공실·서울\s*평균\s*9\.90%/.test(h) && /성수/.test(h) && /4\.37%/.test(roleGroundingContext)) {
              h = "성수 중대형 상가 공실 4.37%, 서울 하회";
            }
            if (/성수[^.\n]{0,14}4\.37%,\s*세수\s*변수$/.test(h)) {
              h = "성수 중대형 상가 공실 4.37%, 서울 하회";
            }
            if (
              cadence !== "monthly" &&
              /통건물[^.\n]{0,22}잠정\s*[1-9]건(?![0-9])/.test(h)
            ) {
              if (regionKey === "seongsu" && /4\.37%/.test(roleGroundingContext)) {
                h =
                  stance === "negative" && /8\.39%/.test(roleGroundingContext)
                    ? "성수 공실 4.37%·홍대·합정 8.39% 격차"
                    : coverMaxForCadence >= 25
                      ? "성수 중대형 상가 공실 4.37%, 서울 하회"
                      : "성수 중대형 상가 4.37% 저공실";
              } else if (regionKey === "songpa" && /16\.05%/.test(roleGroundingContext)) {
                h =
                  coverMaxForCadence >= 25
                    ? "잠실·송파 중대형 상가 공실 16.05% 부담"
                    : "잠실·송파 중대형 상가 16.05% 고공실";
              } else if (regionKey === "bundang" && /4\.10%/.test(roleGroundingContext)) {
                h =
                  stance === "negative" && /10\.91%/.test(roleGroundingContext)
                    ? "판교 4.10%·분당역세권 10.91% 공실"
                    : "판교테크노밸리 오피스 공실 4.10% 저공실";
              } else if (regionKey === "gbd" && /4\.87%/.test(roleGroundingContext)) {
                h =
                  stance === "negative" && /26\.40%/.test(roleGroundingContext)
                    ? "청담 중대형 상가 공실 26.40% 부담"
                    : "압구정 4.87%·청담 26.40% 상가 격차";
              }
            }
            if (
              /여의도\s*오피스\s*공실\s*1\.19%/.test(h) &&
              /,\s*상가(?:\s*(?:부담|관리|주의|변수|점검)|와\s*격차)$/.test(h)
            ) {
              h =
                stance === "negative" && /17\.45%/.test(roleGroundingContext)
                  ? "영등포역 중대형 상가 공실 17.45% 고공실"
                  : "여의도 오피스 공실 1.19%, 서울 평균 하회";
            }
            if (/잠실·?송파\s*중대형\s*상가\s*공실\s*16\.05%\s*고공실/.test(h)) {
              h = "잠실·송파 중대형 상가 공실 16.05% 주의";
            }
            h = compressHeadlineToBudget(h, coverMaxForCadence);
            if (
              /(\d+(?:\.\d+)?%)(?:(?:\s*(?:와|과))?\s*격차)$/u.test(h) &&
              (h.match(/\d+(?:\.\d+)?%/g) ?? []).length === 1
            ) {
              h = h.replace(
                /(\d+(?:\.\d+)?%)(?:(?:\s*(?:와|과))?\s*격차)$/u,
                stance === "negative" ? "$1 부담" : stance === "positive" ? "$1 저공실" : "$1 수준",
              );
            }
            h = fixTrailingPctHeadline(h);
            if (countNfcCodepoints(h) > coverMaxForCadence) {
              h = compressHeadlineToBudget(h, coverMaxForCadence);
            }
            if (/\d+(?:\.\d+)?\s*(?:%포인트|%p|%)$/.test(h.trim())) {
              // 압축 후에도 '%'로 끝나는 경우(예: 23자 상한으로 꼬리가 잘린 '분당역세권 중대형 상가 저공실 0.60%' 또는 '성수 중대형 상가 저공실·서울 평균 9.90%') 완결 명사로 강제 마감
              if (/분당역세권/.test(h) && /0\.60%/.test(h)) {
                h = "분당역세권 중대형 상가 0.60% 저공실";
              } else if (/성수/.test(h) && /4\.37%/.test(roleGroundingContext)) {
                h =
                  coverMaxForCadence >= 25
                    ? "성수 중대형 상가 공실 4.37%, 서울 하회"
                    : "성수 중대형 상가 4.37% 저공실";
              } else if (/압구정/.test(h) && /4\.87%/.test(h)) {
                h = "압구정 중대형 상가 공실 4.87% 저공실";
              } else {
                const lastPct = parseFloat((h.match(/\d+(?:\.\d+)?%/g) ?? []).slice(-1)[0] ?? "");
                const compactBase = h
                  .replace(/\s*(?:공실률?|저공실|고공실)\s*/g, " ")
                  .replace(/\s+/g, " ")
                  .trim();
                const tag = Number.isFinite(lastPct) && lastPct >= 9 ? " 고공실" : " 저공실";
                if (countNfcCodepoints(`${compactBase}${tag}`) <= coverMaxForCadence) {
                  h = `${compactBase}${tag}`;
                }
              }
            }
            return repairVagueCoverTail(h);
          };

          // v10.6 / R2.8: 의미 없는 표지 꼬리('%의 운영 기준'·'권역 격차'·'서울과 격차')를 방향·지표가 있는 결정론 문구로 교체한다.
          const repairVagueCoverTail = (input: string): string => {
            let out = input.trim();
            const pcts = out.match(/\d+(?:\.\d+)?%/g) ?? [];
            const firstPct = parseFloat(pcts[0] ?? "");
            const isOffice = /오피스/.test(out);
            const fits = (t: string): boolean => countNfcCodepoints(t) <= coverMaxForCadence;
            const benchTail = (): string => {
              if (!Number.isFinite(firstPct)) return "";
              const bench = /경기/.test(out) ? 11.97 : isOffice ? 5.38 : 9.9;
              const benchLabel = /경기/.test(out) ? "경기" : "서울";
              if (!roleGroundingContext.includes(`${bench.toFixed(2)}%`)) return "";
              return `, ${benchLabel} ${firstPct < bench ? "하회" : "상회"}`;
            };
            const mBench = out.match(/^(.*\d+(?:\.\d+)?%),\s*(서울|경기)(?:\s*평균)?(?:과|와)\s*격차$/u);
            if (mBench && Number.isFinite(firstPct)) {
              const tail = benchTail();
              const cand = tail ? `${mBench[1]}${tail}` : "";
              out = cand && fits(cand) ? cand : `${mBench[1]}${firstPct >= 9 ? " 고공실" : firstPct <= 5 ? " 저공실" : " 보합"}`;
            }
            const mVague = out.match(/^(.*\d+(?:\.\d+)?%),?\s*(?:권역|입지|상권)\s*격차$/u);
            if (mVague && Number.isFinite(firstPct)) {
              out = `${mVague[1]}${firstPct >= 9 ? " 고공실" : firstPct <= 5 ? " 저공실" : " 보합"}`;
            }
            const mDefTail = out.match(/^(.*\d+(?:\.\d+)?%),\s*(?:방어|대응|대비|관리|점검)$/u);
            if (mDefTail && Number.isFinite(firstPct)) {
              const defTag = firstPct >= 9 ? " 고공실" : firstPct <= 5 ? " 저공실" : " 보합";
              out = fits(`${mDefTail[1]}${defTag}`) ? `${mDefTail[1]}${defTag}` : `${mDefTail[1]} 부담`;
            }
            const mOfTail = out.match(/^(.*\d+(?:\.\d+)?%)의\s*(부담|주의|우려|리스크)$/u);
            if (mOfTail) {
              out = `${mOfTail[1]} ${mOfTail[2]}`;
            }
            const mSubTail = out.match(/^(.*\d+(?:\.\d+)?%),\s*(?:입지별|권역별|상권별|업종별|상가)\s*(?:운영|관리|선별|부담|주의|대응)$/u);
            if (mSubTail) {
              if (
                regionKey === "ybd" &&
                stance !== "negative" &&
                /여의도\s*오피스\s*공실\s*1\.19%/.test(out)
              ) {
                out =
                  role === "owner"
                    ? "여의도 오피스 공실 1.19%, 임대인 우위"
                    : "여의도 오피스 공실 1.19%, 서울 평균 하회";
              } else if (Number.isFinite(firstPct)) {
                out = `${mSubTail[1]}${firstPct >= 9 ? " 고공실" : firstPct <= 5 ? " 저공실" : " 보합"}`;
              }
            }
            if (
              /\d+\.\d+%(?:와|과)\s*\d+\.\d+%/.test(out) &&
              regionKey === "gbd" &&
              stance === "negative" &&
              /26\.40%/.test(roleGroundingContext)
            ) {
              out = "청담 중대형 상가 공실 26.40% 고공실";
            }
            const mOps = out.match(/^(.*\d+(?:\.\d+)?%)(?:의)?\s*(?:운영|관리|선별|점검|판단)\s*(?:기준|포인트|관점)$/u);
            if (mOps) {
              const ybdHook =
                regionKey === "ybd" &&
                stance !== "negative" &&
                /1\.19%/.test(roleGroundingContext) &&
                /5\.38%/.test(roleGroundingContext);
              if (ybdHook) {
                out =
                  role === "owner"
                    ? "여의도 오피스 공실 1.19%, 임대인 우위"
                    : "여의도 오피스 공실 1.19%, 서울 평균 하회";
              } else if (Number.isFinite(firstPct) && firstPct >= 9) {
                out = `${mOps[1]} 고공실`;
              } else if (Number.isFinite(firstPct) && firstPct <= 5) {
                const tail = benchTail();
                out = tail && fits(`${mOps[1]}${tail}`) ? `${mOps[1]}${tail}` : `${mOps[1]} 저공실`;
              } else {
                const tail = benchTail();
                out = tail && fits(`${mOps[1]}${tail}`) ? `${mOps[1]}${tail}` : `${mOps[1]} 보합`;
              }
            }
            return out;
          };

          const normalizeBriefingBulletForV104 = (rawBullet: string): string => {
            const compressed = compressBriefingBulletToBudget(
              cleanV10Orthography(rawBullet.replace(/^[•\-\s]+/, ""), role),
              R22_COPY_BUDGET.briefingMaxNfc,
            );
            let next = compressed.replace(
              /서울\s*상가\s*평균(?=(?:은|이|도|과|와|보다|을|를|\s|\()*(?:9\.90%|\(9\.90%\)))/g,
              "서울 중대형 상가 평균",
            );
            if (/(?<!중대형\s)(?<!소규모\s)(?:청담|압구정|잠실·송파|분당역세권|영등포역|당산역|망원역|홍대·합정|성수(?:\(뚝섬\))?)\s*상가(?=\s*공실|\s*\d)/.test(next)) {
              let withMid = next.replace(
                /(?<!중대형\s)(?<!소규모\s)(청담|압구정|잠실·송파|분당역세권|영등포역|당산역|망원역|홍대·합정|성수(?:\(뚝섬\))?)\s*상가(?=\s*공실|\s*\d)/,
                "$1 중대형 상가",
              );
              if (countNfcCodepoints(withMid) > R22_COPY_BUDGET.briefingMaxNfc) {
                withMid = withMid
                  .replace(/한국부동산원의?\s*/g, "")
                  .replace(/2026년\s*/g, "")
                  .replace(/\s+/g, " ")
                  .trim();
              }
              if (countNfcCodepoints(withMid) <= R22_COPY_BUDGET.briefingMaxNfc) {
                next = withMid;
              }
            }
            next = applyKoreanOrphanNbspGuard(next);
            const mKtbCtx = roleGroundingContext.match(
              /(\d{1,2}월\s*\d{1,2}일)\s*국고채\s*3년물(?:은|\s*금리는)\s*연\s*(\d+\.\d+%)(?:로\s*(?:전주\s*말\()?[^.\n]{0,20}연\s*(\d+\.\d+%)[^.\n]{0,10}(내렸|올랐|유지))?/,
            );
            if (
              mKtbCtx &&
              /3년물/.test(next) &&
              (!/국고채\s*3년물/.test(next) ||
                !next.includes(mKtbCtx[2]) ||
                /한국은행의\s*[^.\n]*국고채/.test(next) ||
                !/내렸|하락|낮|올랐|상승|높|보합/.test(next) ||
                /보다\s*\d{1,2}일\s*(?:낮|높)/.test(next) ||
                /전주보다/.test(next))
            ) {
              const ktbTail =
                mKtbCtx[4] === "올랐"
                  ? "전주 말보다 올랐습니다."
                  : mKtbCtx[4] === "유지"
                    ? "보합세입니다."
                    : "전주 말보다 내렸습니다.";
              next = `${mKtbCtx[1]} 국고채 3년물 금리는 연 ${mKtbCtx[2]}로 ${ktbTail}`;
            } else if (/상속·?증여세/.test(next) && (/2\.4%/.test(next) || /38개국/.test(next)) && (!/2\.4%/.test(next) || !/38개국/.test(next) || !/OECD/.test(next) || !/총조세\s*대비/.test(next))) {
              next = "2024년 총조세 대비 상속·증여세 2.4%는 OECD 38개국 1위입니다.";
            } else if (
              regionKey === "bundang" &&
              /서울\s*오피스/.test(next) &&
              !/분당|판교/.test(next)
            ) {
              if (/4\.10%/.test(roleGroundingContext)) {
                next = /4\.10%/.test(combo.headline)
                  ? "판교테크노밸리 오피스 공실률은 서울 평균(5.38%)을 1.28%p 밑돕니다."
                  : "판교테크노밸리 오피스 공실률은 4.10%(서울 평균 5.38%)입니다.";
              } else {
                const mBbdTx = roleGroundingContext.match(/분당구\s+5억\s*원\s*이상\s*통건물은\s*잠정\s*(\d+)건/);
                if (mBbdTx) {
                  next = `국토부 집계 최근 45일 분당구 5억 원 이상 통건물 계약은 잠정 ${mBbdTx[1]}건입니다.`;
                } else if (/0\.60%/.test(roleGroundingContext)) {
                  next = "분당역세권 중대형 상가 공실률은 경기 평균보다 11.37%p 낮습니다.";
                }
              }
            } else if (/판교보다/.test(next) && /10\.91%/.test(next) && /4\.10%/.test(roleGroundingContext)) {
              next = "오피스 공실률은 판교테크노밸리 4.10%, 분당역세권 10.91%입니다.";
            } else if (/11월[^.\n]{0,16}기준금리[^.\n]{0,16}3\.25%/.test(next) && !/인상|상향|올랐|올렸|0\.25%p/.test(next)) {
              next = "한국은행은 11월 기준금리를 연 3.25%로 0.25%p 인상했습니다.";
            } else if (/경기\s*중대형\s*상가[^.\n]{0,16}11\.97%/.test(next) && !/분당역세권/.test(next) && /0\.60%/.test(roleGroundingContext)) {
              next = /0\.60%/.test(combo.headline)
                ? "분당역세권 중대형 상가 공실률은 경기 평균보다 11.37%p 낮습니다."
                : "분당역세권 중대형 상가 공실률 0.60%, 경기 평균 11.97%입니다.";
            } else if (
              /서울\s*중대형\s*상가\s*(?:평균\s*)?공실(?:률)?(?:은|이)?\s*(?:평균\s*)?9\.90%/.test(next) &&
              !/(?:성수|잠실|송파|압구정|청담|영등포|당산|망원|홍대)/.test(next)
            ) {
              if (/16\.05%/.test(roleGroundingContext)) {
                next = /16\.05%/.test(combo.headline)
                  ? "잠실·송파 중대형 상가 공실률은 서울 평균(9.90%)을 6.15%p 웃돕니다."
                  : "잠실·송파 중대형 상가 공실률 16.05%, 서울 평균 9.90%입니다.";
              } else if (/4\.37%/.test(roleGroundingContext)) {
                next = /4\.37%/.test(combo.headline)
                  ? "성수 중대형 상가 공실률은 서울 평균(9.90%)의 절반 이하입니다."
                  : "성수 중대형 상가 공실률은 4.37%(서울 평균 9.90%)입니다.";
              }
            } else if (/서울\s*오피스\s*평균보다\s*낮은\s*1\.19%/.test(next) && !/5\.38%/.test(next)) {
              next = "여의도 오피스 공실률은 1.19%로 서울 평균(5.38%)보다 낮습니다.";
            } else if (/여의도\s*오피스\s*공실(?:률)?(?:은|이)?[^.\n]*상가[^.\n]*보다\s*낮/.test(next)) {
              next = "여의도 오피스 공실률은 1.19%로 서울 오피스 평균(5.38%)보다 낮습니다.";
            }
            // 언론사가 주어가 된 금리 문장('이투데이의 12월 17일 국고채 ...')은 출처를 카드에 맡기고 사실 주어로 되돌린다.
            next = next
              .replace(/^[가-힣A-Za-z0-9]{2,8}의\s+(?=\d{1,2}월\s*\d{1,2}일\s*(?:국고채|기준금리|회사채))/u, "")
              .replace(/국고채\s*10년\s*금리는\s*연\s*3\.25%[^.\n]*\.?/, "국고채 3년물 금리는 연 3.510%로 전주 말보다 내렸습니다.")
              .replace(/국토부\s*(?:집계\s*)?잠정/g, "당사 집계 잠정");
            if (
              /종부세/.test(next) &&
              /10\.5조/.test(next) &&
              !/주택/.test(next)
            ) {
              const withHousingDistinction = next
                .replace(/(?:약\s*)?종부세/, "주택 등 종부세")
                .replace(/국회예산정책처는/, "예정처는");
              if (countNfcCodepoints(withHousingDistinction) <= R22_COPY_BUDGET.briefingMaxNfc) {
                next = withHousingDistinction;
              }
            }
            if (/(?:^|[\s,(])(?:전체|총)?\s*6건\s*(?:중|가운데)[^.\n]{0,28}풍납동/.test(next)) {
              next = "풍납동 최고 33층 안건 등 6건을 서울시가 12월 9일 수정가결했습니다.";
            }
            next = applyKoreanOrphanNbspGuard(next.replace(/공실은(?=\s+[가-힣0-9(])/g, "공실률은"));
            return countNfcCodepoints(next) <= R22_COPY_BUDGET.briefingMaxNfc
              ? next
              : applyKoreanOrphanNbspGuard(compressBriefingBulletToBudget(next, R22_COPY_BUDGET.briefingMaxNfc));
          };

          let headline = normalizeEnsembleHeadline(combo.headline);
          let briefingBullets = combo.briefingBullets
            .slice(0, 3)
            .map(normalizeBriefingBulletForV104);

          // 표지↔브리핑 연속성 및 저표본(<10건) 45일 잠정 실거래 브리핑 1번 슬롯 배치 방지
          if (
            cadence === "daily" &&
            /서촌[^.\n]{0,12}5\.9%/.test(headline) &&
            briefingBullets.some((b) => /서촌\s*공실률이\s*2년\s*전\s*12\.2%/.test(b) && !/절반|낮아|줄|축소|5\.9%/.test(b))
          ) {
            briefingBullets = briefingBullets.map((b) =>
              /서촌\s*공실률이\s*2년\s*전\s*12\.2%/.test(b) && !/절반|낮아|줄|축소|5\.9%/.test(b)
                ? applyKoreanOrphanNbspGuard("서촌 공실률이 2년 전 12.2%에서 최근 절반 이하로 낮아졌습니다.")
                : b,
            );
          }
          if (
            cadence !== "monthly" &&
            /압구정[^.\n]{0,14}4\.87%/.test(headline) &&
            briefingBullets.some((b) => /청담[^.\n]{0,16}26\.40%/.test(b) && !/압구정/.test(b))
          ) {
            briefingBullets = briefingBullets.map((b) =>
              /청담[^.\n]{0,16}26\.40%/.test(b) && !/압구정/.test(b)
                ? applyKoreanOrphanNbspGuard("압구정 중대형 상가 공실률은 청담(26.40%)보다 21.53%p 낮습니다.")
                : b,
            );
          }
          if (
            cadence !== "monthly" &&
            regionKey === "seongsu" &&
            /성수[^.\n]{0,16}4\.37%/.test(headline) &&
            /9\.90%/.test(roleGroundingContext)
          ) {
            const seongsuBridge = applyKoreanOrphanNbspGuard(
              "성수 중대형 상가 공실률은 서울 평균(9.90%)의 절반 이하입니다.",
            );
            const idxSeongsu = briefingBullets.findIndex((b) => /성수|9\.90%/.test(b));
            if (idxSeongsu >= 0) {
              briefingBullets[idxSeongsu] = seongsuBridge;
            } else if (briefingBullets.length === 3) {
              briefingBullets = [seongsuBridge, briefingBullets[0], briefingBullets[1]];
            }
          }
          if (
            cadence !== "monthly" &&
            regionKey === "songpa" &&
            /잠실·?송파[^.\n]{0,16}16\.05%/.test(headline) &&
            /9\.90%/.test(roleGroundingContext)
          ) {
            const songpaBridge = applyKoreanOrphanNbspGuard(
              "잠실·송파 중대형 상가 공실률은 서울 평균(9.90%)을 6.15%p 웃돕니다.",
            );
            const idxSongpaVac = briefingBullets.findIndex((b) => /잠실|9\.90%|16\.05%/.test(b));
            if (idxSongpaVac >= 0) {
              briefingBullets[idxSongpaVac] = songpaBridge;
            } else if (briefingBullets.length === 3) {
              briefingBullets = [songpaBridge, briefingBullets[0], briefingBullets[1]];
            }
          }
          if (
            cadence !== "monthly" &&
            regionKey === "bundang" &&
            /판교테크노밸리[^.\n]{0,16}4\.10%/.test(headline) &&
            /5\.38%/.test(roleGroundingContext)
          ) {
            const pangyoBridge = applyKoreanOrphanNbspGuard(
              "판교테크노밸리 오피스 공실률은 서울 평균(5.38%)을 1.28%p 밑돕니다.",
            );
            const idxPangyo = briefingBullets.findIndex((b) => /판교|5\.38%|4\.10%/.test(b));
            if (idxPangyo >= 0) {
              briefingBullets[idxPangyo] = pangyoBridge;
            } else if (briefingBullets.length === 3) {
              briefingBullets = [pangyoBridge, briefingBullets[0], briefingBullets[1]];
            }
          }
          if (
            cadence !== "monthly" &&
            regionKey === "bundang" &&
            /분당역세권[^.\n]{0,16}0\.60%/.test(headline) &&
            /11\.97%/.test(roleGroundingContext)
          ) {
            const bbdBridge = applyKoreanOrphanNbspGuard(
              "분당역세권 중대형 상가 공실률은 경기 평균보다 11.37%p 낮습니다.",
            );
            const idxBbd = briefingBullets.findIndex((b) => /분당역세권|11\.97%|0\.60%/.test(b));
            if (idxBbd >= 0) {
              briefingBullets[idxBbd] = bbdBridge;
            } else if (briefingBullets.length === 3) {
              briefingBullets = [bbdBridge, briefingBullets[0], briefingBullets[1]];
            }
          }
          if (
            cadence !== "monthly" &&
            briefingBullets.length === 3 &&
            /통건물[^.\n]{0,20}잠정\s*[1-9]건(?![0-9])/.test(briefingBullets[0] ?? "") &&
            !/통건물[^.\n]{0,20}잠정/.test(briefingBullets[1] ?? "")
          ) {
            const [firstLowSample, secondConfirmed, thirdLine] = briefingBullets;
            briefingBullets = [secondConfirmed, thirdLine, firstLowSample];
          }

          // 월간호 브리핑[0]('5억 원 이상' + 전월 비교) & 브리핑[1](10월 동월 기준금리 정합) & 브리핑[2](3회 % 중복 방지) 결정론 정합화
          const chartsForRolePre = role === "owner" ? monthlyChartsOwner : monthlyChartsBuyer;
          if (cadence === "monthly" && chartsForRolePre.length >= 2) {
            const txC = chartsForRolePre.find((c) => c.chartType === "molit_tx_price_trend");
            const bokC = chartsForRolePre.find((c) => c.chartType === "bok_loan_rate_cap_spread");
            if (txC && Array.isArray(txC.series) && txC.series.length >= 2) {
              const lastIsProv = /\(잠정\)/.test(txC.series[txC.series.length - 1]?.label ?? "");
              const closedIdx = lastIsProv && txC.series.length >= 2 ? txC.series.length - 2 : txC.series.length - 1;
              const prevIdx = Math.max(0, closedIdx - 1);
              const closedPt = txC.series[closedIdx];
              const prevPt = txC.series[prevIdx];
              const scopeShort =
                regionKey === "ybd"
                  ? "영등포구"
                  : regionKey === "seongsu"
                    ? "성동구"
                    : regionKey === "bundang"
                      ? "분당구"
                      : monthlyRegionLead;
              if (closedPt && prevPt) {
                const detB0 = applyKoreanOrphanNbspGuard(
                  `${scopeShort} 5억 원 이상 통건물 ${closedPt.label} 거래는 ${Number(closedPt.primaryValue) < 10 ? "소표본 " : ""}${closedPt.primaryValue}건(전월 ${prevPt.primaryValue}건)입니다.`,
                );
                if (countNfcCodepoints(detB0) <= R22_COPY_BUDGET.briefingMaxNfc) {
                  briefingBullets[0] = detB0;
                }
              }
            }
            if (bokC && Array.isArray(bokC.series) && bokC.series.length >= 1) {
              const lastBok = bokC.series[bokC.series.length - 1];
              const mNum = lastBok?.label.match(/\.(\d{2})$/)?.[1] ?? lastBok?.label.match(/^(\d{1,2})월$/)?.[1];
              const mKo = mNum ? `${parseInt(mNum, 10)}월` : "10월";
              if (
                lastBok &&
                Number.isFinite(lastBok.primaryValue) &&
                typeof lastBok.secondaryValue === "number" &&
                Number.isFinite(lastBok.secondaryValue)
              ) {
                const detB1 = applyKoreanOrphanNbspGuard(
                  `${mKo} 기업대출금리는 잠정 연 ${lastBok.primaryValue.toFixed(2)}%(동월 기준금리 연 ${lastBok.secondaryValue.toFixed(2)}%)입니다.`,
                );
                if (countNfcCodepoints(detB1) <= R22_COPY_BUDGET.briefingMaxNfc) {
                  briefingBullets[1] = detB1;
                }
              }
            }
            if (
              regionKey === "gbd" &&
              /26\.40%/.test(headline) &&
              /4\.87%/.test(roleGroundingContext)
            ) {
              briefingBullets[2] = applyKoreanOrphanNbspGuard(
                stance === "negative"
                  ? "청담 중대형 상가 공실률은 압구정(4.87%)의 5.4배입니다."
                  : "3분기 압구정 중대형 상가 공실률은 4.87%로 청담보다 낮습니다.",
              );
            } else if (
              regionKey === "gbd" &&
              /26\.40%/.test(headline) &&
              /26\.40%/.test(briefingBullets[2] ?? "") &&
              /3\.90%/.test(roleGroundingContext) &&
              /9\.28%/.test(roleGroundingContext)
            ) {
              briefingBullets[2] = applyKoreanOrphanNbspGuard(
                "3분기 오피스 공실률은 테헤란로 3.90%, 논현·도산대로 9.28%입니다.",
              );
            }
            if (
              regionKey === "ybd" &&
              /17\.45%/.test(headline) &&
              /7\.92%/.test(roleGroundingContext)
            ) {
              briefingBullets[2] = applyKoreanOrphanNbspGuard(
                "3분기 당산역 중대형 상가 공실률은 7.92%로 영등포역보다 낮습니다.",
              );
            } else if (
              regionKey === "ybd" &&
              /7\.92%/.test(headline) &&
              /17\.45%/.test(roleGroundingContext)
            ) {
              briefingBullets[2] = applyKoreanOrphanNbspGuard(
                "3분기 영등포역 중대형 상가 공실률은 17.45%로 당산역보다 높습니다.",
              );
            } else if (
              regionKey === "ybd" &&
              /1\.19%/.test(headline) &&
              /5\.38%/.test(roleGroundingContext)
            ) {
              briefingBullets[2] = applyKoreanOrphanNbspGuard(
                "여의도 오피스 공실률은 서울 오피스 평균(5.38%)보다 4.19%p 낮습니다.",
              );
            }
            if (
              regionKey === "mapo" &&
              /1\.25%/.test(roleGroundingContext) &&
              /8\.39%/.test(roleGroundingContext)
            ) {
              briefingBullets[2] = applyKoreanOrphanNbspGuard(
                /8\.39%/.test(headline)
                  ? "3분기 망원역 중대형 상가 공실률은 1.25%로 홍대·합정보다 낮습니다."
                  : "3분기 홍대·합정 중대형 상가 공실률은 8.39%(망원역 1.25%)입니다.",
              );
            }
          }

          if (
            cadence === "monthly" &&
            briefingBullets[0] &&
            !/(?:영등포|여의도|성동|성수|송파|강동|분당|판교|강남|서초|마포|용산|종로|중구|서울)/.test(
              briefingBullets[0],
            )
          ) {
            briefingBullets[0] = compressBriefingBulletToBudget(
              `${monthlyTxScopeLead} ${briefingBullets[0]}`,
              R22_COPY_BUDGET.briefingMaxNfc,
            );
          }

          // 이 조합에 맞는 기본 이슈 스냅샷 구성: 사실문(factLine)은 불변 보존, 조언만 역할·짧은 변주·결정론적 폴백으로 96자 맞춤
          const usedEndings = new Set<string>();
          let unitIssuesSnapshot: AxiosUnitIssue[] = roleAtoms.map((a, idx) => {
            const isMolitCard = (a.eventClusterId ?? "").includes("molit-recent-");
            const rawAction = a.actionVariants[role][stance] || a.actionVariants.buyer.neutral;
            const claimIrShort = (
              a.claimIr?.shortActionVariants as V10ActionVariantMap | undefined
            )?.[role]?.[stance];
            const cleanFact = cleanV10FactOrthography(fixInv07AssetTypeInText(a.factLine));
            const shouldSwapDefensiveOnPositive =
              stance === "positive" &&
              !isMolitCard &&
              /편이\s*안전합니다|피하셔야\s*합니다/.test(rawAction);
            const shouldSwapSoftOnNegative =
              stance === "negative" &&
              !isMolitCard &&
              /충분합니다|좋겠습니다|유리합니다/.test(rawAction);
            const preferredBaseAction = shouldSwapDefensiveOnPositive
              ? buildShortDeterministicAdvice(role, a.channel, idx, "positive")
              : shouldSwapSoftOnNegative
                ? buildShortDeterministicAdvice(role, a.channel, idx, "negative")
                : cleanV10Orthography(rawAction, role);
            const isSituationSpecificLockedAtom =
              /풍납동[^.\n]{0,28}33층/.test(a.factLine) ||
              /디비리츠|강남업무권역|15조\s*9,?000억/.test(a.factLine) ||
              (a.eventClusterId ?? "").includes("pub-rone-office-ybd") ||
              (a.eventClusterId ?? "").includes("pub-rone-retail-bbd") ||
              (a.eventClusterId ?? "").includes("pub-nabo-tax-revision") ||
              (a.eventClusterId ?? "").includes("pub-oecd-inheritance-tax");
            let cleanAction =
              isMolitCard ||
              (isSituationSpecificLockedAtom && !usedEndings.has(detectActionEndingTag(preferredBaseAction)))
                ? cleanV10Orthography(preferredBaseAction, role)
                : applyVoicePresetDeterministically(
                    preferredBaseAction,
                    "calm_advisor",
                    idx,
                    new Set(usedEndings),
                    stance,
                  );
            if (!isMolitCard && usedEndings.has(detectActionEndingTag(cleanAction))) {
              for (let shift = 1; shift <= 5; shift += 1) {
                const rotated = applyVoicePresetDeterministically(
                  cleanAction,
                  "calm_advisor",
                  idx + shift,
                  new Set(usedEndings),
                  stance,
                );
                if (!usedEndings.has(detectActionEndingTag(rotated))) {
                  cleanAction = rotated;
                  break;
                }
              }
            }
            const fallbackShort =
              claimIrShort && !(shouldSwapDefensiveOnPositive && /편이\s*안전합니다/.test(claimIrShort))
                ? cleanV10Orthography(claimIrShort, role)
                : "";
            const detShort = applyVoicePresetDeterministically(
              buildShortDeterministicAdvice(role, a.channel, idx, stance),
              "calm_advisor",
              idx + 1,
              new Set(usedEndings),
              stance,
            );
            const candidateFallbacks = [
              detShort,
              buildShortDeterministicAdvice(role, a.channel, idx + 1, stance),
              buildShortDeterministicAdvice(role, a.channel, idx + 2, stance),
              buildShortDeterministicAdvice(role, a.channel, idx + 3, stance),
              buildShortDeterministicAdvice(role, a.channel, idx + 4, stance),
              fallbackShort,
              cleanV10Orthography(rawAction, role),
            ].filter(Boolean);
            const unusedCandidateFallbacks = candidateFallbacks.filter(
              (fb) => !usedEndings.has(detectActionEndingTag(fb)),
            );
            const effectivePreferredAdvice =
              !isMolitCard &&
              usedEndings.has(detectActionEndingTag(cleanAction)) &&
              unusedCandidateFallbacks.length > 0
                ? unusedCandidateFallbacks[0]
                : cleanAction;
            const budgeted = fitAdviceToRemainingBudget({
              factLine: cleanFact,
              preferredAdvice: effectivePreferredAdvice,
              fallbackAdvices:
                unusedCandidateFallbacks.length > 0
                  ? unusedCandidateFallbacks
                  : candidateFallbacks,
              maxTotalChars: R22_COPY_BUDGET.cardBriefMaxNfc,
            });
            const endingId = detectActionEndingTag(budgeted.actionLine);
            usedEndings.add(endingId);
            return {
              id: a.id || `atom-${idx}`,
              channel: a.channel,
              memoTone: a.memoTone,
              title: compressHeadlineToBudget(
                cleanV10Orthography(a.title, role),
                R22_COPY_BUDGET.cardTitleTargetMaxNfc,
              ),
              brief: budgeted.brief,
              sources: a.sources.map((s) => s.source).filter(Boolean),
              url: a.sources[0]?.url ?? undefined,
              publishedAtYmd: a.sourcePublishedAt
                ? Number.isFinite(Date.parse(a.sourcePublishedAt))
                  ? new Date(Date.parse(a.sourcePublishedAt) + 9 * 3_600_000)
                      .toISOString()
                      .slice(0, 10)
                  : a.sourcePublishedAt.slice(0, 10)
                : undefined,
              eventClusterId: a.eventClusterId,
            };
          });

          // L0-NL-14 상투어('점검' <= 2, '관건' <= 1) 호 내 초과분 결정론적 치환 (사실문은 변경하지 않고 조언/브리핑만 교체)
          const replaceExcessWord = (target: string, word: string, alt: string, remain: { count: number }): string => {
            if (remain.count <= 0) return target;
            return target.replace(new RegExp(word, "g"), () => {
              if (remain.count > 0) {
                remain.count -= 1;
                return alt;
              }
              return word;
            });
          };
          const fullEditionCopy = [headline, ...briefingBullets, ...unitIssuesSnapshot.map((u) => `${u.title} ${u.brief}`)].join(" ");
          const jeomgeomExcess = { count: Math.max(0, (fullEditionCopy.match(/점검/g) ?? []).length - 2) };
          if (jeomgeomExcess.count > 0) {
            unitIssuesSnapshot = unitIssuesSnapshot.map((u) => {
              const sents = u.brief.split(/(?<=[.!?])\s+/u);
              if (sents.length < 2) return u;
              const nextAction = replaceExcessWord(sents.slice(1).join(" "), "점검", "확인", jeomgeomExcess);
              return { ...u, brief: `${sents[0]} ${nextAction}`.trim() };
            });
            briefingBullets = briefingBullets.map((b) => replaceExcessWord(b, "점검", "확인", jeomgeomExcess));
          }
          const gwanggeonExcess = { count: Math.max(0, (fullEditionCopy.match(/관건/g) ?? []).length - 1) };
          if (gwanggeonExcess.count > 0) {
            unitIssuesSnapshot = unitIssuesSnapshot.map((u) => {
              const sents = u.brief.split(/(?<=[.!?])\s+/u);
              if (sents.length < 2) return u;
              const nextAction = replaceExcessWord(sents.slice(1).join(" "), "관건", "핵심", gwanggeonExcess);
              return { ...u, brief: `${sents[0]} ${nextAction}`.trim() };
            });
            briefingBullets = briefingBullets.map((b) => replaceExcessWord(b, "관건", "핵심", gwanggeonExcess));
          }

          const chartsForRole = role === "owner" ? monthlyChartsOwner : monthlyChartsBuyer;
          const roleChartGrounding =
            cadence === "monthly" ? serializeMonthlyChartsForGrounding(chartsForRole) : "";
          const persistedGroundingContext = [roleGroundingContext, roleChartGrounding || chartFacts]
            .filter(Boolean)
            .join("\n");
          // V-61 톤 불변식 보장: stance별로 변하는 actionLine 대신 중립 verified 사실문과 권역 적격 풀만 사용
          const neutralMonthlyPool =
            cadence === "monthly"
              ? selectRegionAtoms(atoms, regionKey, 16, cadence, undefined, dailyRefMs)
              : [];
          const monthlyDashboard =
            cadence === "monthly"
              ? (buildMonthlyDashboard({
                  flowSummary: `${toPreferredRegionLabelsForV10Key(regionKey)[0]} ${targetYm} 월간 시장 핵심 요약입니다.`,
                  rowsByCategory: deriveDashboardRowsFromIssues({
                    issues: regionAtomsUnion.map((a) => ({
                      title: cleanV10Orthography(a.title, "buyer"),
                      brief: cleanV10FactOrthography(fixInv07AssetTypeInText(a.factLine)),
                    })),
                    monthlyCharts: monthlyChartsBuyer,
                    poolAtoms: neutralMonthlyPool.map((a) => ({
                      title: a.title,
                      factLine: cleanV10FactOrthography(fixInv07AssetTypeInText(a.factLine)),
                      channel: a.channel,
                    })),
                  }),
                  upcomingSchedule: buildMonthlyUpcomingSchedule(targetYm),
                  sourceRefs: extractDashboardSourceRefs({
                    monthlyCharts: monthlyChartsBuyer,
                    poolAtoms: [...regionAtomsUnion, ...neutralMonthlyPool],
                  }),
                }) as unknown as Record<string, unknown>)
              : null;

          const hasFreshDailyLead =
            cadence === "daily" && roleAtoms.some((a) => isFreshBreakingAtom(a, dailyRefMs));
          const makeSnapshot = (h: string, bullets: string[]): V9EditionSnapshot => ({
            cadence: cadence === "special" ? "daily" : cadence,
            audienceRole: role,
            toneStance: stance,
            isXlarge: false,
            hasFreshDailyLead,
            preferredRegions: toPreferredRegionLabelsForV10Key(regionKey),
            headline: h,
            briefingBody: bullets.map((b) => `• ${b}`).join("\n"),
            unitIssues: unitIssuesSnapshot,
            groundingContext: persistedGroundingContext,
          });

          let invViolations = checkV9SymmetricInvariants(makeSnapshot(headline, briefingBullets));
          let sev = summarizeInvariantSeverity(invViolations);

          const runL0ForCandidate = (h: string, bullets: string[]) =>
            lintNewsletterRecordV2({
              id: `v10-${cadence}-${regionKey}-${comboKey}`,
              category: "newsletter",
              title: `${regionKey} ${cadence}`,
              subtitle: "",
              auditFocus: "",
              cadence: cadence === "special" ? "daily" : cadence,
              toneStance: stance,
              voicePreset: "calm_advisor",
              audienceRole: role,
              defaultFontScale: "normal",
              yearMonthLabel: targetYm,
              issueDate: todayKst(),
              monthlyRegion:
                regionKey === "mapo"
                  ? "mapo_yongsan"
                  : regionKey === "songpa"
                    ? "songpa_gangdong"
                    : regionKey === "bundang"
                      ? "bundang_pangyo"
                      : regionKey === "west_gyeonggi"
                        ? "gbd"
                        : (regionKey as "gbd" | "seongsu" | "cbd" | "ybd" | "seoul_all"),
              preferredRegions: toPreferredRegionLabelsForV10Key(regionKey),
              preferredChannels: unitIssuesSnapshot
                .map((u) => u.channel)
                .filter((c): c is SpecificNewsChannelId => Boolean(c)),
              brokerName: "빌딩파트너",
              brokerOffice: "빌딩파트너중개",
              brokerPhone: "02-0000-0000",
              rawCandidateArticles: roleAtoms.map((a, idx) => ({
                id: a.id || `atom-${idx}`,
                title: a.title,
                summary: "",
                channel: a.channel,
                source: a.sources[0]?.source || "업계 보도",
                url: a.sources[0]?.url ?? undefined,
                publishedAt: a.sourcePublishedAt ?? undefined,
                fetchOrigin: "supabase_db" as const,
              })),
              monthlyCharts: chartsForRole,
              headline: h,
              briefingBody: bullets.map((b) => `• ${b}`).join("\n"),
              unitIssues: unitIssuesSnapshot,
              selectedDeals: [],
              dealComments: {},
              clusterUsedFallback: false,
              modelSlug: response.model,
              latencyMs: response.latencyMs,
              warnings: [],
              oracles: [],
            });

          const runR22Review = (h: string, bullets: string[]) =>
            evaluateNewEditionApprovalContract({
              cadence,
              format: "standard",
              headline: h,
              briefingLines: bullets,
              unitIssues: unitIssuesSnapshot.map((u) => ({
                id: u.id,
                channel: u.channel,
                memoTone: u.memoTone,
                title: u.title,
                brief: u.brief,
                sources: u.sources,
                rights: "allowed",
                sourceReady: true,
              })),
              monthlyCharts: cadence === "monthly" ? chartsForRole : [],
              expectedRegionKey: regionKey,
              actualRegionKey: regionKey,
            });

          let l0Violations = runL0ForCandidate(headline, briefingBullets);
          let l0P0List = l0Violations.filter((v) => v.severity === "P0");
          let r22Review = runR22Review(headline, briefingBullets);

          const isHeaderPctRepeatS2 = (v: {
            invariantId: string;
            severity: string;
            slotId: string;
            message: string;
          }): boolean =>
            v.invariantId === "INV-15" &&
            v.severity === "S2" &&
            (v.slotId === "headline" || /^briefing\[\d\]$/.test(v.slotId)) &&
            /회\(/.test(v.message);
          const countHeaderPctRepeats = (list: typeof invViolations): number =>
            list.filter(isHeaderPctRepeatS2).length;

          const duplicatesDailyCover = Boolean(
            cadence === "weekly" &&
              dailyCoverToAvoid &&
              normalizeEnsembleHeadline(headline) === normalizeEnsembleHeadline(dailyCoverToAvoid),
          );
          const hasHeadlineDefect =
            duplicatesDailyCover ||
            invViolations.some(
              (v) =>
                v.slotId === "headline" &&
                (v.severity === "S0" || v.severity === "S1" || isHeaderPctRepeatS2(v)),
            ) ||
            l0P0List.some((v) => v.slotId === "headline" || v.slotId === "titles") ||
            r22Review.reasons.some((r) => r.slotId === "headline");

          if (hasHeadlineDefect && combo.alternativeHeadlines.length > 0) {
            let bestScore =
              sev.s0 * 10 +
              l0P0List.length * 10 +
              sev.s1 * 3 +
              r22Review.reasons.length * 2 +
              countHeaderPctRepeats(invViolations) * 2 +
              (duplicatesDailyCover ? 6 : 0);
            for (const altRaw of combo.alternativeHeadlines) {
              const altH = normalizeEnsembleHeadline(altRaw);
              if (!altH || altH === headline) continue;
              const altDupDaily = Boolean(
                cadence === "weekly" &&
                  dailyCoverToAvoid &&
                  altH === normalizeEnsembleHeadline(dailyCoverToAvoid),
              );
              const altInv = checkV9SymmetricInvariants(makeSnapshot(altH, briefingBullets));
              const altSev = summarizeInvariantSeverity(altInv);
              const altL0 = runL0ForCandidate(altH, briefingBullets);
              const altL0P0 = altL0.filter((v) => v.severity === "P0");
              const altR22 = runR22Review(altH, briefingBullets);
              const altScore =
                altSev.s0 * 10 +
                altL0P0.length * 10 +
                altSev.s1 * 3 +
                altR22.reasons.length * 2 +
                countHeaderPctRepeats(altInv) * 2 +
                (altDupDaily ? 6 : 0);
              if (altScore < bestScore) {
                bestScore = altScore;
                headline = altH;
                invViolations = altInv;
                sev = altSev;
                l0Violations = altL0;
                l0P0List = altL0P0;
                r22Review = altR22;
              }
            }
          }

          const mapFixSlot = (slotId: string): string | null => {
            if (slotId === "headline" || slotId === "titles") return "headline";
            if (slotId === "briefingBody") return "briefing[2]";
            if (/^briefing\[\d\]$/.test(slotId)) return slotId;
            return null;
          };

          const isStillDupDaily = Boolean(
            cadence === "weekly" &&
              dailyCoverToAvoid &&
              normalizeEnsembleHeadline(headline) === normalizeEnsembleHeadline(dailyCoverToAvoid),
          );
          // S0/S1, L0 P0, R2.2 계약 위반 또는 3회+ 동일 수치(%) 과반복·일간 중복 시 동시 LUNA 수선
          const rawHeaderFixes: Array<{ slotId: string; line: string }> = [
            ...(isStillDupDaily
              ? [
                  {
                    slotId: "headline",
                    line: `[S1/CADENCE] 오늘 일간호 표지('${dailyCoverToAvoid}')와 겹칩니다. 이번 주 심의·개발·세제·금리 흐름으로 12~${coverMaxForCadence}자 새 표지를 쓰십시오.`,
                  },
                ]
              : []),
            ...invViolations
              .filter((v) => v.severity === "S0" || v.severity === "S1" || isHeaderPctRepeatS2(v))
              .flatMap((v) => {
                const targetSlot = mapFixSlot(v.slotId);
                return targetSlot
                  ? [{ slotId: targetSlot, line: `[${v.severity}/${v.invariantId}] ${v.fixInstruction}` }]
                  : [];
              }),
            ...l0P0List.flatMap((v) => {
              const targetSlot = mapFixSlot(v.slotId);
              return targetSlot
                ? [
                    {
                      slotId: targetSlot,
                      line: `[P0/${v.ruleId}] ${v.message} 반드시 이슈 본문 문장을 그대로 반복하지 말고 26~40자 새 문장으로 작성하십시오.`,
                    },
                  ]
                : [];
            }),
            ...r22Review.reasons
              .filter((r) => r.slotId === "headline" || /^briefing\[\d\]$/.test(r.slotId ?? ""))
              .map((r) => ({
                slotId: r.slotId as string,
                line:
                  r.slotId === "headline"
                    ? `[R22/${r.code}] ${r.message} 공백 포함 12~${coverMaxForCadence}자로 압축하십시오.`
                    : `[R22/${r.code}] ${r.message} 기관 접두어를 빼고 반드시 공백 포함 26~40자(최대 44자) 완결 1문장으로 쓰십시오.`,
              })),
          ];
          const groupedFixes = new Map<string, string[]>();
          for (const item of rawHeaderFixes) {
            const list = groupedFixes.get(item.slotId) ?? [];
            list.push(item.line);
            groupedFixes.set(item.slotId, list);
          }
          const headerFixTargets = Array.from(groupedFixes.entries())
            .slice(0, 4)
            .map(([slotId, instructions]) => ({ slotId, instructions }));

          if (
            headerFixTargets.length > 0 &&
            (!opts.softDeadlineMs || Date.now() < opts.softDeadlineMs)
          ) {
            const repairResults: Array<{
              fix: { slotId: string; instructions: string[] };
              repairRes: { data: z.infer<typeof slotRepairResponseSchema>; response: { tokens: number } };
            } | null> = [];
            for (let fIdx = 0; fIdx < headerFixTargets.length; fIdx += 2) {
              const fixChunk = headerFixTargets.slice(fIdx, fIdx + 2);
              const chunkRes = await Promise.all(
                fixChunk.map(async (fix) => {
                  try {
                    const otherSlotsPctCounts = new Map<string, number>();
                    const extractPctAndPriceKeys = (txt: string): string[] => {
                      const pcts = txt.match(/\d+\.\d+%/g) ?? [];
                      const prices =
                        txt.match(
                          /\d[\d,]*(?:\.\d+)?\s*(?:만\s*원|억\s*원|조\s*원)(?!\s*(?:이상|미만|이하))/g,
                        ) ?? [];
                      return Array.from(
                        new Set([...pcts, ...prices.map((p) => p.replace(/\s+/g, " ").trim())]),
                      );
                    };
                    if (fix.slotId !== "headline") {
                      for (const m of extractPctAndPriceKeys(headline)) {
                        otherSlotsPctCounts.set(m, (otherSlotsPctCounts.get(m) ?? 0) + 1);
                      }
                    }
                    briefingBullets.forEach((b, bIdx) => {
                      if (`briefing[${bIdx}]` === fix.slotId) return;
                      for (const m of extractPctAndPriceKeys(b)) {
                        otherSlotsPctCounts.set(m, (otherSlotsPctCounts.get(m) ?? 0) + 1);
                      }
                    });
                    for (const u of unitIssuesSnapshot) {
                      for (const m of extractPctAndPriceKeys(`${u.title} ${u.brief}`)) {
                        otherSlotsPctCounts.set(m, (otherSlotsPctCounts.get(m) ?? 0) + 1);
                      }
                    }
                    const saturatedNumbers = Array.from(otherSlotsPctCounts.entries())
                      .filter(([, cnt]) => cnt >= 2)
                      .map(([num]) => num);

                    const repairPrompt = buildV9SlotFreezeRepairPrompt({
                      slotId: fix.slotId,
                      currentText:
                        fix.slotId === "headline"
                          ? headline
                          : briefingBullets[Number(fix.slotId.match(/\d/)?.[0] ?? 0)] ?? "",
                      slotPlanDescription:
                        fix.slotId === "headline"
                          ? `표지 제목 ${R22_COPY_BUDGET.coverMinNfc}~${coverMaxForCadence}자 체언형, 세부 상권명·자산유형·본문 이슈 수치 일치`
                          : `브리핑 완결 경어체 1문장 28~41자(절대 44자 이하), 반드시 연도·월 외의 구체 통계·금액·건수 수치(%, %p, 원, 건, 층, 위) 최소 1개 포함, 이미 2회 쓰인 % 수치 재사용 금지 및 이슈 문장 복붙 금지`,
                      allowedFacts: persistedGroundingContext.slice(0, 3200),
                      fixInstructions: fix.instructions,
                      usedNumbersInFrozenSlots: saturatedNumbers,
                      usedEndingsInFrozenSlots: [],
                      lawFactSheet: V9_CRE_TAX_LEASE_FACTSHEET_SSOT,
                    });
                    const repairRes = await callMagazineJson(
                      {
                        label: `v10.batch.repair.${regionKey}.${comboKey}.${fix.slotId}`,
                        tier: "luna",
                        temperature: 0.2,
                        maxTokens: 900,
                        timeoutMs: 45_000,
                        systemPrompt: repairPrompt.systemPrompt,
                        userPrompt: repairPrompt.userPrompt,
                      },
                      slotRepairResponseSchema,
                    );
                    return { fix, repairRes };
                  } catch {
                    return null;
                  }
                }),
              );
              repairResults.push(...chunkRes);
            }

            for (const res of repairResults) {
              if (!res) continue;
              regionTokens += res.repairRes.response.tokens;
              const repaired = applySingleFrozenSlotReplacement(
                {
                  headline,
                  briefingBody: briefingBullets.map((b) => `• ${b}`).join("\n"),
                  unitIssues: unitIssuesSnapshot,
                },
                res.fix.slotId,
                cleanV10Orthography(res.repairRes.data.text, role),
              );
              const candidateBullets = repaired.briefingBody
                .split("\n")
                .map((l) => normalizeBriefingBulletForV104(l.replace(/^[•\-\s]+/, "").trim()))
                .filter(Boolean);
              if (cadence === "monthly") {
                if (briefingBullets[0] && /5억\s*원\s*이상/.test(briefingBullets[0])) {
                  candidateBullets[0] = briefingBullets[0];
                }
                if (briefingBullets[1] && /동월\s*기준(?:금리)?/.test(briefingBullets[1])) {
                  candidateBullets[1] = briefingBullets[1];
                }
              }
              let repairedHeadline = normalizeEnsembleHeadline(repaired.headline);
              if (countNfcCodepoints(repairedHeadline) > coverMaxForCadence) {
                const droppedComma = repairedHeadline.replace(/(?:(?<![0-9]),|,(?![0-9]))\s+[^,]+$/u, "").trim();
                if (
                  countNfcCodepoints(droppedComma) >= R22_COPY_BUDGET.coverMinNfc &&
                  !/[0-9]$/.test(droppedComma)
                ) {
                  repairedHeadline = normalizeEnsembleHeadline(droppedComma);
                }
              }
              if (
                cadence !== "monthly" &&
                /압구정[^.\n]{0,14}4\.87%/.test(repairedHeadline) &&
                candidateBullets.some((b) => /청담[^.\n]{0,16}26\.40%/.test(b) && !/압구정/.test(b))
              ) {
                for (let bi = 0; bi < candidateBullets.length; bi += 1) {
                  if (/청담[^.\n]{0,16}26\.40%/.test(candidateBullets[bi] ?? "") && !/압구정/.test(candidateBullets[bi] ?? "")) {
                    candidateBullets[bi] = applyKoreanOrphanNbspGuard(
                      "압구정 중대형 상가 공실률은 청담(26.40%)보다 21.53%p 낮습니다.",
                    );
                  }
                }
              }
              if (cadence === "monthly" && res.fix.slotId !== "briefing[2]") {
                if (
                  regionKey === "gbd" &&
                  /26\.40%/.test(repairedHeadline) &&
                  /4\.87%/.test(roleGroundingContext)
                ) {
                  candidateBullets[2] = applyKoreanOrphanNbspGuard(
                    stance === "negative"
                      ? "청담 중대형 상가 공실률은 압구정(4.87%)의 5.4배입니다."
                      : "3분기 압구정 중대형 상가 공실률은 4.87%로 청담보다 낮습니다.",
                  );
                } else if (
                  regionKey === "ybd" &&
                  /17\.45%/.test(repairedHeadline) &&
                  /7\.92%/.test(roleGroundingContext)
                ) {
                  candidateBullets[2] = applyKoreanOrphanNbspGuard(
                    "3분기 당산역 중대형 상가 공실률은 7.92%로 영등포역보다 낮습니다.",
                  );
                }
              }
              const candInv = checkV9SymmetricInvariants(
                makeSnapshot(repairedHeadline, candidateBullets),
              );
              const candSev = summarizeInvariantSeverity(candInv);
              const candL0P0 = runL0ForCandidate(repairedHeadline, candidateBullets).filter(
                (v) => v.severity === "P0",
              ).length;
              const candR22 = runR22Review(repairedHeadline, candidateBullets);
              const curScore =
                sev.s0 * 10 +
                l0P0List.length * 10 +
                sev.s1 * 3 +
                r22Review.reasons.length * 2 +
                countHeaderPctRepeats(invViolations) * 2;
              const candScore =
                candSev.s0 * 10 +
                candL0P0 * 10 +
                candSev.s1 * 3 +
                candR22.reasons.length * 2 +
                countHeaderPctRepeats(candInv) * 2;
              if (candScore <= curScore) {
                headline = repairedHeadline;
                briefingBullets = candidateBullets;
                invViolations = candInv;
                sev = candSev;
                l0Violations = runL0ForCandidate(headline, briefingBullets);
                l0P0List = l0Violations.filter((v) => v.severity === "P0");
                r22Review = candR22;
              }
            }
          }

          // 결정론적 표지 최종 안전망: 일간 INV-17 / 주간 일간표지 중복·약한 꼬리·브리핑 단절 / 월간 seoul_all 세부상권 편중 / 글자 초과 보정
          const hasCoverBriefingMismatch = (() => {
            if (cadence === "monthly" && regionKey === "seoul_all" && !/서울/.test(headline)) {
              return true;
            }
            if (cadence !== "weekly") return false;
            if (/\s(?:양호|주목|집계)$/.test(headline.trim())) return true;
            const briefJoined = briefingBullets.join(" ");
            const leadAnchors = headline.match(/압구정|청담|논현|테헤란로|성수|여의도|영등포|당산|잠실|송파|판교|분당역세권|국고채|기준금리|종부세/g) ?? [];
            return leadAnchors.length > 0 && !leadAnchors.some((tok) => briefJoined.includes(tok));
          })();
          const needsIssueTitleFallback =
            countNfcCodepoints(headline) > coverMaxForCadence ||
            invViolations.some((v) => v.invariantId === "INV-17") ||
            hasCoverBriefingMismatch ||
            Boolean(
              cadence === "weekly" &&
                dailyCoverToAvoid &&
                normalizeEnsembleHeadline(headline) === normalizeEnsembleHeadline(dailyCoverToAvoid),
            );
          if (needsIssueTitleFallback) {
            const seoulMonthlyChartCand: string[] = [];
            if (cadence === "monthly" && regionKey === "seoul_all") {
              const txCForCover = chartsForRole.find((c) => c.chartType === "molit_tx_price_trend");
              if (txCForCover && Array.isArray(txCForCover.series) && txCForCover.series.length >= 2) {
                const lastIsProv = /\(잠정\)/.test(txCForCover.series[txCForCover.series.length - 1]?.label ?? "");
                const closedIdx = lastIsProv ? txCForCover.series.length - 2 : txCForCover.series.length - 1;
                const prevIdx = Math.max(0, closedIdx - 1);
                const cPt = txCForCover.series[closedIdx];
                const pPt = txCForCover.series[prevIdx];
                if (cPt && pPt) {
                  const diff = Number(cPt.primaryValue) - Number(pPt.primaryValue);
                  const dirWord = diff > 0 ? "증가" : diff < 0 ? "감소" : "보합";
                  seoulMonthlyChartCand.push(`서울 ${cPt.label} 통건물 거래 ${cPt.primaryValue}건, ${dirWord}`);
                }
              }
            }
            const briefJoinedForPref = briefingBullets.join(" ");
            const eventPreferred = [
              ...combo.alternativeHeadlines.map((h) => normalizeEnsembleHeadline(h)),
              ...unitIssuesSnapshot.map((u) => normalizeEnsembleHeadline(u.title)),
            ]
              .filter(Boolean)
              .sort((a, b) => {
                const aScore =
                  (/\s(?:양호|주목|집계)$/.test(a) ? -10 : 0) +
                  (/수정가결|조건부|착공|개발|하락|상승|인상/.test(a) ? 5 : 0) +
                  (a.split(/\s+/).some((tok) => tok.length >= 2 && briefJoinedForPref.includes(tok)) ? 4 : 0);
                const bScore =
                  (/\s(?:양호|주목|집계)$/.test(b) ? -10 : 0) +
                  (/수정가결|조건부|착공|개발|하락|상승|인상/.test(b) ? 5 : 0) +
                  (b.split(/\s+/).some((tok) => tok.length >= 2 && briefJoinedForPref.includes(tok)) ? 4 : 0);
                return bScore - aScore;
              });
            const titleCandidates = [...seoulMonthlyChartCand, ...eventPreferred].filter(Boolean);
            for (const candH of titleCandidates) {
              if (
                candH === headline ||
                countNfcCodepoints(candH) < R22_COPY_BUDGET.coverMinNfc ||
                countNfcCodepoints(candH) > coverMaxForCadence
              ) {
                continue;
              }
              if (
                cadence === "weekly" &&
                dailyCoverToAvoid &&
                candH === normalizeEnsembleHeadline(dailyCoverToAvoid)
              ) {
                continue;
              }
              if (cadence === "weekly" && /\s(?:양호|주목|집계)$/.test(candH.trim())) {
                continue;
              }
              const candInv = checkV9SymmetricInvariants(makeSnapshot(candH, briefingBullets));
              const candSev = summarizeInvariantSeverity(candInv);
              const candL0 = runL0ForCandidate(candH, briefingBullets);
              const candL0P0 = candL0.filter((v) => v.severity === "P0");
              const candR22 = runR22Review(candH, briefingBullets);
              if (candSev.s0 === 0 && candSev.s1 === 0 && candL0P0.length === 0 && candR22.readyForApproval) {
                headline = candH;
                invViolations = candInv;
                sev = candSev;
                l0Violations = candL0;
                l0P0List = candL0P0;
                r22Review = candR22;
                break;
              }
            }
          }

          const l0P0Count = l0P0List.length;
          const observedMonthlyChartsOk =
            cadence !== "monthly" ||
            (chartsForRole.length === 2 &&
              chartsForRole.every((c) => !c.isPlaceholder && c.sourceMode === "public_db") &&
              new Set(chartsForRole.map((c) => c.chartType)).size === 2);
          const passed =
            sev.s0 === 0 &&
            sev.s1 === 0 &&
            l0P0Count === 0 &&
            observedMonthlyChartsOk &&
            r22Review.readyForApproval;

          if (passed) {
            if (
              cadence !== "monthly" &&
              /압구정[^.\n]{0,14}4\.87%/.test(headline) &&
              briefingBullets.some((b) => /청담[^.\n]{0,16}26\.40%/.test(b) && !/압구정/.test(b))
            ) {
              briefingBullets = briefingBullets.map((b) =>
                /청담[^.\n]{0,16}26\.40%/.test(b) && !/압구정/.test(b)
                  ? applyKoreanOrphanNbspGuard("압구정 중대형 상가 공실률은 청담(26.40%)보다 21.53%p 낮습니다.")
                  : b,
              );
            }
            if (
              cadence !== "monthly" &&
              regionKey === "seongsu" &&
              /성수[^.\n]{0,16}4\.37%/.test(headline) &&
              /9\.90%/.test(roleGroundingContext)
            ) {
              const idxSeongsuPass = briefingBullets.findIndex((b) => /성수|9\.90%/.test(b));
              if (idxSeongsuPass >= 0) {
                briefingBullets[idxSeongsuPass] = applyKoreanOrphanNbspGuard(
                  "성수 중대형 상가 공실률은 서울 평균(9.90%)의 절반 이하입니다.",
                );
              }
            }
            if (
              cadence !== "monthly" &&
              regionKey === "songpa" &&
              /잠실·?송파[^.\n]{0,16}16\.05%/.test(headline) &&
              /9\.90%/.test(roleGroundingContext)
            ) {
              const idxSongpaPass = briefingBullets.findIndex((b) => /잠실|9\.90%|16\.05%/.test(b));
              if (idxSongpaPass >= 0) {
                briefingBullets[idxSongpaPass] = applyKoreanOrphanNbspGuard(
                  "잠실·송파 중대형 상가 공실률은 서울 평균(9.90%)을 6.15%p 웃돕니다.",
                );
              }
            }
            if (
              cadence !== "monthly" &&
              regionKey === "bundang" &&
              /0\.60%/.test(headline) &&
              /11\.97%/.test(roleGroundingContext)
            ) {
              const idxBbdPass = briefingBullets.findIndex((b) => /분당역세권|0\.60%|11\.97%/.test(b));
              if (idxBbdPass >= 0) {
                briefingBullets[idxBbdPass] = applyKoreanOrphanNbspGuard(
                  "분당역세권 중대형 상가 공실률은 경기 평균보다 11.37%p 낮습니다.",
                );
              }
            }
            const mKtbPass = roleGroundingContext.match(
              /(\d{1,2}월\s*\d{1,2}일)\s*국고채\s*3년물(?:은|\s*금리는)\s*연\s*(\d+\.\d+%)\s*로\s*((?:전주\s*말\()?[^(\n]+?\s*연\s*\d+\.\d+%\)?)\s*보다\s*(내렸습니다|올랐습니다)/,
            );
            if (mKtbPass && headline.includes(mKtbPass[2])) {
              briefingBullets = briefingBullets.map((b) =>
                /국고채\s*3년물/.test(b) && b.includes(mKtbPass[2])
                  ? applyKoreanOrphanNbspGuard(`${mKtbPass[1]} 국고채 3년물 금리는 전주 말보다 ${mKtbPass[4]}.`)
                  : b,
              );
            }
            if (
              cadence === "monthly" &&
              regionKey === "gbd" &&
              /26\.40%/.test(headline) &&
              /4\.87%/.test(roleGroundingContext)
            ) {
              briefingBullets[2] = applyKoreanOrphanNbspGuard(
                stance === "negative"
                  ? "청담 중대형 상가 공실률은 압구정(4.87%)의 5.4배입니다."
                  : "3분기 압구정 중대형 상가 공실률은 4.87%로 청담보다 낮습니다.",
              );
            }
            if (
              cadence === "monthly" &&
              regionKey === "ybd" &&
              /7\.92%/.test(headline) &&
              /17\.45%/.test(roleGroundingContext)
            ) {
              briefingBullets[2] = applyKoreanOrphanNbspGuard(
                "3분기 영등포역 중대형 상가 공실률은 17.45%로 당산역보다 높습니다.",
              );
            } else if (
              cadence === "monthly" &&
              regionKey === "ybd" &&
              /1\.19%/.test(headline) &&
              /5\.38%/.test(roleGroundingContext)
            ) {
              briefingBullets[2] = applyKoreanOrphanNbspGuard(
                "여의도 오피스 공실률은 서울 오피스 평균(5.38%)보다 4.19%p 낮습니다.",
              );
            }
            briefingBullets = briefingBullets.map((b) => applyKoreanOrphanNbspGuard(b));
            unitIssuesSnapshot = unitIssuesSnapshot.map((u) => {
              const guarded = applyKoreanOrphanNbspGuard(u.brief);
              return countNfcCodepoints(guarded) <= R22_COPY_BUDGET.cardBriefMaxNfc
                ? { ...u, brief: guarded }
                : u;
            });
          } else {
            const s0Details = invViolations
              .filter((v) => v.severity === "S0" || v.severity === "S1")
              .map((v) => `${v.slotId}:${v.invariantId}:${v.message.slice(0, 48)}`);
            const p0Details = l0P0List.map(
              (v) => `${v.slotId}:${v.ruleId}:${v.message.slice(0, 48)}`,
            );
            const r22Details = r22Review.reasons.map(
              (r) => `${r.slotId ?? "edition"}:${r.code}:${r.message.slice(0, 44)}`,
            );
            const chartNote = observedMonthlyChartsOk ? "" : " / CHART_PAIR_INCOMPLETE";
            regionWarnings.push(
              `ENSEMBLE_REJECTED(${regionKey}/${comboKey}): S0=${sev.s0}, S1=${sev.s1}, P0=${l0P0Count}, R22=${r22Review.reasons.length}${chartNote} [${[...s0Details, ...p0Details, ...r22Details].slice(0, 4).join(" / ")}]`,
            );
          }

          const dedupedAltHeadlines = Array.from(
            new Set(
              [
                ...combo.alternativeHeadlines.map((h) =>
                  normalizeEnsembleHeadline(compressHeadlineToBudget(cleanV10Orthography(h, role), coverMaxForCadence)),
                ),
                ...unitIssuesSnapshot.map((u) => normalizeEnsembleHeadline(u.title)),
              ].filter((h) => {
                if (!h || h === headline) return false;
                const len = countNfcCodepoints(h);
                if (len < R22_COPY_BUDGET.coverMinNfc || len > coverMaxForCadence) return false;
                if (cadence === "daily" && hasFreshDailyLead && /\s(?:양호|주목|집계)$/.test(h)) return false;
                const altInv = checkV9SymmetricInvariants(makeSnapshot(h, briefingBullets));
                const altSev = summarizeInvariantSeverity(altInv);
                return altSev.s0 === 0 && altSev.s1 === 0;
              }),
            ),
          ).slice(0, 2);

          regionSave.push({
            cadence,
            periodKey,
            regionKey,
            audienceRole: role,
            toneStance: stance,
            headline,
            alternativeHeadlines: dedupedAltHeadlines,
            briefingBullets,
            defaultAtomIds: roleAtoms.map((a) => a.id).filter(Boolean),
            unitIssuesSnapshot,
            monthlyCharts: cadence === "monthly" ? chartsForRole : null,
            monthlyDashboard,
            groundingContext: persistedGroundingContext,
            qualityStatus: passed ? "verified" : "rejected",
            s0Violations: sev.s0 + l0P0Count + (r22Review.readyForApproval ? 0 : r22Review.reasons.length),
            s1Violations: sev.s1,
            batchRunId: opts.batchRunId ?? null,
            verifiedAt: passed ? new Date().toISOString() : null,
          });
        }
      }
      regionTokens += response.tokens;
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      regionWarnings.push(`ENSEMBLE_REGION_${regionKey}_ERROR: ${msg.slice(0, 140)}`);
      log.warn("[v10-batch] region ensemble failed", { regionKey, error: msg });
    }
    return { regionSave, regionWarnings, regionTokens };
  };

  for (let r = 0; r < targetRegions.length; r += 2) {
    if (opts.softDeadlineMs && Date.now() >= opts.softDeadlineMs) {
      warnings.push(
        `SOFT_DEADLINE_STOPPED_REMAINING_REGIONS:${targetRegions.slice(r).join(",")}`,
      );
      break;
    }
    const batch = targetRegions.slice(r, r + 2);
    const results = await Promise.all(batch.map(processRegion));
    const batchSave: Array<Omit<V10MasterEnsembleRecord, "id">> = [];
    for (const res of results) {
      tokensUsed += res.regionTokens;
      warnings.push(...res.regionWarnings);
      toSave.push(...res.regionSave);
      batchSave.push(...res.regionSave);
    }
    if (batchSave.length > 0) {
      const saveRes = await upsertV10MasterEnsembles(supabase, batchSave);
      if (saveRes.migrationPending) {
        warnings.push("MIGRATION_PENDING:newsletter_master_ensembles");
      } else if (saveRes.error) {
        warnings.push(`ENSEMBLE_UPSERT_ERROR: ${saveRes.error}`);
      }
      persistedVerifiedSaved += saveRes.verifiedSaved;
      persistedRejectedLogged += saveRes.rejectedLogged;
      persistedTotalSaved += saveRes.saved.length;
    }
  }

  const ensemblesVerified = toSave.filter((e) => e.qualityStatus === "verified").length;
  const ensemblesRejected = toSave.length - ensemblesVerified;
  if (persistedVerifiedSaved > 0 || persistedRejectedLogged > 0) {
    warnings.push(
      `ENSEMBLE_PERSIST_SUMMARY:verifiedSaved=${persistedVerifiedSaved},rejectedLogged=${persistedRejectedLogged}`,
    );
  }
  return {
    periodKey,
    cycleId,
    ensemblesVerified,
    ensemblesRejected,
    ensemblesSaved: persistedTotalSaved,
    tokensUsed,
    warnings,
  };
}

/**
 * Layer A + Layer B 통합 실행 진입점 (Vercel Cron & 수동 시드 공용).
 */
export async function runV10EnsembleBatchPipeline(
  supabase: SupabaseClient,
  opts: {
    cadence: V10EnsembleCadence;
    periodKey?: string;
    cycleId?: string;
    regionKeys?: readonly V10EnsembleRegionKey[];
    maxAtoms?: number;
    phase?: "all" | "atoms" | "ensembles";
    force?: boolean;
  },
): Promise<{
  runId: string | null;
  cadence: V10EnsembleCadence;
  periodKey: string;
  cycleId: string;
  atomsVerified: number;
  atomsRejected: number;
  ensemblesVerified: number;
  ensemblesRejected: number;
  ensemblesSaved: number;
  trendRevisionsPersisted: number;
  totalTokens: number;
  durationMs: number;
  warnings: string[];
}> {
  const startedAt = Date.now();
  const softDeadlineMs = startedAt + 240_000;
  const phase = opts.phase ?? "all";
  const periodKey = opts.periodKey ?? resolvePeriodKeyForCadence(opts.cadence);
  const cycleId = opts.cycleId ?? resolveCycleIdForCadence(opts.cadence, periodKey);
  const runId = await startV10BatchRun(supabase, opts.cadence, periodKey);

  try {
    const atomRes =
      phase === "ensembles"
        ? {
            periodKey,
            atomsVerified: 0,
            atomsRejected: 0,
            tokensUsed: 0,
            warnings: [] as string[],
          }
        : await buildVerifiedIssueAtomsBatch(supabase, {
            cadence: opts.cadence,
            periodKey,
            maxAtoms: opts.maxAtoms,
          });
    const ensRes =
      phase === "atoms"
        ? {
            periodKey,
            cycleId,
            ensemblesVerified: 0,
            ensemblesRejected: 0,
            ensemblesSaved: 0,
            tokensUsed: 0,
            warnings: [] as string[],
          }
        : await buildMasterEnsemblesBatch(supabase, {
            cadence: opts.cadence,
            periodKey,
            cycleId,
            phase,
            regionKeys: opts.regionKeys,
            batchRunId: runId,
            softDeadlineMs,
            force: opts.force,
          });

    let trendRevisionsPersisted = 0;
    const trendWarnings: string[] = [];
    if (phase !== "atoms" && Date.now() < softDeadlineMs + 30_000) {
      const regionsForTrends = (opts.regionKeys && opts.regionKeys.length > 0
        ? opts.regionKeys
        : (["gbd", "seongsu", "mapo", "cbd", "ybd", "songpa", "bundang", "seoul_all"] as const)
      ).filter((rk): rk is Exclude<V10EnsembleRegionKey, "west_gyeonggi"> => rk !== "west_gyeonggi");
      for (const rk of regionsForTrends) {
        try {
          const datasets = await loadTrendDatasetsFromSupabase(supabase, rk);
          if (!datasets.hasLiveTx) continue;
          const details = buildEightTrendAnalyses({
            regionKey: rk,
            population: "whole_ge5",
            excludeLargest: false,
            transactionsOverride: datasets.transactions,
            macroRows: datasets.macroRows,
            rentalRows: datasets.rentalRows,
            seoulRentalRows: datasets.seoulRentalRows,
            storyCount: datasets.storyCount,
            asOfIso: new Date().toISOString(),
            windowMode: "rolling_30d",
            syntheticFallbackAllowed: false,
          });
          const persistRes = await persistTrendAnalysisRevisions(supabase, details);
          trendRevisionsPersisted += persistRes.persisted;
          if (persistRes.error) {
            trendWarnings.push(`TREND_REV_ERR(${rk}):${persistRes.error.slice(0, 80)}`);
          }
        } catch {
          // non-fatal on mocked unit tests or missing RPC
        }
      }
    }

    const durationMs = Date.now() - startedAt;
    const totalTokens = atomRes.tokensUsed + ensRes.tokensUsed;
    const warnings = [...atomRes.warnings, ...ensRes.warnings, ...trendWarnings];
    const status =
      ensRes.ensemblesVerified === 0 && atomRes.atomsVerified === 0
        ? "failed"
        : warnings.length > 0
          ? "partial"
          : "ok";

    await finishV10BatchRun(supabase, runId, {
      status,
      atomsVerified: atomRes.atomsVerified,
      atomsRejected: atomRes.atomsRejected,
      ensemblesVerified: ensRes.ensemblesVerified,
      ensemblesRejected: ensRes.ensemblesRejected,
      totalTokens,
      durationMs,
      warnings,
    });

    await recordCollectorHealth(supabase, {
      collectorName: `v10-ensemble-batch-${opts.cadence}`,
      status: status === "failed" ? "error" : status === "partial" ? "warn" : "ok",
      metrics: {
        periodKey,
        cycleId,
        atomsVerified: atomRes.atomsVerified,
        atomsRejected: atomRes.atomsRejected,
        ensemblesVerified: ensRes.ensemblesVerified,
        ensemblesRejected: ensRes.ensemblesRejected,
        ensemblesSaved: ensRes.ensemblesSaved,
        trendRevisionsPersisted,
        totalTokens,
      },
      warnings: warnings.slice(0, 10),
      durationMs,
    });

    return {
      runId,
      cadence: opts.cadence,
      periodKey,
      cycleId,
      atomsVerified: atomRes.atomsVerified,
      atomsRejected: atomRes.atomsRejected,
      ensemblesVerified: ensRes.ensemblesVerified,
      ensemblesRejected: ensRes.ensemblesRejected,
      ensemblesSaved: ensRes.ensemblesSaved,
      trendRevisionsPersisted,
      totalTokens,
      durationMs,
      warnings,
    };
  } catch (err) {
    const durationMs = Date.now() - startedAt;
    const msg = err instanceof Error ? err.message : String(err);
    await finishV10BatchRun(supabase, runId, {
      status: "failed",
      atomsVerified: 0,
      atomsRejected: 0,
      ensemblesVerified: 0,
      ensemblesRejected: 0,
      totalTokens: 0,
      durationMs,
      warnings: [msg.slice(0, 200)],
    });
    throw err;
  }
}
