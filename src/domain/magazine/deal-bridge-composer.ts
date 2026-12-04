/**
 * @file src/domain/magazine/deal-bridge-composer.ts
 * @description 시장 스토리(브리핑 기조·권역 맥락) ↔ 추천 매물(검증 지표) 자문형 브릿지 카피 합성기 (`V-NL-05` / `R1-NL-COPY-07`).
 *
 * 핵심 불변식:
 *  1. `CRE-01` 수기 보존: 중개사가 직접 작성한 유효 투자 포인트·매물 코멘트는 1글자도 덮어쓰지 않고 보존한다
 *     (단, 공개 뷰어 안전을 위해 상세 번지 숫자만 `maskAddressForPublic`으로 마스킹).
 *  2. 공란·단순 스펙(`대지 100평 / 지상 5층` 또는 기본 라벨 `강남 핵심 상권 꼬마빌딩`)일 때만,
 *     이번 호 시장 기조(`positive` / `neutral` / `negative` 및 `marketTemp`)와 매물의 실측 공개 지표를 잇는
 *     1문장 자문형 브릿지 문구를 결정론적으로 보강한다.
 *  3. 노골적 호객 금칙어(`지금 매수 적기`, `수익 보장` 등) 및 금지 어휘(`배당` 등)는 절대 생성하지 않는다.
 */

import { maskAddressForPublic } from '@/lib/magazine/public-page-data';
import { glossStandardReaderCopy, type NewsletterCopyFormatMode } from './editorial-copy-contract';
import { charLength, humanizeBuyerCopy } from './issue-clustering';

const EXPLICIT_ADDR_RE = /\d+-\d+|(?:대로|번길|로|길)\s+\d+(?!\s*일대)/;

const SPEC_ONLY_RE =
  /^(?:대지|연면적|전용|지상|지하|층수|용도지역|준공|주차|\d|\s|\/|·|,|㎡|평|층|-)+$/;

export interface StoryToDealBridgeInput {
  brokerCustomComment?: string | null;
  existingInvestmentPoint?: string | null;
  areaSignal?: string | null;
  address?: string | null;
  assetType?: string | null;
  grossYieldNetOfDeposit?: number | null;
  noiCapRate?: number | null;
  zoning?: string | null;
  floors?: string | null;
  toneStance?: 'positive' | 'neutral' | 'negative' | null;
  marketTemp?: string | null;
  formatMode?: NewsletterCopyFormatMode;
}

/**
 * 입력된 포인트가 비어 있거나 자동 라벨(`강남 핵심 상권 꼬마빌딩`) 또는 단순 면적·층수 나열뿐인지 판별한다.
 */
export function isPlaceholderOrSpecOnlyDealPoint(
  point: unknown,
  context: { areaSignal?: string | null; assetType?: string | null } = {},
): boolean {
  if (typeof point !== 'string') return true;
  const trimmed = point.replace(/\s+/g, ' ').trim();
  if (!trimmed || charLength(trimmed) < 10) return true;
  if (SPEC_ONLY_RE.test(trimmed)) return true;

  const area = (context.areaSignal ?? '').trim();
  const asset = (context.assetType ?? '').trim();
  const autoLabel = `${area ? `${area} ` : ''}핵심 상권 ${asset}`.replace(/\s+/g, ' ').trim();
  if (trimmed === autoLabel || /^[^\s]+\s+핵심\s*상권\s+[^\s]+$/.test(trimmed)) {
    return true;
  }
  return false;
}

function resolveBridgeStance(
  toneStance?: 'positive' | 'neutral' | 'negative' | null,
  marketTemp?: string | null,
): 'positive' | 'neutral' | 'negative' {
  if (toneStance === 'positive' || toneStance === 'neutral' || toneStance === 'negative') {
    return toneStance;
  }
  const temp = (marketTemp ?? '').trim();
  if (temp === '적극 매수') return 'positive';
  if (temp === '관망' || temp === '조정 대기' || temp === '위기 경계') return 'negative';
  return 'neutral';
}

function sanitizeManualPoint(raw: string): string {
  const cleaned = raw.replace(/\s+/g, ' ').trim();
  return EXPLICIT_ADDR_RE.test(cleaned) ? maskAddressForPublic(cleaned) : cleaned;
}

/**
 * 시장 브리핑 기조와 매물 검증 지표를 연결하는 1문장 자문형 브릿지 코멘트를 생성한다.
 * 수기 코멘트가 있으면 원문을 보존한다 (`CRE-01`).
 */
