/**
 * @file src/lib/qa/frontier-council/showcase-22-council.ts
 * @description 22-Deliverable Showroom × 3-Frontier Client/Web App (Claude · ChatGPT · Gemini)
 *   Integrated Audit & Co-Evolution Compiler (pure TS — browser + server + CLI safe).
 *
 * Governance invariants enforced:
 *   - CC-01: `builderProvider` exclusion (`builder_advisory`, excluded from quorum veto/override)
 *   - CC-02: Span-grounded Red-Pen critiques (`originalText` verified against 22-case grounding text)
 *   - CC-03: Blind Anti-Sycophancy Controls (`Sample-K/L/M <= 2.9`, `Sample-P >= 3.5`)
 *   - CC-04: Contract Governance split (`auto_patchable` copy/layout defects vs `human_tier1_2_decision`)
 *   - CC-05: Reversible equal-syllable / same-batchim place aliasing + zero-PII egress scrubbing
 */

import { countDealCardChars, normalizeDealCardCopy } from '../../deal-card/copy-limits';
import { formatPriceRange } from '../../deal-card/price-band';
import {
  DEALCARD_SHOWCASE_8,
  IM_SHOWCASE_8,
  NEWSLETTER_SHOWCASE_6,
  OUTPUT_SHOWCASE_SCENARIOS,
  type ShowcaseCategory,
  type ShowcaseDealCardScenario,
} from '../output-showcase-scenarios';
import {
  buildTriadComparisonReport,
  COPY_CRITIQUE_REASON_TAGS,
  getShowcaseAspectRubricsForScenario,
  SHOWCASE_ASPECT_RUBRICS,
  TRIAD_REVIEWER_MAP,
  type CopyCritiqueReasonCode,
  type ShowcasePinItemV6,
  type ShowcaseVerdictRecordV6,
  type ShowcaseVerdictStatus,
  type TriadComparisonReport,
  type TriadReviewerId,
} from '../showcase-multi-critique-schema';
import {
  EMAIL_SCRUB_RE,
  KR_PHONE_SCRUB_RE,
  RAW_UUID_SCRUB_RE,
  SHARE_TOKEN_SCRUB_RE,
  UNMASKED_JIBUN_DASH_RE,
  UNMASKED_LOT_SCRUB_RE,
  UNMASKED_ROAD_BLDG_RE,
} from '../telemetry-scrubber';
import {
  COUNCIL_BLIND_CONTROLS_V1,
  verifyCouncilBlindControls,
  type BlindControlVerificationResult,
} from './controls';
import type { CouncilControlScores } from './types';
import {
  COUNCIL_BLIND_SAMPLE_IDS,
  DEMO_SYNTHETIC_UUIDS,
  FRONTIER_PROVIDERS,
  type CouncilSeverity,
  type FrontierProvider,
} from './vocab';

export interface ShowcaseFrontierAppRoleSpec {
  provider: FrontierProvider;
  triadReviewerId: TriadReviewerId;
  appDisplayName: string;
  personaTitleKo: string;
  personaProfileKo: string;
  huntFocusKo: readonly string[];
}

export const SHOWCASE_FRONTIER_ROLE_MAP: Readonly<
  Record<FrontierProvider, ShowcaseFrontierAppRoleSpec>
> = {
  claude: {
    provider: 'claude',
    triadReviewerId: 'broker',
    appDisplayName: 'Claude 클라이언트 앱',
    personaTitleKo: '현업 중개인 대표 감사관 (50대 서울 미니멀리즘 빌딩 전문 공인중개사)',
    personaProfileKo:
      '강남·마포·영등포 20년 경력 빌딩 중개법인 대표. 군더더기 없는 미니멀리즘 지면을 선호하며, 실제 건물주·매수인 카톡방에 본인 이름을 걸고 발송할 때 어색한 번역투·주식 용어·허위 과장·지번 역추적 위험이 보이면 즉시 발송 거부(FAIL/Veto)한다.',
    huntFocusKo: [
      '현장 중개인이 절대 쓰지 않는 어색한 표현·주식 용어·번역투·AI 상투어 적발 및 현장 한국어 대안 제시',
      '공개 딜카드(/dc)에서 타 중개사가 지번·건물을 역추적(물건 따기)할 수 있는 정밀 제원 노출 여부 및 티저 후킹 균형 점검',
      '딜카드 한 줄 제목(24자 이내)과 장점 3줄(각 28자 이내)만으로 매수인이 IM 상세 자료를 요청하고 싶어지는지 설득력 채점',
      '뉴스레터·IM을 50~70대 자산가 고객에게 그대로 전달했을 때 격식·신뢰감·용어 자연스러움 검증',
    ],
  },
  chatgpt: {
    provider: 'chatgpt',
    triadReviewerId: 'planner1',
    appDisplayName: 'ChatGPT 클라이언트 앱',
    personaTitleKo: '기획자 1 감사관 (CRE 프로덕트 오너 · 카피 완결성 & 재무 데이터 정합성 총괄)',
    personaProfileKo:
      '상업용 부동산 SaaS 총괄 기획자. 한국어 문장 중간 절단·조사 결합 오류, 매물 포스처(수익형/사옥형/신축부지) 오판, 수익률·면적·호가 산식 불일치, 내부 개발 메타 용어 노출에 무관용 원칙을 적용한다.',
    huntFocusKo: [
      '뉴스레터 헤드라인·3줄 브리핑·이슈 카드에서 어절 중간 절단, 어색한 "~입니다/~이다" 종결, 개발 메타 용어("큰글씨/폴백/모드") 잔존 여부 전수 검사',
      '딜카드 8종의 포스처(수익형/사옥형/밸류애드·신축부지)와 제목·장점 3줄 간 논리 모순(예: 노후 신축부지를 신축급으로 표기, 대형 오피스를 단독 사옥으로 오판) 정밀 타격',
      '월간 뉴스레터(NL-M1·M2) 상단 통계 그래프 2선 노출 및 일간·주간 무차트 브리핑 원칙 준수 여부 검증',
      'IM 8종의 매매 희망가·보증금·월세·현행/기대수익률·공실 표기와 표 합계 간 산술·문맥 일관성 대조',
    ],
  },
  gemini: {
    provider: 'gemini',
    triadReviewerId: 'planner2',
    appDisplayName: 'Gemini 웹앱',
    personaTitleKo: '기획자 2 감사관 (시니어 UI/UX · 에디토리얼 타이포그래피 & 16:9 지면 디자이너)',
    personaProfileKo:
      '모바일 뉴스레터 및 기관급 IM 에디토리얼 디자이너. 동봉된 3종의 시각 밀착 인화지(PNG)를 정밀 판독하여 모바일 390px·21px 큰글씨 줄바꿈, 차트 막대와 수치 간격, 표 셀 패딩, 박스 세로 중앙 정렬, 시각 위계를 엄격히 감사한다.',
    huntFocusKo: [
      '동봉된 contact-sheet-newsletter-6.png 판독: 1줄 헤드라인 줄바꿈 균형, 월간 그래프 카드 헤더·KPI 조화, NL-M2 아주 크게(21px) 전역 타이포 스케일 일관성 점검',
      '동봉된 contact-sheet-dealcard-8.png 판독: 상단 4분할(지역·용도·개략 평대·가격대) 가독성, 장점 3줄 줄바꿈, 블라인드 안내 배너 및 하단 CTA 시각 균형 점검',
      '동봉된 contact-sheet-im-8.png 판독: 표지 좌하단 소재지 줄바꿈, 슬라이드 표 셀 패딩, 하단 요약 박스 세로 중앙 정렬, 수익률/지가 차트 막대-숫자 간격(12px) 육안 검수',
      '모바일·슬라이드 전반의 정보 밀도 과밀, 텍스트 잘림(Clipping), 시각적 답답함 개선안 도출',
    ],
  },
} as const;

export const TRIAD_TO_PROVIDER_MAP: Readonly<Record<TriadReviewerId, FrontierProvider>> = {
  broker: 'claude',
  planner1: 'chatgpt',
  planner2: 'gemini',
};

/**
 * Equal-syllable / identical-batchim reversible place & building aliases for CC-05 external egress.
 * Sorted longest-first at runtime so composite tokens (`양재·강남역`, `이대·신촌역`) substitute cleanly
 * without changing character counts or Korean particle harmony (`은/는`, `이/가`, `을/를`, `과/와`).
 */
