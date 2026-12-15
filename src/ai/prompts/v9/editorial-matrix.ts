/**
 * @file src/ai/prompts/v9/editorial-matrix.ts
 * @description CRE DealCard v9 — Claude 자문·종결어미 다양화 매트릭스 + 결정론적 편성표(SlotPlan) 생성기.
 *
 * 핵심 원칙:
 *  - "반복하지 마라"를 프롬프트에 적는 대신, 생성 전에 코드가 슬롯별 `angle`과 `ending(E1~E8)`을
 *    호 안에서 겹치지 않게 사전 배정(`slotPlan`)한다.
 *  - 이슈 제목(`issue.title`)과 자문(`issue.actionLine`)에는 통계 수치(%·금액)를 배정하지 않아
 *    동일 수치 3~4중 반복을 구조적으로 차단한다.
 */

export type V9Cadence = "daily" | "weekly" | "monthly" | "special";
export type V9AudienceRole = "buyer" | "owner";
export type V9ToneStance = "positive" | "neutral" | "negative";
export type V9IssueType =
  | "vacancy"
  | "vacancy_low"
  | "retail_sales"
  | "rate"
  | "tax_holding"
  | "tax_inheritance"
  | "urban"
  | "transaction";
export type V9ActionEndingId = "E1" | "E2" | "E3" | "E4" | "E5" | "E6" | "E7" | "E8";

export interface ActionEndingSpec {
  id: V9ActionEndingId;
  character: string;
  pattern: string;
  detectRe: RegExp;
}

export const V9_ACTION_ENDINGS: readonly ActionEndingSpec[] = [
  { id: "E1", character: "권유", pattern: "~해 보시길 권합니다", detectRe: /권합니다\.?$/ },
  { id: "E2", character: "시점", pattern: "~하실 때입니다", detectRe: /때입니다\.?$/ },
  { id: "E3", character: "우선순위", pattern: "~하는 일이 먼저입니다", detectRe: /(?:먼저|부터)입니다\.?$/ },
  { id: "E4", character: "당위", pattern: "~해 두셔야 합니다", detectRe: /셔야\s*합니다\.?$/ },
  { id: "E5", character: "제안", pattern: "~하시면 좋겠습니다", detectRe: /좋겠습니다\.?$/ },
  {
    id: "E6",
    character: "판단",
    pattern: "~하는 편이 안전합니다·정확합니다·유리합니다",
    detectRe: /편이\s*(?:안전|정확|유리)합니다\.?$/,
  },
  {
    id: "E7",
    character: "한정",
    pattern: "~만 해 두셔도 충분합니다 / ~하시면 됩니다",
    detectRe: /(?:충분합니다|면\s*됩니다)\.?$/,
  },
  {
    id: "E8",
    character: "효과",
    pattern: "~해 두시면 ~이 쉬워집니다·수월해집니다",
    detectRe: /(?:쉬워|수월해|빨라)집니다\.?$/,
  },
] as const;

export const V9_TONE_PREFERRED_ENDINGS: Record<V9ToneStance, readonly V9ActionEndingId[]> = {
  positive: ["E1", "E7", "E8", "E5"],
  neutral: ["E2", "E3", "E5", "E6"],
  negative: ["E4", "E6", "E3", "E2"],
};

export interface ActionAngleSpec {
  primary: string;
  alt: string;
  sample: string;
}

