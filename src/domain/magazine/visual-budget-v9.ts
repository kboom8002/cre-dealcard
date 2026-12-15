/**
 * @file src/domain/magazine/visual-budget-v9.ts
 * @description CRE DealCard v9 — Gemini Visual Systems Architect 기반 모바일 390px(15px/21px)·이메일 조판 예산 SSOT.
 */

export const V9_VISUAL_BUDGET = {
  coverTitle: {
    standardMin: 15,
    standardMax: 24,
    xlargeMin: 14,
    xlargeMax: 22,
    monthlyStandardMax: 26,
    deadZoneRange: [15, 18] as const,
    maxHeadIsoChars: 5.2,
  },
  briefingLine: {
    minChars: 26,
    maxChars: 50,
    xlargeMaxChars: 44,
    maxLines15px: 2,
    maxLines21px: 3,
  },
  chartInsight: {
    maxChars: 58,
    maxLines15px: 2,
    maxLines21px: 3,
  },
  chartFootnoteLowSample: {
    maxChars: 64,
    maxLines21px: 3,
  },
  summaryChip15px: {
    maxChars: 10,
  },
  emailSummaryLine: {
    singleLineMax: 14,
    twoLineRange: [20, 25] as const,
  },
  issue: {
    titleMinChars: 16,
    titleMaxChars: 28,
    titleXlargeMaxChars: 25,
    factLineMinChars: 36,
    factLineMaxChars: 64,
    factLineXlargeMaxChars: 58,
    actionLineMinChars: 34,
    actionLineMaxChars: 60,
    actionLineXlargeMaxChars: 54,
    briefMaxChars: 120,
    briefXlargeMaxChars: 108,
    briefMaxLines21px: 5,
  },
  senior21pxToken: {
    maxUnspacedTokenChars: 8,
    maxNbspClusterChars: 9.2,
  },
  deal: {
    blindTitleMaxChars: 22,
    commentMinChars: 65,
    commentMaxChars: 98,
    quadValueFontPx21: 17,
    quadCellPaddingPx: 12,
    quadMaxChars: { region: 6, usage: 5, area: 6, price: 6 },
  },
} as const;

/** 한글=1.0, 영문·숫자·기호=0.62 가중 시각 글자 폭 계산 */
export function measureVisualChars(token: string): number {
  let len = 0;
  for (const ch of token) {
    if (ch === "\u200B") continue;
    len += /[가-힣ㄱ-ㅎㅏ-ㅣ]/.test(ch) ? 1.0 : 0.62;
  }
  return Math.ceil(len * 10) / 10;
}

/**
 * referenceLine 라벨 내 중복 금리 구간(:연 2.50→3.00%)을 멱등 제거한다.
 */
export function formatReferenceLineLegend(rawLabel: string, rawRangeText?: string): string {
  const cleanLabel = String(rawLabel ?? "")
    .replace(/\s*[:：]\s*연?\s*\d+\.\d+.*$/, "")
    .trim();

  if (!rawRangeText) return cleanLabel;
  const cleanRange = String(rawRangeText).replace(/^[:：\s]+/, "").trim();
  const normalizedRangeCore = cleanRange.replace(/^연\s*/, "");

  if (!cleanRange || cleanLabel.includes(normalizedRangeCore)) {
    return cleanLabel;
  }
  return `${cleanLabel} ${cleanRange.startsWith("연") ? cleanRange : `연 ${cleanRange}`}`;
}

export const TENANT_HINT_FORBIDDEN_RE =
  /(대형\s*브랜드|유명\s*브랜드|글로벌\s*브랜드|프랜차이즈|앵커\s*테넌트|우량\s*임차인|대기업\s*직영|유명\s*카페|대형\s*베이커리|은행\s*입점|병원\s*입점|약국\s*입점|스타벅스|올리브영|다이소|투썸|맥도날드|애플스토어|무신사)/gi;

/**
 * 이메일·카드 매물 제목에서 1층 임차인 추정 단서('대형 브랜드' 등) 및 상세 지번을 제거하고
 * 안전한 22자 이내 블라인드 제목을 반환한다.
 */
export function sanitizeBlindDealTitleV9(
  rawCandidateTitle: string,
  fallback?: { regionBand?: string; usageOrScale?: string },
): string {
  const cleaned = String(rawCandidateTitle ?? "")
    .replace(TENANT_HINT_FORBIDDEN_RE, "")
    .replace(/\s*\([^)]*입점[^)]*\)/g, "")
    .replace(/\b\d{1,4}-\d{1,4}\b/g, "")
    .replace(/[,·]\s*[,·]+/g, "·")
    .replace(/\s+/g, " ")
    .replace(/^[,·\s]+|[,·\s]+$/g, "")
    .trim();

  if (cleaned.length >= 6 && cleaned.length <= V9_VISUAL_BUDGET.deal.blindTitleMaxChars) {
    return cleaned;
  }
  if (cleaned.length > V9_VISUAL_BUDGET.deal.blindTitleMaxChars) {
    // 어절 단위 안전 절단
    const words = cleaned.split(" ");
    let acc = "";
    for (const w of words) {
      const next = acc ? `${acc} ${w}` : w;
      if (Array.from(next).length > V9_VISUAL_BUDGET.deal.blindTitleMaxChars) break;
      acc = next;
    }
    if (acc.length >= 6) return acc;
  }
  const fb = `${fallback?.regionBand ?? "주요 권역"} ${fallback?.usageOrScale ?? "상업용 빌딩"}`
    .replace(TENANT_HINT_FORBIDDEN_RE, "")
    .replace(/\s+/g, " ")
    .trim();
  return Array.from(fb).slice(0, V9_VISUAL_BUDGET.deal.blindTitleMaxChars).join("");
}

/**
 * 21px 4분할 다크 타일 셀 값을 과밀 없는 짧은 표준 문자열로 정규화한다.
 */
export function normalizeDealQuadCellV9(
  kind: "region" | "usage" | "area" | "price",
  raw: string,
  isSenior21px = false,
): string {
  const base = String(raw ?? "").replace(/\s+/g, " ").trim();
  if (!base) return "-";
  if (!isSenior21px) return base;

  switch (kind) {
    case "region":
      return base
        .replace(/^(서울시|서울특별시)\s*/, "")
        .replace(/^(강남구|서초구|송파구|강동구|성동구|마포구|용산구|영등포구|분당구)\s+/, "")
        .trim();
    case "usage":
      return base
        .replace(/\s*(빌딩|건물|시설)$/g, "")
        .replace(/근린생활시설/, "근생")
        .replace(/근생·임대\s*형?/, "근생·임대")
        .replace(/사옥형\s*오피스/, "사옥·오피스")
        .trim();
    case "area":
      return base.replace(/^(연면적|대지|전용)\s+/, "").trim();
    case "price":
      return base.replace(/^(매매호가|매매가|호가)\s+/, "").replace(/억\s*원대$/, "억대").trim();
  }
}
