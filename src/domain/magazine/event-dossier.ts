/**
 * @file src/domain/magazine/event-dossier.ts
 * @description 다중 출처 사건 단위 팩트 합성기 (`EventDossier` — S-B2).
 *
 * 단건 1:1 기사 요약 한계를 돌파하기 위해 동일 사건(`eventClusterId` 또는 제목 유사도)으로 묶인
 * 2~5개 기사의 비저작성 구조화 팩트 원자(`StructuredFactAtoms`)를 사건 단위 합집합으로 병합한다.
 *  - `confirmedMetrics`: 2개 이상 서로 다른 출처에서 교차 확인된 수치(고신뢰)
 *  - `uniqueAngles`: 각 출처가 단독으로 추가한 수치·주체·법적 단계·범위 주석
 *  - `dossierMemo`: 원문 서술 문장을 일절 복제하지 않는 저작권 100% 안전 팩트 합성 메모
 */

import {
  extractStructuredFactAtoms,
  isPublicRecordOrResearchEventFact,
  type ClusterSourceEntry,
  type FactAtomMetric,
  type NewsLicenseKind,
  type StructuredFactAtoms,
} from "./fact-atoms";
import {
  areArticlesSameEvent,
  inferPublisherFromUrl,
  type NewsPoolItem,
  type SpecificNewsChannelId,
} from "./news-channels";

export interface OutlinkHeadlineItem {
  title: string;
  publisher: string;
  publishedAtYmd: string;
  url: string;
  region?: string;
}

export type ClusterCopyrightClearanceKind =
  | "OFFICIAL_PRIMARY"
  | "MULTI_OUTLET_CONSENSUS"
  | "SINGLE_OUTLET_OUTLINK_ONLY";

export interface ClusterCopyrightClearance {
  clearance: ClusterCopyrightClearanceKind;
  cardLeadAllowed: boolean;
  reasonKo: string;
}

export interface EventDossier {
  clusterId: string;
  channel: SpecificNewsChannelId;
  representativeId: string;
  representativeTitle: string;
  representativeUrl: string;
  publishedAtIso?: string;
  regions: string[];
  sourceNames: string[];
  clusterSources: ClusterSourceEntry[];
  sourceCount: number;
  hasOfficialSource: boolean;
  hasPublicRecordOrResearchFact?: boolean;
  isExclusiveScoop: boolean;
  licenseKind: NewsLicenseKind;
  confirmedMetrics: string[];
  allMetrics: string[];
  allMetricAtoms: FactAtomMetric[];
  entities: string[];
  periodRefs: string[];
  legalStage?: string;
  scopeNotes: string[];
  roleBindings: string[];
  uniqueAngles: string[];
  dossierMemo: string;
}

const EXCLUSIVE_SCOOP_TITLE_RE = /^\s*\[?\s*(?:단독|르포|심층|기획|탐사)\s*\]/;

const GENERIC_SOURCE_RE = /^(?:네이버뉴스|구글뉴스|경제·업계\s*보도|언론\s*보도|공공·정책\s*보도|뉴스)$/;
const TIER1_ECON_DAILY_RE =
  /^(?:한국경제|매일경제|서울경제|머니투데이|조선비즈|조선일보|땅집고|아시아경제|파이낸셜뉴스|이데일리|헤럴드경제|연합뉴스|연합인포맥스|뉴시스|뉴스1|딜사이트|더벨|비즈워치|SBS\s*Biz)$/;

function normalizeMetricKey(raw: string): string {
  return String(raw ?? "")
    .replace(/\s+/g, "")
    .replace(/,/g, "")
    .replace(/%포인트/g, "%p")
    .replace(/만\s*원/g, "만원")
    .replace(/억\s*원/g, "억원")
    .replace(/조\s*원/g, "조원")
    .toLowerCase();
}

function metricAtomText(m: FactAtomMetric): string {
  const label = String(m.label ?? "").trim();
  const raw = String(m.raw ?? "")
    .replace(/(\d)\s+(조|억|만|년|개월|주간|곳|개국|차례|번|세)/g, "$1$2")
    .trim();
  return label && !raw.includes(label) ? `${label} ${raw}` : raw;
}