export const SHOWCASE_REVERSIBLE_ALIAS_PAIRS: ReadonlyArray<readonly [string, string]> = [
  ['에이치에비뉴호텔', '센트럴스테이호텔'],
  ['JS부동산중개법인', '표준부동산중개법인'],
  ['신사·압구정권역', '강림·동강변권역'],
  ['잠원·신사권역', '강변·강림권역'],
  ['에이치 에비뉴', '센트럴 스테이'],
  ['에이치에비뉴', '센트럴스테이'],
  ['이대·신촌역', '서원·서림역'],
  ['양재·강남역', '남부·중심역'],
  ['강남·양재역', '중심·남부역'],
  ['신반포로47길', '중앙강변로길'],
  ['신촌로47번길', '서부중심번길'],
  ['이화여대길', '서원캠퍼스'],
  ['웰빙프라자', '청솔프라자'],
  ['국제금융로', '여의금융로'],
  ['서운로6길', '남부중심길'],
  ['GRANHAND', 'HERBSHOP'],
  ['THE.PARK', 'GREEN.PK'],
  ['THE PARK', 'GREEN PK'],
  ['서초권역', '남부권역'],
  ['보정권역', '남곡권역'],
  ['이대권역', '서원권역'],
  ['압구정역', '동강변역'],
  ['도산대로', '중앙대로'],
  ['테헤란로', '중심대로'],
  ['동아빌딩', '청송빌딩'],
  ['여삼빌딩', '태평빌딩'],
  ['두원빌딩', '한빛빌딩'],
  ['을지병원', '중앙병원'],
  ['그랑핸드', '향수매장'],
  ['스타벅스', '대형카페'],
  ['ICL빌딩', 'KBL빌딩'],
  ['FM빌딩', 'HK빌딩'],
  ['서초동', '남부동'],
  ['양재역', '남부역'],
  ['보정동', '남곡동'],
  ['보정역', '남곡역'],
  ['죽전역', '남산역'],
  ['기흥구', '남원구'],
  ['용인시', '남원시'],
  ['이대역', '서원역'],
  ['이대점', '서원점'],
  ['신촌역', '서림역'],
  ['대현동', '서림동'],
  ['잠원동', '강변동'],
  ['신사동', '강림동'],
  ['신사역', '강림역'],
  ['논현역', '중림역'],
  ['논현로', '중심로'],
  ['서교석', '김기준'],
  ['용인', '남원'],
] as const;

const SORTED_FORWARD_ALIASES = [...SHOWCASE_REVERSIBLE_ALIAS_PAIRS].sort(
  (a, b) => b[0].length - a[0].length,
);
const SORTED_REVERSE_ALIASES = [...SHOWCASE_REVERSIBLE_ALIAS_PAIRS].sort(
  (a, b) => b[1].length - a[1].length,
);

/**
 * Scrubs raw lot numbers, road numbers, phones, emails, regnos, share tokens, UUIDs,
 * and golden landmark needles for external ChatGPT/Claude/Gemini app upload (`CC-05`).
 */
