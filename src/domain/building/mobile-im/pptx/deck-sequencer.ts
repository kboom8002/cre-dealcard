/**
 * @file deck-sequencer.ts
 * @description 골디락스 단일 시퀀스 기반 PPTX 덱 시퀀스 결정기
 *
 * 2026-08-27: Basic/Pro 이중 시퀀스 폐지 → 골디락스 12p 필수 + 동적 확장
 * §15 posture별 시퀀스 + §15.3 income 아키타입 9종 분기 + Grade 기반 재무 확장
 * + dataAvailability 기반 12→20p 동적 스케일링
 */

import type { InvestmentPosture } from '@/domain/ontology';
import type { GallerySlideSpec } from './gallery-planner';
import type { ReleaseTier } from '../../im-core/release-tier';
import { getTierAllowedSections } from '../../im-core/release-tier';
import { THRESHOLDS } from '@/constants/thresholds';
import {
  buildProDeckSequence,
  PRO_PAGE_HARD_LIMIT,
  PRO_PAGE_MIN_LIMIT,
  PRO_PAGE_TARGET,
} from './pro-deck-sequencer';
import {
  BASIC_IM_SLIDE_CONTRACT,
  BASIC_IM_OPTIONAL_SLIDES,
  BASIC_IM_EXCLUSION,
  BASIC_IM_BOUNDS,
  BASIC_IM_BROKER_SLIDE_KEYS,
} from './basic-im-contract';


import { createModuleLogger } from '@/lib/logger';
const log = createModuleLogger('deck-sequencer');


import type { Grade, DataAvailability } from '@/domain/building/im-core/data-availability';
import type { BasicImLayoutProfile } from './basic-im-layout-profile';
export type { Grade, DataAvailability };
// D30 BL-3/M-13: 정본 수익형 9종 전체 지원
export type IncomeArchetype = 'R-INC-01' | 'R-INC-02' | 'R-INC-03' | 'R-INC-04' | 'R-INC-05' | 'R-INC-06' | 'R-INC-07' | 'R-INC-08' | 'R-INC-09';

export interface SlideSpec {
  archetype: string;  // 'A01'~'A17'
  kicker: string;
  title: string;
  dataKey: string;
  suppress?: boolean;
  /** D33 M-E: 이 슬라이드 렌더 전 반드시 채워져 있어야 할 데이터 키 목록 */
  requiredKeys?: string[];
  /** D37 P0-7: 본문/부록 배치. body=본문(기본), appendix=부록, closing=마감 */
  placement?: 'body' | 'appendix' | 'closing';
}


export interface DeckSequenceInput {
  posture: InvestmentPosture;
  grade: Grade;
  /** D37 P0-3: 발행 등급 — 자료 가용성 기반 산출물 종류 */
  releaseTier?: ReleaseTier;
  incomeArchetype?: IncomeArchetype;
  hasViolation?: boolean;
  hasJointCollateral?: boolean;
  hasPhotos?: boolean;
  gallerySpecs?: GallerySlideSpec[];
  /** 동적 면 추가 판단용 외부 데이터 가용성 */
  dataAvailability?: DataAvailability;
  /** PPTX 프리셋 ID — Basic IM 전용 슬라이드 편성 판단용 */
  preset?: string;
  /** Pro IM 덱 여부 */
  isPro?: boolean;
  /** 렌트롤 복수 지면 확장 슬라이드 수 (15행 초과 또는 11층 이상 + 다수 호실) */
  rentRollSlideCount?: number;
  /** 기대수익률(추정수익률) 렌트롤 별도 슬라이드(6-2p) 포함 여부 */
  hasExpectedRentRoll?: boolean;
  /** Basic IM 레이아웃 프로파일 ('v2.0' 기본 동결 | 'v2.5' 포스처 심화) */
  layoutProfile?: BasicImLayoutProfile;
}

/** 갤러리 슬라이드 목록을 SlideSpec[]으로 생성 */
function buildGallerySlideSpecs(input: DeckSequenceInput): SlideSpec[] {
  if (Array.isArray(input.gallerySpecs) && input.gallerySpecs.length > 0) {
    return input.gallerySpecs.map(g => ({
      archetype: 'A14',
      kicker: g.kicker,
      title: g.title,
      dataKey: g.dataKey,
    }));
  }
  if (input.hasPhotos || input.dataAvailability?.hasPhotos) {
    return [{ archetype: 'A14', kicker: 'Gallery', title: '건물 사진', dataKey: 'gallery' }];
  }
  return [];
}

