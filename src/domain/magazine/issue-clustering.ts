/**
 * src/domain/magazine/issue-clustering.ts — AI 클러스터링 AXIOS형 단위 이슈 5선 & 와이드 포스트잇 카드 SSOT
 *
 * 중개인 고도화 요구사항 반영:
 *  - 일간(Daily)·주간(Weekly)·월간(Monthly) 모두 단위 이슈 5건(ISSUE_CARD_COUNT = 5) 고정 구성
 *  - 중개인 개인 설정(권역 preferredRegions, 뉴스 큐레이션 분야 preferredChannels) 기반 가중치 클러스터링 및 비부동산 가십 차단
 *  - AXIOS 카드뉴스형 제목(최대 2줄 대형 헤드라인) + 해설 브리프(2줄 부제형 핵심 요약, 2문장)
 *  - 각 이슈는 적절한 파스텔 색상의 박스 배경(5톤: amber, sky, mint, lavender, peach)으로 와이드 포스트잇 메모(카드뉴스)처럼 렌더링
 *
 * 클라이언트·서버 공용 순수 모듈 (Node 전용 import 금지).
 */

import type { AxiosUnitIssue, PostItTone } from './types';
import {
  CURATED_CHANNEL_POOL,
  NEWS_CHANNEL_MAP,
  areArticlesSameEvent,
  inferCreArticleSentiment,
  inferPublisherFromUrl,
  isArticleFreshForCadence,
  isCreRelevantArticle,
  isSpecificNewsChannelId,
  resolveNewsChannel,
  type MagazineCadenceKind,
  type NewsPoolItem,
  type NewsletterToneStance,
  type SpecificNewsChannelId,
} from './news-channels';
import { expandRegionKeywords } from './broker-preferences';
import { evaluateCreNewsworthiness } from './newsworthiness-gate';

export const ISSUE_CARD_COUNT = 5;

export const CADENCE_ISSUE_COUNT = {
  daily: { min: 1, max: 3 },
  weekly_standard: { min: 1, max: 5 },
  weekly_simple: { min: 0, max: 3 },
  monthly_standard: { min: 1, max: 5 },
  monthly_simple: { min: 1, max: 3 },
} as const;

export function resolveCadenceMaxIssues(
  cadence?: 'daily' | 'weekly' | 'monthly' | 'special',
  formatMode?: 'standard' | 'simple',
  explicitMax?: number,
): number {
  if (typeof explicitMax === 'number' && Number.isFinite(explicitMax) && explicitMax >= 1) {
    return Math.min(ISSUE_CARD_COUNT, Math.floor(explicitMax));
  }
  if (cadence === 'daily') return CADENCE_ISSUE_COUNT.daily.max;
  if (cadence === 'weekly') {
    return formatMode === 'simple'
      ? CADENCE_ISSUE_COUNT.weekly_simple.max
      : CADENCE_ISSUE_COUNT.weekly_standard.max;
  }
  if (cadence === 'monthly') {
    return formatMode === 'simple'
      ? CADENCE_ISSUE_COUNT.monthly_simple.max
      : CADENCE_ISSUE_COUNT.monthly_standard.max;
  }
  return ISSUE_CARD_COUNT;
}

const MUST_CARRY_SPECULATION_RE = /(?:기대감|가능성|전망에|점쳐|예상|우려로)\s*(?:리츠|주가|시장|반등|하락)/;
const MUST_CARRY_POLL_RE = /(?:채권전문가|전문가|설문|응답자|전망|예상|관측)/;
const MUST_CARRY_ACTUAL_ACTION_RE = /(?:동결|인상했|인하했|결정|단행|유지키로)/;
const MUST_CARRY_RATE_RE =
  /(?:기준금리.*(?:인상|인하|동결|올려|올렸|내려|내렸|상향|하향|조정|0\.\d+%p|25bp|50bp)|금통위.*(?:기준금리|통화정책|결정)|한국은행.*기준금리.*(?:인상|인하|동결|올|내))/;
const MUST_CARRY_EFFECTIVE_RULE_RE =
  /(?:시행|공포|확정|대법원\s*판례).*(?:상임법|상가임대차|지방세|종부세|취득세|토지거래허가|담보인정비율|LTV)/;

const MUST_CARRY_OPINION_COLUMN_RE =
  /^\[[^\]]*(?:돋보기|칼럼|시론|기고|사설|데스크|기자수첩|단상|프리즘|초점|머니&엔터|광화문에서)[^\]]*\]|^\[[가-힣A-Za-z0-9\s·&]+\/[가-힣A-Za-z0-9\s]+\]|(?:칼럼|머니&엔터)/;

