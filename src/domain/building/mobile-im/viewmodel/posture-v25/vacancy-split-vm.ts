/**
 * @file vacancy-split-vm.ts
 * @description 검증된 전층 공실(hasVerifiedFullVacancy=true) 수익률 대체 5:5 좌우 분할 뷰모델 (v2.5 전용).
 *
 * 원칙:
 * - hasVerifiedFullVacancy(floorLeases) === true 일 때만 생성 (빈 배열·자가사용·무상·만료후점유 배제).
 * - 추정 보유총액(6개월 합산) 및 리모델링 후 예상 매각가 창작 금지(Rule 34).
 * - 공실 보유·관리 실지출과 임대 재개 조건(또는 사옥·통임대 적합성)을 독립 좌우 패널로 분리한다.
 */

import { hasVerifiedFullVacancy, POSTURE_LEGAL_ONE_LINERS } from './fact-guards';
import { formatPyeong, sqmToPyeong } from '@/lib/utils/area-conversion';

export interface VacancySplitRow {
  label: string;
  value: string;
}

export interface VacancySplitVm {
  mode: 'numeric' | 'verification';
  bannerHeadline: string;
  bannerDetail: string;
  leftCard: {
    mode: 'numeric' | 'verification';
    title: string;
    heroLabel: string;
    heroValue: string;
    rows: VacancySplitRow[];
    footnote: string;
  };
  rightCard: {
    mode: 'numeric' | 'verification';
    title: string;
    heroLabel: string;
    heroValue: string;
    rows: VacancySplitRow[];
    footnote: string;
  };
  legalNotice: string;
}

function posNum(v: unknown): number | null {
  const n = Number(v);
  return Number.isFinite(n) && n > 0 ? n : null;
}

function fmtManwon(krw: number): string {
  const man = Math.round(krw / 10_000);
  return man >= 10_000 ? `${(man / 10_000).toFixed(2)}억 원` : `${man.toLocaleString('ko-KR')}만 원`;
}

