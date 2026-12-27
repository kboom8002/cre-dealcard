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
 * 분류된 실기사(C1~C8)와 월간 차트·중립 verified 원자 풀·세무 주제에서 내부 코드 없이 전 분류 점검표 행을 자동 도출한다.
 * - `poolAtoms`는 선택된 4개 카드 외 해당 월·권역의 중립 `factLine`만 보조 입력으로 사용하므로 톤 불변식(V-61)을 100% 보존한다.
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
  poolAtoms?: readonly {
    title?: string;
    factLine?: string;
    channel?: string;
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

  // 차트 기반 C2·C3·C5·C7 보조 충전 (이슈 카드가 커버하지 못한 분류 보강)
  for (const chart of input.monthlyCharts ?? []) {
    const cType = String(chart.chartType ?? '');
    const cleanChartTitle = String(chart.title ?? '')
      .replace(/기업\s*신규\s*대출금리\s*vs\s*기준금리\s*비교/g, '기업 대출금리와 기준금리')
      .replace(/\s*\((?:0-?기점\s*비례축|\d+(?:\.\d+)?~\d+(?:\.\d+)?%?\s*축)\)/g, '')
      .trim();
    const metricVal = String(chart.highlightMetric?.value ?? '').trim();
    const deltaText = String(chart.highlightMetric?.deltaText ?? '').trim();
    if (!metricVal || /준비\s*중/.test(metricVal)) continue;

    if (!rows.C5 && (cType === 'bok_loan_rate_cap_spread' || cType === 'bok_total_new_loan_rate')) {
      const hasRise = /\+|인상|상승/.test(deltaText);
      const hasDrop = /-|인하|하락/.test(deltaText);
      rows.C5 = {
        status: hasRise ? '부담 커짐' : hasDrop ? '부담 줄어듦' : '지켜볼 것',
        summaryText: `${cleanChartTitle ? `${cleanChartTitle}: ` : ''}${metricVal}${deltaText ? ` (${deltaText})` : ''} 기준 조달 여건을 점검하십시오.`.slice(0, 90),
        metricValue: metricVal,
      };
    } else if (!rows.C2 && (cType === 'reb_vacancy_cap_spread' || cType === 'vacancy_cap_spread' || cType === 'reb_core3_trend')) {
      rows.C2 = {
        status: '지켜볼 것',
        summaryText: `${cleanChartTitle ? `${cleanChartTitle}: ` : ''}${metricVal}${deltaText ? ` (${deltaText})` : ''}`.slice(0, 90),
        metricValue: metricVal,
      };
    } else if (!rows.C3 && (cType === 'kosis_commercial_vitality' || cType === 'commercial_vitality')) {
      rows.C3 = {
        status: '지켜볼 것',
        summaryText: `${cleanChartTitle ? `${cleanChartTitle}: ` : ''}${metricVal}${deltaText ? ` (${deltaText})` : ''}`.slice(0, 90),
        metricValue: metricVal,
      };
    } else if (!rows.C7 && (cType === 'reference_cost_financing' || cType === 'construction_cost')) {
      rows.C7 = {
        status: '지켜볼 것',
        summaryText: `${chart.title ? `${chart.title}: ` : ''}${metricVal}${deltaText ? ` (${deltaText})` : ''}`.slice(0, 90),
        metricValue: metricVal,
      };
    }
  }

  // 중립 verified 풀 원자 기반 C1~C8 빈 분류 추가 충전 (tone/role 무관 사실문만 사용하여 V-61 보존)
  for (const atom of input.poolAtoms ?? []) {
    const titleHead = String(atom.title ?? '').trim();
    const factLine = String(atom.factLine ?? '').trim();
    const combined = `${titleHead} ${factLine}`.trim();
    if (!combined) continue;

    let code = classifyEventCategory(combined);
    if (
      code === 'C1' &&
      (atom.channel === 'economy_finance' ||
        /국고채|회사채|금통위|기준금리|대출금리/.test(combined))
    ) {
      code = 'C5';
    } else if (
      code === 'C1' &&
      /상속|증여|종부세|취득세|양도세|세법/.test(combined)
    ) {
      code = 'C8';
    } else if (
      code === 'C1' &&
      /공사비|신축비|리모델링|대수선|건축비/.test(combined)
    ) {
      code = 'C7';
    } else if (
      code === 'C1' &&
      /수정가결|조건부\s*가결|정비계획|도시·?건축|복합오피스\s*추진|업무복합|개발안|재개발|재건축|지구단위/.test(combined)
    ) {
      code = 'C4';
    } else if (
      code === 'C1' &&
      /매출|유동\s*인구|관광\s*수요|임차\s*수요|공제회.*이탈|방문객/.test(combined)
    ) {
      code = 'C3';
    }
    if (code === 'culture_lifestyle' || rows[code]) continue;

    const cleanRaw = (factLine || titleHead)
      .replace(/\b[A-Z]{4,}\d{2}\b/g, '')
      .replace(/\s+/g, ' ')
      .trim();
    const cleanSummary =
      cleanRaw.length <= 90
        ? cleanRaw
        : (() => {
            const cut = cleanRaw.slice(0, 90);
            const sp = cut.lastIndexOf(' ');
            return sp >= 50 ? cut.slice(0, sp).trim() : cut.trim();
          })();
    if (!cleanSummary) continue;
    rows[code] = {
      status: '지켜볼 것',
      summaryText: cleanSummary,
    };
  }

  return rows;
}

