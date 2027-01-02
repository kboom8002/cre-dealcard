/**
 * @file src/lib/deal-card/copy-limits.ts
 * @description 딜카드 문구(한 줄 제목 · 장점 3줄) 22자 SSOT + 결정적(deterministic) 교정기.
 *
 * - 고객 화면(/dc/[id]) · 편집기 미리보기 · OG · 저장 API 가 모두 이 모듈 하나만 사용한다.
 * - 글자 수는 `Array.from(text.trim()).length` (코드포인트 기준) 로 센다.
 * - 22자를 넘거나 조사·관형어로 끝나는(…이/…가/…한/…및) 문구를 **어절 경계에서** 완결된
 *   체언형 문구로 교정한다. 절대 단어 중간에서 자르지 않고 말줄임표(…)를 붙이지 않는다.
 * - Pure: I/O · Node 의존성 없음 (서버/클라이언트 공용).
 */

export const DEAL_CARD_HEADLINE_MAX = 24;
export const DEAL_CARD_POINT_MAX = 28;
export const DEAL_CARD_LINE_MAX = DEAL_CARD_POINT_MAX;
/** 390px 모바일 딜카드 break-keep 기준 어절 절단 없는 자연어 생성 목표 예산 (3/3 한국 CRE 합의 표준 v1.0). */
export const DEAL_CARD_ONE_LINE_HEADLINE_MAX = 24;
export const DEAL_CARD_ONE_LINE_POINT_MAX = 26;

/** 코드포인트 기준 글자 수 (앞뒤 공백 제외). */
export function countDealCardChars(text: string | null | undefined): number {
  return Array.from(String(text ?? '').trim()).length;
}

const ELLIPSIS_RE = /…|⋯|‥|\.{2,}/g;

/** 조사처럼 보이는 글자로 끝나지만 실제로는 완결 명사인 어휘 (상가·임차인·대로 등). */
const NOUN_ENDING_WHITELIST: readonly string[] = [
  '상가', '호가', '시가', '평가', '단가', '대가', '지가', '주가', '원가', '증가', '추가', '부가', '휴가',
  '매매가', '분양가', '감정가', '낙찰가', '전세가', '임대가', '공시가', '거래가',
  '번화가', '학원가', '대학가', '주택가', '상권가',
  '임차인', '매수인', '매도인', '법인', '개인', '외국인', '내국인', '신인', '상인', '관리인', '디자인', '캠페인', '라인', '체인', '온라인', '오프라인', '확인', '주인', '거래인', '중개인',
  '직장인', '유동인', '승인', '할인', '요인',
  '대로', '도로', '차로', '통로', '경로', '진로', '선로', '수로', '교차로',
  '양화로', '논현로', '학동로', '언주로', '선릉로', '역삼로', '청담로', '뚝섬로', '독막로', '동교로', '홍익로', '신촌로', '통일로', '율곡로', '대학로', '보광로', '경인로', '가락로', '오금로', '을지로', '퇴계로', '종로', '성수로',
  '효과', '결과', '성과', '학과', '외과', '치과',
  '내과', '안과', '피부과', '소아과', '이비인후과', '정신과', '산부인과', '가정의학과', '재활의학과',
  '회의', '합의', '협의', '논의', '주의', '문의', '편의', '심의', '건의',
  '높이', '길이', '차이', '깊이', '넓이', '용이', '추이', '전이',
  '최소한', '최대한', '무제한', '유한', '기한', '상한', '하한', '권한',
  '창고', '광고', '최고', '재고', '층고', '신고', '보고',
  '동의', '정의',
];

/** 단독으로 끝에 남으면 수식 대상이 잘린 관형어/접속어 → 토큰째 삭제. */
const DROP_TAIL_TOKENS = new Set([
  '및', '또는', '그리고', '있는', '없는', '위한', '통한', '따른', '대한', '관한', '의한', '인한',
  '하는', '되는', '같은', '좋은', '높은', '넓은', '많은', '뛰어난', '가까운',
  '약', '연', '월', '총', '도보', '최대', '최소', '잘', '매우',
]);

const MULTI_CHAR_PARTICLES = ['에서', '으로', '에게', '부터', '까지', '처럼', '보다', '이며', '이고'];
const SINGLE_CHAR_PARTICLES = new Set(['이', '가', '은', '는', '을', '를', '의', '에', '로', '와', '과', '한', '된', '할', '던', '고', '며', '인']);

/**
 * 글자 수 강제 절단 시 문미에 단독 1음절로 남아 비문을 유발하는 불완전 한자어/용언 어근.
 * 예: "출퇴근 편"(편리), "명도 협"(협의), "오피스 수요 흡수 용"(용이), "사옥 적"(적합)
 */
const DANGLING_MONO_STEMS = new Set([
  '편', '협', '용', '가', '적', '양', '우', '확', '인', '완', '보', '수', '임', '매', '접', '근', '변', '권', '유',
]);

const MONO_STEM_COMPLETION_RULES: ReadonlyArray<{ prevRe: RegExp; stem: string; full: string }> = [
  { prevRe: /(?:출퇴근|접근|이동|동선|교통|이용)$/, stem: '편', full: '편리' },
  { prevRe: /(?:명도|가격|조건|일정|입주|임대)$/, stem: '협', full: '협의' },
  { prevRe: /(?:흡수|확보|활용|진입|전환|분할|유치|접근)$/, stem: '용', full: '용이' },
  { prevRe: /(?:입주|주차|협의|신축|전환|활용|매입)$/, stem: '가', full: '가능' },
  { prevRe: /(?:사옥|투자|임대|신축|개발|업종|근생)$/, stem: '적', full: '적합' },
  { prevRe: /(?:리모델링|신축|준공|정비|명도|수리|임대)$/, stem: '완', full: '완료' },
  { prevRe: /(?:주차|가시성|동선|수익|임차|대지|면적)$/, stem: '확', full: '확보' },
  { prevRe: /(?:상태|관리|컨디션|외관|설비|수익)$/, stem: '양', full: '양호' },
  { prevRe: /(?:입지|가시성|접근성|채광|외관|수익성|효율)$/, stem: '우', full: '우수' },
];

const POLARITY_TAIL_NOUNS = new Set([
  '없음', '무', '불요', '면제', '제로',
  '전', '미합의', '미확정', '미협의', '미정', '불가', '미확인', '제외', '별도', '미만',
  '필요', '안됨', '아직',
]);
const ORPHAN_LEADING_FRAGMENT_RE =
  /^(?:(?:대지|연면적|전용|토지)?\s*(?:규모|면적|평|㎡|대|층|원|만|억)?의|의|및|와|과|로|으로)\s+/u;

function isWhitelistedNoun(token: string): boolean {
  if (/^\d+대로$/.test(token)) return false;
  if (/(?:년|월|일|말)까지$/.test(token)) return true;
  if (NOUN_ENDING_WHITELIST.some((w) => token.endsWith(w))) return true;
  if (
    !token.endsWith('으로') &&
    !/(?:오피스|건물|매물|빌딩|수익률|전용률|용적률|건폐율|구조|규모|용도|형태|상태|입지|가시성|접근성)로$/.test(token) &&
    /.+[가-힣]{2,}로$/.test(token)
  ) {
    return true;
  }
  return false;
}

/** 마지막 어절이 조사/관형어 또는 절단된 1음절 어근으로 끝나 문장이 잘려 보이는지 판정. */
export function endsWithDanglingParticle(text: string | null | undefined): boolean {
  const tokens = String(text ?? '').trim().split(/\s+/).filter(Boolean);
  const last = tokens[tokens.length - 1];
  if (!last) return false;
  if (DROP_TAIL_TOKENS.has(last)) return true;
  const chars = Array.from(last);
  if (chars.length === 1) {
    if (chars[0] === '편') {
      const prevTok = tokens.length >= 2 ? tokens[tokens.length - 2]! : '';
      if (/[가-힣](?:은|는|운)$|^(?:큰|긴|먼|싼)$/.test(prevTok)) {
        return false; // 의존명사 '편' (예: "작은 편", "적은 편", "좋은 편")
      }
    }
    return DANGLING_MONO_STEMS.has(chars[0]);
  }
  if (isWhitelistedNoun(last)) return false;
  if (MULTI_CHAR_PARTICLES.some((p) => last.length > p.length && last.endsWith(p))) return true;
  const tail = chars[chars.length - 1];
  if (!SINGLE_CHAR_PARTICLES.has(tail)) return false;
  // 숫자/영문 뒤 '인'·'고' 등은 판단 보류 (예: "2인")
  return /[가-힣]/.test(chars[chars.length - 2]);
}

