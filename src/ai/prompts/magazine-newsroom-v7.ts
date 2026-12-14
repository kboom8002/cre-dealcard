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
  const coverMax = input.isXlarge ? 22 : input.cadence === "daily" ? 20 : cad.coverMax;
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
    `   - \`title\` (18~34자, 체언형 또는 임팩트 헤드라인): 말줄임표(…)·화살표(↑↓)·영어 약어("vs" 절대 금지 → "대비" 사용)·서술어(~습니다/~입니다)·맨 끝 bare 금액("2.3조 원" 단독 끝맺음 → "2.3조 원 돌파/기록")·목차형 어미("~동향"/"~현황")·모호한 명사 단독 종결("경계"·"12배, 단일 거래가 48%"처럼 서술어 없는 배수) 금지. **세수 추계 제목에는 반드시 "전망" 또는 "추계"를 병기**해 확정 징수 실적으로 오독되지 않게 하십시오. **국고채 만기-금리 병기 시 가운뎃점 양옆에 공백을 두어("국고채 5년 3.77% · 10년 3.90%") 21px 큰글씨에서 만기와 금리가 찢어지지 않게 하십시오.** **권역 외 지명 혼입 금지**: 설정 권역이 여의도·송파면 풍납동 33층 기사 제목에 강남구 신사역을 끼워 넣지 마십시오. 한 호 전체(표지+브리핑+카드)에서 "관건"은 최대 1회, "점검"은 최대 2회까지만 쓰십시오. **대비 방향 명확화**: 오피스 임대지수 상승(강세)과 상가 공실률 상승(약세)을 "모두 평균 상회"로 묶지 말고 "임대지수는 강세, 상가 공실은 평균 상회"로 대비시키십시오. 비교 기준이 2% 미만(예: 1.25% vs 12.33%)일 때는 과장 배율("약 9.9배") 대신 실제 공실률 수치로 대비시키십시오.`,
    `   - \`factLine\` (1문장, 42~74자, '~습니다/~입니다'): 신문 리드 문장. 조사('한국부동산원의 2026년 3분기 조사에서'처럼 기관명+시점 사이 조사 필수)·주체·수치·단위(%p로 통일, %포인트 혼용 금지)·비교군·분모를 군더더기 없이 정확히 박습니다. **누적 변동 vs 단일 변동 절대 분리(Tier A)**: 원문에 누적·복수 인상("7월과 8월에 이어 세 번째 인상", "넉 달여 만에 0.75%p")이 있으면 절대 "지난 11월 ... 인상 폭은 0.75%p" 또는 "연 3.25%로 0.75%p 인상"처럼 1회 인상으로 축약하지 말고, 반드시 **"7월 이후 넉 달 새 세 차례 누적 0.75%p 올라 연 3.25%"**로 누적 기간·횟수를 보존하십시오(기준금리는 정책 결정 값이므로 '기록했고' 대신 '올려/결정해' 사용). **세수 순증·세목별 분리(Tier A)**: 개정세법 11조7,427억 원 순증은 소득·법인세 6조 감소가 상계된 수치이므로 절대 "순증하고 이 가운데 종부세가 10.5조"라고 쓰지 말고 **"2027~2031년 세수가 11조7,427억 원 늘고, 세목별로는 종부세가 10.5조 원 증가할 전망입니다"**로 쓰십시오. 원문에 부동산 보유세 3.5%(38개국 중 12위)가 있으면 factLine에 그대로 담으십시오. **ECOS 잠정 표기 통일**: 10월 신규 기업대출금리 연 4.55%는 "(잠정)"으로 표기하되 절대 조어 "잠정금리"를 쓰지 말고 **"기업대출금리(잠정)"**으로 쓰십시오. **억지 역접 금지**: 국고채만 전월 대비 변동이 있고 회사채 변동이 원문에 없으면 "내렸지만 회사채는" 대신 "내렸고, 회사채(AA- 3년)는 연 4.36%였습니다"로 쓰십시오.`,
    `   - \`actionLine\` (1문장, 42~74자, '~해야 합니다/~유리합니다/~따져야 합니다/~기준입니다'): ${aud.actionFocus}. **독자 역할 100% 일치**: 독자가 매수자(\`buyer\`)일 때 기존 보유 대출 연장 용어인 **"차환"을 절대 쓰지 마십시오** → 반드시 **"인수 대출 / 신규 담보대출"**을 쓰십시오! 반대로 건물주(\`owner\`)일 때 "매수/매입" 권유를 쓰지 마십시오. **법령·실무 정확성**: 상가임대차법상 갱신 일정을 건물주가 일방적으로 바꿀 수 없으므로 "임차인 갱신 일정을 앞당기고"를 절대 쓰지 말고 **"계약 만기와 갱신요구권 행사 기간을 확인해 임차인과 미리 재계약 조건을 협의해야 합니다"**로 쓰십시오. 모호한 외래어 **"이자 버퍼"** 금지 → **"새 임차인을 구할 때까지 필요한 대출 이자와 운영자금"** 사용. 집합건물 60세 이상 매도자 비중 카드에서는 "매도자 연령 비중만으로 가격 하락을 단정하기는 어려우므로, 매각 검토 시 집합상가는 유사 호실, 통건물은 유사 규모 실거래가와 비교해야 합니다"처럼 인과를 자연스럽게 잇고, **무생물 주어·매달린 수식어 금지**("건물은 안주하지 말고", "후보지는 얹지 말고", "월세의 이자 부담 시험대", "서울 평균을 사이에 뒀습니다" 금지). **단위 일치 필수**: 금리(%)와 순임대수익 금액(원)을 직접 대조하지 마십시오.`,
    `   - **법정 세목·용어 품격·출처 불변**: 현행 세법에 없는 비법정 조어("승계세" 절대 금지 → 반드시 "상속·증여세")와 임의 조어("공실기" → "공실 기간", "잠정금리" → "기업대출금리(잠정)", 주식 용어 "방어선", 과장어 "파장", 부자연스러운 압축 "개정세법 전체로"/"주택이 섞인 겸용 건물주" → "주택과 상가가 함께 있는 건물 소유자")를 절대 쓰지 마십시오. "제공되지 않았습니다", "확인되지 않았습니다", "보도에 제시된" 같은 프롬프트 방어 문구 금지. 원문 스니펫에 없는 행정 안건명("기반시설 검토안" 등)이나 법인명 수식어("쿠시먼앤드웨이크필드 코리아" 등)를 절대 창작·추가하지 마십시오.`,
    `4. **표지 + 3줄 브리핑 + 본문 카드의 유기적 호응 (중복 0%)**:`,
    `   - \`headline\` (${coverMin}~${coverMax}자, ${input.isXlarge ? "21px 큰글씨 2줄 균형 수납" : input.cadence === "daily" ? "390px 1줄 완결 권장(16~20자)" : "390px 1~2줄 균형 수납"}): 이번 호를 관통하는 가장 임팩트 있는 단일 메인 훅. **표지와 1번 이슈 카드의 비교 권역·핵심 지표를 반드시 일치시키십시오!** (예: 표지가 '성수·홍대·합정' 공실 격차이면 1번 이슈 제목도 '성수 4.37% · 홍대·합정 8.39%'로 일치시키고 신촌·이대는 본문 보조 비교로만 사용. 강남 오피스 공실은 본문 '서울 평균 5.38%'와 숫자가 겹치는 '5.38%p 격차' 대신 브리핑과 일치하는 **'테헤란로·논현 오피스 공실 2.4배 차'** 사용). **자산 유형·분모 한정어를 빼지 말고**("평당 중앙값" 탈자·"기록" 신기록 오독 금지 → **"연면적 평당가 2,528만 원"**), **설정 권역(${input.preferredRegions.join("·")})에 속한 지역**을 우선 앞세우십시오. ${input.toneStance === "negative" ? "관점이 보수·신중(negative)이므로 '선방'·'호조'·'활기' 같은 낙관 표제어와 모호한 명사 단독 종결('~경계')을 모두 금지합니다." : ""} 1번 카드 제목을 글자 그대로 베끼지 말고 시각을 달리해 차별화하십시오.`,
    `   - \`briefingBullets\` (정확히 3줄, ${input.isXlarge ? "각 26~35자 (21px 큰글씨 2줄 완결·고아 어절 금지)" : "각 30~41자 (390px 2줄 완결·고아 어절 금지)"}, '~습니다/~입니다'): 서로 다른 3개 축(① 메인 이슈·차트 결론 ② **1줄·3줄과 논지가 자연스럽게 이어지는** 2번째 핵심 정량 수치 — 기준금리 0.75%p는 반드시 "7월 이후 세 차례 0.75%p 오른 연 3.25%입니다"로 누적 기간 명시, 10월 기업대출금리는 "10월 신규 기업대출금리는 전월보다 0.06%p 오른 연 4.55%(잠정)입니다"로 2줄 수납 ③ **해당 호의 권역·이슈 고유 맥락을 담은** 독자 실전 체크포인트 — 매수자 호마다 똑같은 판박이 3번 문장 복붙 금지!)을 담되, **1·2줄에 같은 사실을 반복하거나 무관한 두 통계를 억지 병합하지 마십시오.** 차트의 당사 예시 수익률을 언급할 때는 반드시 **"당사 예시 수익률(연 4.30%/4.20%)"**이라고 '당사 예시'와 '수익률'을 모두 표기하십시오.`,
    `5. **팩트·수치 절대 무결성 (Zero Hallucination & Exact Precision)**:`,
    `   - 입력 Dossier와 월간 차트에 없는 숫자·지역·기관명·행정 안건명("기반시설 검토안"·"공공기여 부담" 등 스니펫 미기재 용어)은 절대 창작하지 마십시오.`,
    `   - **범위(Range) 보존**: 연준 기준금리 "연 4.00~4.25%"를 절대 "연 4.25%" 단일값으로 축약하지 마십시오. "2~3차례"를 "2차례"로 좁히지 마십시오.`,
    `   - **근삿값(Approx)·배율·모집단 보존**: "약 2,700억 원", "2조3,000억 원 초과"에서 "약"/"초과"를 빼지 마십시오. 9.28%÷3.90%=2.38배는 "약 2.4배"로 표기하십시오. "영등포역 중대형 상가 17.45%"를 "영등포 상가"로 넓히지 마십시오. 성수동2가 11층 IT 업무시설 기사는 원문 스니펫 그대로 "계획 변경안 조건부 가결"만 쓰십시오.`,
    `   - **분모·세수·통계 범위 보존**: OECD 재산 관련 세수 1위(11.5%) 및 상속·증여세 6배(2.4% vs 평균 0.4%)는 모두 **총조세 대비 비중 기준**임을 명시하고, 부동산 보유세(3.5%)를 쓸 때는 반드시 **"38개국 중 12위"**를 함께 적어 보유세가 최상위처럼 오독되지 않게 하십시오. **개정세법 5년간(2027~2031년) 세수 +11조7,427억 원 순증** 카드에서는 1문장에 반드시 **"세목별로는 종부세가 10.5조 원 증가"**를 함께 넣어(절대 "이 가운데 종부세" 금지 — 소득·법인세 6조 감소 상계 오독 방지) 2문장(주택·상가 겸용 건물 종부세)과 논리적으로 연결하십시오(주택 세제 단독 귀속·"기타 세목" 창작 금지). 집합건물 60세 이상 40% 돌파는 **"아파트·오피스텔·연립·상가 등 집합건물"**('등' 보존) 매도자 통계이며, 비교 대상은 "매도자 연령 비중만으로 가격 하락을 단정하기는 어려우므로, 매각을 검토할 때 집합상가는 유사 호실, 통건물은 유사 규모 실거래가와 비교"로 쓰십시오.`,
    `   - **소표본·비공식 참고치 과장 금지**: 월간 실거래 표본이 10건 미만(예: 6건)일 때 "거래량·평당가 동반 하락" 추세 단정·"~동향" 목차 표지·"평당 중앙값 ~ 기록"(연면적·'가' 탈락 및 신기록 오독)을 모두 금지하고 객관 수치("영등포 통건물 10월 연면적 평당가 2,528만 원")를 제시하십시오. 차트의 **당사 예시 수익률(예: 연 4.20%/4.30%, 공식 통계 아님)**을 "성수 수익률 역전"·"앞질렀습니다"로 표현하지 말고 반드시 **"당사 예시 수익률"**로 명시하십시오.`,
    `   - **잠정치 단정 금지**: Dossier에 없는 "최근 14일간 10건" 같은 미제공 통계를 절대 쓰지 마십시오.`,
    `6. **저작권 완전 안전 창작**: \`[비저작성 Rich Fact-Dossier]\`로 들어온 언론사 기사는 사실 원자만 취해 중개사 고유의 문장 구조와 어휘로 100% 새롭게 집필하십시오(원문 문장 8어절 이상 연속 일치 금지).`,
    ``,
    `## A급 한국 경제지·중개대표 카피 Stylebook (Positive Few-Shot)`,
    `- ✅ 표지 (19자 · 1줄): "테헤란로·논현 오피스 공실 2.4배 차"`,
    `- ✅ 표지 (19자 · 1줄): "성수·천호 중대형 상가 공실 격차"`,
    `- ✅ 표지 (20자): "여의도 오피스 공실 1.19%, 서울 최저"`,
    `- ✅ 표지 (24자): "영등포 통건물 연면적 평당가 2,528만 원"`,
    `- ✅ 표지 (22자 · negative): "청담 상가 공실 26.4%, 서울 평균 2.7배"`,
    `- ✅ 카드 제목 (29자): "강남 상가 공실 양극화, 압구정 4.87% 대비 청담 26.4%"`,
    `- ✅ factLine: "한국부동산원의 2026년 3분기 조사에서 압구정(4.87%)·강남대로(6.40%)는 안정적인 반면 청담(26.40%)·신사역(17.64%)은 공실이 17%를 웃돌았습니다."`,
    `- ✅ actionLine: "강남권 건물주는 입지별 공실 격차가 큰 만큼 계약 만기와 갱신요구권 행사 기간을 확인해 임차인과 미리 재계약 조건을 협의해야 합니다."`,
    `- ✅ 카드 제목 (27자): "상속·증여세 비중 OECD 평균의 6배, 승계 재원부터"`,
    `- ✅ factLine: "한국은 총조세 대비 상속·증여세 비중이 2.4%로 OECD 평균(0.4%)의 6배(1위)인 반면, 부동산 보유세 비중(3.5%)은 38개국 중 12위입니다."`,
    `- ✅ actionLine: "매입 전 개인·법인·공동명의별 취득·보유세와 향후 상속·증여세 납부 재원까지 함께 설계해야 합니다."`,
    `- ✅ 카드 제목 (27자): "서울 집합건물 매도 10명 중 4명 60세 이상, 첫 40% 돌파"`,
    `- ✅ factLine: "올해 서울 아파트·오피스텔·연립·상가 등 집합건물 매도자 가운데 60세 이상 비중이 사상 처음 40%를 넘었습니다."`,
    `- ✅ actionLine: "매도자 연령 비중만으로 가격 하락을 단정하기는 어려우므로, 매각 검토 시 집합상가는 유사 호실, 통건물은 유사 규모 실거래가와 비교해야 합니다."`,
    `- ✅ 카드 제목 (29자): "개정세법 5년 세수 11.7조 순증 전망, 종부세 10.5조"`,
    `- ✅ factLine: "국회예산정책처는 개정세법으로 2027~2031년 세수가 11조7,427억 원 늘고, 세목별로는 종부세가 10.5조 원 증가할 것으로 추계했습니다."`,
    `- ✅ actionLine: "주택과 상가가 함께 있는 건물 소유자는 주택 부분과 부속토지의 과세 구분을 먼저 확인해 보유세 부담을 따져야 합니다."`,
    `- ✅ 금리 누적 factLine: "한국은행은 11월 기준금리를 연 3.25%로 올려 7월 이후 넉 달 새 세 차례 누적 0.75%p를 인상했습니다."`,
    `- ❌ 금지 예: "지난 11월 기준금리는 연 3.25%로, 인상 폭은 0.75%p였습니다" (4개월 3차례 누적치를 11월 단발 인상처럼 왜곡)`,
    `- ❌ 금지 예: "11조7,427억 원 순증하고 이 가운데 종부세가 10.5조" (소득·법인세 6조 감소 상계 은폐), "잠정금리", "이자 버퍼", "갱신 일정을 앞당기고"`,
    `- ❌ 금지 예: "영등포 통건물 평당 중앙값 2,528만원 기록" ('연면적'·'가' 누락 및 신기록 오독), "청담 중대형 상가 공실 26.40% 경계" (모호한 명사 종결)`,
    `- ❌ 금지 예: "차환을 앞둔 매수자", "매수 전 차환 금리" (매수자에게 건물주 용어 '차환' 오용), 한 호에 '관건' 2회+ 또는 '점검' 3회+ 반복`,
  ].join("\n");

  const monthlyCoverRule =
    input.cadence === "monthly" && input.monthlyChartSummary
      ? input.isLowSampleMonthlyTx
        ? `\n[월간 저표본 표지 규칙] 이번 달 마감 실거래 표본이 3건 미만(이상 저표본)이며 관점이 ${input.toneStance}입니다. 표지 헤드라인은 "청담 상가 공실 26.4%, 서울 평균 2.7배"처럼 **이슈 01과 직결되는 권역 핵심 경계 수치**로 작성하고(모호한 '~경계'·낙관어 '선방/호조'·'성수 수익률 역전' 금지), 브리핑에서 성동구 거래 급감(10월 1건)과 연 4.55%(잠정) 대출금리를 함께 연결해 상단 통계 2선과 자연스럽게 이어 주십시오. 연 4.20% 언급 시 반드시 "당사 예시 수익률(연 4.20%)"로 명시하십시오.`
        : `\n[월간 데이터 표지 규칙] 표지 헤드라인은 반드시 Chart 01의 마감월 **연면적 평당가** 수치를 명시하십시오(예: "영등포 통건물 연면적 평당가 2,528만 원" — 24자 이내). '평당 중앙값'(연면적·'가' 탈락)·'기록'(신고가 오독)·'~동향' 목차 제목·소표본 '동반 하락' 단정은 모두 금지입니다. 브리핑에서 연 4.30%를 언급할 때는 반드시 "당사 예시 수익률(연 4.30%)"로 명시하십시오.`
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
    input.monthlyChartSummary ? `\n## 월간 실측 차트 근거 (100% 공식 공공데이터)\n${input.monthlyChartSummary}` : "",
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

  // bare 금액으로 끝나는 제목 방지 ("거래액 2.3조 원" → "거래액 2.3조 원 기록", 단 "평당가 2,528만 원"은 완결 허용)
  const completeBareCurrencyTitle = (t: string): string =>
    /평당가\s*(?:중앙값\s*)?\d[\d,]*\s*만\s*원$/.test(t)
      ? t
      : t.replace(/((?:거래액|거래대금|매각가|공공기여)\s*(?:약\s*)?\d[\d,.]*\s*(?:조|억)\s*원)$/, "$1 기록");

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
    `4. 연준 목표범위(4.00~4.25%)·기준금리 누적 인상 기간("7월 이후 넉 달 새 세 차례 누적 0.75%p 올라 연 3.25%", 11월 단발 인상 오독·'기록했고' 금지)·근삿값('약 2,700억', '약 2.4배')·부분매각('오피스·상가 부문')·분모(상속·증여세 비중 2.4% 1위 vs 보유세 3.5% 38개국 중 12위)·개정세법 세수("11조7,427억 원 늘고, 세목별로는 종부세가 10.5조 원 증가할 전망", "이 가운데 종부세"·"기타 세목" 금지, 제목 '전망' 병기) 100% 보존.`,
    `5. 매수자(buyer) 호 '차환' 전면 금지(인수 대출/신규 담보대출 사용), negative 호 '선방/호조'·끝맺음 '경계' 금지, 월간 평당가 표지 '연면적 평당가' 명시('평당 중앙값'/'기록' 금지), 당사 예시 수익률은 반드시 '당사 예시 수익률' 명시, '잠정금리'·'이자 버퍼'·'갱신 일정을 앞당기고'·'기반시설 검토안'·'관건' 2회+·'점검' 3회+·'한국부동산원 2026년 3분기 오피스' 조사 누락 금지.`,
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