/**
 * 월간 대시보드 하단 출처 목록(`sourceRefs`)을 차트·원자에서 중복 없이 추출한다.
 */
export function extractDashboardSourceRefs(input: {
  monthlyCharts?: readonly { authorityLabel?: string }[];
  poolAtoms?: readonly { sources?: readonly { source?: string; publishedAt?: string | null }[] }[];
  issues?: readonly { sources?: readonly string[] }[];
}): string[] {
  const seen = new Set<string>();
  const out: string[] = [];
  const pushRef = (raw: string | undefined | null) => {
    const clean = String(raw ?? '').replace(/\s+/g, ' ').trim();
    if (!clean || clean.length < 2 || seen.has(clean)) return;
    seen.add(clean);
    out.push(clean);
  };
  for (const c of input.monthlyCharts ?? []) {
    if (c.authorityLabel) {
      const head = c.authorityLabel.split('(')[0]?.trim();
      pushRef(head);
    }
  }
  for (const a of input.poolAtoms ?? []) {
    for (const s of a.sources ?? []) {
      pushRef(s?.source);
    }
  }
  for (const u of input.issues ?? []) {
    for (const s of u.sources ?? []) {
      pushRef(s);
    }
  }
  return out.slice(0, 6);
}

/**
 * 월간 기준 공식 발표·신고 일정(`upcomingSchedule`)을 V-32(confirmed vs expected '(예상)') 규칙에 맞춰 생성한다.
 * 미확인 세부 일자를 임의 생성하지 않는다.
 */
export function buildMonthlyUpcomingSchedule(targetYm: string): MonthlyUpcomingScheduleItem[] {
  const cleanYm = /^\d{4}-\d{2}$/.test(targetYm) ? targetYm : '기준월';
  return [
    {
      id: `molit-reporting-${cleanYm}`,
      title: '실거래 계약 후 30일 이내 신고분 순차 반영',
      dateYmd: `${cleanYm} 마감 후 30일`,
      certainty: 'confirmed',
      org: '국토교통부',
    },
    {
      id: `bok-mpc-next`,
      title: '한국은행 금융통화위원회 기준금리 결정',
      dateYmd: '차기 정례 일정',
      certainty: 'expected',
      org: '한국은행',
    },
    {
      id: `reb-rone-next`,
      title: '상업용부동산 임대동향(공실·임대지수) 공표',
      dateYmd: '분기 말 익월',
      certainty: 'expected',
      org: '한국부동산원',
    },
  ];
}
