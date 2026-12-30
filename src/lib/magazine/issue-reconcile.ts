import type { AxiosUnitIssue } from '@/domain/magazine/types';

export interface UnitNumberDivergence {
  unit: string;
  primaryValues: string[];
  secondaryValues: string[];
}

const TRACKED_NUMBER_UNIT_RE =
  /(\d[\d,.]*)\s*(건|%p|%|bp|억(?:\s*원)?|만(?:\s*원)?(?:\s*\/\s*(?:평|㎡|3\.3㎡))?|원|명|개|회|개월|년|호|곳)/g;

const COMPOUND_EOK_MAN_RE =
  /(\d[\d,]*)\s*억\s*(\d[\d,]*)\s*만(?:\s*원)?/g;

function normalizeUnit(rawUnit: string): string {
  const u = rawUnit.replace(/\s+/g, '');
  if (/^만(?:원)?\/(?:평|㎡|3\.3㎡)$/.test(u)) return '만/평';
  if (u === '억원') return '억';
  if (u === '만원') return '만';
  return u;
}

function normalizeNumberToken(rawNum: string): string {
  const cleaned = rawNum.replace(/,/g, '').trim();
  const n = Number(cleaned);
  return Number.isFinite(n) ? String(n) : cleaned;
}

/**
 * 문장 내 (숫자, 단위) 쌍을 단위별로 추출한다.
 * 대지/연면적 등 서로 다른 대상 면적이 공존할 수 있는 '평', '㎡' 단위는 의도적으로 제외한다.
 * F-16: '237억 5,000만 원' 같은 복합 금액은 단일 '억' 값(237.5억)으로 추출하고,
 *       '5,377만 원/평' 같은 평당가는 '만/평' 단위로 분리해 총액과 오탐 비교하지 않는다.
 */
export function extractTrackedUnitNumbers(text: string): Map<string, Set<string>> {
  const map = new Map<string, Set<string>>();
  if (!text) return map;
  const addNum = (unit: string, numStr: string) => {
    let set = map.get(unit);
    if (!set) {
      set = new Set<string>();
      map.set(unit, set);
    }
    set.add(numStr);
  };
  const maskedText = text.replace(COMPOUND_EOK_MAN_RE, (m, eokStr: string, manStr: string) => {
    const eok = Number(eokStr.replace(/,/g, ''));
    const man = Number(manStr.replace(/,/g, ''));
    if (Number.isFinite(eok) && Number.isFinite(man)) {
      const combined = Math.round((eok + man / 10_000) * 10_000) / 10_000;
      addNum('억', String(combined));
      return ' '.repeat(m.length);
    }
    return m;
  });
  TRACKED_NUMBER_UNIT_RE.lastIndex = 0;
  let match: RegExpExecArray | null;
  while ((match = TRACKED_NUMBER_UNIT_RE.exec(maskedText)) !== null) {
    const numNorm = normalizeNumberToken(match[1]);
    const unitNorm = normalizeUnit(match[2]);
    addNum(unitNorm, numNorm);
  }
  return map;
}

const BENCHMARK_COMPARE_RE =
  /(평균|대비|전망|전국|서울|강남|분당|판교|전월|전주|전년|이전|종전|인상\s*전|인하\s*전|변경\s*전|에서\s*[\d,.]+|올렸|내렸|→|~|↔)/;

type DeltaBasisKind = 'mom' | 'yoy' | 'wow' | 'qoq' | 'spread' | 'unknown';

function classifyPercentBasis(text: string, matchIndex: number): DeltaBasisKind {
  const ctx = text.slice(Math.max(0, matchIndex - 32), Math.min(text.length, matchIndex + 16));
  if (/전월\s*대비|전월비|전달\s*대비|한\s*달\s*전/.test(ctx)) return 'mom';
  if (/전년\s*대비|전년\s*동월|전년\s*동기|전년비/.test(ctx)) return 'yoy';
  if (/전주\s*대비|한\s*주\s*전/.test(ctx)) return 'wow';
  if (/전분기\s*대비|직전\s*분기/.test(ctx)) return 'qoq';
  if (
    /기준금리[^%]{0,18}%\s*(?:대비|차)|기준금리\s*(?:대비|차)|국고채[^%]{0,18}%\s*(?:대비|차)|국고채\s*(?:대비|차)|금리\s*격차|격차|스프레드|차이/.test(
      ctx,
    )
  ) {
    return 'spread';
  }
  return 'unknown';
}

