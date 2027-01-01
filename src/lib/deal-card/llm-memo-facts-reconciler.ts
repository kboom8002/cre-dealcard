/**
 * @file llm-memo-facts-reconciler.ts
 * @description Client-safe types & pure deterministic reconciler for T1 LLM memo facts.
 * Zero `@/ai/*` or Node built-in imports so Client Components can import safely under Turbopack.
 */
import type { Card4Data } from './card4-schema';
import { resolveCard4AreaLabel } from './card4-schema';
import { formatBandedDeposit, formatBandedMonthlyRent } from './memo-pairing';
import { repairDealCardLine } from './copy-limits';

export interface LlmMemoVacancy {
  floor: string;
  scope: 'full_floor' | 'partial_floor' | 'all_floors' | 'unconfirmed';
}

export interface LlmMemoRentFree {
  months: number;
  recurrence: 'annual' | 'first_year' | 'one_time' | 'unspecified';
  scope: 'all' | 'partial' | 'unspecified';
  stage?: 'contracted' | 'proposed';
  endDateText: string | null;
}

export interface LlmMemoConstraints {
  evictionUnagreed: boolean;
  demolitionPlanned: boolean;
  demolitionUnconfirmed: boolean;
  buyerEvictionBurden: boolean;
  tenantSuccessionNote: string | null;
  handoverNote: string | null;
}

export interface LlmMemoStation {
  name: string;
  minutes: number;
  hasExplicitWalkWord: boolean;
}

export interface LlmMemoStructuredFacts {
  posture: 'income' | 'owner_occupied' | 'value_add' | null;
  use: string | null;
  askingPriceManwon: number | null;
  landAreaSqm: number | null;
  landAreaPyeong: number | null;
  gfaSqm: number | null;
  gfaPyeong: number | null;
  explicitTotalDepositManwon: number | null;
  explicitTotalMonthlyRentManwon: number | null;
  currentMonthlyRentManwon: number | null;
  hasJeonse: boolean;
  rentFree: LlmMemoRentFree | null;
  vacancies: LlmMemoVacancy[];
  constraints: LlmMemoConstraints;
  station: LlmMemoStation | null;
}

const SQM_PER_PYEONG = 3.305785;

/**
 * Pure deterministic reconciler: applies validated LLM structured facts onto regex-parsed `Card4Data`
 * with fail-closed grounding guards (never trusts hallucinated numbers or dev->income downgrades).
 */
