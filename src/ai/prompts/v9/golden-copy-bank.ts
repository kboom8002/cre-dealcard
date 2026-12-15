/**
 * @file src/ai/prompts/v9/golden-copy-bank.ts
 * @description CRE DealCard v9 — Claude Positive Golden Copy Bank (Part A 6종 작성용 Few-Shot + Part B 6쌍 비평·수선 전용).
 *
 * 보안·회귀 원칙:
 *  - 작성(Writer) 프롬프트에는 오직 `V9_GOLDEN_EDITIONS` (Part A)만 조건 매칭 상위 2~3개 동적 주입한다.
 *  - 실패 대조쌍 `V9_CONTRAST_PAIRS` (Part B)는 작성 프롬프트에 절대 넣지 않고 비평가·수선 전용으로만 쓴다.
 */

import type { V9AudienceRole, V9Cadence, V9ToneStance } from "./editorial-matrix";

export interface GoldenEditionKey {
  cadence: "daily" | "weekly" | "monthly";
  audienceRole: V9AudienceRole;
  toneStance: V9ToneStance;
  isXlarge: boolean;
  dealState: "omitted" | "zero" | "partial_vacancy";
}

export interface GoldenEditionExemplar {
  id: string;
  key: GoldenEditionKey;
  headline: string;
  briefingBullets: [string, string, string];
  issues: ReadonlyArray<{
    issueType: string;
    ending: string;
    title: string;
    factLine: string;
    actionLine: string;
  }>;
}

export interface ContrastiveRepairPair {
  id: string;
  defects: readonly string[];
  badQuote: string;
  goldenFix: string;
  why: string;
}

