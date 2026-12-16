/**
 * @file layout-spec.ts
 * @description Basic IM v2.5 고정 그리드·밀도 상한 및 기준층 병합 정규화 SSOT.
 */

export const V25_BODY_BOUNDS = {
  x: 0.62,
  y: 1.48,
  w: 12.10,
  h: 5.40,
  gutterV: 0.20,
  gutterH: 0.24,
} as const;

export const V25_DENSITY_CAPS = {
  maxKpiCards: 5,
  maxTableRows: 6,
  maxTableCols: 6,
  maxLabelChars: 24,
} as const;

export interface V25FloorRowLike {
  floor: string;
  use: string;
  status: string;
  areaSqm?: number | null;
  handoverLabel?: string;
  planLabel?: string;
  mergedCount?: number;
}

function normalizeToken(raw: string | undefined): string {
  return String(raw ?? '')
    .replace(/\s+/g, ' ')
    .trim();
}

/**
 * 1줄 라벨 상한 절삭 (단어/조사 경계 존중, 고아 괄호 방지).
 */
export function truncateSingleLineLabel(
  raw: string,
  maxChars: number = V25_DENSITY_CAPS.maxLabelChars,
): string {
  const clean = normalizeToken(raw);
  if (!clean || clean.length <= maxChars) return clean;
  const sliced = clean.slice(0, Math.max(1, maxChars - 1)).trim();
  // 열린 괄호만 남았으면 직전에서 끊는다
  const openParens = (sliced.match(/\(/g) ?? []).length;
  const closeParens = (sliced.match(/\)/g) ?? []).length;
  const safe =
    openParens > closeParens && sliced.lastIndexOf('(') >= Math.floor(maxChars * 0.4)
      ? sliced.slice(0, sliced.lastIndexOf('(')).trim()
      : sliced;
  return `${safe || sliced}…`;
}

/**
 * 6행 초과 시 용도·점유상태·인도근거·활용계획이 동일한 연속 기준층을 '3F~6F' 형태로 병합해
 * 표 행 수를 maxRows 이하로 정규화한다. 면적 합산은 모든 병합 행에 유효한 areaSqm이 있을 때만 수행한다.
 */
export function normalizeV25FloorTableRows<T extends V25FloorRowLike>(
  rows: readonly T[],
  maxRows: number = V25_DENSITY_CAPS.maxTableRows,
): T[] {
  if (!Array.isArray(rows) || rows.length <= maxRows) {
    return rows.map((r) => ({ ...r, mergedCount: r.mergedCount ?? 1 }));
  }

  const out: T[] = [];
  for (const row of rows) {
    const prev = out[out.length - 1];
    const canMerge =
      prev &&
      normalizeToken(prev.use) === normalizeToken(row.use) &&
      normalizeToken(prev.status) === normalizeToken(row.status) &&
      normalizeToken(prev.handoverLabel) === normalizeToken(row.handoverLabel) &&
      normalizeToken(prev.planLabel) === normalizeToken(row.planLabel);

    if (canMerge && out.length + (rows.length - out.reduce((s, r) => s + (r.mergedCount ?? 1), 0)) > maxRows) {
      const startFloor = String(prev.floor).split('~')[0].trim();
      const endFloor = String(row.floor).split('~').pop()?.trim() || String(row.floor).trim();
      const mergedArea =
        prev.areaSqm != null &&
        row.areaSqm != null &&
        Number.isFinite(prev.areaSqm) &&
        Number.isFinite(row.areaSqm)
          ? Math.round((prev.areaSqm + row.areaSqm) * 100) / 100
          : null;
      out[out.length - 1] = {
        ...prev,
        floor: startFloor === endFloor ? startFloor : `${startFloor}~${endFloor}`,
        areaSqm: mergedArea,
        mergedCount: (prev.mergedCount ?? 1) + (row.mergedCount ?? 1),
      };
    } else {
      out.push({ ...row, mergedCount: row.mergedCount ?? 1 });
    }
  }

  // 여전히 maxRows 초과이면 인접 동일(status+plan) 비-1층/지하 기준층부터 2차 병합 허용
  if (out.length <= maxRows) return out;
  const secondary: T[] = [];
  for (let i = 0; i < out.length; i++) {
    const row = out[i];
    const prev = secondary[secondary.length - 1];
    const remaining = out.length - i;
    const needCollapse = secondary.length + remaining > maxRows;
    const isBasementOrFirst = /^(?:B\d|지하|1F|1층)/i.test(String(row.floor));
    const prevIsBasementOrFirst = prev ? /^(?:B\d|지하|1F|1층)/i.test(String(prev.floor)) : true;

    if (
      needCollapse &&
      prev &&
      !isBasementOrFirst &&
      !prevIsBasementOrFirst &&
      normalizeToken(prev.status) === normalizeToken(row.status) &&
      normalizeToken(prev.planLabel) === normalizeToken(row.planLabel)
    ) {
      const startFloor = String(prev.floor).split('~')[0].trim();
      const endFloor = String(row.floor).split('~').pop()?.trim() || String(row.floor).trim();
      const mergedArea =
        prev.areaSqm != null && row.areaSqm != null ? Math.round((prev.areaSqm + row.areaSqm) * 100) / 100 : null;
      const mergedUse =
        normalizeToken(prev.use) === normalizeToken(row.use)
          ? prev.use
          : `${prev.use} 등`;
      secondary[secondary.length - 1] = {
        ...prev,
        floor: startFloor === endFloor ? startFloor : `${startFloor}~${endFloor}`,
        use: mergedUse,
        areaSqm: mergedArea,
        mergedCount: (prev.mergedCount ?? 1) + (row.mergedCount ?? 1),
      };
    } else {
      secondary.push(row);
    }
  }

  return secondary.slice(0, maxRows);
}
