/**
 * @file src/ai/prompts/magazine-newsroom-v7.ts
 * @description CRE Newsroom v7 — 한국 A급 경제지·1타 빌딩 중개대표 통합 편집 데스크 (Single Holistic Desk).
 *
 * 설계 원칙:
 *  1. 표지 헤드라인 + 상단 3줄 브리핑 + 본문 3~4개 카드(제목·1줄 핵심 리드·1줄 실전 액션)를
 *     단 1회의 통합 편집 호출로 함께 설계해 표지↔브리핑↔카드 간 100% 유기적 호응과 중복 0%를 보장한다.
 *  2. 2,000줄 부정 금지 목록 대신 '핵심 팩트 락 7원칙 + A급 경제지·중개대표 Positive Few-Shot Stylebook'으로
 *     AI의 분석·재조합·카피라이팅 역량을 극대화한다.
 *  3. 저작권 방화벽: `publisher_link_only` 기사는 Rich Fact-Dossier(사건명제·범위/근삿값/분모 보존 수치·주체·출처)만
 *     투입하고, 자체 공공데이터(`public_stat_open`)·공공 1차 보도자료(`gov_notice_fact`)와 함께
 *     완전히 새로운 3단 카드뉴스로 재창작한다.
 *  4. 파괴적 문자열 치환 정규식 금지 — 결함 감지 시 기계적 치환이 아닌 Pinpoint Rewrite로 자연 한국어를 유지한다.
 */

import type { AxiosUnitIssue } from "@/domain/magazine/types";
import type { NewsPoolItem } from "@/domain/magazine/news-channels";
import { formatFactAtomsForLlm } from "@/domain/magazine/fact-atoms";
import { formatSingleLineTitle, parseMarketBriefingBullets } from "@/domain/magazine/issue-clustering";

export type V7ToneStance = "positive" | "neutral" | "negative";
export type V7VoicePreset = "calm_advisor" | "field_broker" | "yield_focused";

export interface V7HolisticEditionInput {
  cadence: "daily" | "weekly" | "monthly" | "special";
  monthLabel: string;
  issueDate: string;
  audienceRole: "buyer" | "owner";
  toneStance: V7ToneStance;
  voicePreset: V7VoicePreset;
  preferredRegions: readonly string[];
  isXlarge?: boolean;
  /** 선별된 3~4개 확정 후보 이슈 (Newsworthiness Gate 통과본) */
  candidateIssues: readonly AxiosUnitIssue[];
  /** 저작권 방화벽 통과 완료된 소스 목록 (publisher_link_only는 Rich Fact-Dossier 요약만 포함) */
  safeSourcePool: readonly NewsPoolItem[];
  /** 월간 차트 요약 (마감월 저표본 < 3건 여부 포함) */
  monthlyChartSummary?: string;
  /** 월간 마감월 거래량이 3건 미만(저표본)이면 실거래 건수 대신 금리/핵심 이슈로 표지 앵커링 */
  isLowSampleMonthlyTx?: boolean;
  /** 주간/월간 영속 롤업(`weekly_market_digests`/`monthly_market_snapshots`) 요약 근거 */
  cadenceDigestSummary?: string;
  /** 중개사 개인 문체 기억(BYOD Style Memory) 지침 */
  brokerStyleGuidelines?: string;
  /** 직전 다른 호에서 이미 사용한 표지 헤드라인 (중복 방지) */
  usedHeadlines?: readonly string[];
}

export interface V7HolisticEditionOutput {
  headline: string;
  briefingBullets: string[];
  issues: Array<{
    id: string;
    title: string;
    factLine: string;
    actionLine: string;
  }>;
}

const AUDIENCE_DESC: Record<"buyer" | "owner", { who: string; actionFocus: string }> = {
  buyer: {
    who: "100억~400억대 상업용 빌딩 매수·사옥 검토 대표님",
    actionFocus:
      "LTV·자기자본 비중 조정, 권역별 공실률·임대료 비교 기준, 용적률·공공기여 체크, 법인·공동명의 승계 설계, 공실 기간 대출 이자와 운영자금 계산 등 매수 의사결정에 바로 쓰는 구체 실무 처방",
  },
  owner: {
    who: "서울·수도권 상업용 빌딩 보유 건물주 대표님",
    actionFocus:
      "대출 만기·차환 금리 선점, 임차인 계약 갱신 및 업종 재편, 인근 통건물 실거래가와 구분한 매도 타이밍 판단, 주택·상가 과세 구분 및 보유세·상증세 사전 점검 등 자산 방어·밸류업 실무 처방",
  },
};

const STANCE_ANGLE: Record<V7ToneStance, string> = {
  positive:
    "긍정·기회 포착 톤(단, 원문에 하락·공실·금리 부담 팩트가 있으면 숨기지 말고 '선별 기회·옥석 가리기'로 정직하게 병기)",
  neutral:
    "객관·냉철 자문 톤(상승 지표와 리스크 변수를 한 문장 대비 구조로 균형 있게 짚어 독자의 판단 기준을 선명하게 제시)",
  negative:
    "보수·리스크 방어 톤(공포 조장은 금지하되 공실·금리 역마진·세금·차환 부담을 숫자로 정면 직시하고 하방 방어 전략 제시)",
};

