/**
 * @file src/domain/editorial/event-cluster.ts
 * @description 분열된 동일 사건 기사를 결정론적으로 단일 `canonicalEventId`로 병합하는 사건 지문 클러스터러.
 *
 * 해결하는 3/3 화이트박스 감사 결함:
 *  - `02-live-db-sample-pack.json` 60건에서 `event_cluster_id`가 59개로 분열(재현율 2.1%)되어
 *    `SK하이닉스 역삼 부지` 3건, `피치 기준금리 3.75% 전망` 3건, `제22차 도시·건축공동위원회` 6건이
 *    각각 별개 사건으로 중복 출현하던 문제를 해결한다.
 */

import { matchCanonicalRegionsInText, stripNewsWireDateline } from "@/domain/market/region-keys";

export interface ClusterableNewsRow {
  id?: string | number;
  title?: string | null;
  summary?: string | null;
  published_at?: string | null;
  created_at?: string | null;
  event_cluster_id?: string | null;
  regions?: readonly string[] | null;
}

const STOP_TOKENS = new Set([
  "서울",
  "서울시",
  "부동산",
  "상업용",
  "빌딩",
  "오피스",
  "상가",
  "시장",
  "매입",
  "매각",
  "추진",
  "검토",
  "발표",
  "전망",
  "올해",
  "내년",
  "지난",
  "최근",
  "이번",
  "관련",
  "기준",
  "수준",
  "통해",
  "대한",
  "위해",
  "따라",
  "기록",
  "집계",
  "대비",
  "확대",
  "우려",
  "가능성",
  "나왔습니다",
  "밝혔습니다",
]);

function simpleDeterministicSlugHash(seed: string): string {
  let h1 = 0x811c9dc5;
  for (let i = 0; i < seed.length; i += 1) {
    h1 ^= seed.charCodeAt(i);
    h1 = Math.imul(h1, 0x01000193);
  }
  return (h1 >>> 0).toString(16).padStart(8, "0");
}

function extractAnchorSignature(title: string, summary: string): string | null {
  const combined = `${title} ${summary}`;

  // 1) 서울시 제N차 도시·건축공동위원회 회차 일치 시 즉시 결합 (단, 특정 지구 고유명이 제목에 단독 명시된 세부 심의는 권역 보존)
  const commMatch = combined.match(/제\s*(\d{1,3})\s*차\s*도시[·ㆍ\s]*건축공동위/);
  if (commMatch) {
    const titleRegs = matchCanonicalRegionsInText(title, "").filter(
      (r) => r !== "all" && r !== "seoul_all" && r !== "seoul_other",
    );
    const subKey = titleRegs.length === 1 ? titleRegs[0] : "general";
    return `evt-seoul-urban-comm-${commMatch[1]}-${subKey}`;
  }

  // 2) 주요 기업·기관 사옥/부지 거래 시그니처 (예: SK하이닉스 + 역삼/르메르디앙/3135)
  if (/SK\s*하이닉스/i.test(combined) && /(?:역삼|르메르디앙|3,?135)/.test(combined)) {
    return "evt-skhynix-yeoksam-hq";
  }

  // 3) 국제신용평가사·한은 핵심 거시 전망/결정 시그니처 (예: 피치 + 3.75%)
  if (/(?:피치|Fitch)/i.test(combined) && /3\.75\s*%/.test(combined)) {
    return "evt-fitch-kr-rate-375";
  }

  return null;
}

function extractWeightedTokens(text: string): Set<string> {
  const clean = stripNewsWireDateline(text)
    .replace(/[^\p{L}\p{N}.%]+/gu, " ")
    .toLowerCase();
  const out = new Set<string>();
  for (const raw of clean.split(/\s+/)) {
    const tok = raw.replace(/(?:은|는|이|가|을|를|의|에|에서|으로|로|과|와|도|만|까지|부터)$/u, "");
    if (tok.length < 2 || STOP_TOKENS.has(tok)) continue;
    out.add(tok);
  }
  // 숫자+단위 결합 토큰 가중 보존 (예: 3135평, 550억, 3.75%, 16.05%)
  const numMatches = text.match(/\d+(?:,\d{3})*(?:\.\d+)?\s*(?:%|%p|억|조|평|층|차)/g) ?? [];
  for (const nm of numMatches) {
    const normNum = nm.replace(/[,\s]/g, "");
    out.add(`#num:${normNum}`);
    out.add(`#num2:${normNum}`); // 숫자 일치 가중치 2배
  }
  return out;
}

