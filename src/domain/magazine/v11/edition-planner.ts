/**
 * @file src/domain/magazine/v11/edition-planner.ts
 * @description 8개 권역 공동 편성기 (`EditionPlanner` / `allocate8Regions`)
 *              (3-LLM 화이트박스 감사 3/3 합의 UP-05: 권역 간 거시 기사 단작화 방지 & 희소 권역 우선 배정).
 *
 * 핵심 제약식:
 *  1) 최근 발송/검증된 사건(`recentSentEventIds`)은 하드 제외한다(재합류 금지).
 *  2) 세부 권역(`gbd..bundang`)에 권역 고유 후보(권역 뉴스·1차 공시/심의·StoryAtomV12)가 1건 이상 있으면
 *     Slot 0(표지/1번 카드)은 반드시 권역 고유 사건만 배정한다.
 *  3) 전국 공통 사건(`region === 'all'`)은 8개 권역 전체에서 당일 최대 `maxRegionsPerNationalEvent`(기본 2개) 권역까지만 노출되고,
 *     표지 리드(Slot 0)는 최대 1개 권역(`seoul_all` 우선)에서만 허용하며, 한 호 안에서 전국 거시 카드는 최대 1장으로 제한한다.
 *  4) 매 슬롯 라운드(`k = 0..K-1`)마다 유효 후보 수가 가장 적은 희소 권역부터 라운드로빈으로 배정하며,
 *     동점은 `eventId` ASCII 오름차순으로 결정해 입력 순서와 무관한 100% 결정론을 보장한다.
 */

import { classifyRegionSovereignty, extractHomeRegionFragments } from "@/domain/editorial";
import { CANONICAL_METRO_REGIONS, type CanonicalCreRegionKey } from "@/domain/market/region-keys";
import { normalizeV11RegionKey } from "./fact-pack-builder";
import type { RankedTopicSelection } from "./topic-ranker";

export type RankedCandidateItem = RankedTopicSelection["selected"][number];

export interface GlobalExposureState {
  regionsUsed: Set<string>;
  leadRegionsUsed: Set<string>;
}

export interface Allocate8RegionsOptions {
  cadence: "daily" | "weekly" | "monthly";
  candidatesByRegion: Readonly<Record<string, readonly RankedCandidateItem[]>>;
  recentUsedByRegion?: Readonly<Record<string, ReadonlySet<string>>>;
  maxRegionsPerNationalEvent?: number;
}

function isNonStoryLedgerFact(fact: RankedCandidateItem["leadFact"]): boolean {
  const asset = String(fact.asset ?? "");
  return (
    asset.startsWith("regional_anchor_") ||
    asset === "story_atom_tx_core" ||
    fact.id.startsWith("fact-tx-") ||
    /^ev-(?:tx-|anchor-|story-tx-)/.test(fact.eventId)
  );
}

function isAnchorAsset(asset: string | undefined): boolean {
  return String(asset ?? "").startsWith("regional_anchor_");
}

function isStoryAtomAsset(asset: string | undefined): boolean {
  return String(asset ?? "").startsWith("story_atom_");
}

function isProvincialFact(region: string | undefined): boolean {
  return normalizeV11RegionKey(region) === "provincial";
}

function hasStandaloneHomeQuantFact(cand: RankedCandidateItem, regionKey: string): boolean {
  const targetNorm = normalizeV11RegionKey(regionKey);
  if (targetNorm === "all" || targetNorm === "other") return true;
  const fullText = `${cand.leadFact.place ?? ""} ${cand.leadFact.metric ?? ""}`;
  const firstLine = fullText.split("\n")[0] ?? "";
  // '서울·분당 오피스 매물 15.9조' 같은 광역 합산 기사는 본권역 단독 수치 문장이 있을 때만 home 1면 자격 부여 (R6 K4)
  if (/(?:서울\s*[·ㆍ,]\s*분당|수도권|전국|\d+대\s*(?:권역|상권))/.test(firstLine)) {
    const homeFrag = extractHomeRegionFragments(targetNorm, fullText, 500);
    return /\d+(?:[.,]\d+)?\s*(?:조|억|만|%|%p|평|㎡|건|층)/.test(homeFrag);
  }
  return true;
}