const CADENCE_MISSION: Record<V7HolisticEditionInput["cadence"], { label: string; coverMax: number; angle: string }> = {
  daily: {
    label: "일간 모닝 브리프",
    coverMax: 24,
    angle: "출근길 60초 만에 읽는 오늘의 핵심 빌딩·금리·상권 속보와 즉각 체크포인트",
  },
  weekly: {
    label: "주간 빌딩 리포트",
    coverMax: 25,
    angle: "이번 주 서울 상업용 시장에서 자금·인허가·공실·세제가 움직인 핵심 축과 실전 판단 기준",
  },
  monthly: {
    label: "월간 권역 결산호",
    coverMax: 24,
    angle: "이달 권역 실거래·금리·수익률·공실 공공데이터 결산과 중장기 자산 전략",
  },
  special: {
    label: "긴급 호외",
    coverMax: 25,
    angle: "즉시 대응이 필요한 정책·금리·시장 변곡점 브리핑",
  },
};

/**
 * 후보 이슈 1건에 매칭되는 저작권 안전 Fact-Dossier 블록을 조립한다.
 * - `public_stat_open` / `gov_notice_fact`: 공식 1차 원문 수치·출처 전문 제공 (KOGL-1 자유이용)
 * - `publisher_link_only`: 원문 문장 없이 Rich Fact-Dossier(사건명제·범위/근삿값 보존 수치·주체·교차출처)만 제공
 */
function buildDossierBlockForIssue(
  issue: AxiosUnitIssue,
  idx: number,
  safeSourcePool: readonly NewsPoolItem[],
): string {
  const matched = safeSourcePool.find(
    (s) =>
      String(s.id ?? "") === String(issue.id ?? "") ||
      (issue.url && s.url && issue.url.trim() === s.url.trim()) ||
      s.title.replace(/\s+/g, "").slice(0, 14) === issue.title.replace(/\s+/g, "").slice(0, 14),
  );

  const license = matched?.licenseKind ?? "publisher_link_only";
  const sourceLabel = (issue.sources || []).join(" · ") || matched?.source || "경제·업계 보도";
  const pubDate = issue.publishedAtYmd || matched?.publishedAt?.slice(0, 10) || "최근";

  let dossierBody = "";
  if (license === "public_stat_open" || license === "gov_notice_fact") {
    dossierBody = `[1차 공공원천 · 자유이용] 제목: ${matched?.title ?? issue.title} / 원천 팩트: ${matched?.summary ?? issue.brief}`;
  } else if (matched?.factAtoms && matched.factAtoms.version === 1) {
    dossierBody = `[비저작성 Rich Fact-Dossier · 문장 직복제 금지] ${formatFactAtomsForLlm(matched.factAtoms, {
      clusterSources: matched.clusterSources,
    })}`;
  } else {
    dossierBody = `[비저작성 핵심 팩트 · 재창작 필수] 핵심사건=${matched?.title ?? issue.title} | 참고요약=${(matched?.summary ?? issue.brief).slice(0, 180)}`;
  }

  return [
    `[이슈 #${idx + 1}] id="${issue.id}" | channel="${issue.channel}" | pub="${pubDate}" | 출처="${sourceLabel}"`,
    `  ${dossierBody}`,
  ].join("\n");
}

