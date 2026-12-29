/**
 * @file src/domain/editorial/temporal-macro-gate.ts
 * @description 수집 기사·팩트팩의 호 기간 하드 바운딩, 기준금리 시점·수치 교차검증, 공식 통계 기준시점 정규화 SSoT
 *              (3-LLM 화이트박스 감사 3/3 합의 UP-01/UP-03/UP-06).
 *
 * 해결하는 실증 결함:
 *  1) `period_key = '2026-11'` 월간호에 `2026-12-25` 발행 기사가 리드로 편성되던 시점 역전 차단
 *  2) 과거 회고 기사(`4af864c9`, 2021~2024년 기준금리 3.50%)가 현행 `BOK_BASE_RATE`(3.25%) 대조 없이 유입되던 결함 차단
 *  3) R-ONE 2026년 3분기·ECOS 2026년 10월 통계의 `publishedAt`에 수집일(`fetched_at: 2026-12-24`)이 찍혀
 *     두 달 전 통계가 최신 발표처럼 표시되던 헌법 §5 위반 해소
 */

export interface EditionPeriodWindow {
  floorIso: string;
  cutoffIso: string;
  periodStartYmd: string;
  periodEndYmd: string;
}

/**
 * `cadence`와 `periodKey`(`2026-12-25`, `W52-2026`, `2026-11`)로부터 호의 정확한 허용 발행일 구간 `[floorIso, cutoffIso]`를 계산한다.
 * - 월간호(`2026-11`)의 `cutoffIso`는 해당 월 말일 KST `23:59:59.999`를 절대 넘지 않는다.
 */
export function resolveEditionPeriodWindow(
  cadence: "daily" | "weekly" | "monthly",
  periodKey: string,
  fallbackNowIso?: string,
): EditionPeriodWindow {
  const nowMs = fallbackNowIso ? Date.parse(fallbackNowIso) : Date.now();
  const safeNowMs = Number.isFinite(nowMs) ? nowMs : Date.now();
  const kstToday = new Date(safeNowMs + 9 * 3_600_000).toISOString().slice(0, 10);

  // 1) 월간호: YYYY-MM (예: 2026-11 -> 2026-11-01 ~ 2026-11-30 KST)
  const monthlyMatch = String(periodKey ?? "").trim().match(/^(\d{4})-(\d{2})$/);
  if (cadence === "monthly" && monthlyMatch) {
    const year = Number(monthlyMatch[1]);
    const month = Number(monthlyMatch[2]); // 1..12
    const lastDayUtc = new Date(Date.UTC(year, month, 0)); // month의 마지막 날
    const lastDay = String(lastDayUtc.getUTCDate()).padStart(2, "0");
    const periodStartYmd = `${year}-${String(month).padStart(2, "0")}-01`;
    const periodEndYmd = `${year}-${String(month).padStart(2, "0")}-${lastDay}`;
    const floorMs = Date.parse(`${periodStartYmd}T00:00:00+09:00`);
    const rawEndMs = Date.parse(`${periodEndYmd}T23:59:59.999+09:00`);
    const cappedEndMs = Math.min(rawEndMs, safeNowMs);
    return {
      floorIso: new Date(floorMs).toISOString(),
      cutoffIso: new Date(Math.max(floorMs, cappedEndMs)).toISOString(),
      periodStartYmd,
      periodEndYmd,
    };
  }

  // 2) 일간호: YYYY-MM-DD (해당일 KST 종료 시각 상한, 표시 기간 3일 / 적격 기사 탐색 하한 7일)
  const dailyMatch = String(periodKey ?? "").trim().match(/^(\d{4}-\d{2}-\d{2})$/);
  if (cadence === "daily" && dailyMatch) {
    const endYmd = dailyMatch[1];
    const endKstMs = Math.min(Date.parse(`${endYmd}T23:59:59.999+09:00`), safeNowMs + 3_600_000);
    const displayStartMs = Date.parse(`${endYmd}T00:00:00+09:00`) - 3 * 86_400_000;
    const floorMs = Date.parse(`${endYmd}T00:00:00+09:00`) - 7 * 86_400_000;
    const startYmd = new Date(displayStartMs + 9 * 3_600_000).toISOString().slice(0, 10);
    return {
      floorIso: new Date(floorMs).toISOString(),
      cutoffIso: new Date(endKstMs).toISOString(),
      periodStartYmd: startYmd,
      periodEndYmd: endYmd,
    };
  }

  // 3) 주간호 (W52-2026 등) 또는 기본 폴백
  const lookbackDays = cadence === "daily" ? 7 : cadence === "weekly" ? 14 : 35;
  const displayDays = cadence === "daily" ? 3 : cadence === "weekly" ? 7 : 30;
  const endYmd = kstToday;
  const endMs = safeNowMs;
  const floorMs = endMs - lookbackDays * 86_400_000;
  const displayStartMs = endMs - displayDays * 86_400_000;
  const startYmd = new Date(displayStartMs + 9 * 3_600_000).toISOString().slice(0, 10);
  return {
    floorIso: new Date(floorMs).toISOString(),
    cutoffIso: new Date(endMs).toISOString(),
    periodStartYmd: startYmd,
    periodEndYmd: endYmd,
  };
}

