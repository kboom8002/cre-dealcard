import type { AxiosUnitIssue } from '@/domain/magazine/types';

export interface UnitNumberDivergence {
  unit: string;
  primaryValues: string[];
  secondaryValues: string[];
}

const TRACKED_NUMBER_UNIT_RE =
  /(\d[\d,.]*)\s*(건|%p|%|bp|억(?:\s*원)?|만(?:\s*원)?|원|명|개|회|개월|년|호|곳)/g;

function normalizeUnit(rawUnit: string): string {
  const u = rawUnit.replace(/\s+/g, '');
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
 */
export function extractTrackedUnitNumbers(text: string): Map<string, Set<string>> {
  const map = new Map<string, Set<string>>();
  if (!text) return map;
  TRACKED_NUMBER_UNIT_RE.lastIndex = 0;
  let match: RegExpExecArray | null;
  while ((match = TRACKED_NUMBER_UNIT_RE.exec(text)) !== null) {
    const numNorm = normalizeNumberToken(match[1]);
    const unitNorm = normalizeUnit(match[2]);
    let set = map.get(unitNorm);
    if (!set) {
      set = new Set<string>();
      map.set(unitNorm, set);
    }
    set.add(numNorm);
  }
  return map;
}

/**
 * 기준 문구(primaryText)와 파생 문구(secondaryText) 사이에 동일 단위의 숫자가 어긋나는지 검사한다.
 */
export function findUnitNumberDivergence(
  primaryText: string,
  secondaryText: string,
): UnitNumberDivergence[] {
  const pMap = extractTrackedUnitNumbers(primaryText);
  const sMap = extractTrackedUnitNumbers(secondaryText);
  const divergences: UnitNumberDivergence[] = [];
  for (const [unit, sNums] of sMap.entries()) {
    const pNums = pMap.get(unit);
    if (!pNums || pNums.size === 0) continue;
    const mismatches = [...sNums].filter((n) => !pNums.has(n));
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