function classifyCandidateSovereignty(cand: RankedCandidateItem, regionKey: string) {
  const base = classifyRegionSovereignty({
    targetRegionKey: regionKey,
    factRegionKey: cand.leadFact.region,
    text: `${cand.leadFact.place ?? ""} ${cand.leadFact.metric ?? ""}`,
  });
  if (base.status === "home" && !hasStandaloneHomeQuantFact(cand, regionKey)) {
    return { ...base, status: "national" as const, weight: 0.5 };
  }
  return base;
}

function isHomeSovereignCandidate(cand: RankedCandidateItem, regionKey: string): boolean {
  const targetNorm = normalizeV11RegionKey(regionKey);
  if (targetNorm === "all") {
    return !isNonStoryLedgerFact(cand.leadFact) && !isProvincialFact(cand.leadFact.region);
  }
  if (isNonStoryLedgerFact(cand.leadFact)) return false;
  // R6 K8: R-ONE 분기 공실 격차 아톰은 실제 언론 기사가 없을 때만 예외 사용하므로 본권역 언론 기사를 밀어내지 못하게 함
  if (isStoryAtomAsset(cand.leadFact.asset)) {
    return false;
  }
  const sov = classifyCandidateSovereignty(cand, regionKey);
  return sov.status === "home";
}

function isDirectLocalCandidate(cand: RankedCandidateItem, regionKey: string): boolean {
  const targetNorm = normalizeV11RegionKey(regionKey);
  if (targetNorm === "all") {
    return !isAnchorAsset(cand.leadFact.asset) && !isProvincialFact(cand.leadFact.region);
  }
  const factNorm = normalizeV11RegionKey(cand.leadFact.region);
  return factNorm === targetNorm && !isAnchorAsset(cand.leadFact.asset);
}

function isMacroOrFinanceNational(cand: RankedCandidateItem): boolean {
  const factNorm = normalizeV11RegionKey(cand.leadFact.region);
  return (
    factNorm === "all" &&
    (cand.channel === "economy_finance" ||
      cand.channel === "tax_wealth" ||
      cand.leadFact.asset === "regional_anchor_finance")
  );
}

/**
 * 8개 권역(또는 부분 권역 집합)의 후보 풀을 받아 교차 노출 원장(`exposureLedger`) 하에서 공동 편성한다.
 */