export function applyLlmMemoFactsToDealCard(params: {
  slotMapped: Card4Data;
  llmFacts?: LlmMemoStructuredFacts | null;
  rawMemoText: string;
}): Card4Data {
  const { slotMapped, llmFacts, rawMemoText } = params;
  if (!llmFacts) return slotMapped;

  const memo = String(rawMemoText || '');
  const hasDigits = /\d/.test(memo);
  const next: Card4Data = {
    ...slotMapped,
    points: [slotMapped.points[0], slotMapped.points[1], slotMapped.points[2]],
  };

  // 1) Posture & Use: protect dev/demolition sites from being labeled "사옥용" or "임대형 빌딩"
  // Guard against "신축 3년차" / "신축 빌딩" false positives by requiring dev/demolition site cues.
  const hasExplicitDevSiteCue =
    /(?:신축[·\s/]*개발|신축\s*(?:용\s*)?부지|철거\s*(?:후|예정|전제|미확정)|재건축\s*부지|개발\s*(?:용|부지)|나대지|합필\s*신축)/.test(
      memo,
    );
  const isDevSiteMemo =
    (llmFacts.posture === 'value_add' || slotMapped.posture === 'value_add') &&
    (llmFacts.constraints.demolitionPlanned ||
      llmFacts.constraints.demolitionUnconfirmed ||
      hasExplicitDevSiteCue);
  if (isDevSiteMemo) {
    next.posture = 'value_add';
    next.use = '신축·개발 부지';
  } else if (llmFacts.posture === 'owner_occupied' && slotMapped.posture !== 'value_add') {
    next.posture = 'owner_occupied';
  } else if (
    llmFacts.use &&
    llmFacts.use.trim().length >= 2 &&
    !(llmFacts.use.includes('메디컬') && !/메디컬\s*빌딩|의원.*과반/.test(memo))
  ) {
    next.use = llmFacts.use.trim();
  }

  // 2) Land / GFA areas (fail-closed: memo must contain area cue + digits; never match "평균 3년")
  const hasAreaCue = hasDigits && /(?:대지|연면적|\d\s*(?:평|㎡|m²|m2))/i.test(memo);
  if (hasAreaCue) {
    const preserveBandPrecision = (rawPy: number): number => {
      // Never pre-round 99.96평 up to 100.0평 across a 10/50/100평 band edge!
      const floored10 = Math.floor(rawPy / 10) * 10;
      const rounded2 = Math.round(rawPy * 100) / 100;
      if (rawPy < floored10 + 10 && rounded2 >= floored10 + 10) {
        return floored10 + 9.99;
      }
      return rounded2;
    };
    const landPy =
      llmFacts.landAreaPyeong && llmFacts.landAreaPyeong > 0
        ? preserveBandPrecision(llmFacts.landAreaPyeong)
        : llmFacts.landAreaSqm && llmFacts.landAreaSqm > 0
          ? preserveBandPrecision(llmFacts.landAreaSqm / SQM_PER_PYEONG)
          : null;
    const gfaPy =
      llmFacts.gfaPyeong && llmFacts.gfaPyeong > 0
        ? preserveBandPrecision(llmFacts.gfaPyeong)
        : llmFacts.gfaSqm && llmFacts.gfaSqm > 0
          ? preserveBandPrecision(llmFacts.gfaSqm / SQM_PER_PYEONG)
          : null;

    let areaChanged = next.posture !== slotMapped.posture;
    if (landPy && (!next.landAreaPyung || next.landAreaPyung <= 0)) {
      next.landAreaPyung = landPy;
      areaChanged = true;
    }
    if (gfaPy && (!next.gfaPyung || next.gfaPyung <= 0)) {
      next.gfaPyung = gfaPy;
      areaChanged = true;
    }
    if (next.posture === 'value_add' && next.landAreaPyung && next.landAreaPyung > 0) {
      next.area = resolveCard4AreaLabel({
        posture: 'value_add',
        landAreaPyung: next.landAreaPyung,
        gfaPyung: next.gfaPyung,
      });
    } else if (next.gfaPyung && next.gfaPyung > 0 && (!next.area || areaChanged)) {
      next.area = resolveCard4AreaLabel({
        posture: next.posture,
        landAreaPyung: next.landAreaPyung,
        gfaPyung: next.gfaPyung,
      });
    }
  }

  // 3) Points grounding reconciliation
  const pts: [string, string, string] = [next.points[0], next.points[1], next.points[2]];

  if (
    hasDigits &&
    llmFacts.explicitTotalDepositManwon &&
    llmFacts.explicitTotalDepositManwon > 0 &&
    /(?:(?:총|합계|합산)\s*[:：]?\s*(?:임대\s*)?보증금|보증금\s*(?:총액|총합|합계|합산|총|합(?=\s*[:：\d약(])))/.test(
      memo,
    )
  ) {
    const depBand = formatBandedDeposit(llmFacts.explicitTotalDepositManwon);
    if (depBand) {
      const idx = pts.findIndex((p) => /보증금/.test(p));
      if (idx >= 0) {
        pts[idx] = pts[idx].replace(
          /보증금\s*(?:1억\s*미만|\d[\d,]*\s*억(?:\s*[\d,]+\s*(?:천\s*만?|만))?(?:\s*원)?(?:\s*대)?)/,
          `보증금 ${depBand}`,
        );
      }
    }
  }

  if (llmFacts.rentFree && llmFacts.rentFree.months > 0) {
    const m = Number.isInteger(llmFacts.rentFree.months)
      ? llmFacts.rentFree.months
      : Number(llmFacts.rentFree.months.toFixed(1));
    const isProposedRf =
      llmFacts.rentFree.stage === 'proposed' ||
      (/신규\s*임차\s*시[^\n,.]{0,24}(?:렌트\s*프리|무상\s*임대)[^\n,.]{0,16}협의/.test(memo) &&
        !/계약[^\n,.]{0,16}(?:렌트\s*프리|무상\s*임대)|(?:매년|첫해|연)\s*\d/.test(memo));
    const prefix =
      llmFacts.rentFree.recurrence === 'annual'
        ? `매년 ${m}개월`
        : llmFacts.rentFree.recurrence === 'first_year'
          ? `첫해 ${m}개월`
          : `${m}개월`;
    const scopePrefix = llmFacts.rentFree.scope === 'partial' && !isProposedRf ? '일부 ' : '';
    const rfLabel = isProposedRf
      ? `신규 임차 시 렌트프리 ${m}개월 협의`
      : `${scopePrefix}렌트프리 ${prefix}`;
    const idx = pts.findIndex((p) => /렌트프리|무상임대/.test(p));
    if (idx >= 0) {
      pts[idx] = repairDealCardLine(
        pts[idx].replace(
          /(?:일부\s*)?(?:렌트프리|무상임대)(?:\s*(?:매년|첫해|입주\s*첫해|연))?(?:\s*\d+\s*개월)?/,
          rfLabel,
        ),
      );
    } else {
      const dupVacIdx =
        pts.filter((p) => /공실/.test(p)).length >= 2
          ? pts.findIndex((p, i) => i > 0 && /추가\s*임대|수익\s*개선|공실/.test(p))
          : -1;
      const fallbackIdx =
        dupVacIdx >= 0
          ? dupVacIdx
          : pts.findIndex((p) => !/보증금|전세|월세|명도|철거/.test(p));
      pts[fallbackIdx >= 0 ? fallbackIdx : 2] = repairDealCardLine(
        llmFacts.currentMonthlyRentManwon === 0
          ? `현재 월세 무상(${rfLabel})`
          : rfLabel,
      );
    }
  }

  if (llmFacts.vacancies.length > 0) {
    const hasAnyPartial = llmFacts.vacancies.some((v) => v.scope === 'partial_floor');
    const hasFullFloor = llmFacts.vacancies.some((v) => v.scope === 'full_floor');
    if (hasFullFloor && !hasAnyPartial && !/(?:일부|절반|부분|후면|전면)/.test(memo)) {
      for (let i = 0; i < 3; i++) {
        pts[i] = pts[i].replace(/일부\s*공실/g, '공실');
      }
    }
  }

  const needsDemolition =
    llmFacts.constraints.demolitionPlanned || llmFacts.constraints.demolitionUnconfirmed;
  if (needsDemolition && !pts.some((p) => /철거/.test(p))) {
    const demoText = llmFacts.constraints.demolitionUnconfirmed
      ? '명도·철거 일정 미확정'
      : '기존 건물 철거 예정';
    const replaceIdx = pts.findIndex((p) => !/보증금|월세|전세|공실/.test(p));
    pts[replaceIdx >= 0 ? replaceIdx : 0] = repairDealCardLine(demoText);
  }
  if (llmFacts.constraints.evictionUnagreed && !pts.some((p) => /명도/.test(p))) {
    const evictText = '전층 명도 미합의·입주 협의';
    const replaceIdx = pts.findIndex((p) => !/보증금|월세|철거|공실/.test(p));
    pts[replaceIdx >= 0 ? replaceIdx : 1] = repairDealCardLine(evictText);
  }

  if (
    next.posture === 'income' &&
    hasDigits &&
    llmFacts.explicitTotalMonthlyRentManwon &&
    llmFacts.explicitTotalMonthlyRentManwon > 0 &&
    !pts.some((p) => /월세|월\s*임대료/.test(p))
  ) {
    const effectiveRent =
      llmFacts.currentMonthlyRentManwon && llmFacts.currentMonthlyRentManwon > 0
        ? llmFacts.currentMonthlyRentManwon
        : llmFacts.explicitTotalMonthlyRentManwon;
    const rentBand = formatBandedMonthlyRent(effectiveRent);
    if (rentBand) {
      const label =
        llmFacts.currentMonthlyRentManwon && llmFacts.currentMonthlyRentManwon > 0
          ? `현재 월세 ${rentBand}`
          : `계약 월세 ${rentBand}`;
      const replaceIdx = pts.findIndex((p) => /임차\s*구성|임차\s*기반|업종|배후/.test(p));
      if (replaceIdx >= 0) {
        pts[replaceIdx] = repairDealCardLine(label);
      }
    }
  }

  if (
    llmFacts.station &&
    !llmFacts.station.hasExplicitWalkWord &&
    !/도보/.test(memo)
  ) {
    const stName = llmFacts.station.name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const badWalkRe = new RegExp(`(${stName})\\s*도보\\s*(${llmFacts.station.minutes}\\s*분)`, 'g');
    if (next.headline) {
      next.headline = next.headline.replace(badWalkRe, '$1 $2');
    }
    for (let i = 0; i < 3; i++) {
      pts[i] = pts[i].replace(badWalkRe, '$1 $2');
    }
  }

  next.points = pts;
  return next;
}