/** 끝 어절의 조사/관형어·절단 1음절 어근을 걷어 완결 체언으로 만든다. */
function stripDanglingTail(text: string, maxChars: number = DEAL_CARD_LINE_MAX): string {
  let tokens = text.trim().split(/\s+/).filter(Boolean);
  for (let guard = 0; guard < 6 && tokens.length > 0; guard++) {
    const joined = tokens.join(' ');
    if (!endsWithDanglingParticle(joined)) break;
    const last = tokens[tokens.length - 1];
    if (DROP_TAIL_TOKENS.has(last)) {
      tokens = tokens.slice(0, -1);
      continue;
    }
    const chars = Array.from(last);
    if (chars.length === 1 && DANGLING_MONO_STEMS.has(chars[0])) {
      const prev = tokens.length >= 2 ? tokens[tokens.length - 2] : '';
      const matchedCompletion = MONO_STEM_COMPLETION_RULES.find(
        (r) => r.stem === chars[0] && r.prevRe.test(prev),
      );
      if (matchedCompletion) {
        const completedCandidate = [...tokens.slice(0, -1), matchedCompletion.full].join(' ');
        if (countDealCardChars(completedCandidate) <= maxChars) {
          tokens[tokens.length - 1] = matchedCompletion.full;
          continue;
        }
      }
      tokens = tokens.slice(0, -1);
      continue;
    }
    const multi = MULTI_CHAR_PARTICLES.find((p) => last.length > p.length && last.endsWith(p));
    if (multi) {
      tokens[tokens.length - 1] = last.slice(0, -multi.length);
      continue;
    }
    const tail = chars[chars.length - 1];
    const stem = chars.slice(0, -1).join('');
    if (tail === '은' || tail === '는' || tail === '던' || tail === '할' || tail === '고' || tail === '며') {
      tokens = tokens.slice(0, -1); // 좋은/있는/좋고 → 수식 대상이 잘렸으므로 어절 삭제
    } else if ((tail === '한' || tail === '된') && Array.from(stem).length < 2) {
      tokens = tokens.slice(0, -1);
    } else {
      tokens[tokens.length - 1] = stem; // 가시성이→가시성, 가능한→가능, 입지로→입지
    }
    tokens = tokens.filter(Boolean);
  }
  return tokens.join(' ');
}

/** 문장형 서술어(…습니다/…입니다/…좋습니다)를 체언형으로 바꾼다. */
function rewritePredicateEnding(text: string): string {
  const tokens = text.trim().split(/\s+/).filter(Boolean);
  if (tokens.length === 0) return '';
  const lastIdx = tokens.length - 1;
  let last = tokens[lastIdx];
  let adjectival = false;

  const exact: Record<string, string> = {
    좋습니다: '우수', 좋아요: '우수', 좋다: '우수', 좋음: '우수',
    우수합니다: '우수', 우수해요: '우수', 뛰어납니다: '우수', 탁월합니다: '우수', 훌륭합니다: '우수',
    높습니다: '높음', 높아요: '높음', 많습니다: '풍부', 많아요: '풍부', 풍부합니다: '풍부',
    넓습니다: '넓음', 넓어요: '넓음', 있습니다: '보유', 있어요: '보유', 없습니다: '없음', 없어요: '없음',
    가능합니다: '가능', 가능해요: '가능', 편리합니다: '편리', 용이합니다: '용이',
  };

  if (exact[last]) {
    const mapped = exact[last];
    last = mapped;
    adjectival = true;
    const prevIdx = lastIdx - 1;
    const prev = prevIdx >= 0 ? tokens[prevIdx] : '';
    if (mapped === '보유' && /(?:되어|돼|해져)$/.test(prev)) {
      // "잘 형성되어 있습니다" → "형성"
      tokens[prevIdx] = prev.replace(/(?:되어|돼|해져)$/, '');
      if (tokens[prevIdx - 1] === '잘') tokens.splice(prevIdx - 1, 1);
      last = '';
    } else if (mapped === '보유' && /[가-힣]히$/.test(prev)) {
      // "충분히 있습니다" → "충분"
      tokens[prevIdx] = prev.slice(0, -1);
      last = '';
    }
  } else if (/(?:입니다|이에요|예요|이다)$/.test(last)) {
    last = last.replace(/(?:입니다|이에요|예요|이다)$/, '');
  } else if (/(?:되었습니다|됐습니다)$/.test(last)) {
    last = last.replace(/(?:되었습니다|됐습니다)$/, '');
  } else if (/했습니다$/.test(last)) {
    last = last.replace(/했습니다$/, '');
  } else if (/(?:합니다|해요)$/.test(last)) {
    last = last.replace(/(?:합니다|해요)$/, '');
    adjectival = true;
  } else if (/(?:됩니다|돼요)$/.test(last)) {
    last = last.replace(/(?:됩니다|돼요)$/, '');
  } else if (/(?:습니다|니다|어요|아요)$/.test(last)) {
    last = ''; // 매핑 불가 서술어는 어절째 제거 후 꼬리 정리
  }

  const next = [...tokens.slice(0, -1), ...(last ? [last] : [])];
  // "가시성이 우수" → "가시성 우수": 형용 서술어 앞 주격조사 제거
  if (adjectival && next.length >= 2) {
    const prevIdx = next.length - 2;
    const prev = next[prevIdx];
    if (!isWhitelistedNoun(prev) && /[가-힣](?:이|가|은|는)$/.test(prev)) {
      next[prevIdx] = prev.slice(0, -1);
    }
  }
  return next.join(' ');
}

const FILLER_WORDS = new Set([
  '매우', '아주', '정말', '굉장히', '무척', '상당히', '특히', '현재', '바로', '가장', '다양한', '충분한',
  '인근', '주변', '일대', '모두', '함께', '또한', '약', '잘',
]);

/** 어절 내부 조사 정리 (길이 초과일 때만 호출): 입지로→입지, 오피스가→오피스, 접근이→접근 */
function stripInnerParticles(tokens: string[]): string[] {
  return tokens.map((tok, idx) => {
    if (idx === tokens.length - 1 || isWhitelistedNoun(tok)) return tok;
    const multi = ['에서', '으로'].find((p) => tok.length > p.length + 1 && tok.endsWith(p));
    if (multi) return tok.slice(0, -multi.length);
    const chars = Array.from(tok);
    if (chars.length >= 2 && /[가-힣]$/.test(chars[chars.length - 2])) {
      const tail = chars[chars.length - 1];
      if (['이', '가', '을', '를', '로', '의', '와', '과'].includes(tail)) return chars.slice(0, -1).join('');
      if ((tail === '한' || tail === '된') && chars.length >= 3) return chars.slice(0, -1).join('');
    }
    return tok;
  });
}

const POSTPOSITION_EXCEPTIONS = new Set(['스스로', '서로', '따로', '바로', '새로']);

/**
 * 한국어 받침 규칙에 맞춰 '으로/로' 조사를 정규화하고 도로폭 수식 누락('15m 단독 사옥'→'15m 도로변 사옥')을 교정한다.
 * - 받침 없음(종성 0) 또는 ㄹ받침(종성 8) 뒤의 '으로' → '로' (예: "입지으로" → "입지로", "건물으로" → "건물로")
 */
export function fixKoreanPostpositions(text: string): string {
  return String(text ?? '')
    .replace(/초역세권(?:역?세권)+/g, '초역세권')
    .replace(/더블역세권(?:역?세권)+/g, '더블역세권')
    .replace(/역세권(?:역?세권)+/g, '역세권')
    .replace(/도보권(?:도보?권)+/g, '도보권')
    .replace(/(역세권|도보권|초역세권|더블역세권|대로변|코너)(?:\s+\1)+/g, '$1')
    .replace(/(\d+(?:\.\d+)?m)\s+(단독\s*사옥|사옥|빌딩|근생|오피스)/g, '$1 도로변 $2')
    .replace(/(사옥형\s*빌딩)\s+빌딩/g, '$1')
    .replace(/빌딩\s+빌딩/g, '빌딩')
    .replace(/사옥\s+사옥/g, '사옥')
    .replace(/[·,\s]+단순\s*임대수익률$/g, '')
    .replace(/([가-힣]{1,8})으로(?=\s|$|[,·.)])/g, (full, word: string) => {
      if (POSTPOSITION_EXCEPTIONS.has(word)) return full;
      const lastChar = Array.from(word).pop() ?? '';
      const code = lastChar.charCodeAt(0);
      if (code < 0xac00 || code > 0xd7a3) return full;
      const jong = (code - 0xac00) % 28;
      if (jong === 0 || jong === 8) {
        return `${word}로`;
      }
      return full;
    });
}