function extractUnitBasisMap(text: string): Map<string, Array<{ num: string; basis: DeltaBasisKind }>> {
  const map = new Map<string, Array<{ num: string; basis: DeltaBasisKind }>>();
  if (!text) return map;
  TRACKED_NUMBER_UNIT_RE.lastIndex = 0;
  let match: RegExpExecArray | null;
  while ((match = TRACKED_NUMBER_UNIT_RE.exec(text)) !== null) {
    const unitNorm = normalizeUnit(match[2]);
    if (unitNorm !== '%p' && unitNorm !== '%') continue;
    const numNorm = normalizeNumberToken(match[1]);
    const basis = classifyPercentBasis(text, match.index);
    const list = map.get(unitNorm) ?? [];
    list.push({ num: numNorm, basis });
    map.set(unitNorm, list);
  }
  return map;
}

/**
 * 기준 문구(primaryText)와 파생 문구(secondaryText) 사이에 동일 단위의 숫자가 어긋나는지 검사한다.
 * - 연도(1900~2100년)와 기간(1~99년)은 같은 '년' 단위로 오인하지 않도록 분리한다.
 * - 비교 문맥(서울 평균 vs 권역 등)에서 공존하는 다른 대상 수치는 오탐으로 경보하지 않는다.
 * - `%p` / `%` 는 비교 기준 표지어(전월 대비 변동폭 vs 기준금리 대비 격차/스프레드)가 다른 경우 이종 지표로 분리해 오탐을 차단한다.
 */
export function findUnitNumberDivergence(
  primaryText: string,
  secondaryText: string,
): UnitNumberDivergence[] {
  const pMap = extractTrackedUnitNumbers(primaryText);
  const sMap = extractTrackedUnitNumbers(secondaryText);
  const pBasisMap = extractUnitBasisMap(primaryText);
  const sBasisMap = extractUnitBasisMap(secondaryText);
  const isCompareContext =
    BENCHMARK_COMPARE_RE.test(primaryText) || BENCHMARK_COMPARE_RE.test(secondaryText);
  const divergences: UnitNumberDivergence[] = [];
  for (const [unit, sNums] of sMap.entries()) {
    const pNums = pMap.get(unit);
    if (!pNums || pNums.size === 0) continue;
    let mismatches = [...sNums].filter((n) => !pNums.has(n));
    if (unit === '년') {
      const pHasOnlyYears = [...pNums].every((n) => Number(n) >= 1900 && Number(n) <= 2100);
      const pHasOnlyDurations = [...pNums].every((n) => Number(n) > 0 && Number(n) < 100);
      mismatches = mismatches.filter((n) => {
        const val = Number(n);
        if (pHasOnlyDurations && val >= 1900 && val <= 2100) return false;
        if (pHasOnlyYears && val > 0 && val < 100) return false;
        return true;
      });
    }
    // N3-B: %p / % 에서 비교 기준이 서로 다른 지표(예: 전월 대비 +0.06%p vs 기준금리 대비 격차 1.55%p)는 오탐 제외
    if ((unit === '%p' || unit === '%') && mismatches.length > 0) {
      const pEntries = pBasisMap.get(unit) ?? [];
      const sEntries = sBasisMap.get(unit) ?? [];
      mismatches = mismatches.filter((misNum) => {
        const sBases = sEntries.filter((e) => e.num === misNum).map((e) => e.basis);
        if (sBases.length === 0 || sBases.every((b) => b === 'unknown')) return true;
        const knownSBases = new Set<string>(sBases.filter((b) => b !== 'unknown'));
        const hasSameBasisInPrimary = pEntries.some((pe) => knownSBases.has(pe.basis));
        if (!hasSameBasisInPrimary && pEntries.some((pe) => pe.basis !== 'unknown')) {
          return false;
        }
        return true;
      });
    }
    if (isCompareContext && unit !== '건' && sNums.size >= 2) {
      continue;
    }
    if (isCompareContext && (unit === '만' || unit === '억' || unit === '%') && pNums.size >= 1 && sNums.size >= 2) {
      continue;
    }
    if (mismatches.length > 0) {
      divergences.push({
        unit,
        primaryValues: [...pNums].map((n) => `${n}${unit}`),
        secondaryValues: mismatches.map((n) => `${n}${unit}`),
      });
    }
  }
  return divergences;
}