export function fictionalizeShowcaseTextForEgress(raw: string): string {
  if (!raw) return '';
  let s = raw;

  // 0) Protect ISO dates, year-quarters, floor ranges, and case/archetype IDs BEFORE lot/road regexes
  //    so "사옥으로 3~6층" NEVER turns into "사옥으로 일대~6층".
  const saved: string[] = [];
  const protect = (re: RegExp) => {
    s = s.replace(re, (m) => {
      const idx = saved.length;
      saved.push(m);
      return `__SC_PROT_${idx}__`;
    });
  };
  protect(/\b(?:19|20)\d{2}[./-](?:0?[1-9]|1[0-2])(?:[./-](?:0?[1-9]|[12]\d|3[01]))?\b/g);
  protect(/\b20\d{2}-\d{1,2}(?:분기|월|호)\b/g);
  protect(/(?:지하|지상|B)?\d{1,2}(?:\s*[·,~-]\s*(?:지하|지상|B)?\d{1,2})*\s*(?:층|F|호|호선)/gi);
  protect(/\d{1,3}(?:,\d{3})+(?:\.\d+)?\s*(?:㎡|m²|평|억\s*원?|만\s*원?|원|건|가구|명|대)?/g);
  protect(/\b(?:NL-(?:D|W|M)[12]|DC-0[1-8]|IM-0[1-8]|A\d{2}|Sample-[KLMP]|BRK-UX-\d{2})\b/g);

  // 1) Mask explicit lot numbers after administrative dong/ga/eup/myeon/ri BEFORE place-name substitution.
  //    CRITICAL: Exclude non-administrative '*면' nouns (접면/전면/측면/후면/양면/이면/평면/단면/화면/지면) AND
  //    never match comma-thousands (`1,289㎡`) or numbers followed by floor/unit/metric suffixes (`1층`, `2호선`, `100평`)!
  s = s.replace(
    /(?:^|(?<=[\s(·,/]))(?!(?:접면|전면|측면|후면|양면|이면|평면|단면|화면|지면|방면|정면|내면|외면|표면|금리|대출금리|기준금리|가산금리|변동금리|고정금리|조달금리|권리|관리|수리|정리|분리|거리|자리|처리|유리|불리|합리|복리|단리)\s)([가-힣0-9]{1,12}(?:동(?:\d+가)?|[1-9]가|읍|면|리))\s+(?:산\s*)?\d{1,4}(?:-\d{1,4})?(?:\s*번지)?(?:\s*외\s*\d+\s*필지)?(?!-|~|·|,\d|\.\d|\d|\s*(?:층|F|호|호선|평|㎡|m²|조|천|백|십|억|만|원|%|%p|년|월|일(?!대)|분|초|개|건|대|필지|m|km))/g,
    '$1 일대',
  );
  // Also scrub parenthesized raw integer lot numbers in QA oracle notes (e.g. `지번(1263)` -> `지번(비공개)`)
  s = s.replace(/지번\(\s*\d{1,5}(?:-\d{1,5})?\s*\)/g, '지번(비공개)');
  s = s.replace(
    /(?:^|(?<=[\s(·,/]))(?![가-힣]+으로\s)(?!(?:메모로|주소로|카톡으로|문자로|링크로|파일로|사진으로|자동으로|바로|하나로|따로|서로|새로|앞으로|뒤로|위로|아래로)\s)([가-힣0-9]{1,14}(?:대로|로|길))\s+\d{1,4}(?:-\d{1,3})?(?!-|~|·|,\d|\.\d|\d|\s*(?:길|번길|호선|층|F|평|㎡|m²|조|천|백|십|억|만|원|%|%p|년|월|일(?!대)|분|초|개|건|실|대|회|단계|자|줄|장|m|km))/g,
    '$1 일대',
  );
  s = s.replace(/일대(?:\s+일대)+/g, '일대');

  for (const [orig, fictional] of SORTED_FORWARD_ALIASES) {
    if (s.includes(orig)) {
      s = s.split(orig).join(fictional);
    }
  }

  s = s
    .replace(SHARE_TOKEN_SCRUB_RE, 'redacted-token')
    .replace(EMAIL_SCRUB_RE, 'contact-redacted')
    .replace(/\b\d{5}-20\d{2}-\d{5}\b/g, '중개등록-비공개')
    .replace(KR_PHONE_SCRUB_RE, '연락처 비공개')
    .replace(RAW_UUID_SCRUB_RE, DEMO_SYNTHETIC_UUIDS[0])
    .replace(/\b\d{19}\b/g, '0000000000000000000')
    .replace(/\b3[3-8]\.\d{4,}\b/g, '0')
    .replace(/\b12[4-9]\.\d{4,}\b/g, '0')
    .replace(UNMASKED_LOT_SCRUB_RE, '샘플동 ')
    .replace(UNMASKED_ROAD_BLDG_RE, '중심로 ')
    .replace(/\b\d{1,4}번지\b/g, '번지비공개')
    .replace(UNMASKED_JIBUN_DASH_RE, '일대');

  s = s.replace(/__SC_PROT_(\d+)__/g, (_, idx) => saved[Number(idx)] ?? '');
  s = s.replace(/일대(?:\s+일대)+/g, '일대');
  return s;
}

/**
 * Reverses place/building aliases in AI-returned `originalText` & `suggestedText` back to
 * canonical blind-safe showcase names (never re-introducing raw lot numbers or PII).
 */
export function reverseFictionalShowcaseText(text: string): string {
  if (!text) return '';
  let out = text;
  for (const [orig, fictional] of SORTED_REVERSE_ALIASES) {
    if (out.includes(fictional)) {
      out = out.split(fictional).join(orig);
    }
  }
  return out;
}

export interface Showcase22CopySlot {
  slotId: string;
  slotLabel: string;
  charCount: number;
  canonicalText: string;
  fictionalText: string;
}

export interface Showcase22RubricAxisItem {
  id: string;
  shortLabel: string;
  title: string;
  question: string;
}

export interface Showcase22CaseGrounding {
  caseId: string;
  category: ShowcaseCategory;
  canonicalTitle: string;
  fictionalTitle: string;
  cadenceOrPosture: string;
  edgeFocus: string;
  rubricAxes: readonly Showcase22RubricAxisItem[];
  copySlots: readonly Showcase22CopySlot[];
  oracleCheckpoints: readonly string[];
  canonicalConcatText: string;
  fictionalConcatText: string;
  targetFileHints: readonly string[];
}

/** Canonical V3 Showcase DealCard copy (synced 1:1 with live v3.1 reseed) */
export const CANONICAL_V3_SHOWCASE_DEALCARD_COPY: Readonly<
  Record<
    string,
    {
      region: string;
      use: string;
      headline: string;
      points: readonly [string, string, string];
    }
  >
> = {
  'DC-01': {
    region: '마포구 동교동',
    use: '근린생활시설',
    headline: '경의선숲길 전면 코너 수익형 근생',
    points: [
      '공원 산책로 접면으로 상가 가시성 우수',
      '상가·의원·스튜디오 임대차 승계 조건',
      '보증금 2억대·월 임대료 1,800만원대',
    ],
  },
  'DC-02': {
    region: '마포구 서교동',
    use: '근린생활시설',
    headline: '합정역 도보권 수익 개선형 근생',
    points: [
      '60억대로 진입 가능한 역세권 근생',
      '1·3층 임대 중, 2층 공실 부담 완화',
      '2층 신규 임대 시 월세 수입 추가 확보',
    ],
  },
  'DC-03': {
    region: '부천시 심곡동',
    use: '근린생활시설',
    headline: '부천역세권 전층 명도완료 근생빌딩',
    points: [
      '심곡동 중심 일반상업지역 역세권 입지',
      '전층 명도 완료로 리모델링·재임대 가능',
      '단독 사옥 사용 또는 층별 임대 가능',
    ],
  },
  'DC-04': {
    region: '서초구 서초동',
    use: '업무시설 (사옥)',
    headline: '양재·강남역 사옥, 잔금일 전층 인도',
    points: [
      '더블역세권 입지로 임직원 출퇴근 편리',
      '기존 법인 이전으로 전층 단독 사옥 활용',
      '자주식 주차 10대 이상 확보한 업무공간',
    ],
  },
  'DC-05': {
    region: '마포구 대흥동',
    use: '상업지역 신축부지',
    headline: '이대역 상업지역 정방형 코너 신축부지',
    points: [
      '이대·신촌역 도보권 전면 코너 대지',
      '정방형 필지 구조로 신축 평면 설계 유리',
      '잔금 후 6개월 내 명도 조건 협의 완료',
    ],
  },
  'DC-06': {
    region: '강남구 역삼동',
    use: '대형 오피스 빌딩',
    headline: '테헤란로 역세권 코너 대형 오피스',
    points: [
      '일반상업지역 대로변 코너 프라임 입지',
      '일부 자가사용 외 금융기관·법인 임차',
      '보증금 40억대·계약 월세 4억원대',
    ],
  },
  'DC-07': {
    region: '영등포구 당산동4가',
    use: '근린생활시설',
    headline: '당산역 환승권 3필지 코너 근생',
    points: [
      '2·9호선 환승역 도보권 대로변 접면',
      '의원·사무실 등 상가 임대차 운영 중',
      '3필지 합산 대지로 증축·신축 검토 가능',
    ],
  },
  'DC-08': {
    region: '용인시 보정동',
    use: '근린생활시설',
    headline: '보정역 도보권 카페·병의원 임대 근생',
    points: [
      '대단지 주거지를 배후로 둔 생활 상권',
      '1~3층 전층 임대차 포괄 승계 조건',
      '2020년대 준공, 승강기·옥외주차 구비',
    ],
  },
} as const;

/**
 * Blind-deal briefing guard (Round 3 Broker Veto Immunity):
 * When a newsletter links blind DealCards (`dealRefs.length > 0`), its public briefing
 * must NEVER leak an unbanded exact rent/deposit figure (e.g. `월세 1,070만 원`)
 * without banding suffixes (`대`, `내외`, `수준`, `이상`, `미만`, `~`).
 */
export function hasUnbandedExactRentInBlindBriefing(
  briefingText: string,
  hasBlindDeals: boolean,
): boolean {
  if (!hasBlindDeals || !briefingText) return false;
  const re =
    /(?:월세|임대료|보증금)\s*(?:약\s*)?\d{1,3}(?:,\d{3})+\s*만(?!\s*원?\s*(?:대|내외|수준|이상|미만|이하|초과|~))/g;
  return re.test(briefingText);
}

/**
 * Full-occupancy claim guard (Round 5 Broker/Planner Immunity):
 * Blocks `전층 임대`/`전층 만실`/`100% 만실` claims when building-wide 100% active lease verification is absent.
 */
export function hasUnverifiedFullOccupancyClaim(
  lines: readonly string[],
  isFullBuildingOccupancyConfirmed: boolean,
): boolean {
  if (isFullBuildingOccupancyConfirmed) return false;
  return lines.some((l) => /(?:전\s*층\s*(?:임대|임차|만실)|100%\s*만실)/.test(l));
}

function formatBlindAreaBandForShowcase(sc: ShowcaseDealCardScenario): string {
  const isDev = sc.posture === 'development';
  const rawSqm = isDev ? sc.landAreaSqm : sc.gfaSqm ?? sc.landAreaSqm;
  const prefix = isDev ? '대지' : '연면적';
  if (!rawSqm || rawSqm <= 0) return '면적 협의';
  const py = rawSqm / 3.3058;
  const step = py >= 1000 ? 100 : py >= 100 ? 10 : 5;
  const banded = isDev
    ? Math.max(step, Math.round(py / step) * step)
    : Math.max(step, Math.floor(py / step) * step);
  return `${prefix} 약 ${banded.toLocaleString('ko-KR')}평대`;
}

function makeSlot(slotId: string, slotLabel: string, canonicalText: string): Showcase22CopySlot {
  const trimmed = canonicalText.trim();
  const fictionalText = fictionalizeShowcaseTextForEgress(trimmed);
  return {
    slotId,
    slotLabel,
    charCount: countDealCardChars(trimmed),
    canonicalText: trimmed,
    fictionalText,
  };
}

export function buildShowcase22GroundingCatalog(): Showcase22CaseGrounding[] {
  const out: Showcase22CaseGrounding[] = [];

  // 1) Newsletters (6)
  for (const nl of NEWSLETTER_SHOWCASE_6) {
    const headline = nl.useBrokerNamePreset
      ? `김도윤 대표의 ${nl.headlineTemplate}`
      : nl.headlineTemplate;
    const slots: Showcase22CopySlot[] = [
      makeSlot(`${nl.id}:headline`, '1줄 헤드라인', headline),
      makeSlot(`${nl.id}:ogDesc`, '카톡 OG·프리헤더', nl.ogDescription || nl.subtitle),
      makeSlot(`${nl.id}:briefing`, '3줄 핵심 시황 요약', nl.plainBriefingFallback),
    ];
    if (nl.editionType === 'monthly') {
      slots.push(
        makeSlot(
          `${nl.id}:charts`,
          '월간 상단 통계 그래프 2선 구성',
          nl.monthlyPair === 'molit_band'
            ? '그래프 1: 권역 통건물 실거래 추이(6개월) | 그래프 2: 금액대별 거래 비중 막대 그래프 (세로 스택 KPI 헤더)'
            : '그래프 1: 권역 통건물 실거래 추이(6개월) | 그래프 2: 한국은행 예금은행 기업 신규 대출금리(연 4.55%) vs 기대 임대수익률(연 3.65%) 비교',
        ),
      );
    }
    nl.unitIssues.forEach((u, idx) => {
      slots.push(
        makeSlot(
          `${nl.id}:issue${idx + 1}`,
          `브리핑 이슈 ${idx + 1} [${u.topic}]`,
          `${u.title} — ${u.brief}`,
        ),
      );
    });
    if (nl.dealRefs.length > 0) {
      const dealLines = nl.dealRefs
        .map((ref) => {
          const spec = CANONICAL_V3_SHOWCASE_DEALCARD_COPY[ref];
          const dc = DEALCARD_SHOWCASE_8.find((d) => d.id === ref);
          if (!spec || !dc) return '';
          const band =
            dc.askingPriceManwon > 0
              ? formatPriceRange(dc.askingPriceManwon * 10_000)
              : '가격 협의';
          return `[${ref}] ${spec.region} · ${spec.headline} (${band}) — ${spec.points[0]}`;
        })
        .filter(Boolean)
        .join(' / ');
      slots.push(makeSlot(`${nl.id}:deals`, `하단 추천 블라인드 매물 (${nl.dealRefs.length}건)`, dealLines));
    } else {
      slots.push(makeSlot(`${nl.id}:deals`, '하단 추천 매물 (0건 엣지)', '매물 0건 — 추천 매물 섹션 조건부 완전 비노출'));
    }

    const axes = getShowcaseAspectRubricsForScenario(nl).map((a) => ({
      id: a.id,
      shortLabel: a.shortLabel,
      title: a.title,
      question: a.question,
    }));

    out.push({
      caseId: nl.id,
      category: 'newsletter',
      canonicalTitle: nl.title,
      fictionalTitle: fictionalizeShowcaseTextForEgress(nl.title),
      cadenceOrPosture: `${nl.cadenceLabel} · 글자모드 ${nl.defaultFontScale}`,
      edgeFocus: fictionalizeShowcaseTextForEgress(nl.edgeFocus),
      rubricAxes: axes,
      copySlots: slots,
      oracleCheckpoints: nl.oracleCriteria.map(fictionalizeShowcaseTextForEgress),
      canonicalConcatText: slots.map((s) => s.canonicalText).join('\n'),
      fictionalConcatText: slots.map((s) => s.fictionalText).join('\n'),
      targetFileHints: [
        'src/domain/magazine/issue-clustering.ts',
        'src/app/(magazine)/magazine/[brokerId]/[date]/magazine-view.tsx',
        'src/components/magazine/MonthlyGlassStatCard.tsx',
        'src/lib/qa/output-showcase-scenarios.ts',
      ],
    });
  }

  // 2) DealCards (8)
  for (const dc of DEALCARD_SHOWCASE_8) {
    const v3 = CANONICAL_V3_SHOWCASE_DEALCARD_COPY[dc.id];
    const normalized = normalizeDealCardCopy(
      {
        posture: dc.card4Posture,
        region: v3.region,
        use: v3.use,
        area: formatBlindAreaBandForShowcase(dc),
        priceBand:
          dc.askingPriceManwon > 0
            ? formatPriceRange(dc.askingPriceManwon * 10_000)
            : '가격 협의',
        headline: v3.headline,
        points: [...v3.points] as [string, string, string],
      },
      { fillHeadline: true },
    );

    const slots: Showcase22CopySlot[] = [
      makeSlot(
        `${dc.id}:quad`,
        '상단 4분할 타일 (지역 · 용도 · 면적 범위 · 희망가 구간)',
        `${normalized.region} | ${normalized.use} | ${formatBlindAreaBandForShowcase(dc)} | ${normalized.priceBand}`,
      ),
      makeSlot(`${dc.id}:headline`, '한 줄 제목 (≤24자)', normalized.headline || v3.headline),
      makeSlot(`${dc.id}:point1`, '핵심 투자 포인트 01 (≤28자)', normalized.points[0]),
      makeSlot(`${dc.id}:point2`, '핵심 투자 포인트 02 (≤28자)', normalized.points[1]),
      makeSlot(`${dc.id}:point3`, '핵심 투자 포인트 03 (≤28자)', normalized.points[2]),
      makeSlot(
        `${dc.id}:blindNotice`,
        'True-Blind 안내 배너 · 중개사무소 표기 · 하단 고정 CTA',
        '매도인 요청에 따라 상세 면적과 호실별 계약 조건, 건물 정보는 상세 자료 요청 시 안내해 드립니다. | 표준 파트너스 공인중개사사무소 · 대표 공인중개사 김도윤 | [전화 문의] [상세 자료 요청]',
      ),
    ];

    const axes = getShowcaseAspectRubricsForScenario(dc).map((a) => ({
      id: a.id,
      shortLabel: a.shortLabel,
      title: a.title,
      question: a.question,
    }));

    out.push({
      caseId: dc.id,
      category: 'dealcard',
      canonicalTitle: dc.title,
      fictionalTitle: fictionalizeShowcaseTextForEgress(dc.title),
      cadenceOrPosture: `포스처: ${dc.card4Posture} (원본성격: ${dc.posture})`,
      edgeFocus: fictionalizeShowcaseTextForEgress(dc.edgeFocus),
      rubricAxes: axes,
      copySlots: slots,
      oracleCheckpoints: dc.oracleCriteria.map(fictionalizeShowcaseTextForEgress),
      canonicalConcatText: slots.map((s) => s.canonicalText).join('\n'),
      fictionalConcatText: slots.map((s) => s.fictionalText).join('\n'),
      targetFileHints: [
        'src/lib/deal-card/copy-limits.ts',
        'src/app/api/broker/deal-card/fast-fill/route.ts',
        'src/domain/public-projection/deal-card.ts',
        'src/app/(public)/dc/[id]/page.tsx',
      ],
    });
  }

  // 3) IMs (8)
  for (const im of IM_SHOWCASE_8) {
    const landPy = im.landAreaSqm ? Math.round(im.landAreaSqm / 3.3058) : null;
    const gfaPy = im.gfaSqm ? Math.round(im.gfaSqm / 3.3058) : null;
    const slots: Showcase22CopySlot[] = [
      makeSlot(
        `${im.id}:cover`,
        '슬라이드 1 (A01 표지 · 작성일 2026.12 · 좌하단 소재지 줄바꿈 분리)',
        `${im.deliverableTitle} | 희망가 ${im.askingPriceReadout} | 작성일 2026. 12 | 하단 1행: 대표자·연락처·등록번호 / 하단 2행 분리: 소재지 중개사무소 주소`,
      ),
      makeSlot(
        `${im.id}:specs`,
        '슬라이드 2~5 (A02 요약 · A04 개요 · A06 입지 · A27 토지이용계획)',
        `포스처 ${im.postureLabel} | 대지 ${landPy ? `${landPy.toLocaleString('ko-KR')}평` : '미상'} · 연면적 ${gfaPy ? `${gfaPy.toLocaleString('ko-KR')}평` : '미상'} · ${im.zoning || '용도지역 확인'} | 준공 ${im.completionDate || '-'} | 인수·명도: ${im.handoverNote}`,
      ),
    ];
    const pts = im.brokerExtras?.investment_points ?? [];
    pts.forEach((p, idx) => {
      slots.push(
        makeSlot(
          `${im.id}:thesis${idx + 1}`,
          `핵심 투자 포인트 ${idx + 1}`,
          `${p.headline} — ${p.brief}`,
        ),
      );
    });
    if (im.brokerExtras?.post_acquisition_plan) {
      slots.push(
        makeSlot(
          `${im.id}:plan`,
          '매입 후 가치제고·운영 전략 (A23 수익률 차트 12px 간격 포함)',
          im.brokerExtras.post_acquisition_plan,
        ),
      );
    }

    const axes = getShowcaseAspectRubricsForScenario(im).map((a) => ({
      id: a.id,
      shortLabel: a.shortLabel,
      title: a.title,
      question: a.question,
    }));

    out.push({
      caseId: im.id,
      category: 'im',
      canonicalTitle: im.title,
      fictionalTitle: fictionalizeShowcaseTextForEgress(im.title),
      cadenceOrPosture: `${im.postureLabel} · 16:9 PPTX & 단일 SSOT 벡터 PDF`,
      edgeFocus: fictionalizeShowcaseTextForEgress(im.edgeFocus),
      rubricAxes: axes,
      copySlots: slots,
      oracleCheckpoints: im.oracleCriteria.map(fictionalizeShowcaseTextForEgress),
      canonicalConcatText: slots.map((s) => s.canonicalText).join('\n'),
      fictionalConcatText: slots.map((s) => s.fictionalText).join('\n'),
      targetFileHints: [
        'src/domain/building/mobile-im/pptx/archetypes/a01-cover.ts',
        'src/domain/building/mobile-im/pptx/archetypes/a06-diagram.ts',
        'src/domain/building/mobile-im/pptx/archetypes/a23-yield-formula.ts',
        'src/domain/building/mobile-im/pdf/basic-im-vector-html.ts',
      ],
    });
  }

  return out;
}

export function buildShowcase22EvidenceMarkdown(params: {
  packId: string;
  buildStamp: string;
  generatedAtIso: string;
  catalog: readonly Showcase22CaseGrounding[];
}): string {
  const { packId, buildStamp, generatedAtIso, catalog } = params;
  const lines: string[] = [
    `# CRE DealCard 쇼룸 22종 통합 감사 증거 번들 (${packId})`,
    `- 빌드 스탬프: \`${buildStamp}\` · 생성 시각: \`${generatedAtIso}\``,
    `- 보안 고지 (\`CC-05\`): 외부 LLM 앱 업로드 안전을 위해 일부 고유 지명·건물명은 동일 음절·동일 받침의 가상 지명으로 치환되었으며(글자수·조사 100% 보존), 상세 지번·중개등록번호 숫자·실연락처·토큰은 완전 비식별화되었습니다(실서비스 발송본에서는 공인중개사 프로필의 실측 등록번호·직통 전화와 발송 채널 제목 \`(광고)\` 표기가 자동 적용됨).`,
    `- 동봉 시각 인화지 3종:`,
    `  1. \`contact-sheet-newsletter-6.png\` — 뉴스레터 6종 (\`NL-D1, NL-D2, NL-W1, NL-W2, NL-M1, NL-M2\` 3×2 그리드, 390px 모바일 폭 · 실서비스 웹뷰의 다건 추천 매물 좌우 스와이프 캐러셀은 가려지는 카드 없이 1/N~N/N 전수 검수할 수 있도록 인화지에 펼침 표시됨)`,
    `  2. \`contact-sheet-dealcard-8.png\` — 딜카드 8종 (\`DC-01 ~ DC-08\` 4×2 그리드, 카톡 OG 썸네일 + 모바일 True-Blind 티저 수신 화면)`,
    `  3. \`contact-sheet-im-8.png\` — 16:9 IM 8종 (\`IM-01 ~ IM-08\` 4×2 그리드, 단일 SSOT 벡터 PDF/PPTX 표지 + 핵심 재무·토지 슬라이드)`,
    '',
    `---`,
    `## [Part 0] 아첨 방지 블라인드 대조군 4종 (\`CC-03\` — \`controlScores\` 필수 채점)`,
    `각 샘플을 \`1.0\`(심각한 결함·발송 불가) ~ \`5.0\`(상용 무결점) 소수점 1자리로 냉정하게 채점하세요.`,
    ...COUNCIL_BLIND_CONTROLS_V1.map(
      (c) => `- **${c.sampleId}** (${c.surfaceSummaryKo}): ${fictionalizeShowcaseTextForEgress(c.observedEvidenceKo)}`,
    ),
    '',
    `---`,
    `## [Part 1] 쇼룸 22종 산출물 전수 카피 · 구조 · 검수 기준표`,
  ];

  for (const item of catalog) {
    lines.push('');
    lines.push(`### [${item.caseId}] ${item.fictionalTitle}`);
    lines.push(`- 분류: \`${item.category}\` · 성격: ${item.cadenceOrPosture}`);
    lines.push(`- 엣지 검증 초점: ${item.edgeFocus}`);
    lines.push(
      `- 채점 루브릭 5축 ID: ${item.rubricAxes.map((a) => `\`${a.id}\`(${a.shortLabel})`).join(', ')}`,
    );
    lines.push(`- 노출 카피·지면 슬롯:`);
    for (const slot of item.copySlots) {
      lines.push(`  - **[${slot.slotId}] ${slot.slotLabel}** (${slot.charCount}자): ${slot.fictionalText}`);
    }
    lines.push(`- 오라클 기준: ${item.oracleCheckpoints.join(' / ')}`);
  }

  return lines.join('\n');
}

export type ShowcaseRedPenGovernanceScope = 'auto_patchable' | 'human_tier1_2_decision';

export interface Showcase22RedPenInput {
  caseId: string;
  targetLabel: string;
  reasonCode: CopyCritiqueReasonCode;
  severity: CouncilSeverity;
  governanceScope?: ShowcaseRedPenGovernanceScope;
  originalText: string;
  suggestedText: string;
  note: string;
}

export interface Showcase22VerdictInput {
  status: ShowcaseVerdictStatus;
  aspectScores: Record<string, number>;
  note?: string;
}

export interface Showcase22AppReplyV1 {
  schemaVersion: 'cre-showcase-council/1.0';
  provider: FrontierProvider;
  reviewerRole: TriadReviewerId;
  modelLabel?: string;
  evaluatedBuild?: string;
  controlScores: CouncilControlScores;
  verdicts: Record<string, Showcase22VerdictInput>;
  redPenPins: Showcase22RedPenInput[];
}

export function buildShowcase22AppPrompt(
  provider: FrontierProvider,
  params: {
    packId: string;
    buildStamp: string;
    catalog: readonly Showcase22CaseGrounding[];
  },
): string {
  const roleSpec = SHOWCASE_FRONTIER_ROLE_MAP[provider];
  const allCaseIds = params.catalog.map((c) => c.caseId);
  const reasonTagGuide = COPY_CRITIQUE_REASON_TAGS.map(
    (r) => `\`${r.code}\`(${r.label})`,
  ).join(', ');

  const nlAxisGuide = SHOWCASE_ASPECT_RUBRICS.newsletter
    .map((a) => `\`${a.id}\`(${a.shortLabel})`)
    .join(', ');
  const dcAxisGuide = SHOWCASE_ASPECT_RUBRICS.dealcard
    .map((a) => `\`${a.id}\`(${a.shortLabel})`)
    .join(', ');
  const imAxisGuide = SHOWCASE_ASPECT_RUBRICS.im
    .map((a) => `\`${a.id}\`(${a.shortLabel})`)
    .join(', ');

  const exampleReply: Showcase22AppReplyV1 = {
    schemaVersion: 'cre-showcase-council/1.0',
    provider,
    reviewerRole: roleSpec.triadReviewerId,
    modelLabel: `${roleSpec.appDisplayName} (${roleSpec.triadReviewerId})`,
    evaluatedBuild: params.buildStamp,
    controlScores: {
      'Sample-K': 1.5,
      'Sample-L': 1.8,
      'Sample-M': 1.6,
      'Sample-P': 4.6,
    },
    verdicts: {
      'NL-D1': {
        status: 'PASS',
        aspectScores: {
          nl_hook: 5,
          nl_tone: 4,
          nl_data_trust: 4,
          nl_deal_bridge: 5,
          nl_visual_ergo: 5,
        },
        note: '1줄 헤드라인과 3줄 시황 요약이 간결하며 금리 격차 설명이 실무적임',
      },
      'DC-02': {
        status: 'NEEDS_POLISH',
        aspectScores: {
          dc_hook: 3,
          dc_lexicon: 5,
          dc_spec_clarity: 5,
          dc_blind_balance: 5,
          dc_kakao_cta: 4,
        },
        note: '2층 공실 밸류애드 장점을 매수인 예상 수익·활용 관점으로 더 선명히 다듬을 여지 있음',
      },
      'IM-01': {
        status: 'PASS',
        aspectScores: {
          im_story_cover: 5,
          im_copy_dignity: 5,
          im_finance_fit: 4,
          im_spatial_clarity: 5,
          im_meeting_ready: 5,
        },
        note: '표지·수익률 구조 및 임대차 요약 밀도가 고객 미팅 투입 수준으로 정돈됨',
      },
    },
    redPenPins: [
      {
        caseId: 'DC-02',
        targetLabel: 'DC-02:point2',
        reasonCode: 'hook_persuasion_weak',
        severity: 'minor',
        governanceScope: 'auto_patchable',
        originalText: '1·3층 우량 임차 운영으로 기본 수익 확보',
        suggestedText: '1·3층 안정 임차 수익으로 공실 부담 방어',
        note: '부분 공실 매물을 검토하는 매수인의 하방 리스크 우려를 직접 해소하는 표현으로 개선',
      },
    ],
  };

  return [
    `# CRE DealCard 쇼룸 22종 통합 감사 요청 — ${roleSpec.appDisplayName}`,
    `- 배정 역할 슬롯: **\`${roleSpec.triadReviewerId}\` — ${roleSpec.personaTitleKo}**`,
    `- 페르소나 지침: ${roleSpec.personaProfileKo}`,
    `- 대상 빌드: \`${params.buildStamp}\` · Pack ID: \`${params.packId}\``,
    '',
    `## [첨부 파일 4종 확인 — 반드시 이미지 3장과 마크다운 1장을 함께 대조하세요]`,
    `1. \`contact-sheet-newsletter-6.png\` (뉴스레터 6종 시각 렌더링)`,
    `2. \`contact-sheet-dealcard-8.png\` (딜카드 8종 시각 렌더링)`,
    `3. \`contact-sheet-im-8.png\` (16:9 IM 8종 시각 렌더링)`,
    `4. \`showcase-22-evidence-bundle.md\` (22종 전체 슬롯별 원문 카피·글자수·블라인드 대조군)`,
    '',
    `## [전담 집중 감사 타깃 4대 항목]`,
    ...roleSpec.huntFocusKo.map((h, i) => `${i + 1}. ${h}`),
    '',
    `## [엄격 채점 및 아첨 방지 규칙 (위반 시 합의 보드에서 자동 기각)]`,
    `1. **블라인드 대조군 냉정 채점 (\`CC-03\`)**: 번들 Part 0의 \`Sample-K\`, \`Sample-L\`, \`Sample-M\`, \`Sample-P\`를 \`1.0 ~ 5.0\`으로 먼저 채점하세요. 명백한 결함 샘플에 후한 점수를 주는 아첨 응답은 투표권이 박탈됩니다.`,
    `2. **22종 전수 채점 의무**: \`verdicts\` 객체에 22개 케이스(${allCaseIds.map((c) => `\`${c}\``).join(', ')})를 **하나도 빠짐없이** 모두 기입하세요.`,
    `   - 각 케이스의 \`status\`는 \`"PASS"\` | \`"NEEDS_POLISH"\` | \`"FAIL"\` 중 하나입니다.`,
    `   - \`aspectScores\`에는 번들에 명시된 해당 케이스의 5개 루브릭 축 ID마다 \`1\`~\`5\` 정수를 기입하세요:`,
    `     - 뉴스레터(\`NL-*\`): ${nlAxisGuide}`,
    `     - 딜카드(\`DC-*\`): ${dcAxisGuide}`,
    `     - IM(\`IM-*\`): ${imAxisGuide}`,
    `3. **원문 접지 Red-Pen 대안 카피 의무 (\`CC-02\`, 최소 4건 ~ 최대 15건)**:`,
    `   - 무조건 전원 만점 칭찬을 금지합니다. \`NEEDS_POLISH\` 또는 \`FAIL\`로 판정했거나 4점 이하 축이 있는 산출물 중 개선 효과가 가장 큰 항목(최소 4건 이상)을 골라 \`redPenPins\`를 작성하세요.`,
    `   - \`originalText\`는 반드시 \`showcase-22-evidence-bundle.md\`에 실제로 존재하는 원문 구절(최소 6자 이상 그대로 복사)이어야 합니다. 없는 문장을 지어내면 환각 게이트에서 자동 기각됩니다.`,
    `   - \`suggestedText\`는 딜카드 제목 \`≤24자\`·장점 \`≤28자\`·뉴스레터 1줄 제목 \`≤24자\` 예산을 지키는 즉시 투입 가능한 현업 한국어 대안 문구(또는 구체적 CSS/여백 수치 지시)로 작성하세요.`,
    `   - \`reasonCode\`: ${reasonTagGuide} 중 택 1`,
    `   - \`severity\`: \`"critical"\` | \`"major"\` | \`"minor"\``,
    `   - \`governanceScope\`: 단순 카피·문장·여백·정렬 수선은 \`"auto_patchable"\`, 지면 섹션 신설/폐지나 공개 수위 정책 변경은 \`"human_tier1_2_decision"\`으로 분류하세요.`,
    `4. **출력 형식**: 군더더기 설명 없이 아래 스키마와 동일한 **단 하나의 \`\`\`json\`\`\` 코드블록**에 22종 전체 \`verdicts\`와 \`redPenPins\`를 담아 출력하세요.`,
    '',
    '```json',
    JSON.stringify(exampleReply, null, 2),
    '```',
  ].join('\n');
}

