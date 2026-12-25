/**
 * @file src/domain/magazine/v11/gate-g12-temporal-locality.ts
 * @description Gate G12 — 시점 경계 · 금리 기준월 선후 · 거짓 권역 포장 · 심의 단계 과장 차단 게이트
 *              (3-LLM 화이트박스 감사 3/3 합의 UP-04/UP-10).
 */

import {
  CANONICAL_SUB_REGIONS_7,
  normalizeToExtendedRegionScope,
} from "@/domain/market/region-keys";
import { getRegionEntityPattern } from "./fact-pack-builder";
import type { DraftV115, FactPackV11, GateEvaluationReport, GateFinding, GateSeverity } from "./types";

function worstSeverity(findings: readonly GateFinding[]): GateSeverity {
  if (findings.some((f) => f.severity === "BLOCK")) return "BLOCK";
  if (findings.some((f) => f.severity === "REVIEW")) return "REVIEW";
  return "PASS";
}

function extractYmComparable(raw: string | undefined | null): string | null {
  const m = String(raw ?? "").match(/(20\d{2})[-.]?(0[1-9]|1[0-2])/);
  return m ? `${m[1]}-${m[2]}` : null;
}

export function evaluateGateG12(
  draft: DraftV115,
  pack: FactPackV11,
): GateEvaluationReport {
  const findings: GateFinding[] = [];
  const cardStatuses: Record<string, GateSeverity> = {};

  const cutoffMs = Date.parse(pack.cutoff);
  const sourceById = new Map(pack.sources.map((s) => [s.id, s]));
  const factById = new Map(pack.facts.map((f) => [f.id, f]));

  // Macro vintage lookup: BOK_BASE_RATE vs BOK_CORP_LOAN_NEW
  const baseRateFact = pack.facts.find((f) => f.seriesId === "BOK_BASE_RATE");
  const corpLoanFact = pack.facts.find((f) => f.seriesId === "BOK_CORP_LOAN_NEW");
  const baseRateYm = extractYmComparable(baseRateFact?.asOf);
  const corpLoanYm = extractYmComparable(corpLoanFact?.asOf);
  const corpLoanPredatesBaseRate =
    Boolean(baseRateYm && corpLoanYm && corpLoanYm < baseRateYm);

  // 1) G12_RATE_VINTAGE_INVERSION: 10월 기업대출금리(4.55%)를 11월 기준금리 인상 '뒤/이후' 금리처럼 서술 차단
  const allProseEntries: Array<{ loc: string; text: string }> = [
    { loc: "draft.cover.title", text: draft.cover.title.text },
    { loc: "draft.cover.lead", text: draft.cover.lead.text },
    ...draft.briefing.map((b, i) => ({ loc: `draft.briefing[${i}]`, text: b.text })),
    ...draft.cards.flatMap((c) => [
      { loc: `${c.id}.headline`, text: c.headline.text },
      { loc: `${c.id}.zoneA`, text: c.zoneA.text },
    ]),
  ];

  if (corpLoanPredatesBaseRate) {
    const vintageInversionRe =
      /기준\s*금리[^.]{0,18}(?:인상|인하|올린|내린)\s*(?:뒤|이후|직후)[^.]{0,28}기업\s*(?:신규\s*)?대출\s*(?:평균\s*)?금리/;
    for (const entry of allProseEntries) {
      if (vintageInversionRe.test(entry.text)) {
        findings.push({
          gate: "G11",
          severity: "BLOCK",
          code: "G12_RATE_VINTAGE_INVERSION",
          message: `기업 신규대출 평균금리(${corpLoanYm})는 기준금리(${baseRateYm})보다 이전 달 통계이므로 '기준금리 인상 뒤 기업 신규대출 평균금리'처럼 선후를 뒤집어 서술할 수 없습니다. 각 지표의 기준월을 그대로 병기하세요.`,
          location: entry.loc,
        });
      }
    }
  }

  // 2) G12_PERIOD_BOUNDARY_LEAK & G12_STAGE_OVERCLAIM per card
  for (const card of draft.cards) {
    const cardFindings: GateFinding[] = [];
    const leadFact = factById.get(card.leadFactId);
    if (leadFact && Number.isFinite(cutoffMs)) {
      for (const sid of leadFact.sourceIds) {
        const src = sourceById.get(sid);
        if (!src) continue;
        const srcMs = Date.parse(src.publishedAt);
        if (Number.isFinite(srcMs) && srcMs > cutoffMs + 60_000) {
          cardFindings.push({
            gate: "G11",
            severity: "BLOCK",
            code: "G12_PERIOD_BOUNDARY_LEAK",
            message: `호 마감 시각(${pack.cutoff.slice(0, 10)}) 이후에 발행된 출처(${src.publishedAt.slice(0, 10)})가 리드 카드에 포함되었습니다.`,
            location: `${card.id}.leadFactId`,
          });
        }
      }
    }

    if (leadFact?.stage === "committee") {
      const cardText = `${card.headline.text} ${card.zoneA.text}`;
      if (/(?:최종\s*확정|착공\s*확정|인허가\s*완료)/.test(cardText) && !/(?:심의|가결|고시\s*전)/.test(cardText)) {
        cardFindings.push({
          gate: "G11",
          severity: "BLOCK",
          code: "G12_STAGE_OVERCLAIM",
          message: "위원회 심의(committee) 단계 안건을 최종 확정이나 인허가 완료로 과장 표기했습니다. '심의 통과(수정가결/조건부가결)' 단계임을 명시하세요.",
          location: `${card.id}.zoneA`,
        });
      }
    }

    // 3) G12_FAKE_LOCALIZED_NATIONAL: 전국 공통 기사(region='all') 카드 제목에 근거 없는 특정 자치구/권역 빌딩을 주어로 위장 차단
    const normDraftScope = normalizeToExtendedRegionScope(draft.region);
    const isSubRegionEdition = (CANONICAL_SUB_REGIONS_7 as readonly string[]).includes(normDraftScope);
    if (
      isSubRegionEdition &&
      leadFact &&
      normalizeToExtendedRegionScope(leadFact.region) === "all" &&
      !String(leadFact.asset ?? "").startsWith("regional_anchor_")
    ) {
      const regPat = getRegionEntityPattern(normDraftScope);
      const factHasRegion = regPat ? regPat.test(`${leadFact.metric} ${leadFact.place ?? ""}`) : false;
      if (!factHasRegion && regPat && regPat.test(card.headline.text)) {
        cardFindings.push({
          gate: "G11",
          severity: "BLOCK",
          code: "G12_FAKE_LOCALIZED_NATIONAL",
          message: `원문에 ${normDraftScope} 고유 사실이 없는 전국 공통 기사의 카드 제목("${card.headline.text}")에 권역 지명을 넣어 지역 단독 기사처럼 포장했습니다(헌법 §6 위반). 카드 제목에서는 전국 공통 기준임을 정직하게 표기하세요.`,
          location: `${card.id}.headline`,
        });
      }
    }

    cardStatuses[card.id] = worstSeverity(cardFindings);
    findings.push(...cardFindings);
  }

  return {
    status: worstSeverity(findings),
    blockCount: findings.filter((f) => f.severity === "BLOCK").length,
    reviewCount: findings.filter((f) => f.severity === "REVIEW").length,
    findings,
    cardStatuses,
  };
}
