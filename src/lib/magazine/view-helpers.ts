/**
 * src/lib/magazine/view-helpers.ts — 독자 뷰어 클라이언트/서버 공용 순수 헬퍼 (node 전용 import 금지)
 */
import { decodeEntities } from './escape';
import { isSimpleEdition, SIMPLE_NEWS_LIMIT } from './simple-format';
import { hasSyntheticScore, stripSyntheticScore } from './strip-synthetic-score';

/**
 * 카카오 공유 썸네일 등 절대 OG 이미지 URL.
 * `/api/og/magazine` 라우트는 쿼리(`brokerId`, `date`)만 받는다 — 경로형(`/api/og/magazine/{slug}`)은 404 (T3-10).
 */
export function buildOgImageUrl(baseUrl: string, slug: string, date: string): string {
  const base = baseUrl.replace(/\/+$/, '');
  return `${base}/api/og/magazine?brokerId=${encodeURIComponent(slug)}&date=${encodeURIComponent(date)}`;
}

/**
 * 설문 중복 방지용 익명 방문자 ID — 열람 분석과 같은 `visitor-id.ts`(단일 출처, localStorage `cre_mag_vid`, JSON `{id,createdAt}`)의
 * 구현을 그대로 노출한다. 이 파일에서 키·저장 형식을 따로 정의하거나 localStorage 에 직접 쓰지 않는다(실습2b: 투표 후 ID 가 바뀌던 충돌).
 */
export { getOrCreateVisitorId } from './visitor-id';

// ─────────────────────────────────────────────────────────────
// 금액·숫자 표기 (U-05: `65억`, T3-43: NOI 만원 정수)
// ─────────────────────────────────────────────────────────────

function withComma(n: number): string {
  return String(Math.round(n)).replace(/\B(?=(\d{3})+(?!\d))/g, ',');
}

/**
 * 금액(원) → 독자 표기 (헌법 §3 단일 규칙):
 * - 1억 미만: `5,400만` (`0.xx억` 영구 금지)
 * - 1억 이상 ~ 10억 미만: 소수 1자리 허용 (`6.1억`, `6억`)
 * - 10억 이상 ~ 1조(10,000억) 미만: 소수점 억 금지 (`2,250억 9,000만`, `1,200억`)
 * - 1조(10,000억) 이상: `조` 단위 변환 (`1조 500억`, `2조`)
 */
export function formatPriceKo(won: unknown): string {
  if (typeof won === 'string') {
    const t = won.trim();
    if (!t) return '-';
    if (Number.isNaN(Number(t))) return t;
  }
  const n = typeof won === 'number' ? won : Number(won);
  if (!Number.isFinite(n) || n <= 0) return '-';
  if (n >= 1_000_000_000_000) {
    const totalEok = Math.round(n / 100_000_000);
    const jo = Math.floor(totalEok / 10_000);
    const remEok = totalEok % 10_000;
    return remEok > 0
      ? `${jo.toLocaleString('ko-KR')}조 ${remEok.toLocaleString('ko-KR')}억`
      : `${jo.toLocaleString('ko-KR')}조`;
  }
  if (n >= 1_000_000_000) {
    let wholeEok = Math.floor(n / 100_000_000);
    let remMan = Math.round((n - wholeEok * 100_000_000) / 10_000_000) * 1_000;
    if (remMan >= 10_000) {
      wholeEok += 1;
      remMan = 0;
    }
    if (wholeEok >= 10_000) {
      const jo = Math.floor(wholeEok / 10_000);
      const remEok = wholeEok % 10_000;
      return remEok > 0
        ? `${jo.toLocaleString('ko-KR')}조 ${remEok.toLocaleString('ko-KR')}억`
        : `${jo.toLocaleString('ko-KR')}조`;
    }
    return remMan > 0
      ? `${wholeEok.toLocaleString('ko-KR')}억 ${remMan.toLocaleString('ko-KR')}만`
      : `${wholeEok.toLocaleString('ko-KR')}억`;
  }
  if (n >= 100_000_000) {
    const eok = Math.round((n / 100_000_000) * 10) / 10;
    if (eok >= 10) return '10억';
    return `${
      Number.isInteger(eok)
        ? eok.toLocaleString('ko-KR')
        : eok.toLocaleString('ko-KR', { minimumFractionDigits: 1, maximumFractionDigits: 1 })
    }억`;
  }
  if (n >= 10_000) return `${withComma(n / 10_000)}만`;
  return withComma(n);
}