export function composeStoryToDealBridge(input: StoryToDealBridgeInput): string {
  const custom = typeof input.brokerCustomComment === 'string' ? input.brokerCustomComment.trim() : '';
  if (custom && !isPlaceholderOrSpecOnlyDealPoint(custom, input)) {
    return sanitizeManualPoint(custom);
  }

  const existing =
    typeof input.existingInvestmentPoint === 'string' ? input.existingInvestmentPoint.trim() : '';
  if (existing && !isPlaceholderOrSpecOnlyDealPoint(existing, input)) {
    return sanitizeManualPoint(existing);
  }

  const maskedAddr =
    typeof input.address === 'string' && input.address.trim()
      ? maskAddressForPublic(input.address.trim())
      : '';
  const loc = (input.areaSignal ?? '').trim() || maskedAddr || '핵심 권역';
  const asset = (input.assetType ?? '').trim() || '상업용 빌딩';
  const zoning = (input.zoning ?? '').trim();
  const stance = resolveBridgeStance(input.toneStance, input.marketTemp);
  const mode: NewsletterCopyFormatMode = input.formatMode ?? 'standard';

  const validGrossYield =
    typeof input.grossYieldNetOfDeposit === 'number' &&
    Number.isFinite(input.grossYieldNetOfDeposit) &&
    input.grossYieldNetOfDeposit > 0 &&
    input.grossYieldNetOfDeposit < 25
      ? Number(input.grossYieldNetOfDeposit.toFixed(2))
      : null;

  const validNoiCap =
    typeof input.noiCapRate === 'number' &&
    Number.isFinite(input.noiCapRate) &&
    input.noiCapRate > 0 &&
    input.noiCapRate < 25
      ? Number(input.noiCapRate.toFixed(2))
      : null;

  let sentence: string;

  if (stance === 'positive') {
    if (validNoiCap !== null) {
      sentence = `수요 회복 기조 속에서 순영업소득(NOI) 기준 연 임대수익률(Cap Rate) ${validNoiCap}%와 임대 재구성 여력을 함께 점검해 볼 ${loc} ${asset}입니다.`;
    } else if (validGrossYield !== null) {
      sentence = `거래 회복 흐름 속에서 보증금 차감 연 임대수익률 ${validGrossYield}%와 입지 활용도를 함께 살펴볼 ${loc} ${asset}입니다.`;
    } else {
      const zoningTag = zoning ? `${zoning} 여건과 ` : '';
      sentence = `실수요 유입 국면에서 ${zoningTag}상권 접근성 및 공간 가치 개선 여지를 점검하기 좋은 ${loc} ${asset}입니다.`;
    }
  } else if (stance === 'negative') {
    if (validNoiCap !== null) {
      sentence = `보수적 시장 국면에서 순영업소득(NOI) 기준 연 임대수익률(Cap Rate) ${validNoiCap}% 기반의 현금흐름 방어력을 우선 확인해 볼 ${loc} ${asset}입니다.`;
    } else if (validGrossYield !== null) {
      sentence = `관망 장세에서 보증금 차감 연 임대수익률 ${validGrossYield}%와 임차 안정성을 중심으로 차분히 비교해 볼 ${loc} ${asset}입니다.`;
    } else {
      const zoningTag = zoning ? `${zoning} 기준 ` : '';
      sentence = `보수적 관망 국면에서 ${zoningTag}임차 수요 방어력과 건물 관리 상태를 실사 기준으로 점검해 볼 ${loc} ${asset}입니다.`;
    }
  } else {
    if (validGrossYield !== null) {
      sentence = `선별 매수 흐름 속에서 보증금 차감 연 임대수익률 ${validGrossYield}%와 주변 실거래 눈높이를 대조해 볼 ${loc} ${asset}입니다.`;
    } else if (validNoiCap !== null) {
      sentence = `선별 거래 장세에서 순영업소득(NOI) 기준 연 임대수익률(Cap Rate) ${validNoiCap}%와 임차 구성을 함께 확인해 볼 ${loc} ${asset}입니다.`;
    } else {
      const zoningTag = zoning ? `${zoning} 입지와 ` : '입지 여건과 ';
      sentence = `실수요·임대 겸용 관점에서 ${zoningTag}현장 임차 구성을 비교 점검해 볼 ${loc} ${asset}입니다.`;
    }
  }

  return mode === 'simple' ? humanizeBuyerCopy(sentence) : glossStandardReaderCopy(sentence);
}
