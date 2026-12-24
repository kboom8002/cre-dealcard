/**
 * src/lib/magazine/newsletter-cadence.ts — 뉴스레터 발행 주기(일간·주간·월간) SSOT
 *
 * 회고(1.4): 3단계 UX 단순화(NL-12) 과정에서 편집기·발행 API가 `cadence: "monthly"` / `editionType: "monthly"`로
 * 하드코딩되어 일간·주간 작성 경로가 화면에서 사라졌다. 이 모듈은 주기별
 *  - 발행 호수 라벨(예: 2026년 11월호 / 2026년 11월 2주차 주간호 / 2026년 11월 10일(화) 일간호)
 *  - 주소 슬러그(edition_label: YYYY-MM / Www-YYYY / YYYY-MM-DD — edition-draft.defaultLabelForEditionType 과 동일 규칙)
 *  - 화면 카피(새로 쓰기 버튼 · 기간 표현 · 브리핑 기본 제목)
 * 를 한 곳에서 계산해 편집기·발행 API·AI 프롬프트가 같은 주기 정보를 공유하도록 한다.
 *
 * 클라이언트·서버 공용 순수 모듈 (Node 전용 import 금지).
 */
import { addDays, isoWeekLabel, isoWeekOf, kstParts, mondayOfWeek, parseIssueDate, todayKst } from "@/lib/magazine/kst";

export type NewsletterCadence = "daily" | "weekly" | "monthly";

export const NEWSLETTER_CADENCES: readonly NewsletterCadence[] = ["daily", "weekly", "monthly"] as const;

export interface NewsletterCadenceMeta {
  key: NewsletterCadence;
  /** 칩 라벨 */
  label: "일간" | "주간" | "월간";
  /** 기간 표현 (오늘 / 이번 주 / 이번 달) */
  periodWord: string;
  /** 빠른 시작 버튼 문구 */
  newButtonLabel: string;
  /** 시장 브리핑 기본 소제목 */
  briefingFallbackTitle: string;
  /** 짧은 설명 */
  description: string;
}

export const NEWSLETTER_CADENCE_META: Readonly<Record<NewsletterCadence, NewsletterCadenceMeta>> = {
  daily: {
    key: "daily",
    label: "일간",
    periodWord: "오늘",
    newButtonLabel: "오늘의 부동산뉴스 새로 쓰기",
    briefingFallbackTitle: "오늘의 시장 브리핑",
    description: "매일 아침 핵심 이슈 5선을 짧게 전합니다.",
  },
  weekly: {
    key: "weekly",
    label: "주간",
    periodWord: "이번 주",
    newButtonLabel: "이번 주 부동산뉴스 새로 쓰기",
    briefingFallbackTitle: "이번 주 시장 브리핑",
    description: "한 주의 흐름과 추천 매물을 정리합니다.",
  },
  monthly: {
    key: "monthly",
    label: "월간",
    periodWord: "이번 달",
    newButtonLabel: "이번 달 부동산뉴스 새로 쓰기",
    briefingFallbackTitle: "이달의 시장 브리핑",
    description: "한 달의 시장 브리핑과 통계를 담습니다.",
  },
};

const WEEKDAY_KO = ["일", "월", "화", "수", "목", "금", "토"] as const;

export function normalizeNewsletterCadence(raw: unknown, fallback: NewsletterCadence = "monthly"): NewsletterCadence {
  return raw === "daily" || raw === "weekly" || raw === "monthly" ? raw : fallback;
}

export interface CadenceIssueMeta {
  cadence: NewsletterCadence;
  year: number;
  month: number;
  /** 기준 날짜 (KST 'YYYY-MM-DD'; 월간은 해당 월 1일, 주간은 해당 주 월요일) */
  dateStr: string;
  /** magazine_editions.edition_label 과 동일한 주소 슬러그 */
  slug: string;
  /** 화면 표시용 호수 라벨 (하위호환 필드명 유지) */
  yearMonthLabel: string;
  /** 기간 범위 보조 표기 (주간: 11.9~11.15) */
  rangeLabel: string;
  issueNumber: number;
}