/** 만원 정수 표기 (천 단위 콤마). 예) 28,500만원 / -1,190만원. NOI 등 소수점 없이 표기한다. */
export function formatManwonInt(won: number): string {
  if (!Number.isFinite(won)) return '-';
  const man = Math.round(won / 10_000);
  return `${man < 0 ? '-' : ''}${withComma(Math.abs(man))}만원`;
}

/** 월 현금흐름 부호 표기: +1,438만 / −1,190만 (부호는 색에만 의존하지 않는다). */
export function formatSignedManwon(won: number): string {
  if (!Number.isFinite(won)) return '-';
  const man = Math.round(won / 10_000);
  if (man === 0) return '0만';
  return `${man > 0 ? '+' : '−'}${withComma(Math.abs(man))}만`;
}

// ─────────────────────────────────────────────────────────────
// 타깃·섹션 순서·섹션 on/off (DC-9, DC-10)
// ─────────────────────────────────────────────────────────────

export type ViewerTarget = 'all' | 'buyer' | 'seller';

/** `?target=` 값 정규화. 알 수 없는 값은 all, 소유주(owner*)는 seller 로 취급. */
export function parseViewerTarget(raw: string | string[] | null | undefined): ViewerTarget {
  const v = (Array.isArray(raw) ? raw[0] : raw ?? '').trim().toLowerCase();
  if (v === 'buyer') return 'buyer';
  if (v === 'seller' || v === 'owner' || v === 'owner_individual') return 'seller';
  return 'all';
}

/** 세무 섹션은 전체·매수·매도 타깃 모두에 노출한다 (V-NL-M1-02). */
export function taxVisibleForTarget(target: ViewerTarget): boolean {
  return target === 'all' || target === 'buyer' || target === 'seller';
}

export const VIEWER_SECTION_IDS = [
  'ai_briefing',
  'field_note',
  'theme_of_week',
  'featured_deals',
  'poll',
  'subscribe_cta',
  'broker_profile',
  'market_data',
  'news_curation',
  'auction_picks',
  'reports',
  'sentiment_index',
  'tax_clinic',
  'roi_calculator',
  'referral',
] as const;
export type ViewerSectionId = (typeof VIEWER_SECTION_IDS)[number];

const ORDER_ALL: readonly ViewerSectionId[] = [
  'ai_briefing', 'field_note', 'news_curation', 'featured_deals', 'broker_profile', 'subscribe_cta',
  'theme_of_week', 'market_data', 'poll', 'auction_picks', 'reports', 'sentiment_index', 'roi_calculator', 'tax_clinic', 'referral',
];
const ORDER_BUYER: readonly ViewerSectionId[] = [
  'ai_briefing', 'field_note', 'news_curation', 'featured_deals', 'broker_profile', 'subscribe_cta',
  'roi_calculator', 'theme_of_week', 'poll', 'market_data', 'auction_picks', 'reports', 'sentiment_index', 'tax_clinic', 'referral',
];
const ORDER_SELLER: readonly ViewerSectionId[] = [
  'ai_briefing', 'field_note', 'news_curation', 'featured_deals', 'broker_profile', 'subscribe_cta',
  'market_data', 'sentiment_index', 'theme_of_week', 'poll', 'tax_clinic', 'auction_picks', 'reports', 'roi_calculator', 'referral',
];

export const DEFAULT_SECTIONS: Readonly<Record<ViewerTarget, readonly ViewerSectionId[]>> = {
  all: ORDER_ALL,
  buyer: ORDER_BUYER,
  seller: ORDER_SELLER,
};

function promoteSectionsNearFront(order: string[], promoted: readonly string[]): string[] {
  const present = promoted.filter((id) => order.includes(id));
  if (present.length === 0) return order;
  const rest = order.filter((id) => !present.includes(id));
  const anchorIdx = rest.includes('field_note')
    ? rest.indexOf('field_note') + 1
    : rest.includes('ai_briefing')
      ? rest.indexOf('ai_briefing') + 1
      : 0;
  return [...rest.slice(0, anchorIdx), ...present, ...rest.slice(anchorIdx)];
}