export function isBodylessNewsStub(item: {
  title?: string | null;
  summary?: string | null;
}): boolean {
  if (typeof item.summary !== 'string') return false;
  const trimmed = item.summary
    .replace(/https?:\/\/\S+/gi, ' ')
    .replace(/\bwww\.\S+/gi, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  if (!trimmed || trimmed.length < 22) return true;
  if (/관련\s*최신\s*시장\s*(?:브리핑|소식)입니다\.?$/.test(trimmed)) return true;
  const normTitle = String(item.title ?? '').replace(/\s+/g, '');
  const normSummary = trimmed.replace(/\s+/g, '');
  const prefix = normTitle.slice(0, 16);
  if (
    prefix.length >= 6 &&
    normSummary.startsWith(prefix) &&
    normSummary.length <= normTitle.length + 18
  ) {
    return true;
  }
  return false;
}

export function detectMustCarryArticle(item: {
  title?: string | null;
  summary?: string | null;
  channel?: string | null;
  publishedAt?: string | null;
  mustCarry?: boolean;
}): boolean {
  if (item.mustCarry === true) return true;
  if (item.channel === 'culture_lifestyle') return false;
  if (isBodylessNewsStub(item)) return false;
  const titleOnly = String(item.title ?? '').replace(/\s+/g, ' ').trim();
  const text = `${titleOnly} ${item.summary ?? ''}`.replace(/\s+/g, ' ').trim();
  if (!titleOnly) return false;
  if (MUST_CARRY_OPINION_COLUMN_RE.test(titleOnly)) return false;
  if (MUST_CARRY_SPECULATION_RE.test(text)) return false;
  if (MUST_CARRY_POLL_RE.test(titleOnly) && !MUST_CARRY_ACTUAL_ACTION_RE.test(titleOnly)) {
    return false;
  }
  if (typeof item.publishedAt === 'string' && item.publishedAt.trim()) {
    const pubMs = Date.parse(item.publishedAt);
    if (Number.isFinite(pubMs) && Date.now() - pubMs > 14 * 86_400_000) {
      return false;
    }
  }
  // 기준금리 결정 필수 소식은 기사 '제목'이 실제 금통위·기준금리 결정을 다룰 때만 인정(요약 배경문구 오탐 차단)
  return MUST_CARRY_RATE_RE.test(titleOnly) || MUST_CARRY_EFFECTIVE_RULE_RE.test(titleOnly);
}

/**
 * 기준금리·대출금리 변동폭(%p)을 원금 기준 연간 이자 변화액(원·한글 표기)으로 결정론 환산한다.
 */
export function computeRateDeltaKrw(
  principalWon = 5_000_000_000,
  deltaPctPoints = 0.25,
): {
  principalWon: number;
  deltaPctPoints: number;
  annualDeltaWon: number;
  annualDeltaManwon: number;
  summaryKo: string;
} {
  const annualDeltaWon = Math.round(principalWon * (deltaPctPoints / 100));
  const annualDeltaManwon = Math.round(annualDeltaWon / 10_000);
  const principalEok = Math.round(principalWon / 100_000_000);
  const deltaFormatted =
    annualDeltaManwon >= 10_000
      ? `${(annualDeltaManwon / 10_000).toFixed(2).replace(/\.00$/, '')}억 원`
      : `${annualDeltaManwon.toLocaleString('ko-KR')}만 원`;
  return {
    principalWon,
    deltaPctPoints,
    annualDeltaWon,
    annualDeltaManwon,
    summaryKo: `${principalEok}억 원 대출 가정 시 이자 한 해 약 ${deltaFormatted}(단순 환산)`,
  };
}

export const POST_IT_TONES: readonly PostItTone[] = [
  'amber',
  'sky',
  'mint',
  'lavender',
  'peach',
] as const;

/** Tier-C 3-A 확정: 5대 채널 고정 파스텔 컬러 매핑 */
export const CHANNEL_FIXED_TONE: Readonly<Record<SpecificNewsChannelId, PostItTone>> = {
  economy_finance: 'amber',
  real_estate: 'sky',
  commercial_trend: 'mint',
  culture_lifestyle: 'lavender',
  tax_wealth: 'peach',
} as const;

export interface PostItToneMeta {
  tone: PostItTone;
  label: string;
  emoji: string;
  /** 카드 배경색 (라이트 웜 페이퍼/포스트잇 톤) */
  cardBg: string;
  /** 카드 테두리색 */
  cardBorder: string;
  /** 좌측 포인트 스트립 색 */
  accentBar: string;
  /** 상단 배지 배경/텍스트 */
  badgeBg: string;
  badgeText: string;
  /** 본문 제목/해설 텍스트 색 */
  titleColor: string;
  bodyColor: string;
  metaColor: string;
  /** 글래스모피즘 카드뉴스 배경 (루미너스 파스텔 오로라 메시 그래디언트 — WCAG AAA 시인성) */
  glassBackground: string;
  /** 글래스 카드 광학 헤어라인 테두리 색 */
  glassBorder: string;
  /** 글래스 배지 반투명 표면 색 */
  glassPillBg: string;
  /** 글래스 배지 미세 링 테두리 색 */
  glassPillBorder: string;
  /** 카드 강조 포인트 색 (번호 칩 점 · 좌측 시그니처 스트립 · 구분선 · 스와치) */
  glassAccent: string;
  /** 카드 외곽 은은한 톤 글로우 + 상단 스페큘러 림 그림자 */
  glassGlow: string;
}

/**
 * SOTA 뉴스/금융 앱(Apple News+ · Toss · Axios · Radix Step 1~3) 기준
 * 루미너스 데이라이트 파스텔 오로라 메시 그래디언트:
 *  - L* 95~98 고명도 펄-파스텔 베이스 위에 듀얼 파스텔 오브를 얹어 현대적 카드뉴스 질감 구현
 *  - 짙은 잉크(#0F172A 제목 15:1+, #1E293B 해설 12:1+)와 결합해 난시·노안 빛번짐(Halation) 없이 WCAG AAA 시인성 보장
 */
function buildGlassMesh(orbA: string, orbB: string, baseFrom: string, baseTo: string): string {
  return [
    `radial-gradient(125% 95% at 0% 0%, ${orbA} 0%, rgba(255,255,255,0) 60%)`,
    `radial-gradient(100% 90% at 100% 100%, ${orbB} 0%, rgba(255,255,255,0) 62%)`,
    `linear-gradient(145deg, ${baseFrom} 0%, ${baseTo} 100%)`,
  ].join(', ');
}

export const POST_IT_TONE_META: Readonly<Record<PostItTone, PostItToneMeta>> = {
  amber: {
    tone: 'amber',
    label: '샴페인 골드',
    emoji: '🟨',
    cardBg: '#FFFBEB',
    cardBorder: '#FDE68A',
    accentBar: '#D97706',
    badgeBg: '#FEF3C7',
    badgeText: '#78350F',
    titleColor: '#0F172A',
    bodyColor: '#1E293B',
    metaColor: '#78350F',
    glassBackground: buildGlassMesh(
      'rgba(253, 230, 138, 0.68)',
      'rgba(254, 215, 170, 0.48)',
      '#FFFDF7',
      '#FEF7E0',
    ),
    glassBorder: 'rgba(217, 119, 6, 0.26)',
    glassPillBg: 'rgba(254, 243, 199, 0.90)',
    glassPillBorder: 'rgba(217, 119, 6, 0.30)',
    glassAccent: '#D97706',
    glassGlow:
      '0 14px 30px -16px rgba(217, 119, 6, 0.24), inset 0 1px 0 rgba(255, 255, 255, 0.94)',
  },
  sky: {
    tone: 'sky',
    label: '세룰리안 스카이',
    emoji: '🟦',
    cardBg: '#F0F9FF',
    cardBorder: '#BAE6FD',
    accentBar: '#0284C7',
    badgeBg: '#E0F2FE',
    badgeText: '#0C4A6E',
    titleColor: '#0F172A',
    bodyColor: '#1E293B',
    metaColor: '#0369A1',
    glassBackground: buildGlassMesh(
      'rgba(186, 230, 253, 0.72)',
      'rgba(199, 210, 254, 0.50)',
      '#F8FCFF',
      '#EAF5FF',
    ),
    glassBorder: 'rgba(2, 132, 199, 0.26)',
    glassPillBg: 'rgba(224, 242, 254, 0.90)',
    glassPillBorder: 'rgba(2, 132, 199, 0.30)',
    glassAccent: '#0284C7',
    glassGlow:
      '0 14px 30px -16px rgba(2, 132, 199, 0.22), inset 0 1px 0 rgba(255, 255, 255, 0.94)',
  },
  mint: {
    tone: 'mint',
    label: '셀라돈 민트',
    emoji: '🟩',
    cardBg: '#ECFDF5',
    cardBorder: '#A7F3D0',
    accentBar: '#059669',
    badgeBg: '#D1FAE5',
    badgeText: '#064E3B',
    titleColor: '#0F172A',
    bodyColor: '#1E293B',
    metaColor: '#047857',
    glassBackground: buildGlassMesh(
      'rgba(167, 243, 208, 0.66)',
      'rgba(153, 246, 228, 0.46)',
      '#F7FEFB',
      '#E8FAF1',
    ),
    glassBorder: 'rgba(5, 150, 105, 0.26)',
    glassPillBg: 'rgba(209, 250, 229, 0.90)',
    glassPillBorder: 'rgba(5, 150, 105, 0.30)',
    glassAccent: '#059669',
    glassGlow:
      '0 14px 30px -16px rgba(5, 150, 105, 0.22), inset 0 1px 0 rgba(255, 255, 255, 0.94)',
  },
  lavender: {
    tone: 'lavender',
    label: '아이리스 라벤더',
    emoji: '🟪',
    cardBg: '#F5F3FF',
    cardBorder: '#DDD6FE',
    accentBar: '#7C3AED',
    badgeBg: '#EDE9FE',
    badgeText: '#2E1065',
    titleColor: '#0F172A',
    bodyColor: '#1E293B',
    metaColor: '#5B21B6',
    glassBackground: buildGlassMesh(
      'rgba(221, 214, 254, 0.72)',
      'rgba(245, 208, 254, 0.48)',
      '#FCFAFF',
      '#F2EEFF',
    ),
    glassBorder: 'rgba(124, 58, 237, 0.25)',
    glassPillBg: 'rgba(237, 233, 254, 0.90)',
    glassPillBorder: 'rgba(124, 58, 237, 0.30)',
    glassAccent: '#7C3AED',
    glassGlow:
      '0 14px 30px -16px rgba(124, 58, 237, 0.22), inset 0 1px 0 rgba(255, 255, 255, 0.94)',
  },
  peach: {
    tone: 'peach',
    label: '로즈 피치',
    emoji: '🟧',
    cardBg: '#FFF1F2',
    cardBorder: '#FECDD3',
    accentBar: '#E11D48',
    badgeBg: '#FFE4E6',
    badgeText: '#881337',
    titleColor: '#0F172A',
    bodyColor: '#1E293B',
    metaColor: '#BE123C',
    glassBackground: buildGlassMesh(
      'rgba(254, 205, 211, 0.68)',
      'rgba(254, 215, 170, 0.46)',
      '#FFF9FA',
      '#FFEDF1',
    ),
    glassBorder: 'rgba(225, 29, 72, 0.24)',
    glassPillBg: 'rgba(255, 228, 230, 0.90)',
    glassPillBorder: 'rgba(225, 29, 72, 0.28)',
    glassAccent: '#E11D48',
    glassGlow:
      '0 14px 30px -16px rgba(225, 29, 72, 0.22), inset 0 1px 0 rgba(255, 255, 255, 0.94)',
  },
};

function decodeBasicEntities(raw: string): string {
  return raw
    .replace(/&amp;/gi, '&')
    .replace(/&quot;/gi, '"')
    .replace(/&#39;|&apos;/gi, "'")
    .replace(/&lt;/gi, '<')
    .replace(/&gt;/gi, '>');
}

/** 카드뉴스 포스트잇 이슈 제목 최대 글자 수 (2줄 권장 · 모바일 360px 3줄 이내 보장 = 44자) */
export const AXIOS_TITLE_MAX_CHARS = 44;
/** 카드뉴스 포스트잇 이슈 해설 최대 글자 수 (1문장 수치·근거 + 2문장 시사점 · 모바일 4줄 이내 = 96자) */
export const AXIOS_BRIEF_MAX_CHARS = 96;
/** 시장 브리핑 표준 줄 수 (3줄 명사형 개조식 뷸렛 목록) */
export const MARKET_BRIEFING_MAX_LINES = 3;
/** 시장 브리핑 줄당 본문 최대 글자 수 (뷸렛 기호 제외 44자 이내) */
export const MARKET_BRIEFING_LINE_MAX_CHARS = 44;
/** 시장 브리핑 전체 권장 글자 수 상한 */
export const MARKET_BRIEFING_MAX_CHARS = 150;

const BUYER_JARGON_REPLACEMENTS: ReadonlyArray<readonly [RegExp, string]> = [
  // R1~R7 프론티어 위원회 검증: 법령·관리비·어법 자동 방역 (하위 용어 치환보다 최우선 실행)
  [/증여일\s*전후\s*6\s*개월\s*이내/g, '증여일 전 6개월부터 증여일 후 3개월까지'],
  [/(?:증여일|증여\s*평가\s*기준일)\s*전후\s*6\s*개월/g, '증여일 전 6개월·후 3개월'],
  [/서울\s*과밀억제권역\s*안에서\s*신설[·/]휴면\s*법인이\s*5년\s*이내에/g, '대도시 과밀억제권역에서 법인을 신설하거나 법령상 휴면법인을 인수한 뒤 5년 이내에'],
  [/공용\s*전기료·청소비·수선충당금/g, '공용 전기료·청소비·승강기 유지비 등 실비'],
  [/상가\s*임차인은\s*유행\s*업종보다\s*잔여\s*계약기간·입금\s*이력부터\s*(?:먼저\s*)?보세요/g, '상가를 살 때는 임차인의 계약 만기와 월세 입금 내역부터 보세요'],
  [/부터\s+먼저\s+보세요/g, '부터 보세요'],
  [/부과\s*기준이\s*계약서와\s*명세서에\s*명확히\s*정리돼\s*있으면\s*정산\s*분쟁을\s*줄이고\s*매각\s*실사\s*신뢰도\s*높아집니다/g, '계약서와 고지서에 같은 배분 기준을 적어 두면 정산 분쟁을 줄이고 매수인에게도 관리비 산정 근거를 설명할 수 있습니다'],
  [/(?:조달\s*금리가|대출\s*금리가|대출\s*이자율[이가]|금리가)\s*차이\s*납니다/g, '대출금리에 차이가 납니다'],
  [/확인\s*기간은\s*(증여일\s*전\s*6\s*개월부터\s*증여일\s*후\s*3\s*개월까지)\s*기준이\s*적용됩니다/g, '확인 기간은 $1입니다'],
  [/매도\s*호가\s*방어력을?\s*좌우합니다/g, '매도 가격을 뒷받침합니다'],
  [/호가\s*방어력/g, '가격 지지력'],
  [/4분기\s*재산세\s*신고/g, '1월 부가세 확정신고'],
  [/소유사\s*사용(?:분)?/g, '일부 자가사용'],
  [/자기자본\s*수익률(?:\s*\(ROE\))?|\bROE\b/gi, '내 돈 대비 실제 수익률'],
  [/표면\s*수익률(?:\s*\(Cap\s*Rate\))?/gi, '단순 연 월세 수익률'],
  [/(?:자본환원율|연\s*임대수익률)\s*\(\s*Cap\s*Rate\s*\)/gi, '자본환원율'],
  [/순영업소득(?:\s*\(\s*NOI\s*\))?|\bNOI\b/g, '세전 순임대수입'],
  [/담보인정비율(?:\s*\(\s*LTV\s*\))?\s*한도|\bLTV\s*한도/g, '대출 한도'],
  [/(?:대출\s*)?한도\s*\(\s*(?:LTV|대출\s*한도\s*비율)\s*\)/g, '대출 가능 금액과 대출 한도 비율'],
  [/담보인정비율(?:\s*\(\s*LTV\s*\))?|\bLTV\b/g, '대출 한도 비율'],
  [/부채상환비율(?:\s*\(\s*DSCR\s*\))?\s*여력|\bDSCR\s*여력/g, '이자 감당 여력'],
  [/부채상환비율(?:\s*\(\s*DSCR\s*\))?|\bDSCR\b/g, '이자 감당 여력'],
  [/부실채권(?:\s*\(\s*NPL\s*\))?|\bNPL\b/g, '경매·부실 채권'],
  // v5: 업계 표준어 본PF·PF는 과잉 순화("본 개발사업 대출") 시 의미 왜곡·고아 어절을 유발하므로 원어 유지
  [/전년\s*(?:동기\s*)?대비\s*\(\s*YoY\s*\)|\bYoY\b/gi, '전년 대비'],
  [/전분기\s*대비\s*\(\s*QoQ\s*\)|\bQoQ\b/gi, '전분기 대비'],
  [/(\d+(?:\.\d+)?)\s*bp(?:\s*\(\s*베이시스포인트\s*\))?\b/gi, '$1베이시스포인트'],
  [/\bOpEx\b/gi, '건물 운영 경비'],
  [/\bIRR\b/g, '연평균 복합 수익률'],
  [/\bWALE\b/g, '평균 잔여 임대기간'],
  [/금리\s*스프레드/gi, '은행 대출금리 차이'],
  [/스프레드/gi, '금리 차이'],
  [/조달\s*금리/gi, '대출 이자율'],
  [/밸류\s*애드|value[\s-]*add/gi, '수리·임차 개선'],
  [/리파이낸싱/gi, '기존 대출 갈아타기'],
  [/레버리지\s*비율/gi, '대출 활용 비중'],
  [/레버리지와/gi, '대출 활용과'],
  [/레버리지/gi, '대출 활용'],
  [/명도\s*여건/gi, '기존 세입자 퇴거 협의'],
  [/프롭테크/gi, '디지털 건물 관리'],
  [/아트테크/gi, '미술품 전시·절세'],
  [/앵커\s*테넌트/gi, '핵심 우량 세입자'],
  [/신축·밸류업/gi, '신축·리모델링'],
  [/밸류업\s*여지/gi, '건축·수익 개선 여지'],
  [/밸류업/gi, '가치 제고'],
  [/캡레이트|Cap\s*Rate/gi, '자본환원율'],
  [/시설\s*보수비\s*\(\s*CapEx\s*\)|캡익스|\bCapEx\b/gi, '시설 보수비'],
  [/AI\s*인텔리전스/gi, '시장 분석'],
  [/큐레이션/gi, '맞춤 선별'],
  [/(?:신중한|면밀한)\s*검토/gi, '현장 확인'],
  // 받침 변화 치환어의 조사 조화 자동 보정 (이자율가→이자율이, 개선를→개선을, 갈아타기을→갈아타기를 등)
  [/(이자율|임차 개선|대출 활용|대출 한도 비율|이자 감당 여력|세전 순임대수입|연평균 복합 수익률|경매·부실 채권)(가)(?=\s|[.,]|$)/g, '$1이'],
  [/(이자율|임차 개선|대출 활용|대출 한도 비율|이자 감당 여력|세전 순임대수입|연평균 복합 수익률|경매·부실 채권)(는)(?=\s|[.,]|$)/g, '$1은'],
  [/(이자율|임차 개선|대출 활용|대출 한도 비율|이자 감당 여력|세전 순임대수입|연평균 복합 수익률|경매·부실 채권)(를)(?=\s|[.,]|$)/g, '$1을'],
  [/(이자율|임차 개선|대출 활용|대출 한도 비율|이자 감당 여력|세전 순임대수입|연평균 복합 수익률|경매·부실 채권)(와)(?=\s|[.,]|$)/g, '$1과'],
  [/(갈아타기|실비|가치 제고)(이)(?=\s|[.,]|$)/g, '$1가'],
  [/(갈아타기|실비|가치 제고)(은)(?=\s|[.,]|$)/g, '$1는'],
  [/(갈아타기|실비|가치 제고)(을)(?=\s|[.,]|$)/g, '$1를'],
  [/(갈아타기|실비|가치 제고)(과)(?=\s|[.,]|$)/g, '$1와'],
];

/** 전문용어·영문 외래어를 매수자·건물주가 바로 이해할 수 있는 일상 한국어로 풀어쓴다 (줄바꿈 \n 보존). */
export function humanizeBuyerCopy(text: string): string {
  if (!text) return '';
  let out = text;
  if (/증여/.test(out) && !/상속개시/.test(out)) {
    out = out
      .replace(/증여\s*전,\s*평가\s*기준일\s*전후\s*6\s*개월/g, '증여 시 증여일 전 6개월·후 3개월')
      .replace(/평가\s*기준일\s*전후\s*6\s*개월/g, '증여일 전 6개월·후 3개월');
  }
  for (const [pattern, replacement] of BUYER_JARGON_REPLACEMENTS) {
    out = out.replace(pattern, replacement);
  }
  return out
    .replace(/\r\n?/g, '\n')
    .split('\n')
    .map((line) => line.replace(/[ \t]+/g, ' ').trim())
    .join('\n')
    .trim();
}

/**
 * 공개 뉴스레터 브리핑에서 블라인드 추천 매물이 연결되어 있을 때(`hasBlindDeals=true`),
 * 구간화되지 않은 정확한 월세·임대료·보증금 숫자(예: `월세 1,470만 원`)를 자동으로 밴딩(`월세 1,400만 원대`)한다.
 */
export function bandBlindRentInNewsletterBriefing(
  briefingText: string,
  hasBlindDeals: boolean,
): string {
  if (!hasBlindDeals || !briefingText) return briefingText;
  return briefingText.replace(
    /(월세|임대료|보증금)\s*(?:약\s*)?(\d{1,3}(?:,\d{3})+)\s*만(\s*원)?(?!\s*원?\s*(?:대|내외|수준|이상|미만|이하|초과|~))/g,
    (_full, label: string, numStr: string, wonSuffix?: string) => {
      const n = parseInt(numStr.replace(/,/g, ''), 10);
      if (!Number.isFinite(n) || n <= 0) return _full;
      if (n >= 2000) {
        const chun = Math.floor(n / 1000);
        return `${label} ${chun}천만${wonSuffix || ' 원'}대`;
      }
      const step = n >= 1000 ? 100 : 50;
      const banded = Math.max(50, Math.floor(n / step) * step);
      return `${label} ${banded.toLocaleString('ko-KR')}만${wonSuffix || ' 원'}대`;
    },
  );
}

export interface NewsletterDealCandidateLike {
  region: string;
  askingPriceManwon?: number;
  requiresCa?: boolean;
}

/**
 * [CC-04 마스터 승인 정책] 대중 발송 뉴스레터 추천 매물 자동 배정 가드:
 * 1) 비밀유지확약(CA) 필수 또는 1,000억 이상(`>= 10,000,000만원`) 기관급 매물은 1:1 전달 전용으로 분리하여 대중 뉴스레터에서 제외한다.
 * 2) 권역 특화 월간호(`monthlyRegion === 'ybd' | 'cbd'`)는 해당 권역과 무관한 타 권역 매물의 혼합 노출을 차단한다.
 */
export function filterNewsletterEligibleDeals<T extends NewsletterDealCandidateLike>(
  deals: readonly T[],
  options: {
    editionType?: 'daily' | 'weekly' | 'monthly' | string;
    monthlyRegion?: 'cbd' | 'ybd' | string;
  } = {},
): T[] {
  const nonCa = deals.filter(
    (d) => !d.requiresCa && (typeof d.askingPriceManwon !== 'number' || d.askingPriceManwon < 10_000_000),
  );
  if (options.editionType === 'monthly' && options.monthlyRegion === 'ybd') {
    const ybdMatched = nonCa.filter((d) =>
      /(?:영등포|여의도|양평|당산|문래|마포|강서|양천|구로|동작)/.test(d.region),
    );
    if (ybdMatched.length > 0) return ybdMatched;
  }
  if (options.editionType === 'monthly' && options.monthlyRegion === 'cbd') {
    const cbdMatched = nonCa.filter((d) =>
      /(?:종로|중구|용산|강남|서초)/.test(d.region),
    );
    if (cbdMatched.length > 0) return cbdMatched;
  }
  return nonCa;
}

/**
 * 추천 매물 목록의 실제 소재지(`region`) 배열에서 권역 불일치 없는 1줄 섹션 제목을 자동 도출한다.
 * - 예: `['영등포구 양평동4가', '마포구 합정동']` → `'비공개 추천 매물 · 영등포·마포'`
 * - 서울 + 경기/지방 혼합 2~3건 → `'비공개 추천 매물 · 서울·수도권'`
 */
export function resolveNewsletterDealSectionHeader(regions: readonly string[]): string {
  if (!Array.isArray(regions) || regions.length === 0) return '';

  const SEOUL_GU_SET = new Set([
    '강남', '서초', '송파', '강동', '마포', '용산', '성동', '광진', '영등포', '종로', '중구',
    '강서', '양천', '구로', '금천', '동작', '관악', '서대문', '은평', '동대문', '중랑', '성북', '강북', '도봉', '노원',
  ]);

  const shortNames: string[] = [];
  let hasSeoul = false;
  let hasNonSeoul = false;

  const GYEONGGI_SUBGU_TO_CITY: Readonly<Record<string, string>> = {
    팔달: '수원',
    영통: '수원',
    권선: '수원',
    장안: '수원',
    기흥: '용인',
    수지: '용인',
    처인: '용인',
    원미: '부천',
    소사: '부천',
    오정: '부천',
    일산동: '일산',
    일산서: '일산',
  };

  for (const raw of regions) {
    const clean = String(raw || '').trim();
    if (!clean) continue;
    const firstTok = clean.split(/\s+/)[0] ?? '';
    const rawShort =
      firstTok === '중구'
        ? '중구'
        : firstTok.replace(/(?:특별시|광역시|특별자치시|시|군|구)$/, '');
    const short = GYEONGGI_SUBGU_TO_CITY[rawShort] || rawShort;
    if (!short) continue;
    if (SEOUL_GU_SET.has(short) || clean.startsWith('서울')) hasSeoul = true;
    else hasNonSeoul = true;
    if (!shortNames.includes(short)) shortNames.push(short);
  }

  if (hasSeoul && hasNonSeoul) {
    return shortNames.length === 2
      ? `비공개 추천 매물 · ${shortNames[0]}·${shortNames[1]}`
      : '비공개 추천 매물 · 서울·수도권';
  }
  if (shortNames.length === 1) {
    return `비공개 추천 매물 · ${shortNames[0]}`;
  }
  if (shortNames.length === 2) {
    return `비공개 추천 매물 · ${shortNames[0]}·${shortNames[1]}`;
  }
  return '비공개 추천 매물';
}

/**
 * 순수 텍스트 시장 브리핑 정규화기
 * - 별도 브리핑 소제목(■ ...), 강조 마크다운(**), 구분선(───)을 제거하고,
 *   한 줄에 이어 붙은 인라인 뷸렛(`... • ...`)을 항목별 줄바꿈(`\n• `)으로 자동 복원한다.
 * - 줄바꿈은 최대 maxLines, 글자 수는 최대 maxChars로 정돈한다.
 */
export function normalizeMarketBriefingPlain(raw: unknown, maxChars = 500, maxLines = 5): string {
  if (typeof raw !== 'string') return '';
  const cleanedLines = decodeBasicEntities(raw)
    .replace(/\r\n?/g, '\n')
    .replace(/[ \t]+(?=[•▪▸]\s+)/g, '\n')
    .replace(/^[■◆▶●★※]\s*[^\n]*(?:\n|$)/gm, '')
    .replace(/^[─━=\-]{3,}$/gm, '')
    .replace(/\*\*([^*]+)\*\*/g, '$1')
    .replace(/`([^`]+)`/g, '$1')
    .replace(/^#{1,4}\s*/gm, '')
    .split('\n')
    .map((line) => line.replace(/[ \t]+/g, ' ').trim())
    .filter(Boolean);

  if (cleanedLines.length === 0) return '';

  const collapsedLines =
    cleanedLines.length <= maxLines
      ? cleanedLines
      : [
          ...cleanedLines.slice(0, maxLines - 1),
          cleanedLines.slice(maxLines - 1).join(' '),
        ];

  let joined = collapsedLines.join('\n').trim();
  if (charLength(joined) <= maxChars) return joined;

  // 글자 수 초과 시 줄 단위로 먼저 맞추고, 첫 줄조차 넘치면 문장 단위로 안전 압축
  const fittedLines: string[] = [];
  for (const line of collapsedLines) {
    const candidate = fittedLines.length > 0 ? `${fittedLines.join('\n')}\n${line}` : line;
    if (charLength(candidate) <= maxChars) {
      fittedLines.push(line);
    } else if (fittedLines.length === 0) {
      return condenseKoreanParagraph(line, maxChars, { preserveParagraphs: false });
    } else {
      const remaining = maxChars - charLength(fittedLines.join('\n')) - 1;
      if (remaining >= 24) {
        const shortened = condenseKoreanParagraph(line, remaining, { preserveParagraphs: false });
        if (shortened) fittedLines.push(shortened);
      }
      break;
    }
  }
  joined = fittedLines.join('\n').trim();
  return joined || Array.from(collapsedLines[0]).slice(0, maxChars).join('').trim();
}

/** 서로게이트 쌍(이모지 등)을 1자로 세는 화면 기준 글자 수 */
export function charLength(text: string): number {
  return Array.from(text).length;
}

const TRAILING_PUNCT_RE = /[\s,，·:：…\-–—|;]+$/;

/* ── 한국어 어절 판별기 (제목·해설 공용) ─────────────────────────────── */

/** 단독으로 끝나면 문장이 매달리는 접속·후치·부정·의존명사·1음절 관형사·시점부사 어절 ('대비·중심·관련'은 서술 명사로도 쓰이므로 문맥 판별) */
const DANGLING_STANDALONE_RE =
  /^(?:및|또|또한|그리고|그러나|하지만|등|등의|통해|위해|대해|따라|가운데|vs|VS|위한|따른|대한|인한|통한|관한|향한|안|못|수|순|건|걸|바|셈|듯|채|뿐|체|측|시|간|별|한|두|새|헌|선|후|전|중|현재|최근|향후|올해|내년|당시|함께)$/;
const DANGLING_COMPARISON_PREV_RE =
  /(?:전년|전월|전분기|동기|연초|작년|지난해|직전|감정가|공시가|호가|시세)$/;
/** 관형형·연결형·보조용언 선행형(축약형 '~해선/~돼선/~보단/~치곤/~할순' 포함)으로 끝나 뒤 어절이 필요한 어미 */
const DANGLING_MODIFIER_SUFFIX_RE =
  /(?:따른|위한|대한|인한|통한|관한|향한|앞둔|맞은|하는|되는|있는|없는|이는|라는|이라는|하던|되던|에서의|으로의|와의|과의|하고|하며|하면서|되며|되고|되면서|이며|이고|이자|돼|면서|지만|는데|해선|돼선|해서는|돼서는|와선|가선|봐선|서선|에선|로선|으로선|만으론|만으로는|에겐|한테선|보단|치곤|라곤|하긴|되긴|있긴|없긴|할순|될순|볼순|갈순|하면|되면|오면|가면|보면|크면|높으면|낮으면|해야|돼야|해봐야|하다간|했다간|않아|않고|않은|않는|못해|못한|못할|말고|말아야|없이|아닌|같은|려는|하려는|살려는|사려는)$/;
/** 보조용언·후속 동사가 잘린 단독 부사형 연결 동사 어절 ('새로 짓거나 고쳐 [쓰려는]', '건물을 빌려 [쓰는]') */
const DANGLING_BARE_CONNECTIVE_VERB_RE =
  /^(?:고쳐|살펴|늘려|줄여|빌려|챙겨|따져|높여|낮춰|맞춰|갖춰|바꿔|나눠)$/;
/** 관형형 1음절 어미 (명사 예외는 별도 처리) */
const DANGLING_ADNOMINAL_RE = /(?:한|된|할|될|던|의)$/;
const ADNOMINAL_NOUN_EXCEPTION_RE =
  /(?:제한|기한|시한|연한|극한|방한|내한|권한|상한|하한|무한|유한|역할|분할|관할|일할|직할|합의|협의|회의|논의|동의|건의|심의|문의|강의|주의|정의|의의|창의|호의|편의|유의|대의|민의|명의|결의|선의|악의|전환|교환|순환|반환|상환|소환)$/;
/** 매달린 조사 (어절 끝) */
const DANGLING_PARTICLE_RE =
  /(?:을|를|은|는|에|에서|으로|에게|부터|까지|조차|마저|와|과|로|보다|처럼|만큼|이나|라도|만은|에는|에서는|으로는|로의)$/;
const PRICE_OR_PLACE_GA_NOUN_RE =
  /(?:유가|요가|주가|시가|지가|호가|대가|고가|저가|매가|매매가|거래가|실거래가|공시가|기준시가|분양가|분양원가|최저가|최고가|평균가|단가|원가|상가|허가|인허가|인가|국가|여가|증가|추가|평가|감정평가|감정가|낙찰가|감가|부가|차가|소가|주택가|번화가|대학가|상업가|투자가|애호가|전문가|자산가|건축가|사업가)$/;
/** 주격 조사 이/가 — 받침 규칙으로만 판별 (실거래가·매매가·물가·주가·길이 등 명사 예외) */
function endsWithSubjectParticle(core: string): boolean {
  const chars = Array.from(core);
  if (chars.length < 2) return false;
  const tail = chars[chars.length - 1];
  const prev = chars[chars.length - 2];
  if (tail === '이') return hasBatchim(prev) && !/(?:길이|높이|깊이|넓이|놀이|먹이|차이|추이|전이)$/.test(core);
  if (tail === '가') {
    return !hasBatchim(prev) && !PRICE_OR_PLACE_GA_NOUN_RE.test(core);
  }
  return false;
}
const PARTICLE_NOUN_EXCEPTION_RE =
  /(?:가을|마을|노을|고을|효과|결과|성과|사과|과정|통과|중과|부과|초과|경과|인과|여과|전과|분과|교과|도로|경로|통로|진로|선로|항로|노로|피로|활로|판로|회로|철로|수로|종로|구로|대학로|테헤란로|세종대로|을지로|퇴계로|충무로|강남대로|도산대로|올림픽로|판교로|매물로|경매로|공매로|임대로|전세로|월세로|사옥으로|흑자로|적자로|최고로|최저로|제로로|기와|규모|수요|공급|창구|한눈에|한번에)$/;

function hasBatchim(syllable: string): boolean {
  const code = syllable.charCodeAt(0);
  if (code < 0xac00 || code > 0xd7a3) return false;
  return (code - 0xac00) % 28 !== 0;
}

function stripWordPunct(word: string): string {
  return word.replace(/^[\s'"‘’“”「」『』(（[\]]+|[\s'"‘’“”「」『』)）\]]+$/g, '').replace(TRAILING_PUNCT_RE, '');
}

/** 마지막 어절이 문장을 매달리게 만드는 수식·접속·보조용언·조사 어절인지 판별 */
export function isDanglingKoreanWord(word: string): boolean {
  const core = stripWordPunct(word);
  if (!core) return true;
  if (DANGLING_STANDALONE_RE.test(core)) return true;
  if (DANGLING_BARE_CONNECTIVE_VERB_RE.test(core)) return true;
  if (charLength(core) >= 2 && DANGLING_MODIFIER_SUFFIX_RE.test(core)) return true;
  if (
    charLength(core) >= 2 &&
    DANGLING_ADNOMINAL_RE.test(core) &&
    !ADNOMINAL_NOUN_EXCEPTION_RE.test(core)
  ) {
    return true;
  }
  if (
    charLength(core) >= 2 &&
    DANGLING_PARTICLE_RE.test(core) &&
    !PARTICLE_NOUN_EXCEPTION_RE.test(core)
  ) {
    return true;
  }
  if (endsWithSubjectParticle(core)) return true;
  return false;
}

/** 홀수 개로 남은 따옴표를 제거해 시각적 미완결(열린 따옴표)을 방지 */
function balanceQuotes(text: string): string {
  let out = text;
  for (const q of ["'", '"']) {
    const count = out.split(q).length - 1;
    if (count % 2 === 1) out = out.split(q).join('');
  }
  const pairs: Array<[string, string]> = [['‘', '’'], ['“', '”'], ['(', ')'], ['「', '」']];
  for (const [open, close] of pairs) {
    const o = out.split(open).length - 1;
    const c = out.split(close).length - 1;
    if (o !== c) out = out.split(open).join('').split(close).join('');
  }
  return out.replace(/\s+/g, ' ').trim();
}

/** 제목 끝에 매달린 조사·관형형·보조용언·접속 어절을 완결될 때까지 정리한다 */
function tidyTitleTail(text: string, minChars = 8): string {
  let words = balanceQuotes(text.replace(TRAILING_PUNCT_RE, '')).split(' ').filter(Boolean);
  for (let i = 0; i < 6 && words.length > 1; i++) {
    const last = words[words.length - 1];
    const core = stripWordPunct(last);
    // 인용 관형형 '~다는/~라는' → 종결형 '~다/~라' (예: 수천만원을 가른다는 → 가른다)
    if (/[가-힣]다는$/.test(core)) {
      words[words.length - 1] = core.replace(/는$/, '');
      break;
    }
    // 부정·당위 보조용언이 잘려 '~해선/~해서는/~돼선/~하면'만 남은 경우: 명사 어간이면 '~금물/주의'로 완결 복원
    const negStemMatch = core.match(/^([가-힣]{2,})(?:해선|해서는|돼선|돼서는)$/);
    if (negStemMatch) {
      const candidate = [...words.slice(0, -1), `${negStemMatch[1]} 주의`].join(' ');
      if (charLength(candidate) >= minChars) {
        words = [...words.slice(0, -1), `${negStemMatch[1]} 주의`];
        break;
      }
    }
    // 주격 조사로 끝나면 어절은 살리고 조사만 제거 (예: 영수증이 → 영수증)
    if (endsWithSubjectParticle(core)) {
      words[words.length - 1] = Array.from(core).slice(0, -1).join('');
      break;
    }
    // 관형형 + 의존명사 미완결 꼬리('신청한 지', '검토할 바', '추진한 데' 등) 차단
    if (
      /^(?:지|바|데|줄|채|듯|뿐)$/.test(core) &&
      words.length >= 3 &&
      /[가-힣]+(?:한|된|할|될|인|는|은|을|를)$/.test(stripWordPunct(words[words.length - 2] ?? ''))
    ) {
      const next = words.slice(0, -2);
      if (charLength(next.join(' ')) >= minChars) {
        words = next;
        continue;
      }
    }
    // 미완결 시간·서수 꼬리(예: "내방역 재개발 1년", "고금리 선")가 잘려 남은 경우 제거
    if (/^\d+\s*(?:년|개월|주|일)$/.test(core) && words.length >= 3) {
      const next = words.slice(0, -1);
      if (charLength(next.join(' ')) >= minChars) {
        words = next;
        continue;
      }
    }
    // 부사·보조연결 용언 조각('먼저', '나눠', '꼭', '함께', '고쳐' 등) 또는 합성 술어 절단('서비스가 자리 [잡고]', '~려는 분들') 정리
    if (
      (/^(?:먼저|꼭|반드시|함께|미리|나눠|살펴|따져|고쳐|빌려)$/.test(core) && words.length >= 3) ||
      (core === '자리' && words.length >= 2 && endsWithSubjectParticle(stripWordPunct(words[words.length - 2] ?? ''))) ||
      (core === '분들' && words.length >= 2 && /(?:려는|하는|되는|있는)$/.test(stripWordPunct(words[words.length - 2] ?? '')))
    ) {
      const dropCount = core === '자리' || core === '분들' ? 2 : 1;
      const next = words.slice(0, -dropCount);
      if (next.length > 0) {
        const prevIdx = next.length - 1;
        next[prevIdx] = next[prevIdx].replace(/([가-힣])(?:을|를)$/, '$1');
        if (charLength(next.join(' ')) >= minChars) {
          words = next;
          continue;
        }
      }
    }
    // 비교 기준 후치사 '전년 대비 / 전월 대비'처럼 뒤에 변동 수치가 잘린 경우에만 '전년 대비' 두 어절을 함께 정리 ('재원 대비' 등 서술 명사는 보존!)
    if (core === '대비' && words.length >= 3) {
      const prevCore = stripWordPunct(words[words.length - 2] ?? '');
      if (DANGLING_COMPARISON_PREV_RE.test(prevCore)) {
        const next = words.slice(0, -2);
        if (charLength(next.join(' ')) >= minChars) {
          words = next;
          continue;
        }
      }
    }
    // 문미 당위 보조용언('대비해야', '유의해야')이 단독으로 잘리려 할 때 '대비 필수'로 완결 복원
    const mustStemMatch = core.match(/^([가-힣]{2,})(?:해야|돼야)$/);
    if (mustStemMatch) {
      const candidate = [...words.slice(0, -1), `${mustStemMatch[1]} 필수`].join(' ');
      if (charLength(candidate) >= minChars) {
        words = [...words.slice(0, -1), `${mustStemMatch[1]} 필수`];
        break;
      }
    }
    if (!isDanglingKoreanWord(last)) break;
    const next = words.slice(0, -1);
    if (charLength(next.join(' ')) < minChars) {
      // 더 이상 어절을 뺄 수 없을 때는 마지막 명사에 붙은 격조사만 벗겨 명사구로 마감
      const strippedLast = stripTrailingParticle(last);
      if (strippedLast !== last && !isDanglingKoreanWord(strippedLast)) {
        words[words.length - 1] = strippedLast;
      }
      break;
    }
    words = next;
  }
  let cleanedOut = balanceQuotes(words.join(' ').replace(TRAILING_PUNCT_RE, ''));
  // '~부터 98년생'처럼 범위 종결('까지')이 잘린 미완결 제목 방지
  if (/[가-힣0-9]부터(?![^\n]*까지)/.test(cleanedOut)) {
    const trimmedRange = cleanedOut
      .replace(/,?\s*[^,·]*[가-힣0-9]부터[^,·]*$/g, '')
      .replace(TRAILING_PUNCT_RE, '')
      .trim();
    if (charLength(trimmedRange) >= minChars) {
      cleanedOut = trimmedRange;
    }
  }
  // 말줄임표가 쉼표로 바뀐 뒤 뒷절 서술어가 잘려 1어절 명사 조각만 매달린 경우(', 고금리' 등) 앞 완결 절만 보존
  const orphanCommaStub = cleanedOut.match(/^(.{12,}),\s*([가-힣A-Za-z0-9·]{1,6})$/);
  if (
    orphanCommaStub &&
    /(?:안\s*돼|안\s*된다|금물|필수|불가|동결|인상|인하|확대|축소|경고|역설|전망|돌파|급증|급감|회복|상승|하락|전환)$/.test(
      orphanCommaStub[1].trim(),
    )
  ) {
    cleanedOut = orphanCommaStub[1].trim();
  }
  return cleanedOut;
}

/**
 * 장문 한국어 문장형 헤드라인을 의미 손실 없이 신문 편집장 스타일로 다이어트한다.
 * - 예: "일부 '공간'의 호황을 건물 전체의 임대수입으로 계산해서는 안 된다" (37자)
 *   → "일부 공간 호황을 건물 전체 임대수입으로 계산해선 안 된다" (32자, 100% 완결 문장 보존!)
 * - 여전히 길 경우 문미 서술 관용구('~해선 안 된다' → '~금물', '~해야 한다' → '~필수')를 완결 압축한다.
 */
function dietHeadlineProse(text: string, maxChars: number): string {
  let out = text
    // 1~6자 명사를 감싼 장식용 작은따옴표 제거 ('공간'의 → 공간의)
    .replace(/['‘’]([가-힣A-Za-z0-9·]{1,6})['‘’]/g, '$1')
    // 축약 가능한 보조용언·연결구 정리
    .replace(/해서는\s*안\s*된다/g, '해선 안 된다')
    .replace(/돼서는\s*안\s*된다/g, '돼선 안 된다')
    .replace(/\s*(?:에\s+따른|에\s+대한|로\s+인한)\s+/g, ' ')
    // 문미 인용 보도 투('~다는 전문가 조언/분석/지적')를 완결 평서형('~다')으로 직결
    .replace(/([가-힣])다는\s+(?:세무\s*|부동산\s*|시장\s*)?(?:전문가\s*)?(?:조언|분석|전망|지적|경고|보도|평가)(?:이\s*나왔다)?$/g, '$1다')
    .replace(/\s+/g, ' ')
    .trim();

  if (charLength(out) <= maxChars) return out;

  // 명사 사이 관형격 조사 '의' 다이어트 (단, '주의/논의/합의' 등 한자어 명사는 보존)
  out = out
    .replace(/([가-힣]{2,})의\s+(?=[가-힣])/g, (full, stem: string) =>
      ADNOMINAL_NOUN_EXCEPTION_RE.test(`${stem}의`) ? full : `${stem} `,
    )
    .replace(/\s+/g, ' ')
    .trim();

  if (charLength(out) <= maxChars) return out;

  // 문미 복합 부정·당위 서술어를 완결 명사형 헤드라인 술어로 압축 (절단 시 의미 반전 원천 차단!)
  out = out
    .replace(/([가-힣]{2,})으?로\s+([가-힣]{2,})(?:해선|해서는|하면)\s*안\s*(?:된다|돼|됩니다|됨)(?:고\s*[가-힣]+)?$/, '$1 $2 금물')
    .replace(/([가-힣]{2,})(?:해선|해서는|하면)\s*안\s*(?:된다|돼|됩니다|됨)(?:고\s*[가-힣]+)?$/, '$1 금물')
    .replace(/([가-힣]{2,})(?:해야|돼야)\s*(?:한다|합니다)$/, '$1 필수')
    .replace(/([가-힣]{2,})할\s*수\s*없다$/, '$1 불가')
    .replace(/항목별로\s+나눠\s+고지하세요$/, '항목별 구분 고지')
    .replace(/먼저\s+(?:보세요|살펴보세요|확인하세요|점검하세요)$/, '우선 점검')
    .replace(/꼭\s+보관하세요$/, '보관 필수')
    .replace(/\s+/g, ' ')
    .trim();

  return out;
}

const ATOMIC_NUMERIC_SPAN_RE =
  /[+-]?\d+(?:,\d{3})*(?:\.\d+)?\s*(?:%p|%|bp|억\s*원?|만\s*원?|조\s*원?|평|㎡|건|개월|년)?/g;

/**
 * 숫자+단위 원자 토큰(`4.37%`, `21.53%p`, `2,250.9억 원` 등)을 절대 중간에서 자르지 않고
 * `maxChars` 이내의 완결 접두 문자열을 반환한다.
 */
export function trimPreservingAtomicNumbers(text: string, maxChars: number): string {
  const clean = text.replace(/\s+/g, ' ').trim();
  if (!clean) return '';
  const cps = Array.from(clean);
  if (cps.length <= maxChars) {
    return clean.replace(TRAILING_PUNCT_RE, '').trim();
  }

  // Find all atomic numeric+unit spans in UTF-16 indices and map to codepoint indices
  const cutRanges: Array<{ startCp: number; endCp: number }> = [];
  ATOMIC_NUMERIC_SPAN_RE.lastIndex = 0;
  let m: RegExpExecArray | null;
  while ((m = ATOMIC_NUMERIC_SPAN_RE.exec(clean)) !== null) {
    const startCp = Array.from(clean.slice(0, m.index)).length;
    const endCp = startCp + Array.from(m[0]).length;
    cutRanges.push({ startCp, endCp });
  }

  let cutCp = maxChars;
  for (const r of cutRanges) {
    if (cutCp > r.startCp && cutCp < r.endCp) {
      cutCp = r.startCp;
      break;
    }
  }

  let candidate = cps.slice(0, cutCp).join('').trim();
  // Guard against dangling partial decimals (e.g. "4.") or dangling trailing numeric separators
  candidate = candidate
    .replace(/\s*[+-]?\d+(?:,\d{3})*\.\s*$/, '')
    .replace(TRAILING_PUNCT_RE, '')
    .trim();

  // If rollback trimmed into the middle of a Korean word right before the number, drop that partial trailing word only when whitespace exists
  if (cutCp < cps.length && !/\s/.test(cps[cutCp] ?? '') && /\s/.test(candidate)) {
    const lastCharBeforeCut = cps[cutCp - 1] ?? '';
    if (!/\s/.test(lastCharBeforeCut)) {
      const parts = candidate.split(/\s+/);
      if (parts.length > 1) {
        parts.pop();
        candidate = parts.join(' ').replace(TRAILING_PUNCT_RE, '').trim();
      }
    }
  }

  while (candidate) {
    const tokens = candidate.split(/\s+/);
    const tail = tokens[tokens.length - 1] ?? '';
    if (tokens.length > 1 && isDanglingKoreanWord(tail)) {
      tokens.pop();
      candidate = tokens.join(' ').replace(TRAILING_PUNCT_RE, '').trim();
    } else {
      break;
    }
  }

  return candidate;
}

/**
 * 한국어 헤드라인을 글자 수 예산 이내로 "자르지 않고" 압축한다.
 * 1) 괄호 보조설명 제거 → 2) '및/그리고' 가운뎃점 축약 → 3) 조사·따옴표·문미 서술구 다이어트
 * → 4) 쉼표·대시 완결 절 조합 → 5) 어절 경계 누적 + 매달린 어절 제거. 말줄임표(…)는 절대 붙이지 않는다.
 */
export function compressKoreanTitle(input: string, maxChars: number): string {
  let s = input.replace(/\s+/g, ' ').trim();
  if (!s) return '';
  if (charLength(s) <= maxChars) return tidyTitleTail(s, Math.min(8, charLength(s)));

  const noParen = s
    .replace(/\s*[(（][^)）]*[)）]\s*/g, ' ')
    .replace(/\s*[[【][^\]】]*[\]】]\s*/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  if (noParen) s = noParen;
  if (charLength(s) <= maxChars) return tidyTitleTail(s);

  const compact = s
    .replace(
      /((?:중대형\s*상가|소규모\s*상가|오피스)\s*공실률?)(\s+\d+(?:\.\d+)?%\s*(?:·|,|대비)\s*[가-힣0-9·()]+\s+)\1\s+/g,
      '$1$2',
    )
    .replace(/\s+(?:및|그리고)\s+/g, '·')
    .replace(/\s*(?:본격적으로|사실상|이른바|일제히)\s+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  if (compact) s = compact;
  if (charLength(s) <= maxChars) return tidyTitleTail(s);

  const dieted = dietHeadlineProse(s, maxChars);
  if (dieted) s = dieted;
  if (charLength(s) <= maxChars) return tidyTitleTail(s);

  const clauses = s.split(/\s*(?:(?<!\d),(?!\d)|，|—|–|\s-\s|:|：|\||;)\s*/).filter(Boolean);
  if (clauses.length > 1) {
    let acc = '';
    for (const clause of clauses) {
      const next = acc ? `${acc}, ${clause}` : clause;
      if (charLength(next) <= maxChars) acc = next;
      else break;
    }
    const tidiedAcc = acc ? tidyTitleTail(acc) : '';
    if (
      tidiedAcc &&
      charLength(tidiedAcc) >= Math.min(14, Math.floor(maxChars * 0.45)) &&
      !isDanglingKoreanWord(tidiedAcc.split(' ').pop() ?? '')
    ) {
      return tidiedAcc;
    }
  }

  const words = s.split(' ');
  const kept: string[] = [];
  for (const w of words) {
    const cand = [...kept, w].join(' ');
    if (charLength(cand) <= maxChars) kept.push(w);
    else break;
  }
  if (kept.length === 0) {
    return trimPreservingAtomicNumbers(s, maxChars);
  }
  let joinedWords = kept.join(' ');
  const sepIdx = Math.max(joinedWords.lastIndexOf(' · '), joinedWords.lastIndexOf(', '));
  if (sepIdx >= 10) {
    const sepToken = joinedWords.slice(sepIdx).startsWith(' · ') ? ' · ' : ', ';
    const origSepIdx = s.indexOf(sepToken, Math.max(0, sepIdx - 4));
    const origTail = origSepIdx >= 0 ? s.slice(origSepIdx + sepToken.length) : '';
    const keptTail = joinedWords.slice(sepIdx + sepToken.length);
    if (/\d/.test(origTail) && !/\d/.test(keptTail)) {
      joinedWords = joinedWords.slice(0, sepIdx);
    }
  }
  return trimPreservingAtomicNumbers(tidyTitleTail(joinedWords), maxChars);
}

/** 문자열 전체를 감싼 따옴표 한 쌍만 제거한다 ("공실" 증가 처럼 내부 인용은 보존) */
function stripWrappingQuotes(text: string): string {
  const pairs: Array<[string, string]> = [['"', '"'], ["'", "'"], ['“', '”'], ['‘', '’']];
  for (const [open, close] of pairs) {
    if (text.length >= 2 && text.startsWith(open) && text.endsWith(close)) {
      const inner = text.slice(open.length, text.length - close.length);
      if (!inner.includes(open) && !inner.includes(close)) return inner.trim();
    }
  }
  return text;
}

/**
 * 실시간 입력 중(`onChange`) 한 줄 제목 정제기.
 * - 스페이스바 공백(trailing space 포함), 단어 사이 공백, 한글 조합 문자를 절대 삭제하거나 압축하지 않는다.
 * - 붙여넣기 등으로 들어온 개행 문자(`\r\n`, `\r`, `\n`)만 단일 공백으로 바꾼다.
 */
export function sanitizeLiveSingleLineInput(raw: unknown, maxChars = 60): string {
  if (typeof raw !== 'string') return '';
  const singleLine = raw.replace(/[\r\n]+/g, ' ');
  const chars = Array.from(singleLine);
  if (chars.length <= maxChars) return singleLine;
  return chars.slice(0, maxChars).join('');
}

/**
 * 뉴스레터 표지 제목 등을 깔끔한 1줄(single-line)로 정제한다.
 * - 앞쪽 `[매체명]` 제거, 줄바꿈 제거, 불필요한 따옴표·말줄임 정리 (말줄임표 `…`/`...` 절대 미부착)
 * - 글자 수 초과 시 어절 경계 압축 + 매달린 조사·관형형 제거로 완결된 표현 유지
 */
export function formatSingleLineTitle(raw: unknown, maxChars = 50): string {
  if (typeof raw !== 'string') return '';
  const cleaned = humanizeBuyerCopy(
    decodeBasicEntities(raw)
      .replace(/[\r\n]+/g, ' ')
      .replace(/(\d+(?:\.\d+)?\s*배\s*이상)\s*↑/g, '$1 급증')
      .replace(/↑/g, ' 상승')
      .replace(/↓/g, ' 하락')
      .replace(/…|\.{2,}/g, ', ')
      .replace(/\s+/g, ' ')
      .replace(/,\s*,+/g, ',')
      .replace(/^\[[^\]]+\]\s*/, '')
      .replace(/[.。,·:：-]+$/, '')
      .trim(),
  );

  if (!cleaned) return '';
  return compressKoreanTitle(stripWrappingQuotes(cleaned), maxChars);
}

/**
 * 카드뉴스형 포스트잇 이슈 제목 정제기 (기본 44자 = AXIOS_TITLE_MAX_CHARS)
 * - 모바일 360~390px 화면에서 2줄 권장 · 3줄 이내로 잘림 없이 읽히도록 44자 예산을 유지한다.
 */
export function formatAxiosCardTitle(raw: unknown, maxChars = AXIOS_TITLE_MAX_CHARS): string {
  return formatSingleLineTitle(raw, Math.min(maxChars, AXIOS_TITLE_MAX_CHARS));
}

const BRIEFING_INLINE_PREFIX_RE =
  /^(?:현장\s*분위기|핵심\s*수치\s*[·/]?\s*변수|주요\s*수치\s*[·/]?\s*변수|(?:이번\s*(?:주|달|호)|오늘)\s*체크(?:\s*포인트)?|체크\s*포인트)\s*[:：\-]\s*/i;

/**
 * 서술형 종결어미('~이어지고 있습니다.', '~선호됩니다.' 등)를 간결한 한국어 명사형 개조식 어미로 변환한다.
 */
function nominalizeBriefingClause(raw: string): string {
  let s = raw
    .replace(/[.。!]+$/g, '')
    .replace(/\s+/g, ' ')
    .trim();
  if (!s) return '';

  const rules: ReadonlyArray<readonly [RegExp, string]> = [
    [/(?:편하게\s*)?(?:답장|문의|연락)(?:을?\s*주시면|해\s*주시면|해\s*주세요|바랍니다).*$/, '요청 시 상세 자료 안내'],
    [/(?:요청\s*시|필요하시면)\s*.*(?:보내드리겠습니다|정리해\s*드립니다|안내해\s*드립니다|전달드립니다)$/, '요청 시 상세 자료 안내'],
    [/(?:살펴보시길|점검하시길|확인하시길|비교해\s*보시길|챙기시길)\s*(?:권합니다|권장합니다|바랍니다|제안합니다|좋습니다)$/, '사전 점검 권장'],
    [/(?:살펴보시는|점검하시는|확인하시는|챙기시는)\s*것이\s*(?:좋습니다|유리합니다|중요합니다)$/, '사전 점검 권장'],
    [/꾸준히\s*이어지고\s*(?:있습니다|있음)$/, '지속'],
    [/이어지고\s*(?:있습니다|있음)$|이어집니다$/, '지속'],
    [/(?:늘고|늘어나고|증가하고)\s*(?:있습니다|있음)$|(?:늘었습니다|증가했습니다)$/, '증가'],
    [/(?:줄고|줄어들고|감소하고)\s*(?:있습니다|있음)$|(?:줄었습니다|감소했습니다)$/, '감소'],
    [/(?:모이고|집중되고)\s*(?:있습니다|있음)$/, '집중'],
    [/(?:주목받고|부각되고)\s*(?:있습니다|있음)$/, '부각'],
    [/(?:유지하고|유지되고)\s*(?:있습니다|있음)$|유지됩니다$/, '유지'],
    [/(?:완화되고\s*있습니다|완화되었습니다|완화됩니다)$/, '완화'],
    [/(?:개선되고\s*있습니다|개선되었습니다|개선됩니다)$/, '개선'],
    [/(?:확대되고\s*있습니다|확대되었습니다|확대됩니다)$/, '확대'],
    [/고쳐\s*쓰려는\s*검토가\s*활발합니다$/, '리모델링 검토 활발'],
    [/([가-힣]+)(?:을|를)\s*사는\s*방법을\s*검토합니다$/, '$1 매수 방식 검토'],
    [/사는\s*방법을\s*검토합니다$/, '매수 방식 검토'],
    [/자리\s*잡고\s*(?:있습니다|있음)$|자리\s*잡았습니다$/, '정착'],
    [/(?:점차|완만하게|조금씩)\s*나아지고\s*(?:있습니다|있음)$/, '점차 개선'],
    [/나아지고\s*(?:있습니다|있음)$/, '개선'],
    [/(?:한결\s*)?(?:수월해졌습니다|수월해집니다)$/, '수월'],
    [/활발합니다$|활발한\s*편입니다$/, '활발'],
    [/유리합니다$/, '유리'],
    [/중요합니다$/, '중요'],
    [/필요합니다$/, '필요'],
    [/선호합니다$|선호됩니다$|선호하는\s*추세입니다$/, '선호'],
    [/([가-힣]{2,})(?:하는|되는|보는)\s*(?:흐름|추세|분위기|장세)(?:입니다|임)$/, '$1 흐름'],
    [/([가-힣]{2,})입니다$/, '$1'],
  ];

  for (const [pattern, replacement] of rules) {
    if (pattern.test(s)) {
      s = s.replace(pattern, replacement).replace(/\s+/g, ' ').trim();
      break;
    }
  }

  // 어색한 조어 및 전보체(목적격 조사 생략 '... 선점 위한' 등) 자연 복원
  s = s
    .replace(/감정평가\s*세금/g, '감정평가 세액')
    .replace(/([가-힣]{2,})\s+위한(?=\s|$)/g, (full, noun: string) => {
      if (/(?:을|를)$/.test(noun)) return full;
      const lastSyllable = Array.from(noun).pop() ?? '';
      const particle = hasBatchim(lastSyllable) ? '을' : '를';
      return `${noun}${particle} 위한`;
    });

  return s.replace(/[.。,·:：-]+$/g, '').trim();
}

/**
 * 시장 브리핑 1줄을 `• <44자 이내 명사형 개조식>` 형태로 정규화한다.
 */
export function formatMarketBriefingBulletLine(
  rawLine: string,
  maxContentChars = MARKET_BRIEFING_LINE_MAX_CHARS,
): string {
  const stripped = humanizeBuyerCopy(decodeBasicEntities(rawLine))
    .replace(/^[•·\-*▪▸●▶■]+\s*/, '')
    // L9-P05/P06/P07/P08/P09/P01: 소수점 수치("21.53%p", "0.60%")의 정수부("21.")가 번호 목록으로 오인·삭제되지 않도록 공백 경계 필수
    .replace(/^\d+[.)](?!\d)\s+/, '')
    .replace(BRIEFING_INLINE_PREFIX_RE, '')
    .replace(/\*\*([^*]+)\*\*/g, '$1')
    .replace(/감정평가\s*세금/g, '감정평가 세액')
    .replace(/([가-힣]{2,})\s+위한(?=\s|$)/g, (full, noun: string) => {
      if (/(?:을|를)$/.test(noun)) return full;
      const lastSyllable = Array.from(noun).pop() ?? '';
      const particle = hasBatchim(lastSyllable) ? '을' : '를';
      return `${noun}${particle} 위한`;
    })
    .replace(/\s+/g, ' ')
    .trim();
  if (!stripped) return '';

  const unquoted = stripWrappingQuotes(stripped);
  const isPoliteDeclarativeSentence = /(?:다|요|죠)[.!?]?$/.test(unquoted);
  if (isPoliteDeclarativeSentence) {
    // v11.5 BLUF 완결 경어체 문장은 44자 명사 절단(compressKoreanTitle)으로 추락하지 않도록 96자까지 허용하고 종결어미를 보존
    const sentenceBudget =
      maxContentChars === MARKET_BRIEFING_LINE_MAX_CHARS ? 96 : Math.max(maxContentChars, 96);
    if (charLength(unquoted) <= sentenceBudget) {
      return `• ${/[.!?]$/.test(unquoted) ? unquoted : `${unquoted}.`}`;
    }
    const condensed = condenseSentence(unquoted, sentenceBudget);
    if (condensed) return `• ${condensed}`;
    return `• ${/[.!?]$/.test(unquoted) ? unquoted : `${unquoted}.`}`;
  }

  const compressed = compressKoreanTitle(unquoted, maxContentChars);
  if (!compressed) return '';
  return `• ${compressed}`;
}

/**
 * 시장 브리핑을 기사 수에 맞춘 완결 서술형 뷸렛 목록(최대 maxLines줄)으로 정규화한다.
 */
export function formatMarketBriefingThreeBullets(
  raw: unknown,
  maxContentChars = MARKET_BRIEFING_LINE_MAX_CHARS,
  maxLines = MARKET_BRIEFING_MAX_LINES,
): string {
  if (typeof raw !== 'string') return '';
  const preSplit = decodeBasicEntities(raw)
    .replace(/\r\n?/g, '\n')
    .replace(/[ \t]+(?=[•▪▸]\s+)/g, '\n')
    .replace(/^[■◆▶●★※]\s*[^\n]*(?:\n|$)/gm, '')
    .replace(/^[─━=\-]{3,}$/gm, '')
    .trim();
  if (!preSplit) return '';

  let rawItems = preSplit
    .split('\n')
    .map((l) => l.trim())
    .filter(Boolean);

  if (rawItems.length === 1 && !/^[•·\-*▪▸]/.test(rawItems[0])) {
    const sentences = splitKoreanSentences(rawItems[0]);
    if (sentences.length > 1) {
      rawItems = sentences;
    }
  }

  const cap = Math.max(1, Math.min(MARKET_BRIEFING_MAX_LINES, maxLines));
  const bullets = rawItems
    .slice(0, cap)
    .map((item) => formatMarketBriefingBulletLine(item, maxContentChars))
    .filter(Boolean);

  return bullets.join('\n');
}

/**
 * 미리보기 및 공개 뷰어에서 시장 브리핑을 `<ul><li>` 뷸렛 목록으로 렌더링하기 위한 파서.
 */
export function parseMarketBriefingBullets(raw: string): {
  isBulleted: boolean;
  items: string[];
} {
  if (typeof raw !== 'string' || !raw.trim()) {
    return { isBulleted: false, items: [] };
  }
  const lines = raw
    .replace(/\r\n?/g, '\n')
    .replace(/[ \t]+(?=[•▪▸]\s+)/g, '\n')
    .split('\n')
    .map((l) => l.replace(/[ \t]+/g, ' ').trim())
    .filter(Boolean);
  if (lines.length === 0) return { isBulleted: false, items: [] };

  const bulletLineRe = /^[•·▪▸\-*]\s+/;
  const hasExplicitBullets = lines.some((l) => bulletLineRe.test(l));
  if (!hasExplicitBullets) {
    return { isBulleted: false, items: lines };
  }
  const items = lines
    .map((l) => l.replace(bulletLineRe, '').trim())
    .filter(Boolean);
  return { isBulleted: items.length > 0, items };
}

const SYNTHETIC_ISSUE_SOURCE_SET = new Set([
  '시장 브리핑',
  'AI 클러스터링 종합',
  '부동산·빌딩',
  '경제·금리',
  '절세·상속',
  '문화·라이프',
  '상권·트렌드',
  '부동산·시장',
  '국세·자산관리 브리핑',
  '문화·건축 디자인 저널',
]);

function normalizeSingleIssueSourceName(raw: string): string {
  const trimmed = raw.replace(/\s+/g, ' ').trim();
  if (!trimmed || SYNTHETIC_ISSUE_SOURCE_SET.has(trimmed)) return '';
  if (/^https?:\/\//i.test(trimmed)) {
    return inferPublisherFromUrl(trimmed);
  }

  if (/^sedaily(?:re)?(?:\s|$|·)/i.test(trimmed)) return '서울경제';
  if (/^hankyung(?:re)?(?:\s|$|·)/i.test(trimmed)) return '한국경제';
  if (/^mk(?:re|news)?(?:\s|$|·)/i.test(trimmed)) return '매일경제';
  if (/^chosunbiz(?:\s|$|·)/i.test(trimmed)) return '조선비즈';
  if (/^(?:yna|yonhap)(?:\s|$|·)/i.test(trimmed)) return '연합뉴스';
  if (/^edaily(?:\s|$|·)/i.test(trimmed)) return '이데일리';
  if (/^mt(?:news)?(?:\s|$|·)/i.test(trimmed)) return '머니투데이';
  if (/^fnnews(?:\s|$|·)/i.test(trimmed)) return '파이낸셜뉴스';
  if (/^heraldcorp(?:\s|$|·)/i.test(trimmed)) return '헤럴드경제';
  if (/^(?:한국경제|한경)(?:\s|$|·)/.test(trimmed)) return '한국경제';
  if (/^(?:매일경제|매경)(?:\s|$|·)/.test(trimmed)) return '매일경제';
  if (/^(?:서울경제|서경)(?:\s|$|·)/.test(trimmed)) return '서울경제';
  if (/^조선비즈(?:\s|$|·)/.test(trimmed)) return '조선비즈';
  if (/^연합뉴스(?:\s|$|·)/.test(trimmed)) return '연합뉴스';
  if (/^헤럴드경제(?:\s|$|·)/.test(trimmed)) return '헤럴드경제';
  if (/^머니투데이(?:\s|$|·)/.test(trimmed)) return '머니투데이';
  if (/^이데일리(?:\s|$|·)/.test(trimmed)) return '이데일리';
  if (/^파이낸셜뉴스(?:\s|$|·)/.test(trimmed)) return '파이낸셜뉴스';
  if (/^아시아경제(?:\s|$|·)/.test(trimmed)) return '아시아경제';
  if (/공공데이터.*부동산원|R-ONE/i.test(trimmed)) return 'R-ONE 공식';
  if (/공공데이터.*한국은행|ECOS/i.test(trimmed)) return '한은 ECOS';
  if (/국회예산정책처|나보포커스/i.test(trimmed)) return '국회예산정책처';
  if (/OECD\s*세입통계/i.test(trimmed)) return 'OECD 세입통계';
  if (/자체\s*집계/i.test(trimmed) && /국토/i.test(trimmed)) return '국토부 자체 집계';
  if (/공공데이터.*국토/i.test(trimmed)) return '국토부 공식';
  if (/^국토교통부|^국토부(?:\s|$)/.test(trimmed)) return '국토부';
  if (/^한국은행|^한은(?:\s|$)/.test(trimmed)) return '한국은행';
  if (/^국세청(?:\s|$)/.test(trimmed)) return '국세청';
  if (/^서울시(?:\s|$)/.test(trimmed)) return '서울시';
  if (/CRE\s*리서치/i.test(trimmed)) return 'CRE 리서치';

  const stripped = trimmed
    .replace(/\s*\([^)]*\)?\s*$/g, '')
    .replace(/\s+(?:부동산|경제|금융|거시|정책|문화|라이프|아르떼|세무|자산관리|이코노미|도시계획|공식|리포트).*$/g, '')
    .trim();
  if (!stripped || SYNTHETIC_ISSUE_SOURCE_SET.has(stripped)) return '';
  return (charLength(stripped) <= 12 ? stripped : Array.from(stripped).slice(0, 12).join(''))
    .replace(/\s*\([^)]*$/, '')
    .trim();
}

function inferSourceFromUrl(rawUrl?: string | null): string {
  return inferPublisherFromUrl(rawUrl);
}

/**
 * 이슈 브리핑 카드용 짧은 매체 출처 포맷터 (에디터 2열 · 미리보기 3열 · 공개 뷰어 공용 SSOT)
 * - 정적 큐레이션 폴백 항목(isCuratedFallback)은 실제 언론사명으로 위장하지 않고 '참고 예시'를 반환한다.
 */
export function formatShortIssueSource(input: {
  id?: string | null;
  isCuratedFallback?: boolean;
  sources?: readonly string[] | null;
  source?: string | null;
  sourceLabel?: string | null;
  url?: string | null;
}): string {
  if (input.isCuratedFallback === true || /^curated-/i.test(String(input.id ?? ''))) {
    return '참고 예시';
  }
  const urlSource = inferSourceFromUrl(input.url);
  if (
    urlSource &&
    (!input.source || /네이버뉴스/i.test(input.source) || (input.sources ?? []).every((s) => /네이버뉴스/i.test(s)))
  ) {
    return urlSource;
  }
  const rawCandidates: string[] = [];
  if (Array.isArray(input.sources)) {
    for (const s of input.sources) {
      if (typeof s === 'string' && s.trim() && !/네이버뉴스/i.test(s)) rawCandidates.push(s);
    }
  }
  if (typeof input.source === 'string' && input.source.trim() && !/네이버뉴스/i.test(input.source)) {
    rawCandidates.push(...input.source.split(',').map((s) => s.trim()));
  }
  if (typeof input.sourceLabel === 'string' && input.sourceLabel.trim() && !/네이버뉴스/i.test(input.sourceLabel)) {
    rawCandidates.push(...input.sourceLabel.split(',').map((s) => s.trim()));
  }

  const normalized = Array.from(
    new Set(rawCandidates.map(normalizeSingleIssueSourceName).filter(Boolean)),
  );
  if (normalized.length === 1) return normalized[0];
  if (normalized.length > 1) return `${normalized[0]} 외 ${normalized.length - 1}곳`;

  return urlSource;
}

/**
 * 검색 API 말줄임(`...`/`…`) 조각이 무단 접합되었거나 목적어+이다/입니다 비문이 섞인 오염 문장인지 판별한다.
 */
export function isCorruptedScrapedSentence(raw: string): boolean {
  const s = raw.replace(/\s+/g, ' ').trim();
  if (!s) return true;
  if (/…|\.{2,}/.test(s)) return true;
  // 목적격 조사(을/를) 바로 뒤에 타동사 없이 명사+이다/입니다가 붙은 비문 ('사업구조를 혁신기업이다.')
  if (/[가-힣](?:을|를)\s+[가-힣A-Za-z0-9·]{2,}(?:이다|입니다)[.!?。]?$/.test(s)) return true;
  // '대상으로 ... 담보대출입니다.' 등 서술어 탈락 후 명사 코퓰러가 오접합된 검색 조각
  if (
    /대상으로\s+(?:[가-힣A-Za-z0-9·]+\s+){0,2}[가-힣A-Za-z0-9·]*(?:대출|모기지|상품|기업|펀드|채권)(?:이다|입니다)[.!?。]?$/.test(
      s,
    )
  ) {
    return true;
  }
  // 말줄임표가 공백으로 치환되면서 서로 다른 두 문장이 마침표 없이 이어 붙은 비문 ('있는 게 서브프라임 모기지 사태는', '고점 통과 신한금융은')
  if (
    /(?:할\s*수\s*있는\s*게|할\s*수\s*없는\s*게|한다는\s*게|였다는\s*게|고점\s*통과|조절론과\s*[가-힣\s]{1,14}통과)\s+[가-힣A-Za-z0-9·]{2,}(?:\s+[가-힣A-Za-z0-9·]{1,10})?(?:은|는)\s+/.test(
      s,
    )
  ) {
    return true;
  }
  // 고객용 존댓말 해설에 신문 반말 코퓰러('~이다.')가 그대로 노출된 경우
  if (/[가-힣]이다[.!?。]?$/.test(s)) return true;
  return false;
}

/** 신문 기사체 평서형 종결('~했다', '~됐다', '~전망이다' 등)을 독자용 존댓말('~했습니다', '~전망입니다')로 변환한다 */
function politeizeNewspaperEnding(bodyNoDot: string): string {
  const rules: ReadonlyArray<readonly [RegExp, string]> = [
    [/([가-힣])(?:전망|예정|계획|추세|흐름|수준|상황|분석|관측|분위기)이다$/, '$1$&'.replace(/이다$/, '입니다')],
    [/(전망|예정|계획|추세|흐름|수준|상황|분석|관측|분위기)이다$/, '$1입니다'],
    [/([가-힣](?:했|됐|았|었|졌|났|웠|쳤|켰|렸|겼|봤|왔|갔))다$/, '$1습니다'],
    [/있다$/, '있습니다'],
    [/없다$/, '없습니다'],
    [/크다$/, '큽니다'],
    [/높다$/, '높습니다'],
    [/낮다$/, '낮습니다'],
    [/많다$/, '많습니다'],
    [/적다$/, '적습니다'],
  ];
  for (const [re, rep] of rules.slice(1)) {
    if (re.test(bodyNoDot)) return bodyNoDot.replace(re, rep);
  }
  return bodyNoDot;
}

/**
 * 텍스트를 문장 단위로 분리한다.
 * - 검색 API 요약의 말줄임표(`…`/`...`)는 절대 공백으로 이어 붙이지 않고 독립 조각 경계로 분리한다.
 */
export function splitKoreanSentences(text: string): string[] {
  const decoded = decodeBasicEntities(text).replace(/[\r\n]+/g, ' ').trim();
  if (!decoded) return [];

  const ellipsisChunks = decoded.split(/(?:…|\.{2,})/);
  const hadEllipsis = ellipsisChunks.length > 1;
  const out: string[] = [];

  for (let cIdx = 0; cIdx < ellipsisChunks.length; cIdx++) {
    const chunk = ellipsisChunks[cIdx].replace(/\s+/g, ' ').trim();
    if (!chunk) continue;
    const rawParts = chunk
      .split(/(?<=[.!?。])\s+/)
      .map((s) => s.trim())
      .filter((s) => s.length > 0);

    for (let pIdx = 0; pIdx < rawParts.length; pIdx++) {
      const part = rawParts[pIdx];
      const endsWithPunct = /[.!?。]$/.test(part);
      const cutAtEllipsisTail = hadEllipsis && cIdx < ellipsisChunks.length - 1 && pIdx === rawParts.length - 1 && !endsWithPunct;
      const cutAtEllipsisHead = hadEllipsis && cIdx > 0 && pIdx === 0;
      const body = part.replace(/[.!?。]+$/, '').trim();
      if (!body) continue;

      if (cutAtEllipsisTail || (cutAtEllipsisHead && !endsWithPunct)) {
        // 말줄임표 앞에서 잘린 조각은 스스로 완결 서술어나 변환 가능한 연결어미를 가질 때만 살린다
        if (!hasCompletePredicateEnding(body) && !convertConnectiveToFinal(body)) {
          continue;
        }
      }
      if (isCorruptedScrapedSentence(part)) continue;
      out.push(endsWithPunct ? part : `${part}.`);
    }
  }

  return out;
}

/* ── 해설(Deck) 완결 서술어 엔진 ─────────────────────────────────────── */

const COMPLETE_ENDING_RE = /(?:다|요|세요|십시오|죠)$/;
const FALSE_DA_PARTICLE_RE =
  /(?:[가-힣0-9)%]보다|(?:해|날|달|집|층|호|곳|사람|은행|건물|지역|권역|분기|연도)마다|[가-힣]다가)$/;
function hasCompletePredicateEnding(s: string): boolean {
  return COMPLETE_ENDING_RE.test(s) && !FALSE_DA_PARTICLE_RE.test(s);
}
const CONNECTIVE_WORD_RE =
  /(?:면서|으며|며|고|지만|는데|어서|아서|해서|돼서|여서|므로|으므로|니까|으니)$/;

const TELEGRAPHIC_HADA_ROOT_RE =
  /(?:^|\s)(?:필요|중요|유리|불리|가능|불가|뚜렷|분명|긴밀|민감|취약|유효|부족|충분|유사|상이|동일|저렴|과도|불안|견고|꾸준|활발|저조|부진|양호|우수|탁월|심각|시급|절실|불가피|바람직|적절|적합|유망|위험|안전|편리|불편|복잡|단순|명확|불투명|급증|급감|상승|하락|증가|감소|발생|지속|유지|선호|주목|집중|기록|전망|예상|분석|지적|강조|권고|당부|요구|시사|의미|좌우|결정|견인)$/;

/** 개조식 명사형 종결('~있음', '~안 됨', '~해야 함' 등)을 완결된 한국어 존댓말 평서문('~습니다')으로 변환한다 (반말 '~다' 강등 금지) */
function normalizeTelegraphicEnding(clause: string): string | null {
  if (/있음$/.test(clause)) return clause.replace(/있음$/, '있습니다');
  if (/없음$/.test(clause)) return clause.replace(/없음$/, '없습니다');
  if (/않음$/.test(clause)) return clause.replace(/않음$/, '않습니다');
  if (/못함$/.test(clause)) return clause.replace(/못함$/, '못합니다');
  if (/됨$/.test(clause)) return clause.replace(/됨$/, '됩니다');
  if (/많음$/.test(clause)) return clause.replace(/많음$/, '많습니다');
  if (/적음$/.test(clause)) return clause.replace(/적음$/, '적습니다');
  if (/높음$/.test(clause)) return clause.replace(/높음$/, '높습니다');
  if (/낮음$/.test(clause)) return clause.replace(/낮음$/, '낮습니다');
  if (/같음$/.test(clause)) return clause.replace(/같음$/, '같습니다');
  if (/(?:[가-힣]\s+|가능성이|영향이|변동성이|위험이|부담이|비중이|격차가|차이가)큼$/.test(clause)) {
    return clause.replace(/큼$/, '큽니다');
  }
  if (/(?:야|아야|어야|해야|돼야|봐서야)\s*함$/.test(clause)) {
    return clause.replace(/함$/, '합니다');
  }
  const hadaMatch = clause.match(/^(.*)함$/);
  if (hadaMatch && TELEGRAPHIC_HADA_ROOT_RE.test(hadaMatch[1])) {
    return `${hadaMatch[1]}합니다`;
  }
  const imMatch = clause.match(/^(.*(?:중|뿐|셈|터|바|것|수준|시점|상황|전망|예정|계획|추세|흐름|요인|원인|결과|특징|핵심|필수|유리|불리|가능|불가))임$/);
  if (imMatch) {
    return `${imMatch[1]}입니다`;
  }
  if (/(?:보임|돋보임|선보임)$/.test(clause)) {
    return clause.replace(/임$/, '입니다');
  }
  // "-짐" 명사형 어미("부담이 커짐", "금리가 낮아짐", "격차가 벌어짐" 등)가 "커짐입니다"로 오결합되는 비문 원천 차단
  if (/(?:커짐|작아짐|높아짐|낮아짐|좁혀짐|벌어짐|이어짐|나아짐|떨어짐|밝혀짐|알려짐|길어짐|짧아짐|무거워짐|가벼워짐|어려워짐|수월해짐|유리해짐|불리해짐|뚜렷해짐|심해짐|붉어짐)$/.test(clause)) {
    return clause.replace(/짐$/, '졌습니다');
  }
  if (/(?:늘어남|나타남|드러남|생겨남|피어남)$/.test(clause)) {
    return clause.replace(/남$/, '났습니다');
  }
  if (/줄어듦$/.test(clause)) {
    return clause.replace(/듦$/, '들었습니다');
  }
  if (/(?:확인\s*후\s*중개|조건\s*확인\s*필요|사전\s*점검\s*필요)$/.test(clause)) {
    return clause
      .replace(/확인\s*후\s*중개$/, '사전 조건 확인이 필요합니다')
      .replace(/필요$/, '필요합니다');
  }
  return null;
}

/** 연결어미·미완결 보조용언·관형절('…하며/…됐으며/…찬성했으며/…결정하는')을 완결 존댓말 종결형('…합니다/…됐습니다')으로 바꾼다 */
function convertConnectiveToFinal(clause: string): string | null {
  const tele = normalizeTelegraphicEnding(clause);
  if (tele && charLength(tele) >= 6) return tele;

  const rules: Array<[RegExp, string]> = [
    [/^(.*[가-힣])(?:해선|해서는|하면)\s*안(?:\s*되[가-힣]*)?$/, '$1하면 안 됩니다'],
    [/^(.*[가-힣])(?:돼선|돼서는|되면)\s*안(?:\s*되[가-힣]*)?$/, '$1되면 안 됩니다'],
    [/^(.*[가-힣])(?:해선|해서는)$/, '$1하면 안 됩니다'],
    [/^(.*[가-힣])(?:돼선|돼서는)$/, '$1되면 안 됩니다'],
    [/^(.*[가-힣])\s*할\s*수$/, '$1 가능합니다'],
    [/^(.*[가-힣])해야$/, '$1해야 합니다'],
    [/^(.*[가-힣])돼야$/, '$1돼야 합니다'],
    // 과거형 연결어미 ('찬성했으며', '상향됐으며', '나타났고', '늘어났지만' 등)
    [/^(.*[가-힣](?:했|됐|았|었|졌|났|웠|쳤|켰|렸|겼|봤|왔|갔))(?:으며|으면서|며|고|지만|는데|으므로|으니까|으니)$/, '$1습니다'],
    [/^(.*)있(?:으며|으면서|고|지만|는데|어서|어|으므로|으니까|으니)$/, '$1있습니다'],
    [/^(.*)없(?:으며|으면서|고|지만|는데|어서|어|으므로|으니까|으니)$/, '$1없습니다'],
    [/^(.*)(?:하|해)(?:면서|며|고|지만|는데|서|여서|여|므로|니까|니)$/, '$1합니다'],
    [/^(.*)(?:되|돼)(?:면서|며|고|지만|는데|서|어서|어|므로|니까|니)$/, '$1됩니다'],
    [/^(.*[가-힣])지(?:면서|며|고|지만|는데)$/, '$1집니다'],
    [/^(.*[가-힣])이(?:며|고|지만|는데)$/, '$1입니다'],
    // 미완결 현재 관형형 용언('결정하는', '확대되는', '늘어나는') → 완결 서술어
    [/^(.*[가-힣]{2,})하는$/, '$1합니다'],
    [/^(.*[가-힣]{2,})되는$/, '$1됩니다'],
    [/^(.*[가-힣])있는$/, '$1있습니다'],
    [/^(.*[가-힣])없는$/, '$1없습니다'],
  ];
  for (const [re, politeRep] of rules) {
    if (re.test(clause)) {
      const politeOut = clause.replace(re, politeRep).replace(/\s+/g, ' ').trim();
      return charLength(politeOut) >= 6 ? politeOut : null;
    }
  }
  return null;
}

const HADA_VERBAL_NOUN_WORD_RE =
  /^(?:증가|감소|상승|하락|급증|급감|반등|주목|검토|필요|중요|유리|불리|가능|확인|선호|집중|유지|지속|기대|전망|예상|우세|부상|등장|성장|주도|견인|점검|제안|추천)$/;
const DOEDA_VERBAL_NOUN_WORD_RE =
  /^(?:확대|축소|강화|완화|개선|악화|회복|유입|확산|둔화|재편|부각|본격화|가속화|활성화|정상화|양극화|차별화|다변화|구체화|시행|도입|적용|마련|추진|형성|조정|인하|인상|동결)$/;
const COPULA_NOMINAL_HEAD_WORD_RE =
  /^(?:추세|흐름|분위기|국면|상황|전망|예정|계획|단계|시점|수준|규모|양상|구조|특징|핵심|관건|변수|필수|과제|대안|우위|강세|약세|보합|중심)$/;

/** 목적어·부사어·보조사 어절이 잘린 자리에 '입니다/합니다'를 붙이면 비문이 되므로 원천 차단한다 */
const NON_PREDICATE_CASE_TAIL_RE =
  /(?:을|를|에|에서|으로|에게|부터|까지|보다|처럼|만큼|조차|마저|도|만|에는|에서는|으로는)$/;
const NON_PREDICATE_ADVERB_WORD_RE =
  /^(?:함께|최근|현재|향후|보수적|적극적|선제적|직접|미리|다시|계속|매우|더욱|특히|이미|아직|모두|가장)$/;

/** 어절 끝 조사를 받침 규칙에 맞춰 안전하게 제거 (예: 수요가→수요, 공실이→공실, 금리를→금리) */
function stripTrailingParticle(base: string): string {
  const words = base.split(' ');
  const last = words[words.length - 1] ?? '';
  const chars = Array.from(last);
  if (chars.length < 2) return base;

  const multi = last.match(/^(.+?)(에서|으로|에게|부터|까지|조차|마저|에서는|으로는|에는|만은|보다|처럼|만큼)$/);
  if (multi && charLength(multi[1]) >= 1) {
    words[words.length - 1] = multi[1];
    return words.join(' ');
  }

  const tail = chars[chars.length - 1];
  const prev = chars[chars.length - 2];
  const stem = chars.slice(0, -1).join('');
  let strip = false;
  if ((tail === '을' || tail === '은' || tail === '과') && hasBatchim(prev)) strip = true;
  if ((tail === '를' || tail === '는' || tail === '와') && !hasBatchim(prev)) strip = true;
  if (tail === '이' && hasBatchim(prev) && !/(?:길이|높이|깊이|넓이|놀이|먹이)$/.test(last)) strip = true;
  if (tail === '가' && !hasBatchim(prev) && !PRICE_OR_PLACE_GA_NOUN_RE.test(last)) {
    strip = true;
  }
  if (tail === '에' && chars.length >= 2) strip = true;
  if (tail === '의' && !ADNOMINAL_NOUN_EXCEPTION_RE.test(last)) strip = true;
  if (tail === '로' && !hasBatchim(prev) && !PARTICLE_NOUN_EXCEPTION_RE.test(last)) strip = true;
  if (PARTICLE_NOUN_EXCEPTION_RE.test(last)) strip = false;

  if (strip && charLength(stem) >= 1) {
    words[words.length - 1] = stem;
    return words.join(' ');
  }
  return base;
}

/**
 * 명사구·연결형·개조식으로 끝난 절을 완결된 한국어 존댓말 평서문(…습니다./…입니다.)으로 마감한다.
 * - allowNominalCopula=false 이면 임의 명사 뒤에 '입니다.'를 억지로 붙이지 않고,
 *   진짜 서술어·연결어미·개조식 명사형으로 끝난 절만 허용해 절단 비문('취득세 비용입니다', '채무변제안합니다')을 원천 차단한다.
 */
export function finalizeKoreanSentence(
  clause: string,
  minChars = 8,
  opts: { allowNominalCopula?: boolean } = {},
): string {
  const allowNominalCopula = opts.allowNominalCopula ?? true;
  let base = clause
    .replace(/[,·:：….\-–—]+$/, '')
    .replace(/\s+/g, ' ')
    .trim();
  if (!base) return '';
  base = balanceQuotes(base);
  if (hasCompletePredicateEnding(base)) return `${base}.`;

  const converted = convertConnectiveToFinal(base);
  if (converted) return `${converted}.`;

  // 관형형·접속·보조용언 선행 어절이 매달려 있으면 최대 5개까지 걷어낸다
  for (let i = 0; i < 5; i++) {
    const words = base.split(' ');
    if (words.length < 2) break;
    const last = stripWordPunct(words[words.length - 1]);
    const isModifierOrConj =
      DANGLING_STANDALONE_RE.test(last) ||
      DANGLING_MODIFIER_SUFFIX_RE.test(last) ||
      (DANGLING_ADNOMINAL_RE.test(last) && !/의$/.test(last) && !ADNOMINAL_NOUN_EXCEPTION_RE.test(last)) ||
      (CONNECTIVE_WORD_RE.test(last) && !convertConnectiveToFinal(last));
    if (!isModifierOrConj) break;
    const stripped = words.slice(0, -1).join(' ').replace(TRAILING_PUNCT_RE, '');
    if (charLength(stripped) < minChars) break;
    base = stripped;
    if (hasCompletePredicateEnding(base)) return `${base}.`;
    const conv = convertConnectiveToFinal(base);
    if (conv) return `${conv}.`;
  }

  const lastRawWord = stripWordPunct(base.split(' ').pop() ?? '');
  // 목적격·부사격·보조사 어절('비용을', '매각을', '변제안에', '상업지역으로', '하락세도', '보수적으로')이나 부사('함께')를 잘라 '입니다/합니다'를 붙이는 비문 금지
  if (
    NON_PREDICATE_CASE_TAIL_RE.test(lastRawWord) ||
    NON_PREDICATE_ADVERB_WORD_RE.test(lastRawWord) ||
    endsWithSubjectParticle(lastRawWord)
  ) {
    return '';
  }

  base = stripTrailingParticle(base).replace(TRAILING_PUNCT_RE, '');
  if (hasCompletePredicateEnding(base)) return `${base}.`;
  const postTele = convertConnectiveToFinal(base);
  if (postTele) return `${postTele}.`;

  const lastWord = stripWordPunct(base.split(' ').pop() ?? '');
  if (!lastWord || NON_PREDICATE_ADVERB_WORD_RE.test(lastWord)) return '';
  if (lastWord === '중') return `${base}입니다.`;
  if (HADA_VERBAL_NOUN_WORD_RE.test(lastWord)) return `${base}합니다.`;
  if (DOEDA_VERBAL_NOUN_WORD_RE.test(lastWord)) return `${base}됩니다.`;
  if (COPULA_NOMINAL_HEAD_WORD_RE.test(lastWord)) return `${base}입니다.`;
  if (!allowNominalCopula) return '';
  return `${base}입니다.`;
}

/**
 * 한 문장을 글자 수 예산 이내의 완결된 존댓말 평서문으로 압축한다.
 * - 어절 중간에서 목적어·부사어를 잘라 '입니다./이다.'를 억지로 접합하는 비문 생성을 전면 금지한다.
 * - strictClauseOnly=true(2번째 보조 문장 결합용)일 때는 임의 명사 접합 폴백을 허용하지 않고, 예산 초과 시 빈 문자열을 반환한다.
 */
function condenseSentence(
  sentence: string,
  maxLen = AXIOS_BRIEF_MAX_CHARS,
  opts: { strictClauseOnly?: boolean } = {},
): string {
  if (/…|\.{2,}/.test(sentence)) {
    const subSentences = splitKoreanSentences(sentence);
    for (const sub of subSentences) {
      const fitted = condenseSentence(sub, maxLen, opts);
      if (fitted) return fitted;
    }
    return '';
  }
  const cleaned = sentence
    .replace(/\s+/g, ' ')
    .replace(/^(?:특히|또한|아울러|한편|이에\s*따라|이와\s*함께)\s*,?\s*/g, '')
    .trim();
  if (!cleaned || isCorruptedScrapedSentence(cleaned)) return '';
  const body = politeizeNewspaperEnding(cleaned.replace(/[.!?。]+$/, '').trim());
  if (!body || isCorruptedScrapedSentence(body)) return '';

  // 임의 명사 뒤에 '입니다.'를 억지로 접합하지 않도록 allowNominalCopula: false 강제
  const direct = finalizeKoreanSentence(body, 8, { allowNominalCopula: false });
  if (direct && !isCorruptedScrapedSentence(direct) && charLength(direct) <= maxLen) return direct;

  // 1순위: 연결어미·관형절 경계('~하고', '~됐으며', '~찬성했으며', '~완화되면서')에서 문법적으로 완결된 서술어로 마감
  const words = body.split(' ');
  for (let i = words.length - 1; i >= 2; i--) {
    const head = words.slice(0, i).join(' ').replace(/[,·:：]+$/, '');
    if (charLength(head) < 10) continue;
    const conv = convertConnectiveToFinal(head);
    if (conv && charLength(conv) + 1 <= maxLen) return `${conv}.`;
  }

  // 2순위: 쉼표 절 단위 (단, 절 자체가 서술어/서술성 명사로 완결될 때만 허용)
  const commaParts = body.split(/\s*,\s*/).filter(Boolean);
  for (let n = commaParts.length - 1; n >= 1; n--) {
    const head = commaParts.slice(0, n).join(', ');
    if (charLength(head) < 10) continue;
    const fin = finalizeKoreanSentence(head, 8, { allowNominalCopula: false });
    if (fin && charLength(fin) <= maxLen) return fin;
  }

  if (opts.strictClauseOnly) {
    return '';
  }

  // 3순위: 서술성 명사/개조식 종결 경계 탐색 (목적어·부사어·주어 절단 비문은 allowNominalCopula:false로 전부 배제)
  for (let i = words.length - 1; i >= 2; i--) {
    const fin = finalizeKoreanSentence(words.slice(0, i).join(' '), 10, {
      allowNominalCopula: false,
    });
    if (fin && charLength(fin) <= maxLen) return fin;
  }

  return '';
}

/**
 * 여러 문장(문단 포함)을 글자 수 예산 이내로 "문장 단위"로 줄인다 (하드 슬라이스 금지).
 * - 예산 안에 들어오는 앞 문장들을 유지하고, 첫 문장조차 넘치면 condenseSentence로 완결 압축
 * - preserveParagraphs=true 이면 빈 줄(\n\n) 문단 구분을 유지
 */
export function condenseKoreanParagraph(
  text: string,
  maxLen: number,
  opts: { preserveParagraphs?: boolean } = {},
): string {
  const source = typeof text === 'string' ? text.trim() : '';
  if (!source) return '';
  if (charLength(source) <= maxLen) return source;

  const paragraphs = opts.preserveParagraphs
    ? source.split(/\n{2,}/).map((p) => p.trim()).filter(Boolean)
    : [source];
  const outParas: string[] = [];
  let used = 0;
  for (const para of paragraphs) {
    const kept: string[] = [];
    for (const s of splitKoreanSentences(para)) {
      const sep = kept.length > 0 ? 1 : outParas.length > 0 ? 2 : 0;
      if (used + sep + charLength(s) <= maxLen) {
        kept.push(s);
        used += sep + charLength(s);
      } else {
        break;
      }
    }
    if (kept.length === 0) break;
    outParas.push(kept.join(' '));
  }
  if (outParas.length > 0) return outParas.join('\n\n');
  const first = splitKoreanSentences(source)[0] ?? source;
  return condenseSentence(first, maxLen);
}

const INTERNAL_LABEL_RE =
  /(?:핵심\s*팩트|브로커\s*임플리케이션|추천\s*액션|시장\s*시사점|매수자\s*포인트|Why\s*it\s*matters)\s*[:：]\s*/gi;

const CONCISE_CHANNEL_FALLBACKS: Readonly<Record<SpecificNewsChannelId, readonly [string, string]>> = {
  real_estate: [
    '지하철역 가까운 중소형 빌딩으로 실사용과 임대 목적의 매수 문의가 꾸준히 모이고 있습니다.',
    '단순 월세 수익뿐 아니라 세입자 계약 기간과 건물 수리 상태를 함께 살피시면 더욱 안전합니다.',
  ],
  economy_finance: [
    '은행 빌딩 담보대출 이자율 변화에 따라 매달 손에 쥐는 순수익 차이가 크게 벌어집니다.',
    '매수 전 은행별 대출 한도와 이자 조건을 미리 비교해 두시면 자금 계획이 한결 여유로워집니다.',
  ],
  tax_wealth: [
    '빌딩을 사고팔거나 자녀에게 물려줄 때 감정평가 기준에 따라 세금 차이가 크게 납니다.',
    '계약 전 개인·법인 명의 유불리와 옛 공사비 영수증 보관 여부를 미리 챙기시는 것이 좋습니다.',
  ],
  culture_lifestyle: [
    '오래된 골목 건물도 외관과 1층 출입구를 깔끔하게 고치면 좋은 세입자가 먼저 찾아옵니다.',
    '건물 인상이 밝아지면 공실 걱정이 줄고 주변보다 더 나은 임대료를 받기 수월해집니다.',
  ],
  commercial_trend: [
    '동네 병의원과 약국, 대형 카페가 들어선 건물은 경기를 덜 타 월세가 꾸준히 들어옵니다.',
    '엘리베이터와 1층 노출도를 함께 챙기시면 오래 머무는 우량 세입자를 맞추기 유리합니다.',
  ],
};

/**
 * AXIOS 카드뉴스형 3줄 부제(Deck) 포맷터 — 기본 74자(AXIOS_BRIEF_MAX_CHARS) 이내
 * - 70대 매수자 눈높이에 맞게 전문용어를 일상어로 풀고, 원문 요약에서 제목과 이어지는
 *   상세 해설을 1~2문장(3줄 분량 · 최대 4줄 미초과 · 말줄임표 0건)으로 다듬어 반환한다.
 * - 내부 라벨(`핵심 팩트:`, `브로커 임플리케이션:`, `추천 액션:`) 및 파이프(`|`) 노출 100% 제거
 */
export function formatAxiosTwoLineBrief(
  rawSummary: unknown,
  optsOrTitle:
    | {
        secondarySummary?: string;
        title?: string;
        channel?: SpecificNewsChannelId;
        maxTotalChars?: number;
      }
    | string = {},
): string {
  const opts = typeof optsOrTitle === 'string' ? { title: optsOrTitle } : optsOrTitle;
  // v5: 2문장 LLM 해설이 명시적 예산(예: 132자)을 전달한 경우 96자 하드 클램프로 2번째 문장이 삭제돼
  // 상투 폴백 꼬리가 접합되는 구조적 결함을 제거한다 (미전달 시 기본 96자 유지).
  const maxTotalChars = Math.min(
    opts.maxTotalChars ?? AXIOS_BRIEF_MAX_CHARS,
    opts.maxTotalChars && opts.maxTotalChars > 136 ? opts.maxTotalChars : 136,
  );
  const raw = typeof rawSummary === 'string' ? humanizeBuyerCopy(decodeBasicEntities(rawSummary)).trim() : '';
  const normalizeRepeatKey = (t: string) =>
    t
      .replace(/\s+/g, '')
      .replace(/['"‘’“”.,!?·:：\-–—]/g, '')
      .replace(/(?:입니다|합니다|됩니다|있습니다|없습니다|이다|한다|된다|있다|없다)$/, '');
  const titleKey = normalizeRepeatKey(opts.title ?? '');
  const sentences: string[] = [];

  const pushCondensed = (s: string) => {
    const condensed = condenseSentence(s, maxTotalChars);
    if (!condensed) return;
    const key = condensed.replace(/\s+/g, '');
    // 제목을 그대로 반복하거나 '제목 + 입니다.'로만 바꾼 해설은 정보 가치가 없으므로 건너뛴다
    if (titleKey && normalizeRepeatKey(condensed) === titleKey) return;
    if (!sentences.some((x) => x.replace(/\s+/g, '') === key)) sentences.push(condensed);
  };

  const COACHING_ACTION_SEGMENT_RE =
    /(?:검토하세요|확인하세요|활용하세요|제안하세요|안내하세요|점검하세요|확인\s*후\s*중개|브리핑에\s*활용|성사율을?\s*높)/;

  const segments = raw
    ? raw
        .split('|')
        .map((seg) => seg.replace(INTERNAL_LABEL_RE, '').replace(/\s+/g, ' ').trim())
        .filter((seg) => seg.length > 0 && !COACHING_ACTION_SEGMENT_RE.test(seg))
    : [];
  for (const seg of segments) {
    for (const s of splitKoreanSentences(seg)) {
      if (sentences.length >= 3) break;
      if (COACHING_ACTION_SEGMENT_RE.test(s)) continue;
      pushCondensed(s);
    }
  }

  if (opts.secondarySummary && sentences.length < 2) {
    const secRaw = humanizeBuyerCopy(decodeBasicEntities(opts.secondarySummary))
      .split('|')[0]
      ?.replace(INTERNAL_LABEL_RE, '')
      .trim();
    const first = secRaw ? splitKoreanSentences(secRaw)[0] : undefined;
    if (first && !COACHING_ACTION_SEGMENT_RE.test(first)) pushCondensed(first);
  }

  if (sentences.length === 0) {
    const channelKey = opts.channel ?? 'real_estate';
    const extras = CONCISE_CHANNEL_FALLBACKS[channelKey] ?? CONCISE_CHANNEL_FALLBACKS.real_estate;
    for (const ex of extras) pushCondensed(ex);
  }

  let joined = sentences[0] ?? '';
  for (const next of sentences.slice(1)) {
    const candidate = `${joined} ${next}`;
    if (charLength(candidate) <= maxTotalChars) {
      joined = candidate;
    } else {
      // 2번째 문장은 절대 어절 중간 절단+입니다 접합을 하지 않고, 연결어미 절 경계로만 자연 완결될 때에 한해 결합
      const remaining = maxTotalChars - charLength(joined) - 1;
      if (remaining >= 32) {
        const fittedSecond = condenseSentence(next, remaining, { strictClauseOnly: true });
        if (fittedSecond && charLength(`${joined} ${fittedSecond}`) <= maxTotalChars) {
          joined = `${joined} ${fittedSecond}`;
        }
      }
      break;
    }
  }
  return joined;
}

const AUTHORED_COMPLETE_POLITE_RE = /[가-힣](?:니다|요|세요|십시오)[.!?]$/;

/**
 * 이미 저장된 에디션의 unitIssues[].brief를 독자 뷰어에서 렌더링할 때 사용하는 무손상 정제기.
 * - DB에 이미 완결된 1~2문장 존댓말 해설(≤165자, 내부 라벨/파이프 없음)이 들어 있으면
 *   96자 하드 예산으로 2번째 문장을 재절단하지 않고 원문 의미를 100% 보존한다.
 */
export function preserveOrFormatAxiosBrief(
  rawSummary: unknown,
  optsOrTitle:
    | {
        secondarySummary?: string;
        title?: string;
        channel?: SpecificNewsChannelId;
      }
    | string = {},
): string {
  const opts = typeof optsOrTitle === 'string' ? { title: optsOrTitle } : optsOrTitle;
  if (typeof rawSummary === 'string') {
    const cleaned = decodeBasicEntities(rawSummary)
      .replace(INTERNAL_LABEL_RE, '')
      .replace(/\s+/g, ' ')
      .trim();
    if (
      cleaned &&
      !cleaned.includes('|') &&
      !/…|\.{2,}/.test(cleaned) &&
      !isCorruptedScrapedSentence(cleaned) &&
      charLength(cleaned) <= 240 &&
      AUTHORED_COMPLETE_POLITE_RE.test(cleaned) &&
      splitKoreanSentences(cleaned).length > 0 &&
      splitKoreanSentences(cleaned).every(
        (s) => AUTHORED_COMPLETE_POLITE_RE.test(s.trim()) && !isCorruptedScrapedSentence(s),
      )
    ) {
      return humanizeBuyerCopy(cleaned);
    }
  }
  return formatAxiosTwoLineBrief(rawSummary, opts);
}

export const AXIOS_SUBTITLE_MAX_CHARS = 32;
export const AXIOS_BULLET_MAX_CHARS = 68;

const PREACHY_BULLET_RE =
  /(?:검토하세요|확인하세요|활용하세요|제안하세요|안내하세요|확인\s*후\s*중개|점검\s*권장|살필\s*시점|브리핑에\s*활용)/;

const SUBTITLE_ACTION_TAIL_NOUN_RE =
  /(?:인상|인하|동결|상승|하락|증가|감소|확대|축소|전환|개편|완화|강화|회복|반등|돌파|기록|집중|활발|지속|유지|개선|출회|추진|확정|시행|개정)$/;

/**
 * 저널리즘 이슈 카드용 1줄 핵심 부제(10~32자, 말줄임표 없음, 명사형 압축) 정제기.
 * - 상세 해설(brief) 또는 제목(title)의 앞부분을 그대로 잘라 중복 노출하는 현상과
 *   부사어 뒤에 주어만 남고 서술어가 잘린 미완결 조각('...인상에 미국', '...선방으로 한국은행')을 원천 차단한다.
 */
export function formatAxiosIssueSubtitle(
  raw: unknown,
  title?: string,
  maxChars = AXIOS_SUBTITLE_MAX_CHARS,
  brief?: string,
): string {
  if (typeof raw !== 'string' || !raw.trim()) return '';
  if (/…|\.{2,}/.test(raw)) return '';
  const cleaned = formatSingleLineTitle(
    raw
      .replace(INTERNAL_LABEL_RE, '')
      .split('|')[0]
      ?.replace(/(?:했습니다|됐습니다|되었습니다|나타났습니다|밝혔습니다|전망입니다|분석입니다|진단했습니다|있습니다)\.?$/, '') ?? '',
    maxChars,
  );
  if (!cleaned || charLength(cleaned) < 6) return '';
  const norm = (s: string) =>
    humanizeBuyerCopy(s)
      .replace(/[\s,·.'"`“”‘’()[\]\-]/g, '')
      .replace(/의/g, '');
  const cleanedNorm = norm(cleaned);
  if (!cleanedNorm) return '';
  if (title) {
    const titleNorm = norm(title);
    if (cleanedNorm === titleNorm) return '';
    const cmpLen = Math.min(12, cleanedNorm.length);
    if (cmpLen >= 8 && titleNorm.startsWith(cleanedNorm.slice(0, cmpLen))) return '';
  }
  if (brief) {
    const briefNorm = norm(brief);
    const cmpLen = Math.min(10, cleanedNorm.length);
    if (
      (cmpLen >= 8 && briefNorm.startsWith(cleanedNorm.slice(0, cmpLen))) ||
      (cleanedNorm.length >= 10 && briefNorm.includes(cleanedNorm))
    ) {
      return '';
    }
  }
  // 부사격 조사(에/에서/으로/로/와/과) 바로 뒤에 동작성 명사가 아닌 단독 고유명사/주어만 남고 잘린 조각 차단
  const cutSetupMatch = cleaned.match(/(?:에|에서|으로|로|와|과|에는|에서는|으로는)\s+([가-힣A-Za-z0-9·]{2,10})$/);
  if (cutSetupMatch && !SUBTITLE_ACTION_TAIL_NOUN_RE.test(cutSetupMatch[1])) {
    return '';
  }
  // 관형형 + 의존명사 미완결 꼬리('신청한 지', '발표한 바' 등) 또는 미완결 접속/관형 어절 차단
  if (/[가-힣]+(?:한|된|할|될|인|는|은|을|를)\s+(?:지|바|데|줄|채|듯|뿐)$/.test(cleaned)) {
    return '';
  }
  const lastSubtitleWord = cleaned.split(/\s+/).pop() ?? '';
  if (lastSubtitleWord && isDanglingKoreanWord(lastSubtitleWord)) {
    return '';
  }
  // 구체적 수치 근거가 전혀 없는 공허한 목차형 추상 명사구('예금 금리 매력과 대출 한계', '증여와 상속 재원 점검') 자동 제거
  if (
    !/\d/.test(cleaned) &&
    (/(?:점검|한계|과제|방향|전략|방안|비교|분석|재점검|체크|유의점)$/.test(cleaned) ||
      /^[가-힣\s]{2,12}[와과]\s+[가-힣\s]{2,12}$/.test(cleaned))
  ) {
    return '';
  }
  return cleaned;
}