export const V9_ACTION_ANGLES: Record<V9AudienceRole, Record<V9IssueType, ActionAngleSpec>> = {
  buyer: {
    vacancy: {
      primary:
        "권역 편차 대응 실사 — 같은 권역에서도 공실 격차가 큰 만큼, 관심 건물의 임차인별 계약 만기와 임대료, 공실 이력을 직접 확인",
      alt: "상권 귀속·현장 동선 확인 — 관심 건물이 어느 상권 통계에 속하는지 주소로 확인하고, 1층 점포의 공실 기간과 평일·주말 유동 인구를 현장에서 점검(앞 문장의 서울 평균 비교를 다시 반복 금지)",
      sample: "같은 권역이라도 공실 편차가 큰 만큼, 관심 건물은 임차인별 만기와 임대료부터 받아 보시길 권합니다.",
    },
    vacancy_low: {
      primary:
        "저공실 권역 수익성 검증 — 빈 공간이 드문 권역일수록 기존 임차인의 계약 만기와 현행 임대료 수준이 수익률을 좌우하므로 임대차 내역(렌트롤)부터 확인",
      alt: "우량 임차인 유지력 점검 — 저공실 상권일수록 임차인 업종 구성과 계약 갱신 여력을 사전에 살피기",
      sample: "공실이 드문 권역일수록 기존 임차인의 계약 만기와 현행 임대료 자료부터 받아 보실 때입니다.",
    },
    retail_sales: {
      primary:
        "매출 업종 매칭 실사 — 상권 매출을 이끄는 핵심 업종이 관심 건물의 저층부 입점 업종과 맞물리는지 확인",
      alt: "상권 소비 시간대와 주력 업종에 맞춰 저층부 임대 구성을 사전 점검",
      sample: "매입을 검토하신다면 해당 상권에서 매출이 탄탄한 업종이 저층부에 들어올 수 있는지 먼저 살펴보시길 권합니다.",
    },
    rate: {
      primary:
        "인수 금융 조건 비교 — 은행 두 곳 이상에서 대출 견적을 받아 대출 가능 금액과 담보인정비율(LTV), 고정·변동 금리, 잔금 전 금리 확정 시점을 함께 따져 보기('비교 시 ... 비교'·'대출 ... 대출'·'담보 비중'·'대출 한도(LTV)' 금지)",
      alt: "기준금리 변동을 반영한 신규 담보대출 견적을 다시 받아 순임대수익 대비 이자 부담을 계산",
      sample: "인수 대출 견적을 받으실 때 대출 가능 금액과 담보인정비율(LTV), 고정·변동 금리, 잔금 전 금리 확정 시점을 함께 따져 보실 때입니다.",
    },
    tax_holding: {
      primary:
        "취득 전 부속토지 세 부담 점검 — 주택·실거주 중심 개편이지만 개정세법의 종부세 변화가 관심 건물 부속 토지에도 영향을 주는지 취득 전 세무사와 확인(원문에 없는 '6월 1일 전'·'80억 공제'·'비주거 건물 제외,' 개조식 압축 금지)",
      alt: "개정 세목이 주택분인지 상업용 부속토지분인지 구분해 예상 보유세 변화를 세무사와 사전 계산",
      sample:
        "주택 중심 개편이지만 관심 건물 부속 토지에도 영향이 있는지 취득 전 세무사와 확인해 보시길 권합니다.",
    },
    tax_inheritance: {
      primary:
        "취득 명의·승계 사전 상의 — 장기 보유와 승계를 염두에 두신다면 계약 전에 개인·법인 어느 명의로 취득할지와 건물 가액 평가 기준을 세무사와 미리 상의(종부세 별도합산으로 건너뛰지 말 것)",
      alt: "취득 단계부터 가족 지분 구조와 장기 승계 세 부담을 세무 전문가와 함께 점검",
      sample:
        "장기 보유와 승계를 염두에 두신다면 계약 전에 개인·법인 취득 명의부터 세무사와 정해 두시길 권합니다.",
    },
    urban: {
      primary:
        "개발·인허가 후속 확인 — 대규모 정비·지구단위구역은 사업지와의 거리 및 결정 고시 여부를, 단일 필지(예: 성수동2가 1,289㎡) 조건부 가결은 가결 조건·후속 인허가와 주변 신규 공급 시점을 확인(앞 문장의 '조건부 가결·용적률 560%' 단순 반복 금지)",
      alt: "높이·용적률 완화가 관심 건물 일대의 개발 여력과 배후 임차 수요에 미치는 영향 확인",
      sample: "인근 매물을 보신다면 가결 조건과 후속 인허가 진행 상황, 주변 공급 시점을 함께 확인해 두셔야 합니다.",
    },
    transaction: {
      primary: "비교 사례 선별 — 연면적·준공 연도·리모델링 이력이 비슷한 개별 거래와 대조",
      alt: "표본이 적은 달의 값은 시세 단정 대신 협상 참고 자료로만 활용",
      sample: "매입가를 견줄 때는 준공 연도와 리모델링 이력이 비슷한 사례끼리 묶어 보는 편이 정확합니다.",
    },
  },
  owner: {
    vacancy: {
      primary:
        "고공실 상권 임차인 방어 — 보유 건물 임차인의 계약 만기와 재계약 의사를 미리 확인하고 유지 전략을 준비(근거 없는 '이달 안에'·미확인 타 지역 보유 단정 금지)",
      alt: "주변 공실 증가에 대비해 임차인별 잔여 기간과 임대 조건 조정 여지를 선제적으로 정리",
      sample: "임차인의 계약 만기와 재계약 의사를 미리 확인해 두시면 공실 위험에 한결 여유 있게 대응하실 수 있습니다.",
    },
    vacancy_low: {
      primary:
        "극저공실(<3%) 임대료 현실화 — 빈 점포가 드문 상권인 만큼, 재계약 시 주변 임대료 시세와 견주어 임대 조건과 우량 업종 구성을 점검(저공실에 '공실 층'·'무상임대/렌트프리 조정' 권유 절대 금지!)",
      alt: "탄탄한 배후 수요를 바탕으로 만기 도래 매장의 임대료 현실화 여력과 임차인 업종 재편을 검토",
      sample: "공실이 거의 없는 상권인 만큼, 재계약 때 주변 임대료 시세와 견주어 임대 조건을 점검해 보실 만합니다.",
    },
    retail_sales: {
      primary:
        "상권 주력 업종 맞춤 임차 구성 — 재계약을 앞두셨다면 우리 상권에서 매출이 탄탄한 업종이 무엇인지 살펴 보유 건물의 임차인 구성을 점검(원문에 없는 '무상임대 재설계' 억지 연결 금지)",
      alt: "상권 내 소비 업종 흐름에 맞춰 저층부 업종 배치와 재임대 전략을 검토",
      sample: "재계약을 앞두셨다면 상권에서 매출이 늘어나는 업종 흐름에 맞춰 임차인 구성을 점검해 보실 때입니다.",
    },
    rate: {
      primary:
        "대환·만기 구조 정리 — 보유 건물 담보대출의 만기와 금리 유형, 중도상환 수수료를 정리하고 만기가 가까우면 대환 조건부터 받아 보기(어휘는 '대환'으로 통일 · '조건...조건' 중복 및 주어 빠진 '임박 시' 금지)",
      alt: "대출이자와 현행 임대수익 차이를 다시 계산해 현금흐름 여력을 점검",
      sample: "보유 건물 담보대출의 만기일과 금리 유형, 중도상환 수수료를 미리 정리해 대환 조건부터 받아 두시길 권합니다.",
    },
    tax_holding: {
      primary:
        "보유세 변화 세무사 사전 확인 — 주택·실거주 중심 개편이지만 보유 건물 부속 토지의 세 부담에도 영향이 있는지 세무사와 미리 확인(원문에 없는 '6월 1일 전'·'비주거 건물 빼고'·'80억 초과' 개조식 압축 절대 금지)",
      alt: "개정 세목이 주택분인지 상업용 부속토지분인지 구분해 보유 건물 세 부담 변화를 세무사와 점검",
      sample:
        "주택 중심 개편이지만 보유 건물 부속 토지에도 영향이 있는지 세무사와 미리 확인해 두시는 일이 먼저입니다.",
    },
    tax_inheritance: {
      primary:
        "자녀 승계·증여 계획 상의 — 승계를 계획하신다면 증여와 상속을 어떻게 나눌지, 건물 가액을 어떤 기준으로 평가받는지 세무사와 미리 상의('증여·상속 비중'·'상증세법 평가기간 시가' 압축 조어 및 '승계일'·별도합산 혼입 금지)",
      alt: "장기 승계를 준비하신다면 평가기준일 시가 산정 방식과 증여 일정을 세무 전문가와 차분히 검토",
      sample:
        "승계를 계획하신다면 증여와 상속을 어떻게 나눌지, 건물 가액 평가 기준을 세무사와 미리 상의해 두시길 권합니다.",
    },
    urban: {
      primary: "구역 편입 여부 확인 — 보유 건물의 변경 구역 편입 및 용도·높이 완화 여지 확인",
      alt: "인근 신규 공급 계획이 보유 건물 임대 경쟁력에 미치는 영향 점검",
      sample: "보유 건물이 변경 구역에 드는지만 구청 도시계획과에 확인해 두셔도 충분합니다.",
    },
    transaction: {
      primary:
        "개별 실거래 기준 시세 가늠 — 대형 거래가 낀 총액 통계보다, 보유 빌딩과 규모·입지가 비슷한 개별 실거래 사례로 내 건물 시세를 가늠(모호한 '계약 전에' 표현 금지)",
      alt: "보유를 이어 갈 때의 임대수익과 매각 대안을 나란히 비교",
      sample: "총액 통계보다 보유 빌딩과 규모·입지가 비슷한 개별 실거래 사례로 시세를 가늠하는 편이 정확합니다.",
    },
  },
};