export const V9_GOLDEN_EDITIONS: readonly GoldenEditionExemplar[] = [
  {
    id: "A1-daily-buyer-positive",
    key: {
      cadence: "daily",
      audienceRole: "buyer",
      toneStance: "positive",
      isXlarge: false,
      dealState: "omitted",
    },
    headline: "테헤란로 공실 3.90%, 옥석 가릴 때",
    briefingBullets: [
      "서울 오피스 평균 공실률은 3분기 5.60%로, 테헤란로보다 높습니다.",
      "10월 신규 기업대출금리는 연 4.55%로, 11월 인상 전에 집계됐습니다.",
      "상업용 빌딩의 종부세 기준은 종합부동산세법상 부속토지 공시지가입니다.",
    ],
    issues: [
      {
        issueType: "vacancy",
        ending: "E1",
        title: "테헤란로 오피스 공실률, 서울 평균 밑돌아",
        factLine: "한국부동산원 3분기 조사에서 테헤란로 오피스 공실률은 3.90%로 나타났습니다.",
        actionLine: "관심 건물의 층별 임대차 만기와 임차 업종 자료를 먼저 받아 보시길 권합니다.",
      },
      {
        issueType: "rate",
        ending: "E7",
        title: "한국은행 금통위, 11월 기준금리 인상 결정",
        factLine: "한국은행은 11월 금융통화위원회에서 기준금리를 연 3.00%에서 3.25%로 올렸습니다.",
        actionLine: "잔금 일정에 맞춰 대출 금리 확정 시점만 은행과 미리 정해 두셔도 충분합니다.",
      },
    ],
  },
  {
    id: "A2-daily-owner-negative-nodeal",
    key: {
      cadence: "daily",
      audienceRole: "owner",
      toneStance: "negative",
      isXlarge: false,
      dealState: "zero",
    },
    headline: "성수 공실 4.37%, 홍대·합정 8.39%",
    briefingBullets: [
      "한국부동산원 3분기 조사에서 천호 상가 공실률은 12.60%였습니다.",
      "한국은행 집계 10월 신규 기업대출금리는 연 4.55%입니다.",
      "국토부 실거래 기준 10월 서울 거래액의 61%가 상위 2건에 몰렸습니다.",
    ],
    issues: [
      {
        issueType: "vacancy",
        ending: "E4",
        title: "홍대·합정 상가 공실률, 성수보다 높은 수준",
        factLine: "한국부동산원 3분기 상가 공실률은 성수가 4.37%, 홍대·합정이 8.39%로 조사됐습니다.",
        actionLine: "만기가 1년 안에 돌아오는 임차인부터 재계약 의사를 미리 들어 두셔야 합니다.",
      },
      {
        issueType: "transaction",
        ending: "E6",
        title: "10월 서울 빌딩 거래, 대형 거래에 금액 쏠려",
        factLine: "국토교통부 실거래가 공개 기준 10월 서울 거래 12건 가운데 2건이 1,000억 원을 넘었습니다.",
        actionLine: "매각 시세는 평균값보다 비슷한 연면적의 개별 거래를 기준으로 삼는 편이 안전합니다.",
      },
    ],
  },
  {
    id: "A3-weekly-buyer-neutral",
    key: {
      cadence: "weekly",
      audienceRole: "buyer",
      toneStance: "neutral",
      isXlarge: false,
      dealState: "omitted",
    },
    headline: "여의도 공실 4.80%, 변수는 오른 금리",
    briefingBullets: [
      "상가는 사정이 다릅니다. 잠실·송파 3분기 공실률이 9.70%입니다.",
      "한국은행은 11월 기준금리를 0.25%p 올려 연 3.25%로 정했습니다.",
      "국회예산정책처 추계로 개정세법 세수는 5년간 약 11.7조 원 늘어납니다.",
    ],
    issues: [
      {
        issueType: "vacancy",
        ending: "E5",
        title: "여의도 오피스 3분기 임대동향, 공실은 낮은 편",
        factLine: "한국부동산원 임대동향 조사에서 3분기 여의도 오피스 공실률은 4.80%였습니다.",
        actionLine: "관심 건물의 임차인별 계약 만기와 임대료 수준을 표로 받아 보시면 좋겠습니다.",
      },
      {
        issueType: "rate",
        ending: "E2",
        title: "한국은행, 11월 기준금리 추가 인상 결정",
        factLine: "한국은행 기준금리는 7~11월 세 차례 인상으로 모두 0.75%p 올라 연 3.25%가 됐습니다.",
        actionLine: "대출 비중과 고정·변동 금리 조건을 은행 두 곳 이상에서 견줘 보실 때입니다.",
      },
      {
        issueType: "tax",
        ending: "E3",
        title: "개정세법 5년 세수 효과, 국회예산정책처 추계",
        factLine: "국회예산정책처는 개정세법 전체로 5년간 세수가 11조7,427억 원 늘 것으로 추계했습니다.",
        actionLine: "개정 조항 가운데 취득 구조에 해당하는 항목을 세무사와 추려 보는 일이 먼저입니다.",
      },
      {
        issueType: "vacancy",
        ending: "E8",
        title: "잠실·송파 중대형 상가 3분기 공실률 발표",
        factLine: "한국부동산원 집계로 잠실·송파 중대형 상가의 3분기 공실률은 9.70%입니다.",
        actionLine: "1층 임대료와 유동 인구를 평일·주말로 나눠 현장에서 보시면 판단이 쉬워집니다.",
      },
    ],
  },
  {
    id: "A4-weekly-buyer-negative-partialvacancy",
    key: {
      cadence: "weekly",
      audienceRole: "buyer",
      toneStance: "negative",
      isXlarge: false,
      dealState: "partial_vacancy",
    },
    headline: "망원 1.25%, 홍대·합정은 8.39%",
    briefingBullets: [
      "한국부동산원 3분기 상가 공실률은 같은 마포권 안에서도 차이가 뚜렷합니다.",
      "대출금리 연 4.55%는 10월, 기준금리 연 3.25%는 11월 값입니다.",
      "국회예산정책처는 개정세법 세수 효과를 5년간 약 11.7조 원으로 봅니다.",
    ],
    issues: [
      {
        issueType: "vacancy",
        ending: "E4",
        title: "망원과 홍대·합정, 같은 마포권 다른 공실률",
        factLine: "한국부동산원 3분기 조사에서 상가 공실률은 망원이 1.25%, 홍대·합정이 8.39%였습니다.",
        actionLine: "관심 건물이 어느 상권 통계에 드는지 주소 기준으로 먼저 가려 보셔야 합니다.",
      },
      {
        issueType: "rate",
        ending: "E2",
        title: "10월 기업대출금리 발표, 11월 인상분은 아직",
        factLine: "한국은행 집계 10월 신규 기업대출금리는 연 4.55%로, 11월 인상 전의 수치입니다.",
        actionLine: "대출 견적은 11월 인상 뒤 금리로 다시 받아 이자 부담을 계산해 두실 때입니다.",
      },
      {
        issueType: "tax",
        ending: "E1",
        title: "개정세법, 5년간 종부세 10.5조 원 증가 추계",
        factLine: "국회예산정책처는 개정세법 전체로 5년간 세수가 11조 7,427억 원 순증하고, 종부세는 약 10.5조 원 증가할 것으로 추계했습니다.",
        actionLine: "세제 개편 내용이 관심 건물 부속 토지의 세 부담에 미치는 영향을 취득 전 세무사와 확인해 보시길 권합니다.",
      },
    ],
  },
  {
    id: "A5-monthly-buyer-neutral",
    key: {
      cadence: "monthly",
      audienceRole: "buyer",
      toneStance: "neutral",
      isXlarge: false,
      dealState: "omitted",
    },
    headline: "거래는 줄고 값은 버틴 6개월",
    briefingBullets: [
      "8월과 9월은 거래가 3건 미만이어서 3개월 참고 중앙값으로 표시했습니다.",
      "대출금리와 기준금리의 격차는 10월에 1.55%p로 가장 넓었습니다.",
      "미 연준 기준금리 범위는 현재 연 4.00~4.25%로 한국보다 높습니다.",
    ],
    issues: [
      {
        issueType: "transaction",
        ending: "E6",
        title: "10월 강남권 거래, 세 건 중 한 건은 노후 빌딩",
        factLine: "국토교통부 실거래가 기준 10월 강남권 거래 9건 가운데 3건이 준공 30년을 넘긴 건물입니다.",
        actionLine: "매입가를 견줄 때는 준공 연도와 리모델링 이력이 비슷한 사례끼리 묶어 보는 편이 정확합니다.",
      },
      {
        issueType: "urban",
        ending: "E3",
        title: "서울시 위원회, 6개 지구단위계획 수정가결",
        factLine: "서울시 도시·건축공동위원회는 신사역 120m 빌딩과 풍납동 33층 계획 등 6건을 수정가결했습니다.",
        actionLine: "관심 건물이 해당 구역 안에 드는지, 결정 고시가 났는지 확인하는 일이 먼저입니다.",
      },
    ],
  },
  {
    id: "A6-monthly-owner-negative-xlarge-lowsample-nodeal",
    key: {
      cadence: "monthly",
      audienceRole: "owner",
      toneStance: "negative",
      isXlarge: true,
      dealState: "zero",
    },
    headline: "판교 4.10%, 분당역세권은 10.91%",
    briefingBullets: [
      "분당·판교 오피스 공실률은 한국부동산원 3분기 조사에서 4.10%였습니다.",
      "대출금리와 기준금리의 격차는 10월에 가장 컸습니다. 잠정치 기준입니다.",
      "최근 3개월 분당 빌딩 거래는 4건뿐이라 시세로 삼기 어렵습니다.",
    ],
    issues: [
      {
        issueType: "vacancy",
        ending: "E8",
        title: "분당역세권 오피스, 공실률 두 자릿수 기록",
        factLine: "한국부동산원 3분기 조사에서 분당역세권 오피스 공실률은 10.91%로 나타났습니다.",
        actionLine: "주요 임차인의 계약 만기를 달력에 적어 두시면 재계약 협의가 한결 수월해집니다.",
      },
      {
        issueType: "transaction",
        ending: "E5",
        title: "최근 분당 빌딩 거래, 건수 적고 가격 차 커",
        factLine: "국토교통부 실거래가 기준 최근 3개월 거래는 4건이고, 평당가 편차가 크게 벌어졌습니다.",
        actionLine: "매각을 검토하신다면 중앙값보다 비슷한 개별 사례를 놓고 희망가를 정하시면 좋겠습니다.",
      },
    ],
  },
];

