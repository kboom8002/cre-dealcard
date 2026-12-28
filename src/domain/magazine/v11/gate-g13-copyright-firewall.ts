/**
 * @file src/domain/magazine/v11/gate-g13-copyright-firewall.ts
 * @description Gate G13 — 결정론 저작권 방화벽 하드 게이트 (V-CR-03 · V-CR-05).
 *
 * 검사 불변식:
 *  1) `G13_VERBATIM_EXPRESSION_OVERLAP`:
 *     민간 언론(`publisher_link_only`) 원문 제목·요약 스니펫과 생성된 표지·브리핑·카드 문장 간에
 *     법정 기관·위원회 고유명사를 제외한 **연속 6어절 이상** 직복제 구간이 검출되면 즉시 `BLOCK`.
 *  2) `G13_SINGLE_OUTLET_COMMERCIAL_LEAD`:
 *     공공 1차 원천(`gov_notice_fact` · `public_stat_open` · 공식 도메인) 없이
 *     단일 민간 매체(`distinctCommercialPublishers < 2`) 또는 단일사 `[단독]` 원천만으로 본문 카드가 편성되면 즉시 `BLOCK`.
 */

import {
  classifyNewsLicenseKind,
  findVerbatimCopyOverlap,
  isPublicRecordOrResearchEventFact,
} from "../fact-atoms";
import { isAllowedFullBodyFetchUrl } from "./article-fact-enricher";
import type {
  DraftV115,
  FactPackV11,
  FactV11,
  GateEvaluationReport,
  GateFinding,
  GateSeverity,
} from "./types";

export interface RawPublisherSnippetForG13 {
  source?: string;
  licenseKind?: string;
  text: string;
}

export interface EvaluateGateG13Options {
  rawPublisherSnippets?: readonly RawPublisherSnippetForG13[];
  /** 기본값 true — 합성 픽스처 단위 테스트에서만 선택적으로 false 지정 가능 */
  enforceMultiOutletLead?: boolean;
  minConsecutiveTokens?: number;
}

const INSTITUTIONAL_PROPER_NOUN_STRIP_RE =
  /서울특별시\s*도시[·ㆍ\s]*건축공동위원회|서울시\s*도시[·ㆍ\s]*건축공동위원회|국토교통부\s*실거래가\s*공개시스템|한국부동산원\s*상업용부동산\s*임대동향조사|한국은행\s*경제통계시스템|금융감독원\s*전자공시시스템|종합부동산세\s*정기분/g;

const EXCLUSIVE_SCOOP_RE = /^\s*\[?\s*(?:단독|르포|심층|기획|탐사)\s*\]/;

function stripInstitutionalProperNouns(text: string): string {
  return String(text ?? "")
    .replace(INSTITUTIONAL_PROPER_NOUN_STRIP_RE, " ")
    .replace(/\s+/g, " ")
    .trim();
}

function isPureJournalismCardFact(f: FactV11): boolean {
  const asset = String(f.asset ?? "");
  if (
    f.structure === "macro" ||
    asset.startsWith("regional_anchor_") ||
    asset.startsWith("story_atom_") ||
    f.id.startsWith("fact-tx-") ||
    f.id.startsWith("fact-hyd-") ||
    /^ev-(?:tx-|anchor-|story-|hyd-)/.test(f.eventId)
  ) {
    return false;
  }
  return true;
}

function worstSeverity(findings: readonly GateFinding[]): GateSeverity {
  if (findings.some((f) => f.severity === "BLOCK")) return "BLOCK";
  if (findings.some((f) => f.severity === "REVIEW")) return "REVIEW";
  return "PASS";
}