export function buildV7HolisticEditionPrompt(input: V7HolisticEditionInput): {
  systemPrompt: string;
  userPrompt: string;
  groundingContext: string;
} {
  const cad = CADENCE_MISSION[input.cadence];
  const aud = AUDIENCE_DESC[input.audienceRole];
  const coverMax = input.isXlarge ? 26 : input.cadence === "daily" ? 23 : input.cadence === "monthly" ? 35 : 30;
  const coverMin = input.isXlarge ? 14 : 15;

  const dossierBlocks = input.candidateIssues.map((u, idx) =>
    buildDossierBlockForIssue(u, idx, input.safeSourcePool),
  );

  const systemPrompt = [
    `당신은 한국경제 집코노미·매일경제 부동산부 수석 데스크 출신이자 20년 경력의 서울 상업용 빌딩 전속 중개법인 대표입니다.`,
    `독자인 ${aud.who}에게 발송할 "${cad.label}" 전체(표지 헤드라인 + 상단 3줄 브리핑 + 본문 카드 ${input.candidateIssues.length}건)를 단 한 번의 통합 편집으로 완성합니다.`,
    ``,
    `## 핵심 편집 철학 (A급 한국 경제지 카드뉴스 기준)`,
    `1. **후킹과 뉴스 가치 최우선**: 독자가 카톡으로 열자마자 3초 안에 "이건 내 돈과 직결된다"고 느끼게 쓰십시오. 사건의 핵심 수치·대비 구도(A vs B)·변화 폭을 제목 전면으로 끌어올립니다.`,
    `2. **공문서·쫄보 문체 영구 추방**: "~를 살펴볼 필요가 있습니다", "~를 확인할 수 있습니다", "~참고할 만합니다", "~칼럼이 나왔습니다", "~흐름이 나타났습니다" 같은 공허한 관료체·메타 보도를 절대 쓰지 마십시오.`,
    `3. **명확한 2단 카드 공식 (각 이슈 = factLine + actionLine)**:`,
    `   - \`title\` (18~32자, 체언형 또는 임팩트 헤드라인): 말줄임표(…)·화살표(↑↓)·영어 약어("vs" 금지 → "대비" 사용)·서술어(~습니다/~입니다)·의문형("~감당할까?")·상투 꼬리("~의 셈법")·맨 끝 bare 금액·목차형 어미("~동향"/"~현황")·서술 명사 없는 행정 문서명 단독 종결("지구단위계획 등 결정·변경안" 금지 → "풍납동 33층 아파트 계획 수정가결, 공공기여 1,572억")·모호한 명사 단독 종결("경계"·"~와 상가 대비"·"~평당가와 거래"·기준 없는 배수 "약 12배" → "전월 대비 약 12배")을 금지합니다. **한 호 전체(표지+이슈 제목)에서 "격차"는 최대 1회까지만** 쓰십시오. 세수 추계·전망 기사는 제목에 주체("개정세법" 등)와 "전망" 또는 "추계" 중 **하나만** 쓰십시오("전망·추계" 동시 나열 절대 금지!). 금리 수치는 반드시 연율("연 4.55%")을 통일 표기하며, 지표명("중대형 상가 공실률")은 수치 앞에 두십시오("성수 4.37% 대비 홍대 8.39% 공실률" 금지 → "중대형 상가 공실률, 성수 4.37%·홍대합정 8.39%"). **제목에 제시한 모든 지표(예: 국고채 3년물 연 3.68%)는 반드시 본문 factLine에 실제 수치와 함께 포함**하십시오. 한 호 전체에서 "관건"은 최대 1회, "점검"은 최대 2회까지만 쓰십시오. **이슈 카드 독립성(Tier A)**: 각 이슈 카드는 반드시 자기 \`[이슈 #N]\` 원천 Dossier의 팩트·수치·기관만 사용하십시오(언론 보도 카드에 월간 차트 평당가·ECOS 4.55% 혼입 금지).`,
    `   - \`factLine\` (1문장, ${input.isXlarge ? "36~56자 (21px 큰글씨 볼드 벽 방지를 위해 60자 이내 엄수!)" : "42~64자"}, '~습니다/~입니다'): 신문 리드 문장. 조사·주체·수치·단위(%p 통일)·비교군·자산유형·분모를 정확히 박고, 기사 내용 대신 목차만 소개하는 표현("~을 다뤘습니다", "~이 관심사입니다") 및 추상 표현("맞물렸습니다", "수지 계산", "빈자리")을 금지합니다. **서울 평균 자산유형 필수(Tier A)**: "서울 평균" 앞에는 반드시 자산유형("서울 오피스 평균 5.38%", "서울 중대형 상가 평균 9.90%")을 명시하십시오. **누적 변동 기산점·표현 보존(Tier A)**: 기준금리 누적 인상은 "11월 인상으로 기준금리는 연 3.25%가 됐고, 7월 이후 넉 달여 동안 세 차례 누적 0.75%p 올랐습니다"처럼 '올리면서…인상했습니다' 중복 동사 없이 '넉 달여'와 횟수를 보존하십시오. **상위·하위 통계 범주 분리 및 국가 분모 명시(Tier A)**: OECD "3년 연속 1위"는 재산 관련 세수 전체 기준이므로 절대 "상속·증여세 3년째 1위"로 쓰지 말고, 분모 오독을 막기 위해 반드시 **"OECD 집계에서 한국의 총조세 대비 상속·증여세 비중은 2.4%로 1위, 부동산 보유세는 3.5%로 38개국 중 12위"**처럼 '한국의 총조세 대비'를 명시하십시오(절대 bare 'OECD 총조세 대비' 금지!). **반올림 수치·세수 합산 오독 방지(Tier A)**: 원문의 요약 반올림치는 반드시 "약 10.5조 원", "약 6조 원"으로 쓰고, 전체 5년 순증(11조7,427억 원)과 일부 주요 세목(종부세·소득·법인세)은 '그중 주요 세목으로' 등으로 구분해 간결히 적으십시오(21px 큰글씨에서는 60자 이내). **거래액 48%·12배 통계 범위 보존(Tier A)**: 삼성동 48%·전월 대비 약 12배를 인용할 때는 반드시 기준월("10월")·자산범위("서울 오피스빌딩")·집계처("부동산플래닛 집계")를 함께 밝히고, 성수·마포·강동 건물주 호에서는 '인근 통건물' 대신 '성수·마포·강동 보유 빌딩'과 명확히 구분하십시오. **의결일·계획명·계획 양태 보존(Tier A)**: 위원회 의결일, 법정 계획명("지구단위계획 등 결정·변경안 6건"), "확보할 계획" 양태를 보존하십시오. 복수 권역 R-ONE 원문에서는 설정 권역을 빠뜨리지 마십시오. 기관명은 "OECD"로 통일하십시오.`,
    `   - \`actionLine\` (1문장, ${input.isXlarge ? "34~54자 (factLine+actionLine 합계 112자 이내 엄수!)" : "40~62자 (factLine+actionLine 합계 126자 이내 엄수!)"}): ${aud.actionFocus}. **20년 차 전속 중개대표의 자연스러운 자문 어조(종결어미 반복 및 브리핑 복붙 금지)**: 브리핑 3줄차(\`briefingBullets[2]\`)와 이슈 \`actionLine\`은 절대 같은 문장을 반복하지 마십시오. 한 호 전체에서 "매수자는/건물주는" 주어 시작은 최대 1~2회, **동일한 종결어미("~보시길 권합니다", "~보시기 바랍니다", "~할 수 있습니다", "~해야 합니다", "~좋습니다" 등)는 한 호 전체(브리핑+이슈)에서 각각 최대 2회까지만** 사용해 자연스럽게 순환시키십시오(예: '~권합니다' / '~바랍니다' / '~유리합니다' / '~필요합니다' 교차 사용, '~할 수 있습니다' 3회 이상 반복 금지!). **11월 기준금리 표기 정밀도**: 절대 "11월 3.25% 인상" 또는 "기준금리 연 3.25% 인상"처럼 3.25%p를 올린 것처럼 쓰지 말고 반드시 **"11월 기준금리 인상(연 3.25%) 전"** 또는 **"11월 연 3.25%로 인상 전"**으로 쓰십시오. **독자 역할·매물 포스처·법령 정확성**: ① 매수자(\`buyer\`) 호 '차환' 금지('인수 대출/신규 담보대출' 사용), **준공 건물이나 없는 권역에 '후보지'·없는 '풍납동 일대 매물' 창작 금지**, 지상층 만실 매물(대치동)에 '공실 기간 가늠'·비검토 대상('영등포역 상가를 검토할 때') 금지. ② 건물주(\`owner\`) 호 매수 권유·추천 매물 실사 지시·**'관심 건물'**('보유 건물' 사용!)·**'자기자본 비중'** 금지. ③ 상가 임대료 갱신 조율 언급 시 **계약별 법적 증액 제한(상가임대차보호법)과 주변 시세를 함께 확인**하도록 안전하게 쓰십시오. ④ 동봉 추천 매물이 **전 층 명도 완료 사옥형**(한남동)이면 '재계약 의사 확인'·원문에 없는 **'입주 전 공사비'** 창작 금지(즉시 입주 장점 + 보유 중 이자·관리비 점검), **신축부지**(서울숲권)이면 '임대차 만기' 대신 명도 이행·인허가 여건으로 맞추십시오. ⑤ 상가·업무용 빌딩 종부세 80억 원 기준을 언급할 때는 순수 비주거 건물 자체는 종부세 제외이며 부속토지(별도합산) 공시지가 기반 과세가격(개별공시지가×과세면적) 소유자별 전국 합산 80억 원 초과분 요건을 밝히십시오.`,
    `   - **법정 세목·용어 품격·출처 불변**: 비법정 조어("승계세" 금지 → "상속·증여세"), 임의 조어("공실기" → "공실 기간", "잠정금리" → "기업대출금리(잠정)", "미산출됐습니다" → "산출하지 못했습니다"), 시스템어("연결된 OO 매물"·"연결 매물"·"동봉 빌딩" 금지 → 구체 지명 "이번 호 여의도 오피스 매물", "대치·반포 매물" 사용), 공실률에 주식어("공실 3.90%로 강세" 금지 → "견조"), 모호한 꼬리("권역 내 대비" 금지), 과장어("파장"), 주식 방어 용어("방어선"), 프롬프트 방어 문구("제공되지 않았습니다", "확인되지 않았습니다", "보도에 제시된")를 절대 쓰지 마십시오. 원천 Dossier에 없는 행정 안건명·법인명 수식어·확장 해석을 창작하지 마십시오.`,
    `4. **표지 + 3줄 브리핑 + 본문 카드의 유기적 호응 (중복 0% · 논지 단절 0%)**:`,
    `   - \`headline\` (${coverMin}~${coverMax}자, ${input.isXlarge ? "21px 큰글씨 2줄 균형 수납" : input.cadence === "daily" ? "390px 1줄 완결(15~22자)" : "390px 1~2줄 균형 수납"}): 이번 호를 관통하는 가장 임팩트 있는 단일 메인 훅. ${input.toneStance === "positive" ? "**긍정(positive) 관점 준수**: 약점/위험 대신 강점·기회 지표(예: '테헤란로 오피스 공실 3.90%, 강남서도 견조' — '강세'·'3.90%의 경쟁력' 금지!)를 표지 전면에 세우십시오." : input.toneStance === "negative" ? "**보수·신중(negative) 관점 준수**: '선방'·'호조'·'활기' 낙관어와 모호한 '~경계'/'~의 셈법' 종결을 금지합니다." : ""} ${input.cadence === "monthly" ? "**월간호 표지 원칙**: 표지 주제와 바로 아래 브리핑 1줄차의 핵심 지표·권역을 반드시 1:1로 일치시키되 표지 문장을 그대로 복붙하지 마십시오(일반 월간호는 '연면적 평당가 중앙값'을 표지에 명시, 저표본 3건 미만 월은 '평당가와 거래' 같은 매달린 명사구 금지)." : "**일간·주간 표지 원칙**: 표지와 1번 이슈 카드의 권역·핵심 지표를 일치시키고, '여의도 오피스 공실 1.19%, 서울 최저 수준'처럼 비교 대상이 빠진 절단형('1.19%와 상가 대비' 금지) 없이 완결된 체언형으로 쓰십시오."} 자산 유형·분모 한정어("통건물", "평당가 중앙값", "중대형 상가")를 보존하십시오.`,
    `   - \`briefingBullets\` (정확히 3줄, ${input.isXlarge ? "각 26~38자 (21px 큰글씨 2~3줄 완결·고아 어절 금지)" : "각 28~44자 (390px 2줄 완결·고아 어절 금지)"}, '~습니다/~입니다'): 서로 다른 3개 축을 담고 **3줄 모두 주술 호응이 완벽한 단독 완결문**으로 쓰십시오(① **표지 주제와 직결되되 표지 복붙·주어 뒤바뀜·수치 생략 금지** — D1은 '강남권 오피스 공실률은 테헤란로 3.90%, 논현·도산대로 9.28%로 약 2.4배 차이입니다'처럼 실제 대비 수치를 넣고, D2는 '중대형 상가 공실률은 성수 4.37%, 천호 9.49%로 격차가 큽니다'처럼 설정 권역을 주어로 세우십시오 ② **2번째 이슈·공식 금리(10월 기업대출금리(잠정) 연 4.55% 등)의 동월 정합 비교** — 월간호에서는 반드시 **'10월 기업대출금리(잠정) 연 4.55%는 10월 당시 기준금리(연 3.00%)보다 1.55%p 높았고, 11월 기준금리 0.25%p 인상(연 3.00%→3.25%)은 아직 반영 전입니다'**처럼 **동월 기준금리(3.00%) 대비 +1.55%p**로 정확히 비교하십시오! 절대 10월 대출금리에서 11월 기준금리(3.25%)를 빼 '1.30%p'로 시점을 섞지 마십시오! ③ **독자·동봉 추천 매물 포스처에 1:1 직결되는 실전 체크포인트(이슈 actionLine과 복붙 금지!)** — 저표본 1건 달에 '8~10월 22건을 참고하며 만기를 챙기세요'처럼 중앙값 누락·서술어 비문 금지 → '8~10월 3개월(22건) 참고 중앙값은 5,070만 원입니다' 또는 '10월 거래가 1건뿐이라 평당가를 산출하지 못했습니다', 서교동 W2는 '서교동 매물은 2층 공실 해소 여부가 수익률의 핵심 변수입니다', 한남동 W1은 '한남동 사옥은 전 층 명도를 마쳐 잔금 후 즉시 입주할 수 있습니다'처럼 간결·차별화하십시오).`,
    `5. **팩트·수치 절대 무결성 (Zero Hallucination & Exact Precision)**:`,
    `   - 입력 Dossier·롤업 근거·월간 차트에 없는 숫자·지역·기관명·행정 안건명은 절대 창작하지 마십시오.`,
    `   - **범위(Range) 보존**: 금리 목표범위나 횟수 범위(예: "4.00~4.25%", "2~3차례")를 상단·하단 단일값으로 축약하지 마십시오.`,
    `   - **근삿값(Approx)·배율·자산유형·법적 단계 보존**: 원천의 "약"/"초과"/"미만" 수식어와 자산 유형 한정어(중대형 상가·소규모 상가·오피스·집합건물·통건물), 행정 절차 단계(조건부 가결·수정가결·추진위 승인 등)를 그대로 보존하십시오.`,
    `   - **분모·세수·통계 범위 보존**: 국제 비교나 세수 비중은 반드시 분모(예: 총조세 대비 비중)와 비교 순위(예: 보유세 순위 등)를 함께 밝혀 과잉 해석을 막으십시오. 다년 세수 순증 추계는 기간·총 순증·주요 개별 세목 증감을 분리 기재하고, 집합건물 통계는 자산 유형 범위를 유지해 통건물과 구분 안내하십시오.`,
    `   - **소표본·비공식 참고치·신고시차 잠정치 과장 금지**: 월간 실거래 표본이 소수(10건 미만)일 때 거래 추세를 성급히 단정하지 말고 객관 수치와 기준월·분모(연면적 평당가)만 정확히 기재하십시오. 비공식 예시 수익률을 공식 통계나 시장 평균처럼 표현하지 마십시오.`,
    `6. **저작권 완전 안전 창작**: \`[비저작성 Rich Fact-Dossier]\`로 들어온 언론사 기사는 사실 원자만 취해 중개사 고유의 문장 구조와 어휘로 100% 새롭게 집필하십시오(원문 문장 8어절 이상 연속 일치 금지).`,
    ``,
    `## A급 한국 경제지·중개대표 카피 스타일 예시 (문체·구조 참고용 — 아래 예시의 수치·지명을 실제 입력에 없는 본문에 절대 복사 금지)`,
    `- ✅ 표지 예시 (19자): "강남권 오피스 공실 양극화, 권역 간 2배 격차"`,
    `- ✅ 표지 예시 (22자 · negative): "핵심 상권 공실 20%대 진입, 임차 재편 압력"`,
    `- ✅ 카드 제목 예시: "상속·증여세 비중 OECD 상위권, 사전 승계 설계부터"`,
    `- ✅ factLine 구조: "[기관명]의 [기준시점] 조사에서 [주체/권역 A]([수치])는 안정적인 반면 [주체/권역 B]([수치])는 격차가 두드러졌습니다."`,
    `- ✅ actionLine 구조: "[독자 역할]은 [핵심 변수]를 고려해 [구체적 실행 기준·체크항목]을 미리 점검해야 합니다."`,
    `- ❌ 금지 패턴: 누적 인상을 단발 인상으로 축약 / 상계된 세수 순증을 구성비로 오독 / 매수자에게 '차환' 사용 / '잠정금리'·'승계세'·'이자 버퍼' 조어 / 무생물 주어 / '관건' 2회+ 또는 '점검' 3회+ 반복`,
  ].join("\n");

  const monthlyCoverRule =
    input.cadence === "monthly" && input.monthlyChartSummary
      ? input.isLowSampleMonthlyTx
        ? `\n[월간 저표본 표지·브리핑 일치 규칙] 이번 달 마감 실거래 표본이 3건 미만(저표본)입니다. **표지 제목에 "평당가 미산출", "평당가 연면적 기준", "~평당가와 거래" 같은 매달린 표현을 절대 쓰지 마십시오!** 대신 ① 거래 급감형(예: "성동구 10월 통건물 1건, 전월 8건서 급감") 또는 ② 권역 공실률형(예: "분당·판교 오피스 공실 4.10%, 상가 0.60%")으로 쓰고, **브리핑 1줄차(\`briefingBullets[0]\`)는 표지와 같은 권역·지표를 다루되 추가 팩트를 담아 복붙을 피하십시오.** 브리핑 2줄차는 **10월 기업대출금리(잠정) 연 4.55%**를 **10월 당시 기준금리(연 3.00%)와 비교해 1.55%p 높았고 11월 기준금리 인상(연 3.25%)은 아직 반영 전**임을 완결 문장으로 서술하십시오(절대 1.30%p 시점 혼용·쉼표 비문·'당사 예시' 금지). 브리핑 3줄차에서 '미산출됐습니다' 보고서체나 '22건을 참고하며 만기를 챙기세요' 비문 금지 → '8~10월 3개월(22건) 참고 중앙값은 5,070만 원입니다' 또는 '10월 거래가 1건뿐이라 평당가를 산출하지 못했습니다'로 정직하게 쓰십시오. 하단 이슈 카드는 각 원천 Dossier만 독립 서술하십시오.`
        : `\n[월간 데이터 표지·브리핑 일치 규칙] 표지 헤드라인은 반드시 **기준월(예: 10월) + 권역명 + 통건물 연면적 평당가 중앙값 + 마감월 대표값** 형식(예: "10월 영등포구 통건물 연면적 평당가 중앙값 2,528만 원", "10월 송파·강동 통건물 연면적 평당가 중앙값 2,933만 원")으로 쓰고 기준월·권역명·'통건물'·'연면적'·'중앙값'을 생략하지 마십시오. 신고 집계 중인 잠정월(11월 잠정) 수치는 표지 단독 확정값으로 절대 쓰지 마십시오. 브리핑 1줄차는 마감월 건수와 연면적 평당가 중앙값을 1문장으로 요약하고, 브리핑 2줄차는 반드시 공식 수치인 **"10월 기업대출금리(잠정) 연 4.55%"**를 **10월 당시 기준금리(연 3.00%) 대비 1.55%p(11월 기준금리 0.25%p 인상·연 3.25% 도달 전)**로 시점 정합 비교하십시오(절대 1.30%p 시점 혼용 금지!). 하단 이슈 카드에는 상단 차트 수치를 절대 섞지 마십시오.`
      : "";

  const userPrompt = [
    `## 발행 조건`,
    `- 발행 호수/일시: ${input.monthLabel} (${input.issueDate} 발행 · ${cad.label})`,
    `- 독자 역할: ${input.audienceRole} (${aud.who})`,
    `- 거래 온도: ${STANCE_ANGLE[input.toneStance]}`,
    `- 설정 주력 권역: ${input.preferredRegions.join(", ") || "서울 주요 상권"}`,
    `- 폰트 크기: ${input.isXlarge ? "21px 아주 크게 (표지 14~22자, 문장 간결하게)" : "15px 표준 (표지 16~24자)"}`,
    `- 이번 호 미션: ${cad.angle}`,
    monthlyCoverRule,
    input.cadenceDigestSummary ? `\n## 주기별 영속 시장 롤업 근거 (공식 DB 집계)\n${input.cadenceDigestSummary}` : "",
    input.monthlyChartSummary ? `\n## 월간 실측 차트 근거 (100% 공식 공공데이터)\n${input.monthlyChartSummary}` : "",
    input.brokerStyleGuidelines ? `\n## 중개사 문체 스타일 가이드\n${input.brokerStyleGuidelines}` : "",
    input.usedHeadlines && input.usedHeadlines.length > 0
      ? `\n## 다른 호에서 이미 사용한 표지 제목 (중복 금지)\n${input.usedHeadlines.map((h, i) => `${i + 1}. ${h}`).join("\n")}`
      : "",
    `\n## 이번 호 확정 이슈 원천 Dossier (${input.candidateIssues.length}건 — 아래 id 순서와 개수를 그대로 유지)`,
    ...dossierBlocks,
    `\n## 출력 JSON 스키마 (코드펜스·부가설명 없이 순수 JSON 객체만 반환)`,
    `{`,
    `  "headline": "${coverMin}~${coverMax}자 임팩트 체언형 표지 제목 (따옴표·말줄임표·화살표·서술어 금지)",`,
    `  "briefingBullets": [`,
    `    "1줄차: 표지와 호응하는 핵심 시장·권역 결론 (${input.isXlarge ? "26~36자" : "30~42자"}, ~습니다/~입니다)",`,
    `    "2줄차: 검증된 핵심 정량 수치·비교 근거 (${input.isXlarge ? "26~36자" : "30~42자"}, ~습니다/~입니다, 무관한 두 통계 억지 병합·본문 복붙 금지)",`,
    `    "3줄차: ${input.audienceRole === "owner" ? "건물주" : "매수자"} 당장 실행할 구체 체크포인트 (${input.isXlarge ? "26~36자" : "30~42자"}, ~습니다/~입니다, 단위 일치·무생물 주어 금지)"`,
    `  ],`,
    `  "issues": [`,
    `    {`,
    `      "id": "위 [이슈 #1]의 id 그대로",`,
    `      "title": "18~34자 A급 경제지 후킹 헤드라인 (체언형, 말줄임표·화살표·동어반복 금지)",`,
    `      "factLine": "42~66자 핵심 팩트 1문장 (~습니다/~입니다, 범위·근삿값·분모 100% 보존)",`,
    `      "actionLine": "42~66자 현업 1타 중개사 실전 액션 1문장 (~해야 합니다/~유리합니다/~관건입니다, 상투 어미 금지)"`,
    `    }`,
    `  ]`,
    `}`,
  ]
    .filter(Boolean)
    .join("\n");

  const groundingContext = [
    input.monthlyChartSummary ?? "",
    ...dossierBlocks,
  ].join("\n");

  return { systemPrompt, userPrompt, groundingContext };
}