/**
 * Basic IM (credeal_basic 프리셋) 전용 표준 9섹션 시퀀스 생성기
 * docs/impipe/basic-im-guide.md §2 및 AGENTS.md Rule 47 준수
 *
 * 시퀀스는 basic-im-contract.ts의 BASIC_IM_SLIDE_CONTRACT에서 선언적으로 생성됩니다.
 * 스펙 변경 시 계약 파일만 수정하면 됩니다.
 */
function buildBasicDeckSequence(input: DeckSequenceInput): SlideSpec[] {
  const da = input.dataAvailability ?? {};
  const gallerySlides = buildGallerySlideSpecs(input);
  const posture = input.posture ?? 'income';

  // 계약에서 시퀀스 선언적 생성
  const sequence: SlideSpec[] = [];

  // R3/R7: 중개인 투자 포인트는 A02(요약)에, 규제 메모는 A04/A06(토지)에 흡수.
  // 별도 슬라이드는 지구단위계획·도면 이미지(A14, 토지 뒤)와 인근 시세 비교(A26, 수익률 뒤/비수익형은 토지 뒤)만 조건부 삽입.
  const regImages = da.hasBrokerRegulationImages === true && da.hasBrokerRegulation !== false;
  const compsAfterSeq = posture === 'income'
    ? BASIC_IM_OPTIONAL_SLIDES.brokerComps.afterSeq
    : BASIC_IM_OPTIONAL_SLIDES.brokerRegulationImages.afterSeq;
  const pushBrokerSlides = (seq: number): void => {
    const o = BASIC_IM_OPTIONAL_SLIDES;
    if (input.layoutProfile === 'v2.5' && seq === 5) {
      if (posture === 'development') {
        sequence.push({
          archetype: 'A29',
          kicker: 'DEVELOPMENT SCALE',
          title: '개발 규모·필지 및 명도 검토',
          dataKey: 'devParcel',
        });
      } else if (posture === 'trading') {
        if (da.hasRentRoll === true) {
          sequence.push({
            archetype: 'A24',
            kicker: 'RENT ROLL & EXPIRY',
            title: '층별 임대차 현황 및 계약 만기',
            dataKey: 'rentRoll',
          });
        }
        sequence.push({
          archetype: 'A26',
          kicker: 'VALUE-ADD & COMPS',
          title: '가격 근거 및 가치개선 실사',
          dataKey: 'tradingValueAdd',
        });
      } else if (posture === 'operating') {
        sequence.push({
          archetype: 'A30',
          kicker: 'OPERATING PERFORMANCE',
          title: '운영 실적 및 운영 구조',
          dataKey: 'hotelOps',
        });
      }
    }
    if (seq === o.expectedRentRoll.afterSeq && (input.hasExpectedRentRoll || (da as any).hasExpectedRentRoll === true)) {
      sequence.push({ archetype: o.expectedRentRoll.archetype, kicker: 'Expected Rent Roll', title: o.expectedRentRoll.label, dataKey: o.expectedRentRoll.dataKey });
    }
    if (seq === o.brokerRegulationImages.afterSeq && regImages) {
      sequence.push({ archetype: o.brokerRegulationImages.archetype, kicker: 'Plan Drawings', title: o.brokerRegulationImages.label, dataKey: o.brokerRegulationImages.dataKey });
    }
    if (seq === compsAfterSeq && da.hasBrokerComps === true && !(input.layoutProfile === 'v2.5' && posture === 'trading')) {
      sequence.push({ archetype: o.brokerComps.archetype, kicker: 'Market Comps', title: o.brokerComps.label, dataKey: o.brokerComps.dataKey });
    }
  };

  for (const slot of BASIC_IM_SLIDE_CONTRACT) {
    // 필수 여부 판정: income 전용 슬롯은 income 포스처에서만 포함
    // 단, owner_occupied에서도 렌트롤(A24)은 hasRentRoll이면 공실 현황으로 포함 (D45)
    // v2.5 사옥형(owner_occupied): rentRoll 슬롯을 A28(hqOccupancy)로 대체 + 조건부 hqCostCompare 삽입
    if (input.layoutProfile === 'v2.5' && posture === 'owner_occupied' && slot.dataKey === 'rentRoll') {
      sequence.push({
        archetype: 'A28',
        kicker: 'HQ OCCUPANCY',
        title: '점유·인도 및 공간 활용',
        dataKey: 'hqOccupancy',
      });
      if (da.hasHqBenchmarkRent === true) {
        sequence.push({
          archetype: 'A23',
          kicker: 'HQ COST COMPARE',
          title: '사옥 매입 검토를 위한 임차 기준비용',
          dataKey: 'hqCostCompare',
        });
      }
      pushBrokerSlides(slot.seq);
      continue;
    }

    if (slot.required === 'income' && posture !== 'income') {
      const hasExplicitExpectedRentRoll = Boolean(
        input.hasExpectedRentRoll || (da as any).hasExpectedRentRoll === true,
      );
      const isOwnerRentRoll = posture === 'owner_occupied'
        && slot.dataKey === 'rentRoll'
        && da.hasRentRoll !== false;
      const isBrokerExpectedYieldFlow =
        hasExplicitExpectedRentRoll &&
        (slot.dataKey === 'rentRoll' || slot.dataKey === 'yieldFormula');
      if (!isOwnerRentRoll && !isBrokerExpectedYieldFlow) continue;
    }
    if (slot.required === false) {
      // F-04: Basic IM에서는 갤러리 슬라이드를 무조건 포함하여 9면을 보장 (사진 없으면 플레이스홀더)
      // if (slot.condition === 'hasPhotos' && !input.hasPhotos && gallerySlides.length === 0) continue;
    }

    // 렌트롤: M4 — Basic IM 정규 9면 보장을 위해 hasRentRoll=false라도 드롭하지 않고 실사 대체 카드 유지
    // (slot.dataKey === 'rentRoll' retains A24 in canonical sequence)

    // 갤러리: gallerySlides가 있으면 그것을 사용 (Basic IM은 최대 2장 캡, 사진 없어도 실사 카드로 전 포스처 최소 면수 보장)
    if (slot.dataKey === 'gallery') {
      if (gallerySlides.length > 0) {
        const cappedGallery = gallerySlides.slice(0, 2);
        sequence.push(...cappedGallery);
      } else {
        sequence.push({ archetype: slot.archetype, kicker: 'Gallery', title: slot.label, dataKey: slot.dataKey });
      }
      continue;
    }

    // 토지 정보 슬라이드: 지적도가 있으면 A06으로 좌측 지적도 + 우측 토지 정보 통합
    if (slot.dataKey === 'rentRoll' && (input.rentRollSlideCount ?? 1) > 1) {
      const rrCount = Math.min(input.rentRollSlideCount ?? 1, 3);
      for (let p = 0; p < rrCount; p++) {
        sequence.push({
          archetype: slot.archetype,
          kicker: slot.label,
          title: `${slot.label} (${p + 1}/${rrCount})`,
          dataKey: p === 0 ? 'rentRoll' : `rentRoll_${p}`,
        });
      }
      pushBrokerSlides(slot.seq);
      continue;
    }
    if (slot.dataKey === 'land' && da.hasCadastralMap) {
      sequence.push({
        archetype: 'A06',
        kicker: 'Land & Cadastral',
        title: '토지 정보',
        dataKey: 'land',
      });
      // 지적도가 토지에 단일 슬라이드로 통합되었으므로 중복 A06 슬라이드 미생성
      pushBrokerSlides(slot.seq);
      continue;
    }

    sequence.push({
      archetype: slot.archetype,
      kicker: slot.dataKey === 'cover' ? 'INVESTMENT MEMORANDUM' : slot.label,
      title: slot.label,
      dataKey: slot.dataKey,
    });

    // 지적도: land에 통합되지 않은 경우(예: 지적도만 별도 요청)에만 조건부 삽입
    if (slot.seq === BASIC_IM_OPTIONAL_SLIDES.cadastralMap.afterSeq && da.hasCadastralMap && slot.dataKey !== 'land') {
      const cad = BASIC_IM_OPTIONAL_SLIDES.cadastralMap;
      sequence.push({ archetype: cad.archetype, kicker: 'Cadastral', title: cad.label, dataKey: cad.dataKey });
    }

    pushBrokerSlides(slot.seq);
  }

  // B11 Fix: 루프 종료 후 바운드 체크 — BASIC_IM_BOUNDS.maxSlides 초과 시 비필수(갤러리/지적도) 슬라이드 우선 절삭
  // 헌법 보호: cover, summary, building, location, land, rentRoll(A24), yieldFormula(A23), closing(A10)은 절대 pop하지 않음
  // D4/D8: 중개인이 입력한 면(투자 포인트·규제·도면·시세)도 보호 — 입력한 내용이 조용히 사라지면 안 된다
  let filtered = sequence.filter(s => !s.suppress);
  if (filtered.length > BASIC_IM_BOUNDS.maxSlides) {
    const requiredDataKeys = new Set<string>([
      'cover', 'summary', 'building', 'location', 'land', 'hqOccupancy', 'hqCostCompare', 'devParcel', 'tradingValueAdd', 'hotelOps', 'closing',
      ...BASIC_IM_BROKER_SLIDE_KEYS,
      ...(posture === 'income' ? ['rentRoll', 'rentRoll_1', 'rentRoll_2', 'yieldFormula'] : []),
      'gallery_0', 'gallery_1',
    ]);

    while (filtered.length > BASIC_IM_BOUNDS.maxSlides) {
      let trimIdx = -1;
      for (let i = filtered.length - 1; i >= 0; i--) {
        if (!requiredDataKeys.has(filtered[i].dataKey)) {
          trimIdx = i;
          break;
        }
      }
      if (trimIdx === -1) {
        // 더 이상 절삭 가능한 비필수 슬라이드가 없음 (보호 유지)
        break;
      }
      filtered.splice(trimIdx, 1);
    }
  }

  return filtered;
}

