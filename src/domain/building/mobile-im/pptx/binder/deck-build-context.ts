/**
 * W4 S0 — prepareDeck 분해용 빌드 컨텍스트.
 *
 * prepareDeck 의 지역 변수 중 거의 모든 섹션 바인더를 관통하는 읽기 전용 코어와
 * 바인더가 제자리 변경하는 출력 맵(dataMap)·경고 목록(warnings)을 묶는다.
 * 각 바인더는 `(ctx, ...블록 고유 인자) => void` 형태이며, 호출 순서는 오케스트레이터가 보장한다.
 */
import type { InvestmentPosture } from '@/domain/ontology';
import type { ImLayoutContext } from '../basic-im-layout-profile';
import type { SectionData } from '../data-binder';
import type { PptxThemeTokens } from '../pptx-theme';
import type { resolveDualLineAddress } from '../address-display';
import type { MobileImPptxInput } from '../pptx-renderer-types';

export interface DeckBuildContext {
  readonly input: MobileImPptxInput;
  readonly theme: PptxThemeTokens;
  readonly posture: InvestmentPosture;
  readonly layoutCtx: ImLayoutContext;
  /** `theme.presetId === 'credeal_basic'` */
  readonly isBasicPreset: boolean;
  /** enrichment 자동 조회 이후 확정값(읽기 전용) */
  readonly enrichment: Record<string, any>;
  readonly dualAddrForDeck: ReturnType<typeof resolveDualLineAddress>;
  /** 바인더가 제자리 변경하는 유일한 출력 */
  readonly dataMap: Record<string, SectionData & Record<string, any>>;
  /** push 전용(참조 공유) */
  readonly warnings: string[];
}
