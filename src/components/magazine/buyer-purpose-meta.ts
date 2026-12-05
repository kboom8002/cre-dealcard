/**
 * src/components/magazine/buyer-purpose-meta.ts — 2계층 예산·주체 × 4대 매수 목적 SSOT (WP-M7: M7.1)
 *
 * 뷰어 번들 격리 규칙 준수: `@/domain/*` 런타임 import 금지.
 * `src/domain/magazine/subscriber-profile.ts`에서 re-export 한다.
 */

export type BudgetEntityTier = 'tier1_individual_30_100' | 'tier2_corp_100_500';
export type BuyerPurposeKind = 'rental_income' | 'self_use' | 'value_add' | 'family_hold';
export type BuyerJourneyStage = 'exploring' | 'reviewing' | 'contracting' | 'holding';

export const BUDGET_ENTITY_TIER_OPTIONS: readonly {
  id: BudgetEntityTier;
  label: string;
  shortLabel: string;
  copyMode: 'simple' | 'standard';
  caseExampleSummary: string;
}[] = [
  {
    id: 'tier1_individual_30_100',
    label: '30~100억 개인 · 은퇴 자산관리',
    shortLabel: '30~100억 개인',
    copyMode: 'simple',
    caseExampleSummary: '역세권 30~100억 규모 근린생활시설 개인 매수·단순 명도/임대료 중심 사례',
  },
  {
    id: 'tier2_corp_100_500',
    label: '100~500억 법인 · 사옥·병원',
    shortLabel: '100~500억 법인',
    copyMode: 'standard',
    caseExampleSummary: '100~500억 규모 법인 사옥·메디컬 빌딩 및 과밀/복합건물 세무 점검 사례',
  },
] as const;

export const BUYER_PURPOSE_OPTIONS: readonly {
  id: BuyerPurposeKind;
  label: string;
  replyDocumentName: string;
  replyPromptText: string;
}[] = [
  {
    id: 'rental_income',
    label: '안정 임대소득',
    replyDocumentName: '층별 월세 수납표',
    replyPromptText: '검토 중인 매물의 실제 ‘층별 월세 수납표’가 필요하시면 답장이나 문의로 요청해 주세요.',
  },
  {
    id: 'self_use',
    label: '사옥·의원 실사용',
    replyDocumentName: '인도 가능일 현황',
    replyPromptText: '입주 희망 시기에 맞춘 ‘기존 세입자 인도 가능일 현황’ 확인을 원하시면 요청해 주세요.',
  },
  {
    id: 'value_add',
    label: '리모델링·밸류애드',
    replyDocumentName: '공사 범위별 견적표',
    replyPromptText: '외관·설비 수선 검토를 위한 ‘공사 범위별 참고 견적표’ 비교가 필요하시면 답장으로 알려주세요.',
  },
  {
    id: 'family_hold',
    label: '가족 장기보유·승계',
    replyDocumentName: '지분·관리 약정 기준',
    replyPromptText: '공동·가족 법인 보유 시 확인해야 할 ‘지분·관리 약정 체크 기준’ 자료를 원하시면 요청해 주세요.',
  },
] as const;

export function buildPurposeDocumentReplyPrompt(
  purpose?: BuyerPurposeKind | null,
  tier?: BudgetEntityTier | null,
): string {
  const purposeMeta = BUYER_PURPOSE_OPTIONS.find((p) => p.id === purpose);
  const tierMeta = BUDGET_ENTITY_TIER_OPTIONS.find((t) => t.id === tier);
  const docPrompt =
    purposeMeta?.replyPromptText ??
    '검토 중인 지번이나 매물이 있으시면 1:1 비공개 세무·적정시세 약식 진단을 신청해 보세요.';
  if (!tierMeta) return docPrompt;
  return `[${tierMeta.shortLabel} 맞춤 안내] ${docPrompt}`;
}