export function allocateEditionsAcrossRegions(
  options: Allocate8RegionsOptions,
): {
  planByRegion: Record<string, RankedCandidateItem[]>;
  exposureLedger: Map<string, GlobalExposureState>;
} {
  const maxSlots = options.cadence === "daily" ? 3 : 4;
  const maxNationalExposure = options.maxRegionsPerNationalEvent ?? 2;
  const regionKeys = Object.keys(options.candidatesByRegion).sort((a, b) => {
    // seoul_all은 전국/서울 종합판이므로 세부 7개 권역이 고유 로컬 기사를 먼저 확보한 뒤 배정하거나 전국 리드를 자연스럽게 수용
    const idxA = CANONICAL_METRO_REGIONS.indexOf(a as CanonicalCreRegionKey);
    const idxB = CANONICAL_METRO_REGIONS.indexOf(b as CanonicalCreRegionKey);
    return (idxA >= 0 ? idxA : 99) - (idxB >= 0 ? idxB : 99) || a.localeCompare(b);
  });

  const planByRegion: Record<string, RankedCandidateItem[]> = {};
  for (const rk of regionKeys) planByRegion[rk] = [];

  const exposureLedger = new Map<string, GlobalExposureState>();
  const getUse = (eventId: string): GlobalExposureState =>
    exposureLedger.get(eventId) ?? { regionsUsed: new Set(), leadRegionsUsed: new Set() };

  const computeChoicesForSlot = (rk: string, slotIdx: number): Array<{ cand: RankedCandidateItem; adjScore: number }> => {
    const currentCards = planByRegion[rk]!;
    if (currentCards.length !== slotIdx) return [];

    const targetNorm = normalizeV11RegionKey(rk);
    const recentSet = options.recentUsedByRegion?.[rk] ?? new Set<string>();
    const rawPool = options.candidatesByRegion[rk] ?? [];

    const eligiblePool = rawPool.filter((c) => {
      if (isNonStoryLedgerFact(c.leadFact)) return false;
      if (recentSet.has(c.eventId)) return false;
      if (currentCards.some((x) => x.eventId === c.eventId)) return false;
      if (targetNorm !== "other" && isProvincialFact(c.leadFact.region)) return false;
      const factNorm = normalizeV11RegionKey(c.leadFact.region);
      if (targetNorm !== "all" && factNorm !== "all" && factNorm !== targetNorm) {
        return false;
      }
      // R6 K9: 세부 권역 호에서 본권역·인접권역·전국 공통이 아닌 비인접 타 권역 기사('강남 호의 명동 기사') 배정 금지
      if (targetNorm !== "all" && targetNorm !== "other" && !isStoryAtomAsset(c.leadFact.asset)) {
        const sov = classifyCandidateSovereignty(c, rk);
        if (sov.status === "other") return false;
      }
      return true;
    });

    const hasRealJournalismStory = eligiblePool.some((c) => !isStoryAtomAsset(c.leadFact.asset));

    const hasHomeLeadOption =
      targetNorm !== "all" &&
      eligiblePool.some((c) => isHomeSovereignCandidate(c, rk));
    const hasLocalLeadOption =
      targetNorm !== "all" &&
      eligiblePool.some((c) => isDirectLocalCandidate(c, rk));

    const maxAnchorsAllowed = options.cadence === "monthly" ? 1 : 1;
    const currentAnchorCount = currentCards.filter((x) => isAnchorAsset(x.leadFact.asset)).length;
    const currentMacroNationalCount = currentCards.filter((x) => isMacroOrFinanceNational(x)).length;
    const currentAdjacentCount = currentCards.filter(
      (x) => !isAnchorAsset(x.leadFact.asset) && !isHomeSovereignCandidate(x, rk) && isDirectLocalCandidate(x, rk),
    ).length;

    const scored: Array<{ cand: RankedCandidateItem; adjScore: number }> = [];
    for (const c of eligiblePool) {
      const isHome = isHomeSovereignCandidate(c, rk);
      const isLocal = isDirectLocalCandidate(c, rk);
      const isAdjacentLocal = isLocal && !isHome;
      const isAnchor = isAnchorAsset(c.leadFact.asset);
      const isStoryAtom = isStoryAtomAsset(c.leadFact.asset);
      const isNational = normalizeV11RegionKey(c.leadFact.region) === "all";
      const use = getUse(c.eventId);

      // 제약 1 (R6 K6~K8): 비기사 원장 행은 진입 불가, R-ONE 분기 공실 격차 아톰은 적격 언론 기사가 0건인 비상시에만 1장 허용
      if (isAnchor) continue;
      if (isStoryAtom && (hasRealJournalismStory || currentCards.length >= 1)) continue;

      // 제약 2 (3/3 권역 주권): 본권역(home: 마포구/분당구 등) 후보가 존재하면 Slot 0은 반드시 본권역 후보만 허용(인접 용산구·수서동 1면 침범 차단)
      if (slotIdx === 0 && hasHomeLeadOption && !isHome) {
        continue;
      }
      if (slotIdx === 0 && !hasHomeLeadOption && hasLocalLeadOption && !isLocal) {
        continue;
      }
      // 인접 권역(adjacent) 카드는 한 호 안에서 최대 1장까지만 허용
      if (isAdjacentLocal && currentAdjacentCount >= 1) {
        continue;
      }

      // 제약 3: 전국 공통 사건 노출 상한 (최대 N개 권역, Slot 0 리드는 최대 1개 권역, 호당 거시 카드 최대 1장)
      if (isNational && !isAnchor) {
        if (use.regionsUsed.size >= maxNationalExposure) continue;
        if (slotIdx === 0 && use.leadRegionsUsed.size >= 1) continue;
        if (isMacroOrFinanceNational(c) && currentMacroNationalCount >= 1) continue;
      }

      // 제약 4: 한 호 내 동일 채널 최대 2장
      const sameChannelCount = currentCards.filter((x) => x.channel === c.channel).length;
      if (sameChannelCount >= 2) continue;

      // 점수 보정: 본권역(home) 뉴스(+20) > 본권역 StoryAtom(+15) > 인접(adjacent) 뉴스(+5), 기노출 권역당 -14점 감점, 동일 채널 -10점
      const localityBonus = isHome ? (isStoryAtom ? 15 : 20) : isAdjacentLocal ? 5 : 0;
      const crossRegionPenalty = 14 * use.regionsUsed.size;
      const channelPenalty = sameChannelCount > 0 ? 10 : 0;
      const adjScore = Math.round((c.score + localityBonus - crossRegionPenalty - channelPenalty) * 10) / 10;

      scored.push({ cand: c, adjScore });
    }

    scored.sort((a, b) => b.adjScore - a.adjScore || a.cand.eventId.localeCompare(b.cand.eventId));
    return scored;
  };

  for (let slot = 0; slot < maxSlots; slot += 1) {
    // 희소 권역 우선(유효 선택지가 적은 세부 권역부터 배정, seoul_all은 마지막에 배정해 세부 권역의 전국 쿼터를 뺏지 않음)
    const roundOrder = [...regionKeys].sort((a, b) => {
      if (a === "seoul_all" && b !== "seoul_all") return 1;
      if (b === "seoul_all" && a !== "seoul_all") return -1;
      const ca = computeChoicesForSlot(a, slot).length;
      const cb = computeChoicesForSlot(b, slot).length;
      return ca - cb || a.localeCompare(b);
    });

    for (const rk of roundOrder) {
      const choices = computeChoicesForSlot(rk, slot);
      const winner = choices[0]?.cand;
      if (!winner) continue;
      planByRegion[rk]!.push(winner);
      const u = getUse(winner.eventId);
      u.regionsUsed.add(rk);
      if (slot === 0) u.leadRegionsUsed.add(rk);
      exposureLedger.set(winner.eventId, u);
    }
  }

  // 헌법 §6 희소 권역 0건 구제: 로컬/정규 슬롯이 모두 비어 0장이 된 권역에만 검증된 전국 CRE 기사 1건으로 보충
  for (const rk of regionKeys) {
    if (planByRegion[rk]!.length > 0) continue;
    const targetNorm = normalizeV11RegionKey(rk);
    const rawPool = options.candidatesByRegion[rk] ?? [];
    const rescuePool = rawPool
      .filter((c) => {
        if (isNonStoryLedgerFact(c.leadFact)) return false;
        if (isStoryAtomAsset(c.leadFact.asset)) return false;
        if (targetNorm !== "other" && isProvincialFact(c.leadFact.region)) return false;
        const factNorm = normalizeV11RegionKey(c.leadFact.region);
        return factNorm === "all" || factNorm === targetNorm;
      })
      .sort((a, b) => {
        const ua = getUse(a.eventId).regionsUsed.size;
        const ub = getUse(b.eventId).regionsUsed.size;
        return ua - ub || b.score - a.score || a.eventId.localeCompare(b.eventId);
      });
    const rescueWinner = rescuePool[0];
    if (!rescueWinner) continue;
    planByRegion[rk]!.push(rescueWinner);
    const u = getUse(rescueWinner.eventId);
    u.regionsUsed.add(rk);
    u.leadRegionsUsed.add(rk);
    exposureLedger.set(rescueWinner.eventId, u);
  }

  return { planByRegion, exposureLedger };
}