/**
 * 공공 통계의 `period_label`(`2026-10`, `202610`, `2026-Q3`, `2026Q3`, `2026-12-24`)로부터
 * `fetched_at`이 아닌 실제 기준 기간 종료 ISO 시각과 한국어 기준 시점 라벨을 생성한다(헌법 §5).
 */
export function resolveCanonicalStatPeriodMeta(
  periodLabel: string | null | undefined,
  fallbackIso: string,
): { periodAsOfIso: string; naturalPeriodKo: string; ymComparable: string | null } {
  const raw = String(periodLabel ?? "").trim();
  const qMatch = raw.match(/^(\d{4})[-Q\s]*([1-4])$/i);
  if (qMatch) {
    const y = Number(qMatch[1]);
    const q = Number(qMatch[2]);
    const endMonth = q * 3;
    const lastDay = new Date(Date.UTC(y, endMonth, 0)).getUTCDate();
    const ym = `${y}-${String(endMonth).padStart(2, "0")}`;
    return {
      periodAsOfIso: `${ym}-${String(lastDay).padStart(2, "0")}T00:00:00.000Z`,
      naturalPeriodKo: `${y}년 ${q}분기`,
      ymComparable: ym,
    };
  }
  const ymdMatch = raw.match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (ymdMatch) {
    return {
      periodAsOfIso: `${raw}T00:00:00.000Z`,
      naturalPeriodKo: `${Number(ymdMatch[1])}년 ${Number(ymdMatch[2])}월 ${Number(ymdMatch[3])}일`,
      ymComparable: `${ymdMatch[1]}-${ymdMatch[2]}`,
    };
  }
  const ymMatch = raw.match(/^(\d{4})-?(\d{2})$/);
  if (ymMatch) {
    const y = Number(ymMatch[1]);
    const m = Number(ymMatch[2]);
    const lastDay = new Date(Date.UTC(y, m, 0)).getUTCDate();
    const ym = `${y}-${String(m).padStart(2, "0")}`;
    return {
      periodAsOfIso: `${ym}-${String(lastDay).padStart(2, "0")}T00:00:00.000Z`,
      naturalPeriodKo: `${y}년 ${m}월`,
      ymComparable: ym,
    };
  }
  return {
    periodAsOfIso: fallbackIso,
    naturalPeriodKo: raw || fallbackIso.slice(0, 10),
    ymComparable: null,
  };
}

