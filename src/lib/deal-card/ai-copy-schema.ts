/**
 * @file src/lib/deal-card/ai-copy-schema.ts
 * @description 딜카드 한 줄 제목(<=22자) + 장점 3줄 + 예비 후보(총 6~8개) 실제 AI 생성 스키마
 */
import { z } from 'zod';
import {
  DEAL_CARD_POINT_AXES,
  DealCardPointAxisSchema,
  DealCardPostureSchema,
  type DealCardPointAxis,
} from './card4-schema';
import { DEAL_CARD_LINE_MAX } from './copy-limits';
import { DEAL_CARD_COPY_SYSTEM } from '@/ai/prompts/broker-deal-card';
import type { ExtractedPrivateEntities } from './private-entity-extractor';
import type { LlmMemoStructuredFacts } from './llm-memo-facts-extractor';

export { DEAL_CARD_POINT_AXES, DealCardPointAxisSchema, type DealCardPointAxis };

export const dealCardAiCopyModeSchema = z.enum(['headline', 'points', 'both']);
export type DealCardAiCopyMode = z.infer<typeof dealCardAiCopyModeSchema>;

export const dealCardPointCandidateSchema = z.object({
  text: z.string().min(2).max(DEAL_CARD_LINE_MAX),
  axis: DealCardPointAxisSchema,
  recommended: z.boolean(),
  allowedSlots: z.array(z.number().int().min(0).max(2)).optional(),
});
export type DealCardPointCandidate = z.infer<typeof dealCardPointCandidateSchema>;

export const dealCardAiCopyRequestSchema = z.object({
  mode: dealCardAiCopyModeSchema.default('both'),
  posture: DealCardPostureSchema.default('income'),
  region: z.string().trim().max(60).optional().default(''),
  use: z.string().trim().max(60).optional().default(''),
  area: z.string().trim().max(60).optional().default(''),
  priceBand: z.string().trim().max(60).optional().default(''),
  currentHeadline: z.string().trim().max(100).optional().default(''),
  avoidHeadlines: z.array(z.string().trim().max(100)).max(10).optional().default([]),
  currentPoints: z.array(z.string().trim().max(120)).max(5).optional().default([]),
  avoidPoints: z.array(z.string().trim().max(100)).max(12).optional().default([]),
  candidateCount: z.number().int().min(3).max(8).optional().default(6),
  /** 메모 최초 생성 여부: true면 파서 초안을 앵커링/회피 목록에 넣지 않음 */
  isInitialGeneration: z.boolean().optional().default(false),
  /** 중개인 전용 비공개 지번/도로명 조회 문자열 — 공공데이터 보강에만 사용되며 고객 공개 카드에 저장되지 않음 */
  privateAddressQuery: z.string().trim().max(200).optional(),
  /** 중개인 전용 비공개 메모 원문 — 병렬 JSON 엔티티 추출(공개 차단 목록)에만 사용되며 카피 프롬프트로 전달되지 않음 */
  privateMemoForEntityAudit: z.string().trim().max(2500).optional(),
  facts: z
    .object({
      yieldPct: z.number().positive().optional(),
      regionalBenchmarkYieldPct: z.number().positive().optional(),
      completionYear: z.number().int().positive().optional(),
      remodelingYear: z.number().int().positive().optional(),
      roadContact: z.string().trim().max(300).optional(),
      roadWidthMeters: z.number().positive().optional(),
      stationName: z.string().trim().max(120).optional(),
      subwayWalkMinutes: z.number().int().positive().optional(),
      stationCountNearby: z.number().int().positive().optional(),
      floorsLabel: z.string().trim().max(300).optional(),
      zoning: z.string().trim().max(300).optional(),
      landPyeong: z.number().positive().optional(),
      gfaPyeong: z.number().positive().optional(),
      landShape: z.string().trim().max(120).optional(),
      officialLandCoveragePct: z.number().positive().optional(),
      parkingCount: z.number().int().positive().optional(),
      parkingType: z.enum(['자주식', '기계식']).optional(),
      hasElevator: z.boolean().optional(),
      occupancyStatus: z.string().trim().max(300).optional(),
      anchorCategory: z.string().trim().max(300).optional(),
      totalMonthlyRentManwon: z.number().positive().optional(),
      totalMonthlyRentBand: z.string().trim().max(120).optional(),
      estimatedDepositManwon: z.number().positive().optional(),
      depositSummaryLabel: z.string().trim().max(160).optional(),
      estimatedMonthlyMgmtFeeManwon: z.number().positive().optional(),
      farPotential: z.string().trim().max(300).optional(),
      landUnitPriceHint: z.string().trim().max(300).optional(),
      conditionalYieldHint: z.string().trim().max(200).optional(),
      multiStationHint: z.string().trim().max(200).optional(),
      developmentCatalyst: z.string().trim().max(200).optional(),
      priceCompetitiveness: z.string().trim().max(200).optional(),
      buildingConditionHint: z.string().trim().max(200).optional(),
      usageSuitabilityHint: z.string().trim().max(200).optional(),
      catchmentDemandHint: z.string().trim().max(200).optional(),
      memoSummary: z.string().trim().max(1600).optional(),
    })
    .optional(),
});