function resolveCleanSourceName(item: Pick<NewsPoolItem, "source" | "url">): string {
  const raw = String(item.source ?? "").trim();
  if (raw && !GENERIC_SOURCE_RE.test(raw)) return raw;
  const fromUrl = inferPublisherFromUrl(item.url);
  if (fromUrl) return fromUrl;
  return raw || "경제·업계 보도";
}

function ensureAtoms(item: NewsPoolItem): StructuredFactAtoms {
  if (item.factAtoms) return item.factAtoms;
  return extractStructuredFactAtoms({
    title: item.title,
    summary: item.summary,
    source: item.source,
    url: item.url,
    channel: item.channel,
    publishedAt: item.publishedAt,
    sourceTier: item.sourceTier,
    explicitLicenseKind: item.licenseKind,
  });
}

/**
 * 뉴스 후보 풀을 사건 단위(`EventDossier`)로 병합해 다중 출처 교차검증 팩트를 합성한다.
 */
export function synthesizeEventDossiers(pool: readonly NewsPoolItem[]): EventDossier[] {
  const groups: Array<{
    clusterId: string;
    items: NewsPoolItem[];
  }> = [];

  for (const item of pool) {
    const cid =
      typeof item.eventClusterId === "string" && item.eventClusterId.trim()
        ? item.eventClusterId.trim()
        : "";
    const found = groups.find(
      (g) =>
        (cid && g.clusterId === cid) ||
        g.items.some((prev) => areArticlesSameEvent(prev.title, item.title)),
    );
    if (found) {
      found.items.push(item);
    } else {
      groups.push({
        clusterId: cid || `evt-${groups.length + 1}`,
        items: [item],
      });
    }
  }

  return groups.map((group) => {
    const sorted = [...group.items].sort((a, b) => {
      const tierRank = (x: NewsPoolItem) =>
        x.licenseKind === "public_stat_open" || x.licenseKind === "gov_notice_fact"
          ? 4
          : x.sourceTier === "research_house"
            ? 3
            : TIER1_ECON_DAILY_RE.test(resolveCleanSourceName(x))
              ? 2
              : 1;
      const td = tierRank(b) - tierRank(a);
      if (td !== 0) return td;
      const cd = (b.completenessScore ?? 0) - (a.completenessScore ?? 0);
      if (cd !== 0) return cd;
      return (b.importance_score ?? 0) - (a.importance_score ?? 0);
    });
    const rep = sorted[0];

    const sourceNamesSet = new Set<string>();
    const clusterSourcesMap = new Map<string, ClusterSourceEntry>();
    const regionSet = new Set<string>();
    const metricSources = new Map<
      string,
      { atom: FactAtomMetric; display: string; sources: Set<string> }
    >();
    const entitySet = new Set<string>();
    const periodSet = new Set<string>();
    const scopeSet = new Set<string>();
    const roleSet = new Set<string>();
    const uniqueAngles: string[] = [];
    let legalStage: string | undefined;
    let hasOfficialSource = false;

    for (const item of sorted) {
      const srcName = resolveCleanSourceName(item);
      sourceNamesSet.add(srcName);
      if (item.url) {
        const key = `${srcName}::${item.url}`;
        if (!clusterSourcesMap.has(key)) {
          clusterSourcesMap.set(key, {
            source: srcName,
            url: item.url,
            publishedAt: item.publishedAt ?? null,
            licenseKind: item.licenseKind ?? "publisher_link_only",
          });
        }
      }
      if (Array.isArray(item.clusterSources)) {
        for (const cs of item.clusterSources) {
          const csName = resolveCleanSourceName({ source: cs.source, url: cs.url });
          if (csName && !GENERIC_SOURCE_RE.test(csName)) {
            sourceNamesSet.add(csName);
            if (cs.url) {
              const csKey = `${csName}::${cs.url}`;
              if (!clusterSourcesMap.has(csKey)) {
                clusterSourcesMap.set(csKey, {
                  source: csName,
                  url: cs.url,
                  publishedAt: cs.publishedAt ?? item.publishedAt ?? null,
                  licenseKind: cs.licenseKind ?? item.licenseKind ?? "publisher_link_only",
                });
              }
            }
          }
        }
      }
      if (Array.isArray(item.regions)) {
        for (const r of item.regions) {
          if (r && r !== "all") regionSet.add(r);
        }
      }

      const atoms = ensureAtoms(item);
      if (
        atoms.licenseKind === "public_stat_open" ||
        atoms.licenseKind === "gov_notice_fact" ||
        item.sourceTier === "official_kogl1"
      ) {
        hasOfficialSource = true;
      }
      if (!legalStage && atoms.legalStage) legalStage = atoms.legalStage;
      if (atoms.actor) entitySet.add(atoms.actor);
      if (atoms.period) periodSet.add(atoms.period);
      for (const rTok of atoms.regionTokens ?? []) {
        if (rTok) entitySet.add(rTok);
      }
      for (const s of atoms.scopeNotes ?? []) scopeSet.add(s);
      for (const rb of atoms.roleBindings ?? []) roleSet.add(rb);

      const newMetricsForThisSource: string[] = [];
      for (const m of atoms.metrics ?? []) {
        if (!m || typeof m.raw !== "string") continue;
        const key = normalizeMetricKey(m.raw);
        if (!key) continue;
        const display = metricAtomText(m);
        const entry = metricSources.get(key);
        if (entry) {
          entry.sources.add(srcName);
        } else {
          metricSources.set(key, { atom: m, display, sources: new Set([srcName]) });
          newMetricsForThisSource.push(display);
        }
      }

      if (item !== rep && newMetricsForThisSource.length > 0) {
        uniqueAngles.push(`${srcName} 추가 수치: ${newMetricsForThisSource.slice(0, 3).join(", ")}`);
      }
    }

    const confirmedMetrics: string[] = [];
    const allMetrics: string[] = [];
    const allMetricAtoms: FactAtomMetric[] = [];
    for (const { atom, display, sources } of metricSources.values()) {
      allMetrics.push(display);
      allMetricAtoms.push(atom);
      if (sources.size >= 2) confirmedMetrics.push(display);
    }

    const sourceNames = Array.from(sourceNamesSet).slice(0, 5);
    const clusterSources = Array.from(clusterSourcesMap.values()).slice(0, 5);
    const distinctPubCount = sourceNamesSet.size;
    const sourceCount = Math.max(
      distinctPubCount,
      ...sorted.map((s) => Math.max(1, Number(s.coverageCount) || 1)),
    );
    const entities = Array.from(entitySet).slice(0, 8);
    const periodRefs = Array.from(periodSet).slice(0, 4);
    const scopeNotes = Array.from(scopeSet).slice(0, 5);
    const roleBindings = Array.from(roleSet).slice(0, 6);
    const isExclusiveScoop =
      !hasOfficialSource &&
      sorted.some((it) => EXCLUSIVE_SCOOP_TITLE_RE.test(String(it.title ?? "")));
    const hasPublicRecordOrResearchFact =
      !isExclusiveScoop &&
      sorted.some((it) =>
        isPublicRecordOrResearchEventFact({
          title: it.title,
          summary: it.summary,
          source: it.source,
          url: it.url,
        }),
      );

    const memoParts: string[] = [];
    if (sourceCount >= 2) {
      memoParts.push(`교차보도(${sourceCount}곳: ${sourceNames.slice(0, 3).join("·")})`);
    } else if (sourceNames[0]) {
      memoParts.push(`공표기관: ${sourceNames[0]}`);
    }
    if (entities.length > 0) memoParts.push(`주체·지역: ${entities.join(", ")}`);
    if (confirmedMetrics.length > 0) {
      memoParts.push(`교차확인 수치: ${confirmedMetrics.slice(0, 5).join(", ")}`);
    }
    const extraMetrics = allMetrics.filter((m) => !confirmedMetrics.includes(m));
    if (extraMetrics.length > 0) {
      memoParts.push(`핵심 수치: ${extraMetrics.slice(0, 6).join(", ")}`);
    }
    if (roleBindings.length > 0) {
      memoParts.push(`조건·구조: ${roleBindings.join(" / ")}`);
    }
    if (periodRefs.length > 0) memoParts.push(`기준시점: ${periodRefs.join(", ")}`);
    if (legalStage) memoParts.push(`절차단계: ${legalStage}`);
    if (scopeNotes.length > 0) memoParts.push(`적용범위: ${scopeNotes.slice(0, 2).join(" / ")}`);
    if (uniqueAngles.length > 0) memoParts.push(uniqueAngles.slice(0, 2).join(" | "));

    const repLicense: NewsLicenseKind = hasOfficialSource
      ? rep.licenseKind === "public_stat_open"
        ? "public_stat_open"
        : "gov_notice_fact"
      : rep.licenseKind ?? "publisher_link_only";

    return {
      clusterId: group.clusterId,
      channel: (rep.channel ?? "real_estate") as SpecificNewsChannelId,
      representativeId: String(rep.id ?? group.clusterId),
      representativeTitle: rep.title,
      representativeUrl: String(rep.url ?? ""),
      publishedAtIso: rep.publishedAt,
      regions: regionSet.size > 0 ? Array.from(regionSet) : ["all"],
      sourceNames,
      clusterSources,
      sourceCount,
      hasOfficialSource,
      hasPublicRecordOrResearchFact,
      isExclusiveScoop,
      licenseKind: repLicense,
      confirmedMetrics,
      allMetrics: allMetrics.slice(0, 10),
      allMetricAtoms: allMetricAtoms.slice(0, 10),
      entities,
      periodRefs,
      ...(legalStage ? { legalStage } : {}),
      scopeNotes,
      roleBindings,
      uniqueAngles: uniqueAngles.slice(0, 4),
      dossierMemo: memoParts.join(" | "),
    };
  });
}