/**
 * 브로커가 이슈 제목 또는 상세 해설을 수동 편집할 때, 편집 전 원문에서 파생된 불릿·3칸 본문(what/meaning/check)·정본 본문(canonicalBody)이
 * 옛 수치나 옛 문구를 계속 노출하지 않도록 정리한다.
 */
export function reconcileManualIssueEdit(
  prevIssue: AxiosUnitIssue,
  patch: Partial<AxiosUnitIssue>,
): AxiosUnitIssue {
  const next: AxiosUnitIssue = { ...prevIssue, ...patch };
  const editedBrief = patch.brief !== undefined && patch.brief !== prevIssue.brief;
  const editedTitle = patch.title !== undefined && patch.title !== prevIssue.title;
  const editedSubtitle = 'subtitle' in patch && patch.subtitle !== prevIssue.subtitle;
  const editedV115 = patch.v115 !== undefined;

  if (next.v115) {
    let nextV115 = { ...next.v115 };
    if (editedTitle && (!editedV115 || patch.v115?.headlineChunks === prevIssue.v115?.headlineChunks)) {
      nextV115 = {
        ...nextV115,
        headlineChunks: next.title ? [next.title] : [],
      };
    }
    if (editedV115) {
      next.canonicalBody = nextV115.zoneABody;
      next.brief = [nextV115.zoneABody, nextV115.zoneBPoint]
        .map((s) => (typeof s === 'string' ? s.trim() : ''))
        .filter(Boolean)
        .join(' ');
    } else if (editedBrief) {
      nextV115 = {
        ...nextV115,
        zoneABody: next.brief ?? '',
      };
      next.canonicalBody = next.brief;
    }

    if (editedSubtitle) {
      const subRaw = typeof next.subtitle === 'string' ? next.subtitle.trim() : '';
      if (!subRaw) {
        nextV115 = { ...nextV115, kpiItems: [] };
      } else {
        // F-15: Require whitespace around separator ' · ' or ' | ' so compound Korean region names
        // like '잠실·송파' are never split into separate KPI items.
        const parts = subRaw
          .split(/\s+[·|]\s+/)
          .map((p) => p.trim())
          .filter(Boolean);
        nextV115 = {
          ...nextV115,
          kpiItems: parts.map((text, idx) => ({
            text,
            tone: prevIssue.v115?.kpiItems?.[idx]?.tone ?? 'neutral',
          })),
        };
      }
    }

    const primaryV115Text = `${next.title ?? ''} ${nextV115.zoneABody ?? ''} ${nextV115.zoneBPoint ?? ''}`.trim();
    if (primaryV115Text && Array.isArray(nextV115.kpiItems) && nextV115.kpiItems.length > 0 && !editedSubtitle) {
      const filteredKpis = nextV115.kpiItems.filter(
        (k) => findUnitNumberDivergence(primaryV115Text, k.text).length === 0,
      );
      if (filteredKpis.length !== nextV115.kpiItems.length) {
        nextV115 = { ...nextV115, kpiItems: filteredKpis };
        next.subtitle = filteredKpis.length > 0 ? filteredKpis.map((k) => k.text).join(' · ') : undefined;
      }
    }

    next.v115 = nextV115;
    next.bullets = undefined;
    if (
      next.subtitle &&
      !editedSubtitle &&
      findUnitNumberDivergence(primaryV115Text, next.subtitle).length > 0
    ) {
      next.subtitle = undefined;
    }
    return next;
  }

  if (editedBrief) {
    next.bullets = undefined;
    next.canonicalBody = undefined;
    next.what = undefined;
    next.meaning = undefined;
    next.check = undefined;
    next.mobileCardBrief = undefined;
    if (
      next.subtitle &&
      findUnitNumberDivergence(`${next.title ?? ''} ${next.brief ?? ''}`, next.subtitle).length > 0
    ) {
      next.subtitle = undefined;
    }
    return next;
  }

  if (editedTitle) {
    const newTitle = next.title ?? '';
    if (Array.isArray(next.bullets) && next.bullets.length > 0) {
      const filteredBullets = next.bullets.filter(
        (b) => findUnitNumberDivergence(newTitle, b).length === 0,
      );
      next.bullets = filteredBullets.length >= 2 ? filteredBullets : undefined;
    }
    if (next.subtitle && findUnitNumberDivergence(newTitle, next.subtitle).length > 0) {
      next.subtitle = undefined;
    }
    const derivedNarrative = [next.what, next.meaning, next.check, next.canonicalBody]
      .filter((v): v is string => typeof v === 'string' && v.trim().length > 0)
      .join(' ');
    if (derivedNarrative && findUnitNumberDivergence(newTitle, derivedNarrative).length > 0) {
      next.canonicalBody = undefined;
      next.what = undefined;
      next.meaning = undefined;
      next.check = undefined;
      next.mobileCardBrief = undefined;
    }
  }

  return next;
}