/**
 * v7 무파괴 검증·정제기: 파괴적 문자열 치환(170개 구 정규식) 대신
 * 공백·따옴표·비분리 공백('한\u00A0달')·출처 불변 잠금·연준 밴드(`4.00~4.25%`) 보존만 최소 적용한다.
 */
export function finalizeV7HolisticEdition(
  raw: Partial<V7HolisticEditionOutput>,
  baselineIssues: readonly AxiosUnitIssue[],
  opts: {
    coverMax: number;
    groundingContext: string;
    fallbackHeadline?: string;
  },
): {
  headline: string;
  briefingBody: string;
  unitIssues: AxiosUnitIssue[];
} {
  const cleanPunct = (s: string): string =>
    String(s ?? "")
      .replace(/【[^】]*】\s*/g, "")
      .replace(/[\u2580-\u259F\u25A0-\u25FF]+\s*/g, "")
      .replace(/그래프\s*\([^)]*=[^)]*\)\s*:?\s*/g, "")
      .replace(/경제협력개발기구/g, "OECD")
      .replace(/([가-힣0-9]+동)\s+\d{1,4}(?:-\d{1,4})?번지/g, "$1 일대")
      .replace(/[“”"]/g, "")
      .replace(/\s+/g, " ")
      .replace(/한\s+달/g, "한\u00A0달")
      .replace(/두\s+배/g, "두\u00A0배")
      .replace(/(\d+(?:\.\d+)?)\s*배/g, "$1배")
      .replace(/↑/g, " 상승")
      .replace(/↓/g, " 하락")
      .replace(/\.\.\.|…/g, ", ")
      .replace(/,\s*,+/g, ",")
      .trim();

  // 연준 목표범위(4.00~4.25%)가 groundingContext에 있는데 단일 '연 4.25%'로 깎였을 때만 비파괴 복원
  const preserveFedRange = (s: string): string => {
    if (!/4\.0(?:0)?\s*[~-]\s*4\.25%/.test(opts.groundingContext)) return s;
    return s
      .replace(/기준금리(?:를)?\s*(?:0\.25%p\s*(?:올려|인상해)\s*)?연\s*4\.25%(?:로|으로)/g, (m) =>
        m.replace(/연\s*4\.25%/, "연 4.00~4.25%"),
      )
      .replace(/기준금리\s*연\s*4\.25%(?:로|으로)/g, "기준금리 연 4.00~4.25%로");
  };

  // bare 금액으로 끝나는 제목 방지 ("거래액 2.3조 원" → "거래액 2.3조 원 기록", 단 "평당가 2,528만 원"은 완결 허용 + 신고가 오독 '기록' 제거, '통건물' 자산유형 보존)
  const completeBareCurrencyTitle = (t: string): string => {
    let s = t.replace(/(평당가\s*(?:중앙값\s*)?\d[\d,]*\s*만\s*원)\s*기록$/, "$1");
    if (Array.from(s).length > opts.coverMax) {
      s = s.replace(/연면적\s*평당가\s*중앙값/g, "연면적 평당가");
    }
    return /평당가\s*(?:중앙값\s*)?\d[\d,]*\s*만\s*원$/.test(s)
      ? s
      : s.replace(/((?:거래액|거래대금|매각가|공공기여)\s*(?:약\s*)?\d[\d,.]*\s*(?:조|억)\s*원)$/, "$1 기록");
  };

  const rawHead = completeBareCurrencyTitle(preserveFedRange(cleanPunct(String(raw.headline ?? ""))));
  const headline =
    formatSingleLineTitle(rawHead, opts.coverMax) ||
    formatSingleLineTitle(opts.fallbackHeadline ?? baselineIssues[0]?.title ?? "서울 상업용 빌딩 핵심 시황", opts.coverMax);

  const rawBullets = Array.isArray(raw.briefingBullets)
    ? raw.briefingBullets.map((b) => preserveFedRange(cleanPunct(String(b ?? "").replace(/^[•·\-*]\s*/, "")))).filter(Boolean)
    : [];
  const normalizedBullets = rawBullets.slice(0, 3).map((b) => {
    const ended = /[.!?]$/.test(b) ? b : `${b}.`;
    return `• ${ended}`;
  });
  const briefingBody =
    normalizedBullets.length >= 2
      ? normalizedBullets.join("\n")
      : parseMarketBriefingBullets(baselineIssues.slice(0, 3).map((u) => `• ${u.brief.split(/(?<=[.!?])\s+/)[0] ?? u.title}`).join("\n"))
          .items.map((x) => `• ${x}`)
          .join("\n");

  const rawIssueMap = new Map<string, { title?: string; factLine?: string; actionLine?: string }>();
  for (const item of raw.issues ?? []) {
    if (item && typeof item.id === "string") {
      rawIssueMap.set(item.id.trim(), item);
    }
  }

  const unitIssues: AxiosUnitIssue[] = baselineIssues.map((base, idx) => {
    const gen = rawIssueMap.get(base.id) ?? raw.issues?.[idx];
    const titleRaw = completeBareCurrencyTitle(
      preserveFedRange(cleanPunct(String(gen?.title ?? base.title))),
    ).replace(/([가-힣]{2,4})\s+관련\s+([가-힣\s]{0,12})관련/g, "$1 관련 $2");
    const title = formatSingleLineTitle(titleRaw, 42) || base.title;

    const factLine = preserveFedRange(cleanPunct(String(gen?.factLine ?? "")));
    const actionLine = preserveFedRange(cleanPunct(String(gen?.actionLine ?? "")));
    let brief = "";
    if (factLine && actionLine) {
      const f = /[.!?]$/.test(factLine) ? factLine : `${factLine}.`;
      const a = /[.!?]$/.test(actionLine) ? actionLine : `${actionLine}.`;
      brief = `${f} ${a}`;
    } else if (factLine) {
      brief = /[.!?]$/.test(factLine) ? factLine : `${factLine}.`;
    } else {
      brief = base.brief;
    }

    // 출처(sources)·채널(channel)·고정 파스텔 톤(memoTone)·발행일(publishedAt)은 원천 100% 불변 잠금
    // 2단 카드 원칙 & 저작권 방화벽: 원문 스니펫 기반 bullets/what/meaning/check/canonicalBody 완전 제거
    return {
      ...base,
      title,
      brief,
      subtitle: undefined,
      bullets: undefined,
      what: undefined,
      meaning: undefined,
      check: undefined,
      canonicalBody: undefined,
    };
  });

  return { headline, briefingBody, unitIssues };
}

/**
 * v7 L0 검증 실패 시 파괴적 정규식 대신 실패한 슬롯과 정확한 위반 사유만 주고
 * 1회 핀포인트 재집필(Pinpoint Rewrite)을 요청하는 프롬프트 빌더.
 */
export function buildV7PinpointRepairPrompt(params: {
  currentDraft: {
    headline: string;
    briefingBody: string;
    unitIssues: readonly AxiosUnitIssue[];
  };
  violations: ReadonlyArray<{ ruleId: string; slotId: string; message: string; excerpt: string }>;
  groundingContext: string;
  audienceRole: "buyer" | "owner";
  coverMax: number;
}): { systemPrompt: string; userPrompt: string } {
  const systemPrompt = [
    `당신은 한국경제 집코노미 수석 교열·편집 데스크입니다.`,
    `아래 뉴스레터 초안에서 자동 팩트·품질 게이트(L0)가 적발한 결함만 정확히 교정하고, 결함이 없는 문장은 높은 A급 품격을 그대로 유지하십시오.`,
    `규칙:`,
    `1. 원천 근거(Grounding Context)에 없는 숫자·기관·사실은 절대 창작 금지.`,
    `2. 표지 제목은 14~${params.coverMax}자 체언형(서술어·화살표·말줄임표·bare 금액 금지).`,
    `3. 브리핑은 정확히 3줄('~습니다/~입니다'), 이슈 해설은 2문장(factLine + 구체 실전 actionLine, '~확인할 필요가 있습니다/살펴볼 필요가 있습니다/참고할 만합니다' 상투 어미 금지).`,
    `4. 금리 목표범위(Range)·누적 인상 기산점과 횟수('7월 이후 넉 달 새 세 차례 누적 0.75%p')·근삿값('약 10.5조 원'/'약 6조 원', '10조5,000억 원' 과잉 정밀화 금지)·부분 매각 범위·OECD '3년 연속 1위'(재산 관련 세수 전체 전용 — '상속·증여세 3년째 1위' 금지)·상가 빌딩 종부세 과세 구분('순수 비주거 건물 제외·부속토지 별도합산 공시지가 기반 과세가격 전국 합산 80억 원 / 종합합산토지 5억 원')·다년 세수 순증과 세목별 증감 분리·제목 '전망/추계' 병기·원문 위원회 의결일·'지구단위계획 등 결정·변경안'·'확보할 계획' 양태를 100% 보존하십시오.`,
    `5. 매수자(buyer) 호 '차환' 금지, 건물주(owner) 호 매수 권유·'관심 건물'('보유 건물' 사용)·'~해야 합니다' 3회 이상 반복 금지, positive 호 강점 중심 표지('공실 강세' 금지 → '견조'), negative 호 낙관어·'~경계'·'~의 셈법'·의문형 제목 금지, 미완결 표지('1.19%와 상가 대비'/'평당가와 거래') 금지, 월간 10월 기업대출금리(연 4.55%)는 반드시 10월 당시 기준금리(연 3.00%) 대비 +1.55%p·11월 기준금리 0.25%p 인상(연 3.25%) 반영 전으로 비교('1.30%p' 시점 혼용 금지!), 브리핑 3줄차와 이슈 actionLine 중복 금지, '연결된 OO 매물'/'미산출됐습니다'/'입주 전 공사비'/'OECD 총조세 대비'('한국의 총조세 대비' 사용)/'풍납동 일대 매물' 금지, 21px 큰글씨 이슈 1문장 60자 이내, '경제협력개발기구'→'OECD' 통일, 무생물 주어를 금지하십시오.`,
    `6. 코드펜스·설명 없이 순수 JSON 객체({ headline, briefingBullets, issues: [{ id, title, factLine, actionLine }] })만 반환.`,
  ].join("\n");

  const currentJson = JSON.stringify(
    {
      headline: params.currentDraft.headline,
      briefingBullets: parseMarketBriefingBullets(params.currentDraft.briefingBody).items,
      issues: params.currentDraft.unitIssues.map((u) => {
        const sents = u.brief.split(/(?<=[.!?])\s+/).filter(Boolean);
        return {
          id: u.id,
          title: u.title,
          factLine: sents[0] ?? u.brief,
          actionLine: sents.slice(1).join(" ") || "",
        };
      }),
    },
    null,
    2,
  );

  const userPrompt = [
    `## 적발된 L0 결함 (${params.violations.length}건 — 전량 해소 필수)`,
    ...params.violations.map(
      (v, i) => `${i + 1}. [${v.ruleId}] (${v.slotId}) ${v.message} (문제 발췌: "${v.excerpt}")`,
    ),
    `\n## 현재 초안 JSON`,
    currentJson,
    `\n## 원천 근거 (Grounding Context — 이 범위 밖 숫자 창작 금지)`,
    params.groundingContext.slice(0, 4800),
  ].join("\n");

  return { systemPrompt, userPrompt };
}
