/**
 * @file src/components/common/KoreanSafeText.tsx
 * @description 한국어 조판 안전 텍스트 렌더러 (Server/Client 공용).
 *
 * - ASCII 기호(`%`, `%p`), 통화 띄어쓰기(`2,700억 원`), 가운뎃점(`·`) 경계에서
 *   조사(`3.25%` / `로`)나 구두점(`·세무법인`)이 다음 줄 첫머리로 떨어지는 현상을 방지한다.
 * - 보이지 않는 제어문자(U+2060 등)를 삽입하지 않으므로 `textContent` / `innerText`가
 *   원본 문자열과 100% 일치하여 SSR 테스트 및 위원회 원문 인용 검증(`CC-02`)을 깨뜨리지 않는다.
 */
import React from "react";

const SAFE_TOKEN_RE =
  /((?:약\s+)?\d[\d,]*\s*(?:억|만)\s+\d[\d,]*(?:\s*(?:만\s*원|원|㎡|m²|m2|평|건|가구|호))?(?:으로|에서|까지|부터|보다|에는|에도|[로은는이가을를의에과와도만,])?|(?:한|두|세|네|\d+)\s*(?:곳|건|개|명|층|동)\)|(?:전월의\s+약|전년\s+대비|전월\s+대비|서울|약|총|지상|지하|최고|최저|최소|최대|전용|대지|연면적|월|연|첫|공실)\s+\d+(?:[.,~-]\d+)*(?:\s*(?:%포인트|%p|%대|%\s*이상(?:이|은|을|에|의)?|%|조\s*원|조원|억\s*원대?|억원대?|억대|만\s*원대?|만원대?|만\s*건|천\s*만\s*원대?|원|배|건|평대?|㎡|m²|가구|달러|층|대|m))?(?:\([^)]{1,8}\))?(?:입니다\.?|습니다\.?|였습니다\.?|이었습니다\.?|이에요\.?|예요\.?|이고|이며|으로|에서|까지|부터|보다|에는|에도|[로은는이가을를의에과와도만,])?(?:\s+(?:\d+위입니다|높습니다|높았습니다|낮습니다|낮았습니다|큽니다|많습니다|적습니다|됩니다|입니다|습니다|가릅니다|올랐습니다|내렸습니다|상승했습니다|하락했습니다|정했습니다|집계됐습니다)\.)?|\d[\d,]*\s*만\s*원\(\d+건\)|[가-힣·]{1,8}\s+\d+(?:\.\d+)?%p?(?:입니다|였습니다|있습니다)\.?|\d+년물?\s+(?:연\s+)?\d+(?:\.\d+)?%|지하\s*\d+층\s*~\s*지상\s*\d+층|[가-힣0-9A-Za-z]{1,4}\([^)]{1,6}\)(?:입니다\.?|습니다\.?|였습니다\.?|이었습니다\.?|이에요\.?|예요\.?|이고|이며|으로|에서|까지|부터|보다|에는|에도|[로은는이가을를의에과와도만,])?|\d+(?:[.,~-]\d+)*(?:\s*(?:%포인트|%p|%대|%\s*이상(?:이|은|을|에|의)?|%|조\s*원|조원|억\s*원대?|억원대?|억대|만\s*원대?|만원대?|만\s*건|천\s*만\s*원대?|원|배|건|평대?|㎡|m²|가구|달러|층|대|m|년\s+된))(?:\([^)]{1,8}\))?(?:입니다\.?|습니다\.?|였습니다\.?|이었습니다\.?|이에요\.?|예요\.?|이고|이며|으로|에서|까지|부터|보다|에는|에도|[로은는이가을를의에과와도만,])?(?:\s+(?:\d+위입니다|높습니다|높았습니다|낮습니다|낮았습니다|큽니다|많습니다|적습니다|됩니다|입니다|습니다|가릅니다|올랐습니다|내렸습니다|상승했습니다|하락했습니다|정했습니다|집계됐습니다)\.)?|\d{4}-\d{2}(?:~\d{4}-\d{2})?|(?:표본\s+(?:부족|없음)(?:\(3건\s*미만\))?|단위:\s*(?:건|%|만원\/평)|\(만원\/평\)|만원\/평|\(중앙값\)|ECOS\s+공식\)|실거래\s+요약|\d+건\s+집계\s+중|신고\s+기한\s+집계\s+중\)?|기한\s+내\s+집계\s+중\)?|집계\s*중\)?|한\s+달(?:\s+새)?|넉\s+달(?:여)?(?:\s+새)?|(?:두|세|네)\s+차례|(?:비교|검토|계약|취득|재계약|잔금|매입|인도|입주)\s+시(?=\s)|해외\s+발급\s+카드(?:가|는|를|의)?|인상\s+전\s+수치입니다\.?|인상\s+전(?=\s)|오피스\s+공실,?|38개국\s+중(?=\s)|이번\s+주(?:에)?|전\s+층|첫\s*1만\s*건\s*돌파|늘어날\s+것으로|줄어들\s+것으로|공식\s+통계\s+아님\)|비교해\s+보세요\.|살펴야\s+합니다\.|크게\s+웃돕니다\.|당사\s+예시|체결\s+후\s+(?:제공해\s+드립니다|제공합니다|드립니다)\.|판단을\s+가릅니다\.|참고\s+수익률\s+연\s+\d+(?:\.\d+)?%|\d+대\s+이상(?:을|이|은|입니다\.?)?)|(?:두|세|네)\s+배(?:로|가|는|에)?|(?:한미\s+금리차|현재\s+월세|월\s+임대료(?:는|가|를)?|인수\s+금융|기계식\s+주차|자주식\s+주차|도로\s+접면|사옥형\s+빌딩|단독\s+사옥|즉시\s+입주|잔금\s+후|신축\s+적지|정방형\s+대지|로비\s+개선|외관\s+개선|간판\s+효과|승강기\s+보유|승강기\s+구비|지상\s+임대층|임대료\s+인하|보유세는\s+\d+위|이자\s+재계산|할\s+만합니다\.?|볼\s+만합니다\.?)|[가-힣0-9A-Za-z·]{1,6}\s+(?:수\s+있습니다|[가-힣0-9]{0,6}(?:합니다|입니다|습니다|였습니다|이었습니다|집니다|됩니다|납니다|섭니다|줍니다|큽니다|높습니다|높았습니다|낮습니다|낮았습니다|많습니다|적습니다|같습니다|바랍니다|가릅니다|웃돕니다|올랐습니다|내렸습니다))\.|[가-힣A-Za-z0-9]{1,12}(?:·[가-힣A-Za-z0-9]{1,12})+)/g;