/** Part B: 비평가·수선기 전용 대조쌍 (작성 프롬프트 주입 절대 금지) */
export const V9_CONTRAST_PAIRS: readonly ContrastiveRepairPair[] = [
  {
    id: "B1-subject-predicate",
    defects: ["SUBJECT_PREDICATE_MISMATCH", "SLOT_ROLE"],
    badQuote: "한국은행은 11월 기준금리를 연 3.25%로 올려 인수 대출 이자 부담을 따져야 합니다.",
    goldenFix: "한국은행은 11월 기준금리를 0.25%p 올려 연 3.25%로 정했습니다.",
    why: "사실 문장(기관 주어)과 자문 문장(독자 주어)을 분리하고 수준(연 3.25%)·변화(0.25%p)를 구분.",
  },
  {
    id: "B2-negative-headline-contrast",
    defects: ["ROLE_TONE_DRIFT", "SLOT_ROLE"],
    badQuote: "성수 상가 공실 4.37%",
    goldenFix: "성수 공실 4.37%, 천호 9.49%",
    why: "negative 호 표지는 양호 수치 단독 배치 금지 — 반드시 취약 수치와 대비해 취약 쪽으로 종결.",
  },
  {
    id: "B3-cre-tax-base",
    defects: ["FRAGMENT", "LAW_TERM", "ROLE_TONE_DRIFT"],
    badQuote: "보유 건물의 공시가격을 확인해 보시기 바랍니다.",
    goldenFix: "상업용 빌딩 종부세는 부속토지 별도합산(80억 원 초과) 기준이므로, 관심 건물 토지 과세가격을 세무사와 확인하시길 권합니다.",
    why: "순수 비주거 건물 자체는 종부세 제외. 부속토지 공시가격(개별공시지가×과세면적) 별도합산 80억 초과 기준.",
  },
  {
    id: "B4-multi-project-scope",
    defects: ["SCOPE_ATTRIBUTION", "SUBJECT_PREDICATE_MISMATCH", "NON_SEQUITUR"],
    badQuote: "서울시는 풍납동에 33층 아파트를 짓고 현금 공공기여 약 1,572억 원을 확보할 계획입니다.",
    goldenFix: "서울시 도시·건축공동위원회는 풍납동 33층 공동주택 계획 등 6건을 수정가결했습니다. 현금 공공기여 약 1,572억 원은 신사역·강남구청역 사업 합계입니다.",
    why: "서울시는 심의·수정가결 주체이지 시공 주체가 아니며, 3개 사업 현금 공공기여 합계를 풍납동 단독에 귀속 금지.",
  },
  {
    id: "B5-rate-level-vs-delta",
    defects: ["LEVEL_DELTA_TIME"],
    badQuote: "11월 기준금리 인상분(연 3.25%) 반영 전 수치입니다.",
    goldenFix: "11월 26일 기준금리 0.25%p 인상(연 3.00%→3.25%) 전 수치입니다.",
    why: "인상분은 변동폭(0.25%p), 연 3.25%는 인상 후 금리 수준.",
  },
  {
    id: "B6-xlarge-no-parens-low-sample",
    defects: ["FRAGMENT", "LEXICON_UNIT", "SCOPE_ATTRIBUTION"],
    badQuote: "10월 기업대출금리(잠정)는 4.55%로 … 4건의 참고 중앙값은 3,497만 원입니다.",
    goldenFix: "10월 신규 기업대출금리는 연 4.55%입니다. 아직 잠정치입니다. 최근 3개월 거래는 4건뿐이라 시세로 삼기 어렵습니다.",
    why: "큰글씨 호는 괄호 복합어 대신 짧은 두 문장, 금리에 '연' 표기, n=4는 대표 시세처럼 단정 금지.",
  },
];

/**
 * 발행 조건(`cadence 4 + audienceRole 3 + toneStance 2 + isXlarge 1`)에 가장 가까운
 * Part A 골든 호 2개를 선택해 작성 프롬프트에 동적 주입한다.
 */
export function pickV9GoldenExemplars(
  key: {
    cadence: V9Cadence;
    audienceRole: V9AudienceRole;
    toneStance: V9ToneStance;
    isXlarge?: boolean;
  },
  count = 2,
): GoldenEditionExemplar[] {
  const normCadence = key.cadence === "special" ? "daily" : key.cadence;
  const isXlarge = Boolean(key.isXlarge);
  const score = (e: GoldenEditionExemplar): number =>
    (e.key.cadence === normCadence ? 4 : 0) +
    (e.key.audienceRole === key.audienceRole ? 3 : 0) +
    (e.key.toneStance === key.toneStance ? 2 : 0) +
    (e.key.isXlarge === isXlarge ? 1 : 0);

  return [...V9_GOLDEN_EDITIONS]
    .sort((a, b) => score(b) - score(a))
    .slice(0, Math.max(1, Math.min(3, count)));
}