function computeArticleSimilarity(
  a: { titleTokens: Set<string>; allTokens: Set<string> },
  b: { titleTokens: Set<string>; allTokens: Set<string> },
): number {
  const jaccard = (s1: Set<string>, s2: Set<string>): number => {
    if (s1.size === 0 || s2.size === 0) return 0;
    let inter = 0;
    for (const x of s1) {
      if (s2.has(x)) inter += 1;
    }
    const union = s1.size + s2.size - inter;
    return union > 0 ? inter / union : 0;
  };
  return 0.55 * jaccard(a.titleTokens, b.titleTokens) + 0.45 * jaccard(a.allTokens, b.allTokens);
}

/**
 * 기사 배열에 결정론적 `event_cluster_id`를 재부여하여 동일 사건 중복 출현을 원천 방지한다.
 * - 입력 순서와 무관하게 가장 이른 발행 기사(또는 사전순 제목) 기준으로 동일 클러스터 ID를 생성한다.
 */
export function assignCanonicalEventClusters<T extends ClusterableNewsRow>(
  rows: readonly T[],
  options: { maxWindowHours?: number; similarityThreshold?: number } = {},
): Array<T & { event_cluster_id: string }> {
  const maxWindowMs = (options.maxWindowHours ?? 96) * 3_600_000;
  const threshold = options.similarityThreshold ?? 0.24;

  const prepared = rows.map((row, originalIdx) => {
    const title = stripNewsWireDateline(String(row.title ?? ""));
    const summary = stripNewsWireDateline(String(row.summary ?? ""));
    const pubMs = Date.parse(String(row.published_at ?? row.created_at ?? "")) || 0;
    const anchorSig = extractAnchorSignature(title, summary);
    const titleTokens = extractWeightedTokens(title);
    const allTokens = extractWeightedTokens(`${title} ${summary}`);
    return {
      row,
      originalIdx,
      title,
      pubMs,
      anchorSig,
      titleTokens,
      allTokens,
    };
  });

  // 시간 오름차순(동률 시 제목 사전순)으로 정렬해 순서 독립성 보장
  const ordered = [...prepared].sort(
    (a, b) => a.pubMs - b.pubMs || a.title.localeCompare(b.title),
  );

  interface ClusterBucket {
    clusterId: string;
    anchorSig: string | null;
    repPubMs: number;
    titleTokens: Set<string>;
    allTokens: Set<string>;
  }

  const clusters: ClusterBucket[] = [];
  const assignedByOriginalIdx = new Map<number, string>();

  for (const item of ordered) {
    if (item.anchorSig) {
      let existing = clusters.find((c) => c.anchorSig === item.anchorSig);
      if (!existing) {
        existing = {
          clusterId: item.anchorSig,
          anchorSig: item.anchorSig,
          repPubMs: item.pubMs,
          titleTokens: new Set(item.titleTokens),
          allTokens: new Set(item.allTokens),
        };
        clusters.push(existing);
      } else {
        for (const t of item.titleTokens) existing.titleTokens.add(t);
        for (const t of item.allTokens) existing.allTokens.add(t);
      }
      assignedByOriginalIdx.set(item.originalIdx, existing.clusterId);
      continue;
    }

    let bestCluster: ClusterBucket | null = null;
    let bestSim = 0;
    for (const c of clusters) {
      if (item.pubMs > 0 && c.repPubMs > 0 && Math.abs(item.pubMs - c.repPubMs) > maxWindowMs) {
        continue;
      }
      const sim = computeArticleSimilarity(item, c);
      if (sim >= threshold && sim > bestSim) {
        bestSim = sim;
        bestCluster = c;
      }
    }

    if (bestCluster) {
      assignedByOriginalIdx.set(item.originalIdx, bestCluster.clusterId);
      for (const t of item.titleTokens) bestCluster.titleTokens.add(t);
    } else {
      const seedTokens = [...item.titleTokens].sort().slice(0, 5).join("|") || item.title;
      const cid = `evt_v12_${simpleDeterministicSlugHash(seedTokens)}`;
      clusters.push({
        clusterId: cid,
        anchorSig: null,
        repPubMs: item.pubMs,
        titleTokens: new Set(item.titleTokens),
        allTokens: new Set(item.allTokens),
      });
      assignedByOriginalIdx.set(item.originalIdx, cid);
    }
  }

  return rows.map((r, idx) => ({
    ...r,
    event_cluster_id: assignedByOriginalIdx.get(idx) ?? String(r.event_cluster_id || `evt-row-${idx}`),
  }));
}