export function buildDeckSequence(input: DeckSequenceInput): SlideSpec[] {
  // D29 BL-1: D등급 발행 전면 차단 (ONTOLOGY_V0.5_SPEC §6.3 — D = 발행 불가)
  if (input.grade === 'D') {
    throw new Error('[G30] D등급은 발행할 수 없습니다');
  }

  // Basic IM (credeal_basic 프리셋): 전용 9섹션 시퀀스 반환 (Rule 47)
  if (input.preset === 'credeal_basic') {
    return buildBasicDeckSequence(input);
  }

  // Pro IM (ReleaseTier.PRO, credeal_pro preset, or isPro flag): 전용 5대 챕터 30+면 시퀀스 반환
  if ((input as any).isPro || (input as any).proMode || input.preset === 'credeal_pro' || (input.releaseTier as string) === 'pro') {
    return buildProDeckSequence(input);
  }

  const gallerySlides = buildGallerySlideSpecs(input);
  const sequence: SlideSpec[] = [];
  const da = input.dataAvailability ?? {};

  // ══════════════════════════════════════════════════
  // 골디락스 12p 필수 구성 (IM_STANDARD_수익형.md §4.1)
  // ══════════════════════════════════════════════════

  // p1: 표지
  sequence.push({ archetype: 'A01', kicker: 'INVESTMENT MEMORANDUM', title: '표지', dataKey: 'cover' });

  // 갤러리 (사진 있으면 p10-11 역할)
  sequence.push(...gallerySlides);

  // p2: 한 장 요약
  sequence.push({ archetype: 'A02', kicker: 'Summary', title: '핵심 투자 지표 요약', dataKey: 'summary' });

  // p4: 입지 (지도 + 접근성)
  sequence.push({ archetype: 'A06', kicker: 'Location', title: '입지 분석', dataKey: 'location' });

  // p3/p5: 토지 + 건물
  sequence.push({ archetype: 'A04', kicker: 'Land', title: '토지 현황', dataKey: 'land' });
  sequence.push({ archetype: 'A04', kicker: 'Building', title: '건물 개요', dataKey: 'building' });

  // ── 포스처별 본문 슬라이드 ──
  // D34 T3-RR-01 → D15(92d04c2): rentRoll은 hasRentRoll === true 일 때만 추가
  //   (undefined = 데이터 미확인 → 빈 렌트롤 슬라이드 방지, Rule 34. 프로덕션 생산자는 항상 boolean 명시)
  const addRentRoll = input.dataAvailability?.hasRentRoll === true;
  // A22 건축 입면 셋백 스태킹 플랜: hasStackingPlan 유무에 따라 추가
  const addStackingPlan = input.dataAvailability?.hasStackingPlan === true;

  switch (input.posture) {
    case 'income':
      // D41 B3: Comps는 hasComparables 플래그에 의해 조건부 추가 (Rule 9)
      const addComps = input.dataAvailability?.hasComparables === true;

      // §15.3 income 아키타입 분기 — D30 BL-3: CATALOG_RULES L02 정본 재배정
      switch (input.incomeArchetype) {
        case 'R-INC-02': // 가치 상승 여력형
          if (addRentRoll) sequence.push({ archetype: 'A03', kicker: 'Rent Roll', title: '층별 임대차 현황', dataKey: 'rentRoll' });
          if (addStackingPlan) sequence.push({ archetype: 'A22', kicker: 'Stacking Plan', title: '스태킹 플랜', dataKey: 'stackingPlan' });
          sequence.push({ archetype: 'A05', kicker: 'Value-Add', title: '가치 상승 실행 계획', dataKey: 'valueAdd' });
          sequence.push({ archetype: 'A04', kicker: 'FAR', title: '용적률 여유', dataKey: 'farUpside' });
          if (addComps) sequence.push({ archetype: 'A03', kicker: 'Comps', title: '비교사례', dataKey: 'comps' });
          break;
        case 'R-INC-04': // 임대료 정상화형
          if (addRentRoll) sequence.push({ archetype: 'A03', kicker: 'Rent Roll', title: '층별 임대차 현황', dataKey: 'rentRoll' });
          if (addStackingPlan) sequence.push({ archetype: 'A22', kicker: 'Stacking Plan', title: '스태킹 플랜', dataKey: 'stackingPlan' });
          sequence.push({ archetype: 'A05', kicker: 'Rent Gap', title: '임대료 정상화 경로', dataKey: 'rentGap' });
          sequence.push({ archetype: 'A05', kicker: 'Upside', title: '갱신 인상 시나리오', dataKey: 'upside' });
          if (addComps) sequence.push({ archetype: 'A03', kicker: 'Comps', title: '비교사례', dataKey: 'comps' });
          break;
        case 'R-INC-05': // 공실 해소형
          if (addRentRoll) sequence.push({ archetype: 'A03', kicker: 'Rent Roll', title: '층별 임대차 현황', dataKey: 'rentRoll' });
          if (addStackingPlan) sequence.push({ archetype: 'A22', kicker: 'Stacking Plan', title: '스태킹 플랜', dataKey: 'stackingPlan' });
          sequence.push({ archetype: 'A04', kicker: 'Vacancy', title: '공실 원인·유치 전략', dataKey: 'vacancy' });
          sequence.push({ archetype: 'A05', kicker: 'Leasing', title: '임차 유치 시나리오', dataKey: 'leasing' });
          if (addComps) sequence.push({ archetype: 'A03', kicker: 'Comps', title: '비교사례', dataKey: 'comps' });
          break;
        case 'R-INC-06': // 리모델링형
          if (addRentRoll) sequence.push({ archetype: 'A03', kicker: 'Rent Roll', title: '층별 임대차 현황', dataKey: 'rentRoll' });
          if (addStackingPlan) sequence.push({ archetype: 'A22', kicker: 'Stacking Plan', title: '스태킹 플랜', dataKey: 'stackingPlan' });
          sequence.push({ archetype: 'A04', kicker: 'Current', title: '현황', dataKey: 'current' });
          sequence.push({ archetype: 'A05', kicker: 'Remodel', title: '리모델링 전후 수익 비교', dataKey: 'remodel' });
          if (addComps) sequence.push({ archetype: 'A03', kicker: 'Comps', title: '비교사례', dataKey: 'comps' });
          break;
        case 'R-INC-01': // 임대 안정형 (기본)
        default:
          if (addRentRoll) sequence.push({ archetype: 'A03', kicker: 'Rent Roll', title: '층별 임대차 현황', dataKey: 'rentRoll' });
          if (addStackingPlan) sequence.push({ archetype: 'A22', kicker: 'Stacking Plan', title: '스태킹 플랜', dataKey: 'stackingPlan' });
          sequence.push({ archetype: 'A04', kicker: 'Stability', title: '임대안정성', dataKey: 'stability' });
          sequence.push({ archetype: 'A05', kicker: 'Profit', title: '수익구조', dataKey: 'profit' });
          if (addComps) sequence.push({ archetype: 'A03', kicker: 'Comps', title: '비교사례', dataKey: 'comps' });
          break;
      }
      break;
    case 'owner_occupied':
      sequence.push({ archetype: 'A04', kicker: 'Plan', title: '사용계획', dataKey: 'plan' });
      sequence.push({ archetype: 'A08', kicker: 'Vs Lease', title: '자가비교', dataKey: 'vsLease' });
      sequence.push({ archetype: 'A06', kicker: 'Commute', title: '통근·접근성', dataKey: 'commute' });
      sequence.push({ archetype: 'A04', kicker: 'Value', title: '자산가치', dataKey: 'value' });
      break;
    case 'development':
      sequence.push({ archetype: 'A04', kicker: 'Land Detail', title: '토지상세', dataKey: 'landDetail' });
      sequence.push({ archetype: 'A05', kicker: 'Scale', title: '신축규모', dataKey: 'scale' });
      sequence.push({ archetype: 'A04', kicker: 'Eviction', title: '명도', dataKey: 'eviction' });
      sequence.push({ archetype: 'A08', kicker: 'Cost', title: '투입비용', dataKey: 'cost' });
      if (addStackingPlan) {
        sequence.push({ archetype: 'A22', kicker: 'Stacking', title: '스태킹', dataKey: 'stackingPlan' });
      } else {
        sequence.push({ archetype: 'A17', kicker: 'Stacking', title: '스태킹', dataKey: 'stacking' });
      }
      sequence.push({ archetype: 'A05', kicker: 'Feasibility', title: '사업수지', dataKey: 'feasibility' });
      break;
    case 'operating':
      sequence.push({ archetype: 'A13', kicker: 'KPI', title: '운영지표', dataKey: 'kpi' });
      sequence.push({ archetype: 'A05', kicker: 'Revenue', title: '매출', dataKey: 'revenue' });
      sequence.push({ archetype: 'A05', kicker: 'Seasonality', title: '계절성', dataKey: 'seasonality' });
      sequence.push({ archetype: 'A04', kicker: 'Operator', title: '운영사', dataKey: 'operator' });
      break;
    case 'trading':
      sequence.push({ archetype: 'A03', kicker: 'Comps', title: '비교사례', dataKey: 'comps' });
      sequence.push({ archetype: 'A05', kicker: 'Trend', title: '거래동향', dataKey: 'trend' });
      sequence.push({ archetype: 'A04', kicker: 'Turnover', title: '회전율', dataKey: 'turnover' });
      sequence.push({ archetype: 'A04', kicker: 'Price', title: '가격', dataKey: 'price' });
      break;
  }

  // ══════════════════════════════════════════════════
  // Grade 기반 재무 확장 슬라이드
  // D37 P0-3: releaseTier가 있으면 tier 기반으로 면 허용 판단
  // ══════════════════════════════════════════════════

  const tierConfig = input.releaseTier
    ? getTierAllowedSections(input.releaseTier)
    : { allowFinancials: true, allowScenario: true, allowValueAdd: true, allowRentGap: true, maxBodyPages: 16 };

  if (tierConfig.allowFinancials && input.posture === 'income') {
    if (input.grade === 'A') {
      // A등급: 자본구조 + DCF + 민감도 + 총수익률 + 대출 + 세금
      sequence.push({ archetype: 'A16', kicker: 'Capital', title: '자본구조', dataKey: 'capital' });
      sequence.push({ archetype: 'A05', kicker: 'DCF', title: 'DCF 분석', dataKey: 'dcf' });
      sequence.push({ archetype: 'A05', kicker: 'Sensitivity', title: '수익률 민감도', dataKey: 'sensitivity' });
      sequence.push({ archetype: 'A05', kicker: 'Total Return', title: '총수익률', dataKey: 'totalReturn' });
      sequence.push({ archetype: 'A08', kicker: 'Loan', title: '대출 시나리오', dataKey: 'loan', suppress: input.hasViolation });
      sequence.push({ archetype: 'A08', kicker: 'Tax', title: '세금 추정', dataKey: 'tax' });
    } else if (input.grade === 'B') {
      // B등급: 자본구조 + 총수익률만
      sequence.push({ archetype: 'A16', kicker: 'Capital', title: '자본구조', dataKey: 'capital' });
      sequence.push({ archetype: 'A05', kicker: 'Total Return', title: '총수익률', dataKey: 'totalReturn' });
    }
  }
  // tier가 fact_om 이하이거나 allowFinancials=false이면 재무 슬라이드 전량 생략

  // ══════════════════════════════════════════════════
  // 데이터 가용성 기반 권장 면 동적 추가 (12→20p)
  // ══════════════════════════════════════════════════

  // 공부 발췌 (건축물대장 + 토지이용계획 둘 다 있을 때)
  if (da.hasBuildingRegister && da.hasLandUsePlan) {
    sequence.push({ archetype: 'A04', kicker: 'Records', title: '공부 발췌', dataKey: 'publicRecords', placement: 'appendix' });
  }

  // 권리관계 (등기부 있을 때)
  if (da.hasRegistryData) {
    sequence.push({ archetype: 'A04', kicker: 'Title', title: '권리관계', dataKey: 'titleRights', placement: 'appendix' });
  }

  // 지적도 (WMS 이미지 있을 때)
  if (da.hasCadastralMap) {
    sequence.push({ archetype: 'A06', kicker: 'Cadastral', title: '지적도', dataKey: 'cadastralMap', placement: 'appendix' });
  }

  // 상권 분석 (상권 데이터 있을 때)
  if (da.hasCommercialDistrict) {
    sequence.push({ archetype: 'A04', kicker: 'District', title: '상권 분석', dataKey: 'commercialDistrict', placement: 'appendix' });
  }

  // ── 공통 마감 (항상 마지막) ──
  sequence.push({ archetype: 'A15', kicker: 'Thesis', title: '투자 논거', dataKey: 'thesis', placement: 'closing' });
  sequence.push({ archetype: 'A07', kicker: 'Risk', title: '리스크', dataKey: 'risk', placement: 'closing' });
  sequence.push({ archetype: 'A18', kicker: 'Checklist', title: '실사 체크리스트', dataKey: 'checklist', placement: 'closing' });
  sequence.push({ archetype: 'A09', kicker: 'Process', title: '진행 절차', dataKey: 'process', placement: 'closing' });
  sequence.push({ archetype: 'A10', kicker: 'Closing', title: '마감', dataKey: 'closing', placement: 'closing' });

  // ── D37 P0-7: body/appendix 이원화 절삭 ──
  const active = sequence.filter(s => !s.suppress);

  // 부록은 본문 면수에서 제외
  const bodySlides = active.filter(s => s.placement !== 'appendix');
  const appendixSlides = active.filter(s => s.placement === 'appendix');

  const PAGE_RECOMMENDED = 12; // D33 S-2: 정본 §3.1 기준
  const PAGE_HARD_LIMIT = THRESHOLDS.PAGE_HARD_LIMIT;  // D33 S-2: 절대 상한 (정본 §3.1 — 기존 20 폐기)

  let finalBody = bodySlides;

  if (bodySlides.length > PAGE_RECOMMENDED) {
    // 보호 키는 절삭에서 제외 (titleRights는 appendix이므로 제외)
    // D45: building(건물 개요)은 basic-im-guide.md §2 필수 스펙이므로 보호 대상에 추가
    const protectedKeys = new Set(['cover', 'summary', 'closing', 'risk', 'checklist', 'process', 'thesis', 'location', 'building']);
    const protectedSlides = bodySlides.filter(s => protectedKeys.has(s.dataKey));
    const optionalSlides = bodySlides.filter(s => !protectedKeys.has(s.dataKey));
    const effectiveLimit = tierConfig?.maxBodyPages ?? PAGE_HARD_LIMIT;
    // D39: 사옥형 포스처는 PAGE_HARD_LIMIT(16) 이내의 본문(15면) 전량을 보존
    const targetLimit = (input.posture === 'owner_occupied' && effectiveLimit >= 12)
      ? Math.min(PAGE_HARD_LIMIT, Math.max(effectiveLimit, bodySlides.length))
      : effectiveLimit;
    const budget = targetLimit - protectedSlides.length;

    if (budget < 0) {
      // 보호 키만으로도 상한 초과 — 구조 오류
      throw new Error(`[deck-sequencer] 보호 키(${protectedSlides.length}면)가 PAGE_HARD_LIMIT(${PAGE_HARD_LIMIT})을 초과합니다`);
    }

    const SLIDE_PRIORITY: Record<string, number> = {
      // Priority 1 (highest): Core financial analysis & posture signature
      dcf: 1, sensitivity: 1, capital: 1,
      totalReturn: input.posture === 'owner_occupied' ? 3 : 1,
      plan: 1, vsLease: 1, commute: 1, value: 1, // 사옥형 4대 핵심 슬라이드 Priority 1
      yieldFormula: 1, // Basic IM 투자수익률 산식 Priority 1
      // Priority 2: Key property data & posture-specific core slides
      profit: 2, rentRoll: 2, stackingPlan: 2, stability: 2,
      gallery: 2, gallery2: 2,
      feasibility: 2, scale: 2, eviction: 2, cost: 2, stacking: 2,
      kpi: 2, revenue: 2, seasonality: 2, operator: 2,
      comps: 2, trend: 2, turnover: 2, price: 2,
      land: 2, building: 2, // 토지·건물 개요는 필수 물리 스펙이므로 Priority 2 보존
      // Priority 3: Context & supporting (사옥형에서는 실입주 핵심이므로 2 부여)
      // location: protected (지도는 모든 포스처에서 필수 — protectedKeys에서 관리)
      // Priority 4 (lowest): Secondary items
      loan: 4, tax: 4,
    };

    // Sort by priority, keeping original index for tie-breaking
    const indexed = optionalSlides.map((s, i) => ({ slide: s, originalIndex: i, priority: SLIDE_PRIORITY[s.dataKey] ?? 3 }));
    indexed.sort((a, b) => a.priority - b.priority || a.originalIndex - b.originalIndex);
    const kept = indexed.slice(0, budget);
    kept.sort((a, b) => a.originalIndex - b.originalIndex); // Restore presentation order
    const keptOptional = kept.map(k => k.slide);

    const keptKeys = new Set([
      ...protectedSlides.map(s => s.dataKey),
      ...keptOptional.map(s => s.dataKey),
    ]);
    finalBody = bodySlides.filter(s => keptKeys.has(s.dataKey));

    if (finalBody.length < bodySlides.length) {
      log.warn(`[deck-sequencer] goldilocks: 본문 ${bodySlides.length}면 → ${finalBody.length}면 절삭 (부록 ${appendixSlides.length}면 분리)`);
    }
  }

  // V5 감사 §4.2 시정: 본문 절대 상한 초과 시 빌드 중단
  if (finalBody.length > PAGE_HARD_LIMIT) {
    throw new Error(
      `[deck-sequencer] PAGE_HARD_LIMIT(${PAGE_HARD_LIMIT}) 초과: 본문 ${finalBody.length}면. ` +
      `편성 예산을 확인하세요. 면 목록: ${finalBody.map(s => s.dataKey).join(', ')}`
    );
  }

  // 본문 + 부록 합산 반환 (부록은 본문 뒤에 배치)
  return [...finalBody, ...appendixSlides];
}

export const PAGE_HARD_LIMIT = THRESHOLDS.PAGE_HARD_LIMIT;

export {
  buildProDeckSequence,
  PRO_PAGE_HARD_LIMIT,
  PRO_PAGE_MIN_LIMIT,
  PRO_PAGE_TARGET,
} from './pro-deck-sequencer';

