/**
 * @file src/domain/building/mobile-im/workspace-ai-enhancer.ts
 * @description SOTA Neuro-Symbolic + Hybrid RAG + Golden Few-Shot + CRE Lexicon 엔진
 *
 * IM 작업공간([AI 장점 생성]), 10슬라이드 스튜디오([AI 문구 다듬기]), 빠른 IM 발행(quick-generate)이
 * Pro IM 파이프라인과 동일한 SOTA 도메인 규율(사전 연산 SSOT Fact Sheet, 5대 포스처 오버레이,
 * 동적 Golden Few-Shot + pgvector Hybrid RAG, 날조 브랜드 마스킹, 미근거 숫자 Pinpoint 자가 교정,
 * DB 기반 CRE 용어 정규화)을 공유하도록 통합한다.
 */

import type { InvestmentPosture } from '@/domain/ontology';
import type { MobileIMSectionType } from './types';
import { isDeterministicLLMMode } from '@/ai/llm-determinism';
import { findNumbersNotInContext } from '@/lib/magazine/ai-comment-schema';
import { createServiceClient } from '@/lib/supabase/service';
import { getPosturePromptOverlay } from './posture-prompts';
import { buildIMFewShotBlock } from './golden-im-manager';
import {
  formatStaticImGoldenFewShotBlock,
  type ImFactEdgeHints,
} from './im-golden-reference-selector';
import { searchSimilarIMs } from './cre-rag-service';
import {
  normalizeTerminology,
  normalizeTerminologyAsync,
  protectBlock,
  sanitizeTextHygiene,
} from './terminology-normalizer';
import { maskFabricatedBrands } from './tenant-name-policy';
import { humanizeSeniorBrokerTone } from './broker-sales-tone-lexicon';
import {
  DEFERRED_OR_UNALLOCATED_RENT_FREE_RE,
  extractApplicableNoteRentFreeMonths,
} from '@/lib/rent-roll/rent-free-guard';
import {
  extractConfirmedOnSiteTenantCategories,
  resolveDealCardSubPosture,
  verifyEconomicEstimatesInMemo,
  type DealCardSubPosture,
  type EconomicEstimateVerification,
} from '@/domain/deal-card/fact-frame';

const PYEONG_FACTOR = 3.305785;

function roundCleanPyeong(sqm: number): number {
  if (!(sqm > 0)) return 0;
  const raw = sqm / PYEONG_FACTOR;
  if (Math.abs(raw - Math.round(raw)) < 0.05) {
    return Math.round(raw);
  }
  return Math.round(raw * 10) / 10;
}

export interface WorkspaceImFactInput {
  address?: string;
  title?: string;
  posture?: string;
  askingPriceManwon?: number;
  gfaSqm?: number | string;
  landAreaSqm?: number | string;
  zoning?: string;
  completionDate?: string;
  rentRollSummary?: string;
  totalDepositManwon?: number;
  totalRentManwon?: number;
  calculatedYieldPct?: number;
  floorsAbove?: number;
  floorsBelow?: number;
  bcrPct?: number;
  farPct?: number;
  parkingSpaces?: number;
  elevators?: number;
  officialLandPriceWonSqm?: number;
  handoverNote?: string;
  parcelsCount?: number;
  landCategoryLabel?: string;
  tenantNames?: string[];
  vacantCount?: number;
  ownerUseCount?: number;
  nearbyStationText?: string;
  rentFreeAnnualDeductionManwon?: number;
  hasCornerRoad?: boolean;
  memoHighlights?: string;
  seedHeadlines?: string[];
}

export interface AuthoritativeImFactSheet {
  canonicalPosture: InvestmentPosture;
  goldenPriceBand: 'B1' | 'B2' | 'B3' | 'B4' | 'B5';
  inferredAssetType: string;
  regionLabel: string;
  buildingTitle: string;
  askingPriceManwon: number;
  askingPriceEokText: string;
  landAreaSqm: number;
  landAreaPyeong: number;
  gfaSqm: number;
  gfaPyeong: number;
  totalDepositManwon: number;
  totalRentManwon: number;
  annualRentManwon: number;
  rentFreeAnnualDeductionManwon: number;
  rentFreeEffectiveAnnualRentManwon: number;
  netInvestmentManwon: number;
  netInvestmentEokText: string;
  grossYieldPct: number;
  netYieldPct: number;
  rentFreeAdjustedYieldPct: number;
  landPricePerPyeongManwon: number;
  gfaPricePerPyeongManwon: number;
  officialLandCoveragePct: number;
  verifiedTenantNames: string[];
  tenantPoolObjects: Array<{ tenant_name: string }>;
  /** Wave 1 공유 FactFrame 확장: 7대 서브포스처 · 지명 랜드마크 · 경제 추정치 검증 · 필수 고지 제약 */
  subPosture?: DealCardSubPosture;
  memoLandmarks?: string[];
  economicEstimates?: EconomicEstimateVerification;
  mandatoryConstraints?: string[];
  /** LLM에 주입할 결정론적 사전 연산 팩트 시트 (LLM 암산 금지) */
  factSheetPromptBlock: string;
  /** findNumbersNotInContext 검증용 본건 SSOT 허용 숫자 컨텍스트 (RAG/예시 숫자 제외) */
  numberAllowlistContext: string;
}

export interface ImCopyValidationResult {
  ok: boolean;
  ungroundedNumbers: string[];
  fabricatedBrands: string[];
  forbiddenHits: string[];
  exceedsLength: boolean;
}

/**
 * 작업공간/스튜디오 포스처 별칭을 표준 5대 포스처로 정규화한다.
 */
export function mapWorkspacePostureToCanonical(rawPosture?: string | null): InvestmentPosture {
  const normalized = String(rawPosture ?? '')
    .trim()
    .toLowerCase();
  if (
    normalized === 'owner_occupied' ||
    normalized === 'owner_occupier' ||
    normalized === 'self_use'
  ) {
    return 'owner_occupied';
  }
  if (
    normalized === 'development' ||
    normalized === 'value_add' ||
    normalized === 'redevelopment' ||
    normalized === 'remodeling'
  ) {
    return 'development';
  }
  if (
    normalized === 'operating' ||
    normalized === 'hotel' ||
    normalized === 'hospital' ||
    normalized === 'logistics_operating'
  ) {
    return 'operating';
  }
  if (
    normalized === 'trading' ||
    normalized === 'capital_gain' ||
    normalized === 'short_term'
  ) {
    return 'trading';
  }
  return 'income';
}

/**
 * 매매가(만원)를 Golden Set 유사 가격대 버킷(B1~B5)으로 매핑한다.
 */
export function askingPriceManwonToGoldenBand(
  askingPriceManwon?: number | null,
): 'B1' | 'B2' | 'B3' | 'B4' | 'B5' {
  const manwon = Number(askingPriceManwon ?? 0);
  if (!Number.isFinite(manwon) || manwon < 300_000) return 'B1'; // < 30억
  if (manwon < 700_000) return 'B2'; // 30억 ~ 70억
  if (manwon < 1_500_000) return 'B3'; // 70억 ~ 150억
  if (manwon < 3_000_000) return 'B4'; // 150억 ~ 300억
  return 'B5'; // 300억 이상
}

/**
 * 입력 제원으로부터 자산 유형 코드를 추론한다 (Golden Set / Hybrid RAG 필터링용).
 */
export function inferAssetTypeCode(
  zoning?: string,
  title?: string,
  rentSummary?: string,
): string {
  const combined = `${zoning ?? ''} ${title ?? ''} ${rentSummary ?? ''}`;
  if (/물류|창고|냉동|냉장|logistics|warehouse/i.test(combined)) return 'logistics';
  if (/병원|의원|메디컬|피부과|치과|내과|정형외과|클리닉/i.test(combined)) return 'medical';
  if (/숙박|호텔|모텔|스테이|레지던스/i.test(combined)) return 'hospitality';
  if (/오피스|업무시설|사옥|회계법인|법무법인|지식산업/i.test(combined)) return 'office';
  return '근린생활시설';
}

function parsePositiveNum(v: unknown): number {
  if (typeof v === 'number') return Number.isFinite(v) && v > 0 ? v : 0;
  if (typeof v === 'string') {
    const cleaned = v.replace(/,/g, '').trim();
    const n = Number(cleaned);
    return Number.isFinite(n) && n > 0 ? n : 0;
  }
  return 0;
}

/**
 * 헌법 §3 금액 포매터 (만 원 단위 입력):
 *  - 1억 원 미만(< 10,000만): `5,400만 원` (`0.xx억` 영구 금지)
 *  - 1억~10억 원 미만: `6.1억 원` 또는 `6억 1,500만 원`
 *  - 10억~1조 원 미만: 소수점 억 금지 -> `91억 9,000만 원`, `230억 원` (`91.9억 원` 영구 금지)
 *  - 1조 원(10,000억) 이상: `1조 500억 원`
 */
function formatManwonAsEok(manwon: number): string {
  if (!Number.isFinite(manwon) || manwon <= 0) return '';
  const roundedMan = Math.round(manwon);
  if (roundedMan < 10_000) {
    return `${roundedMan.toLocaleString('ko-KR')}만 원`;
  }
  const wholeEok = Math.floor(roundedMan / 10_000);
  const remManwon = roundedMan % 10_000;
  if (wholeEok >= 10_000) {
    const jo = Math.floor(wholeEok / 10_000);
    const remEok = wholeEok % 10_000 + (remManwon >= 5_000 ? 1 : 0);
    return remEok > 0
      ? `${jo.toLocaleString('ko-KR')}조 ${remEok.toLocaleString('ko-KR')}억 원`
      : `${jo.toLocaleString('ko-KR')}조 원`;
  }
  if (wholeEok >= 10) {
    return remManwon > 0
      ? `${wholeEok.toLocaleString('ko-KR')}억 ${remManwon.toLocaleString('ko-KR')}만 원`
      : `${wholeEok.toLocaleString('ko-KR')}억 원`;
  }
  if (remManwon === 0) {
    return `${wholeEok.toLocaleString('ko-KR')}억 원`;
  }
  return `${wholeEok.toLocaleString('ko-KR')}억 ${remManwon.toLocaleString('ko-KR')}만 원`;
}

/**
 * 공개 카피(IM 핵심 장점·AI 팩트시트·프롬프트)에서 상세 지번/번지/외 N필지를 제거해
 * 시·구·동/역세권 수준으로 블라인드화합니다. 면적(435㎡)·층수·주차·도보·가격·연도 수치는 보존합니다.
 */
import { stripLotNumberForPublicCopy } from './disclosure-policy';
export { stripLotNumberForPublicCopy };

function extractRegionFromAddress(address?: string): string {
  const clean = String(address ?? '').trim();
  if (!clean) return '주요 상권';
  const tokens = clean.split(/\s+/).filter(Boolean);
  const guDong = tokens.filter((t) => /(?:시|군|구|동|읍|면|가|로|길)$/.test(t)).slice(0, 3);
  if (guDong.length >= 2) return guDong.slice(-2).join(' ');
  return tokens.slice(0, 2).join(' ') || clean;
}