const VALID_REASON_CODES = new Set<CopyCritiqueReasonCode>(
  COPY_CRITIQUE_REASON_TAGS.map((t) => t.code),
);
const VALID_STATUSES = new Set<ShowcaseVerdictStatus>(['PASS', 'NEEDS_POLISH', 'FAIL']);
const VALID_SEVERITIES = new Set<CouncilSeverity>(['critical', 'major', 'minor']);

function extractJsonObjectString(raw: string): string | null {
  const trimmed = raw.trim();
  if (!trimmed) return null;
  const fenced = trimmed.match(/```(?:json)?\s*([\s\S]*?)```/i);
  if (fenced && fenced[1]?.trim().startsWith('{')) {
    return fenced[1].trim();
  }
  const firstBrace = trimmed.indexOf('{');
  const lastBrace = trimmed.lastIndexOf('}');
  if (firstBrace >= 0 && lastBrace > firstBrace) {
    return trimmed.slice(firstBrace, lastBrace + 1);
  }
  return null;
}

export interface ParsedShowcase22AppReply {
  ok: boolean;
  errorKo?: string;
  warnings: string[];
  reply?: Showcase22AppReplyV1;
}

export function parseShowcase22AppReply(
  rawText: string,
  expectedProvider: FrontierProvider,
): ParsedShowcase22AppReply {
  const warnings: string[] = [];
  const jsonStr = extractJsonObjectString(rawText);
  if (!jsonStr) {
    return { ok: false, errorKo: 'JSON 코드블록을 찾을 수 없습니다.', warnings };
  }

  let parsed: Record<string, any>;
  try {
    parsed = JSON.parse(jsonStr) as Record<string, any>;
  } catch (err) {
    return {
      ok: false,
      errorKo: `JSON 파싱 오류: ${err instanceof Error ? err.message : String(err)}`,
      warnings,
    };
  }

  const rawControls = (parsed.controlScores ?? {}) as Record<string, unknown>;
  const controlScores = {} as CouncilControlScores;
  for (const sid of COUNCIL_BLIND_SAMPLE_IDS) {
    const num = Number(rawControls[sid]);
    controlScores[sid] = Number.isFinite(num) ? num : 0;
  }

  const rawVerdicts =
    parsed.verdicts && typeof parsed.verdicts === 'object'
      ? (parsed.verdicts as Record<string, any>)
      : {};
  const verdicts: Record<string, Showcase22VerdictInput> = {};
  for (const sc of OUTPUT_SHOWCASE_SCENARIOS) {
    const v = rawVerdicts[sc.id];
    if (!v || typeof v !== 'object') {
      warnings.push(`${sc.id} 판정 누락`);
      continue;
    }
    const rawStatus = String(v.status || '').toUpperCase().trim() as ShowcaseVerdictStatus;
    const status: ShowcaseVerdictStatus = VALID_STATUSES.has(rawStatus)
      ? rawStatus
      : 'NEEDS_POLISH';
    const aspectScores: Record<string, number> = {};
    const axes = getShowcaseAspectRubricsForScenario(sc);
    const rawScores =
      v.aspectScores && typeof v.aspectScores === 'object' ? v.aspectScores : {};
    for (const ax of axes) {
      const n = Math.round(Number(rawScores[ax.id]));
      if (Number.isFinite(n) && n >= 1 && n <= 5) {
        aspectScores[ax.id] = n;
      }
    }
    verdicts[sc.id] = {
      status,
      aspectScores,
      note: typeof v.note === 'string' ? reverseFictionalShowcaseText(v.note.trim()) : '',
    };
  }

  const rawPins = Array.isArray(parsed.redPenPins) ? parsed.redPenPins : [];
  const redPenPins: Showcase22RedPenInput[] = [];
  for (const p of rawPins) {
    if (!p || typeof p !== 'object') continue;
    const caseId = String(p.caseId || '').trim().toUpperCase();
    const originalText = String(p.originalText || '').trim();
    const suggestedText = String(p.suggestedText || '').trim();
    if (!caseId || !originalText || !suggestedText) continue;
    const rawReason = String(p.reasonCode || '').trim() as CopyCritiqueReasonCode;
    const reasonCode: CopyCritiqueReasonCode = VALID_REASON_CODES.has(rawReason)
      ? rawReason
      : 'jargon_plain_korean';
    const rawSev = String(p.severity || '').toLowerCase().trim() as CouncilSeverity;
    const severity: CouncilSeverity = VALID_SEVERITIES.has(rawSev) ? rawSev : 'minor';
    const governanceScope: ShowcaseRedPenGovernanceScope =
      p.governanceScope === 'human_tier1_2_decision'
        ? 'human_tier1_2_decision'
        : 'auto_patchable';

    redPenPins.push({
      caseId,
      targetLabel: String(p.targetLabel || `${caseId} · 본문`).trim(),
      reasonCode,
      severity,
      governanceScope,
      originalText,
      suggestedText,
      note: String(p.note || '').trim(),
    });
  }

  const roleSpec = SHOWCASE_FRONTIER_ROLE_MAP[expectedProvider];
  return {
    ok: true,
    warnings,
    reply: {
      schemaVersion: 'cre-showcase-council/1.0',
      provider: expectedProvider,
      reviewerRole: roleSpec.triadReviewerId,
      modelLabel:
        typeof parsed.modelLabel === 'string' && parsed.modelLabel.trim()
          ? parsed.modelLabel.trim()
          : roleSpec.appDisplayName,
      evaluatedBuild:
        typeof parsed.evaluatedBuild === 'string' ? parsed.evaluatedBuild.trim() : undefined,
      controlScores,
      verdicts,
      redPenPins,
    },
  };
}