/**
 * V-CR-03: 사건 클러스터의 저작권 안전 등급 및 본문 카드(`zoneA`) 편성 허용 여부를 판정한다.
 *  1) `OFFICIAL_PRIMARY`: 공공누리 제1유형(KOGL-1)·법정 공시(DART)·서울시 심의/고시·세움터·온비드 또는 1차 원장 교차 확인 → `cardLeadAllowed: true`
 *  2) `MULTI_OUTLET_CONSENSUS`: 서로 다른 2개 이상 매체가 교차 보도한 객관 시사 사실(저작권법 §7⑤) → `cardLeadAllowed: true`
 *  3) `SINGLE_OUTLET_OUTLINK_ONLY`: 단일 민간 매체(`sourceCount < 2`) 또는 타사 `[단독]` 보도 → AI 재서술 금지, 하단 1줄 원문 아웃링크로 분리
 */
export function classifyClusterCopyrightClearance(
  dossier: Pick<
    EventDossier,
    | "hasOfficialSource"
    | "hasPublicRecordOrResearchFact"
    | "licenseKind"
    | "sourceCount"
    | "representativeTitle"
    | "isExclusiveScoop"
  >,
  options: { hasMatchedPrimaryOfficialEvent?: boolean } = {},
): ClusterCopyrightClearance {
  if (
    dossier.hasOfficialSource ||
    dossier.hasPublicRecordOrResearchFact ||
    dossier.licenseKind === "gov_notice_fact" ||
    dossier.licenseKind === "public_stat_open" ||
    dossier.licenseKind === "publisher_contracted" ||
    options.hasMatchedPrimaryOfficialEvent
  ) {
    return {
      clearance: "OFFICIAL_PRIMARY",
      cardLeadAllowed: true,
      reasonKo: "공공누리 제1유형·법정 공시·공적 기록·리서치 통계 기반 사실",
    };
  }

  const isSingleScoop =
    Boolean(dossier.isExclusiveScoop) ||
    EXCLUSIVE_SCOOP_TITLE_RE.test(String(dossier.representativeTitle ?? ""));

  if (dossier.sourceCount >= 2 && !(isSingleScoop && dossier.sourceCount < 3)) {
    return {
      clearance: "MULTI_OUTLET_CONSENSUS",
      cardLeadAllowed: true,
      reasonKo: `${dossier.sourceCount}개 매체 교차 확인 시사 사실(비문장 팩트 도시에)`,
    };
  }

  return {
    clearance: "SINGLE_OUTLET_OUTLINK_ONLY",
    cardLeadAllowed: false,
    reasonKo: "단일 매체·단독 취재 보도 — AI 본문 재서술 제외 및 1줄 원문 아웃링크 전환",
  };
}