export function KoreanSafeText({ text }: { text: string }) {
  const value = String(text ?? "");
  if (!value) return null;

  const nodes: React.ReactNode[] = [];
  let lastIndex = 0;
  SAFE_TOKEN_RE.lastIndex = 0;

  const pushPlainSegment = (segment: string, keyPrefix: string) => {
    if (!segment) return;
    // 21px 큰글씨 장문 괄호 복합어('기업대출금리(잠정)는')에 안전한 <wbr /> 분할점 삽입 (textContent 100% 불변)
    if (/[가-힣]{3,}\([^)]+\)/.test(segment)) {
      const parenParts = segment.split(/(\([^)]+\))/g);
      parenParts.forEach((p, idx) => {
        if (!p) return;
        if (p.startsWith("(") && idx > 0) {
          nodes.push(<wbr key={`${keyPrefix}-wbr-${idx}`} />);
        }
        nodes.push(p);
      });
      return;
    }
    if (!segment.includes("·")) {
      nodes.push(segment);
      return;
    }
    const dotRe = /([^\s]+\s+·)(?=\s|$)/g;
    let segIdx = 0;
    let dm: RegExpExecArray | null;
    while ((dm = dotRe.exec(segment)) !== null) {
      if (dm.index > segIdx) nodes.push(segment.slice(segIdx, dm.index));
      nodes.push(
        <span key={`${keyPrefix}-d-${dm.index}`} className="whitespace-nowrap">
          {dm[1]}
        </span>,
      );
      segIdx = dm.index + dm[1].length;
    }
    if (segIdx < segment.length) nodes.push(segment.slice(segIdx));
  };

  let match: RegExpExecArray | null;
  while ((match = SAFE_TOKEN_RE.exec(value)) !== null) {
    if (match.index > lastIndex) {
      pushPlainSegment(value.slice(lastIndex, match.index), `pre-${match.index}`);
    }
    let token = match[0];
    let tokenEnd = match.index + token.length;
    const trailingDot = value.slice(tokenEnd).match(/^(\s+·)(?=\s|$)/);
    if (trailingDot) {
      token += trailingDot[1];
      tokenEnd += trailingDot[1].length;
      SAFE_TOKEN_RE.lastIndex = tokenEnd;
    }
    if (token.includes("·") && !/\s/.test(token)) {
      if (Array.from(token).length <= 12 && !/%·\d/.test(token)) {
        nodes.push(
          <span key={`${match.index}-m`} className="whitespace-nowrap">
            {token}
          </span>,
        );
      } else {
        const matchIdx = match.index;
        const parts = token.split("·");
        parts.forEach((part, pIdx) => {
          const isLast = pIdx === parts.length - 1;
          nodes.push(
            <span key={`${matchIdx}-mp-${pIdx}`} className="whitespace-nowrap">
              {isLast ? part : `${part}·`}
            </span>,
          );
        });
      }
    } else {
      nodes.push(
        <span key={`${match.index}-n`} className="whitespace-nowrap">
          {token}
        </span>,
      );
    }
    lastIndex = tokenEnd;
  }

  if (lastIndex < value.length) {
    pushPlainSegment(value.slice(lastIndex), "tail");
  }

  return <>{nodes}</>;
}