export function buildVacancySplitVm(params: {
  floorLeases: unknown;
  askingPriceKrw: number;
  landAreaSqm?: number | null;
  grossFloorAreaSqm?: number | null;
  brokerExtras?: Record<string, any> | null;
  expectedRentRoll?: unknown;
  rentRollMeta?: Record<string, any> | null;
  parkingSummary?: string | null;
  elevatorCount?: number | null;
  asOfDate?: string | null;
}): VacancySplitVm | null {
  if (!hasVerifiedFullVacancy(params.floorLeases)) return null;

  const be = params.brokerExtras ?? {};
  const vacancyReason = typeof be.vacancy_reason === 'string' && be.vacancy_reason.trim() ? be.vacancy_reason.trim() : '';
  const vacancySince = typeof be.vacancy_since === 'string' && be.vacancy_since.trim() ? be.vacancy_since.trim() : '';
  const sinceMatch = vacancySince.match(/(\d{4})[.\-/](\d{1,2})/);
  const asOfRaw = typeof params.asOfDate === 'string' && params.asOfDate.trim() ? params.asOfDate.trim() : '2026-12-01';
  const asOfMatch = asOfRaw.match(/(\d{4})[.\-/](\d{1,2})/);
  const elapsedMonths =
    sinceMatch && asOfMatch
      ? (Number(asOfMatch[1]) - Number(sinceMatch[1])) * 12 + (Number(asOfMatch[2]) - Number(sinceMatch[2]))
      : null;
  const reasonPart = vacancyReason
    ? `공실 사유: ${vacancyReason}${vacancySince ? ` (${vacancySince})` : ''}`
    : vacancySince
      ? `공실 시점: ${vacancySince}`
      : '';
  const bannerDetailParts = [
    reasonPart,
    '승계 보증금 없음 (잔여 정산 여부 실사 확인)',
  ].filter(Boolean);

  // 좌측: 공실기 실지출 (명시 입력 시만 수치형)
  const monthlyMgmt = posNum(be.monthly_mgmt_fee_krw);
  const monthlyHolding = posNum(be.monthly_holding_cost_krw);
  const annualPropTax = posNum(be.property_tax_annual_krw);
  const repairEst = posNum(be.repair_estimate_krw);
  const confirmedMonthlyTotal =
    monthlyHolding ?? ((monthlyMgmt ?? 0) + (annualPropTax != null ? Math.round(annualPropTax / 12) : 0));
  const hasExplicitCost = confirmedMonthlyTotal > 0 || repairEst != null;

  const leftRows: VacancySplitRow[] = hasExplicitCost
    ? [
        ...(monthlyMgmt != null ? [{ label: '월 고정 관리비 (확인분)', value: fmtManwon(monthlyMgmt) }] : []),
        ...(annualPropTax != null ? [{ label: '재산세 연액 (참고)', value: fmtManwon(annualPropTax) }] : []),
        ...(repairEst != null ? [{ label: '원상복구·수선 (견적분)', value: fmtManwon(repairEst) }] : []),
        { label: '비목 제외 안내', value: '대출이자·취득세 별도' },
      ]
    : [
        {
          label: '공실 경과·개시 시점',
          value: vacancySince
            ? `${vacancySince}~${elapsedMonths != null && elapsedMonths > 0 ? ` (약 ${elapsedMonths}개월 경과)` : ''}`
            : '매도인 확인 필요',
        },
        { label: '월 관리비·공과금', value: '최근 3개월 고지서 확인' },
        { label: '원상복구·설비 수선', value: '냉난방·방수 현장 점검' },
        { label: '세무·부가세 구분', value: '건물분 부가세·사업양도 검토' },
      ];

  const leftCard: VacancySplitVm['leftCard'] = {
    mode: hasExplicitCost ? 'numeric' : 'verification',
    title: '공실 보유·관리 확인',
    heroLabel: hasExplicitCost ? '확인된 월 보유 고정비 (이자 별도)' : '공실 기간 비용·권리 체크',
    heroValue: hasExplicitCost
      ? confirmedMonthlyTotal > 0
        ? `월 ${fmtManwon(confirmedMonthlyTotal)}`
        : `수선 ${fmtManwon(repairEst as number)}`
      : elapsedMonths != null && elapsedMonths > 0
        ? `공실 약 ${elapsedMonths}개월 · 승계 보증금 없음`
        : '월 공실 관리비 산정 대기',
    rows: leftRows.slice(0, 4),
    footnote: '※ 관리비 고지서·대출 조건·취득세 내역 확인 후 보유비용을 산정합니다.',
  };

  // 우측: 근거 시세(expectedRentRoll / targetRent / rentRollMeta)가 있을 때만 임대 재개 조건 수치형
  const expRows = Array.isArray(params.expectedRentRoll) ? params.expectedRentRoll : [];
  const expMonthlyRentMan = expRows.reduce(
    (s, r) => s + (Number(r?.monthlyRentManwon ?? r?.rent_manwon ?? 0) || 0),
    0,
  );
  const expDepositMan = expRows.reduce(
    (s, r) => s + (Number(r?.depositManwon ?? r?.deposit_manwon ?? 0) || 0),
    0,
  );
  const targetRentPerPy = posNum(be.target_rent_per_pyeong_manwon ?? be.stabilized_target_rent_per_pyeong_manwon);
  const targetSource = typeof be.target_rent_source === 'string' && be.target_rent_source.trim()
    ? be.target_rent_source.trim()
    : '중개인 제시 호가 기준';
  const targetAsOf = typeof be.target_rent_as_of === 'string' && be.target_rent_as_of.trim()
    ? be.target_rent_as_of.trim()
    : '';
  const marketRentMid = posNum(params.rentRollMeta?.market_rent_mid_floor_won ?? params.rentRollMeta?.market_rent_upper_floor_won);
  const hasRentEvidence = expMonthlyRentMan > 0 || targetRentPerPy != null || marketRentMid != null;

  let rightCard: VacancySplitVm['rightCard'];
  if (hasRentEvidence) {
    const gfaSqm = posNum(params.grossFloorAreaSqm) ?? 0;
    const gfaPy = gfaSqm > 0 ? sqmToPyeong(gfaSqm) : 0;
    const estAnnualRentKrw =
      expMonthlyRentMan > 0
        ? expMonthlyRentMan * 12 * 10_000
        : targetRentPerPy != null && gfaPy > 0
          ? Math.round(targetRentPerPy * gfaPy * 12 * 10_000)
          : 0;
    const estYieldPct =
      estAnnualRentKrw > 0 && params.askingPriceKrw > 0
        ? ((estAnnualRentKrw / params.askingPriceKrw) * 100).toFixed(2)
        : null;

    const rightRows: VacancySplitRow[] = [];
    if (expMonthlyRentMan > 0) {
      rightRows.push({ label: '예상 임대수입(미보장)', value: `월 ${expMonthlyRentMan.toLocaleString('ko-KR')}만 원` });
      if (expDepositMan > 0) {
        rightRows.push({ label: '예상 보증금(가정)', value: `${expDepositMan.toLocaleString('ko-KR')}만 원` });
      }
    } else if (targetRentPerPy != null) {
      rightRows.push({ label: '목표 임대료 호가(가정)', value: `평당 월 ${targetRentPerPy.toLocaleString('ko-KR')}만 원` });
    } else if (marketRentMid != null) {
      rightRows.push({ label: '시장 기준 임대료(참고)', value: `전용평당 ${(marketRentMid / 10_000).toFixed(1)}만 원` });
    }
    rightRows.push({
      label: '근거 출처·기준일',
      value: targetAsOf ? `${targetSource} (${targetAsOf})` : targetSource,
    });
    rightRows.push({ label: '렌트프리·공실 소진', value: '임대 시장 상황에 따라 변동' });

    rightCard = {
      mode: 'numeric',
      title: '임대 재개 조건 (추정·미보장)',
      heroLabel: estYieldPct ? '정상화 가정 임대수익률 (매매가 대비)' : '예상 임대 전환 기준',
      heroValue: estYieldPct
        ? `${estYieldPct}% (추정)`
        : expMonthlyRentMan > 0
          ? `월 ${expMonthlyRentMan.toLocaleString('ko-KR')}만 원`
          : '근거 시세 참고 (미보장)',
      rows: rightRows.slice(0, 4),
      footnote: '※ 제시 시세는 추정치이며 임대 완료·수익률을 보장하지 않습니다.',
    };
  } else {
    const gfaText =
      params.grossFloorAreaSqm && params.grossFloorAreaSqm > 0
        ? `${formatPyeong(params.grossFloorAreaSqm, 1)}평 (${Math.round(params.grossFloorAreaSqm).toLocaleString('ko-KR')}㎡)`
        : '건축물대장 면적 확인';
    const parkText = params.parkingSummary && params.parkingSummary.trim()
      ? params.parkingSummary.trim()
      : '주차 대수·기계식 여부 확인';
    const elevText = params.elevatorCount && params.elevatorCount > 0 ? `${params.elevatorCount}대` : '승강기 유무 확인';
    rightCard = {
      mode: 'verification',
      title: '사옥·통임대 적합성 확인',
      heroLabel: '전 층 비어 있음 · 자가 사옥/통임대 검토',
      heroValue: '잔금일 인도·즉시 입주 협의',
      rows: [
        { label: '공부상 연면적', value: gfaText },
        { label: '주차 · 승강기', value: `${parkText} / ${elevText}` },
        { label: '외관·간판·명칭 변경', value: '옥외광고물 표시 허가(관할 구청) 및 건물 명칭 변경 절차 확인' },
        { label: '인근 임대 시세 수준', value: '실사 단계에서 별도 시세 자료 요청' },
      ],
      footnote: '※ 기준 임대 시세 미확인 상태로, 추정 임대수익률은 별도 시세 검증 후 산정합니다.',
    };
  }

  const overallMode: 'numeric' | 'verification' =
    leftCard.mode === 'numeric' || rightCard.mode === 'numeric' ? 'numeric' : 'verification';

  return {
    mode: overallMode,
    bannerHeadline: '전 층 비어 있음 · 잔금 후 즉시 인도 조건 확인',
    bannerDetail: bannerDetailParts.join(' · '),
    leftCard,
    rightCard,
    legalNotice: POSTURE_LEGAL_ONE_LINERS.income_full_vacancy[overallMode],
  };
}