/**
 * 렌더 순서. 에디션이 `section_order` 를 가지면 그 순서(+구독·프로필을 뒤에 붙임), 없으면 타깃별 기본 순서.
 * buyer/seller 타깃이 명시된 경우에는 간단 모드 기본 section_order 가 있더라도 핵심 섹션을 앞쪽으로 우선 배치한다.
 * 에디터의 DEFAULT_SECTION_ORDER(12개)에는 'reports'가 누락되어 있을 수 있으므로,
 * customOrder가 주어졌을 때 'reports'가 빠져 있으면 'auction_picks' 바로 뒤(또는 'subscribe_cta' 앞)에 보충한다.
 * 레퍼럴·세무는 기본 순서에서 항상 맨 뒤쪽(강등, U-05).
 */
export function resolveSectionOrder(
  target: ViewerTarget,
  customOrder?: unknown,
): string[] {
  if (Array.isArray(customOrder) && customOrder.length > 0) {
    const ids = customOrder.filter((x): x is string => typeof x === 'string');
    let out = ids.filter((id, i) => ids.indexOf(id) === i);
    if (out.length > 0) {
      if (!out.includes('reports') && out.includes('auction_picks')) {
        const auctionIdx = out.indexOf('auction_picks');
        out.splice(auctionIdx + 1, 0, 'reports');
      }
      if (target === 'buyer') {
        out = promoteSectionsNearFront(out, ['featured_deals', 'roi_calculator']);
      } else if (target === 'seller') {
        out = promoteSectionsNearFront(out, ['market_data', 'tax_clinic']);
      }
      for (const tail of ['subscribe_cta', 'broker_profile']) if (!out.includes(tail)) out.push(tail);
      return out;
    }
  }
  if (target === 'buyer') return [...ORDER_BUYER];
  if (target === 'seller') return [...ORDER_SELLER];
  return [...ORDER_ALL];
}

/** `sections[].enabled === false` 로 꺼진 섹션인지. 항목이 없으면 켜진 것으로 본다. */
export function isSectionEnabled(sections: unknown, id: string): boolean {
  if (!Array.isArray(sections)) return true;
  const entry = sections.find((s) => s && typeof s === 'object' && (s as { id?: unknown }).id === id) as
    | { enabled?: unknown }
    | undefined;
  return !(entry && entry.enabled === false);
}

// ─────────────────────────────────────────────────────────────
// 표지/제목
// ─────────────────────────────────────────────────────────────

/**
 * 표지 h1 과 문서 title 에 같이 쓰는 제목 (T1-16). 에디션 헤드라인이 있으면 그것, 없으면 `{이름}의 CRE 매거진`.
 * 고정 문구('CRE 위클리 매거진')로 폴백하지 않는다.
 */
export function buildMagazineTitle(headline: unknown, brokerName?: string | null): string {
  const h = typeof headline === 'string' ? headline.replace(/\s+/g, ' ').trim() : '';
  if (h) return h;
  const name = (brokerName ?? '').trim();
  return name ? `${name}의 CRE 매거진` : 'CRE 매거진';
}

/** 읽는 시간(분) — 한국어 약 400자/분, 최소 2분. */
export function estimateReadMinutes(texts: Array<string | null | undefined>): number {
  const total = texts.filter(Boolean).join('').length;
  const est = Math.ceil(total / 400);
  return est < 2 ? 2 : est;
}

// ─────────────────────────────────────────────────────────────
// 뉴스·심리 (색 단독 의미 금지, 뉴스 최대 6건 / 간단 포맷은 기본 3건)
// ─────────────────────────────────────────────────────────────

export const MAX_NEWS_ITEMS = 6;

export interface NewsItemView {
  title: string;
  summary: string;
  source: string;
  topic: string;
  sentiment: 'bullish' | 'bearish' | 'neutral';
  url?: string;
  channel?: string;
}

/** 뉴스 제목: HTML 엔티티(`&quot;` 등) 디코드 + 공백 정리 + 앞쪽 `[매체]` 제거. 결과는 React 가 다시 이스케이프한다. */
export function cleanNewsTitle(raw: unknown): string {
  if (typeof raw !== 'string') return '';
  return decodeEntities(raw).replace(/\s+/g, ' ').replace(/^\[.*?\]\s*/, '').trim();
}

/**
 * 뉴스 요약 표시 정리: 엔티티 디코드 후 `핵심 팩트: A | 브로커 임플리케이션: B | …` 구조에서
 * 첫 조각(핵심 팩트 본문)만 남기고 내부 라벨 접두를 제거한다. 파이프가 없는 일반 요약은 그대로(공백만 정리).
 */
