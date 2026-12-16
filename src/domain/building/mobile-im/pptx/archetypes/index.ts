import { buildA01Cover } from './a01-cover';
import { buildA02StatGrid } from './a02-stat-grid';
import { buildA03LargeTable } from './a03-large-table';
import { buildA04Asymmetric75 } from './a04-asymmetric-7-5';
import { buildA05Asymmetric74 } from './a05-asymmetric-7-4';
import { buildA06Diagram } from './a06-diagram';
import { buildA07ThreeBlock } from './a07-three-block';
import { buildA08DualTable } from './a08-dual-table';
import { buildA09Process } from './a09-process';
import { buildA10Closing } from './a10-closing';
import { buildA11RoomSpec } from './a11-room-spec';
import { buildA12Ownership } from './a12-ownership';
import { buildA13Operating } from './a13-operating';
import { buildA14Gallery } from './a14-gallery';
import { buildA15Thesis } from './a15-thesis';
import { buildA16InvestmentStructure } from './a16-investment-structure';
import { buildA17PreCompletionMarketing } from './a17-pre-completion-marketing';
import { buildA18Checklist } from './a18-checklist'; // D30 M-11
import { buildA22StackingPlan } from './a22-stacking-plan';
import { buildA23YieldFormula } from './a23-yield-formula';
import { buildA24RentrollStacking } from './a24-rentroll-stacking';
import { buildA25ChapterDivider } from './a25-chapter-divider';
import { buildA26BrokerExtras } from './a26-broker-extras';
import { buildA27LandUsePlan } from './a27-land-use-plan';
import { buildA28HqOccupancy } from './a28-hq-occupancy';
import { buildA29DevParcel } from './a29-dev-parcel';
import { buildA30HotelOps } from './a30-hotel-ops';

export * from './a01-cover'; // For Types
export { buildA15Thesis, type ThesisPillar } from './a15-thesis';
export { buildA16InvestmentStructure } from './a16-investment-structure';
export { buildA17PreCompletionMarketing } from './a17-pre-completion-marketing';
export { buildA22StackingPlan } from './a22-stacking-plan';
export { buildA24RentrollStacking } from './a24-rentroll-stacking';
export { buildA25ChapterDivider, type ChapterDividerData } from './a25-chapter-divider';
export { buildA27LandUsePlan } from './a27-land-use-plan';

/** A19 Pro 개발 분석 스텁 */
export function buildA19DevelopmentAnalysis(input: any) {
  return { slide: null as any, warnings: ['A19 개발 분석 아키타입은 현재 예약 상태입니다.'], suppress: true };
}

/** A20 Pro 매각 전략 스텁 */
export function buildA20ExitStrategy(input: any) {
  return { slide: null as any, warnings: ['A20 매각 전략 아키타입은 현재 예약 상태입니다.'], suppress: true };
}

/** A21 Pro 부록 스텁 */
export function buildA21DueDiligenceAnnex(input: any) {
  return { slide: null as any, warnings: ['A21 부록 아키타입은 현재 예약 상태입니다.'], suppress: true };
}

/** D30 M-17: SLIDE_ARCHETYPE_REGISTRY — PPTX 빌더 레지스트리 (편성 완전 지원)
 * archetype-registry.ts의 ALL_ARCHETYPES와 100% 매핑 */
export const SLIDE_ARCHETYPE_REGISTRY: Record<string, any> = {
  A01: buildA01Cover,
  A02: buildA02StatGrid,
  A03: buildA03LargeTable,
  A04: buildA04Asymmetric75,
  A05: buildA05Asymmetric74,
  A06: buildA06Diagram,
  A07: buildA07ThreeBlock,
  A08: buildA08DualTable,
  A09: buildA09Process,
  A10: buildA10Closing,
  A11: buildA11RoomSpec,
  A12: buildA12Ownership,
  A13: buildA13Operating,
  A14: buildA14Gallery,
  A15: buildA15Thesis,
  A16: buildA16InvestmentStructure,
  A17: buildA17PreCompletionMarketing,
  A18: buildA18Checklist, // D30 M-11
  A19: buildA19DevelopmentAnalysis,
  A20: buildA20ExitStrategy,
  A21: buildA21DueDiligenceAnnex,
  A22: buildA22StackingPlan,
  A23: buildA23YieldFormula, // Basic IM 투자수익률 산식
  A24: buildA24RentrollStacking,
  A25: buildA25ChapterDivider,
  A26: buildA26BrokerExtras, // D4/D8: Basic IM 중개인 제공 정보 면 (시세 비교)
  A27: buildA27LandUsePlan, // R6: Basic IM 토지이용계획확인원 양식 토지 면
  A27_LAND_USE_PLAN: buildA27LandUsePlan,
  A28: buildA28HqOccupancy, // Phase C Wave C2a: 사옥형 점유·인도 및 공간 활용
  A29: buildA29DevParcel,   // Phase C Wave C2b: 개발형 개발 규모·필지 및 명도 검토
  A30: buildA30HotelOps,    // Phase C Wave C2b: 운영형 운영 실적 및 운영 구조
};

/** @deprecated D30 M-17: SLIDE_ARCHETYPE_REGISTRY로 개명됨 */
export const ARCHETYPE_REGISTRY = SLIDE_ARCHETYPE_REGISTRY;