export const V9_EDITION_STEM_CAPS: ReadonlyArray<{ label: string; re: RegExp; max: number }> = [
  { label: "집계", re: /집계(?:했|됐|한|된|입)/g, max: 1 },
  { label: "수 있습니다", re: /수\s*있습니다/g, max: 1 },
  { label: "가늠", re: /가늠/g, max: 1 },
  { label: "점검", re: /점검/g, max: 1 },
  { label: "시기 바랍니다", re: /시기\s*바랍니다/g, max: 1 },
  { label: "대표님은/건물주께서는/독자께서는", re: /(?:대표님|건물주|독자|소유주)(?:은|께서는|에게는)/g, max: 1 },
  { label: "확인", re: /확인/g, max: 2 },
];

export const V9_LEXICON_REPLACEMENTS: ReadonlyArray<{ bad: RegExp; standard: string }> = [
  { bad: /임대\s*여력/g, standard: "임대수익" },
  { bad: /승계세/g, standard: "상속·증여세" },
  { bad: /공실기/g, standard: "공실 기간" },
  { bad: /잠정금리/g, standard: "기업대출금리(잠정)" },
  { bad: /미산출됐습니다/g, standard: "산출하지 못했습니다" },
  { bad: /이자\s*버퍼/g, standard: "이자·운영자금" },
  { bad: /담보\s*비중/g, standard: "대출 가능 금액과 담보인정비율(LTV)" },
];