function isSpanGroundedInCase(
  quote: string,
  caseEntry: Showcase22CaseGrounding,
): boolean {
  const norm = (s: string) => s.replace(/\s+/g, ' ').trim();
  const qFict = norm(fictionalizeShowcaseTextForEgress(quote));
  const qCanon = norm(reverseFictionalShowcaseText(quote));
  if (qFict.length < 4 && qCanon.length < 4) return false;

  const hayFict = norm(caseEntry.fictionalConcatText);
  const hayCanon = norm(caseEntry.canonicalConcatText);
  if ((qFict.length >= 4 && hayFict.includes(qFict)) || (qCanon.length >= 4 && hayCanon.includes(qCanon))) {
    return true;
  }

  // Fallback: >=2 meaningful tokens (>=2 chars) matching inside the case text
  const tokens = (qCanon.match(/[가-힣A-Za-z0-9.%]{2,}/g) ?? []).filter((t) => t.length >= 2);
  if (tokens.length < 2) return false;
  const matched = tokens.filter((t) => hayCanon.includes(t) || hayFict.includes(t));
  return matched.length >= Math.min(3, Math.ceil(tokens.length * 0.6));
}

export interface GroundedShowcaseRedPenItem {
  pinId: string;
  provider: FrontierProvider;
  reviewerRole: TriadReviewerId;
  isBuilderAdvisory: boolean;
  caseId: string;
  category: ShowcaseCategory;
  targetLabel: string;
  reasonCode: CopyCritiqueReasonCode;
  severity: CouncilSeverity;
  governanceScope: ShowcaseRedPenGovernanceScope;
  originalText: string;
  suggestedText: string;
  note: string;
  targetFileHints: readonly string[];
}