export function cleanNewsSummaryText(raw: unknown): string {
  if (typeof raw !== 'string') return '';
  const first = (decodeEntities(raw).split('|')[0] ?? '').replace(/\s+/g, ' ').trim();
  return first.replace(/^핵심\s*팩트\s*[:：]\s*/, '').trim();
}

/** topNews / news_curation 에서 제목이 있는 항목만 최대 6건 (간단 포맷은 기본 3건). */
export function pickTopNews(data: Record<string, unknown>, max?: number): NewsItemView[] {
  const effectiveMax = max ?? (isSimpleEdition(data) ? SIMPLE_NEWS_LIMIT : MAX_NEWS_ITEMS);
  const raw = Array.isArray(data.topNews) ? data.topNews : Array.isArray(data.news_curation) ? data.news_curation : [];
  const out: NewsItemView[] = [];
  for (const n of raw) {
    if (!n || typeof n !== 'object') continue;
    const r = n as Record<string, unknown>;
    const title = cleanNewsTitle(r.title);
    if (!title) continue;
    const s = r.sentiment === 'bullish' || r.sentiment === 'bearish' ? r.sentiment : 'neutral';
    const item: NewsItemView = {
      title,
      summary: cleanNewsSummaryText(r.summary),
      source: typeof r.source === 'string' ? r.source : '',
      topic: typeof r.topic === 'string' ? r.topic : '',
      sentiment: s,
    };
    if (typeof r.url === 'string' && /^https?:\/\//i.test(r.url.trim())) {
      item.url = r.url.trim();
    }
    if (typeof r.channel === 'string' && r.channel.trim()) {
      item.channel = r.channel.trim();
    }
    out.push(item);
    if (out.length >= effectiveMax) break;
  }
  return out;
}

/** 뉴스 감성 표시: 색 점 대신 텍스트+기호를 항상 함께 낸다. */
export function newsSentimentMeta(s: NewsItemView['sentiment']): { label: string; symbol: string } {
  if (s === 'bullish') return { label: '호재', symbol: '▲' };
  if (s === 'bearish') return { label: '악재', symbol: '▼' };
  return { label: '중립', symbol: '–' };
}

/** 투자 심리 점수 → 구간 라벨(텍스트). 색은 보조 수단. */
export function sentimentMeta(score: number): { label: string; bar: string; text: string } {
  if (score >= 70) return { label: '과열 구간', bar: 'from-orange-500 to-rose-500', text: 'text-rose-300' };
  if (score >= 50) return { label: '중립 이상', bar: 'from-emerald-500 to-teal-400', text: 'text-emerald-300' };
  return { label: '위축 구간', bar: 'from-blue-600 to-cyan-400', text: 'text-sky-300' };
}

// ─────────────────────────────────────────────────────────────
// 점수 지표 근거 판정 (P0-05: 출처 없는 점수 숫자는 렌더하지 않는다)
// ─────────────────────────────────────────────────────────────

/**
 * 에디션이 점수 지표(투자 심리 지수 등)를 보여 줄 근거를 갖는지.
 *  - `generation` 메타가 있고 mock 생성이 아니며(`isMock !== true`),
 *  - `sentiment.items` 가 비어 있지 않고 `sentiment.asOf`(기준일)가 있을 때만 true.
 * 과거 발행본의 합성 점수(items=[] · generation 없음)는 false → 점수는 숨긴다.
 */
export function hasScoreEvidence(data: Record<string, unknown>): boolean {
  const gen = data.generation;
  if (!gen || typeof gen !== 'object' || Array.isArray(gen)) return false;
  if ((gen as { isMock?: unknown }).isMock === true) return false;
  const s = data.sentiment;
  if (!s || typeof s !== 'object') return false;
  const { items, asOf } = s as { items?: unknown; asOf?: unknown };
  return Array.isArray(items) && items.length > 0 && typeof asOf === 'string' && asOf.trim().length > 0;
}

/** 표지 keyStats 에서 근거 없는 점수 지표('NN/100' 값, 점수에서 파생된 '시장 상태')를 걷어낸다. 근거가 있으면 그대로. */
export function filterKeyStatsByEvidence<T extends { value?: unknown; label?: unknown }>(
  keyStats: readonly T[],
  evidence: boolean,
): T[] {
  if (evidence) return [...keyStats];
  return keyStats.filter((s) => {
    if (!s || typeof s !== 'object') return false;
    if (typeof s.value === 'string' && hasSyntheticScore(s.value)) return false;
    return s.label !== '시장 상태';
  });
}