export type MacroClaimVerdict =
  | "PASS_NO_RATE_CLAIM"
  | "MATCH_CURRENT"
  | "MATCH_FORECAST_OR_FOREIGN"
  | "REJECT_OUTSIDE_PERIOD"
  | "REJECT_PAST_RETROSPECTIVE"
  | "REJECT_BASE_RATE_MISMATCH";

const FORECAST_CUE_RE = /(?:전망|예상|예측|관측|가능성|오를\s*것|인상할\s*것|내릴\s*것|도달|이른\s*뒤|시나리오)/;
const FOREIGN_BANK_CUE_RE = /(?:미국|미\s*연준|연준|Fed|FOMC|일본은행|BOJ|유럽중앙은행|ECB)/i;

/**
 * 한국 주요 언론사 기사 URL에 포함된 발행일 스탬프(YYYYMMDD 또는 /YYYY/MM/DD/)를 추출해 `YYYY-MM-DD`로 반환한다.
 * - 예: `.../article/2026122414771`, `.../view/20261221162105886`, `articleId=A202612210100`, `.../2026/12/24/...`
 */
export function extractArticleUrlYmd(url: string | null | undefined): string | null {
  const raw = String(url ?? "").trim();
  if (!raw) return null;
  const slashMatch = raw.match(/\/(20\d{2})\/(0[1-9]|1[0-2])\/(0[1-9]|[12]\d|3[01])(?:\/|$|[?#])/);
  if (slashMatch) {
    return `${slashMatch[1]}-${slashMatch[2]}-${slashMatch[3]}`;
  }
  const compactMatch = raw.match(
    /(?:\/(?:article|view|news|read|newsView)\/|[?&](?:articleId|news_id|idxno)=A?)(20\d{2})(0[1-9]|1[0-2])(0[1-9]|[12]\d|3[01])\d{0,12}/i,
  );
  if (compactMatch) {
    const [, y, m, d] = compactMatch;
    const candidate = `${y}-${m}-${d}`;
    const parsed = new Date(`${candidate}T00:00:00Z`);
    if (Number.isFinite(parsed.getTime()) && parsed.toISOString().slice(0, 10) === candidate) {
      return candidate;
    }
  }
  return null;
}

/**
 * 수집 기사의 발행 시점과 본문 내 한국 기준금리 현행 주장을 DB `BOK_BASE_RATE` 실측치와 결정론적으로 교차검증한다.
 */
export function verifyArticleTemporalAndMacroIntegrity(
  article: {
    title?: string | null;
    summary?: string | null;
    url?: string | null;
    published_at?: string | null;
    created_at?: string | null;
  },
  context: {
    floorIso: string;
    cutoffIso: string;
    latestBokBaseRatePct?: number | null;
  },
): { ok: boolean; verdict: MacroClaimVerdict; reason: string | null } {
  const cutoffMs = Date.parse(context.cutoffIso);
  const cutoffKstYmd = Number.isFinite(cutoffMs)
    ? new Date(cutoffMs + 9 * 3_600_000).toISOString().slice(0, 10)
    : context.cutoffIso.slice(0, 10);
  const urlYmd = extractArticleUrlYmd(article.url);
  if (urlYmd && cutoffKstYmd && urlYmd > cutoffKstYmd) {
    return {
      ok: false,
      verdict: "REJECT_OUTSIDE_PERIOD",
      reason: `기사 URL 발행일(${urlYmd})이 호 마감일(${cutoffKstYmd}) 이후입니다.`,
    };
  }

  const pubRaw = String(article.published_at ?? article.created_at ?? "").trim();
  if (pubRaw) {
    const pubMs = Date.parse(/^\d{4}-\d{2}-\d{2}$/.test(pubRaw) ? `${pubRaw}T00:00:00+09:00` : pubRaw);
    const floorMs = Date.parse(context.floorIso);
    if (Number.isFinite(pubMs) && Number.isFinite(cutoffMs) && pubMs > cutoffMs + 60_000) {
      return {
        ok: false,
        verdict: "REJECT_OUTSIDE_PERIOD",
        reason: `기사 발행일(${pubRaw.slice(0, 10)})이 호 마감일(${context.cutoffIso.slice(0, 10)}) 이후입니다.`,
      };
    }
    if (Number.isFinite(pubMs) && Number.isFinite(floorMs) && pubMs < floorMs - 12 * 3_600_000) {
      return {
        ok: false,
        verdict: "REJECT_OUTSIDE_PERIOD",
        reason: `기사 발행일(${pubRaw.slice(0, 10)})이 호 집계 시작일(${context.floorIso.slice(0, 10)}) 이전입니다.`,
      };
    }
  }

  const text = `${article.title ?? ""} ${article.summary ?? ""}`.trim();
  if (!text) return { ok: true, verdict: "PASS_NO_RATE_CLAIM", reason: null };

  const cutoffYear = Number(context.cutoffIso.slice(0, 4)) || 2026;
  // 과거 연도(<= cutoffYear - 2, 예: 2021~2024년) 회고만 다루고 올해/내년 시점이 전혀 없는 금리 회고 기사 차단 (4af864c9 방어)
  const yearsInText = [...text.matchAll(/\b(20\d{2})\s*년/g)].map((m) => Number(m[1]));
  if (
    yearsInText.length > 0 &&
    yearsInText.every((y) => y <= cutoffYear - 2) &&
    /기준\s*금리/.test(text)
  ) {
    return {
      ok: false,
      verdict: "REJECT_PAST_RETROSPECTIVE",
      reason: `과거 연도(${yearsInText.join(", ")}년) 기준금리 회고 기사로 최신 호 리드에서 제외합니다.`,
    };
  }

  // 한국 기준금리 현행 수준 주장 대조 (전망·해외 중앙은행 절은 허용)
  if (
    typeof context.latestBokBaseRatePct === "number" &&
    Number.isFinite(context.latestBokBaseRatePct) &&
    /기준\s*금리/.test(text)
  ) {
    const sentences = text.split(/(?<=[.!?])\s+|\n+/);
    for (const sent of sentences) {
      if (!/기준\s*금리/.test(sent)) continue;
      if (FORECAST_CUE_RE.test(sent) || FOREIGN_BANK_CUE_RE.test(sent)) continue;
      // 과거 연도가 명시된 역사적 비교 절("2023년 3.50%", "2025년 5월 2.5%")은 현행 주장 대조에서 제외
      if (/\b20(?:1\d|2[0-5])\s*년/.test(sent)) continue;

      const rateMatch = sent.match(
        /(?:현재\s*)?(?:한국(?:은행)?\s*)?기준\s*금리(?:는|가|를)?[^0-9%]{0,18}?연?\s*(\d(?:\.\d{1,2})?)\s*%/,
      );
      if (rateMatch) {
        // '%포인트' / '%p' 인상폭 숫자는 제외
        const afterIdx = (rateMatch.index ?? 0) + rateMatch[0].length;
        const tail = sent.slice(afterIdx, afterIdx + 4);
        if (/^(?:\s*포인트|p|P)/.test(tail)) continue;

        const claimed = Number(rateMatch[1]);
        if (
          Number.isFinite(claimed) &&
          claimed >= 0.5 &&
          Math.abs(claimed - context.latestBokBaseRatePct) > 0.015
        ) {
          return {
            ok: false,
            verdict: "REJECT_BASE_RATE_MISMATCH",
            reason: `기사의 현행 한국 기준금리 주장(${claimed}%)이 DB BOK_BASE_RATE(${context.latestBokBaseRatePct}%)와 불일치합니다.`,
          };
        }
        return { ok: true, verdict: "MATCH_CURRENT", reason: null };
      }
    }
    return { ok: true, verdict: "MATCH_FORECAST_OR_FOREIGN", reason: null };
  }

  return { ok: true, verdict: "PASS_NO_RATE_CLAIM", reason: null };
}
