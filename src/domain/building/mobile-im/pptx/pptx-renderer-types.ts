/**
 * Mobile IM PPTX 렌더러 공개 타입 (W4 S0 — pptx-renderer.ts 에서 분리).
 * pptx-renderer.ts 가 re-export 하므로 기존 import 경로는 그대로 유효하다.
 */
import type { InvestmentPosture } from '@/domain/ontology';
import type { SlideSpec, IncomeArchetype } from './deck-sequencer';
import type { ProvenanceKind } from './imlib';
import type { EditorialEditionId, PptxThemeTokens, ThemePresetDbReader } from './pptx-theme';
import type { ImDisclosurePolicy } from '../disclosure-policy';
import type { FontEmbedResult } from './font-embedder';

export interface MobileImPptxInput {
  buildingId: string;
  preset?: string;
  /** Basic IM 시각 스킨(credeal_basic | minimal_clean | corporate_clean). preset 이 credeal_basic 일 때만 팔레트에 적용 */
  visualPreset?: string;
  /** Basic IM 브랜드 대표색(RRGGBB). 회사 기본 프리셋의 tokens.accent — visualPreset 이 credeal_basic(기본)일 때만 팔레트 파생에 사용 */
  brandAccent?: string;
  posture?: InvestmentPosture;
  grade?: 'A' | 'B' | 'C' | 'D';
  incomeArchetype?: IncomeArchetype;
  hasViolation?: boolean;
  hasJointCollateral?: boolean;
  docno?: string;
  doc: {
    title?: string;
    body: Record<string, any>;
    sections?: Array<{
      title: string;
      markdown: string;
      confidence?: string;
      boundary_note?: string;
      section_type?: string;
    }>;
  };
  building?: {
    area_signal?: string;
    asset_type?: string;
    price_band?: string;
    owner_id?: string;
    [key: string]: any;
  };
  broker?: {
    display_name?: string;
    representative_name?: string;
    company_name?: string;
    phone?: string;
    specialty?: string;
    email?: string;
    registration_no?: string;
    office_address?: string;
  };
  watermark?: {
    requesterName: string;
    phoneLast4: string;
    timestamp: string;
  };
  provenance?: Record<string, ProvenanceKind>;
  supabase?: ThemePresetDbReader;
  logoUrl?: string;  // Phase 4: 중개법인 로고 URL (Supabase Storage)
  /** V5 감사 §5.1 시정: 게이트 차단 시 경고 워터마크 표시 */
  publishBlocked?: boolean;
  publishBlockReasons?: string[];
  /** D37 C-3: 5종 발행 등급 */
  releaseTier?: import('../../im-core/release-tier').ReleaseTier;
  core?: any;
  /** Pro IM 발행 모드 (30+ 슬라이드, 5대 핵심 챕터) */
  isPro?: boolean;
  proMode?: boolean;
  /** 6종 SOTA 지면 편집 디자인+레이아웃 에디션 */
  editorialEdition?: EditorialEditionId;
  /** 입지도 랜드마크 풀 오프라인 픽스처 (렌더 경로 전용, LLM 프롬프트와 무관) */
  landmarkPoolFixture?: import('@/lib/external/landmark-pool').LandmarkPool | null;
  /** UX-05 공개 범위 정책 (live 라우트·명시 입력에서 전달, 미지정 시 pre-policy 오프라인 스냅샷 호환) */
  disclosurePolicy?: ImDisclosurePolicy;
  /** R2-G04 캐시 격리용 문서·리비전·권한 범위 식별자 */
  docId?: string;
  revisionKey?: string;
  grantScope?: string;
  /** 내부 공부 조회 전용(슬라이드 미노출): 동까지만 비공개 시 엉뚱한 대표필지 오조회 방지 (P01 F-10) */
  internalEnrichmentPnu?: string;
  internalEnrichmentPnus?: string[];
}

export interface PreparedSlideDeck {
  sequence: SlideSpec[];
  dataMap: Record<string, import('./data-binder').SectionData & Record<string, any>>;
  theme: PptxThemeTokens;
  docno: string;
  isBasicPreset: boolean;
  watermarkText?: string;
  blockedWarning?: string;
  warnings: string[];
  editorialEdition?: EditorialEditionId;
  dealRibbonText?: string;
  input: MobileImPptxInput;
}

export interface MobileImPptxOutput {
  buffer: Buffer;
  slideCount: number;
  fileSizeBytes: number;
  generatedAt: string;
  warnings: string[];
  fontEmbed?: FontEmbedResult;
  /** D35 §4: 셀프 검증 감사 리포트 — 렌더 후 파서로 산출물 자체 검증 */
  auditReport?: {
    layoutViolations: string[];
    standardViolations: string[];
    totalViolations: number;
    imageCount: number;
    textCount: number;
    gateContext: Record<string, unknown>;
  };
}