export type DealCardAiCopyRequest = z.infer<typeof dealCardAiCopyRequestSchema>;

export const dealCardAiCopyLLMOutputSchema = z.object({
  headline: z.string().trim().min(1).max(80).optional(),
  headlines: z.array(z.string().trim().min(1).max(80)).max(3).optional(),
  points: z.array(z.string().trim().min(1).max(120)).min(3).optional(),
  alternativePoints: z.array(z.string().trim().min(1).max(120)).max(8).optional(),
  pointCandidates: z
    .array(
      z.object({
        text: z.string().trim().min(1).max(120),
        axis: z.string().trim().max(300).optional(),
        recommended: z.boolean().optional(),
      }),
    )
    .max(10)
    .optional(),
});

export interface DealCardAiCopyResponse {
  ok: true;
  result: {
    headline?: string;
    points?: [string, string, string];
    pointCandidates?: DealCardPointCandidate[];
    pointProvenance?: ['public' | 'broker' | 'ai', 'public' | 'broker' | 'ai', 'public' | 'broker' | 'ai'];
    /** Tier-3 중대 거래 조건 1줄 안내 (Hybrid-Replace: 정적 안내문 치환, §7 One-In One-Out) */
    dealNote?: string | null;
    dealNoteCode?: string | null;
  };
  /** 7대 서브포스처 내부 분류 (디버그·텔레메트리) */
  subPosture?: string;
  /** 중개사 편집기 전용 안내 (매수자 비노출 — 미검증 산식·역산 수익률·조합 재식별 등) */
  editorNotices?: Array<{ code: string; text: string }>;
  /** 조합 재식별 위험 평가 (high일 때만 반환) */
  reidentificationRisk?: {
    riskLevel: 'low' | 'medium' | 'high';
    exposedQuasiIdentifiers: string[];
    recommendedGeneralizations: Array<'strip_floors' | 'strip_decade' | 'generalize_to_gu'>;
  };
  enrichedMeta?: {
    matched: boolean;
    sourceBadges: string[];
    regionDongLabel?: string;
    mainUseLabel?: string;
    landPyeong?: number;
    gfaPyeong?: number;
  };
  warnings?: string[];
  /** 'llm' = AI 생성 + 결정적 교정, 'fallback' = AI 실패 시 입력 기반 결정적 문구 */
  source?: 'llm' | 'fallback';
  /** 병렬 추출된 비공개 식별 엔티티(임차인/건물명/지번/연락처/정밀금액) — draft 차단 게이트 전용 */
  extractedPrivateEntities?: ExtractedPrivateEntities;
  /** Case B Axis ①-A: 엄격 JSON LLM 메모 사실 추출 결과 (정규식 검증/폴백용) */
  extractedMemoFacts?: LlmMemoStructuredFacts;
}

/**
 * 하위 호환 이름. 실체는 TaskFlow TF8 하드닝 프롬프트(prompt_deal_card_copy_tf8_v2):
 * 역할/페르소나 · 단계별 taskflow · 근거 규칙 · 22자 체언형 6+ 후보 출력 계약 · few-shot · 자체 검증 체크리스트.
 */
export const DEAL_CARD_AI_SYSTEM_PROMPT = DEAL_CARD_COPY_SYSTEM;
