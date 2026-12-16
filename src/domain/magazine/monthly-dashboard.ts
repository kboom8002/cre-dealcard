/**
 * src/domain/magazine/monthly-dashboard.ts — 월간 톤 불변 전 분류 점검표(MonthlyDashboard) (WP-M6: M6.3)
 *
 * Playbook v0.5 `guide/10-monthly-edition.md` & V-30~V-32, V-61:
 * - 월간호 톤(positive/neutral/negative)이 바뀌어도 점검표의 분류별 상태·수치는 100% 불변으로 고정된다.
 * - 소식이 없는 분류도 '소식 없음' 상태로 정직하게 표시한다.
 * - '앞으로의 일정'은 확정(confirmed)과 예상(expected)을 구분하며, 예상 일정에는 반드시 '예상'을 붙인다(V-32).
 */

import {
  EVENT_CATEGORY_TAXONOMY,
  classifyEventCategory,
  type EventCategoryCode,
} from './event-taxonomy-c1-c8';

export type MonthlyDashboardStatus =
  | '부담 커짐'
  | '부담 줄어듦'
  | '엇갈림'
  | '지켜볼 것'
  | '변화 없음'
  | '소식 없음';

export interface MonthlyDashboardRow {
  categoryCode: Exclude<EventCategoryCode, 'culture_lifestyle'>;
  categoryLabel: string;
  status: MonthlyDashboardStatus;
  summaryText: string;
  metricValue?: string;
}

export interface MonthlyUpcomingScheduleItem {
  id: string;
  title: string;
  dateYmd: string;
  certainty: 'confirmed' | 'expected';
  org?: string;
}

export interface MonthlyDashboardPayload {
  flowSummary: string;
  checklistRows: MonthlyDashboardRow[];
  upcomingSchedule: MonthlyUpcomingScheduleItem[];
  sourceRefs: string[];
}

const CORE_CATEGORIES: readonly Exclude<EventCategoryCode, 'culture_lifestyle'>[] = [
  'C1',
  'C2',
  'C3',
  'C4',
  'C5',
  'C6',
  'C7',
  'C8',
] as const;

export function formatScheduleLabel(item: MonthlyUpcomingScheduleItem): string {
  const cleanTitle = item.title.replace(/\(예상\)/g, '').trim();
  if (item.certainty === 'expected') {
    return `${item.dateYmd} · ${cleanTitle} (예상)`;
  }
  return `${item.dateYmd} · ${cleanTitle}`;
}

function formatCategoryLabel(meta: { badge: string; labelKo: string }): string {
  const cleanBadge = meta.badge.replace(/[\[\]]/g, '').trim();
  if (cleanBadge === meta.labelKo.trim()) return meta.badge;
  return `${meta.badge} ${meta.labelKo}`;
}

/**
 * 톤과 무관하게 결정론적으로 동일한 전 분류 점검표 생성 (V-61).
 */
export function buildMonthlyDashboard(input: {
  flowSummary: string;
  rowsByCategory?: Partial<
    Record<
      Exclude<EventCategoryCode, 'culture_lifestyle'>,
      { status: MonthlyDashboardStatus; summaryText: string; metricValue?: string }
    >
  >;
  upcomingSchedule?: MonthlyUpcomingScheduleItem[];
  sourceRefs?: string[];
}): MonthlyDashboardPayload {
  const rowsMap = input.rowsByCategory ?? {};
  const checklistRows: MonthlyDashboardRow[] = CORE_CATEGORIES.map((code) => {
    const meta = EVENT_CATEGORY_TAXONOMY[code];
    const label = formatCategoryLabel(meta);
    const row = rowsMap[code];
    if (!row) {
      return {
        categoryCode: code,
        categoryLabel: label,
        status: '소식 없음',
        summaryText: '이달에 기준을 바꿀 확정 소식이 없었습니다.',
      };
    }
    return {
      categoryCode: code,
      categoryLabel: label,
      status: row.status,
      summaryText: row.summaryText,
      ...(row.metricValue ? { metricValue: row.metricValue } : {}),
    };
  });

  const normalizedSchedule = (input.upcomingSchedule ?? []).map((item) => ({
    ...item,
    title:
      item.certainty === 'expected' && !item.title.includes('예상')
        ? `${item.title.trim()} (예상)`
        : item.title.trim(),
  }));

  return {
    flowSummary: input.flowSummary.trim(),
    checklistRows,
    upcomingSchedule: normalizedSchedule,
    sourceRefs: input.sourceRefs ?? [],
  };
}

/**
 * 분류된 실기사(C1~C8)와 월간 차트·세무 주제에서 내부 코드 없이 전 분류 점검표 행을 자동 도출한다.
 */
export function deriveDashboardRowsFromIssues(input: {
  issues: readonly {
    title?: string;
    brief?: string;
    what?: string;
    primaryCategory?: string;
    sentiment?: string;
    mustCarry?: boolean;
  }[];
  monthlyCharts?: readonly {
    chartType?: string;
    title?: string;
    highlightMetric?: { value?: string; deltaText?: string };
    sourceMode?: string;
  }[];
  taxClinicSummary?: string;
}): Partial<
  Record<
    Exclude<EventCategoryCode, 'culture_lifestyle'>,
    { status: MonthlyDashboardStatus; summaryText: string; metricValue?: string }
  >