/**
 * 본문 텍스트의 'NN/100' 토큰만 제거(문장은 유지)하고, 점수 제거 후 남는 어색한 조사 조각
 * (예: "시장 심리는 으로", "투심은 로", "지수는 이며", 연속 공백)을 매끄러운 한국어로 정제한다.
 * 근거가 있거나 토큰·조사 조각이 없으면 원문을 그대로 돌려준다.
 */
export function cleanScoreText<T extends string | null | undefined>(text: T, evidence = false): T | string {
  if (evidence || typeof text !== 'string') return text;
  const orphanRe = /([은는이가])[ \t]+(?:으로|로|이며|이고|이나|이지만|에서)(?=\s|[,.;:!?]|$)/;
  if (!hasSyntheticScore(text) && !orphanRe.test(text)) return text;
  const preStripped = text.replace(
    /(?<![\d./A-Za-z])\d{1,3}(?:\.\d+)?[ \t]*점?[ \t]*\/[ \t]*100[ \t]*점?(?![\d/A-Za-z])[ \t]*(?:으로|로|이며|이고|이나|이지만|에서)?(?=\s|[,.;:!?)]|$)/g,
    '',
  );
  return stripSyntheticScore(preStripped)
    .replace(/([은는이가])[ \t]+(?:으로|로|이며|이고|이나|이지만|에서)(?=\s|[,.;:!?]|$)/g, '$1')
    .replace(/[ \t]{2,}/g, ' ')
    .replace(/[ \t]+([,.;:·、。!?])/g, '$1')
    .replace(/[ \t]+$/gm, '');
}

const PRICE_ADDRESS_FRAGMENT_RE =
  /^(?:매각가|매매가|매매|호가|분양가|보증금|임대료|월세|급매가|감정가|최저가)(?:\s*[:：]?\s*\d[\d,.]*\s*(?:억|만|천|원)?|\s*인근|\s*)$/i;

/**
 * 매물 주소 필드에 "매각가 230", "매매 150억", "매각가 인근" 등 가격 파편이 잘못 들어간 경우
 * "위치 문의 시 안내"로 정제하고, 상세 번지·도로명 건물번호(예: "동교동 189-6", "심곡동 385",
 * "당산동1가 72-1 외 2필지", "테헤란로 142")가 남아 있으면 동·로 단위 + "인근"으로 마스킹한다.
 */
export function sanitizeDealAddress(address: unknown): string {
  if (typeof address !== 'string') return '위치 문의 시 안내';
  const trimmed = address.replace(/\s+/g, ' ').trim();
  if (!trimmed || trimmed === '-' || PRICE_ADDRESS_FRAGMENT_RE.test(trimmed)) {
    return '위치 문의 시 안내';
  }
  if (/(?:매각가|매매가|매매|호가|분양가)\s*\d/.test(trimmed)) {
    return '위치 문의 시 안내';
  }

  // 이미 "인근" / "일대"로 마스킹되어 있고 번지 패턴이 없으면 그대로 반환
  if (/(?:인근|일대)$/.test(trimmed) && !/\d{1,5}-\d{1,5}|\d+\s*번지/.test(trimmed)) {
    return trimmed;
  }

  // 동/읍/면/리/가 + 산? + 번지(예: 189-6, 385, 1263번지) + 외 N필지 제거 → "...동 인근"
  const dongJibunMasked = trimmed.replace(
    /([가-힣0-9]+(?:동|읍|면|리|가))\s+(?:산\s*)?\d{1,5}(?:-\d{1,5})?(?:\s*번지)?(?:\s*외\s*\d+\s*필지)?.*$/,
    '$1 인근',
  );
  if (dongJibunMasked !== trimmed) {
    return dongJibunMasked.trim();
  }

  // 도로명(대로/로/길) + 건물번호(예: 테헤란로 142, 양평로22길 21) 제거 → "...로 인근"
  const roadNumMasked = trimmed.replace(
    /([가-힣0-9]+(?:대로|로|길))\s+\d{1,5}(?:-\d{1,5})?(?:\s*외\s*\d+\s*필지)?.*$/,
    '$1 인근',
  );
  if (roadNumMasked !== trimmed) {
    return roadNumMasked.trim();
  }

  // 잔여 하이픈 지번 토큰 방어
  if (/\b\d{1,5}-\d{1,5}(?:번지)?\b/.test(trimmed)) {
    const stripped = trimmed
      .replace(/\s*(?:산\s*)?\b\d{1,5}-\d{1,5}(?:번지)?\b(?:\s*외\s*\d+\s*필지)?.*$/, '')
      .trim();
    return stripped ? `${stripped} 인근` : '위치 문의 시 안내';
  }

  return trimmed;
}