function pad2(n: number): string {
  return n < 10 ? `0${n}` : String(n);
}

function safeDateStr(dateStr: string | undefined | null): string {
  return dateStr && parseIssueDate(dateStr) ? dateStr : todayKst();
}

function dayOfYear(dateStr: string): number {
  const d = parseIssueDate(dateStr);
  if (!d) return 1;
  const start = Date.UTC(d.getUTCFullYear(), 0, 1);
  return Math.floor((d.getTime() - start) / 86_400_000) + 1;
}

/**
 * 주기 + 기준 연·월/날짜로부터 발행 호수 메타를 계산한다.
 * - monthly: slug `YYYY-MM`, 라벨 `YYYY년 M월호`, 호수 = (연도-2024)*12+월
 * - weekly : slug `Www-YYYY`(ISO 주차, edition-draft 규칙과 동일), 라벨 `YYYY년 M월 N주차 주간호`
 * - daily  : slug `YYYY-MM-DD`, 라벨 `YYYY년 M월 D일(요일) 일간호`
 */
export function deriveCadenceIssueMeta(
  cadence: NewsletterCadence,
  anchor: { year?: number; month?: number; dateStr?: string | null } = {},
  baseYear = 2024,
): CadenceIssueMeta {
  const now = kstParts();
  if (cadence === "monthly") {
    const year = Number.isFinite(anchor.year) && (anchor.year as number) >= 2020 ? Math.floor(anchor.year as number) : now.year;
    const month = Number.isFinite(anchor.month)
      ? Math.max(1, Math.min(12, Math.floor(anchor.month as number)))
      : now.month;
    return {
      cadence,
      year,
      month,
      dateStr: `${year}-${pad2(month)}-01`,
      slug: `${year}-${pad2(month)}`,
      yearMonthLabel: `${year}년 ${month}월호`,
      rangeLabel: `${year}.${pad2(month)}`,
      issueNumber: Math.max(1, (year - baseYear) * 12 + month),
    };
  }

  const dateStr = safeDateStr(anchor.dateStr);
  if (cadence === "weekly") {
    const monday = mondayOfWeek(dateStr);
    const thursday = addDays(monday, 3);
    const sunday = addDays(monday, 6);
    const [my, mm, md] = monday.split("-").map(Number);
    const [ty, tm, td] = thursday.split("-").map(Number);
    const [, sm, sd] = sunday.split("-").map(Number);
    // KS X ISO 8601 주차 산정: 목요일이 속한 달 기준 (예: 2026-12-21~27 -> 목 12/24 -> 12월 4주차)
    const weekOfMonth = Math.ceil(td / 7);
    const { week } = isoWeekOf(monday);
    return {
      cadence,
      year: ty,
      month: tm,
      dateStr: monday,
      slug: isoWeekLabel(monday),
      yearMonthLabel: `${ty}년 ${tm}월 ${weekOfMonth}주차 주간호`,
      rangeLabel: mm === sm ? `${mm}.${md}~${sm}.${sd}` : `${my !== ty ? `${my}.` : ""}${mm}.${md}~${sm}.${sd}`,
      issueNumber: week,
    };
  }

  const [y, m, d] = dateStr.split("-").map(Number);
  const weekday = parseIssueDate(dateStr)?.getUTCDay() ?? 0;
  return {
    cadence,
    year: y,
    month: m,
    dateStr,
    slug: dateStr,
    yearMonthLabel: `${y}년 ${m}월 ${d}일(${WEEKDAY_KO[weekday]}) 일간호`,
    rangeLabel: `${m}.${d}`,
    issueNumber: dayOfYear(dateStr),
  };
}

/** ISO 주차(W46-2026)의 월요일 'YYYY-MM-DD' */
export function mondayOfIsoWeek(isoYear: number, week: number): string {
  const jan4 = `${isoYear}-01-04`;
  const firstMonday = mondayOfWeek(jan4);
  return addDays(firstMonday, (Math.max(1, week) - 1) * 7);
}

