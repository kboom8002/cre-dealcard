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
      primary: "임대차 구성 실사 — 관심 건물의 임차인별 만기·임대료·업종 자료 확인",
      alt: "상권 귀속·현장 동선 확인 — 주소 기준 통계 권역 구분 및 평일·주말 1층 유동 확인",
      sample: "관심 건물의 층별 임대차 만기와 임차 업종 자료를 먼저 받아 보시길 권합니다.",
    },
    rate: {
      primary: "인수 금융 구조 — 대출 비중, 고정·변동 금리, 잔금 전 금리 확정 시점 비교",
      alt: "최신 기준금리 인상 반영 후 은행별 신규 대출 견적 및 이자 부담 재계산",
      sample: "대출 비중과 고정·변동 금리 조건을 은행 두 곳 이상에서 견줘 보실 때입니다.",
    },
    tax_holding: {
      primary:
        "취득 전 토지분 종부세 확인(반드시 60자 이내 1문장) — '비주거 건물분 제외, 6월 1일 전 소유자별 전국 별도합산 토지 80억 원 초과 여부' 확인",
      alt: "개정 세목의 주택분·비주거 부속토지분을 구분해 소유자별 전국 별도합산 80억 원 초과 여부를 60자 이내로 안내",
      sample:
        "비주거 건물은 제외이니 6월 1일 전 소유자별 전국 별도합산 토지 80억 원 초과 여부를 확인하실 때입니다.",
    },
    tax_inheritance: {
      primary:
        "취득 명의·승계 사전 점검 — 개인·법인 어느 명의로 취득할지와 향후 상속·증여 시가 평가 기준을 세무사와 상의(종부세 별도합산으로 건너뛰지 말 것)",
      alt: "장기 보유·승계를 염두에 둔다면 취득 단계부터 감정평가·지분 구조를 세무사와 점검",
      sample:
        "장기 보유와 승계를 염두에 두신다면 계약 전에 개인·법인 취득 명의부터 세무사와 정해 두시길 권합니다.",
    },
    urban: {
      primary:
        "개발·지구단위계획 확인 — 대규모 정비·지구단위구역은 구역 포함·고시 단계를, 단일 필지(예: 1,289㎡) 인허가는 인근 준공업·상업 필지의 용적률 완화 가능성을 확인",
      alt: "높이·용적률 완화가 관심 건물의 증축·신축 여지와 배후 임차 수요에 미치는 영향 확인",
      sample: "인근 지구단위계획과 용적률 완화 가능 여부를 구청 고시에서 직접 확인해 두셔야 합니다.",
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
        "임차인 유지·재계약 선제 협의 — 고공실 상권은 임차인 만기·재계약 의사 방어, 저공실(<3%) 상권은 재계약 임대료 조정 여력 점검(저공실에 '공실 층' 전제 금지)",
      alt: "상권 매출 업종·수요 변화에 맞춘 임대 조건·렌트프리(무상임대) 재설계(원문에 없는 법령 상수 돌출 삽입 금지)",
      sample: "1층 임차인의 계약 만기를 달력에 적어 두시면 재계약 협의가 한결 수월해집니다.",
    },
    rate: {
      primary: "대환·만기 구조 정리 — 보유 건물 담보대출 만기일·금리 유형·중도상환 조건 점검",
      alt: "대출이자와 현행 임대수익 차이를 다시 계산해 현금흐름 여력 점검",
      sample: "대출 만기일과 금리 유형을 한 장에 정리해 주거래 은행과 먼저 상의하시면 좋겠습니다.",
    },
    tax_holding: {
      primary:
        "보유세(종부세) 기준 점검(반드시 58자 이내 1문장) — '비주거 건물분 제외, 6월 1일 전 소유자별 전국 별도합산 토지 80억 원 초과 여부' 확인",
      alt: "개정 세목의 주택분·토지분 적용 대상을 구분해 6월 1일 전 소유자별 전국 별도합산 80억 원 초과 여부를 58자 이내로 안내",
      sample:
        "비주거 건물은 제외이니 6월 1일 전 소유자별 전국 별도합산 토지 80억 원 초과 여부를 확인하는 일이 먼저입니다.",
    },
    tax_inheritance: {
      primary:
        "자녀 승계·증여 계획 상의 — 승계 계획이 있다면 증여와 상속 비중, 상증세법 평가기간 시가 자료를 세무사와 미리 상의('상속 시점을 이번 주에 확인'·'승계일'·별도합산 혼입 금지)",
      alt: "장기 승계를 준비하신다면 감정평가 시점과 증여 일정을 세무 전문가와 차분히 검토",
      sample:
        "건물 승계를 준비하신다면 증여 일정과 시가 평가 기준을 세무사와 미리 상의해 두시길 권합니다.",
    },
    urban: {
      primary: "구역 편입 여부 확인 — 보유 건물의 변경 구역 편입 및 용도·높이 완화 여지 확인",
      alt: "인근 신규 공급 계획이 보유 건물 임대 경쟁력에 미치는 영향 점검",
      sample: "보유 건물이 변경 구역에 드는지만 구청 도시계획과에 확인해 두셔도 충분합니다.",
    },
    transaction: {
      primary:
        "시세 판단 근거 — 대형 거래가 낀 거래 총액 기사 대신 보유 건물과 규모·입지가 비슷한 개별 실거래 사례와 비교",
      alt: "보유를 이어 갈 때의 임대수익과 매각 대안을 나란히 비교",
      sample: "매각 시세는 거래 총액보다 비슷한 연면적의 개별 실거래를 기준으로 삼는 편이 안전합니다.",
    },
  },
};