/**
 * 호 안에서 자문 종결어미(E1~E8)가 절대 겹치지 않도록 결정론적으로 배정한다.
 */
export function assignActionEndingsV9(
  count: number,
  tone: V9ToneStance,
  seed: number,
): ActionEndingSpec[] {
  const pref = V9_TONE_PREFERRED_ENDINGS[tone];
  const allIds = V9_ACTION_ENDINGS.map((e) => e.id);
  const rest = allIds.filter((id) => !pref.includes(id));
  const r = ((seed % pref.length) + pref.length) % pref.length;
  const orderedIds = [...pref.slice(r), ...pref.slice(0, r), ...rest].slice(0, count);
  return orderedIds.map(
    (id) => V9_ACTION_ENDINGS.find((e) => e.id === id) ?? V9_ACTION_ENDINGS[0],
  );
}

/**
 * 이슈의 채널·제목·요약에서 6대 자문 유형(`vacancy`/`rate`/`tax_holding`/`tax_inheritance`/`urban`/`transaction`)을 분류한다.
 */
export function inferV9IssueType(issue: {
  channel?: string;
  title?: string;
  brief?: string;
}): V9IssueType {
  const text = `${issue.title ?? ""} ${issue.brief ?? ""}`;
  if (
    issue.channel === "tax_policy" ||
    issue.channel === "tax_wealth" ||
    /종부세|상속세|증여세|세수|세제|세법|보유세|상증세|OECD/i.test(text)
  ) {
    // 개정세법·종부세·보유세 중심이면 tax_holding, OECD 상속·증여세 중심이면 tax_inheritance로 엄격 분리
    if (/종부세|종합부동산세|개정세법|11조\s*7,?427억|별도합산/.test(text)) {
      return "tax_holding";
    }
    if (/상속·?증여세|상속세|증여세|상증세|OECD/i.test(text)) {
      return "tax_inheritance";
    }
    return "tax_holding";
  }
  if (
    issue.channel === "macro_finance" ||
    issue.channel === "economy_finance" ||
    /기준금리|대출금리|국고채|금통위|연준|Fed|FOMC|본\s*PF|차환|대환/i.test(text)
  ) {
    return "rate";
  }
  if (/지구단위|도시·건축|수정\s*가결|조건부\s*가결|재건축|정비구역|역세권\s*활성화|용적률|공공기여|풍납동|공동주택\s*계획|업무시설\s*계획|33층|59층|20층/.test(text)) {
    return "urban";
  }
  if (/CBRE|매출\s*(?:비중|분석|추정|동향)|60%|41%/i.test(text)) {
    return "retail_sales";
  }
  if (/공실률|상권|임대동향|임대가격|폐업|리테일/.test(text)) {
    const hasUltraLow = /(?:\b0\.\d+%|\b1\.\d+%|극저공실|서울\s*최저)/.test(text);
    const hasHighContrast = /(?:8\.\d+%|9\.[0-8]\d*%|1[0-9]\.\d+%|2[0-9]\.\d+%)/.test(text);
    if (hasUltraLow && !hasHighContrast) {
      return "vacancy_low";
    }
    return "vacancy";
  }
  return "transaction";
}