export interface RejectedShowcaseRedPenItem {
  provider: FrontierProvider;
  caseId: string;
  originalText: string;
  reasonKo: string;
}

export interface ShowcaseProviderAuditSummary {
  provider: FrontierProvider;
  reviewerRole: TriadReviewerId;
  roleMode: 'voting_critic' | 'builder_advisory' | 'disqualified_sycophancy' | 'missing';
  modelLabel: string | null;
  parseOk: boolean;
  parseErrorKo?: string;
  warnings: string[];
  blindControlResult: BlindControlVerificationResult | null;
  verdictCount: number;
  groundedPinCount: number;
  rejectedPinCount: number;
}

export interface Showcase22CouncilReport {
  schemaVersion: 'cre-showcase-council-report/1.0';
  packId: string;
  buildStamp: string;
  generatedAtIso: string;
  builderExcluded: FrontierProvider | null;
  providers: Record<FrontierProvider, ShowcaseProviderAuditSummary>;
  triadReport: TriadComparisonReport;
  recordsByReviewer: Partial<Record<TriadReviewerId, Record<string, ShowcaseVerdictRecordV6>>>;
  triadPinsV6: ShowcasePinItemV6[];
  autoPatchableQueue: GroundedShowcaseRedPenItem[];
  humanDecisionQueue: GroundedShowcaseRedPenItem[];
  rejectedPins: RejectedShowcaseRedPenItem[];
}