export const V9_EDITION_STEM_CAPS: ReadonlyArray<{ label: string; re: RegExp; max: number }> = [
  { label: "집계", re: /집계(?:했|됐|한|된|입)/g, max: 1 },
  { label: "수 있습니다", re: /수\s*있습니다/g, max: 1 },
  { label: "가늠", re: /가늠/g, max: 1 },
  { label: "점검", re: /점검/g, max: 1 },
  { label: "시기 바랍니다", re: /시기\s*바랍니다/g, max: 1 },
  { label: "대표님은", re: /대표님은/g, max: 1 },
  { label: "확인", re: /확인/g, max: 2 },
];

export const V9_LEXICON_REPLACEMENTS: ReadonlyArray<{ bad: RegExp; standard: string }> = [
  { bad: /임대\s*여력/g, standard: "임대수익" },
  { bad: /승계세/g, standard: "상속·증여세" },
  { bad: /공실기/g, standard: "공실 기간" },
  { bad: /잠정금리/g, standard: "기업대출금리(잠정)" },
  { bad: /미산출됐습니다/g, standard: "산출하지 못했습니다" },
  { bad: /이자\s*버퍼/g, standard: "이자·운영자금" },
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
  if (/공실률|상권|임대동향|임대가격|폐업|리테일|매출/.test(text)) {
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
    ? [14, 22]
    : params.cadence === "monthly"
      ? [15, 24]
      : [15, 24];

  const regionHint = (params.preferredRegions ?? []).slice(0, 2).join("·") || "핵심 권역";
  const headlineFormula =
    params.toneStance === "negative"
      ? `[${regionHint} 권역 기준] "양호 A 공실 X%, 취약 B는 Y%" (반드시 '공실' 등 지표 명사 포함 · 쉼표로 구분 · %뒤 가운뎃점 접합 금지 · 표지 수치는 briefing 또는 issues[0]에서 반드시 1회 해설)`
      : params.toneStance === "positive"
        ? `[${regionHint} 권역 기준] "A 공실 X%, B는 Y%" 또는 "A 공실 X%, 선별 기준은 OO" (반드시 '공실' 등 지표 명사 포함 · 쉼표로 구분 · 표지 수치는 briefing 또는 issues[0]에서 반드시 1회 해설)`
        : `[${regionHint} 권역 기준] "[이슈01 핵심 권역·지표 X%], 변수는 [부담 요인]" (반드시 '공실'/'계획' 등 지표 명사 포함 · 쉼표로 구분 · 표지 수치는 briefing 또는 issues[0]에서 반드시 1회 해설)`;

  const briefingChars: [number, number] = isXlarge ? [26, 44] : [28, 48];
  const briefingRoles: [string, string, string] =
    params.cadence === "monthly"
      ? [
          params.isLowSampleMonthlyTx
            ? `차트01 풀이 (반드시 권역명+통건물+10월 명시, 32~48자): 마감월 1건·소표본 한계와 3개월 참고 중앙값 안내('석 달 값' 금지)`
            : `차트01 풀이 (반드시 권역명+통건물+10월 명시, 32~48자): 마감월 거래건수 변화와 소표본 참고 한계('표본별 편차는 확인할 수 없습니다' 금지)`,
          "차트02 풀이 (반드시 1문장 34~48자): '10월 신규 기업대출금리는 잠정 연 4.55%로 11월 인상 전 수치입니다.'처럼 1문장 압축(2문장 분리·'한은 대출금리'·'10월 대출과' 금지)",
          "차트 밖 핵심 사실 (32~48자): 기관·시점·구체 수치가 있는 표지 권역 공실률 또는 세제 사실 1개(오피스 5.38%·상가 9.90% 혼재 시 반드시 '서울 오피스 평균'/'서울 중대형 상가 평균' 자산유형 명시 · '권역을 구분합니다' 금지)",
        ]
      : [
          "시장 (30~46자): 표지 수치의 비교 기준(서울 오피스/상가 평균 등 자산유형 명시) 또는 표지 핵심 수치 1회 근거 연결",
          "금융 (30~46자): 금리·대출 사실 1개(수준 연 %·변화 %p·기준 월 엄격 구분, 자문 섞지 말 것)",
          "세제·정책·권역 (30~46자): 기관명·구체 수치가 붙은 사실 1개(수치 없는 빈 문장 금지)",
        ];

  const monthlyTimeframes =
    params.audienceRole === "buyer"
      ? ["이달 안에", "대출 심사 전에", "6월 1일 과세기준일 전에", "실사 단계에서", "계약 검토 전에"]
      : ["이달 안에", "만기 석 달 전에", "6월 1일 과세기준일 전에", "재계약 전에", "계약 검토 전에"];
  const weeklyTimeframes = ["임대차 검토 시", "대출 견적 비교 시", "계약 전에", "현장 답사 시", "세무 상담 시"];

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
        ? "6월 1일 과세기준일 전에"
        : issueType === "tax_inheritance"
          ? "승계·취득 계획 수립 시"
          : timeframePool[idx % timeframePool.length];

    return {
      issueIndex: idx,
      issueId: issue.id,
      issueType,
      angle,
      timeframeCue,
      ending: assignedEndings[idx] ?? V9_ACTION_ENDINGS[idx % V9_ACTION_ENDINGS.length],
      titleChars: isXlarge ? [16, 25] : [18, 28],
      factChars: isXlarge ? [36, 56] : [40, 62],
      actionChars: isXlarge ? [34, 52] : [38, 56],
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
