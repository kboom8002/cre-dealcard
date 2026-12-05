/**
 * src/domain/magazine/business-cutoff-calendar.ts — 한국 영업일 기준 마감 달력(cutoffKst) (WP-M6: M6.3)
 *
 * ChatGPT Repo Kit T16:
 * - 경계 계약: `prevCutoffExclusiveKst < availableAt <= currentCutoffInclusiveKst`
 * - 예: 12월 3일 18:00:00 마감 시 17:59:59 및 18:00:00 포함, 18:00:01 및 12월 4일 발표(A3) 제외.
 * - 시각 불명 당일 자료(`hasExplicitTime: false`)는 마감 전 소급 추정 금지(제외).
 * - 주말·한국 주요 공휴일 시 다음 영업일로 마감/발송일 자동 이동.
 */

export const KR_PUBLIC_HOLIDAYS_2026: ReadonlySet<string> = new Set([
  '2026-01-01',
  '2026-02-16',
  '2026-02-17',
  '2026-02-18',
  '2026-03-01',
  '2026-03-02',
  '2026-05-05',
  '2026-05-24',
  '2026-05-25',
  '2026-06-06',
  '2026-08-15',
  '2026-08-17',
  '2026-09-24',
  '2026-09-25',
  '2026-09-26',
  '2026-10-03',
  '2026-10-05',
  '2026-10-09',
  '2026-12-25',
]);

export function isKoreanBusinessDay(ymd: string): boolean {
  const m = ymd.match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (!m) return false;
  if (KR_PUBLIC_HOLIDAYS_2026.has(ymd)) return false;
  const d = new Date(`${ymd}T12:00:00+09:00`);
  const day = d.getUTCDay();
  // KST 12:00 === UTC 03:00 같은 날짜
  return day !== 0 && day !== 6;
}

export function nextKoreanBusinessDay(ymd: string): string {
  let cursor = new Date(`${ymd}T12:00:00+09:00`);
  for (let i = 0; i < 14; i++) {
    const kst = new Date(cursor.getTime() + 9 * 3600 * 1000);
    const curYmd = kst.toISOString().slice(0, 10);
    if (isKoreanBusinessDay(curYmd)) return curYmd;
    cursor = new Date(cursor.getTime() + 24 * 3600 * 1000);
  }
  return ymd;
}

export interface CutoffWindowInput {
  availableAtKst: string;
  prevCutoffExclusiveKst?: string | null;
  currentCutoffInclusiveKst: string;
  /** 시각 불명(YYYY-MM-DD만 있는) 당일 자료 여부 */
  hasExplicitTime?: boolean;
}

export function isWithinCutoffWindow(input: CutoffWindowInput): boolean {
  // 시각 불명 당일 자료는 마감(18:00 등) 전으로 소급 추정 금지
  if (input.hasExplicitTime === false || /^\d{4}-\d{2}-\d{2}$/.test(input.availableAtKst.trim())) {
    const curYmd = input.currentCutoffInclusiveKst.slice(0, 10);
    const avYmd = input.availableAtKst.trim().slice(0, 10);
    if (avYmd === curYmd) return false;
    const prevYmd = input.prevCutoffExclusiveKst?.slice(0, 10) ?? '';
    return avYmd < curYmd && (!prevYmd || avYmd > prevYmd);
  }

  const avMs = Date.parse(input.availableAtKst);
  const curMs = Date.parse(input.currentCutoffInclusiveKst);
  if (!Number.isFinite(avMs) || !Number.isFinite(curMs)) return false;
  if (avMs > curMs) return false;

  if (input.prevCutoffExclusiveKst) {
    const prevMs = Date.parse(input.prevCutoffExclusiveKst);
    if (Number.isFinite(prevMs) && avMs <= prevMs) return false;
  }
  return true;
}

export type DispatchScheduleTrack = 'vip_weekday_0830' | 'friday_field_tour_0900';

export const DISPATCH_SCHEDULE_PRESETS: Readonly<
  Record<
    DispatchScheduleTrack,
    {
      id: DispatchScheduleTrack;
      label: string;
      cutoffRule: string;
      sendDaysKst: string;
      sendTimeKst: string;
    }
  >
> = {
  vip_weekday_0830: {
    id: 'vip_weekday_0830',
    label: '정례 자산관리 VIP 발송 (월·화 08:30)',
    cutoffRule: '직전 영업일 18:00 KST 마감 기준',
    sendDaysKst: '월요일 · 화요일 (공휴일 시 익영업일)',
    sendTimeKst: '08:30',
  },
  friday_field_tour_0900: {
    id: 'friday_field_tour_0900',
    label: '주말 현장 답사 체크리스트 (금요일 09:00)',
    cutoffRule: '목요일 18:00 KST 마감 기준 (마감 후 발표 제외)',
    sendDaysKst: '금요일 (공휴일 시 익영업일)',
    sendTimeKst: '09:00',
  },
};