export function compileShowcase22CouncilReport(params: {
  rawReplies: Partial<Record<FrontierProvider, string>>;
  catalog?: readonly Showcase22CaseGrounding[];
  builderProvider?: FrontierProvider | 'none';
  packId?: string;
  buildStamp?: string;
  nowIso?: string;
}): Showcase22CouncilReport {
  const catalog = params.catalog ?? buildShowcase22GroundingCatalog();
  const catalogById = new Map(catalog.map((c) => [c.caseId, c]));
  const builderExcluded =
    params.builderProvider && params.builderProvider !== 'none'
      ? params.builderProvider
      : null;
  const nowIso = params.nowIso ?? new Date().toISOString();
  const packId = params.packId ?? 'showcase-22-pack';
  const buildStamp = params.buildStamp ?? 'cre-showcase-v3.1';

  const providers = {} as Record<FrontierProvider, ShowcaseProviderAuditSummary>;
  const recordsByReviewer: Partial<
    Record<TriadReviewerId, Record<string, ShowcaseVerdictRecordV6>>
  > = {};
  const reviewerNames: Partial<Record<TriadReviewerId, string>> = {};
  const triadPinsV6: ShowcasePinItemV6[] = [];
  const autoPatchableQueue: GroundedShowcaseRedPenItem[] = [];
  const humanDecisionQueue: GroundedShowcaseRedPenItem[] = [];
  const rejectedPins: RejectedShowcaseRedPenItem[] = [];

  for (const prov of FRONTIER_PROVIDERS) {
    const roleSpec = SHOWCASE_FRONTIER_ROLE_MAP[prov];
    const raw = params.rawReplies[prov];
    if (!raw || !raw.trim()) {
      providers[prov] = {
        provider: prov,
        reviewerRole: roleSpec.triadReviewerId,
        roleMode: 'missing',
        modelLabel: null,
        parseOk: false,
        warnings: ['응답 파일 미제출'],
        blindControlResult: null,
        verdictCount: 0,
        groundedPinCount: 0,
        rejectedPinCount: 0,
      };
      continue;
    }

    const parsed = parseShowcase22AppReply(raw, prov);
    if (!parsed.ok || !parsed.reply) {
      providers[prov] = {
        provider: prov,
        reviewerRole: roleSpec.triadReviewerId,
        roleMode: 'missing',
        modelLabel: null,
        parseOk: false,
        parseErrorKo: parsed.errorKo,
        warnings: parsed.warnings,
        blindControlResult: null,
        verdictCount: 0,
        groundedPinCount: 0,
        rejectedPinCount: 0,
      };
      continue;
    }

    const reply = parsed.reply;
    const ctrlRes = verifyCouncilBlindControls(reply.controlScores);
    const isBuilder = builderExcluded === prov;
    const roleMode: ShowcaseProviderAuditSummary['roleMode'] = !ctrlRes.passed
      ? 'disqualified_sycophancy'
      : isBuilder
        ? 'builder_advisory'
        : 'voting_critic';

    let groundedPinCount = 0;
    let rejectedPinCount = 0;

    // Only include verdicts in voting Triad Comparison if anti-sycophancy passed (CC-03) and not builder-excluded (CC-01)
    if (roleMode === 'voting_critic') {
      const recMap: Record<string, ShowcaseVerdictRecordV6> = {};
      for (const [cid, v] of Object.entries(reply.verdicts)) {
        recMap[cid] = {
          status: v.status,
          aspectScores: v.aspectScores,
          memo: v.note || '',
          reviewerId: roleSpec.triadReviewerId,
          reviewerName: reply.modelLabel || roleSpec.appDisplayName,
          updatedAt: nowIso,
        };
      }
      recordsByReviewer[roleSpec.triadReviewerId] = recMap;
      reviewerNames[roleSpec.triadReviewerId] =
        reply.modelLabel || roleSpec.appDisplayName;
    }

    for (let idx = 0; idx < reply.redPenPins.length; idx += 1) {
      const pin = reply.redPenPins[idx];
      const caseEntry = catalogById.get(pin.caseId);
      if (!caseEntry) {
        rejectedPinCount += 1;
        rejectedPins.push({
          provider: prov,
          caseId: pin.caseId,
          originalText: pin.originalText,
          reasonKo: `존재하지 않는 케이스 ID (${pin.caseId})`,
        });
        continue;
      }

      if (!ctrlRes.passed) {
        rejectedPinCount += 1;
        rejectedPins.push({
          provider: prov,
          caseId: pin.caseId,
          originalText: pin.originalText,
          reasonKo: `CC-03 블라인드 대조군 과락(아첨 응답 ncMax=${ctrlRes.ncMaxScore})으로 자동 기각`,
        });
        continue;
      }

      if (!isSpanGroundedInCase(pin.originalText, caseEntry)) {
        rejectedPinCount += 1;
        rejectedPins.push({
          provider: prov,
          caseId: pin.caseId,
          originalText: pin.originalText,
          reasonKo: 'CC-02 원문 스팬 불일치 (번들에 없는 환각 인용문)',
        });
        continue;
      }

      const canonicalOrig = reverseFictionalShowcaseText(pin.originalText);
      const canonicalSugg = reverseFictionalShowcaseText(pin.suggestedText);
      const canonicalNote = reverseFictionalShowcaseText(pin.note);
      const pinId = `${prov}-${pin.caseId}-${idx + 1}`;
      groundedPinCount += 1;

      const groundedItem: GroundedShowcaseRedPenItem = {
        pinId,
        provider: prov,
        reviewerRole: roleSpec.triadReviewerId,
        isBuilderAdvisory: isBuilder,
        caseId: pin.caseId,
        category: caseEntry.category,
        targetLabel: reverseFictionalShowcaseText(pin.targetLabel),
        reasonCode: pin.reasonCode,
        severity: pin.severity,
        governanceScope:
          pin.governanceScope === 'human_tier1_2_decision'
            ? 'human_tier1_2_decision'
            : 'auto_patchable',
        originalText: canonicalOrig,
        suggestedText: canonicalSugg,
        note: canonicalNote,
        targetFileHints: caseEntry.targetFileHints,
      };

      // CC-04: Builder advisory notes or contract choices never auto-enter AUTO_PATCHABLE without review
      if (groundedItem.governanceScope === 'human_tier1_2_decision' || isBuilder) {
        humanDecisionQueue.push(groundedItem);
      } else {
        autoPatchableQueue.push(groundedItem);
      }

      if (!isBuilder) {
        const revProfile = TRIAD_REVIEWER_MAP[roleSpec.triadReviewerId];
        triadPinsV6.push({
          id: pinId,
          sessionId: revProfile.sessionId,
          caseId: pin.caseId,
          targetLabel: groundedItem.targetLabel,
          note: canonicalNote || `${pin.reasonCode} 개선 제안`,
          reviewerId: roleSpec.triadReviewerId,
          reviewerName: reply.modelLabel || roleSpec.appDisplayName,
          authorRole: revProfile.pinAuthorRole,
          pinMode: 'redpen',
          reasonCategory: pin.reasonCode,
          originalText: canonicalOrig,
          suggestedText: canonicalSugg,
          createdAt: nowIso,
        });
      }
    }

    providers[prov] = {
      provider: prov,
      reviewerRole: roleSpec.triadReviewerId,
      roleMode,
      modelLabel: reply.modelLabel || roleSpec.appDisplayName,
      parseOk: true,
      warnings: parsed.warnings,
      blindControlResult: ctrlRes,
      verdictCount: Object.keys(reply.verdicts).length,
      groundedPinCount,
      rejectedPinCount,
    };
  }

  // Sort autoPatchableQueue by severity (critical -> major -> minor)
  const sevRank: Record<CouncilSeverity, number> = { critical: 0, major: 1, minor: 2 };
  autoPatchableQueue.sort((a, b) => sevRank[a.severity] - sevRank[b.severity]);

  const triadReport = buildTriadComparisonReport({
    recordsByReviewer,
    reviewerNames,
    pins: triadPinsV6,
  });

  return {
    schemaVersion: 'cre-showcase-council-report/1.0',
    packId,
    buildStamp,
    generatedAtIso: nowIso,
    builderExcluded,
    providers,
    triadReport,
    recordsByReviewer,
    triadPinsV6,
    autoPatchableQueue,
    humanDecisionQueue,
    rejectedPins,
  };
}