export interface EditionCrossSurfaceDivergence {
  unit: string;
  surface: 'headline' | 'summary' | 'briefingBody';
  surfaceValues: string[];
  issueValues: string[];
  issueIndex: number;
  issueTitle: string;
}

/**
 * C28: 호수 전체(표지 제목 · 세 줄 요약 · 시장 브리핑 본문)와 핵심 이슈(unitIssues) 사이의
 * 동시점 수치 불일치(예: 계약 3건 → 2건 정정 후 제목/요약에 3건 잔존)를 탐지한다.
 */
export function findEditionCrossSurfaceDivergences(params: {
  headline: string;
  summary?: string;
  briefingBody: string;
  unitIssues: readonly AxiosUnitIssue[];
}): EditionCrossSurfaceDivergence[] {
  const { headline, summary = '', briefingBody, unitIssues } = params;
  if (!Array.isArray(unitIssues) || unitIssues.length === 0) return [];

  const issueUnitMap = new Map<
    string,
    { values: Set<string>; issueIndex: number; issueTitle: string }
  >();
  unitIssues.forEach((iss, idx) => {
    const text = `${iss.title ?? ''} ${iss.brief ?? ''}`.trim();
    const extracted = extractTrackedUnitNumbers(text);
    for (const [unit, vals] of extracted.entries()) {
      let entry = issueUnitMap.get(unit);
      if (!entry) {
        entry = { values: new Set<string>(), issueIndex: idx, issueTitle: iss.title ?? '' };
        issueUnitMap.set(unit, entry);
      }
      for (const v of vals) entry.values.add(v);
    }
  });

  const surfaces: Array<{ key: 'headline' | 'summary' | 'briefingBody'; text: string }> = [
    { key: 'headline', text: headline },
    { key: 'summary', text: summary },
    { key: 'briefingBody', text: briefingBody },
  ];

  const out: EditionCrossSurfaceDivergence[] = [];
  for (const s of surfaces) {
    if (!s.text || !s.text.trim()) continue;
    const sMap = extractTrackedUnitNumbers(s.text);
    for (const [unit, sVals] of sMap.entries()) {
      const issueEntry = issueUnitMap.get(unit);
      if (!issueEntry || issueEntry.values.size === 0) continue;
      // 단일 정정 값(예: unitIssues에 '2'만 있고, surface에 '3'만 남은 경우) 등 불일치 검출
      const staleInSurface = [...sVals].filter((v) => !issueEntry.values.has(v));
      if (staleInSurface.length > 0 && issueEntry.values.size === 1) {
        out.push({
          unit,
          surface: s.key,
          surfaceValues: staleInSurface.map((v) => `${v}${unit}`),
          issueValues: [...issueEntry.values].map((v) => `${v}${unit}`),
          issueIndex: issueEntry.issueIndex,
          issueTitle: issueEntry.issueTitle,
        });
      }
    }
  }
  return out;
}