function basicNormalize(raw: string): string {
  let s = String(raw ?? '');
  // " — 부연설명" 꼬리 제거 (IM 하이라이트 headline — brief 결합 형식)
  s = s.split(/\s[—–]\s/)[0] ?? '';
  // R1~R7 프론티어 위원회 검증 어휘 방역 (주식 용어·조어·위치 동어반복·미확인 수취 단정 제거)
  s = s
    .replace(/배당\s*수익률/g, '임대수익률')
    .replace(/배당(?:\s*(?:소득|수익|금))?/g, '임대수익')
    .replace(/소유사\s*사용(?:분)?/g, '일부 자가사용')
    .replace(/([가-힣0-9]+)\s+배후에\s*인접한?/g, (_full, noun: string) => {
      if (/[을를]$/.test(noun)) return `${noun} 배후로 둔`;
      const last = Array.from(noun).pop() ?? '';
      const code = last.charCodeAt(0);
      const hasBatchim = code >= 0xac00 && code <= 0xd7a3 ? (code - 0xac00) % 28 !== 0 : false;
      return `${noun}${hasBatchim ? '을' : '를'} 배후로 둔`;
    })
    .replace(/배후에\s*인접한?/g, '배후로 둔')
    .replace(/리모델링\s*밸류애드/g, '임대 재구성')
    .replace(/임대수익\s*상승\s*여력/g, '월세 수입 추가 확보')
    .replace(/메인\s*거리\s*전면\s*코너/g, '메인 상권 코너 입지')
    .replace(/대로변\s*접면으로/g, '대로변 입지로')
    .replace(/대로변\s*접면/g, '대로변 입지')
    .replace(/잔금\s*후\s*6\s*개월\s*(?:내\s*)?매도인\s*(?:책임\s*)?명도\s*협의/g, '잔금 후 6개월 내 매도인 명도 조건')
    .replace(
      /잔금\s*시(?!\s*(?:(?:전\s*층|일부\s*층|상층|저층|[1-9](?:\s*~\s*[1-9])?\s*층|전체)\s*)?(?:명도|인도|입주|이전|지급|정산|협의|가능|공실))/g,
      (match, offset: number, source: string) =>
        /명도|인도/.test(source.slice(offset)) ? match : '잔금시 명도',
    )
    .replace(/(?:단독\s*사옥\s*사용\s*또는\s*층별\s*임대\s*가능|층별\s*임대·용도\s*확인\s*후\s*사옥\s*활용)/g, '사옥 직접 사용·통임대 모두 검토 가능')
    .replace(/확보한\s*업무공간/g, '확보')
    .replace(/레스토랑/g, '음식점')
    .replace(/클리닉/g, '병의원')
    .replace(/((?:월\s*임대료|계약\s*월세|월세)\s*[\d,.\s~억천만원대내외]+?)\s*수취(?=$|\s|[,.])/g, '$1');
  s = s
    .replace(ELLIPSIS_RE, ' ')
    .replace(/["“”'‘’「」『』]/g, '')
    .replace(/^\s*\[(?:입지|현황|임대\s*[/·]\s*명도\s*조건|임대\s*조건|명도\s*조건|개발\s*여건|수익|특징|규모|가격|접근성)\]\s*/g, '')
    .replace(/^\s*(?:[-•·*▶▷✔✓]\s*|\d{1,2}(?:\.(?!\d)\s*|\)\s*))/, '')
    .replace(/(?<![0-9]),(?=[가-힣A-Za-z0-9])/g, ', ')
    .replace(/전\s+층(?=\s*(?:명도|단독|사용|사옥|임대|공실|인도))/g, '전층')
    .replace(/\s+/g, ' ')
    .trim();
  s = s.replace(/[\s.,!?~;:·、。]+$/u, '').replace(/^[\s,·]+/, '').trim();
  return fixKoreanPostpositions(s);
}

/** "신사역과 잠원역" → "신사·잠원역", "A 및 B" → "A·B" */
function compactConjunctions(s: string): string {
  return s
    .replace(/([가-힣A-Za-z0-9]+)역\s*(?:과|와|및|,)\s*([가-힣A-Za-z0-9]+)역/g, '$1·$2역')
    .replace(/\s+및\s+/g, '·')
    .replace(/\s*·\s*/g, '·');
}

/**
 * 글자 수 초과 시에만 작동하는 현장 중개 단축 어휘 무손실 압축기.
 * 이미 max 이하인 중개인 원문은 절대 건드리지 않는다.
 */
export function compressBrokerPhraseLossless(input: string, maxChars: number = DEAL_CARD_LINE_MAX): string {
  let s = input.replace(/\s+/g, ' ').trim();
  const replacements: ReadonlyArray<readonly [RegExp, string]> = [
    [/지하철\s*도보\s*(\d+\s*분)\s*(?:이내|거리)?/g, '역세권 도보 $1'],
    [/도보\s*(\d+\s*분)\s*이내\s*역세권/g, '역세권 도보 $1'],
    [/공실\s*없이\s*전\s*층\s*(?:임대|운영)(?:\s*중)?/g, '전 층 만실 운영'],
    [/추가\s*수선비\s*부담\s*없음/g, '수선 부담 없음'],
    [/내외관\s*리모델링\s*완료(?:해|되어)?/g, '내외관 리모델링·'],
    [/임직원\s*출퇴근(?:이)?\s*편리(?:한)?/g, '출퇴근 편리'],
    [/즉시\s*입주\s*가능한?\s*단독\s*사옥/g, '즉시 입주 단독사옥'],
    [/명도\s*협의\s*완료(?:\s*건물|\s*매물)?/g, '명도 협의 완료'],
    [/공원을?\s*정면으로\s*접한/g, '공원 정면'],
    [/정면으로\s*접한/g, '정면'],
    [/근린생활시설\s*(빌딩|건물)/g, '근생 $1'],
    [/엘리베이터/g, '승강기'],
    [/(\d)\s+(분|초|층|평|㎡|억|만|원|년|대|호|실|%)/g, '$1$2'],
  ];
  for (const [re, rep] of replacements) {
    if (countDealCardChars(s) <= maxChars) break;
    s = s.replace(re, rep).replace(/\s*·\s*/g, '·').replace(/\s+/g, ' ').trim();
  }
  return s;
}

export interface RepairDealCardLineOptions {
  max?: number;
  /** 교정 결과가 비었을 때 사용할 대체 문구 (이 문구도 교정된다). */
  fallback?: string;
}

/**
 * 딜카드 한 줄 문구를 ≤max 자의 완결 체언형으로 교정한다 (결정적·멱등).
 * - 이미 짧고 완결된 문구는 그대로 둔다(중개사 원문 존중).
 * - 부정/극성 체언("없음", "무", "불요")만 단독 탈락시켜 의미가 뒤집히는 현상을 차단한다.
 */
export function repairDealCardLine(
  raw: string | null | undefined,
  optionsOrMax: number | RepairDealCardLineOptions = {},
): string {
  const options: RepairDealCardLineOptions =
    typeof optionsOrMax === 'number' ? { max: optionsOrMax } : optionsOrMax;
  const max = options.max ?? DEAL_CARD_LINE_MAX;
  let s = basicNormalize(String(raw ?? ''));
  if (!s) return options.fallback ? repairDealCardLine(options.fallback, { max }) : '';

  s = rewritePredicateEnding(s);
  s = compactConjunctions(s);
  s = stripDanglingTail(s, max);

  if (countDealCardChars(s) > max) {
    s = compressBrokerPhraseLossless(s, max);
    s = stripDanglingTail(s, max);
  }

  // Claude T1-02/03 (R10): Clause-level drop FIRST (preserving full '2028년 2월까지' / '2027년 9월까지'),
  // then atomic rent-free end-date preservation before any mid-phrase word chopping.
  // 1) If line combines two distinct facts via '·' and exceeds max, drop the trailing clause cleanly instead of leaving
  //    broken fragments like "2층 렌트프리 2027년 9월까지·3층 절반 직접".
  if (countDealCardChars(s) > max && s.includes('·')) {
    const parts = s.split('·').map((p) => p.trim()).filter(Boolean);
    const keepRfEndDate = /(?:렌트프리|무상임대)[^·,\n]{0,16}(?:20)?\d{2}년\s*\d{1,2}월(?:\s*(?:말|\d{1,2}일))?까지/;
    // If trailing part itself holds the rent-free end date (e.g. "계약 월세 합계 2천만원대·렌트프리(2028년 2월까지)"),
    // compress leading modifiers first instead of dropping the rent-free end-date clause!
    const lastPartHasRfEndDate = keepRfEndDate.test(parts[parts.length - 1] || '');
    if (!lastPartHasRfEndDate) {
      while (parts.length > 1 && countDealCardChars(parts.join('·')) > max) {
        const candidate = parts.slice(0, -1).join('·');
        if (countDealCardChars(candidate) >= 8) {
          parts.pop();
        } else {
          break;
        }
      }
      const rejoined = parts.join('·');
      if (countDealCardChars(rejoined) <= max && countDealCardChars(rejoined) >= 8) {
        s = rejoined;
      }
    }
  }
  // 2) If line holds a rent-free end date (YYYY년 M월까지) and STILL exceeds max, trim verbose leading modifiers FIRST
  //    (without shortening 2028년 -> 28년 when a trailing comma clause can be cleanly dropped instead).
  if (
    countDealCardChars(s) > max &&
    /(?:렌트프리|무상임대)[^·,\n]{0,16}(?:20)?\d{2}년\s*\d{1,2}월(?:\s*(?:말|\d{1,2}일))?까지/.test(s)
  ) {
    const leadTrims: Array<[RegExp, string]> = [
      [/^계약\s*월세\s*합계\s+/, '계약 월세 '],
      [/^계약\s*월세\s+/, '월세 '],
      [/^월\s*임대료\s*합계\s+/, '월세 '],
      [/^임대\s*운영\s*중이며\s*/, ''],
      [/일부\s*임차층\s+렌트프리/, '일부 렌트프리'],
      [/\((\d{4}년\s*\d{1,2}월(?:\s*(?:말|\d{1,2}일))?까지)\)/, ' $1'],
    ];
    for (const [re, rep] of leadTrims) {
      if (countDealCardChars(s) <= max) break;
      s = s.replace(re, rep).replace(/\s+/g, ' ').trim();
    }
    // Only compress 2028년 -> 28년 if there is no trailing comma clause to drop cleanly
    if (countDealCardChars(s) > max && !s.includes(',')) {
      s = s.replace(/렌트프리\s+20(\d{2}년\s*\d{1,2}월(?:\s*(?:말|\d{1,2}일))?까지)/, '렌트프리 $1');
    }
  }

  if (countDealCardChars(s) > max) {
    let tokens = stripInnerParticles(s.split(/\s+/).filter(Boolean));
    s = tokens.join(' ');
    if (countDealCardChars(s) > max) {
      tokens = tokens.filter((t) => !FILLER_WORDS.has(t));
      s = tokens.join(' ');
    }
    while (countDealCardChars(s) > max && tokens.length > 1) {
      const lastTok = tokens[tokens.length - 1];
      if (POLARITY_TAIL_NOUNS.has(lastTok) && tokens.length >= 2) {
        // Wave 14C (Pillar 4 live catch): Never chop "전" off "전층 명도 합의 전" leaving inverted "전층 명도 합의"!
        // Drop the entire trailing clause back to the last comma/middledot if present, else drop the whole negated phrase.
        const commaIdx = tokens.reduce(
          (acc, tok, i) => (i < tokens.length - 1 && /[,·]$/.test(tok) ? i : acc),
          -1,
        );
        if (commaIdx >= 0 && commaIdx >= 1) {
          tokens = tokens.slice(0, commaIdx + 1);
          tokens[tokens.length - 1] = tokens[tokens.length - 1].replace(/[,·]+$/, '');
        } else {
          let dropCount = Math.min(tokens.length - 1, 2);
          const m3 = tokens[tokens.length - 3];
          const m4 = tokens[tokens.length - 4];
          if (m3 && /^(?:추가|별도|초기|공실|명도|수선|임차|권리금|인허가|건축허가|합의|협의)$/.test(m3) && tokens.length >= 4) {
            dropCount = 3;
            if (m4 && /^(?:전층|전\s*층|일부|신축|임차인)$/.test(m4) && tokens.length >= 5) {
              dropCount = 4;
            }
          }
          tokens = tokens.slice(0, -dropCount);
        }
      } else {
        tokens = tokens.slice(0, -1);
      }
      s = stripDanglingTail(tokens.join(' '), max);
      tokens = s.split(/\s+/).filter(Boolean);
    }
    if (countDealCardChars(s) > max) {
      // 띄어쓰기 없는 단일 덩어리: 최후 수단으로 코드포인트 절단 후 꼬리 정리
      s = stripDanglingTail(Array.from(s).slice(0, max).join('').trim(), max);
    }
  }

  // 절단 과정에서 닫히지 않은 여는 괄호 조각("(1989년" 등)이 남으면 괄호 앞까지 깔끔히 제거
  if ((s.match(/\(/g)?.length ?? 0) > (s.match(/\)/g)?.length ?? 0)) {
    s = stripDanglingTail(s.replace(/\s*\([^)]*$/, ''), max);
  }
  s = s
    .replace(/[\s,·]+$/, '')
    .replace(/^[\s,·]+/, '')
    .replace(ORPHAN_LEADING_FRAGMENT_RE, '')
    .trim();
  if (countDealCardChars(s) < 2) {
    return options.fallback && options.fallback !== raw
      ? repairDealCardLine(options.fallback, { max })
      : s;
  }
  return s;
}

export interface DealCardLineAssessment {
  count: number;
  max: number;
  isOver: boolean;
  isDangling: boolean;
  hasEllipsis: boolean;
  isSentenceStyle: boolean;
  ok: boolean;
  /** 고객 화면에 실제로 표시될 교정 문구 */
  repaired: string;
}

/** 편집기 카운터(14/18)와 경고 상태 계산용. */
export function assessDealCardLine(
  text: string | null | undefined,
  max: number = DEAL_CARD_LINE_MAX,
): DealCardLineAssessment {
  const value = String(text ?? '');
  const count = countDealCardChars(value);
  const isOver = count > max;
  const isDangling = endsWithDanglingParticle(value);
  const hasEllipsis = /…|⋯|‥|\.{2,}/.test(value);
  const isSentenceStyle = /(?:습니다|입니다|니다|해요|어요|아요)[.!\s]*$/.test(value.trim());
  const repaired = repairDealCardLine(value, { max });
  return {
    count,
    max,
    isOver,
    isDangling,
    hasEllipsis,
    isSentenceStyle,
    ok: count > 0 && !isOver && !isDangling && !hasEllipsis,
    repaired,
  };
}

const BARE_GENERIC_NOUN_RE =
  /^(?:임대\s*)?(?:수익률|대지|연면적|면적|규모|평수|입지|위치|가격)$/;
const SENTENCE_STYLE_ENDING_RE = /(?:습니다|입니다|니다|해요|어요|아요)[.!\s]*$/;

/** 고객 화면용 엄격 검증: 비어있지 않음 · ≤max · 말줄임 없음 · 조사/서술어 문장형으로 끝나지 않음 · 단일 일반명사 금지. */
export function isCompleteDealCardLine(text: string | null | undefined, max = DEAL_CARD_LINE_MAX): boolean {
  const v = String(text ?? '').trim();
  const openParens = v.match(/\(/g)?.length ?? 0;
  const closeParens = v.match(/\)/g)?.length ?? 0;
  return (
    v.length > 0 &&
    openParens === closeParens &&
    !BARE_GENERIC_NOUN_RE.test(v) &&
    !SENTENCE_STYLE_ENDING_RE.test(v) &&
    countDealCardChars(v) <= max &&
    !/…|⋯|\.{2,}/.test(v) &&
    !endsWithDanglingParticle(v)
  );
}

export const GENERIC_POINT_FALLBACKS: readonly [string, string, string] = [
  '주요 동선 접면 상권 입지',
  '공실 부담 적은 임차 구성',
  '임대 조건·운영 현황 확인 가능',
];

/** 장점 3줄을 교정한다. 빈 칸은 fallbacks(기본: 숫자 없는 정성 문구)로 채울 수 있다. */
export function repairDealCardPoints(
  points: readonly (string | null | undefined)[] | null | undefined,
  options: { max?: number; fillEmpty?: boolean; fallbacks?: readonly string[] } = {},
): [string, string, string] {
  const src = Array.isArray(points) ? points : [];
  const fallbacks = options.fallbacks ?? GENERIC_POINT_FALLBACKS;
  const maxChars = options.max ?? DEAL_CARD_LINE_MAX;
  const out: string[] = [];
  for (let i = 0; i < 3; i++) {
    const repaired = repairDealCardLine(src[i] ?? '', { max: maxChars });
    out.push(
      repaired ||
        (options.fillEmpty ? repairDealCardLine(fallbacks[i] ?? '', { max: maxChars }) : ''),
    );
  }
  return [out[0], out[1], out[2]];
}

// ── 숫자 근거(grounding) 검증 ───────────────────────────────────────────────

const NUM_WITH_UNIT_RE = /(\d+(?:[.,]\d+)*)\s*(%p|%|억|만|평|㎡|층|년|분|m|대|호|실|개|배)?/g;

function normalizeNum(n: string): string {
  return n.replace(/,/g, '').replace(/\.0+$/, '');
}

function collectGroundedNumberSets(context: string): { known: Set<string>; knownPct: Set<string> } {
  const known = new Set<string>();
  const knownPct = new Set<string>();
  const ctxStr = String(context ?? '');
  for (const m of ctxStr.matchAll(NUM_WITH_UNIT_RE)) {
    const num = normalizeNum(m[1]);
    known.add(num);
    if (m[2] === '%' || m[2] === '%p') {
      knownPct.add(num);
    }
    // Claude T1-08 (R8): 2-digit Korean years in memo ("28년 2월까지", "27년 9월") ground their 4-digit form ("2028", "2027")
    if (m[2] === '년' && /^(?:2[4-9]|3[0-9])$/.test(num)) {
      known.add(`20${num}`);
    }
  }
  for (const m of ctxStr.matchAll(/(?:^|[\s(,·/])(2[4-9]|3[0-9])\.([01]?\d)(?:\.([0-3]?\d))?(?=\s*(?:월|말|까지|만기|종료|[,.)\s]|$))/g)) {
    known.add(m[1]);
    known.add(`20${m[1]}`);
    known.add(String(Number(m[2])));
  }
  for (const m of ctxStr.matchAll(/(?:yieldPct|수익률|공실률|용적(?:률)?|건폐(?:율)?)[^0-9]{0,15}(\d+(?:[.,]\d+)*)/gi)) {
    const num = normalizeNum(m[1]);
    known.add(num);
    knownPct.add(num);
  }
  return { known, knownPct };
}

/** 출력 문구 중 입력(context)에 근거가 없는 숫자 목록 (단위 없는 1~2자리 정수는 무시). */
export function findUngroundedNumbers(text: string, context: string): string[] {
  const { known, knownPct } = collectGroundedNumberSets(context);
  const unknown: string[] = [];
  for (const m of String(text ?? '').matchAll(NUM_WITH_UNIT_RE)) {
    const num = normalizeNum(m[1]);
    const unit = m[2];
    if (!unit && /^\d{1,2}$/.test(num)) continue;
    const isPct = unit === '%' || unit === '%p';
    const isGrounded = isPct ? knownPct.has(num) : known.has(num);
    if (!isGrounded && !unknown.includes(num)) unknown.push(num);
  }
  return unknown;
}

/** 근거 없는 숫자 표현("연 4%대", "도보 3분")을 제거하고 남은 문구를 정리한다. */
export function stripUngroundedNumbers(text: string, context: string): { cleaned: string; stripped: string[] } {
  const unknown = findUngroundedNumbers(text, context);
  if (unknown.length === 0) return { cleaned: text, stripped: [] };
  const { known, knownPct } = collectGroundedNumberSets(context);
  let next = text;
  for (const num of unknown) {
    const escaped = num.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    if (known.has(num) && !knownPct.has(num)) {
      next = next.replace(
        new RegExp(`(?:연\\s*|약\\s*)?(?<![0-9.,])${escaped}(?:[.,]\\d+)?\\s*(?:%p|%대|%)(?!\\d)`, 'g'),
        ' ',
      );
    } else {
      next = next.replace(
        new RegExp(`(?:연\\s*|약\\s*|도보\\s*|월\\s*)?(?<![0-9.,])${escaped}(?:[.,]\\d+)?\\s*(?:%p|%대|%|분|층|년|억|만|평|㎡|m|대|호|실|개|배)?대?(?:\\s*(?:이상|이하|내외|미만|초과|정도|가량))?(?!\\d)`, 'g'),
        ' ',
      );
    }
  }
  next = next
    .replace(/(?:자주식\s*)?주차\s*(?:이상|이하|내외|미만|초과)(?:\s|,|$)/g, ' ')
    .replace(/\s+/g, ' ')
    .replace(/^[·,.\s]+|[·,.\s]+$/g, '')
    .trim();
  // Claude T1-07 (R8): Reject broken lines where stripping an ungrounded number left orphan unit fragments ("1층 카페 원대 임대료")
  if (/(?:^|[\s·,(])(?:원대|만원대|천만원대|억대|억원대|평대)(?=[\s·,)]|$)/.test(next)) {
    return { cleaned: '', stripped: unknown };
  }
  return { cleaned: next, stripped: unknown };
}

// ── 한 줄 제목 파생 (근거 기반) ─────────────────────────────────────────────

export interface DealCardHeadlineSource {
  posture?: 'income' | 'owner_occupied' | 'value_add' | string;
  points?: readonly (string | null | undefined)[];
  headline?: string | null;
  region?: string | null;
  use?: string | null;
  memo?: string | null;
  completionYear?: number | null;
}

const FEATURE_RULES: ReadonlyArray<{ re: RegExp; label: string }> = [
  { re: /잔금(?:\s*시|일)?\s*전\s*층\s*(?:명도|공실\s*인도|인도)/, label: '잔금 시 전층 명도' },
  { re: /잔금(?:\s*시|일)?\s*(?:명도|공실\s*인도|인도)/, label: '잔금 시 인도' },
  { re: /(?:전\s*층\s*)?명도\s*완료/, label: '전층 명도 완료' },
  { re: /전\s*층\s*명도\s*(?:가능|예정|조건|협의(?!\s*(?:전|안|미|불가|없)))/, label: '전층 명도 가능' },
  { re: /즉시\s*(?:자가\s*사옥\s*|단독\s*사옥\s*)?입주/, label: '즉시입주' },
  { re: /[1-9]층\s*(?:1실만\s*|일부\s*)?공실|일부\s*공실/, label: '일부 공실' },
  { re: /공실.*(?:리뉴얼|신규\s*임차|신규\s*임대|수익\s*개선)|임대\s*재구성/, label: '일부 공실' },
  { re: /먹자골목|활성화\s*상권|번화가/, label: '먹자골목' },
  { re: /생활\s*상권|대단지\s*주거/, label: '생활상권' },
  { re: /정방형\s*코너/, label: '정방형 코너' },
  {
    re: /메인\s*(?:거리|상권)\s*(?:전면\s*)?코너.*(?:임대차\s*승계|승계\s*조건)|(?:임대차\s*승계|승계\s*조건).*메인\s*(?:거리|상권)\s*(?:전면\s*)?코너/,
    label: '임대차 승계 코너',
  },
  { re: /메인\s*(?:거리|상권)\s*(?:전면\s*)?코너/, label: '메인상권 코너' },
  {
    re: /(?:경의선\s*숲길|연무장길|가로수길).*(?:코너|각지)|(?:코너|각지).*(?:경의선\s*숲길|연무장길|가로수길)/,
    label: '전면 코너',
  },
  { re: /경의선\s*숲길/, label: '숲길 인접' },
  { re: /연무장길|가로수길/, label: '상권 인접' },
  { re: /테헤란로\s*코어|코어\s*대형|프라임\s*(?:대형\s*)?오피스|대형\s*오피스/, label: '대로변 코너' },
  { re: /([2-9])\s*필지.*코너|코너.*([2-9])\s*필지/, label: '대로변 코너' },
  { re: /카페·병의원|음식점·병의원|의원·약국/, label: '카페·병의원 임차' },
  { re: /더블\s*역세권|(?:\S+·\S+역)/, label: '더블역세권' },
  { re: /역세권|역\s*도보|역\s*인접|역\s*접근|[1-9]호선/, label: '도보권' },
  { re: /대로변|광대로/, label: '대로변' },
  { re: /코너|각지/, label: '코너' },
  { re: /임대차\s*(?:포괄\s*)?승계/, label: '수익형' },
  { re: /신축\s*부지|신축\s*가용|단기\s*임대\s*후\s*신축|철거\s*후\s*신축/, label: '신축부지' },
  { re: /올\s*리모델링|리모델링\s*완료|내외관\s*리모델링/, label: '리모델링' },
  // '신축 부지'(철거 대상 노후 건물)나 '리모델링 가능'을 '신축급'으로 허위 표기하는 오변환 원천 차단
  { re: /신축급|최근\s*준공/, label: '신축급' },
  { re: /자주식\s*주차\s*(?:\d+\s*대|확보|완비|가능)/, label: '자주식주차' },
  { re: /주차\s*\d+\s*대/, label: '주차 확보' },
  { re: /용적률|증축/, label: '증축·신축' },
  { re: /사옥/, label: '사옥' },
];

export const POSTURE_HEADLINE_POOL: Readonly<Record<string, readonly string[]>> = {
  income: [
    '핵심 상권 수익형 빌딩',
    '임대 수익 검토 가능 빌딩',
    '상권 접근성 갖춘 수익형 매물',
    '배후 수요 형성된 임대형 빌딩',
    '임대 수익 검토할 임대형 빌딩',
  ],
  owner_occupied: [
    '단독 사옥 활용 가능한 빌딩',
    '본사 이전에 적합한 사옥 매물',
    '임직원 동선 갖춘 사옥형 빌딩',
    '사옥·임대 병행 가능한 빌딩',
    '자가 사용 적합한 사옥형 빌딩',
  ],
  value_add: [
    '리모델링·가치개선 검토 매물',
    '중장기 토지 활용 검토 부지',
    '리모델링·용도 활용 검토 빌딩',
    '외관·공간 개선 가능한 빌딩',
    '개발·리모델링 검토 상업 빌딩',
  ],
};

function extractHeadlineLocationAnchor(region?: string | null, contextText?: string): string {
  const ctx = `${region ?? ''} ${contextText ?? ''}`.trim();
  const corridorMatch = ctx.match(/(테헤란로|경의선숲길|도산대로|강남대로|양화로|연트럴파크)/);
  const dualStationMatch = ctx.match(/([가-힣0-9]{2,4}역?·[가-힣0-9]{2,4}역)/);
  const stationMatch = ctx.match(/([가-힣0-9]{2,5}역)(?:세권|\s*도보|\s*인접|\s*사거리|\s*인근)?/);
  const cleanReg = String(region ?? '')
    .replace(/^서울(?:특별시|시)?\s*/, '')
    .replace(/^경기(?:도)?\s*/, '')
    .replace(/\s*일대$|\s*인근$/g, '')
    .trim();

  // [CC-04 정책 1] 구 단위로 낮춘 블라인드 카드(예: '종로구', '영등포구', '분당구')에서는 특정 역명 노출을 차단하고 권역명으로 고정
  if (/^[가-힣]{2,5}구$/.test(cleanReg)) {
    if (/^(?:종로구|중구)$/.test(cleanReg)) return '도심권역';
    if (/^영등포구$/.test(cleanReg) && /여의도/.test(ctx)) return '여의도 인접';
    return cleanReg.replace(/구$/, '');
  }

  // 시/군 + 동(경기도 부천 심곡동, 용인 보정동 등) 또는 구를 뺀 핵심 동/권역 추출
  if (corridorMatch && corridorMatch[1] === '테헤란로') return '테헤란로';
  if (dualStationMatch) return dualStationMatch[1];
  if (
    stationMatch &&
    !/^(?:지하철역|전철역)$/.test(stationMatch[1]) &&
    !/(?:지역|권역|(?<!입)구역|영역|광역|(?<!대)전역|내역|무역|검역|방역|면역|번역|통역)$/.test(stationMatch[1])
  ) {
    const st = stationMatch[1];
    if (cleanReg && /^(?:용인|부천|성남|수원)(?!구)/.test(cleanReg)) {
      const city = cleanReg.split(/\s+/)[0];
      const cityRoot = city ? city.replace(/시$/, '') : '';
      if (city && !city.endsWith('구') && cityRoot && !st.startsWith(cityRoot)) {
        return `${city} ${st}`;
      }
    }
    return st;
  }
  if (!cleanReg) return '';
  const parts = cleanReg.split(/\s+/).filter(Boolean);
  if (parts.length >= 2) {
    const [first, second] = parts;
    if (/구$/.test(first) && /(?:동|가|권역)$/.test(second)) {
      const shortDong = second.replace(/\d+가$/, '권역');
      return shortDong;
    }
    return `${first} ${second.replace(/\d+가$/, '')}`.trim();
  }
  return parts[0] ?? '';
}

function resolveConciseAssetNoun(
  posture: string,
  use?: string | null,
  contextText?: string,
): string {
  const useStr = String(use ?? '').trim();
  const bodyCtx = String(contextText ?? '');
  const ctx = `${useStr} ${bodyCtx}`;
  if (/신축\s*부지|나대지|철거\s*후\s*신축/.test(ctx)) return '신축부지';
  const isGenericFallbackUse =
    useStr === '근생·임대 빌딩' ||
    (useStr === '근린생활시설' && bodyCtx.trim().length > 0 && !/근린|근생/.test(bodyCtx));
  if (!isGenericFallbackUse && /근린|근생/.test(useStr)) return '근생';
  if (posture === 'owner_occupied') return '사옥';
  if (/법인\s*사옥|자가\s*사옥|단독\s*사옥/.test(ctx)) return '사옥';
  if (/오피스|업무시설/.test(ctx)) return '오피스';
  if (/근린|근생/.test(bodyCtx)) return '근생';
  if (posture === 'value_add') return /근린|근생/.test(bodyCtx) ? '근생빌딩' : '빌딩';
  return '빌딩';
}

/** 셀링포인트 없이 '지역 + 용도'만 단순 복사한 제목인지 판별 (예: "마포구 동교동 제1종근린생활시설") */
export function isBareRegionUseHeadline(
  headline: string | null | undefined,
  chipsOrRegion?: { region?: string | null; use?: string | null } | string | null,
  maybeUse?: string | null,
): boolean {
  const chips =
    typeof chipsOrRegion === 'string' || chipsOrRegion === null
      ? { region: chipsOrRegion, use: maybeUse }
      : chipsOrRegion;
  const h = String(headline ?? '').trim();
  if (!h) return true;
  let stripped = h;
  const tokens = [
    chips?.region,
    chips?.use,
    ...(String(chips?.region ?? '').split(/\s+/)),
    '제1종근린생활시설',
    '제2종근린생활시설',
    '근린생활시설',
    '업무시설',
    '매물',
    '빌딩',
    '건물',
  ]
    .map((t) => String(t ?? '').trim())
    .filter((t) => t.length >= 2)
    .sort((a, b) => b.length - a.length);
  for (const tok of tokens) {
    stripped = stripped.split(tok).join(' ');
  }
  return stripped.replace(/[\s·,/()-]+/g, '').length < 2;
}

const DISQUALIFIED_IM_SECTION_STUB_RE =
  /(?:입지와\s*토지\s*비중|운영과\s*업종\s*구성|토지\s*비중$|업종\s*구성$)/;

function sanitizeLegacyPointLine(raw: string | null | undefined): string {
  const cleaned = basicNormalize(String(raw ?? ''));
  if (!cleaned) return '';
  if (DISQUALIFIED_IM_SECTION_STUB_RE.test(cleaned)) return '';
  // 저수익(<3.5%) 정밀 소수 노출 문구는 딜카드 장점에서 배제하되, '연 3%대' 같은 정수 대역 구간 표기는 보존
  const ym = cleaned.match(/(?:수익률|연)\s*(\d+(?:\.\d+)?)\s*%(?!대)/);
  if (ym) {
    const v = parseFloat(ym[1]);
    if (Number.isFinite(v) && v > 0 && v < 3.5) return '';
  }
  return cleaned;
}

/**
 * [입지/역세권 앵커 + 핵심 강점 + 매물 성격] 공식으로 ≤24자 한 줄 제목 후보 목록을 만든다.
 * - 수익률(%)은 입력 장점에 실제로 3.5% 이상으로 있을 때만 사용한다.
 * - '신축 부지'(철거용 노후 부지)를 절대 '신축급'으로 왜곡하지 않는다.
 */
export function deriveDealCardHeadlineCandidates(src: DealCardHeadlineSource): string[] {
  const posture = src.posture || 'income';
  const joined = [...(src.points || []), src.memo || ''].filter(Boolean).join(' ');
  const yieldMatch = joined.match(
    /(?:수익률|순수익률|임대수익률|연(?:\s*수익률)?)\s*(?:약\s*)?(\d+(?:\.\d+)?)\s*%(대)?/,
  );
  const isConditionalHeadlineYield = (() => {
    if (!yieldMatch || yieldMatch.index === undefined) return false;
    const beforeWin = joined.slice(Math.max(0, yieldMatch.index - 20), yieldMatch.index);
    const afterWin = joined.slice(
      yieldMatch.index + yieldMatch[0].length,
      yieldMatch.index + yieldMatch[0].length + 20,
    );
    return (
      /(?:만실\s*시|기대|예상|추정|목표|가정|잠재)/.test(beforeWin) ||
      /(?:이상\s*가능|가능|예정|전망|기대|조건부)/.test(afterWin)
    );
  })();
  const yieldNum = yieldMatch ? parseFloat(yieldMatch[1]) : NaN;
  const yieldStr =
    yieldMatch &&
    !isConditionalHeadlineYield &&
    Number.isFinite(yieldNum) &&
    yieldNum >= 3.5 &&
    yieldNum <= 20
      ? `${yieldMatch[1]}%${yieldMatch[2] ?? ''}`
      : null;

  const isOldBuilding =
    typeof src.completionYear === 'number' &&
    src.completionYear > 1900 &&
    new Date().getFullYear() - src.completionYear > 10;

  const hasNegativeEvictionSignal =
    /(?:명도[^\n,.]{0,20}(?:미합의|합의(?:가|는|도)?\s*(?:아직\s*)?(?:안\s*(?:됨|됐|되었|된)|전)|협의\s*전|미협의|미확정|소송|불가|아직\s*안\s*끝)|입주\s*불가|전\s*층\s*사용\s*미확정)/.test(
      joined,
    );
  const POSITIVE_EVICTION_LABELS = new Set([
    '잔금 시 전층 명도',
    '잔금 시 인도',
    '전층 명도 완료',
    '전층 명도 가능',
    '즉시입주',
  ]);
  const features: string[] = [];
  for (const rule of FEATURE_RULES) {
    if (hasNegativeEvictionSignal && POSITIVE_EVICTION_LABELS.has(rule.label)) continue;
    if (rule.label === '신축급' && (isOldBuilding || /신축\s*부지|철거/.test(joined))) continue;
    if (rule.re.test(joined) && !features.includes(rule.label)) features.push(rule.label);
    if (features.length >= 5) break;
  }
  if (features.includes('잔금 시 전층 명도') || features.includes('잔금일 전층 인도')) {
    for (const dup of ['잔금 시 인도', '잔금일 인도', '전층 명도 완료', '전층 명도 가능']) {
      const i = features.indexOf(dup);
      if (i >= 0) features.splice(i, 1);
    }
  }
  if (features.includes('더블역세권')) {
    for (const dup of ['역세권', '도보권']) {
      const i = features.indexOf(dup);
      if (i >= 0) features.splice(i, 1);
    }
  }
  if (features.some((f) => f !== '코너' && f.includes('코너'))) {
    const i = features.indexOf('코너');
    if (i >= 0) features.splice(i, 1);
  }
  if (features.includes('다필지 코너')) {
    const i = features.indexOf('다필지 통합');
    if (i >= 0) features.splice(i, 1);
  }
  if (features.includes('대로변 코너') || features.includes('대로변 대형')) {
    const i = features.indexOf('대로변');
    if (i >= 0) features.splice(i, 1);
  }
  if (features.includes('신축부지')) {
    const i = features.indexOf('신축급');
    if (i >= 0) features.splice(i, 1);
  }
  if (features.includes('자주식주차')) {
    const i = features.indexOf('주차 확보');
    if (i >= 0) features.splice(i, 1);
  }

  const anchor = extractHeadlineLocationAnchor(src.region, joined);
  const cleanSrcRegion = String(src.region ?? '')
    .replace(/^서울(?:특별시|시)?\s*/, '')
    .replace(/^경기(?:도)?\s*/, '')
    .replace(/\s*일대$|\s*인근$/g, '')
    .trim();
  const isGuOnlyBlindRegion = /^[가-힣]{2,5}구$/.test(cleanSrcRegion);
  const assetNoun = resolveConciseAssetNoun(posture, src.use, joined);
  const isSubwayStationAnchor = anchor.endsWith('역') && !anchor.endsWith('권역');
  const isDualStationAnchor = anchor.includes('·') && isSubwayStationAnchor;
  const guSafeFeatures = isGuOnlyBlindRegion
    ? (() => {
        const mapped = features
          .map((f) => (f === '도보권' ? '역세권' : f.includes('코너') ? '대로변' : f))
          .filter((f) => !f.includes('코너') && f !== '카페·병의원 임차');
        const dedup: string[] = [];
        for (const f of mapped) {
          if (!dedup.includes(f)) dedup.push(f);
        }
        if (dedup.includes('역세권')) {
          return ['역세권', ...dedup.filter((f) => f !== '역세권')];
        }
        return dedup;
      })()
    : features;
  // '일부 공실'이 '대로변'보다 제목 앞머리에 먼저 나와 후킹을 해치는 어순 보정 ("수원시청역 대로변 일부 공실 근생")
  if (guSafeFeatures.includes('일부 공실') && guSafeFeatures.includes('대로변')) {
    const idxVac = guSafeFeatures.indexOf('일부 공실');
    const idxAve = guSafeFeatures.indexOf('대로변');
    if (idxVac >= 0 && idxAve > idxVac) {
      guSafeFeatures[idxVac] = '대로변';
      guSafeFeatures[idxAve] = '일부 공실';
    }
  }
  const walkMatch = joined.match(/([가-힣0-9]{2,6}역)\s*도보\s*(\d{1,2})\s*분/);
  const stationWalkAnchor =
    !isGuOnlyBlindRegion &&
    walkMatch &&
    isSubwayStationAnchor &&
    anchor === walkMatch[1]
      ? `${walkMatch[1]} 도보 ${walkMatch[2]}분`
      : '';
  const effectiveAnchor = stationWalkAnchor || anchor;

  const nonStationFeatures = guSafeFeatures.filter(
    (f) =>
      !(isSubwayStationAnchor && f === '역세권') &&
      !(Boolean(stationWalkAnchor) && f === '도보권') &&
      !(isDualStationAnchor && (f === '더블역세권' || f === '도보권')),
  );
  const filteredFeatures = nonStationFeatures.filter(
    (f) =>
      !(assetNoun === '신축부지' && (f === '신축부지' || f === '증축·신축')) &&
      !(assetNoun === '사옥' && (f === '사옥 적합' || f === '사옥')),
  );
  // 역세권 앵커("~역", 단 "~권역" 제외)가 있을 때 '더블역세권'·'도보권'을 역 바로 뒤에 배치하여 어순 꼬임 방지
  const nonRedundantFeatures = isSubwayStationAnchor
    ? [
        ...filteredFeatures.filter((f) => f === '더블역세권' || f === '도보권'),
        ...filteredFeatures.filter((f) => f !== '더블역세권' && f !== '도보권'),
      ]
    : filteredFeatures;

  const rawCandidates: string[] = [];

  // 1순위: [입지/역세권(+도보 분) 앵커] + [핵심 강점 1~2개] + [매물 성격]
  if (effectiveAnchor) {
    if (posture === 'income' && yieldStr && nonRedundantFeatures[0]) {
      const yieldFeatCand = `${effectiveAnchor} 연 ${yieldStr} ${nonRedundantFeatures[0]} ${assetNoun}`;
      if (countDealCardChars(yieldFeatCand) <= DEAL_CARD_ONE_LINE_HEADLINE_MAX) {
        rawCandidates.push(yieldFeatCand);
      }
    }
    if (stationWalkAnchor && posture === 'income' && /(?:1\s*~\s*[3-9]층|전\s*층|만실|임대\s*중|카페)/.test(joined)) {
      const rentBandHit = joined.match(/월세(?:\s*합계)?\s*(\d[\d,]*만원대|\d+억원대)/)?.[1];
      const rentWalkCand = rentBandHit
        ? `${stationWalkAnchor} 월세 ${rentBandHit} ${assetNoun === '근생' ? '근생' : '빌딩'}`
        : '';
      if (rentWalkCand && countDealCardChars(rentWalkCand) <= DEAL_CARD_ONE_LINE_HEADLINE_MAX) {
        rawCandidates.push(rentWalkCand);
      }
      const hasMultiCategory = /(?:업종\s*분산|층별\s*임차)/.test(joined);
      const incomeWalkCand = hasMultiCategory
        ? `${stationWalkAnchor} 다층 수익형 ${assetNoun === '근생' ? '근생빌딩' : '빌딩'}`
        : `${stationWalkAnchor} 역세권 ${assetNoun === '근생' ? '근생빌딩' : '빌딩'}`;
      if (countDealCardChars(incomeWalkCand) <= DEAL_CARD_ONE_LINE_HEADLINE_MAX) {
        rawCandidates.push(incomeWalkCand);
      }
    }
    if (stationWalkAnchor && posture === 'owner_occupied' && /잔금\s*시\s*전\s*층\s*(?:명도|인도)/.test(joined)) {
      const ownerWalkCand = `${stationWalkAnchor}, 잔금 시 전층 명도 사옥`;
      if (countDealCardChars(ownerWalkCand) <= DEAL_CARD_ONE_LINE_HEADLINE_MAX) {
        rawCandidates.push(ownerWalkCand);
      }
    }
    if (nonRedundantFeatures.length >= 2) {
      const twoFeatCand = `${effectiveAnchor} ${nonRedundantFeatures[0]} ${nonRedundantFeatures[1]} ${assetNoun}`;
      if (countDealCardChars(twoFeatCand) <= DEAL_CARD_ONE_LINE_HEADLINE_MAX) {
        rawCandidates.push(twoFeatCand);
      }
      rawCandidates.push(`${effectiveAnchor} ${nonRedundantFeatures[0]} ${assetNoun}`);
    } else if (nonRedundantFeatures.length === 1) {
      rawCandidates.push(`${effectiveAnchor} ${nonRedundantFeatures[0]} ${assetNoun}`);
    } else if (posture === 'income' && yieldStr) {
      rawCandidates.push(`${effectiveAnchor} 연 ${yieldStr} ${assetNoun}`);
    }
  }

  // 2순위: 수익률 + 핵심 강점 + 매물 성격 (입지 미입력 시)
  const parts: string[] = [];
  if (posture === 'income' && yieldStr) parts.push(`연 ${yieldStr}`);
  parts.push(...nonRedundantFeatures.slice(0, 3));

  const postureNoun =
    assetNoun === '신축부지'
      ? '신축부지'
      : posture === 'owner_occupied'
        ? '사옥'
        : posture === 'value_add'
          ? '리모델링 빌딩'
          : assetNoun;

  if (parts.length === 1) {
    rawCandidates.push(`${parts[0]} ${postureNoun}`);
  } else if (parts.length >= 2) {
    rawCandidates.push(`${parts.slice(0, 2).join(' ')} ${postureNoun}`);
    rawCandidates.push(parts.join(' '));
  }

  if (posture === 'income' && yieldStr) {
    rawCandidates.push(`연 ${yieldStr} 임대수익 ${assetNoun}`);
    if (nonRedundantFeatures[0]) rawCandidates.push(`연 ${yieldStr} ${nonRedundantFeatures[0]} 매물`);
  }

  for (const feat of nonRedundantFeatures) {
    rawCandidates.push(anchor ? `${anchor} ${feat} ${postureNoun}` : `${feat} ${postureNoun}`);
  }

  if (anchor) {
    const evidenceText = [src.headline, ...(src.points || [])]
      .filter(Boolean)
      .join(' ');
    const hasStationEvidence = /(?:[가-힣0-9]{2,6}(?<![지권구영광전내])역(?=\s|$|세권|도보|인근|인접|사거리|출구)|도보\s*\d+\s*분|역세권)/.test(evidenceText);
    const zoningMatch = evidenceText.match(/(?:제)?([123]종\s*(?:일반|전용)?주거|준주거|일반상업|근린상업|준공업)/);
    const postureTag =
      posture === 'owner_occupied'
        ? '법인 사옥 빌딩'
        : assetNoun === '신축부지'
          ? hasStationEvidence
            ? '역세권 신축부지'
            : zoningMatch
              ? `${zoningMatch[1].replace(/\s+/g, '')} 신축부지`
              : '신축부지'
          : '알짜 수익형 빌딩';
    rawCandidates.push(`${anchor} ${postureTag}`);
  }

  const pool = POSTURE_HEADLINE_POOL[posture] ?? POSTURE_HEADLINE_POOL.income;
  rawCandidates.push(...pool);

  const hasRepeatedHeadlineToken = (line: string): boolean => {
    const toks = line
      .split(/[\s·,/()-]+/)
      .map((t) => t.trim())
      .filter((t) => t.length >= 2);
    const seenTok = new Set<string>();
    for (const tok of toks) {
      if (seenTok.has(tok)) return true;
      seenTok.add(tok);
    }
    return false;
  };

  const unique: string[] = [];
  const seen = new Set<string>();
  for (const raw of rawCandidates) {
    const cleaned = repairDealCardLine(raw, { max: DEAL_CARD_ONE_LINE_HEADLINE_MAX });
    if (!cleaned || !isCompleteDealCardLine(cleaned, DEAL_CARD_ONE_LINE_HEADLINE_MAX)) continue;
    if (hasRepeatedHeadlineToken(cleaned)) continue;
    // 매매 딜카드 제목이 '임대'로 끝나 임차인 모집 광고로 오독되는 현상 차단
    if (/\s임대$/.test(cleaned)) continue;
    if (isBareRegionUseHeadline(cleaned, { region: src.region, use: src.use })) continue;
    const key = cleaned.replace(/\s+/g, '');
    if (seen.has(key)) continue;
    seen.add(key);
    unique.push(cleaned);
  }
  return unique.length > 0 ? unique : ['핵심 상권 수익형 빌딩'];
}

export function deriveDealCardHeadline(src: DealCardHeadlineSource): string {
  return deriveDealCardHeadlineCandidates(src)[0] || '핵심 상권 수익형 빌딩';
}

/**
 * 직전/제외 제목 목록과 겹치지 않는 새로운 ≤18자 근거 기반 제목을 고른다.
 * 후보가 모두 소진되면 제외 목록 크기를 기준으로 순환해 매 클릭마다 문구가 바뀌도록 보장한다.
 */
export function pickFreshDealCardHeadline(
  src: DealCardHeadlineSource,
  avoidHeadlines: readonly (string | null | undefined)[] = [],
): string {
  const candidates = deriveDealCardHeadlineCandidates(src);
  const avoidSet = new Set(
    [src.headline, ...avoidHeadlines]
      .map((h) => String(h ?? '').replace(/\s+/g, '').trim())
      .filter(Boolean),
  );
  const fresh = candidates.find((c) => !avoidSet.has(c.replace(/\s+/g, '')));
  if (fresh) return fresh;
  const fallbackIdx = avoidSet.size % candidates.length;
  return candidates[fallbackIdx] ?? candidates[0] ?? '안정 임대수익 매물';
}

/**
 * 제목이 셀링포인트 없이 썸네일 칩(지역 + 용도)만 그대로 베낀 경우에만 빈 문자열로 돌려보내 파생 제목으로 대체한다.
 * `[권역/역세권 + 핵심 강점 + 매물 성격]` 결합형 제목(예: "당산권역 다필지 통합 코너 빌딩")의 입지 앵커는 보존한다.
 */
export function stripChipRepetition(text: string, chips: { region?: string; use?: string }): string {
  const trimmed = String(text ?? '').trim();
  if (!trimmed) return '';
  if (isBareRegionUseHeadline(trimmed, chips)) return '';
  return trimmed;
}

export interface DealCardCopyFields {
  headline?: string;
  points: [string, string, string] | string[];
  posture?: string;
  region?: string;
  use?: string;
  priceBand?: string;
}

/**
 * 카드 전체 문구 정규화: 장점 3줄 교정(IM 섹션 라벨·저수익·'배당' 세정 포함) + 빈 제목 또는 단순 지역+용도 복붙 제목을 근거 기반 파생 제목으로 채움.
 */
export function normalizeDealCardCopy<T extends DealCardCopyFields>(
  card: T,
  options: { fillHeadline?: boolean } = {},
): T {
  const rawSrcPoints = Array.isArray(card.points) ? card.points : [];
  const hasDisqualifiedStub = rawSrcPoints.some(
    (p) => typeof p === 'string' && p.trim().length > 0 && !sanitizeLegacyPointLine(p),
  );
  const cleanedRawPoints = rawSrcPoints.map((p) => sanitizeLegacyPointLine(p));
  const points = repairDealCardPoints(cleanedRawPoints, {
    fillEmpty: hasDisqualifiedStub,
  });
  let headline = repairDealCardLine(card.headline ?? '', { max: DEAL_CARD_HEADLINE_MAX });
  const hasContent = Boolean(
    card.region?.trim() || card.use?.trim() || card.priceBand?.trim() || points.some((p) => p),
  );
  if (
    options.fillHeadline &&
    hasContent &&
    (!headline || isBareRegionUseHeadline(headline, { region: card.region, use: card.use }))
  ) {
    headline = deriveDealCardHeadline({
      posture: card.posture,
      points,
      region: card.region,
      use: card.use,
    });
  }
  const samePoints = Array.isArray(card.points) && points.every((p, i) => p === (card.points[i] ?? ''));
  if (samePoints && headline === (card.headline ?? '')) return card;
  return { ...card, headline, points };
}