// ─────────────────────────────────────────────────────────────
// 시장 온도 (뱃지 설명을 모바일에서도 노출, T3-52)
// ─────────────────────────────────────────────────────────────

export const MARKET_TEMP_VIEW: Readonly<Record<string, { emoji: string; color: string; description: string }>> = {
  '적극 매수': { emoji: '🟩', color: '#10b981', description: '거래 활발 국면 — 거래량 증가와 매수 문의 유입이 관측됩니다' },
  '선별 매수': { emoji: '🟨', color: '#f59e0b', description: '선별 거래 국면 — 입지·조건에 따라 거래가 나뉘고 있습니다' },
  '관망': { emoji: '🟦', color: '#3b82f6', description: '보합·관망 국면 — 매수·매도 눈높이 조정이 이어지고 있습니다' },
  '조정 대기': { emoji: '🟧', color: '#f97316', description: '가격 조정 국면 — 호가·거래 조건 조정이 일부 관측됩니다' },
  '위기 경계': { emoji: '🟥', color: '#ef4444', description: '거래 위축 국면 — 금리·공실 등 리스크 지표를 함께 점검해야 합니다' },
};

const READER_MARKET_STATUS_VIEW_LABELS: Readonly<Record<string, string>> = {
  '적극 매수': '거래 활발',
  '선별 매수': '선별 거래',
  '관망': '보합·관망',
  '조정 대기': '가격 조정',
  '위기 경계': '거래 위축',
};

export function formatReaderMarketStatusLabel(temp: string | null | undefined): string {
  if (typeof temp !== 'string') return '';
  const trimmed = temp.trim();
  if (!trimmed) return '';
  return READER_MARKET_STATUS_VIEW_LABELS[trimmed] ?? trimmed;
}

// ─────────────────────────────────────────────────────────────
// 용어집 (U2-17: Cap Rate·NOI·GBD·NPL 첫 등장 시 탭 가능한 설명)
// ─────────────────────────────────────────────────────────────

export const GLOSSARY: Readonly<Record<string, string>> = {
  'Cap Rate': '연 순영업소득(NOI)을 매입가로 나눈 비율입니다. 건물이 해마다 벌어들이는 수익률의 기준입니다.',
  NOI: '순영업소득. 임대수입에서 관리·운영비를 뺀 금액입니다(대출이자·세금 제외).',
  'Cash-on-Cash': '자기자본수익률. 연 순현금흐름을 실제 투입한 자기자본으로 나눈 비율입니다.',
  GBD: '강남 업무권역(Gangnam Business District). 강남·서초·역삼 일대를 가리킵니다.',
  YBD: '여의도 업무권역(Yeouido Business District)입니다.',
  CBD: '도심 업무권역(Central Business District). 광화문·종로·을지로 일대입니다.',
  NPL: '부실채권. 금융기관이 회수하기 어려워진 대출채권으로, 경매 물건 소싱과 함께 언급됩니다.',
};

const GLOSSARY_TERMS = Object.keys(GLOSSARY).sort((a, b) => b.length - a.length);

export interface GlossarySegment {
  text: string;
  /** 용어집 항목이면 해당 용어 */
  term?: string;
}

/**
 * 문자열을 용어/일반 조각으로 나눈다. 같은 `seen` 집합을 공유하면 용어당 **첫 등장만** 표시한다.
 * 영문자 사이에 낀 경우(예: 'NOIR')는 용어로 보지 않는다.
 */
export function splitGlossary(text: string, seen: Set<string> = new Set()): GlossarySegment[] {
  const out: GlossarySegment[] = [];
  let buf = '';
  let i = 0;
  const isLatin = (ch: string | undefined) => !!ch && /[A-Za-z]/.test(ch);
  while (i < text.length) {
    let matched: string | null = null;
    for (const t of GLOSSARY_TERMS) {
      if (text.startsWith(t, i) && !isLatin(text[i - 1]) && !isLatin(text[i + t.length])) {
        matched = t;
        break;
      }
    }
    if (matched && !seen.has(matched)) {
      if (buf) out.push({ text: buf });
      buf = '';
      out.push({ text: matched, term: matched });
      seen.add(matched);
      i += matched.length;
    } else {
      buf += text[i];
      i += 1;
    }
  }
  if (buf) out.push({ text: buf });
  return out;
}