/**
 * LLM 암산 오류를 원천 차단하기 위해 모든 면적 환산·수익률·실투자금·평당가를 결정론적으로 사전 계산한다.
 */
export function buildAuthoritativeImFactSheet(
  input: WorkspaceImFactInput,
): AuthoritativeImFactSheet {
  const canonicalPosture = mapWorkspacePostureToCanonical(input.posture);
  const askingPriceManwon = parsePositiveNum(input.askingPriceManwon);
  const goldenPriceBand = askingPriceManwonToGoldenBand(askingPriceManwon);
  const inferredAssetType = inferAssetTypeCode(
    input.zoning,
    input.title,
    input.rentRollSummary,
  );
  const regionLabel = extractRegionFromAddress(input.address);
  const buildingTitle = String(input.title || '').trim() || `${regionLabel} 근생·업무 빌딩`;

  const landAreaSqm = Math.round(parsePositiveNum(input.landAreaSqm) * 100) / 100;
  const landAreaPyeong = roundCleanPyeong(landAreaSqm);

  const gfaSqm = Math.round(parsePositiveNum(input.gfaSqm) * 100) / 100;
  const gfaPyeong = roundCleanPyeong(gfaSqm);

  const totalDepositManwon = parsePositiveNum(input.totalDepositManwon);
  const totalRentManwon = parsePositiveNum(input.totalRentManwon);
  const annualRentManwon = Math.round(totalRentManwon * 12 * 10) / 10;

  const netInvestmentManwon =
    askingPriceManwon > 0 ? Math.max(0, askingPriceManwon - totalDepositManwon) : 0;

  const rawGrossYieldPct =
    askingPriceManwon > 0 && annualRentManwon > 0
      ? Math.round(((annualRentManwon / askingPriceManwon) * 100) * 100) / 100
      : parsePositiveNum(input.calculatedYieldPct);

  const rawNetYieldPct =
    netInvestmentManwon > 0 && annualRentManwon > 0
      ? Math.round(((annualRentManwon / netInvestmentManwon) * 100) * 100) / 100
      : parsePositiveNum(input.calculatedYieldPct);

  // 단위 오기(예: 매매가 '77만원') 등으로 비정상 수익률(>25%)이 계산된 경우 AI 팩트시트 주입 차단
  const grossYieldPct = rawGrossYieldPct > 0 && rawGrossYieldPct <= 25 ? rawGrossYieldPct : 0;
  const netYieldPct = rawNetYieldPct > 0 && rawNetYieldPct <= 25 ? rawNetYieldPct : 0;

  // 렌트프리(무상임대) 연 차감액 및 헌법 §2 '렌트프리 반영 수익률' 결정론 산출
  const inferredRfDeduction = (() => {
    const explicit = parsePositiveNum(input.rentFreeAnnualDeductionManwon);
    if (explicit > 0) return explicit;
    const summary = String(input.rentRollSummary ?? '');
    if (!/렌트\s*프리|무상\s*임대|임대료\s*면제/.test(summary)) return 0;
    const floorOrLineSegments = summary
      .split(/[\n;|]+/)
      .flatMap((line) =>
        line.split(
          /\s*\/\s*(?=(?:지하\s*\d+\s*층|B\d+(?:F|층)?|\d+\s*(?:층|F)(?:\s*~\s*\d+\s*(?:층|F))?|옥탑|루프탑|전층\s*합계|전체\s*합계)(?=\s|[:·,/(\-]|$))/i,
        ),
      );
    let sum = 0;
    for (const clause of floorOrLineSegments) {
      if (!/렌트\s*프리|무상\s*임대|임대료\s*면제/.test(clause)) continue;
      if (DEFERRED_OR_UNALLOCATED_RENT_FREE_RE.test(clause)) continue;
      const wholePrefixMatch =
        /^\s*(전층\s*합계|전체\s*합계|합계|전체|전층|건물\s*전체|총계)(?=\s|[:·,/(\-]|$)/.exec(clause);
      const rm = clause.match(/월(?:세|임대료)?\s*([\d,]+)\s*만/);
      const rentVal = rm ? Number(rm[1]!.replace(/,/g, '')) : 0;
      const monthsVal = extractApplicableNoteRentFreeMonths(clause, wholePrefixMatch?.[1]);
      if (rentVal > 0 && monthsVal > 0 && monthsVal <= 12) {
        sum += rentVal * monthsVal;
      }
    }
    return sum;
  })();
  const rentFreeAnnualDeductionManwon =
    inferredRfDeduction > 0 && inferredRfDeduction < annualRentManwon ? inferredRfDeduction : 0;
  const rentFreeEffectiveAnnualRentManwon =
    rentFreeAnnualDeductionManwon > 0
      ? Math.max(0, annualRentManwon - rentFreeAnnualDeductionManwon)
      : annualRentManwon;
  const rawRfYieldPct =
    rentFreeAnnualDeductionManwon > 0 && netInvestmentManwon > 0 && rentFreeEffectiveAnnualRentManwon > 0
      ? Math.round(((rentFreeEffectiveAnnualRentManwon / netInvestmentManwon) * 100) * 100) / 100
      : 0;
  const rentFreeAdjustedYieldPct = rawRfYieldPct > 0 && rawRfYieldPct <= 25 ? rawRfYieldPct : 0;

  const canonicalLandPyeong2Dec =
    landAreaSqm > 0 ? Math.round((landAreaSqm * 0.3025) * 100) / 100 : 0;
  const landPricePerPyeongManwon =
    askingPriceManwon > 0 && canonicalLandPyeong2Dec > 0
      ? Math.round(Math.round((askingPriceManwon * 10_000) / canonicalLandPyeong2Dec) / 10_000)
      : 0;
  const canonicalGfaPyeong2Dec =
    gfaSqm > 0 ? Math.round((gfaSqm * 0.3025) * 100) / 100 : 0;
  const gfaPricePerPyeongManwon =
    askingPriceManwon > 0 && canonicalGfaPyeong2Dec > 0
      ? Math.round(Math.round((askingPriceManwon * 10_000) / canonicalGfaPyeong2Dec) / 10_000)
      : 0;

  const officialLandPriceWonSqm = parsePositiveNum(input.officialLandPriceWonSqm);
  const officialLandTotalManwon =
    officialLandPriceWonSqm > 0 && landAreaSqm > 0
      ? Math.round((officialLandPriceWonSqm * landAreaSqm) / 10_000)
      : 0;
  const rawOfficialLandCoveragePct =
    officialLandTotalManwon > 0 && askingPriceManwon > 0
      ? Math.round(((officialLandTotalManwon / askingPriceManwon) * 100) * 10) / 10
      : 0;
  // 단위 오기 등으로 500% 초과 공시지가 비율 이상치 차단
  const officialLandCoveragePct =
    rawOfficialLandCoveragePct > 0 && rawOfficialLandCoveragePct <= 500
      ? rawOfficialLandCoveragePct
      : 0;

  const askingPriceEokText = formatManwonAsEok(askingPriceManwon);
  const netInvestmentEokText = formatManwonAsEok(netInvestmentManwon);

  const genericTenantTokens = new Set([
    '공실',
    '자가사용',
    '자가',
    '임대중',
    '임대 중',
    '임차중',
    '임차 중',
    '전세',
    '미확인',
    '무상임대',
    '무상',
    '근린생활시설',
    '제1종근린생활시설',
    '제2종근린생활시설',
    '업무시설',
    '사무실',
    '상가',
    '점포',
    '기타',
    '-',
  ]);
  const rawNames = [
    ...(Array.isArray(input.tenantNames) ? input.tenantNames : []),
  ]
    .map((n) => String(n ?? '').trim())
    .filter(
      (n) =>
        n.length >= 2 &&
        !genericTenantTokens.has(n) &&
        !genericTenantTokens.has(n.replace(/\s+/g, '')),
    );
  const verifiedTenantNames = Array.from(new Set(rawNames));
  const tenantPoolObjects: Array<{ tenant_name: string }> = [
    ...verifiedTenantNames.map((n) => ({ tenant_name: n })),
    ...(input.rentRollSummary ? [{ tenant_name: input.rentRollSummary }] : []),
  ];

  const lines: string[] = [];
  const blindAddressLabel = stripLotNumberForPublicCopy(input.address) || regionLabel;
  if (input.address) lines.push(`- 소재지: ${blindAddressLabel} (권역: ${regionLabel})`);
  if (input.title) lines.push(`- 건물명: ${input.title}`);
  const postureLabelKo: Record<string, string> = {
    income: '임대수익용',
    owner_occupied: '사옥용',
    development: '가치개선·개발용',
    value_add: '가치개선·개발용',
    operating: '운영형',
    trading: '매매차익형',
  };
  lines.push(`- 매물 운용 유형: ${postureLabelKo[canonicalPosture] || '임대수익용'}`);
  if (askingPriceManwon > 0) {
    lines.push(
      `- 매매 희망가: ${askingPriceEokText} (${askingPriceManwon.toLocaleString()}만원)`,
    );
  }
  if (landAreaSqm > 0) {
    lines.push(
      `- 대지면적: ${landAreaSqm.toLocaleString()}㎡ (약 ${landAreaPyeong.toLocaleString()}평)${
        input.parcelsCount && input.parcelsCount >= 2
          ? ` · 총 ${input.parcelsCount}필지 합산`
          : ''
      }${input.landCategoryLabel ? ` · 지목 ${input.landCategoryLabel}` : ''}`,
    );
  }
  if (gfaSqm > 0) {
    lines.push(
      `- 연면적: ${gfaSqm.toLocaleString()}㎡ (약 ${gfaPyeong.toLocaleString()}평)`,
    );
  }
  if (input.zoning) lines.push(`- 용도지역: ${input.zoning}`);
  if (input.floorsAbove || input.floorsBelow !== undefined) {
    const below = Number(input.floorsBelow ?? 0);
    const above = Number(input.floorsAbove ?? 0);
    if (above > 0 || below > 0) {
      lines.push(`- 건축규모: 지하 ${below}층 / 지상 ${above}층`);
    }
  }
  if (input.bcrPct || input.farPct) {
    lines.push(
      `- 건폐율 / 용적률: ${input.bcrPct ? `${input.bcrPct}%` : '-'} / ${
        input.farPct ? `${input.farPct}%` : '-'
      }`,
    );
  }
  if (input.completionDate) lines.push(`- 사용승인일: ${input.completionDate}`);
  if (input.parkingSpaces || input.elevators) {
    lines.push(
      `- 주차 / 승강기: 주차 ${Number(input.parkingSpaces ?? 0)}대 / 승강기 ${Number(
        input.elevators ?? 0,
      )}대`,
    );
  }
  if (totalDepositManwon > 0 || totalRentManwon > 0) {
    lines.push(
      `- 현행 임대 합계: 총 보증금 ${totalDepositManwon.toLocaleString()}만원 (${formatManwonAsEok(
        totalDepositManwon,
      )}) / 월 임대료 ${totalRentManwon.toLocaleString()}만원 (연간 ${annualRentManwon.toLocaleString()}만원)`,
    );
  }
  if (netInvestmentManwon > 0 && totalDepositManwon > 0) {
    lines.push(
      `- 보증금 차감 실투자금(레버리지 전): ${netInvestmentEokText} (${netInvestmentManwon.toLocaleString()}만원)`,
    );
  }
  if (canonicalPosture === 'owner_occupied' || (netYieldPct === 0 && grossYieldPct === 0)) {
    if (canonicalPosture === 'owner_occupied' && totalRentManwon > 0) {
      lines.push(
        `- 수익률(헌법 §2): 산출 대기 (상층 사옥 실사용 포함 복합 운용 — 승계 임대층 월 ${totalRentManwon.toLocaleString()}만원만 건물 전체 실투자금으로 단순 환산 시 ${netYieldPct.toFixed(2)}%이나 자가사용 층 가치 미반영이므로 건물 전체 대표 수익률은 산출 대기로 표기)`,
      );
    } else {
      lines.push('- 수익률(헌법 §2): 산출 대기 (전층 사옥 실사용 또는 임대 수익 미적용 조건)');
    }
  } else {
    const parts: string[] = [];
    if (netYieldPct > 0) {
      parts.push(`실투자 수익률(대표 지표, 보증금 차감 실투자금 기준) ${netYieldPct.toFixed(2)}%`);
    }
    if (rentFreeAdjustedYieldPct > 0) {
      const summaryRfRaw = String(input.rentRollSummary ?? '');
      const isOneTimeFactRf =
        /최초|첫해|입주\s*첫해|일회성|1회성|까지/.test(summaryRfRaw) &&
        !/매년/.test(summaryRfRaw);
      const rfPrefixFact = isOneTimeFactRf ? '첫해 렌트프리 반영 시' : '렌트프리 반영 시';
      const rfDedLabelFact = isOneTimeFactRf ? '첫해 일회성 ' : '';
      parts.push(
        `렌트프리 반영 수익률 ${rentFreeAdjustedYieldPct.toFixed(2)}% (${rfDedLabelFact}${rentFreeAnnualDeductionManwon.toLocaleString()}만원 차감 후 첫해 실수입 ${formatManwonAsEok(rentFreeEffectiveAnnualRentManwon)} · 본문 표기: '${rfPrefixFact} ${rentFreeAdjustedYieldPct.toFixed(2)}%')`,
      );
    }
    if (grossYieldPct > 0) {
      parts.push(`총수익률(산식 표 전용, 매매 희망가 기준) ${grossYieldPct.toFixed(2)}%`);
    }
    lines.push(`- 사전 계산 수익률(헌법 §2 명칭 엄수): ${parts.join(' / ')}`);
  }
  if (landPricePerPyeongManwon > 0) {
    lines.push(
      `- 대지 평당가: ${formatManwonAsEok(landPricePerPyeongManwon) && landPricePerPyeongManwon >= 10_000 ? `${formatManwonAsEok(landPricePerPyeongManwon)}/평 (${landPricePerPyeongManwon.toLocaleString()}만 원/평)` : `${landPricePerPyeongManwon.toLocaleString()}만 원/평`}${
        gfaPricePerPyeongManwon > 0
          ? ` / 연면적 평당가: ${gfaPricePerPyeongManwon.toLocaleString()}만 원/평`
          : ''
      }`,
    );
  }
  if (officialLandPriceWonSqm > 0) {
    const officialManwonSqmText =
      officialLandPriceWonSqm >= 10_000
        ? ` (${formatManwonAsEok(officialLandPriceWonSqm / 10_000)}/㎡)`
        : '';
    lines.push(
      `- 개별공시지가: ㎡당 ${officialLandPriceWonSqm.toLocaleString()}원${officialManwonSqmText}${
        officialLandCoveragePct > 0
          ? ` (공시지가 합산액 매매가 대비 약 ${officialLandCoveragePct}%)`
          : ''
      }`,
    );
  }
  if (verifiedTenantNames.length > 0) {
    lines.push(`- 실제 렌트롤 확인 임차인/업종: ${verifiedTenantNames.join(', ')}`);
  }
  if (input.vacantCount !== undefined || input.ownerUseCount !== undefined) {
    const vacN = Number(input.vacantCount ?? 0);
    const ownN = Number(input.ownerUseCount ?? 0);
    const hasUnconfirmedMemo = /미확인|확인\s*중/.test(String(input.rentRollSummary || ''));
    if (vacN > 0 || ownN > 0) {
      lines.push(`- 공실/자가 현황: 공실 ${vacN}개 호실 / 자가사용 ${ownN}개 호실`);
    } else if (hasUnconfirmedMemo) {
      lines.push('- 공실/자가 현황: 미확인 호실 포함 (공실 0개·만실 단정 금지)');
    }
  }
  if (input.handoverNote) lines.push(`- 명도·인도 조건: ${input.handoverNote}`);
  if (input.nearbyStationText) lines.push(`- 검증된 교통 여건: ${input.nearbyStationText}`);
  if (input.hasCornerRoad) lines.push('- 도로 접면 특성: 코너(두 면 도로 접면) 부지');
  if (input.rentRollSummary) lines.push(`- 층별 임대 요약: ${input.rentRollSummary}`);

  // Wave 1 공유 FactFrame 통합: 중개 메모의 지명 오독·미검증 추정치·7대 서브포스처·필수 고지 제약을 사전 구조화
  const combinedMemoText = [input.memoHighlights ?? '', input.handoverNote ?? '', input.rentRollSummary ?? '']
    .filter(Boolean)
    .join('\n');
  const tenantAudit = extractConfirmedOnSiteTenantCategories(combinedMemoText);
  const economicEstimates = verifyEconomicEstimatesInMemo({
    memoText: combinedMemoText,
    askingPriceKrw: askingPriceManwon > 0 ? askingPriceManwon * 10_000 : undefined,
  });
  const mappedDealPosture: 'income' | 'owner_occupied' | 'value_add' =
    canonicalPosture === 'owner_occupied'
      ? 'owner_occupied'
      : canonicalPosture === 'development'
        ? 'value_add'
        : 'income';
  const subPosture = resolveDealCardSubPosture({
    posture: mappedDealPosture,
    memoText: combinedMemoText,
    use: input.zoning,
    yieldPct: netYieldPct > 0 ? netYieldPct : undefined,
    askingPriceKrw: askingPriceManwon > 0 ? askingPriceManwon * 10_000 : undefined,
    economicEstimates,
  });
  const mandatoryConstraints: string[] = [];
  if (rentFreeAnnualDeductionManwon > 0) mandatoryConstraints.push('rent_free');
  if (/전세(?!\s*(?:없|0|제외|미포함|아님))/.test(combinedMemoText)) mandatoryConstraints.push('jeonse_return');
  if (Number(input.vacantCount ?? 0) > 0 || /공실/.test(combinedMemoText)) mandatoryConstraints.push('partial_vacancy');
  if (/만기\s*경과|30일\s*내\s*만기|단기\s*만기/.test(combinedMemoText)) mandatoryConstraints.push('short_expiry');

  const subPostureKoMap: Record<DealCardSubPosture, string> = {
    income_core: '핵심수익형(실투자 수익률·앵커 임차·입지 중심)',
    income_leaseup: '공실활용 수익형(지상 만실 근거 + 공실 층 추가 임대 여력 병기)',
    trading_undervalued: '저평가·토지가치형(토지 평당가·대지 규모·공시지가 비중 중심)',
    owner_immediate: '즉시입주 사옥형(명도 일정·단독 사용 규모·통근/주차 중심)',
    owner_hybrid: '하이브리드 사옥형(자가사용 층 확보 + 잔여층 임대수익 보유비용 절감)',
    dev_newbuild: '신축개발형(대지 규모·조례 용적률 상한·명도/철거 조건 중심)',
    dev_remodel: '리모델링 가치제고형(기존 골조·설비 활용 + 임대차 재구조화 여력)',
  };
  lines.push(`- 세부 언더라이팅 유형(7대 서브포스처): ${subPostureKoMap[subPosture]}`);
  if (tenantAudit.landmarks.length > 0) {
    lines.push(
      `- 주변 지명(실제 임차 업종으로 오인 금지): ${tenantAudit.landmarks.join(', ')}`,
    );
  }
  if (economicEstimates.hasCompGapClaim && !economicEstimates.compGapVerified) {
    lines.push(
      '- [FactFrame 검증 경고] 메모의 저평가 할인율은 비교 실거래 5건 이상·동일 기준 산식이 미확인이므로 확정 단정 금지',
    );
  }
  if (economicEstimates.hasBepClaim && !economicEstimates.bepVerified) {
    lines.push(
      '- [FactFrame 검증 경고] 메모의 손익분기 연수는 산식 근거가 미확인이므로 확정 수치로 단정 금지',
    );
  }

  const factSheetPromptBlock = lines.join('\n');

  // 숫자 허용 풀: 원본 입력 + 결정론적 사전 연산값(소수점 1·2자리 및 반올림 정수 표현 포함)
  const computedNumberVariants = [
    askingPriceManwon,
    Math.round((askingPriceManwon / 10_000) * 100) / 100,
    Math.round((askingPriceManwon / 10_000) * 10) / 10,
    landAreaSqm,
    Math.round(landAreaSqm * 10) / 10,
    Math.round(landAreaSqm),
    landAreaPyeong,
    Math.round(landAreaPyeong * 10) / 10,
    Math.round(landAreaPyeong),
    gfaSqm,
    Math.round(gfaSqm * 10) / 10,
    Math.round(gfaSqm),
    gfaPyeong,
    Math.round(gfaPyeong * 10) / 10,
    Math.round(gfaPyeong),
    totalDepositManwon,
    Math.round((totalDepositManwon / 10_000) * 100) / 100,
    Math.round((totalDepositManwon / 10_000) * 10) / 10,
    totalRentManwon,
    annualRentManwon,
    Math.round((annualRentManwon / 10_000) * 100) / 100,
    Math.floor(annualRentManwon / 10_000),
    Math.round(annualRentManwon % 10_000),
    rentFreeAnnualDeductionManwon,
    rentFreeEffectiveAnnualRentManwon,
    Math.floor(rentFreeEffectiveAnnualRentManwon / 10_000),
    Math.round(rentFreeEffectiveAnnualRentManwon % 10_000),
    netInvestmentManwon,
    Math.floor(netInvestmentManwon / 10_000),
    Math.round(netInvestmentManwon % 10_000),
    Math.floor(totalDepositManwon / 10_000),
    Math.round(totalDepositManwon % 10_000),
    Math.round((netInvestmentManwon / 10_000) * 100) / 100,
    Math.round((netInvestmentManwon / 10_000) * 10) / 10,
    grossYieldPct,
    Number(grossYieldPct.toFixed(1)),
    netYieldPct,
    Number(netYieldPct.toFixed(1)),
    rentFreeAdjustedYieldPct,
    Number(rentFreeAdjustedYieldPct.toFixed(1)),
    landPricePerPyeongManwon,
    Math.floor(landPricePerPyeongManwon / 10_000),
    Math.round(landPricePerPyeongManwon % 10_000),
    Math.round((landPricePerPyeongManwon / 10_000) * 100) / 100,
    gfaPricePerPyeongManwon,
    officialLandPriceWonSqm,
    Math.round((officialLandPriceWonSqm / 10_000) * 100) / 100,
    Math.floor(officialLandPriceWonSqm / 10_000),
    officialLandPriceWonSqm % 10_000,
    officialLandCoveragePct,
    Math.round(officialLandCoveragePct),
    Number(input.floorsAbove ?? 0),
    Number(input.floorsBelow ?? 0),
    Number(input.floorsAbove ?? 0) + Number(input.floorsBelow ?? 0),
    Number(input.parkingSpaces ?? 0),
    1,
    2,
    3,
    100,
  ]
    .filter((n) => Number.isFinite(n) && n > 0)
    .map((n) => `${n} ${n.toLocaleString()}`)
    .join(' ');

  const numberAllowlistContext = [
    JSON.stringify({
      ...input,
      ...(input.address ? { address: blindAddressLabel } : {}),
    }),
    factSheetPromptBlock,
    computedNumberVariants,
  ].join('\n');

  return {
    canonicalPosture,
    goldenPriceBand,
    inferredAssetType,
    regionLabel,
    buildingTitle,
    askingPriceManwon,
    askingPriceEokText,
    landAreaSqm,
    landAreaPyeong,
    gfaSqm,
    gfaPyeong,
    totalDepositManwon,
    totalRentManwon,
    annualRentManwon,
    rentFreeAnnualDeductionManwon,
    rentFreeEffectiveAnnualRentManwon,
    netInvestmentManwon,
    netInvestmentEokText,
    grossYieldPct,
    netYieldPct,
    rentFreeAdjustedYieldPct,
    landPricePerPyeongManwon,
    gfaPricePerPyeongManwon,
    officialLandCoveragePct,
    verifiedTenantNames,
    tenantPoolObjects,
    subPosture,
    memoLandmarks: tenantAudit.landmarks,
    economicEstimates,
    mandatoryConstraints,
    factSheetPromptBlock,
    numberAllowlistContext,
  };
}

/**
 * 동적 Golden Set Few-Shot + pgvector Hybrid RAG 문체 레퍼런스를 병렬 조회한다.
 * - 지연 상한(timeoutMs)을 초과하면 즉시 빈 레퍼런스로 폴백하여 UX 지연을 방지한다.
 * - RAG/Golden 예시는 오직 문체·논리 구조 참고용으로 격리 표기하며, 본건 숫자 검증 풀에는 절대 섞지 않는다.
 */
export async function fetchDynamicImReferenceBlock(params: {
  assetType: string;
  priceBand: string;
  posture: InvestmentPosture;
  sectionType: MobileIMSectionType;
  address?: string;
  buildingName?: string;
  hasDealCardSeeds?: boolean;
  isStrictBlind?: boolean;
  factHints?: ImFactEdgeHints;
  includeStaticSsotInTest?: boolean;
  timeoutMs?: number;
}): Promise<{
  postureOverlay: string;
  fewShotBlock: string;
  ragStyleSnippet: string;
  usedGoldenIds: string[];
  injectedFewShotPhrases: string[];
}> {
  const postureOverlay =
    getPosturePromptOverlay(params.posture, params.sectionType) ??
    getPosturePromptOverlay(params.posture, 'investment_thesis') ??
    '';

  const staticSsot = formatStaticImGoldenFewShotBlock({
    posture: params.posture,
    goldenPriceBand: params.priceBand,
    sectionType: params.sectionType,
    address: params.address,
    hasDealCardSeeds: params.hasDealCardSeeds,
    isStrictBlind: params.isStrictBlind,
    factHints: params.factHints,
  });

  if (
    isDeterministicLLMMode() ||
    ((process.env.NODE_ENV === 'test' || Boolean(process.env.VITEST)) && !params.includeStaticSsotInTest)
  ) {
    return {
      postureOverlay,
      fewShotBlock: '',
      ragStyleSnippet: '',
      usedGoldenIds: [],
      injectedFewShotPhrases: [],
    };
  }

  if (params.includeStaticSsotInTest && (process.env.NODE_ENV === 'test' || Boolean(process.env.VITEST))) {
    return {
      postureOverlay,
      fewShotBlock: staticSsot.formatted,
      ragStyleSnippet: '',
      usedGoldenIds: staticSsot.usedRefIds,
      injectedFewShotPhrases: staticSsot.injectedPhrases,
    };
  }

  const timeoutMs = params.timeoutMs ?? 1600;
  const fallback = {
    fewShotBlock: staticSsot.formatted,
    ragStyleSnippet: '',
    usedGoldenIds: staticSsot.usedRefIds,
    injectedFewShotPhrases: staticSsot.injectedPhrases,
  };

  const fetched = await Promise.race([
    (async () => {
      const [goldenRes, ragDocs] = await Promise.all([
        buildIMFewShotBlock(
          params.assetType,
          params.priceBand,
          params.sectionType,
          2,
          params.posture,
        ).catch(() => ({ formatted: '', usedIds: [] as string[] })),
        (async () => {
          try {
            const sb = createServiceClient();
            const q = [params.posture, params.assetType, params.address]
              .filter(Boolean)
              .join(' ')
              .trim();
            if (!q) return [];
            return await searchSimilarIMs(
              sb as unknown as Parameters<typeof searchSimilarIMs>[0],
              q,
              {
                topK: 2,
                filterByAssetType: params.assetType,
                filterByPosture: params.posture,
              },
            );
          } catch {
            return [];
          }
        })(),
      ]);

      const ragStyleSnippet =
        ragDocs.length > 0
          ? [
              '=== 승인된 유사 CRE IM 문체·논리 구조 레퍼런스 (주의: 타 매물 사례이므로 아래 예시의 숫자·지명·상호를 본건에 절대 인용하지 말 것) ===',
              ...ragDocs.slice(0, 2).map((d, idx) => {
                const snippet = String(d.content ?? '')
                  .replace(/\s+/g, ' ')
                  .trim()
                  .slice(0, 280);
                return `[레퍼런스 ${idx + 1}] ${snippet}`;
              }),
              '=== 레퍼런스 끝 ===',
            ].join('\n')
          : '';

      const combinedFewShot = [staticSsot.formatted, goldenRes.formatted]
        .filter(Boolean)
        .join('\n\n');

      return {
        fewShotBlock: combinedFewShot,
        ragStyleSnippet,
        usedGoldenIds: [...staticSsot.usedRefIds, ...(goldenRes.usedIds || [])],
        injectedFewShotPhrases: staticSsot.injectedPhrases,
      };
    })(),
    new Promise<typeof fallback>((resolve) => setTimeout(() => resolve(fallback), timeoutMs)),
  ]);

  return {
    postureOverlay,
    ...fetched,
  };
}

const EXPLICIT_PERSONA_RE =
  /(?:\d{2}대\s*자산가|은퇴\s*(?:부부|자산가|세대)|법인\s*대표\s*맞춤|병원장\s*맞춤|초보\s*투자자용|가업\s*승계용)/g;

const GUARANTEE_OR_HYPE_RE =
  /(?:원금\s*보장|확실한\s*수익|수익\s*보장|무조건\s*상승|100%\s*수익|반드시\s*오르|대박\s*매물)/g;

const EVASION_POISON_RE =
  /(?:추후\s*제공|별도\s*문의\s*요망|미확인\s*항목|데이터\s*부족|\bundefined\b|\bnull\b|\bNaN\b|\bInfinity\b)/gi;

/**
 * 생성된 IM 문구의 수치 정합성·날조 상호·금칙어(노골적 페르소나/수익보장/회피문구)를 검증한다.
 */
export function validateImGeneratedCopy(
  text: string,
  opts: {
    numberContext: string;
    tenantPoolSource?: ReadonlyArray<unknown>;
    maxChars?: number;
  },
): ImCopyValidationResult {
  const ungroundedNumbers = findNumbersNotInContext(text, opts.numberContext);
  const brandCheck = maskFabricatedBrands(text, opts.tenantPoolSource ?? []);
  const forbiddenHits: string[] = [];

  for (const m of text.matchAll(EXPLICIT_PERSONA_RE)) {
    forbiddenHits.push(`노골적 페르소나 지칭("${m[0]}")`);
  }
  for (const m of text.matchAll(GUARANTEE_OR_HYPE_RE)) {
    forbiddenHits.push(`수익보장·단정적 과장("${m[0]}")`);
  }
  for (const m of text.matchAll(EVASION_POISON_RE)) {
    forbiddenHits.push(`회피·결측 토큰("${m[0]}")`);
  }

  const charLen = Array.from(text.trim()).length;
  const exceedsLength = typeof opts.maxChars === 'number' ? charLen > opts.maxChars : false;

  return {
    ok:
      ungroundedNumbers.length === 0 &&
      brandCheck.flagged.length === 0 &&
      forbiddenHits.length === 0 &&
      !exceedsLength,
    ungroundedNumbers,
    fabricatedBrands: brandCheck.flagged,
    forbiddenHits,
    exceedsLength,
  };
}

/**
 * 1차 생성 실패 사유를 짚어주는 Pinpoint 자가 교정 프롬프트 블록을 생성한다.
 */
export function buildImRepairFeedback(issues: {
  ungroundedNumbers: string[];
  fabricatedBrands: string[];
  forbiddenHits: string[];
  lengthNote?: string;
}): string {
  const lines: string[] = [
    '[자가 교정 지시 — 직전 생성문에서 아래 결함이 검출되었으므로 즉시 교정하여 다시 작성하세요]',
  ];
  if (issues.ungroundedNumbers.length > 0) {
    lines.push(
      `- 미근거 숫자 삭제/교체 필수: [${issues.ungroundedNumbers.join(', ')}] → 본건 SSOT 팩트 시트에 명시된 수치만 사용하세요.`,
    );
  }
  if (issues.fabricatedBrands.length > 0) {
    lines.push(
      `- 렌트롤 미등재 브랜드 삭제 필수: [${issues.fabricatedBrands.join(', ')}] → 실제 렌트롤에 없는 유명 상호를 절대 창작하지 마세요.`,
    );
  }
  if (issues.forbiddenHits.length > 0) {
    lines.push(
      `- CRE 금칙어 제거 필수: [${issues.forbiddenHits.join(', ')}] → 암묵적 페르소나(Rule 1) 및 표준 CRE 금융 어휘(예상 현금흐름, 가치개선 여력)로 대체하세요.`,
    );
  }
  if (issues.lengthNote) {
    lines.push(`- 글자 수 준수 필수: ${issues.lengthNote}`);
  }
  return lines.join('\n');
}

function scrubResidualForbiddenPhrases(text: string): string {
  return text
    .replace(/\b(undefined|null|NaN|Infinity)\b/g, '')
    .replace(/추후\s*제공|별도\s*문의\s*요망|미확인\s*항목|데이터\s*부족/g, '')
    .replace(/(?:\d{2}대|은퇴)\s*자산가(?:를\s*위한|용|맞춤)?/g, '전문 투자자')
    .replace(/은퇴\s*(?:부부|세대)(?:\s*를\s*위한|\s*용|\s*맞춤)?/g, '안정 임대수익 선호 매수자')
    .replace(/법인\s*대표\s*맞춤/g, '법인 실수요자 검토')
    .replace(/병원장\s*맞춤/g, '메디컬 개원 수요 검토')
    .replace(/원금\s*(?:보장|안전판)(?!\s*(?:하(?:지|진)\s*않|(?:은|는|이|가)?\s*(?:없|아닙|아니|불가)|여부))/g, '토지·건물 실물 자산 기반')
    .replace(/확실한\s*수익|수익\s*보장(?!\s*(?:하(?:지|진)\s*않|(?:은|는|이|가)?\s*(?:없|아닙|아니|불가)|여부))/g, '예상 현금흐름')
    .replace(/무조건\s*상승|반드시\s*오르[는며]/g, '가치 상승 여력')
    .replace(/수익률\s*극대화|수익\s*극대화/g, '수익성 제고');
}

/**
 * IM 소제목(<=28자)을 단어·구분자 경계에서 안전하게 자르고,
 * 열린 채 잘린 괄호 `(` 나 끝단 조사·접속어 파편(`·`, `및`, `와`, `법정 용적률` 등)을 정리한다.
 */
export function trimImHeadlineSafely(raw: string, maxLen = 28): string {
  let clean = String(raw ?? '')
    .replace(/\s+/g, ' ')
    .replace(/[.。]+$/u, '')
    .trim();
  if (!clean) return '';

  const chars = Array.from(clean);
  if (chars.length > maxLen) {
    const cut = chars.slice(0, maxLen).join('');
    const openIdx = cut.lastIndexOf('(');
    const closeIdx = cut.lastIndexOf(')');
    if (openIdx > closeIdx && openIdx >= 6) {
      clean = cut.slice(0, openIdx).trim();
    } else {
      const lastMidDot = cut.lastIndexOf(' · ');
      const lastSpace = cut.lastIndexOf(' ');
      const sp = lastMidDot >= 8 ? lastMidDot : lastSpace;
      clean = (sp >= 10 ? cut.slice(0, sp) : cut).trim();
    }
  }

  // Balance any remaining unmatched '(' or ')'
  const openCount = (clean.match(/\(/g) ?? []).length;
  const closeCount = (clean.match(/\)/g) ?? []).length;
  if (openCount > closeCount) {
    const lastOpen = clean.lastIndexOf('(');
    if (lastOpen >= 6) {
      clean = clean.slice(0, lastOpen).trim();
    } else {
      clean = clean.replace(/\(/g, '').trim();
    }
  } else if (closeCount > openCount) {
    clean = clean.replace(/\)+$/u, '').trim();
  }

  return clean
    .replace(/(?:[·,~—–\-]+|\s+(?:및|와|과|의|법정\s*용적률|임대차|잔금\s*시|도보|보증금))\s*$/u, '')
    .replace(/(?<!\d)[·,]\s*\d+(?:\.\d+)?\s*(?:평|㎡|m2|m²)?\s*$/u, '')
    .replace(/[·,~—–\-\s]+$/u, '')
    .trim();
}

function protectCompactPyeongForHeadline(text: string): string {
  // 짧은 소제목(<=28자)에서 "120평"이나 "만실"이 장황한 괄호·서술형으로 불어나 길이 한도를 넘지 않도록 보호
  return text
    .replace(/(\d[\d,.]*\s*평)(?!\s*\()/g, (m) => protectBlock(m))
    .replace(/만실/g, (m) => protectBlock(m));
}

function harmonizeReplacedPostpositions(text: string): string {
  const TARGET_STEMS_RE =
    /(임차인|전문 투자자|법인 실수요자|안정 임대수익 선호 매수자|임차 업체|예상 현금흐름|하방 안정성|수익성 제고|가치 상승 여력|전면 리모델링)(\([^)]{1,24}\))?(으로|로|이|가|을|를|은|는|과|와)(?=[\s,.;:!?)]|$)/g;

  return text.replace(
    TARGET_STEMS_RE,
    (_full, stem: string, paren: string | undefined, josa: string) => {
      const lastChar = stem.charCodeAt(stem.length - 1);
      if (lastChar < 0xac00 || lastChar > 0xd7a3) {
        return `${stem}${paren ?? ''}${josa}`;
      }
      const jong = (lastChar - 0xac00) % 28;
      const hasBatchim = jong > 0;
      const isRieul = jong === 8;

      let fixed = josa;
      if (josa === '이' || josa === '가') fixed = hasBatchim ? '이' : '가';
      else if (josa === '을' || josa === '를') fixed = hasBatchim ? '을' : '를';
      else if (josa === '은' || josa === '는') fixed = hasBatchim ? '은' : '는';
      else if (josa === '과' || josa === '와') fixed = hasBatchim ? '과' : '와';
      else if (josa === '으로' || josa === '로') {
        fixed = hasBatchim && !isRieul ? '으로' : '로';
      }
      return `${stem}${paren ?? ''}${fixed}`;
    },
  );
}

function stripCompactHeadlineGlosses(text: string): string {
  return text
    .replace(/\((?:우수\s*신용도|도보\s*\d+분\s*이내)\)/g, '')
    .replace(/\s+/g, ' ')
    .trim();
}

/**
 * 비동기 DB 용어사전(`im_terminology_rules`) + 날조 상호 마스킹 + 조사 자동 보정 + CRE 문체 위생을 적용한다.
 */
export async function polishImCopyWithLexicon(
  rawText: string,
  opts: {
    tenantPoolSource?: ReadonlyArray<unknown>;
    isCompactHeadline?: boolean;
    preserveLinesAndMarkdown?: boolean;
    maxChars?: number;
  } = {},
): Promise<string> {
  if (!rawText || !rawText.trim()) return '';

  // 1. 렌트롤에 없는 날조 유명 브랜드 치환 (실제 렌트롤 상호는 그대로 보존)
  let working = maskFabricatedBrands(rawText, opts.tenantPoolSource ?? []).text;
  working = scrubResidualForbiddenPhrases(working);

  // 2. 마크다운 표(| ... |) 보호 또는 헤드라인 평수·만실 보호
  if (opts.preserveLinesAndMarkdown) {
    working = working
      .split('\n')
      .map((line) => (/^\s*\|.*\|\s*$/.test(line) ? protectBlock(line) : line))
      .join('\n');
  } else if (opts.isCompactHeadline) {
    working = protectCompactPyeongForHeadline(working);
  }

  // 3. DB 기반 CRE 용어사전 정규화 (5분 메모리 캐시) + 조사 조화 보정
  const normRes = await normalizeTerminologyAsync(working);
  working = harmonizeReplacedPostpositions(normRes.text);

  // 4. 줄바꿈/마크다운 보존 여부에 따른 마무리 정제
  if (opts.preserveLinesAndMarkdown) {
    working = working
      .split('\n')
      .map((line) => line.replace(/[ \t]+$/g, ''))
      .join('\n')
      .replace(/\n{3,}/g, '\n\n')
      .trim();
  } else {
    working = sanitizeTextHygiene(working);
    if (opts.isCompactHeadline) {
      working = stripCompactHeadlineGlosses(working);
    }
  }

  if (typeof opts.maxChars === 'number' && Array.from(working).length > opts.maxChars) {
    const tokens = working.split(/\s+/).filter(Boolean);
    while (tokens.length > 1 && Array.from(tokens.join(' ')).length > opts.maxChars) {
      tokens.pop();
    }
    working = tokens.join(' ').replace(/[,·—–-]+$/u, '').trim();
    if (Array.from(working).length > opts.maxChars) {
      working = Array.from(working).slice(0, opts.maxChars).join('').trim();
    }
  }

  return working;
}

/**
 * 동기 컨텍스트(`quick-generate`, 결정론적 폴백)를 위한 CRE 용어 정규화 + 날조 상호 마스킹.
 */
export function polishImCopyWithLexiconSync(
  rawText: string,
  opts: {
    tenantPoolSource?: ReadonlyArray<unknown>;
    isCompactHeadline?: boolean;
    preserveLinesAndMarkdown?: boolean;
  } = {},
): string {
  if (!rawText || !rawText.trim()) return '';

  let working = maskFabricatedBrands(rawText, opts.tenantPoolSource ?? []).text;
  working = scrubResidualForbiddenPhrases(working);

  if (opts.preserveLinesAndMarkdown) {
    working = working
      .split('\n')
      .map((line) => (/^\s*\|.*\|\s*$/.test(line) ? protectBlock(line) : line))
      .join('\n');
  } else if (opts.isCompactHeadline) {
    working = protectCompactPyeongForHeadline(working);
  }

  working = harmonizeReplacedPostpositions(normalizeTerminology(working).text);

  if (opts.preserveLinesAndMarkdown) {
    const markdownReady = working
      .split('\n')
      .map((line) => line.replace(/[ \t]+$/g, ''))
      .join('\n')
      .replace(/\n{3,}/g, '\n\n')
      .trim();
    return humanizeSeniorBrokerTone(markdownReady);
  }

  const cleaned = sanitizeTextHygiene(working)
    .replace(/(?:\s*·\s*)?(?:소제목\s*유지|앵커\s*유지|특성\s*부각|핵심\s*주제\s*유지|취지\s*유지|강조\s*유지)(?:\s*·\s*)?/g, ' · ')
    .replace(/(?:\s*·\s*){2,}/g, ' · ')
    .replace(/^\s*·\s*|\s*·\s*$/g, '')
    .replace(/(?:인컴형|수익형)\s*투자\s*포스처(?:\s*부합)?/g, '안정적인 임대수익형 매물')
    .replace(/투자\s*포스처/g, '투자 유형')
    .replace(/포스처/g, '유형');
  const humanized = humanizeSeniorBrokerTone(cleaned);
  return opts.isCompactHeadline ? stripCompactHeadlineGlosses(humanized) : humanized;
}

/**
 * 서술형 경어(`~입니다.`, `~합니다.`, `~됩니다.`, `~있습니다.`, `~제시됩니다.`)를
 * CRE IM 표준 명사형 종결 개조식(`~확보`, `~유리`, `~우수`, `~기대`)으로 정제합니다.
 */
export function enforceNominalBulletStyle(rawText: string): string {
  const s = String(rawText ?? '').replace(/\s+/g, ' ').trim();
  if (!s) return '';

  const convertClause = (clause: string): string => {
    let c = clause.trim().replace(/[.。]+$/u, '');
    if (!c) return '';

    const rules: Array<[RegExp, string]> = [
      [/창출\s*(?:하고|중)\s*있습니다$/u, '창출'],
      [/확보\s*하고\s*있습니다$/u, '확보'],
      [/보유\s*하고\s*있습니다$/u, '보유'],
      [/형성\s*하고\s*있습니다$/u, '형성'],
      [/위치\s*해\s*있습니다$/u, '입지'],
      [/입점\s*(?:해|되어)\s*있습니다$/u, '입점 완료'],
      [/충족\s*합니다$/u, '충족'],
      [/확보\s*합니다$/u, '확보'],
      [/형성\s*합니다$/u, '형성'],
      [/창출\s*합니다$/u, '창출'],
      [/유지\s*합니다$/u, '유지'],
      [/제공\s*합니다$/u, '제공'],
      [/가능\s*합니다$/u, '가능'],
      [/우수\s*합니다$/u, '우수'],
      [/뛰어\s*납니다$/u, '우수'],
      [/유리\s*합니다$/u, '유리'],
      [/적합\s*합니다$/u, '적합'],
      [/풍부\s*합니다$/u, '풍부'],
      [/견고\s*합니다$/u, '견고'],
      [/탄탄\s*합니다$/u, '탄탄'],
      [/충분\s*합니다$/u, '충분'],
      [/합리적\s*입니다$/u, '합리적'],
      [/안정적\s*입니다$/u, '안정적'],
      [/기대\s*(?:할\s*수\s*있|됩)니다$/u, '기대'],
      [/예상\s*(?:할\s*수\s*있|됩)니다$/u, '예상'],
      [/전망\s*됩니다$/u, '전망'],
      [/제시\s*됩니다$/u, '제시'],
      [/평가\s*됩니다$/u, '평가'],
      [/(?:이|가)?\s*없습니다$/u, ' 없음'],
      [/(?:이|가)?\s*있습니다$/u, ' 보유'],
      [/(?:이|가)?\s*높습니다$/u, ' 우수'],
      [/(?:이|가)?\s*낮습니다$/u, ' 낮음'],
      [/(?:이|가)?\s*많습니다$/u, ' 풍부'],
      [/(?:이|가)?\s*적습니다$/u, ' 적음'],
      [/(?:이|가)?\s*좋습니다$/u, ' 우수'],
      [/(?:이|가)?\s*넓습니다$/u, ' 넓음'],
      [/(?:이|가)?\s*크지\s*않습니다$/u, ' 부담 적음'],
      [/(?:이|가)?\s*돋보입니다$/u, ' 우수'],
      [/([가-힣0-9]+)\s*(?:되어|돼)\s*있습니다$/u, '$1 완료'],
      [/할\s*수\s*있습니다$/u, '가능'],
      [/수\s*있습니다$/u, '가능'],
      [/([가-힣0-9]{2,})입니다$/u, '$1'],
      [/([가-힣0-9]{2,})됩니다$/u, '$1'],
      [/([가-힣0-9]{2,})합니다$/u, '$1'],
    ];

    for (const [re, repl] of rules) {
      if (re.test(c)) {
        c = c.replace(re, repl).trim();
        break;
      }
    }
    return c.replace(/[,·—–.\s]+$/u, '').trim();
  };

  const parts = s
    .split(/(?<=[.。])\s+|\n+/)
    .map(convertClause)
    .filter(Boolean);

  return parts.join(' · ');
}

/**
 * LLM 장애/오프라인/모의 환경에서도 502 에러 없이 즉시 반환되는 포스처 맞춤형 SSOT 결정론적 3대 장점 생성기.
 * 3-LLM 3/3 합의: 명사 토막 개조식(enforceNominalBulletStyle)과 근거 없는 평가어(우수/유리/업사이드)를 제거하고,
 * 사실만 정확히 말하는 품격 있는 완결 경어체 문장('~입니다.')으로 반환한다.
 */
export function buildDeterministicImPointsFallback(
  input: WorkspaceImFactInput,
  factSheet: AuthoritativeImFactSheet,
): Array<{ title: string; body: string }> {
  const {
    canonicalPosture,
    regionLabel,
    askingPriceEokText,
    landAreaSqm,
    landAreaPyeong,
    gfaSqm,
    gfaPyeong,
    totalDepositManwon,
    totalRentManwon,
    annualRentManwon,
    rentFreeAnnualDeductionManwon,
    rentFreeEffectiveAnnualRentManwon,
    netInvestmentEokText,
    netYieldPct,
    rentFreeAdjustedYieldPct,
    landPricePerPyeongManwon,
    gfaPricePerPyeongManwon,
    verifiedTenantNames,
    tenantPoolObjects,
  } = factSheet;

  const stationText = String(input.nearbyStationText ?? '').trim();
  const multiParcelBadge =
    input.parcelsCount && input.parcelsCount >= 2 ? `(${input.parcelsCount}필지 합산)` : '';
  const scaleLabel =
    Number(input.floorsBelow ?? 0) > 0 && Number(input.floorsAbove ?? 0) > 0
      ? `지하 ${input.floorsBelow}층~지상 ${input.floorsAbove}층`
      : Number(input.floorsAbove ?? 0) > 0
        ? `지상 ${input.floorsAbove}층`
        : '';

  let rawPoints: Array<{ title: string; body: string }>;

  if (canonicalPosture === 'owner_occupied') {
    const handoverClean = String(input.handoverNote ?? '')
      .replace(/전\s+층/g, '전층')
      .trim();
    // P07 G-03 · G-05: 1층 임대 승계·타 층 임대 운영이 섞인 혼합 사옥에만 복합 문구를 쓰고,
    // 임대료가 0원인 순수 사옥('전체 명도 협의 가능' 등)에는 허위 임대 현금흐름 문구를 절대 생성하지 않는다.
    const isHybridHandover =
      /(?:승계|임대차|(?:일부|부분)\s*(?:층|명도|임대))/.test(handoverClean) ||
      (totalRentManwon > 0 && !/^전층\s*명도/.test(handoverClean));
    const isNegotiableHandover = /협의|미합의|합의\s*전|조율|예상/.test(handoverClean) && !/완료|이전\s*확정/.test(handoverClean);
    const hasMandatoryResearchRatio = /연구시설\s*의무\s*비율|입주\s*자격/.test(
      `${input.memoHighlights ?? ''} ${input.rentRollSummary ?? ''} ${handoverClean}`,
    );
    rawPoints = [
      {
        title: handoverClean ? `${handoverClean}` : `${regionLabel} 사옥 입주 여건`,
        body: isHybridHandover
          ? `${handoverClean} 조건으로 기존 임대차 승계 범위와 명도·입주 가능 층을 구분해 계획하는 구조입니다.`
          : isNegotiableHandover
            ? `${handoverClean} 단계로, 기존 점유자 퇴거 시점과 본사 입주 희망일을 계약 전 협의해 인도 일정을 확정하는 조건입니다.`
            : handoverClean
              ? `${handoverClean} 조건으로 잔금 일정에 맞춰 사옥 입주와 공간 구성을 준비하는 구조입니다.`
              : `${regionLabel} 업무 동선에 자리한 건물로 매도인 협의를 통해 사옥 인도 일정을 조율합니다.`,
      },
      {
        title: isHybridHandover
          ? gfaPyeong > 0
            ? `${scaleLabel ? `${scaleLabel} · ` : ''}${Math.round(gfaPyeong).toLocaleString()}평 임대·사옥 복합`
            : `${regionLabel} 임대·사옥 복합 공간`
          : gfaPyeong > 0
            ? `${scaleLabel ? `${scaleLabel} · ` : ''}${Math.round(gfaPyeong).toLocaleString()}평 단독 사옥`
            : `${regionLabel} 독립 사옥 공간`,
        body: isHybridHandover
          ? `${scaleLabel ? `${scaleLabel}, ` : ''}${
              gfaPyeong > 0 ? `연면적 약 ${Math.round(gfaPyeong).toLocaleString()}평` : `${regionLabel} 건물`
            } 규모로, 기존 임대 층의 현금흐름과 실사용 층의 사옥 활용을 함께 검토하는 구성입니다.`
          : `${scaleLabel ? `${scaleLabel}, ` : ''}${
              gfaPyeong > 0 ? `연면적 약 ${Math.round(gfaPyeong).toLocaleString()}평` : `${regionLabel} 단독 건물`
            } 전체를 한 회사가 전층 사옥으로 사용하는 규모입니다.`,
      },
      hasMandatoryResearchRatio
        ? {
            title: '연구시설 의무 비율 · 입주 자격 확인',
            body: `${
              stationText ? `${stationText}${input.parkingSpaces ? ` · 주차 ${input.parkingSpaces}대` : ''} 여건이며, ` : ''
            }산업단지 관리계획상 연구시설 의무 비율과 입주 업종 요건을 계약 전 관리기관에 확인하는 단지입니다.`,
          }
        : {
            title:
              stationText && input.parkingSpaces
                ? `${stationText} · 주차 ${input.parkingSpaces}대`
                : stationText
                  ? `${stationText} 역세권 통근 입지`
                  : input.parkingSpaces
                    ? `주차 ${input.parkingSpaces}대${input.elevators ? ` · 승강기 ${input.elevators}대` : ' 설비 확보'}`
                    : `${regionLabel} 교통·주차 여건 확인`,
            body: stationText
              ? `${
                  /(?:도보|역세권)/.test(stationText)
                    ? stationText
                    : `${stationText} 도보권`
                }${
                  input.parkingSpaces
                    ? `이며 차량 ${input.parkingSpaces}대 주차 설비를 갖춘 통근 입지입니다.`
                    : `에 위치해 임직원 출퇴근과 방문객 이동이 편리한 입지입니다.`
                }`
              : input.parkingSpaces
                ? `차량 ${input.parkingSpaces}대 주차 설비${input.elevators ? `와 승강기 ${input.elevators}대` : ''}를 갖춘 건물입니다. 대중교통 접근성은 현장 실사 시 확인합니다.`
                : `${regionLabel} 소재 건물로 대중교통 접근성과 주차 여건은 현장 실사 시 확인합니다.`,
          },
    ];
  } else if (canonicalPosture === 'development') {
    const zoningClean =
      input.zoning && !/확인/.test(input.zoning) && input.zoning !== '-' ? input.zoning.trim() : '';
    const isMixedZoning = /혼재/.test(zoningClean);
    const farCeilingNote = isMixedZoning
      ? `${zoningClean.replace(/지역/g, '')}${
          input.parcelsCount && input.parcelsCount >= 2 ? ` ${input.parcelsCount}필지` : ''
        }`
      : zoningClean && Number(input.farPct ?? 0) > 0
        ? `${zoningClean}(조례 용적률 상한 ${Number(input.farPct)}%)`
        : zoningClean;
    const devContextStr = `${input.handoverNote ?? ''} ${input.rentRollSummary ?? ''} ${input.memoHighlights ?? ''} ${input.title ?? ''}`;
    const isAllHandoverDone = /전\s*층\s*명도\s*완료/.test(devContextStr);
    const isRemodelReadyBuilding =
      isAllHandoverDone &&
      /리모델링|대수선|통사옥/.test(devContextStr) &&
      !/신축\s*부지|나대지|철거\s*후\s*신축/.test(String(input.title ?? ''));

    rawPoints = isRemodelReadyBuilding
      ? [
          {
            title: '전층 명도 완료 · 잔금 즉시 인도',
            body: '기존 점유자 퇴거가 완료되어 명도 지연 없이 잔금 직후 리모델링 착공이나 직접 입주를 진행하는 조건입니다.',
          },
          {
            title: input.hasCornerRoad
              ? `${stationText || regionLabel} 양면 도로 코너`
              : `${stationText || regionLabel} 상업·업무 입지`,
            body: `${stationText ? `${stationText} 거리의 ` : ''}${regionLabel}${
              input.hasCornerRoad ? ' 양면 도로 코너 건물로 ' : ' 건물로 '
            }출입 동선과 외관 가시성을 살린 리모델링·사옥 활용에 알맞은 입지입니다.`,
          },
          {
            title:
              gfaPyeong > 0 && landPricePerPyeongManwon > 0
                ? `연면적 ${Math.round(gfaPyeong).toLocaleString()}평 · 대수선·신축 비교`
                : `${regionLabel} 기존 건물 활용 검토`,
            body: `대지 약 ${Math.round(landAreaPyeong).toLocaleString()}평${
              landPricePerPyeongManwon > 0
                ? `(대지 평당가 ${formatManwonAsEok(landPricePerPyeongManwon)}/평)`
                : ''
            }과 기존 연면적 약 ${Math.round(gfaPyeong).toLocaleString()}평을 기준으로 리모델링 비용과 신축 대안을 비교합니다.`,
          },
        ]
      : [
          {
            title: input.hasCornerRoad
              ? `${stationText || regionLabel} 양면 코너 신축부지`
              : `${stationText || regionLabel} 신축부지 입지`,
            body: input.hasCornerRoad
              ? `${stationText ? `${stationText} 거리의 ` : ''}${regionLabel} 양면 도로 코너 신축부지로 출입구와 저층 전면 동선을 분리해 배치할 입지입니다.`
              : `${stationText ? `${stationText} 거리의 ` : ''}${regionLabel} 신축부지로 접면 도로 여건에 맞춰 건축 계획을 세울 입지입니다.`,
          },
          {
            title:
              farCeilingNote
                ? farCeilingNote
                : landAreaPyeong > 0 && landPricePerPyeongManwon > 0
                  ? `대지 ${Math.round(landAreaPyeong).toLocaleString()}평 · 평당 ${formatManwonAsEok(landPricePerPyeongManwon)}`
                  : `${regionLabel} 토지 개발 제원`,
            body: `${
              landAreaPyeong > 0
                ? `대지 약 ${Math.round(landAreaPyeong).toLocaleString()}평${multiParcelBadge}`
                : '대상 토지'
            }${
              landPricePerPyeongManwon > 0
                ? `(대지 평당가 ${formatManwonAsEok(landPricePerPyeongManwon)}/평)`
                : ''
            } 필지로, 전면 도로 폭과 지구단위계획 제한을 대조해 실제 신축 규모를 산정합니다.`,
          },
          {
            title:
              gfaSqm > 0
                ? `기존 ${Number(input.floorsAbove ?? 0) > 0 ? `지상 ${input.floorsAbove}층 ` : ''}건물(연면적 약 ${Math.round(gfaPyeong).toLocaleString()}평)`
                : `기존 건물 현황 및 착공 일정`,
            body:
              gfaSqm > 0
                ? `대지 위 기존 건물은 ${Number(input.floorsAbove ?? 0) > 0 ? `지상 ${input.floorsAbove}층·` : ''}연면적 약 ${Math.round(gfaPyeong).toLocaleString()}평 규모이며, 철거 견적과 명도 일정을 확인해 신축 계획을 수립합니다.`
                : `현장 기존 시설물 현황과 인허가 일정을 확인한 뒤 신축 착공 일정을 수립하는 부지입니다.`,
          },
        ];
  } else {
    const tenantHighlight =
      verifiedTenantNames.length > 0
        ? `${verifiedTenantNames.slice(0, 3).join('·')} 층별 임차`
        : `${regionLabel} 다층 임대수익형`;
    const jeonseDepMatch = String(input.rentRollSummary ?? '').match(
      /전세(?:보증금)?\s*(\d[\d,.]*\s*(?:억(?:\s*[\d,.]+\s*만)?|천만?|만))(?:\s*원)?/,
    );
    const jeonseFloorMatch = String(input.rentRollSummary ?? '').match(/([1-9]층)\s*[^/\n]*?전세/);

    const trimAtWordBoundary = (s: string, maxLen: number): string => {
      const clean = s.trim();
      if (clean.length <= maxLen) return clean;
      const cut = clean.slice(0, maxLen);
      const lastSep = Math.max(cut.lastIndexOf(' · '), cut.lastIndexOf(' '));
      return (lastSep >= 8 ? cut.slice(0, lastSep) : cut).replace(/[\s·,]+$/u, '').trim();
    };
    const point1Title = (() => {
      if (!stationText) return trimAtWordBoundary(tenantHighlight, 26);
      const full = `${stationText} · ${tenantHighlight}`;
      if (full.length <= 26) return full;
      const compactTail =
        verifiedTenantNames.length > 0
          ? `${verifiedTenantNames[0]} 등 임차`
          : '다층 임대수익형';
      const compact = `${stationText} · ${compactTail}`;
      if (compact.length <= 26) return compact;
      return trimAtWordBoundary(stationText, 26);
    })();

    const rawContextText = `${input.title ?? ''} ${input.rentRollSummary ?? ''} ${input.address ?? ''} ${input.memoHighlights ?? ''} ${(input.seedHeadlines ?? []).join(' ')}`;
    const hasParkFront = /경의선\s*숲길\s*(?:공원\s*)?정면|숲길\s*정면|공원\s*정면|경의선\s*숲길/.test(rawContextText);
    const hasParkLevelAccess = /공원\s*레벨[\s\S]*?(?:지상\s*1층|진출입|접근|출입)|공원\s*기준\s*1F|공부상\s*지하\s*1[\s\S]*?지상\s*1층/i.test(rawContextText);
    const parkHighlight = hasParkFront
      ? hasParkLevelAccess
        ? '경의선 숲길 공원에 정면 접해 대지 단차로 공부상 지하 1층이 공원 레벨 지상 1층으로 직접 출입되는 '
        : '경의선 숲길 공원 정면에 접한 '
      : hasParkLevelAccess
        ? '대지 단차로 공부상 지하 1층이 외부 지상 1층 레벨로 직접 출입되는 '
        : '';
    const rfEntries: Array<{ floor: string; months: number; endDateLabel?: string; isOneTime?: boolean; isAnnual?: boolean }> = [];
    for (const seg of String(input.rentRollSummary ?? '').split(/\s*[|\n]\s*|\s*\/(?!\s*월)\s*/)) {
      if (!/(?:렌트\s*프리|무상\s*임대)/.test(seg)) continue;
      const segFloorMatch = seg.match(/(지하\s*\d+층|\d+층|B\d+|\d+F)/);
      const segMonthsMatch = seg.match(
        /(?:(?:최초|첫해|입주\s*첫해|매년|연)\s*)?(\d+(?:\.\d+)?)\s*개월\s*(?:렌트\s*프리|무상\s*임대)|(?:렌트\s*프리|무상\s*임대)\s*(?:(?:최초|첫해|입주\s*첫해|매년|연)\s*)?(\d+(?:\.\d+)?)\s*개월/,
      );
      const endDateM = seg.match(
        /(?:\(\s*)?(?:올해\s*)?((?:(?:20)?\d{2}\s*[년.]\s*)?\d{1,2}월\s*(?:말|초|중순|\d{1,2}일)?\s*까지|(?:20)?\d{2}[-.]\d{1,2}[-.]\d{1,2}\s*(?:까지|종료)?)(?:\s*·\s*[^)]*)?(?:\s*\))?/,
      );
      const mVal = Number(segMonthsMatch?.[1] || segMonthsMatch?.[2] || 0);
      if (mVal > 0) {
        const isOneTime = Boolean(endDateM) || /최초|첫해|입주\s*첫해|일회성|1회성|1회/.test(seg);
        const isAnnual = !isOneTime && /매년|(?:^|[\s(·,/])연\s*\d/.test(seg);
        rfEntries.push({
          floor: (segFloorMatch?.[1] || '').trim(),
          months: mVal,
          ...(endDateM?.[1] ? { endDateLabel: endDateM[1].replace(/\s+/g, ' ').trim() } : {}),
          ...(isOneTime ? { isOneTime: true } : {}),
          ...(isAnnual ? { isAnnual: true } : {}),
        });
      }
    }
    const rfMonthsVal = rfEntries.length === 1 ? rfEntries[0].months : 0;
    const rfSingleEntry = rfEntries.length === 1 ? rfEntries[0] : null;
    const anyOneTimeRf = rfEntries.some((e) => e.isOneTime);
    const allAnnualRf = rfEntries.length > 0 && rfEntries.every((e) => e.isAnnual);
    const kstNowMs = Date.now() + 9 * 60 * 60 * 1000;
    const kstNow = new Date(kstNowMs);
    const kstTodayYmd = `${kstNow.getUTCFullYear()}-${String(kstNow.getUTCMonth() + 1).padStart(2, '0')}-${String(kstNow.getUTCDate()).padStart(2, '0')}`;
    const kstPlus30 = new Date(kstNowMs + 30 * 86_400_000);
    const kstPlus30Ymd = `${kstPlus30.getUTCFullYear()}-${String(kstPlus30.getUTCMonth() + 1).padStart(2, '0')}-${String(kstPlus30.getUTCDate()).padStart(2, '0')}`;
    let expiredExpiryCount = 0;
    let expiringSoonCount = 0;
    let expiredRentManwon = 0;
    let expiringSoonRentManwon = 0;
    let riskRentManwon = 0;
    let parsedAnyRentInSeg = false;
    for (const seg of String(input.rentRollSummary ?? '').split(/\s*\/\s*|\n+/)) {
      if (/\[통합포함\]|통합\s*포함|금액\s*합산|merged_contract/i.test(seg)) continue;
      const m = seg.match(/만기\s*(20\d{2})[.\-/](\d{1,2})(?:[.\-/](\d{1,2}))?/);
      if (!m) continue;
      const ymd = `${m[1]}-${String(Number(m[2])).padStart(2, '0')}-${String(Number(m[3] || '31')).padStart(2, '0')}`;
      const rentMatch = seg.match(/월(?:세|임대료)?\s*([\d,.]+)\s*만/);
      const segRent = rentMatch ? Number(rentMatch[1].replace(/,/g, '')) : 0;
      if (segRent > 0) parsedAnyRentInSeg = true;
      if (ymd < kstTodayYmd) {
        expiredExpiryCount += 1;
        expiredRentManwon += segRent;
        riskRentManwon += segRent;
      } else if (ymd <= kstPlus30Ymd) {
        expiringSoonCount += 1;
        expiringSoonRentManwon += segRent;
        riskRentManwon += segRent;
      }
    }
    const expiredSharePct =
      parsedAnyRentInSeg && totalRentManwon > 0 && expiredRentManwon > 0
        ? Math.min(100, Math.round((expiredRentManwon / totalRentManwon) * 100))
        : 0;
    const soonSharePct =
      parsedAnyRentInSeg && totalRentManwon > 0 && expiringSoonRentManwon > 0
        ? Math.min(100, Math.round((expiringSoonRentManwon / totalRentManwon) * 100))
        : 0;
    const riskRentSharePct =
      parsedAnyRentInSeg && totalRentManwon > 0 && riskRentManwon > 0
        ? Math.min(100, Math.round((riskRentManwon / totalRentManwon) * 100))
        : 0;
    const gfaClause =
      gfaSqm > 0
        ? `연면적 ${(Math.round(gfaSqm * 0.3025 * 10) / 10).toLocaleString('ko-KR', { maximumFractionDigits: 1 })}평(${gfaSqm.toLocaleString('ko-KR', { maximumFractionDigits: 2 })}㎡) `
        : gfaPyeong > 0
          ? `연면적 약 ${Math.round(gfaPyeong).toLocaleString()}평 `
          : '';
    const compactStationWalk = stationText
      .replace(/역\s*[가-힣0-9]+선(?=\s*도보)/, '역')
      .replace(/\s+/g, ' ')
      .trim();
    const effectivePoint1Title = hasParkFront
      ? trimAtWordBoundary(
          compactStationWalk ? `경의선 숲길 정면 · ${compactStationWalk}` : '경의선 숲길 공원 정면 근생',
          26,
        )
      : point1Title;
    const point1Body = hasParkFront
      ? `${parkHighlight}${gfaClause}근린생활시설 빌딩입니다.`
      : hasParkLevelAccess
        ? `${stationText ? `${stationText} 거리의 ` : `${regionLabel}의 `}${parkHighlight}${gfaClause}근린생활시설 빌딩입니다.`
        : `${stationText ? '역세권에 자리한 ' : `${regionLabel}의 `}${gfaClause}빌딩이며, ${
            verifiedTenantNames.length > 0
              ? `${verifiedTenantNames.slice(0, 4).join('·')} 임차인이 입점해 있습니다.`
              : '임대차 명부상 층별 임차인이 기재돼 있습니다.'
          }`;
    const rfDeductionPart =
      typeof input.rentFreeAnnualDeductionManwon === 'number' && input.rentFreeAnnualDeductionManwon > 0
        ? `${anyOneTimeRf ? '첫해 ' : allAnnualRf ? '연 ' : ''}${formatManwonAsEok(input.rentFreeAnnualDeductionManwon)} 차감${anyOneTimeRf ? ' 기준' : ''}`
        : anyOneTimeRf
          ? '첫해 일회성 차감 기준'
          : '';
    const formatRfEntryLabel = (e: { floor: string; months: number; endDateLabel?: string; isOneTime?: boolean; isAnnual?: boolean }) =>
      `${e.floor ? `${e.floor} ` : ''}${e.isAnnual ? '연 ' : e.isOneTime ? '1회 ' : ''}${e.months}개월${e.endDateLabel ? `(${e.endDateLabel})` : ''}`;
    const explicitVacantCount = Number(input.vacantCount ?? 0);
    const vacantFloorInSummary = String(input.rentRollSummary ?? '').match(
      /(지하\s*\d+층|\d+층|B\d+|\d+F)\s*공실/,
    )?.[1];
    const vacancyTailClause =
      explicitVacantCount > 0
        ? ` (${vacantFloorInSummary ? `${vacantFloorInSummary.replace(/F$/i, '층')} 공실` : `공실 ${explicitVacantCount}개 호실`} 예상 임대료 제외)`
        : '';
    const rfYieldWord = anyOneTimeRf ? '첫해 ' : '';
    const rfClause =
      rentFreeAdjustedYieldPct > 0
        ? rfEntries.length >= 2
          ? ` ${rfEntries.map(formatRfEntryLabel).join('·')} 렌트프리${rfDeductionPart ? `(${rfDeductionPart})` : ''} 반영 시 ${rfYieldWord}${rentFreeAdjustedYieldPct.toFixed(2)}%입니다.`
          : rfSingleEntry && rfMonthsVal > 0
            ? ` ${formatRfEntryLabel(rfSingleEntry)} 렌트프리${rfDeductionPart ? `(${rfDeductionPart})` : ''} 반영 시 ${rfYieldWord}${rentFreeAdjustedYieldPct.toFixed(2)}%입니다.`
            : ` ${rfYieldWord}렌트프리 반영 시 ${rentFreeAdjustedYieldPct.toFixed(2)}%입니다.`
        : explicitVacantCount > 0
          ? ` ${vacantFloorInSummary ? `${vacantFloorInSummary.replace(/F$/i, '층')}은` : `공실 ${explicitVacantCount}개 호실은`} 현재 비어 있어 직접 사용하거나 신규 임대를 검토하는 조건입니다.`
          : ' 현행 임대차 계약을 승계하는 현금흐름 구조입니다.';

    const formatJeonseDepKo = (raw: string | undefined): string => {
      const cleaned = String(raw || '').trim();
      if (!cleaned) return '';
      if (/억/.test(cleaned)) return cleaned.endsWith('원') ? cleaned : `${cleaned} 원`;
      const manMatch = cleaned.replace(/,/g, '').match(/(\d+(?:\.\d+)?)\s*만/);
      if (manMatch) {
        const manVal = Number(manMatch[1]);
        if (Number.isFinite(manVal) && manVal >= 10_000) {
          return formatManwonAsEok(manVal);
        }
      }
      return `${cleaned} 원`.replace(/원\s*원/, '원');
    };
    const jeonseDepLabel = formatJeonseDepKo(jeonseDepMatch?.[1]);

    const rawLawsuitCtx = `${String(input.memoHighlights ?? '')} ${String(input.rentRollSummary ?? '')} ${String((input as { dealCardDealNote?: string }).dealCardDealNote ?? '')}`;
    const hasEvictionLawsuitInCtx = /명도[^\n,.]{0,20}소송|명도\s*소송/.test(rawLawsuitCtx);
    const lawsuitFloorM = rawLawsuitCtx.match(/(지하\s*\d+층|B\d+F?|\d+\s*층)[^\n|,.]{0,24}소송/);
    const lawsuitFloorLbl = lawsuitFloorM?.[1]
      ? lawsuitFloorM[1].replace(/\s+/g, '').replace(/^B(\d+)F?$/i, '지하 $1층').replace(/F$/i, '층')
      : '일부 층';

    rawPoints = [
      {
        title: effectivePoint1Title,
        body: point1Body,
      },
      {
        title:
          totalRentManwon > 0
            ? `계약 월세 합계 ${formatManwonAsEok(totalRentManwon)} · 보증금 승계`
            : `현행 임대차 계약 승계 구조`,
        body:
          totalRentManwon > 0 && netYieldPct > 0
            ? `실투자금 ${netInvestmentEokText} 기준 실투자 수익률은 ${netYieldPct.toFixed(2)}%입니다${vacancyTailClause}.${rfClause}`
            : `기존 임대차 계약을 승계하며 호실별 정산 기준은 임대차계약서로 확인하는 구조입니다.`,
      },
      {
        title: hasEvictionLawsuitInCtx
          ? `${lawsuitFloorLbl} 명도 소송 진행 중`
          : /전세(?!\s*(?:없|0|제외|미포함|아님))/.test(String(input.rentRollSummary ?? ''))
            ? `${jeonseFloorMatch?.[1] ? `${jeonseFloorMatch[1]} ` : ''}전세${jeonseDepLabel ? ` ${jeonseDepLabel}` : ' 계약'} 구성`
            : expiredExpiryCount > 0 && expiringSoonCount > 0
              ? `만기 경과 ${expiredExpiryCount}건 · 단기 만기 ${expiringSoonCount}건 확인`
              : expiredExpiryCount > 0
                ? `만기 경과 호실 갱신 여부 확인`
                : expiringSoonCount > 0
                  ? `단기 만기 ${expiringSoonCount}건 갱신 여부 확인`
                  : /만기\s*20\d{2}/.test(String(input.rentRollSummary ?? ''))
                    ? `층별 만기 일정과 재계약 검토`
                    : `층별 임대 조건 재계약 검토`,
        body: hasEvictionLawsuitInCtx
          ? `${lawsuitFloorLbl}은 ${/연체/.test(rawLawsuitCtx) ? '월세 연체로 ' : ''}명도 소송이 진행 중이며, 인도 시점과 소송 경과는 계약 전 확인이 필요합니다.`
          : /전세(?!\s*(?:없|0|제외|미포함|아님))/.test(String(input.rentRollSummary ?? ''))
            ? `만기 시 전세보증금${jeonseDepLabel ? `(${jeonseDepLabel})` : ''} 반환 조건을 확인한 뒤 임차인과 협의해 월세 전환을 검토할 수 있습니다.`
            : expiredExpiryCount > 0 && expiringSoonCount > 0
              ? `임대차 명부상 만기 경과 ${expiredExpiryCount}건${expiredSharePct > 0 ? `(약 ${expiredSharePct}%)` : ''}과 30일 내 만기 도래 ${expiringSoonCount}건${soonSharePct > 0 ? `(약 ${soonSharePct}%)` : ''}이 있어${riskRentSharePct > 0 ? `, 합계 월세의 약 ${riskRentSharePct}%에 대해` : ''} 잔금 전 갱신·재계약 조건을 확인해야 합니다.`
              : expiredExpiryCount > 0
                ? `임대차 명부상 만기일이 지난 호실이 ${expiredExpiryCount}건 포함되어 있어 잔금 전 갱신·재계약 및 조건 변경 여부를 확인해야 합니다.`
                : expiringSoonCount > 0
                  ? `임대차 명부상 30일 내 만기 도래 호실이 ${expiringSoonCount}건 포함되어 있어 잔금 전 재계약 여부를 확인해야 합니다.`
                  : /만기\s*20\d{2}/.test(String(input.rentRollSummary ?? ''))
                    ? `확인된 층별 계약 만기 시점에 맞춰 인근 시세와 임대 조건을 대조해 재계약을 협의할 수 있습니다.`
                    : `향후 재계약 시점에 인근 임대 시세와 대조해 임대 조건 조정을 협의할 수 있습니다.`,
      },
    ];
  }

  return rawPoints.map((pt) => {
    const polishedTitle = polishImCopyWithLexiconSync(pt.title, {
      tenantPoolSource: tenantPoolObjects,
      isCompactHeadline: true,
    }).replace(/[.。]+$/u, '');
    const safeTitle = trimImHeadlineSafely(polishedTitle, 28);
    return {
      title: safeTitle,
      body: polishImCopyWithLexiconSync(pt.body, {
        tenantPoolSource: tenantPoolObjects,
        isCompactHeadline: false,
      }).slice(0, 230),
    };
  });
}