/**
 * 저장된 에디션 슬러그(edition_label)와 edition_type 으로 주기와 기준 날짜를 복원한다.
 */
export function parseCadenceAnchor(
  slug: string | null | undefined,
  editionType?: string | null,
): { cadence: NewsletterCadence; year: number; month: number; dateStr: string } {
  const label = typeof slug === "string" ? slug.trim() : "";
  const weekly = label.match(/^W(\d{2})-(\d{4})$/);
  if (weekly) {
    const dateStr = mondayOfIsoWeek(Number(weekly[2]), Number(weekly[1]));
    const [y, m] = dateStr.split("-").map(Number);
    return { cadence: "weekly", year: y, month: m, dateStr };
  }
  const daily = label.match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (daily && parseIssueDate(label)) {
    return {
      cadence: editionType === "weekly" ? "weekly" : "daily",
      year: Number(daily[1]),
      month: Number(daily[2]),
      dateStr: label,
    };
  }
  const monthly = label.match(/^(\d{4})-(\d{2})/);
  if (monthly) {
    const year = Number(monthly[1]);
    const month = Math.max(1, Math.min(12, Number(monthly[2])));
    return { cadence: normalizeNewsletterCadence(editionType, "monthly"), year, month, dateStr: `${year}-${pad2(month)}-01` };
  }
  const now = kstParts();
  return {
    cadence: normalizeNewsletterCadence(editionType, "monthly"),
    year: now.year,
    month: now.month,
    dateStr: todayKst(),
  };
}

/**
 * 주기별 기본 코너 구성 (제목 + 시장브리핑 + 이슈 + 매물 + 연락처 통일)
 * - 일간·주간: 시장브리핑(field_note), 핵심 이슈(news_curation), 추천 매물(featured_deals) 기본 활성화
 * - 월간(monthly): 상단 주요 시장 그래프 2선(market_data)도 기본 활성화
 */
export function getDefaultSectionsForCadence(
  cadence: NewsletterCadence,
): Array<{ id: string; enabled: boolean }> {
  return [
    { id: "field_note", enabled: true },
    { id: "news_curation", enabled: true },
    { id: "featured_deals", enabled: true },
    { id: "market_data", enabled: cadence === "monthly" },
  ];
}

export interface TitlePresetGroundingOptions {
  selectedIssues?: ReadonlyArray<{ title: string; sentiment?: string }>;
  toneDecisionApplied?: "positive" | "neutral" | "negative";
  regionFocus?: string;
}

/**
 * 중개인 이름 + 자주 쓰는 뉴스레터 제목 프리셋 생성기 (주기별 맞춤)
 * - 근거 이슈·톤 판정에 맞춰 과장된 수식("매수 문의 늘어난" 등)을 피하고 사실 중심으로 4종을 반환한다.
 */