export function evaluateGateG13CopyrightFirewall(
  draft: DraftV115,
  pack: FactPackV11,
  options: EvaluateGateG13Options = {},
): GateEvaluationReport {
  const findings: GateFinding[] = [];
  const cardStatuses: Record<string, GateSeverity> = {};
  const minTokens = Math.max(4, options.minConsecutiveTokens ?? 6);
  const enforceMulti = options.enforceMultiOutletLead ?? true;

  const sourceMap = new Map(pack.sources.map((s) => [s.id, s]));
  const factMap = new Map(pack.facts.map((f) => [f.id, f]));

  const commercialSnippets = (options.rawPublisherSnippets ?? [])
    .filter((s) => (s.licenseKind ?? "publisher_link_only") === "publisher_link_only")
    .map((s) => ({
      source: s.source ?? "언론 보도",
      cleaned: stripInstitutionalProperNouns(s.text),
    }))
    .filter((s) => s.cleaned.length >= 20);

  const checkBlockOverlap = (text: string, location: string, cardId?: string) => {
    const cleanGen = stripInstitutionalProperNouns(text);
    if (cleanGen.length < 18) return;
    for (const snip of commercialSnippets) {
      const hit = findVerbatimCopyOverlap(snip.cleaned, cleanGen, minTokens);
      if (hit) {
        findings.push({
          gate: "G13",
          severity: "BLOCK",
          code: "G13_VERBATIM_EXPRESSION_OVERLAP",
          message: `민간 언론(${snip.source}) 원문과 연속 ${minTokens}어절 이상 동일한 표현("${hit}")이 검출되었습니다. 비문장 사실과 크리딜 1차 원장 수치를 결합해 독자 문장으로 재작성하십시오.`,
          location,
        });
        if (cardId) cardStatuses[cardId] = "BLOCK";
        return;
      }
    }
  };

  if (commercialSnippets.length > 0) {
    checkBlockOverlap(draft.cover.title.text, "cover.title");
    checkBlockOverlap(draft.cover.lead.text, "cover.lead");
    draft.briefing.forEach((b, idx) => checkBlockOverlap(b.text, `briefing[${idx}]`));
  }

  for (const card of draft.cards) {
    if (!cardStatuses[card.id]) cardStatuses[card.id] = "PASS";
    if (commercialSnippets.length > 0) {
      checkBlockOverlap(card.headline.text, `${card.id}.headline`, card.id);
      checkBlockOverlap(card.zoneA.text, `${card.id}.zoneA`, card.id);
      checkBlockOverlap(card.zoneB.text, `${card.id}.zoneB`, card.id);
    }

    if (!enforceMulti) continue;

    const leadFact =
      factMap.get(card.leadFactId) ??
      pack.facts.find((f) => f.eventId === card.eventId);
    if (!leadFact || !isPureJournalismCardFact(leadFact)) continue;

    const linkedSources = leadFact.sourceIds
      .map((sid) => sourceMap.get(sid))
      .filter((s): s is NonNullable<typeof s> => Boolean(s));

    const hasOfficialBacking = linkedSources.some((s) => {
      if (s.rights === "licensed") return true;
      if (isAllowedFullBodyFetchUrl(s.url)) return true;
      const lk = classifyNewsLicenseKind({
        source: s.publisher,
        url: s.url,
        title: s.locator,
      });
      if (lk === "gov_notice_fact" || lk === "public_stat_open" || lk === "publisher_contracted") {
        return true;
      }
      return isPublicRecordOrResearchEventFact({
        source: s.publisher,
        url: s.url,
        title: s.locator,
        summary: leadFact.metric,
      });
    });

    if (hasOfficialBacking) continue;

    const commercialPubs = new Set<string>();
    for (const s of linkedSources) {
      if (s.publisher) commercialPubs.add(s.publisher.trim());
    }
    for (const ref of card.sourceRefs ?? []) {
      const lk = classifyNewsLicenseKind({
        source: ref.publisher,
        url: ref.url,
        title: ref.title,
      });
      if (lk === "publisher_link_only" && ref.publisher) {
        commercialPubs.add(ref.publisher.trim());
      }
    }

    const isExclusiveSingle = linkedSources.some((s) => EXCLUSIVE_SCOOP_RE.test(s.locator));
    if (commercialPubs.size < 2 || (isExclusiveSingle && commercialPubs.size < 3)) {
      findings.push({
        gate: "G13",
        severity: "BLOCK",
        code: "G13_SINGLE_OUTLET_COMMERCIAL_LEAD",
        message: `단일 민간 매체(${Array.from(commercialPubs).join(", ") || "1곳"}) 또는 단독 보도 기사는 본문 카드로 재서술할 수 없습니다(2개 이상 매체 교차 보도 또는 1차 공시 원천 필수).`,
        location: `${card.id}.sourceRefs`,
        factIds: [leadFact.id],
      });
      cardStatuses[card.id] = "BLOCK";
    }
  }

  return {
    status: worstSeverity(findings),
    blockCount: findings.filter((f) => f.severity === "BLOCK").length,
    reviewCount: findings.filter((f) => f.severity === "REVIEW").length,
    findings,
    cardStatuses,
  };
}