export interface V9IssueSlotPlan {
  issueIndex: number;
  issueId: string;
  issueType: V9IssueType;
  angle: string;
  timeframeCue: string;
  ending: ActionEndingSpec;
  titleChars: [number, number];
  factChars: [number, number];
  actionChars: [number, number];
}

export interface V9EditionSlotPlan {
  headlineChars: [number, number];
  headlineFormula: string;
  briefingChars: [number, number];
  briefingRoles: [string, string, string];
  issues: V9IssueSlotPlan[];
}

/**
 * 생성 전 단계에서 호 전체의 편성표(SlotPlan)를 결정론적으로 조립한다.
 */
export function buildV9EditionSlotPlan(params: {
  cadence: V9Cadence;
  audienceRole: V9AudienceRole;
  toneStance: V9ToneStance;
  isXlarge?: boolean;
  isLowSampleMonthlyTx?: boolean;
  preferredRegions?: readonly string[];
  issues: ReadonlyArray<{ id: string; channel?: string; title?: string; brief?: string }>;
  seed?: number;
}): V9EditionSlotPlan {
  const isXlarge = Boolean(params.isXlarge);
  const headlineChars: [number, number] = isXlarge
    ? [14, 26]
    : params.cadence === "monthly"
      ? [15, 24]
      : [15, 24];

  const prefStr = (params.preferredRegions ?? []).join(" ");
  const isNonSeoulRegion =
    /(?:분당|판교|성남|수원|용인)/.test(prefStr) &&
    !/(?:서울|강남|서초|용산|성수|마포|강동|여의도|송파)/.test(prefStr);
  const includesGangdong = /강동|천호/.test(prefStr);
  const regionHint = (params.preferredRegions ?? []).slice(0, 2).join("·") || "핵심 권역";
  const headlineFormula =
    params.toneStance === "negative"
      ? `[${regionHint} 1순위 권역 중심] "${isNonSeoulRegion ? "판교 오피스 4.10%, 분당역세권 10.91%" : "양호 A 공실 X%, 취약 B는 Y%"}" (반드시 자산유형 또는 '공실' 명사·공식 상권명 엄수 · 표지 수치는 반드시 issues[] 중 1개 이상 factLine에도 1회 해설)`
      : params.toneStance === "positive"
        ? `[${regionHint} 1순위 권역 중심] "A 공실 X%, B는 Y%" (원문에 없는 '선별 기준은 업종' 창작 금지 · 반드시 원문 입지 대비 수치 사용 · 표지 수치는 issues[0].factLine에 반드시 해설)`
        : params.cadence === "monthly"
          ? `[${regionHint} 1순위 상업용 권역 중심] "[권역 오피스/상가 공실 X%], 변수는 [부담 요인]" (주거용 '공동주택' 표지 금지 · 표지 수치는 briefing과 본문 issues[] 모두에 등장해야 함)`
          : `[${regionHint} 1순위 권역 중심] "[이슈01 핵심 권역·지표 X%], 변수는 [부담 요인]" (반드시 '공실'/'금리' 등 지표 명사 포함 · 표지 수치는 반드시 issues[0].factLine에 해설)`;

  const briefingChars: [number, number] = isXlarge ? [30, 50] : [30, 52];
  const briefingRoles: [string, string, string] =
    params.cadence === "monthly"
      ? [
          params.isLowSampleMonthlyTx
            ? `차트01 풀이 (권역명+통건물+10월 거래 명시, 34~52자 · DB 필터 문구 '5억 이상·해제 제외' 삽입 금지): '전월 M건에서 10월 1건으로 줄어 단월 평당가는 산출하지 않았습니다.' 또는 '10월 거래 1건, 3개월 4건이라 연면적 평당가는 참고용입니다.'`
            : `차트01 풀이 (권역명+통건물+10월 거래 명시, 34~52자): '10월 통건물 거래는 전월보다 N건 줄어 M건이며, 표본이 적어 연면적 평당가는 참고용입니다.'('거래는 ... 참고값입니다' 단절 금지)`,
          "차트02 풀이 (반드시 1문장 36~52자): '10월 예금은행 신규 기업대출금리(잠정)는 연 4.55%로 당시 기준금리(연 3.00%)보다 1.55%p 높았습니다.' 또는 '11월 인상 전 수치입니다.'(1.55%p 쓸 때 반드시 '당시 기준금리(연 3.00%)' 병기 · '인상 전' 띄어쓰기 유지)",
          isNonSeoulRegion
            ? "차트 밖 핵심 사실 (34~50자): 서울 평균만 단독 표기 절대 금지 — 반드시 분당·판교 4.10%와 서울 평균(5.38%) 또는 분당역세권(10.91%)을 함께 제시"
            : includesGangdong
              ? "차트 밖 핵심 사실 (34~50자): 강동(천호 9.49%) 등 설정 권역 중심 공실 수치와 표지 연결 사실 1문장"
              : "차트 밖 핵심 사실 (34~50자): 표지 및 이슈와 직결되는 기관·시점·구체 수치 사실 1문장(오피스 5.38%·상가 9.90% 혼재 시 자산유형 명시 · 원문에 없는 '2024년' 추가 금지)",
        ]
      : [
          "시장 (30~48자): 표지 수치의 비교 기준(서울 오피스/중대형 상가 평균 등 자산유형 명시) 또는 강동·설정 권역 포함 공실 비교 사실",
          "금융 (30~48자): 금리·대출 사실 1개(수준 연 %·변화 %p·누적 기간 엄격 구분, 자문 섞지 말 것)",
          "세제·정책·권역 (30~48자): 이슈 03과 같은 세목/주제의 기관·구체 수치 사실 1개('10월 브이플렉스'·'보유세 12위 vs 상속·증여세 1위' 불일치·OECD 2회 중복·한국 수치 누락 금지)",
        ];

  const monthlyTimeframes =
    params.audienceRole === "buyer"
      ? ["매입 검토 시", "대출 심사 전에", "취득 전", "현장 실사 시", "계약 검토 시"]
      : ["재계약 전", "만기 연장 전", "세무 상담 시", "보유 점검 시", "시세 점검 시"];
  const weeklyTimeframes =
    params.audienceRole === "buyer"
      ? ["임대차 실사 시", "인수 금융 검토 시", "취득 검토 시", "현장 답사 시", "세무 상담 시"]
      : ["임대차 점검 시", "대출 점검 시", "시세 점검 시", "재계약 준비 시", "세무 상담 시"];

  const seed =
    params.seed ??
    params.issues.reduce((acc, u, idx) => acc + u.id.length * (idx + 3), 0) +
      (params.audienceRole === "owner" ? 7 : 1);
  const assignedEndings = assignActionEndingsV9(params.issues.length, params.toneStance, seed);
  const seenTypeCount = new Map<V9IssueType, number>();

  const issuePlans: V9IssueSlotPlan[] = params.issues.map((issue, idx) => {
    const issueType = inferV9IssueType(issue);
    const prevCount = seenTypeCount.get(issueType) ?? 0;
    seenTypeCount.set(issueType, prevCount + 1);
    const angleSpec = V9_ACTION_ANGLES[params.audienceRole][issueType];
    const angle = prevCount === 0 ? angleSpec.primary : angleSpec.alt;
    const timeframePool = params.cadence === "monthly" ? monthlyTimeframes : weeklyTimeframes;
    const timeframeCue =
      issueType === "tax_holding"
        ? params.audienceRole === "buyer"
          ? "취득 전 세무 상담 시"
          : "보유세 점검 시"
        : issueType === "tax_inheritance"
          ? "승계 계획 수립 시"
          : timeframePool[idx % timeframePool.length];

    return {
      issueIndex: idx,
      issueId: issue.id,
      issueType,
      angle,
      timeframeCue,
      ending: assignedEndings[idx] ?? V9_ACTION_ENDINGS[idx % V9_ACTION_ENDINGS.length],
      titleChars: isXlarge ? [16, 25] : [18, 28],
      factChars: isXlarge ? [38, 60] : [42, 66],
      actionChars: isXlarge ? [36, 58] : [40, 62],
    };
  });

  return {
    headlineChars,
    headlineFormula,
    briefingChars,
    briefingRoles,
    issues: issuePlans,
  };
}