export function buildNewsletterTitlePresets(
  brokerName: string | null | undefined,
  cadence: NewsletterCadence,
  month?: number,
  toneStance?: "positive" | "neutral" | "negative",
  grounding?: TitlePresetGroundingOptions,
): string[] {
  const raw = typeof brokerName === "string" ? brokerName.trim() : "";
  const cleanName = raw.replace(/\s*(공인)?중개사(?:의)?$/u, "").trim();
  const prefix = cleanName ? `${cleanName} 중개사의` : "담당 중개사의";
  const m =
    typeof month === "number" && Number.isFinite(month)
      ? Math.max(1, Math.min(12, Math.floor(month)))
      : kstParts().month;

  // 선택된 이슈·톤 결정 근거가 긍정 톤을 뒷받침하지 못하면 중립·사실 톤으로 낮춘다
  let effectiveTone = toneStance;
  if (grounding?.toneDecisionApplied) {
    effectiveTone = grounding.toneDecisionApplied;
  } else if (
    effectiveTone === "positive" &&
    Array.isArray(grounding?.selectedIssues) &&
    grounding.selectedIssues.length > 0
  ) {
    const bullishCount = grounding.selectedIssues.filter(
      (i) => i.sentiment === "bullish",
    ).length;
    const bearishCount = grounding.selectedIssues.filter(
      (i) => i.sentiment === "bearish",
    ).length;
    if (bullishCount === 0 || bearishCount > bullishCount) {
      effectiveTone = "neutral";
    }
  }

  if (effectiveTone === "negative") {
    if (cadence === "daily") {
      return [
        `${prefix} 오늘 빌딩 공실·수지 점검 리포트`,
        `${prefix} 관망기 꼭 따져볼 상가·빌딩 동향`,
        `${prefix} 오늘 아침 보수적 매수 체크포인트`,
        `${prefix} 조정기 방어형 우량 빌딩 브리핑`,
      ];
    }
    if (cadence === "weekly") {
      return [
        `${prefix} 이번 주 빌딩 공실·금리 신중 점검`,
        `${prefix} 관망세 속 옥석 가리기 주간 브리핑`,
        `${prefix} 주간 빌딩 수지·세무 리스크 점검`,
        `${prefix} 조정기 눈여겨볼 방어형 빌딩 소식`,
      ];
    }
    return [
      `${prefix} ${m}월 빌딩 공실·수지 신중 점검`,
      `${prefix} 관망기 건물주·매수자 점검 리포트`,
      `${prefix} ${m}월 보수적 빌딩 시장 분석`,
      `${prefix} 조정기 방어형 우량 빌딩 브리핑`,
    ];
  }

  if (effectiveTone === "positive") {
    const regionChip = grounding?.regionFocus?.split(",")[0]?.trim();
    const regionLead = regionChip ? `${regionChip} ` : "";
    if (cadence === "daily") {
      return [
        `${prefix} 오늘 ${regionLead}우량 빌딩 선별 소식`,
        `${prefix} 임대수익·입지 중심 오늘의 빌딩 브리핑`,
        `${prefix} 오늘 눈여겨볼 역세권 추천 빌딩`,
        `${prefix} 금리·거래 흐름 속 일간 빌딩 동향`,
      ];
    }
    if (cadence === "weekly") {
      return [
        `${prefix} 이번 주 ${regionLead}우량 빌딩 선별 브리핑`,
        `${prefix} 실수요·우량 임차 중심 주간 빌딩 소식`,
        `${prefix} 이번 주 눈여겨볼 추천 빌딩 리포트`,
        `${prefix} 핵심 상권 중심 주간 빌딩 주요 동향`,
      ];
    }
    return [
      `${prefix} ${m}월 ${regionLead}우량 빌딩 선별 브리핑`,
      `${prefix} 실수요·임대 안정 중심 이달의 빌딩 소식`,
      `${prefix} ${m}월 눈여겨볼 추천 빌딩 리포트`,
      `${prefix} 핵심 상권 중심 상업용 빌딩 동향`,
    ];
  }

  if (cadence === "daily") {
    return [
      `${prefix} 오늘의 빌딩 시장 브리핑`,
      `${prefix} 오늘 아침 우량 빌딩 소식`,
      `${prefix} 매수자 맞춤 일간 빌딩 리포트`,
      `${prefix} 오늘의 상가·빌딩 핵심 동향`,
    ];
  }
  if (cadence === "weekly") {
    return [
      `${prefix} 이번 주 빌딩 시장 브리핑`,
      `${prefix} 주간 우량 빌딩·시장 소식`,
      `${prefix} 이번 주 매수자 체크포인트`,
      `${prefix} 주간 상업용 빌딩 핵심 동향`,
    ];
  }
  return [
    `${prefix} ${m}월 빌딩 시장 브리핑`,
    `${prefix} 이달의 우량 빌딩·시장 소식`,
    `${prefix} 매수자 맞춤 빌딩 시장 리포트`,
    `${prefix} ${m}월 상업용 빌딩 핵심 동향`,
  ];
}