/**
 * C28: 정정된 수치(예: '3건' → '2건')를 표지 제목·요약·브리핑 본문·이슈 파생 문구에 일괄 정합화한다.
 */
export function reconcileEditionSurfaceCount(params: {
  headline: string;
  summary: string;
  briefingBody: string;
  unitIssues: readonly AxiosUnitIssue[];
}): {
  headline: string;
  summary: string;
  briefingBody: string;
  unitIssues: AxiosUnitIssue[];
  changed: boolean;
} {
  const divergences = findEditionCrossSurfaceDivergences(params);
  const cleanedIssues = params.unitIssues.map((iss) => {
    const cleaned = reconcileManualIssueEdit(iss, {});
    const primary = `${cleaned.title ?? ''} ${cleaned.brief ?? ''}`.trim();
    if (!primary) return cleaned;
    let nextBullets = cleaned.bullets;
    if (Array.isArray(nextBullets) && nextBullets.length > 0) {
      const kept = nextBullets.filter(
        (b) => findUnitNumberDivergence(primary, b).length === 0,
      );
      nextBullets = kept.length >= 2 ? kept : undefined;
    }
    const nextSubtitle =
      cleaned.subtitle && findUnitNumberDivergence(primary, cleaned.subtitle).length > 0
        ? undefined
        : cleaned.subtitle;
    const derived = [cleaned.what, cleaned.meaning, cleaned.check, cleaned.canonicalBody]
      .filter((v): v is string => typeof v === 'string' && v.trim().length > 0)
      .join(' ');
    const dropDerived = derived ? findUnitNumberDivergence(primary, derived).length > 0 : false;
    return {
      ...cleaned,
      bullets: nextBullets,
      subtitle: nextSubtitle,
      ...(dropDerived
        ? {
            canonicalBody: undefined,
            what: undefined,
            meaning: undefined,
            check: undefined,
            mobileCardBrief: undefined,
          }
        : {}),
    };
  });
  let nextHeadline = params.headline;
  let nextSummary = params.summary;
  let nextBriefing = params.briefingBody;
  let changed = false;

  for (const div of divergences) {
    if (div.issueValues.length !== 1 || div.surfaceValues.length !== 1) continue;
    const targetVal = div.issueValues[0];
    const staleVal = div.surfaceValues[0];
    const escapedStaleNum = staleVal.slice(0, staleVal.length - div.unit.length);
    const unitPattern =
      div.unit === '억'
        ? '억(?:\\s*원)?'
        : div.unit === '만'
          ? '만(?:\\s*원)?'
          : div.unit.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const re = new RegExp(`\\b${escapedStaleNum}\\s*(${unitPattern})`, 'g');
    if (div.surface === 'headline') {
      const updated = nextHeadline.replace(re, targetVal);
      if (updated !== nextHeadline) {
        nextHeadline = updated;
        changed = true;
      }
    } else if (div.surface === 'summary') {
      const updated = nextSummary.replace(re, targetVal);
      if (updated !== nextSummary) {
        nextSummary = updated;
        changed = true;
      }
    } else if (div.surface === 'briefingBody') {
      const updated = nextBriefing.replace(re, targetVal);
      if (updated !== nextBriefing) {
        nextBriefing = updated;
        changed = true;
      }
    }
  }

  return {
    headline: nextHeadline,
    summary: nextSummary,
    briefingBody: nextBriefing,
    unitIssues: cleanedIssues,
    changed,
  };
}