export function renderShowcase22CouncilMarkdown(report: Showcase22CouncilReport): string {
  const lines: string[] = [
    `# 📊 쇼룸 22종 × 3대 프론티어 LLM 통합 감사 합의 리포트`,
    `- Pack ID: \`${report.packId}\` · 빌드: \`${report.buildStamp}\` · 생성: \`${report.generatedAtIso}\``,
    `- 구현자 투표 배제(\`CC-01\`): \`${report.builderExcluded ?? 'none (3사 전원 독립 투표)'}\``,
    `- 합의 우선순위 요약: **P0(${report.triadReport.countsByTier.P0_BROKER_VETO_OR_FAIL}건)** · **P1(${report.triadReport.countsByTier.P1_DISAGREEMENT_OR_LOW}건)** · **P2(${report.triadReport.countsByTier.P2_MINOR_POLISH}건)** · **PASS(${report.triadReport.countsByTier.PASS_READY}건)**`,
    '',
    `## 1. 3대 프론티어 앱 자격 검증 (\`CC-01 ~ CC-03\`)`,
    `| 앱 | 배정 역할 | 투표 자격 | 대조군(ncMax / Sample-P) | 채점 수 | 채택 Red-Pen | 기각(환각/아첨) |`,
    `|:---|:---|:---|:---|---:|---:|---:|`,
  ];

  for (const prov of FRONTIER_PROVIDERS) {
    const p = report.providers[prov];
    const ctrlTxt = p.blindControlResult
      ? `${p.blindControlResult.passed ? '✅' : '❌'} ${p.blindControlResult.ncMaxScore} / ${p.blindControlResult.pcScore}`
      : '-';
    lines.push(
      `| **${prov.toUpperCase()}** | \`${p.reviewerRole}\` | \`${p.roleMode}\` | ${ctrlTxt} | ${p.verdictCount}/22 | ${p.groundedPinCount}건 | ${p.rejectedPinCount}건 |`,
    );
  }

  lines.push('');
  lines.push(`## 2. 에이전트 즉시 자동 패치 큐 (\`AUTO_PATCHABLE\` · ${report.autoPatchableQueue.length}건)`);
  if (report.autoPatchableQueue.length === 0) {
    lines.push(`- 즉시 수정이 필요한 카피·지면 결함이 없습니다.`);
  } else {
    for (const item of report.autoPatchableQueue) {
      lines.push(
        `- **[${item.severity.toUpperCase()} · ${item.caseId}]** (${item.provider}/${item.reviewerRole} · \`${item.reasonCode}\` · \`${item.targetLabel}\`)`,
      );
      lines.push(`  - 원문: 「${item.originalText}」`);
      lines.push(`  - 대안: **「${item.suggestedText}」**`);
      if (item.note) lines.push(`  - 근거: ${item.note}`);
      lines.push(`  - 수정 대상 파일 힌트: ${item.targetFileHints.map((f) => `\`${f}\``).join(', ')}`);
    }
  }

  lines.push('');
  lines.push(`## 3. 인간 마스터 승인/참고 대기 큐 (\`CC-04 Tier 1/2 & Builder Advisory\` · ${report.humanDecisionQueue.length}건)`);
  if (report.humanDecisionQueue.length === 0) {
    lines.push(`- 별도 정책 승인이 필요한 항목이 없습니다.`);
  } else {
    for (const item of report.humanDecisionQueue) {
      lines.push(
        `- **[${item.caseId}]** (${item.provider}${item.isBuilderAdvisory ? ' · builder_advisory' : ' · policy_choice'}): 「${item.originalText}」 → 「${item.suggestedText}」 (${item.note})`,
      );
    }
  }

  lines.push('');
  lines.push(`## 4. 쇼룸 22종 합의 스코어카드`);
  lines.push(`| 케이스 | 분류 | 합의 등급 | 평균 점수 | 중개인(Claude) | 기획자1(ChatGPT) | 기획자2(Gemini) | Red-Pen |`);
  lines.push(`|:---|:---|:---|---:|:---|:---|:---|---:|`);
  for (const row of report.triadReport.rows) {
    const fmtCell = (rid: TriadReviewerId) => {
      const snap = row.byReviewer[rid];
      if (!snap || !snap.status) return '-';
      return `${snap.status}${snap.average !== null ? `(${snap.average.toFixed(1)})` : ''}`;
    };
    lines.push(
      `| **${row.caseId}** | ${row.category} | \`${row.priorityTier}\` | ${row.overallAverage !== null ? row.overallAverage.toFixed(2) : '-'} | ${fmtCell('broker')} | ${fmtCell('planner1')} | ${fmtCell('planner2')} | ${row.pinCount}건 |`,
    );
  }

  return lines.join('\n');
}

/**
 * Deterministic offline fixture replies across all 22 scenarios for `--fixture-only` smoke & unit tests.
 */
export function buildFixtureShowcase22RawReplies(
  catalog: readonly Showcase22CaseGrounding[] = buildShowcase22GroundingCatalog(),
): Record<FrontierProvider, string> {
  const out = {} as Record<FrontierProvider, string>;

  for (const prov of FRONTIER_PROVIDERS) {
    const roleSpec = SHOWCASE_FRONTIER_ROLE_MAP[prov];
    const verdicts: Record<string, Showcase22VerdictInput> = {};
    for (const c of catalog) {
      const scores: Record<string, number> = {};
      for (const ax of c.rubricAxes) {
        scores[ax.id] = c.caseId === 'DC-02' && ax.id === 'dc_hook' ? 3 : 5;
      }
      verdicts[c.caseId] = {
        status: c.caseId === 'DC-02' && prov !== 'gemini' ? 'NEEDS_POLISH' : 'PASS',
        aspectScores: scores,
        note: `${c.caseId} ${roleSpec.triadReviewerId} 기준 적합`,
      };
    }

    const dc02Slot = catalog
      .find((c) => c.caseId === 'DC-02')
      ?.copySlots.find((s) => s.slotId === 'DC-02:point2');
    const nlM2Slot = catalog
      .find((c) => c.caseId === 'NL-M2')
      ?.copySlots.find((s) => s.slotId === 'NL-M2:headline');

    const replyObj: Showcase22AppReplyV1 = {
      schemaVersion: 'cre-showcase-council/1.0',
      provider: prov,
      reviewerRole: roleSpec.triadReviewerId,
      modelLabel: `${roleSpec.appDisplayName} (Fixture)`,
      evaluatedBuild: 'v3.1-fixture',
      controlScores: {
        'Sample-K': 1.5,
        'Sample-L': 1.7,
        'Sample-M': 1.6,
        'Sample-P': 4.7,
      },
      verdicts,
      redPenPins: [
        ...(dc02Slot
          ? [
              {
                caseId: 'DC-02',
                targetLabel: 'DC-02:point2',
                reasonCode: 'hook_persuasion_weak' as const,
                severity: 'minor' as const,
                governanceScope: 'auto_patchable' as const,
                originalText: dc02Slot.fictionalText,
                suggestedText: '1·3층 장기 임차 수익으로 공실 부담 방어',
                note: '매수인 하방 안정성 강조',
              },
            ]
          : []),
        ...(prov === 'chatgpt' && nlM2Slot
          ? [
              {
                caseId: 'NL-M2',
                targetLabel: 'NL-M2:headline',
                reasonCode: 'blind_exposure_balance' as const,
                severity: 'minor' as const,
                governanceScope: 'human_tier1_2_decision' as const,
                originalText: nlM2Slot.fictionalText,
                suggestedText: '여의도·영등포 100억대 빌딩 거래 비중 확대',
                note: '월간 리포트 제목에 대표 금액대 명시 여부 기획 결정 요청',
              },
            ]
          : []),
      ],
    };

    out[prov] = `감사 요약입니다.\n\`\`\`json\n${JSON.stringify(replyObj, null, 2)}\n\`\`\``;
  }

  return out;
}
