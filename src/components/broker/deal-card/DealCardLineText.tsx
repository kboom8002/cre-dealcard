/**
 * @file src/components/broker/deal-card/DealCardLineText.tsx
 * @description 딜카드 18자 문구(한 줄 제목 · 장점 3줄) 공용 렌더러.
 *
 * - 편집기 미리보기(KakaoBubblePreview)와 고객 화면(/dc/[id])이 같은 컴포넌트 · 같은 교정기를 쓴다.
 * - 절대 한 줄 말줄임(truncate / line-clamp-1 / whitespace-nowrap / text-ellipsis)을 쓰지 않는다.
 *   18자는 기본 폭에서 한 줄에 들어가며, 좁은 화면에서도 최대 2줄로 어절 단위 줄바꿈되어 숨겨지는 글자가 없다.
 * - Server/Client 공용 (훅·이벤트 없음).
 */
import React from 'react';
import { KoreanSafeText } from '@/components/common/KoreanSafeText';
import { repairDealCardLine } from '@/lib/deal-card/copy-limits';

/** 줄바꿈 안전망 클래스 — 클리핑 계열 클래스 금지 (테스트로 고정). */
export const DEAL_CARD_LINE_SAFE_CLASS =
  'min-w-0 whitespace-normal break-keep [overflow-wrap:break-word] leading-snug';

export const FORBIDDEN_LINE_CLIP_CLASSES = [
  'truncate',
  'line-clamp-1',
  'whitespace-nowrap',
  'text-ellipsis',
  'overflow-hidden',
] as const;

export interface DealCardLineTextProps {
  text: string | null | undefined;
  /** 교정 결과가 비었을 때 표시할 문구 */
  placeholder?: string;
  as?: 'p' | 'h1' | 'h4' | 'span';
  className?: string;
  testId?: string;
  /** 이미 교정된 문구면 true (중복 교정 방지 — 결과는 멱등이라 생략해도 무방) */
  preRepaired?: boolean;
  /** 글자수 상한 (기본값: DEAL_CARD_LINE_MAX=28, 한 줄 제목은 DEAL_CARD_HEADLINE_MAX=24) */
  max?: number;
  /** 금액·임대 조건·인도 조건 핵심 토큰 시각 강조 (textContent 100% 불변) */
  highlightFinancialTokens?: boolean;
}

const FINANCIAL_EMPHASIS_SPLIT_RE =
  /(일부\s*무상임대|무상임대|렌트프리(?:\s*(?:매년|첫해|연)?\s*\d+(?:\.\d+)?개월)?|전세·월세\s*혼재|전\s*층\s*명도(?:\s*(?:미합의|협의|미확정|예정|가능|완료))?|즉시\s*입주|\d[\d,.]*\s*(?:억|천만|백만|만)\s*원?(?:대|\s*(?:미만|이상|초과|이하|내외))?|\d+(?:\.\d+)?%)/g;
const FINANCIAL_EMPHASIS_EXACT_RE =
  /^(?:일부\s*무상임대|무상임대|렌트프리(?:\s*(?:매년|첫해|연)?\s*\d+(?:\.\d+)?개월)?|전세·월세\s*혼재|전\s*층\s*명도(?:\s*(?:미합의|협의|미확정|예정|가능|완료))?|즉시\s*입주|\d[\d,.]*\s*(?:억|천만|백만|만)\s*원?(?:대|\s*(?:미만|이상|초과|이하|내외))?|\d+(?:\.\d+)?%)$/;

const CONDITION_CHIP_EXACT_RE =
  /^(?:일부\s*무상임대|무상임대|렌트프리(?:\s*(?:매년|첫해|연)?\s*\d+(?:\.\d+)?개월)?|전세·월세\s*혼재|전\s*층\s*명도(?:\s*(?:미합의|협의|미확정|예정|가능|완료))?|즉시\s*입주)$/;

function renderSegmentWithEmphasis(seg: string, enable: boolean): React.ReactNode {
  if (!enable) return <KoreanSafeText text={seg} />;
  const parts = seg.split(FINANCIAL_EMPHASIS_SPLIT_RE).filter(Boolean);
  return parts.map((part, idx) =>
    FINANCIAL_EMPHASIS_EXACT_RE.test(part) ? (
      CONDITION_CHIP_EXACT_RE.test(part) ? (
        <strong
          key={idx}
          className="inline-block rounded-xs bg-[#FEF3C7] px-1.5 py-0.5 font-extrabold text-[#78350F] whitespace-nowrap"
        >
          <KoreanSafeText text={part} />
        </strong>
      ) : (
        <strong
          key={idx}
          className="font-extrabold text-[#0F172A] [background:linear-gradient(transparent_64%,#FDE68A_64%)] px-0.5"
        >
          <KoreanSafeText text={part} />
        </strong>
      )
    ) : (
      <KoreanSafeText key={idx} text={part} />
    ),
  );
}

export function DealCardLineText({
  text,
  placeholder = '—',
  as = 'p',
  className = '',
  testId,
  preRepaired = false,
  max,
  highlightFinancialTokens = false,
}: DealCardLineTextProps) {
  const value = (preRepaired ? String(text ?? '').trim() : repairDealCardLine(text, max)) || placeholder;
  const Tag = as;
  const commaIdx = as === 'p' ? value.indexOf(', ') : -1;
  const splitParts =
    commaIdx > 0 && commaIdx < value.length - 3
      ? [value.slice(0, commaIdx + 1), value.slice(commaIdx + 2)]
      : null;
  const useClauseSplit =
    Boolean(
      splitParts &&
        splitParts[0].length <= 16 &&
        splitParts[1].length <= 16 &&
        !splitParts[1].includes(', '),
    );
  const useDotPhraseSplit =
    !useClauseSplit && as === 'p' && value.includes('·') && value.length >= 12;
  const dotParts = useDotPhraseSplit
    ? value.split(/(?<=·)/).filter(Boolean)
    : null;
  const headingBalanceClass = useClauseSplit || useDotPhraseSplit ? '' : 'text-balance';
  return (
    <Tag
      data-testid={testId}
      data-single-line-title="true"
      data-line-safe="wrap"
      title={value}
      className={`${DEAL_CARD_LINE_SAFE_CLASS} ${headingBalanceClass} ${className}`.trim()}
    >
      {useClauseSplit && splitParts ? (
        <>
          <span className="inline-block">
            {renderSegmentWithEmphasis(splitParts[0], highlightFinancialTokens)}
          </span>{' '}
          <span className="inline-block">
            {renderSegmentWithEmphasis(splitParts[1], highlightFinancialTokens)}
          </span>
        </>
      ) : useDotPhraseSplit && dotParts ? (
        <>
          {dotParts.map((seg, i) => (
            <span key={i} className="inline-block">
              {renderSegmentWithEmphasis(seg, highlightFinancialTokens)}
            </span>
          ))}
        </>
      ) : (
        renderSegmentWithEmphasis(value, highlightFinancialTokens)
      )}
    </Tag>
  );
}