// ─────────────────────────────────────────────────────────────
// 하단 바 액션 / 전화 링크 (U-03, CTA 위계: 주 1 전화 상담 + 보조 IM 요청, 전화 없으면 대체 CTA)
// ─────────────────────────────────────────────────────────────

/** `tel:` 링크. 8~12자리 숫자만 허용(아니면 null → 전화 CTA 숨김). */
export function toTelHref(phone: unknown): string | null {
  if (typeof phone !== 'string' && typeof phone !== 'number') return null;
  const digits = String(phone).replace(/\D/g, '');
  if (digits.length < 8 || digits.length > 12) return null;
  return `tel:${digits}`;
}

/** 전화번호에서 숫자만 추출 (8~12자리일 때만 반환, 아니면 null). */
export function sanitizeTelHref(phone: unknown): string | null {
  if (typeof phone !== 'string' && typeof phone !== 'number') return null;
  const digits = String(phone).replace(/\D/g, '');
  if (digits.length < 8 || digits.length > 12) return null;
  return digits;
}

/** 60대 독자 가독성용 전화번호 하이픈 포맷 (010-1234-5678, 02-1234-5678 등). */
export function formatPhoneDisplay(phone: unknown): string | null {
  const digits = sanitizeTelHref(phone);
  if (!digits) return null;
  if (digits.startsWith('02')) {
    if (digits.length === 9) return `02-${digits.slice(2, 5)}-${digits.slice(5)}`;
    if (digits.length === 10) return `02-${digits.slice(2, 6)}-${digits.slice(6)}`;
  }
  if (digits.length === 11) {
    return `${digits.slice(0, 3)}-${digits.slice(3, 7)}-${digits.slice(7)}`;
  }
  if (digits.length === 10) {
    return `${digits.slice(0, 3)}-${digits.slice(3, 6)}-${digits.slice(6)}`;
  }
  if (digits.length === 8) {
    return `${digits.slice(0, 4)}-${digits.slice(4)}`;
  }
  return digits;
}

export type ViewerBarAction =
  | { kind: 'call'; label: string; href: string; target: string }
  | { kind: 'contact'; label: string; href: string; target: string }
  | { kind: 'im'; label: string; href: string; target: string }
  | { kind: 'share'; label: string; target: string };

function isSafeHttpUrl(u: unknown): u is string {
  if (typeof u !== 'string') return false;
  try {
    const p = new URL(u);
    return p.protocol === 'https:' || p.protocol === 'http:';
  } catch {
    return false;
  }
}

/**
 * 뷰어 하단 바 액션 목록.
 *  - 전화 있음: [전화 상담(주), IM 요청, 공유]
 *  - 전화 없음: [카톡·문의(주; kakaoUrl 없으면 프로필 문의), IM 요청, 공유] — 둘 다 불가하면 해당 CTA 생략
 *  - slug 가 없으면 slug 의존 CTA(IM 요청·프로필 문의)는 생략
 */
export function buildBottomBarActions(opts: {
  phone?: unknown;
  brokerSlug?: string | null;
  kakaoUrl?: unknown;
}): ViewerBarAction[] {
  const actions: ViewerBarAction[] = [];
  const tel = toTelHref(opts.phone);
  const slug = opts.brokerSlug || null;
  if (tel) {
    actions.push({ kind: 'call', label: '전화 상담', href: tel, target: 'bottom_call' });
  } else if (isSafeHttpUrl(opts.kakaoUrl)) {
    actions.push({ kind: 'contact', label: '카톡 문의', href: opts.kakaoUrl, target: 'bottom_kakao' });
  } else if (slug) {
    actions.push({
      kind: 'contact',
      label: '문의하기',
      href: `/broker-profile/${encodeURIComponent(slug)}?ref=magazine-contact`,
      target: 'bottom_contact',
    });
  }
  if (slug) {
    actions.push({
      kind: 'im',
      label: 'IM 요청',
      href: `/broker-profile/${encodeURIComponent(slug)}?ref=magazine-cta`,
      target: 'bottom_im_request',
    });
  }
  actions.push({ kind: 'share', label: '공유', target: 'bottom_share' });
  return actions;
}