/**
 * 저널리즘 이슈 카드용 핵심 팩트 불릿(최대 3줄, 각 46자 이내, 훈계·설교 배제) 추출·정제기.
 */
export function formatAxiosIssueBullets(
  rawBulletsOrSummary: unknown,
  opts: { secondarySummary?: string; title?: string; maxBullets?: number } = {},
): string[] {
  const maxBullets = opts.maxBullets ?? 3;
  const normKey = (s: string) => s.replace(/[\s,·.'"`]/g, '').replace(/(?:입니다|합니다|됩니다|있습니다|했다|됐다)$/, '');
  const titleNorm = normKey(opts.title ?? '');
  const out: string[] = [];
  const seen = new Set<string>();

  const pushFactBullet = (rawLine: string) => {
    if (out.length >= maxBullets) return;
    const stripped = decodeBasicEntities(rawLine)
      .replace(/^[•·\-*▪▸\d.)]+\s*/, '')
      .replace(INTERNAL_LABEL_RE, '')
      .replace(/\s+/g, ' ')
      .trim();
    if (!stripped || PREACHY_BULLET_RE.test(stripped)) return;
    const concise = nominalizeBriefingClause(stripped);
    const fitted = compressKoreanTitle(stripWrappingQuotes(concise), AXIOS_BULLET_MAX_CHARS);
    if (!fitted || charLength(fitted) < 8) return;
    const k = normKey(fitted);
    if (!k || k === titleNorm || seen.has(k)) return;
    seen.add(k);
    out.push(fitted);
  };

  if (Array.isArray(rawBulletsOrSummary)) {
    for (const item of rawBulletsOrSummary) {
      if (typeof item === 'string') pushFactBullet(item);
    }
    return out;
  }

  if (typeof rawBulletsOrSummary === 'string' && rawBulletsOrSummary.trim()) {
    const parts = rawBulletsOrSummary
      .split(/\||\n/)
      .flatMap((seg) => splitKoreanSentences(seg));
    for (const part of parts) {
      pushFactBullet(part);
    }
  }
  if (opts.secondarySummary && out.length < maxBullets) {
    for (const part of splitKoreanSentences(opts.secondarySummary.split('|')[0] ?? '')) {
      pushFactBullet(part);
    }
  }
  return out;
}

/**
 * 하위호환 및 AXIOS 브리프 표준 함수 (74자 이내 3줄 상세 해설 반환)
 */
export function formatAxiosBrief(
  rawSummary: unknown,
  opts: {
    secondarySummary?: string;
    title?: string;
    channel?: SpecificNewsChannelId;
  } = {},
): string {
  return formatAxiosTwoLineBrief(rawSummary, opts);
}

/**
 * 단위 이슈 1건의 제목(44자)·해설(74자) 카피 예산을 강제하는 단일 정규화 진입점
 * (AI 생성 결과 · 중개사 수동 편집 · 저장 · 고객 뷰어 렌더링 공용)
 */
export function normalizeAxiosIssueCopy(input: {
  title: unknown;
  brief: unknown;
  channel?: SpecificNewsChannelId;
}): { title: string; brief: string } {
  const title = formatAxiosCardTitle(input.title);
  const brief = formatAxiosTwoLineBrief(input.brief, { title, channel: input.channel });
  return { title, brief };
}

export interface ClusterIssuesOptions {
  cadence?: 'daily' | 'weekly' | 'monthly' | 'special';
  formatMode?: 'standard' | 'simple';
  maxIssues?: number;
  /** true일 때만 CURATED_CHANNEL_POOL 예문을 보충 허용(편집기 냉간 샘플 전용, 고객 발송 기본값 false) */
  allowCuratedFill?: boolean;
  preferredIds?: readonly string[];
  preferredRegions?: readonly string[];
  preferredChannels?: readonly SpecificNewsChannelId[];
  dealKeywords?: readonly string[];
  /** 거래 온도 ('positive' 긍정 · 'neutral' 중립 · 'negative' 보수·신중) */
  toneStance?: NewsletterToneStance;
  /** 독자 페르소나 ('buyer' 매수자 · 'owner' 건물주) */
  audienceRole?: 'owner' | 'buyer';
  /** 실시간 수집 기사 주기별 하드 신선도(7d/14d/35d) 강제 여부 */
  enforceLiveFreshness?: boolean;
  /** 신선도 기준 시각(ms) — 발행일 기준 고정 테스트 지원 */
  referenceNowMs?: number;
  /** 적합 기사 부족 시 억지 저점수/중복 채널 채우기 대신 가변 슬롯(daily 2~3, weekly/monthly 3~5) 마감 허용 */
  allowVariableCount?: boolean;
  /** 에디터 실사용 모드: 96자 단문 절삭 대신 3~4문장(160~260자) 완결 해설을 유지 */
  editorFullBrief?: boolean;
  /** allowVariableCount 활성 시 최소 발행 허용 점수 (기본 22) */
  minPublishableScore?: number;
}

/**
 * 다수의 뉴스 기사 후보를 중개인 설정(주기·권역·관심 채널) 기반으로 선별한다.
 * - allowCuratedFill 기본값은 false이며, 실기사가 부족해도 정적 예문을 섞지 않고 가능한 건수만 반환한다.
 * - 필수 소식(기준금리·확정 규제)은 라운드로빈 이전에 슬롯 0..1에 우선 선점한다.
 */
export function clusterArticlesIntoFiveIssues(
  articles: readonly NewsPoolItem[] = [],
  opts: ClusterIssuesOptions = {},
): AxiosUnitIssue[] {
  const targetCount = resolveCadenceMaxIssues(opts.cadence, opts.formatMode, opts.maxIssues);
  const expandedRegions = expandRegionKeywords(opts.preferredRegions ?? []);
  const dealKeywords = (opts.dealKeywords ?? [])
    .map((k) => k.trim())
    .filter((k) => k.length >= 2);
  const rawChannels: SpecificNewsChannelId[] =
    Array.isArray(opts.preferredChannels) && opts.preferredChannels.length > 0
      ? opts.preferredChannels.filter(isSpecificNewsChannelId)
      : [
          'real_estate',
          'economy_finance',
          'commercial_trend',
          'tax_wealth',
          'culture_lifestyle',
        ];
  // Policy 3-A: 일간호(최대 3슬롯)에서는 문화·라이프를 생략하고 부동산·금리·세무·상권 실무 기사만으로 구성한다.
  const activeChannels: SpecificNewsChannelId[] =
    opts.cadence === 'daily'
      ? rawChannels.filter((ch) => ch !== 'culture_lifestyle')
      : rawChannels;

  const preferredChannelSet = new Set<SpecificNewsChannelId>(activeChannels);
  const preferredIdSet = new Set<string>((opts.preferredIds ?? []).map((id) => String(id).trim()));

  // 1. 입력 기사(비부동산 가십 필터링 적용) + 부족분 보충용 기본 풀 준비
  const pool: Array<{
    item: NewsPoolItem;
    score: number;
    channel: SpecificNewsChannelId;
    sentiment: 'bullish' | 'neutral' | 'bearish';
  }> = [];
  const seenKey = new Set<string>();

  const computeScore = (
    item: NewsPoolItem,
    ch: SpecificNewsChannelId,
    sentiment: 'bullish' | 'neutral' | 'bearish',
    isUserProvided: boolean,
  ): number => {
    const id = String(item.id ?? item.title ?? '').trim();
    const text = `${item.title ?? ''} ${item.summary ?? ''}`;
    let score = typeof item.importance_score === 'number' ? item.importance_score : 6;

    // 실수집 기사(external_news / 실시간 RSS)를 정적 큐레이션 폴백보다 압도적으로 우선 배치
    if (isUserProvided && !/^curated-/i.test(id)) score += 25;
    else score -= 12;
    if (preferredIdSet.has(id)) score += 100;
    if (preferredChannelSet.has(ch)) score += 15;

    let regionMatches = 0;
    let titleRegionMatched = false;
    const itemTitleStr = String(item.title ?? '');
    for (const rk of expandedRegions) {
      if (rk.length >= 2 && text.includes(rk)) {
        regionMatches += 1;
        if (itemTitleStr.includes(rk)) titleRegionMatched = true;
        if (regionMatches >= 4) break;
      }
    }
    score += regionMatches * 24 + (titleRegionMatched ? 18 : 0);
    // 비선호 하위권역(북촌·서촌·종로·명동·신당동 등) 단독 중심 기사는 본문에 타 권역이 나열돼도 감점
    const NON_MATCHED_SEOUL_SUBZONE_RE =
      /(?:북촌|서촌|종로|을지로|명동|광화문|경희궁길|삼청동|인사동|신당동|여의도|영등포|성수|마포|홍대|연남|서교|합정|강남|서초|송파|잠실|용산|한남|이태원|강동|천호|분당|판교)/;
    const hasForeignDistrictFocusInTitle =
      expandedRegions.length > 0 &&
      !titleRegionMatched &&
      (regionMatches === 0 || NON_MATCHED_SEOUL_SUBZONE_RE.test(itemTitleStr)) &&
      NON_MATCHED_SEOUL_SUBZONE_RE.test(`${itemTitleStr} ${String(item.summary ?? '').slice(0, 80)}`);
    if (hasForeignDistrictFocusInTitle) {
      score -= 34;
    }
    // 해외 미술품 경매(아트바젤·바스키아 등)처럼 한국 상업용 부동산과 무관한 라이프 기사는 대폭 감점해 가변 개수 모드에서 억지 충원 방지
    if (
      ch === 'culture_lifestyle' &&
      /(?:아트바젤|바스키아|마이애미비치|미술품\s*경매|작품\s*완판)/.test(text) &&
      !/(?:빌딩|상가|오피스|임대|서울|강남|성수|여의도)/.test(text)
    ) {
      score -= 26;
    }

    for (const dk of dealKeywords) {
      if (dk.length >= 2 && text.includes(dk)) {
        score += 8;
        break;
      }
    }

    // 최신성 가중치: 최근 7일 이내 기사는 우대하고 21일/180일 초과 노후 기사는 후순위 배치
    if (isBodylessNewsStub(item)) {
      score -= 35;
    }
    if (typeof item.publishedAt === 'string' && item.publishedAt.trim()) {
      const ageDays = (Date.now() - Date.parse(item.publishedAt)) / 86_400_000;
      if (Number.isFinite(ageDays)) {
        if (ageDays <= 7) score += 8;
        else if (ageDays > 180) score -= 48;
        else if (ageDays > 21) score -= 18;
      }
    }
    if (/202[0-4]년/.test(text) && !/202[56]년/.test(text)) {
      score -= 18;
    }

    // 서울·수도권 권역 브리핑에서 비수도권 지방 단독 기사(창원·청주·대구 동성로·부산 등)가 메인 슬롯을 잠식하지 않도록 강하게 감점
    const NON_CAPITAL_CITY_RE =
      /(?:전남|전북|광주|부산|대구|대전|울산|경남|경북|충남|충북|강원|제주|창원|김해|진주|양산|거제|포항|구미|경주|안동|청주|충주|천안|아산|전주|군산|익산|여수|순천|목포|춘천|원주|강릉|속초|세종|동성로|대백\s*본점|성안길|해운대|광안리|서면|수성구|둔산동|상무지구)/;
    const hasCapitalFocus =
      expandedRegions.length === 0 ||
      expandedRegions.some((rk) =>
        /서울|강남|서초|성수|왕십리|마포|홍대|합정|연남|종로|광화문|을지로|명동|중구|여의도|영등포|용산|송파|잠실|강동|분당|판교|경기/.test(
          rk,
        ),
      );
    if (
      hasCapitalFocus &&
      NON_CAPITAL_CITY_RE.test(item.title ?? '') &&
      !/(?:서울|수도권|강남|서초|성수|마포|여의도|종로|중구|용산|송파|강동|분당|판교|한국은행|국토부|OECD)/.test(item.title ?? '')
    ) {
      score -= 60;
    }

    // v7: 자체 공공데이터 오리지널 기사(R-ONE·ECOS·국토부) 최우선 우대 + KOGL-1 공공 1차 보도는 권역 일치 시에만 우대
    const matchesPreferredOrMacro =
      expandedRegions.length === 0 ||
      expandedRegions.some((rk) => rk.length >= 2 && text.includes(rk)) ||
      /(?:서울시\s*전체|서울\s*전역|전국|한국은행|국토부|국세청|OECD)/.test(text);
    if (item.licenseKind === 'public_stat_open') {
      score += 38;
    } else if (item.licenseKind === 'gov_notice_fact' && matchesPreferredOrMacro) {
      score += 18;
    }

    // v6 Fact-Atom 밀도 점수: publisher_link_only 기사 중 검증 수치·행정단계·범위 팩트가 전무한 빈 기사는 강하게 후순위화하고,
    // 검증 수치 2건 이상 보유한 데이터 기사는 우대한다.
    if (item.factAtoms && item.factAtoms.version === 1) {
      const mCnt = item.factAtoms.metrics.length;
      const hasStageOrScope = Boolean(item.factAtoms.legalStage) || item.factAtoms.scopeNotes.length > 0;
      if (mCnt === 0 && !hasStageOrScope) {
        score -= 38;
      } else if (mCnt >= 2) {
        score += 12;
      }
    }

    // 시장 전체 실거래·정책 기사 우대 / 단일 민간사 PR·주식 위주 상속 칼럼 후순위화
    const rawArticleText = `${item.title ?? ''} ${item.summary ?? ''}`;
    if (/(?:실거래가|통건물\s*거래|오피스(?:빌딩)?\s*거래액|노후\s*건물\s*\d+(?:\.\d+)?%)/.test(rawArticleText)) {
      score += 10;
    } else if (/특별건축구역/.test(rawArticleText) && matchesPreferredOrMacro) {
      score += 10;
    }
    if (/(?:PM\s*용역|프로젝트관리|보고서\s*발간|임차자문팀)/.test(rawArticleText) && !/(?:실거래가|거래액|공실률|특별건축구역)/.test(rawArticleText)) {
      score -= 10;
    }
    if (/(?:주식\s*시가|시가\s*넘는\s*상속세)/.test(item.title ?? '') && !/(?:빌딩|상가|부동산|근생|양도세)/.test(item.title ?? '')) {
      score -= 12;
    }

    // 독자 역할(건물주 vs 매수자) 정합 가중치: 건물주 호에 해외 기관펀드 성공담이 국내 공실·보유 기사를 밀어내지 않도록 보정
    const isOverseasOfficeOnly =
      /(?:미국\s*오피스|美\s*오피스|해외\s*오피스|유럽\s*오피스|해외\s*부동산)/.test(rawArticleText) &&
      !/(?:서울|강남|서초|성수|마포|여의도|종로|용산|송파|강동)/.test(rawArticleText);
    if (opts.audienceRole === 'owner') {
      if (isOverseasOfficeOnly) {
        score -= 32;
      } else if (/(?:리츠주|리츠\s*회생)/.test(rawArticleText)) {
        score -= 16;
      } else if (/(?:건물주|임대인|매매가|압구정|역삼|공실|임대료|임대가격지수|임차\s*수요|임대\s*인센티브|리모델링|신축|공사비|관리비|보유세|종부세|상속|증여)/.test(rawArticleText)) {
        score += 22;
      }
    }

    if (opts.toneStance === 'positive') {
      if (sentiment === 'bullish') score += 22;
      else if (sentiment === 'neutral') score += 2;
      if (/(?:회생절차|회생\s*신청|법정관리)/.test(rawArticleText)) score -= 22;
    } else if (opts.toneStance === 'negative') {
      if (sentiment === 'bearish') score += 34;
      else if (sentiment === 'neutral') score += 4;
      else if (sentiment === 'bullish' && /(?:IT\s*업무시설|신축|재건축|조건부\s*가결|용적률.*적용|착공)/.test(rawArticleText)) {
        score -= 16;
      }
    } else if (opts.toneStance === 'neutral') {
      if (sentiment === 'neutral') score += 8;
      else if (sentiment === 'bullish') score += 5;
      else score += 4;
    }

    return score;
  };

  const pushItem = (item: NewsPoolItem, isUserProvided = false) => {
    if (!isCreRelevantArticle({ title: item.title, summary: item.summary, topic: item.topic, url: item.url })) return;
    // v6: 서울·수도권 권역 호에서는 창원·부산 등 지방 단독 도시 기사를 풀 단계에서 즉시 제외한다.
    const isCapitalEdition =
      expandedRegions.length > 0 &&
      expandedRegions.some((rk) =>
        /서울|강남|서초|성수|왕십리|마포|홍대|합정|연남|종로|광화문|을지로|명동|중구|여의도|영등포|용산|송파|잠실|강동|분당|판교|경기/.test(
          rk,
        ),
      );
    if (
      isCapitalEdition &&
      /(?:전남|전북|광주|부산|대구|대전|울산|경남|경북|충남|충북|강원|제주|창원|김해|진주|양산|거제|포항|구미|경주|안동|청주|충주|천안|아산|전주|군산|익산|여수|순천|목포|춘천|원주|강릉|속초|세종|동성로|대백\s*본점|성안길|해운대|광안리|서면|수성구|둔산동|상무지구)/.test(
        String(item.title ?? ''),
      ) &&
      !/(?:서울|수도권|강남|서초|성수|마포|여의도|종로|중구|용산|송파|강동|분당|판교|한국은행|국토부|OECD)/.test(
        String(item.title ?? ''),
      )
    ) {
      return;
    }
    const isCurated = Boolean(item.isCuratedFallback || /^curated-/i.test(String(item.id ?? '')));
    if (isCurated && opts.allowCuratedFill !== true) return;
    // v7 Editor-in-Chief Newsworthiness Gate: 100억~400억 빌딩 매수·보유 의사결정 가치가 없는 저신호 기사(가챠숍·소액 뷰티·기명 칼럼) 차단
    if (!isCurated && opts.allowVariableCount) {
      const nw = evaluateCreNewsworthiness(item, {
        preferredRegions: opts.preferredRegions,
        audienceRole: opts.audienceRole,
        cadence: opts.cadence,
        referenceNowMs: opts.referenceNowMs,
      });
      if (!nw.passed) return;
    }
    // v6 저작권 방화벽 팩트 하한선: publisher_link_only 기사 중 실질 CRE 수치(금액·비율·면적·층수·건수·배율),
    // 행정단계(수정가결·본PF 등), 범위 팩트가 전무한 빈 기사는 LLM이 일반론("성수동에는 건물이 있습니다")을
    // 쓰게 만들므로 발행 풀에서 즉시 제외한다.
    if (
      !isCurated &&
      item.licenseKind === 'publisher_link_only' &&
      item.factAtoms &&
      item.factAtoms.version === 1
    ) {
      const hasSubstantiveMetric = item.factAtoms.metrics.some((m) =>
        /(?:조|억|만\s*원|%포인트|%p|%|bp|㎡|평|층|가구|건|배|개국)/.test(m.unit),
      );
      const hasAnyFact =
        hasSubstantiveMetric ||
        Boolean(item.factAtoms.legalStage) ||
        item.factAtoms.scopeNotes.length > 0;
      if (!hasAnyFact) return;
    }
    if (
      opts.enforceLiveFreshness &&
      !isCurated &&
      !isArticleFreshForCadence(
        item.publishedAt,
        (opts.cadence ?? 'monthly') as MagazineCadenceKind,
        opts.referenceNowMs ?? Date.now(),
      )
    ) {
      return;
    }
    const title = formatSingleLineTitle(item.title, 80);
    if (!title) return;
    const key = String(item.id ?? title).trim();
    const normTitle = title.replace(/\s+/g, '');
    if (seenKey.has(key) || seenKey.has(normTitle)) return;
    seenKey.add(key);
    seenKey.add(normTitle);
    const resolvedChannel = resolveNewsChannel(item);
    // Policy 3-A: 일간호에서는 문화·라이프 채널 기사를 풀 단계에서 제외해 타 채널 버킷 혼입을 차단한다.
    if (opts.cadence === 'daily' && resolvedChannel === 'culture_lifestyle') return;
    const sentiment = inferCreArticleSentiment(item);
    const score = computeScore(item, resolvedChannel, sentiment, isUserProvided);
    const isMustCarry = detectMustCarryArticle({ ...item, channel: resolvedChannel });
    pool.push({
      item: { ...item, sentiment, mustCarry: isMustCarry, isCuratedFallback: isCurated },
      score,
      channel: resolvedChannel,
      sentiment,
    });
  };

  if (preferredIdSet.size > 0) {
    const byId = new Map(articles.map((a) => [String(a.id ?? a.title).trim(), a]));
    for (const pid of preferredIdSet) {
      const found = byId.get(pid);
      if (found) pushItem(found, true);
    }
  }

  for (const a of articles) {
    pushItem(a, true);
  }
  if (opts.allowCuratedFill === true) {
    for (const c of CURATED_CHANNEL_POOL) {
      pushItem(c, false);
    }
  }

  // 점수 내림차순 정렬
  pool.sort((a, b) => b.score - a.score);
  const scoreById = new Map<string, number>();
  for (const entry of pool) {
    scoreById.set(String(entry.item.id ?? entry.item.title), entry.score);
  }
  const minVariableCount = opts.cadence === 'daily' ? 2 : 3;
  const minPublishableScore =
    opts.minPublishableScore ?? (opts.allowVariableCount ? 22 : Number.NEGATIVE_INFINITY);
  const isEligibleForSlot = (cand: NewsPoolItem, currentCount: number): boolean => {
    if (!opts.allowVariableCount) return true;
    if (currentCount < minVariableCount) return true;
    const sc = scoreById.get(String(cand.id ?? cand.title)) ?? 0;
    return sc >= minPublishableScore;
  };

  // 2. 선호 채널 우선 버킷 구성
  const baseFallbackChannels: readonly SpecificNewsChannelId[] =
    opts.cadence === 'daily'
      ? ['real_estate', 'economy_finance', 'commercial_trend', 'tax_wealth']
      : [
          'real_estate',
          'economy_finance',
          'commercial_trend',
          'tax_wealth',
          'culture_lifestyle',
        ];
  const allChannels: SpecificNewsChannelId[] = [
    ...activeChannels,
    ...baseFallbackChannels.filter((ch) => !preferredChannelSet.has(ch)),
  ];

  const buckets = new Map<SpecificNewsChannelId, NewsPoolItem[]>();
  for (const ch of allChannels) buckets.set(ch, []);
  for (const entry of pool) {
    const list = buckets.get(entry.channel) ?? buckets.get('real_estate')!;
    list.push(entry.item);
  }

  const totalPreferredCandidates = activeChannels.reduce(
    (acc, ch) => acc + (buckets.get(ch)?.length ?? 0),
    0,
  );

  const clusters: Array<{
    primary: NewsPoolItem;
    related: NewsPoolItem[];
    channel: SpecificNewsChannelId;
  }> = [];
  const usedIds = new Set<string>();

  const hasSharedPropertyPlot = (a: NewsPoolItem, b: NewsPoolItem): boolean => {
    const textA = `${a.title ?? ''} ${a.summary ?? ''}`;
    const textB = `${b.title ?? ''} ${b.summary ?? ''}`;
    const areasA = new Set(textA.match(/\d{3,4}(?:\.\d+)?\s*(?:평|㎡|제곱미터)/g) ?? []);
    const areasB = new Set(textB.match(/\d{3,4}(?:\.\d+)?\s*(?:평|㎡|제곱미터)/g) ?? []);
    let areaOverlap = false;
    for (const tok of areasA) {
      if (areasB.has(tok)) {
        areaOverlap = true;
        break;
      }
    }
    if (!areaOverlap) return false;
    const isListingPlot = /매물|부지|개발|추진|빌딩/.test(textA) && /매물|부지|개발|추진|빌딩/.test(textB);
    return isListingPlot;
  };

  const isAlreadyCoveredEvent = (candidateTitle: string, candidateSummary?: string | null): boolean =>
    clusters.some(
      (c) =>
        areArticlesSameEvent(c.primary.title, candidateTitle) ||
        hasSharedPropertyPlot(c.primary, { title: candidateTitle, summary: candidateSummary ?? '' } as NewsPoolItem),
    );

  // 동일 사건(제목 핵심 토큰 유사) 복수 언론사 기사를 1개 클러스터로 병합하고 출처에 묶는다
  const collectSameEventArticles = (primary: NewsPoolItem, related: NewsPoolItem[]) => {
    for (const entry of pool) {
      const cand = entry.item;
      const key = String(cand.id ?? cand.title);
      if (usedIds.has(key)) continue;
      if (areArticlesSameEvent(primary.title, cand.title)) {
        usedIds.add(key);
        if (related.length < 3) {
          related.push(cand);
        }
      }
    }
  };

  // 2-0. 필수 소식(기준금리·확정 대출/세법 규제)은 라운드로빈 이전에 우선 선점하되 채널 다양성 + 리서치사 브랜드 중복을 방지한다
  const extractAgencyBrands = (item: NewsPoolItem): string[] => {
    const raw = `${item.title ?? ''} ${item.summary ?? ''} ${item.source ?? ''}`;
    const matches = Array.from(
      raw.matchAll(/(쿠시먼|무신사|CBRE|JLL|세빌스|컬리어스|젠스타메이트|알스퀘어)/gi),
    );
    return Array.from(new Set(matches.map((m) => m[1].toUpperCase())));
  };
  const usedChannels = new Set<SpecificNewsChannelId>();
  const usedAgencyBrands = new Set<string>();
  const recordAgencyBrand = (item: NewsPoolItem) => {
    for (const b of extractAgencyBrands(item)) {
      usedAgencyBrands.add(b);
    }
  };
  const hasUsedBrandOverlap = (item: NewsPoolItem): boolean =>
    extractAgencyBrands(item).some((b) => usedAgencyBrands.has(b));
  const pickUnbrandedFirst = (items: NewsPoolItem[]): NewsPoolItem | undefined => {
    if (items.length === 0) return undefined;
    const distinctBrand = items.find((x) => !hasUsedBrandOverlap(x));
    return distinctBrand ?? items[0];
  };
  const maxMustCarry = activeChannels.length >= targetCount || targetCount <= 3 ? 1 : Math.min(2, targetCount);
  for (const entry of pool) {
    if (clusters.length >= maxMustCarry) break;
    if (!detectMustCarryArticle({ ...entry.item, channel: entry.channel })) continue;
    if (usedChannels.has(entry.channel)) continue;
    if (hasUsedBrandOverlap(entry.item)) continue;
    const key = String(entry.item.id ?? entry.item.title);
    if (usedIds.has(key) || isAlreadyCoveredEvent(entry.item.title, entry.item.summary)) continue;
    usedIds.add(key);
    usedChannels.add(entry.channel);
    recordAgencyBrand(entry.item);
    const related: NewsPoolItem[] = [];
    collectSameEventArticles(entry.item, related);
    clusters.push({ primary: entry.item, related, channel: entry.channel });
  }

  const FOREIGN_SUBZONE_RE =
    /(?:북촌|서촌|종로|을지로|명동|광화문|경희궁길|삼청동|인사동|신당동|여의도|영등포|성수|마포|홍대|연남|서교|합정|강남|서초|송파|잠실|용산|한남|이태원|강동|천호|분당|판교)/;
  const isCultureRelevant = (item: NewsPoolItem, ch: SpecificNewsChannelId): boolean => {
    if (!opts.allowVariableCount) return true;
    const hay = `${item.title ?? ''} ${item.summary ?? ''}`;
    if (ch === 'culture_lifestyle') {
      if (!/건축|공간|주택|골목|빌딩|사옥|리모델링|서울|도심|박물관|미술관/.test(hay)) return false;
      if (expandedRegions.length > 0) {
        const matchesLocal = expandedRegions.some((rk) => rk.length >= 2 && hay.includes(rk));
        if (!matchesLocal) return false;
      }
      return true;
    }
    if (ch === 'commercial_trend' && expandedRegions.length > 0) {
      const titleStr = String(item.title ?? '');
      const titleMatchesLocal = expandedRegions.some((rk) => rk.length >= 2 && titleStr.includes(rk));
      if (!titleMatchesLocal && FOREIGN_SUBZONE_RE.test(titleStr)) {
        return false;
      }
    }
    // Policy 3-B (v6): 타 권역 지명이 제목에 명시된 기사는 최소 건수 확보 이후 한 호당 최대 1건으로 제한
    if (opts.allowVariableCount && expandedRegions.length > 0) {
      const isForeignTitled = (it: NewsPoolItem): boolean => {
        const t = String(it.title ?? '');
        if (!FOREIGN_SUBZONE_RE.test(t)) return false;
        return !expandedRegions.some((rk) => rk.length >= 2 && t.includes(rk));
      };
      if (isForeignTitled(item)) {
        const foreignCount = clusters.filter((c) => isForeignTitled(c.primary)).length;
        if (foreignCount >= 1 && clusters.length >= minVariableCount) {
          return false;
        }
      }
    }
    return true;
  };

  // 라운드로빈으로 선호 채널에서 나머지 이슈를 채운다 (pass 0에서는 이미 채운 채널·동일 자문사 브랜드 건너뛰기)
  let pass = 0;
  while (clusters.length < targetCount && pass < targetCount) {
    let addedInPass = false;
    for (const ch of activeChannels) {
      if (clusters.length >= targetCount) break;
      if ((pass === 0 || opts.allowVariableCount) && usedChannels.has(ch)) continue;
      const list = (buckets.get(ch) ?? []).filter(
        (x) =>
          !usedIds.has(String(x.id ?? x.title)) &&
          !isAlreadyCoveredEvent(x.title, x.summary) &&
          isEligibleForSlot(x, clusters.length) &&
          isCultureRelevant(x, ch),
      );
      if (list.length === 0) continue;
      if (opts.allowVariableCount && pass > 0 && clusters.length >= minVariableCount) {
        continue;
      }

      const primary = pickUnbrandedFirst(list)!;
      usedIds.add(String(primary.id ?? primary.title));
      usedChannels.add(ch);
      recordAgencyBrand(primary);

      const related: NewsPoolItem[] = [];
      // 1카드 = 1단일 핵심 뉴스 이벤트 원칙: 동일 사건 중복 보도(areArticlesSameEvent)만 병합하고
      // 서로 다른 사건의 기사를 단지 같은 광역 topic이라는 이유로 뒤섞지 않는다.
      collectSameEventArticles(primary, related);

      clusters.push({ primary, related, channel: ch });
      addedInPass = true;
    }
    if (!addedInPass) {
      if (pass === 0 && clusters.length < targetCount) {
        pass += 1;
        continue;
      }
      break;
    }
    pass += 1;
  }

  // 선호 채널만으로 targetCount가 안 채워졌을 경우 미사용 채널·미사용 자문사 브랜드를 우선 채운 뒤 점수순 보충
  for (const preferDistinctBrand of [true, false]) {
    for (const entry of pool) {
      if (clusters.length >= targetCount) break;
      if (usedChannels.has(entry.channel)) continue;
      if (!isEligibleForSlot(entry.item, clusters.length)) continue;
      if (!isCultureRelevant(entry.item, entry.channel)) continue;
      if (preferDistinctBrand && hasUsedBrandOverlap(entry.item)) continue;
      const key = String(entry.item.id ?? entry.item.title);
      if (usedIds.has(key) || isAlreadyCoveredEvent(entry.item.title, entry.item.summary)) continue;
      usedIds.add(key);
      usedChannels.add(entry.channel);
      recordAgencyBrand(entry.item);
      const related: NewsPoolItem[] = [];
      collectSameEventArticles(entry.item, related);
      clusters.push({ primary: entry.item, related, channel: entry.channel });
    }
  }
  for (const preferDistinctBrand of [true, false]) {
    for (const entry of pool) {
      if (clusters.length >= targetCount) break;
      if (opts.allowVariableCount && clusters.length >= minVariableCount) break;
      if (opts.allowVariableCount && usedChannels.has(entry.channel)) continue;
      if (!isCultureRelevant(entry.item, entry.channel)) continue;
      if (preferDistinctBrand && hasUsedBrandOverlap(entry.item)) continue;
      const key = String(entry.item.id ?? entry.item.title);
      if (usedIds.has(key) || isAlreadyCoveredEvent(entry.item.title, entry.item.summary)) continue;
      usedIds.add(key);
      usedChannels.add(entry.channel);
      recordAgencyBrand(entry.item);
      const related: NewsPoolItem[] = [];
      collectSameEventArticles(entry.item, related);
      clusters.push({ primary: entry.item, related, channel: entry.channel });
    }
  }

  // 거래 온도(positive/negative) 설정 시 비필수 슬롯에서 1번 카드가 목표 온도와 부합하도록 정렬
  if (opts.toneStance === 'negative') {
    const rank = (s: 'bullish' | 'neutral' | 'bearish') =>
      s === 'bearish' ? 0 : s === 'neutral' ? 1 : 2;
    clusters.sort(
      (a, b) =>
        rank(inferCreArticleSentiment(a.primary)) -
        rank(inferCreArticleSentiment(b.primary)),
    );
  } else if (opts.toneStance === 'positive') {
    const rank = (s: 'bullish' | 'neutral' | 'bearish') =>
      s === 'bullish' ? 0 : s === 'neutral' ? 1 : 2;
    clusters.sort(
      (a, b) =>
        rank(inferCreArticleSentiment(a.primary)) -
        rank(inferCreArticleSentiment(b.primary)),
    );
  }

  // M4.2 V-54: 필수 소식(기준금리·확정 대출/세법 규제)은 어떤 톤에서도 1번 또는 2번 슬롯에 유지.
  // 단, 구독자 설정 권역에 직결되는 real_estate 기사가 있으면 1번(표지 헤드라인) 슬롯을 우선 배정하고
  // 필수 거시/금리 소식은 바로 뒤 2번 슬롯에 배치해 권역 정합성과 필수 소식 보존을 동시에 달성한다.
  const isMustCarryCluster = (c: { primary: NewsPoolItem; channel: SpecificNewsChannelId }): boolean =>
    detectMustCarryArticle({ ...c.primary, channel: c.channel });
  const isLocalRealEstateLead = (c: { primary: NewsPoolItem; channel: SpecificNewsChannelId }): boolean => {
    if (expandedRegions.length === 0) return false;
    const isReOrPublicCommercial =
      c.channel === 'real_estate' ||
      (c.channel === 'commercial_trend' && c.primary.licenseKind === 'public_stat_open');
    if (!isReOrPublicCommercial) return false;
    const hay = `${c.primary.title ?? ''} ${c.primary.summary ?? ''}`;
    return expandedRegions.some((rk) => rk.length >= 2 && hay.includes(rk));
  };
  const mustCarryClusters = clusters.filter(isMustCarryCluster);
  const nonMustCarryClusters = clusters.filter((c) => !isMustCarryCluster(c));
  let orderedClusters = [...mustCarryClusters.slice(0, 2), ...nonMustCarryClusters, ...mustCarryClusters.slice(2)];
  const localReIdx = orderedClusters.findIndex(isLocalRealEstateLead);
  if (
    localReIdx > 0 &&
    !isLocalRealEstateLead(orderedClusters[0]) &&
    !(opts.toneStance === 'negative' && inferCreArticleSentiment(orderedClusters[localReIdx].primary) === 'bullish')
  ) {
    const [localLead] = orderedClusters.splice(localReIdx, 1);
    orderedClusters = [localLead, ...orderedClusters];
  }

  // M4.2 V-53: 반대 신호가 후보에 있으면 마지막 슬롯(필수 소식 및 단일 선호 채널 보호)에 최소 1개 보존
  if (
    orderedClusters.length >= Math.min(3, targetCount) &&
    (opts.toneStance === 'positive' || opts.toneStance === 'negative')
  ) {
    const oppositeSent = opts.toneStance === 'positive' ? 'bearish' : 'bullish';
    const topSliced = orderedClusters.slice(0, targetCount);
    const hasCounter = topSliced.some((c) => inferCreArticleSentiment(c.primary) === oppositeSent);
    if (!hasCounter) {
      const channelCounts = new Map<SpecificNewsChannelId, number>();
      for (const c of topSliced) {
        channelCounts.set(c.channel, (channelCounts.get(c.channel) ?? 0) + 1);
      }
      const hasUnmatchedForeignSubzone = (candItem: NewsPoolItem): boolean => {
        if (expandedRegions.length === 0) return false;
        const titleStr = String(candItem.title ?? '');
        if (expandedRegions.some((rk) => rk.length >= 2 && titleStr.includes(rk))) return false;
        return /(?:북촌|서촌|종로|을지로|명동|광화문|여의도|영등포|성수|마포|홍대|연남|서교|합정|강남|서초|송파|잠실|용산|한남|이태원|강동|천호|분당|판교)/.test(
          titleStr,
        );
      };
      const counterCandidates = [
        ...orderedClusters.slice(targetCount),
        ...pool
          .filter((p) => p.sentiment === oppositeSent && !usedIds.has(String(p.item.id ?? p.item.title)))
          .map((p) => ({ primary: p.item, related: [] as NewsPoolItem[], channel: p.channel })),
      ].filter((c) => {
        if (inferCreArticleSentiment(c.primary) !== oppositeSent) return false;
        if (hasUnmatchedForeignSubzone(c.primary)) return false;
        if (opts.allowVariableCount) {
          const sc = scoreById.get(String(c.primary.id ?? c.primary.title)) ?? 0;
          if (sc < Math.max(24, minPublishableScore)) return false;
        }
        return true;
      });

      if (counterCandidates.length > 0 && topSliced.length >= 2) {
        let replaceIdx = -1;
        for (let i = topSliced.length - 1; i >= 0; i--) {
          if (isMustCarryCluster(orderedClusters[i])) continue;
          const chCount = channelCounts.get(orderedClusters[i].channel) ?? 0;
          if (chCount >= 2) {
            replaceIdx = i;
            break;
          }
        }
        if (replaceIdx < 0) {
          for (let i = topSliced.length - 1; i >= 0; i--) {
            if (!isMustCarryCluster(orderedClusters[i]) && orderedClusters[i].primary.licenseKind !== 'public_stat_open') {
              replaceIdx = i;
              break;
            }
          }
        }
        if (replaceIdx >= 0) {
          const targetCh = orderedClusters[replaceIdx].channel;
          const usedExceptReplaced = new Set(
            topSliced.filter((_, idx) => idx !== replaceIdx).map((c) => c.channel),
          );
          const sameChannelCounter = counterCandidates.find((c) => c.channel === targetCh);
          const nonDupCounter = counterCandidates.find(
            (c) => preferredChannelSet.has(c.channel) && !usedExceptReplaced.has(c.channel),
          ) ?? counterCandidates.find((c) => !usedExceptReplaced.has(c.channel));
          const replacement = sameChannelCounter ?? nonDupCounter;
          if (replacement) {
            orderedClusters[replaceIdx] = replacement;
          }
        }
      }
    }
  }

  // v5 Local Region Floor: 설정 권역(preferredRegions)이 있고 풀에 해당 권역 기사가 존재함에도
  // 거시/부정 온도 정렬로 0건이 된 경우(예: W2 마포·성동 부정 호), 설정 권역 기사 최소 1건을 확보해
  // '서울 공통 시황' 폴백을 방지하고 추천 매물 권역과 시황을 연결한다.
  if (expandedRegions.length > 0 && orderedClusters.length > 0) {
    const matchesLocalRegion = (item: NewsPoolItem): boolean => {
      const hay = `${item.title ?? ''} ${item.summary ?? ''}`;
      return expandedRegions.some((rk) => rk.length >= 2 && hay.includes(rk));
    };
    const currentTop = orderedClusters.slice(0, targetCount);
    const hasLocalInTop = currentTop.some((c) => matchesLocalRegion(c.primary));
    if (!hasLocalInTop) {
      const currentTopIds = new Set(currentTop.map((c) => String(c.primary.id ?? c.primary.title)));
      const localPoolCands = [
        ...orderedClusters.slice(targetCount),
        ...pool
          .filter((p) => !currentTopIds.has(String(p.item.id ?? p.item.title)))
          .map((p) => ({ primary: p.item, related: [] as NewsPoolItem[], channel: p.channel })),
      ]
        .filter((c) => {
          if (!matchesLocalRegion(c.primary)) return false;
          if (!isCultureRelevant(c.primary, c.channel)) return false;
          if (currentTop.some((t) => areArticlesSameEvent(t.primary.title, c.primary.title))) return false;
          return true;
        })
        .sort(
          (a, b) =>
            (scoreById.get(String(b.primary.id ?? b.primary.title)) ?? 0) -
            (scoreById.get(String(a.primary.id ?? a.primary.title)) ?? 0),
        );

      if (localPoolCands.length > 0) {
        const usedTopChannels = new Set(currentTop.map((c) => c.channel));
        const unusedChannelLocal =
          localPoolCands.find((c) => preferredChannelSet.has(c.channel) && !usedTopChannels.has(c.channel)) ??
          localPoolCands.find((c) => !usedTopChannels.has(c.channel));

        if (currentTop.length < targetCount && unusedChannelLocal) {
          orderedClusters = [...currentTop, unusedChannelLocal];
        } else {
          let replaceIdx = -1;
          for (let i = currentTop.length - 1; i >= 0; i--) {
            if (!isMustCarryCluster(currentTop[i])) {
              replaceIdx = i;
              break;
            }
          }
          if (replaceIdx >= 0) {
            const targetCh = currentTop[replaceIdx].channel;
            const usedExceptReplaced = new Set(
              currentTop.filter((_, idx) => idx !== replaceIdx).map((c) => c.channel),
            );
            const chosenLocal =
              localPoolCands.find((c) => c.channel === targetCh) ??
              localPoolCands.find((c) => preferredChannelSet.has(c.channel) && !usedExceptReplaced.has(c.channel)) ??
              localPoolCands.find((c) => !usedExceptReplaced.has(c.channel));
            if (chosenLocal) {
              orderedClusters[replaceIdx] = chosenLocal;
            }
          }
        }
      }
    }
  }

  // v8 R4 Symmetric Multi-Region Balance: 복수 권역(예: 여의도+송파, 성수+강남) 구독 시
  // 한 권역이 2슬롯 이상 독점하고 다른 핵심 권역이 0건으로 누락된 경우, 중복 슬롯을 누락 권역의 최우선 기사로 교체한다.
  if ((opts.preferredRegions ?? []).length >= 2 && orderedClusters.length >= 2) {
    const primaryRegionKws = expandRegionKeywords([opts.preferredRegions![0]]);
    const secondaryRegionKws = expandRegionKeywords([opts.preferredRegions![1]]);
    const matchesKws = (item: NewsPoolItem, kws: readonly string[]): boolean => {
      const hay = `${item.title ?? ''} ${item.summary ?? ''}`;
      return kws.some((rk) => rk.length >= 2 && hay.includes(rk));
    };
    const balanceMissingRegion = (
      dominantKws: readonly string[],
      missingKws: readonly string[],
    ) => {
      const currentTop = orderedClusters.slice(0, targetCount);
      const dominantIdxList = currentTop
        .map((c, idx) => (matchesKws(c.primary, dominantKws) ? idx : -1))
        .filter((idx) => idx >= 0);
      const hasMissingInTop = currentTop.some((c) => matchesKws(c.primary, missingKws));
      if (dominantIdxList.length < 2 || hasMissingInTop) return;
      const currentTopIds = new Set(currentTop.map((c) => String(c.primary.id ?? c.primary.title)));
      const candidatePool = [
        ...orderedClusters.slice(targetCount),
        ...pool
          .filter((p) => !currentTopIds.has(String(p.item.id ?? p.item.title)))
          .map((p) => ({ primary: p.item, related: [] as NewsPoolItem[], channel: p.channel })),
      ];
      for (let d = dominantIdxList.length - 1; d >= 0; d -= 1) {
        const replaceIdx = dominantIdxList[d];
        if (isMustCarryCluster(currentTop[replaceIdx])) continue;
        const targetCh = currentTop[replaceIdx].channel;
        const cands = candidatePool
          .filter(
            (c) =>
              c.channel === targetCh &&
              matchesKws(c.primary, missingKws) &&
              isCultureRelevant(c.primary, c.channel) &&
              !currentTop.some((t) => areArticlesSameEvent(t.primary.title, c.primary.title)),
          )
          .sort(
            (a, b) =>
              (scoreById.get(String(b.primary.id ?? b.primary.title)) ?? 0) -
              (scoreById.get(String(a.primary.id ?? a.primary.title)) ?? 0),
          );
        if (cands.length > 0) {
          orderedClusters[replaceIdx] = cands[0];
          break;
        }
      }
    };
    balanceMissingRegion(primaryRegionKws, secondaryRegionKws);
    balanceMissingRegion(secondaryRegionKws, primaryRegionKws);
  }

  // v8 R4 Commercial-Priority Lead Ordering: 상업용 빌딩 매거진 1번 카드에 아파트·공동주택 정비안이 올라온 경우,
  // 같은 호의 상업용 공실·오피스·상가 핵심 이슈를 1번으로 승격하고 아파트 안건은 후순위로 배치한다.
  if (orderedClusters.length >= 2) {
    const topSlice = orderedClusters.slice(0, targetCount);
    const firstTitleOnly = `${topSlice[0].primary.title ?? ''}`;
    const isAptOnlyLead =
      /아파트|재건축|정비계획|공동주택/.test(firstTitleOnly) &&
      !/오피스|상가|지식산업센터|업무시설|꼬마빌딩|빌딩|근린생활/.test(firstTitleOnly);
    if (isAptOnlyLead) {
      const commercialIdx = topSlice.findIndex((c, idx) => {
        if (idx === 0) return false;
        const h = `${c.primary.title ?? ''} ${c.primary.summary ?? ''}`;
        return /공실률|중대형\s*상가|오피스|빌딩/.test(h);
      });
      if (commercialIdx > 0) {
        const leadApt = orderedClusters[0];
        const promotedCommercial = orderedClusters[commercialIdx];
        orderedClusters[0] = promotedCommercial;
        orderedClusters[commercialIdx] = leadApt;
      }
    }
  }

  // 3. 각 클러스터를 저널리즘 2단 헤드라인 + 1줄 부제 + 핵심 팩트 불릿 + 호환 브리프 + 포스트잇 5톤으로 변환
  return orderedClusters.slice(0, targetCount).map((cluster, idx) => {
    const { primary, related, channel } = cluster;
    const isCurated = Boolean(primary.isCuratedFallback || /^curated-/i.test(String(primary.id ?? '')));
    const memoTone = CHANNEL_FIXED_TONE[channel] ?? POST_IT_TONES[idx % POST_IT_TONES.length];
    const title =
      formatAxiosCardTitle(primary.cardTitle || primary.title) ||
      `핵심 상업용 부동산 이슈 #${idx + 1}`;
    const rawPrimaryBriefSource = opts.editorFullBrief
      ? isCurated && primary.summary && primary.cardBrief
        ? `${primary.summary.trim()} ${primary.cardBrief.trim()}`
        : primary.summary || primary.cardBrief
      : primary.cardBrief || primary.summary;
    const brief = opts.editorFullBrief
      ? preserveOrFormatAxiosBrief(rawPrimaryBriefSource, {
          secondarySummary: related[0]?.summary || related[0]?.cardBrief,
          title,
          channel,
        })
      : formatAxiosTwoLineBrief(rawPrimaryBriefSource, {
          secondarySummary: related[0]?.cardBrief || related[0]?.summary,
          title,
          channel,
        });
    const rawExplicitSubtitle = (primary as { cardSubtitle?: string }).cardSubtitle;
    const subtitle = rawExplicitSubtitle
      ? formatAxiosIssueSubtitle(rawExplicitSubtitle, title, AXIOS_SUBTITLE_MAX_CHARS, brief)
      : '';
    const bullets = formatAxiosIssueBullets(primary.summary || primary.cardBrief, {
      secondarySummary: related[0]?.summary,
      title,
      maxBullets: 3,
    });

    const rawSources = [
      ...(isCurated ? ['참고 예시'] : []),
      ...(isCurated
        ? []
        : [
            primary.source,
            ...(Array.isArray(primary.clusterSources) ? primary.clusterSources.map((cs) => cs.source) : []),
            ...related.map((r) => r.source),
          ].map((s) => {
            const cleaned = typeof s === 'string' ? s.trim() : '';
            if (!cleaned || /네이버뉴스/i.test(cleaned)) {
              return inferPublisherFromUrl(primary.url);
            }
            if (/^https?:\/\//i.test(cleaned)) {
              return inferPublisherFromUrl(cleaned) || inferPublisherFromUrl(primary.url);
            }
            if (/^Hankyung\s*RE$/i.test(cleaned)) return '한국경제 부동산';
            if (/^Hankyung$/i.test(cleaned)) return '한국경제';
            if (/^Maeil\s*Business/i.test(cleaned)) return '매일경제';
            return cleaned;
          })),
    ].filter(Boolean);
    const uniqueSources = Array.from(new Set(rawSources)).slice(0, 3);
    if (uniqueSources.length === 0) {
      const fallbackPub = inferPublisherFromUrl(primary.url);
      uniqueSources.push(fallbackPub || '경제·업계 보도');
    }

    const sentiment = inferCreArticleSentiment(primary);
    const publishedIso =
      typeof primary.publishedAt === 'string' && primary.publishedAt.trim()
        ? primary.publishedAt.trim()
        : undefined;
    const publishedAtYmd =
      publishedIso && /^\d{4}-\d{2}-\d{2}/.test(publishedIso) ? publishedIso.slice(0, 10) : undefined;

    return {
      id: String(primary.id ?? `issue-${idx + 1}`),
      title,
      ...(subtitle ? { subtitle } : {}),
      ...(bullets.length > 0 ? { bullets } : {}),
      brief,
      memoTone,
      channel,
      topic: primary.topic || channel,
      sentiment,
      sources: uniqueSources,
      ...(detectMustCarryArticle({ ...primary, channel }) ? { mustCarry: true } : {}),
      ...(typeof primary.url === 'string' && /^https?:\/\//i.test(primary.url.trim())
        ? { url: primary.url.trim() }
        : {}),
      ...(publishedIso ? { publishedAt: publishedIso } : {}),
      ...(publishedAtYmd ? { publishedAtYmd } : {}),
      ...(isCurated ? { isCuratedFallback: true } : {}),
      ...(isMustCarryCluster(cluster) ? { mustCarry: true } : {}),
      articleCount: Math.max(
        1 + related.length,
        primary.coverageCount ?? 1,
        Array.isArray(primary.clusterSources) ? primary.clusterSources.length : 1,
      ),
    };
  });
}

/**
 * 저장된 에디션 데이터(unitIssues 또는 레거시 topNews/news_curation)에서
 * 독자 뷰어 및 에디터가 사용할 AXIOS 포스트잇 단위 이슈 목록(최대 5건)을 추출한다.
 */
export function resolveUnitIssuesFromData(
  data: Record<string, unknown>,
  opts: { max?: number; fallbackFromTopNews?: boolean } = {},
): AxiosUnitIssue[] {
  const max = opts.max ?? ISSUE_CARD_COUNT;
  const fallbackFromTopNews = opts.fallbackFromTopNews ?? true;

  if (Array.isArray(data.unitIssues) && data.unitIssues.length > 0) {
    const valid: AxiosUnitIssue[] = [];
    for (let i = 0; i < data.unitIssues.length && valid.length < max; i++) {
      const raw = data.unitIssues[i];
      if (!raw || typeof raw !== 'object') continue;
      const r = raw as Record<string, unknown>;
      const rawV115 =
        r.v115 && typeof r.v115 === 'object' && !Array.isArray(r.v115)
          ? (r.v115 as AxiosUnitIssue['v115'])
          : undefined;
      const hasV115 = Boolean(rawV115 && typeof rawV115.zoneABody === 'string');
      const rawTitleStr = typeof r.title === 'string' ? r.title.replace(/[\r\n]+/g, ' ').trim() : '';
      const title = hasV115 ? rawTitleStr || formatAxiosCardTitle(r.title) : formatAxiosCardTitle(r.title);
      if (!title) continue;
      const effectiveSummaryForCheck = hasV115
        ? `${rawV115?.zoneABody ?? ''} ${rawV115?.zoneBPoint ?? ''}`.trim()
        : typeof r.brief === 'string'
          ? r.brief
          : '';
      if (!hasV115 && !isCreRelevantArticle({ title, summary: effectiveSummaryForCheck })) {
        continue;
      }
      const channel = resolveNewsChannel({
        title,
        summary: effectiveSummaryForCheck,
        topic: typeof r.topic === 'string' ? r.topic : '',
        channel: typeof r.channel === 'string' ? r.channel : '',
      });
      const brief = hasV115
        ? (typeof r.brief === 'string' && r.brief.trim()
            ? r.brief.trim()
            : `${rawV115?.zoneABody ?? ''} ${rawV115?.zoneBPoint ?? ''}`.trim())
        : preserveOrFormatAxiosBrief(r.brief ?? r.summary, { title, channel });
      const subtitle = hasV115
        ? typeof r.subtitle === 'string' && r.subtitle.trim()
          ? r.subtitle.trim()
          : undefined
        : typeof r.subtitle === 'string' && r.subtitle.trim()
          ? formatAxiosIssueSubtitle(r.subtitle, title, AXIOS_SUBTITLE_MAX_CHARS, brief)
          : undefined;
      const toneRaw = typeof r.memoTone === 'string' ? r.memoTone : '';
      const memoTone: PostItTone = (POST_IT_TONES as readonly string[]).includes(toneRaw)
        ? (toneRaw as PostItTone)
        : POST_IT_TONES[valid.length % POST_IT_TONES.length];
      const sentiment =
        r.sentiment === 'bullish' || r.sentiment === 'bearish' ? r.sentiment : 'neutral';
      const sources = Array.isArray(r.sources)
        ? r.sources.filter((s): s is string => typeof s === 'string' && s.trim().length > 0)
        : typeof r.source === 'string' && r.source.trim()
          ? [r.source.trim()]
          : [];
      const publishedAt =
        typeof r.publishedAt === 'string' && r.publishedAt.trim() ? r.publishedAt.trim() : undefined;
      const publishedAtYmd =
        typeof r.publishedAtYmd === 'string' && r.publishedAtYmd.trim()
          ? r.publishedAtYmd.trim()
          : undefined;

      valid.push({
        id: typeof r.id === 'string' && r.id.trim() ? r.id.trim() : `issue-${valid.length + 1}`,
        ...(typeof r.eventClusterId === 'string' && r.eventClusterId.trim()
          ? { eventClusterId: r.eventClusterId.trim() }
          : {}),
        title,
        ...(subtitle ? { subtitle } : {}),
        brief,
        ...(typeof r.canonicalBody === 'string' && r.canonicalBody.trim()
          ? { canonicalBody: r.canonicalBody.trim() }
          : hasV115 && rawV115?.zoneABody
            ? { canonicalBody: rawV115.zoneABody }
            : {}),
        memoTone,
        channel,
        topic: typeof r.topic === 'string' ? r.topic : channel,
        sentiment,
        sources,
        ...(typeof r.url === 'string' && /^https?:\/\//i.test(r.url.trim())
          ? { url: r.url.trim() }
          : {}),
        ...(publishedAt ? { publishedAt } : {}),
        ...(publishedAtYmd ? { publishedAtYmd } : {}),
        ...(r.isCuratedFallback === true ? { isCuratedFallback: true } : {}),
        ...(r.mustCarry === true ? { mustCarry: true } : {}),
        ...(Array.isArray(r.claimFactIds) ? { claimFactIds: r.claimFactIds.map(String) } : {}),
        ...(rawV115 ? { v115: rawV115 } : {}),
        articleCount:
          typeof r.articleCount === 'number' && r.articleCount >= 1
            ? r.articleCount
            : Math.max(1, sources.length),
      });
    }
    if (valid.length > 0) return valid;
  }

  if (!fallbackFromTopNews) return [];

  const rawNews = Array.isArray(data.topNews)
    ? data.topNews
    : Array.isArray(data.news_curation)
      ? data.news_curation
      : [];
  if (rawNews.length === 0) return [];

  const out: AxiosUnitIssue[] = [];
  for (let i = 0; i < rawNews.length && out.length < max; i++) {
    const n = rawNews[i];
    if (!n || typeof n !== 'object') continue;
    const r = n as Record<string, unknown>;
    const title = formatAxiosCardTitle(r.title);
    if (!title) continue;
    if (!isCreRelevantArticle({ title, summary: typeof r.summary === 'string' ? r.summary : '' })) {
      continue;
    }
    const channel = resolveNewsChannel({
      title,
      summary: typeof r.summary === 'string' ? r.summary : '',
      topic: typeof r.topic === 'string' ? r.topic : '',
      channel: typeof r.channel === 'string' ? r.channel : '',
    });
    const brief = formatAxiosTwoLineBrief(r.summary, { title, channel });
    const memoTone = POST_IT_TONES[out.length % POST_IT_TONES.length];
    const sentiment =
      r.sentiment === 'bullish' || r.sentiment === 'bearish' ? r.sentiment : 'neutral';
    const source = typeof r.source === 'string' && r.source.trim() ? [r.source.trim()] : [];

    out.push({
      id: typeof r.id === 'string' && r.id.trim() ? r.id.trim() : `news-issue-${out.length + 1}`,
      title,
      brief,
      memoTone,
      channel,
      topic: typeof r.topic === 'string' ? r.topic : channel,
      sentiment,
      sources: source,
      ...(typeof r.url === 'string' && /^https?:\/\//i.test(r.url.trim())
        ? { url: r.url.trim() }
        : {}),
      articleCount: 1,
    });
  }
  return out;
}

const ARTICLE_EVIDENCE_RE =
  /(?:(?:기준금리|대출금리|금리|공실률|거래량|거래|매매|수익률|임대료|평당가|평당|전년\s*대비|전분기\s*대비|연초\s*대비|상승|하락|증가|감소|돌파|유지|기록|약)\s*)?\d[\d,.]*(?:\s*(?:~|-|∼)\s*\d[\d,.]*)?\s*(?:%p|%|％|bp|조\s*원?|억\s*원?|천만\s*원?|만\s*원?|원|평|㎡|건|배|개월|분기|년|층|호)/g;

/**
 * 기사 제목·요약에서 FactBook용 검증 수치·근거 구절(최대 4건)을 결정론적으로 추출한다.
 * AI 뉴스 클러스터링 시 추상 요약 대신 검증된 수치를 최우선 기술하기 위한 근거 풀이다.
 */
export function extractArticleNumericEvidence(article: {
  title?: string | null;
  summary?: string | null;
}): string[] {
  const rawTitle = String(article.title ?? '');
  // 말줄임('…'/'...')으로 끝난 절단 제목의 꼬리 절은 스니펫 본문 근거 없이 수치·배수 단정으로 이어지지 않도록 제외
  const safeTitle = /(?:…|\.{2,})\s*$/.test(rawTitle)
    ? rawTitle.replace(/[…·,:\-–—][^…·,:\-–—]*(?:…|\.{2,})\s*$/, '').replace(/(?:…|\.{2,})\s*$/, '')
    : rawTitle;
  const combined = `${safeTitle} ${article.summary ?? ''}`
    .replace(/\s+/g, ' ')
    .trim();
  if (!combined) return [];

  const snippets: string[] = [];
  const seen = new Set<string>();
  for (const match of combined.matchAll(ARTICLE_EVIDENCE_RE)) {
    const raw = match[0].replace(/\s+/g, ' ').trim();
    const start = match.index ?? 0;
    const prefix = combined.slice(Math.max(0, start - 10), start);
    const prefixWord = prefix.match(/([가-힣A-Za-z0-9·]{2,8})\s*$/)?.[1] ?? '';
    const snippet =
      prefixWord && !raw.startsWith(prefixWord) ? `${prefixWord} ${raw}` : raw;
    const compact = snippet.replace(/\s+/g, ' ').trim().slice(0, 28);
    const key = compact.replace(/\s+/g, '');
    if (!compact || seen.has(key)) continue;
    seen.add(key);
    snippets.push(compact);
    if (snippets.length >= 4) break;
  }
  return snippets;
}
