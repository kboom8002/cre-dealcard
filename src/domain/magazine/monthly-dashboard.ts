/**
 * src/domain/magazine/monthly-dashboard.ts — 월간 톤 불변 전 분류 점검표(MonthlyDashboard) (WP-M6: M6.3)
 *
 * Playbook v0.5 `guide/10-monthly-edition.md` & V-30~V-32, V-61:
 * - 월간호 톤(positive/neutral/negative)이 바뀌어도 점검표의 분류별 상태·수치는 100% 불변으로 고정된다.
 * - 소식이 없는 분류도 '소식 없음' 상태로 정직하게 표시한다.
 * - '앞으로의 일정'은 확정(confirmed)과 예상(expected)을 구분하며, 예상 일정에는 반드시 '예상'을 붙인다(V-32).
 */

import { EVENT_CATEGORY_TAXONOMY, type EventCategoryCode } from './event-taxonomy-c1-c8';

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
    const row = rowsMap[code];
    if (!row) {
      return {
        categoryCode: code,
        categoryLabel: `${meta.badge} ${meta.labelKo}`,
        status: '소식 없음',
        summaryText: '이달에 기준을 바꿀 확정 소식이 없었습니다.',
      };
    }
    return {
      categoryCode: code,
      categoryLabel: `${meta.badge} ${meta.labelKo}`,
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