> {
  const rows: Partial<
    Record<
      Exclude<EventCategoryCode, 'culture_lifestyle'>,
      { status: MonthlyDashboardStatus; summaryText: string; metricValue?: string }
    >
  > = {};

  const txChart = (input.monthlyCharts ?? []).find((c) =>
    String(c.chartType ?? '').startsWith('molit_tx'),
  );
  if (txChart?.highlightMetric?.value) {
    const val = txChart.highlightMetric.value;
    const delta = txChart.highlightMetric.deltaText ?? '';
    const countMatch = val.match(/(\d+)\s*건/);
    const closedCount = countMatch ? Number(countMatch[1]) : null;
    const isLowSample = /표본\s*부족|표본\s*없음/.test(val) || (closedCount !== null && closedCount < 3);
    const isDrop = /-\d+건/.test(delta);
    const isRise = /\+\d+건/.test(delta);
    let summaryText: string;
    let status: MonthlyDashboardStatus;
    if (closedCount === 0 || /(?:^|\D)0건|표본\s*없음/.test(val)) {
      summaryText = '마감월 통건물 실거래 표본이 없어 단월 시세를 산출하기 어렵습니다.';
      status = '지켜볼 것';
    } else if (isLowSample) {
      summaryText = isDrop
        ? `마감월 통건물 거래가 ${closedCount}건으로 전월보다 크게 줄어 단월 평당가를 산출하지 않았습니다.`
        : `마감월 통건물 거래가 ${closedCount}건에 그쳐 단월 평당가 시세를 산출하기 어렵습니다.`;
      status = '지켜볼 것';
    } else if (isDrop) {
      summaryText = `마감월 통건물 거래가 전월보다 줄며 ${closedCount}건으로 집계됐습니다.`;
      status = '엇갈림';
    } else if (isRise) {
      summaryText = `마감월 통건물 거래가 전월보다 늘며 ${closedCount}건으로 집계됐습니다.`;
      status = '엇갈림';
    } else {
      summaryText = `마감월 통건물 거래가 ${val} 수준으로 집계됐습니다.`;
      status = '엇갈림';
    }
    rows.C1 = {
      status,
      summaryText,
      metricValue:
        isLowSample && closedCount !== null && closedCount > 0
          ? `${closedCount}건 · 3건 미만 미산출`
          : val,
    };
  }

  for (const issue of input.issues) {
    const titleHead = `${issue.title ?? ''} ${issue.what ?? ''}`.trim();
    const combined = `${titleHead} ${issue.brief ?? ''}`.trim();
    if (!combined) continue;
    // 제목·핵심요약·채널 우선 분류 (국고채·회사채·기준금리 등이 C1으로 빠지거나 actionLine의 '관리비'에 덮이는 오분류 방지)
    const issueChannel = (issue as { channel?: string }).channel;
    const headlineCode = titleHead ? classifyEventCategory(titleHead) : 'C1';
    const isMacroRateTitle =
      issueChannel === 'economy_finance' ||
      issueChannel === 'macro_finance' ||
      /국고채|회사채|기준금리|대출금리|금통위|연준|대환|차환/.test(titleHead);
    const hasExplicitHeadlineSignal =
      headlineCode !== 'C1' || /실거래|거래량|매매|거래금액|통건물|꼬마빌딩/.test(titleHead);
    const rawCode =
      typeof issue.primaryCategory === 'string' &&
      CORE_CATEGORIES.includes(issue.primaryCategory as Exclude<EventCategoryCode, 'culture_lifestyle'>)
        ? (issue.primaryCategory as Exclude<EventCategoryCode, 'culture_lifestyle'>)
        : isMacroRateTitle && headlineCode === 'C1'
          ? 'C2'
          : hasExplicitHeadlineSignal
            ? headlineCode
            : classifyEventCategory(combined);
    if (rawCode === 'culture_lifestyle') continue;

    const rawSummary = (issue.what || issue.title || issue.brief || '')
      .replace(/\b[A-Z]{4,}\d{2}\b/g, '')
      .replace(/\s+/g, ' ')
      .trim();
    const cleanSummary =
      rawSummary.length <= 90
        ? rawSummary
        : (() => {
            const cut = rawSummary.slice(0, 90);
            const sp = cut.lastIndexOf(' ');
            return sp >= 50 ? cut.slice(0, sp).trim() : cut.trim();
          })();

    const status: MonthlyDashboardStatus =
      issue.mustCarry || rawCode === 'C5'
        ? issue.sentiment === 'bearish'
          ? '부담 커짐'
          : issue.sentiment === 'bullish'
            ? '부담 줄어듦'
            : '지켜볼 것'
        : issue.sentiment === 'bearish'
          ? '부담 커짐'
          : issue.sentiment === 'bullish'
            ? '엇갈림'
            : '지켜볼 것';

    if (!rows[rawCode] || issue.mustCarry) {
      rows[rawCode] = {
        status,
        summaryText: cleanSummary,
        ...(rawCode === 'C1' && txChart?.highlightMetric?.value
          ? { metricValue: txChart.highlightMetric.value }
          : {}),
      };
    }
  }

  if (!rows.C8 && input.taxClinicSummary && input.taxClinicSummary.trim()) {
    rows.C8 = {
      status: '지켜볼 것',
      summaryText: input.taxClinicSummary.replace(/\s+/g, ' ').trim().slice(0, 60),
    };
  }

  return rows;
}