/**
 * 민간 원문 문장을 단 한 줄도 포함하지 않는 비문장형 사건 팩트 시트(`FactV11.metric` 주입용)를 직렬화한다.
 */
export function formatClusterFactDossierForV11(dossier: EventDossier): string {
  const cleanEventHeadline = String(dossier.representativeTitle ?? "")
    .replace(/^\s*\[[^\]]+\]\s*/g, "")
    .replace(/[“”"'‘’]/g, "")
    .replace(/\s+/g, " ")
    .trim();
  const lines: string[] = [cleanEventHeadline];
  const slots: string[] = [];
  if (dossier.entities.length > 0) {
    slots.push(`관련 주체·지역: ${dossier.entities.join(", ")}`);
  }
  if (dossier.confirmedMetrics.length > 0) {
    slots.push(`복수 매체 확인 수치: ${dossier.confirmedMetrics.join(", ")}`);
  }
  const extra = dossier.allMetrics.filter((m) => !dossier.confirmedMetrics.includes(m));
  if (extra.length > 0) {
    slots.push(`세부 수치: ${extra.join(", ")}`);
  }
  if (dossier.roleBindings.length > 0) {
    slots.push(`구조·일정: ${dossier.roleBindings.join(" / ")}`);
  }
  if (dossier.legalStage) {
    slots.push(`행정·거래 단계: ${dossier.legalStage}`);
  }
  if (dossier.periodRefs.length > 0) {
    slots.push(`시점: ${dossier.periodRefs.join(", ")}`);
  }
  if (dossier.scopeNotes.length > 0) {
    slots.push(`적용 범위: ${dossier.scopeNotes.join(" / ")}`);
  }
  if (slots.length > 0) {
    lines.push(slots.join(" · "));
  }
  return lines.join("\n");
}

/**
 * 뉴스 풀 각 항목에 동일 사건 다중출처 합집합 `dossierMemo` 및 `confirmedMetrics`를 보강한다.
 */
export function enrichPoolWithEventDossiers(pool: readonly NewsPoolItem[]): NewsPoolItem[] {
  if (pool.length <= 1) return [...pool];
  const dossiers = synthesizeEventDossiers(pool);
  const byRepId = new Map(dossiers.map((d) => [d.representativeId, d]));
  const byClusterId = new Map(dossiers.map((d) => [d.clusterId, d]));

  return pool.map((item) => {
    const dossier =
      byRepId.get(String(item.id ?? "")) ??
      (item.eventClusterId ? byClusterId.get(item.eventClusterId) : undefined);
    if (!dossier) return item;

    const baseAtoms = ensureAtoms(item);
    const mergedAtomMap = new Map<string, FactAtomMetric>();
    for (const m of [...dossier.allMetricAtoms, ...(baseAtoms.metrics ?? [])]) {
      const k = normalizeMetricKey(m.raw);
      if (k && !mergedAtomMap.has(k)) mergedAtomMap.set(k, m);
    }

    const nextAtoms: StructuredFactAtoms = {
      ...baseAtoms,
      actor: baseAtoms.actor ?? dossier.entities[0] ?? null,
      period: baseAtoms.period ?? dossier.periodRefs[0] ?? null,
      legalStage: baseAtoms.legalStage ?? dossier.legalStage ?? null,
      metrics: Array.from(mergedAtomMap.values()).slice(0, 8),
      scopeNotes: Array.from(
        new Set([...(baseAtoms.scopeNotes ?? []), ...dossier.scopeNotes]),
      ).slice(0, 5),
    };

    return {
      ...item,
      source: dossier.sourceNames[0] ?? item.source,
      coverageCount: Math.max(item.coverageCount ?? 1, dossier.sourceCount),
      factAtoms: nextAtoms,
      ...(dossier.sourceCount >= 2 ? { dossierMemo: dossier.dossierMemo } : {}),
    };
  });
}