// ─────────────────────────────────────────────────────────────
// 분석 호출 (E4 의 trackClick(target, meta?) 이 없어도 안전)
// ─────────────────────────────────────────────────────────────

/** `analytics.trackClick?.(target, meta)` 를 타입·런타임 모두 안전하게 호출한다. 텔레메트리 실패는 UI 를 막지 않는다. */
export function safeTrackClick(analytics: unknown, target: string, meta?: Record<string, unknown>): void {
  const fn = (analytics as { trackClick?: unknown } | null | undefined)?.trackClick;
  if (typeof fn !== 'function') return;
  try {
    (fn as (t: string, m?: Record<string, unknown>) => void)(target, meta);
  } catch {
    /* 분석 실패는 사용자 동작에 영향 없음 */
  }
}

// ─────────────────────────────────────────────────────────────
// 콘텐츠 존재 판정 (빈/부분 데이터 → EmptyState)
// ─────────────────────────────────────────────────────────────

/** 표지 외에 보여 줄 본문 데이터가 하나라도 있는지. */
export function hasAnyViewerContent(data: Record<string, unknown>): boolean {
  const nonEmptyArr = (v: unknown) => Array.isArray(v) && v.length > 0;
  const nonEmptyStr = (v: unknown) => typeof v === 'string' && v.trim().length > 0;
  const fn = data.field_note as Record<string, unknown> | null | undefined;
  return (
    nonEmptyStr(data.briefing) ||
    nonEmptyStr(data.theme_title) ||
    nonEmptyArr(data.featured_deals) ||
    nonEmptyArr(data.dealHighlights) ||
    nonEmptyArr(data.topNews) ||
    nonEmptyArr(data.news_curation) ||
    nonEmptyArr(data.unit_issues) ||
    nonEmptyArr(data.unitIssues) ||
    nonEmptyArr(data.monthly_charts) ||
    nonEmptyArr(data.monthlyCharts) ||
    nonEmptyArr(data.recentTransactions) ||
    nonEmptyArr(data.auctionPicks) ||
    nonEmptyArr(data.reports) ||
    !!data.rentalTrend ||
    !!data.commercialDistrict ||
    !!data.monthlySummary ||
    !!data.poll ||
    !!data.tax_clinic ||
    !!(fn && Object.values(fn).some(nonEmptyStr))
  );
}

// ─────────────────────────────────────────────────────────────
// 뉴스 토픽 한글화 (T1-UX-3) — 알 수 없는 값은 원문 유지(지어내지 않음)
// ─────────────────────────────────────────────────────────────

const TOPIC_LABELS_KO: Readonly<Record<string, string>> = {
  // 크롤러 키 — 에디터(editor-labels.ts TOPIC_LABELS)와 같은 라벨을 써서 거래/임대 태그가 섞여 보이지 않게 한다
  transaction: '거래·매물', transactions: '거래·매물', deal: '거래·매물',
  rental: '임대·공실', rent: '임대·공실', vacancy: '임대·공실',
  market_trend: '시장 동향', market: '시장 동향', trend: '시장 동향',
  rate: '금리', rates: '금리', interest: '금리', interest_rate: '금리',
  policy: '정책', regulation: '규제', tax: '세제',
  supply: '공급', redevelopment: '재건축·재개발', development: '개발·재개발',
  finance: '금융·금리', loan: '대출', auction: '경매', npl: 'NPL',
  office: '오피스', retail: '상가', 'small-building': '꼬마빌딩', landmark: '랜드마크',
  economy: '경제', macro: '거시경제', investment: '투자',
  inheritance: '상속·증여', wealth: '자산관리·절세', gift_tax: '상속·증여', legal: '법률·세무',
  culture: '문화·예술', lifestyle: '라이프·웰니스', art: '미술·전시', architecture: '건축·공간',
  wellness: '웰니스·건강', golf: '골프·레저',
  commercial_trend: '상권·트렌드', fnb: '미식·F&B', brand: '브랜드·리테일', tech: '테크·교양',
  other: '기타', general: '일반',
};

export function topicLabelKo(topic: string): string {
  const t = (topic ?? '').trim();
  if (!t) return '';
  return TOPIC_LABELS_KO[t.toLowerCase().replace(/[\s-]+/g, '_')] ?? TOPIC_LABELS_KO[t.toLowerCase()] ?? t;
}
