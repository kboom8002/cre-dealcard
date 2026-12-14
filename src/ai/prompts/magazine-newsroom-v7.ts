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
  const coverMax = input.isXlarge ? 24 : input.cadence === "daily" ? 26 : 28;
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
    `   - \`title\` (18~34자, 체언형 또는 임팩트 헤드라인): 말줄임표(…)·화살표(↑↓)·영어 약어("vs" 금지 → "대비" 사용)·서술어(~습니다/~입니다)·맨 끝 bare 금액(예: "2.3조 원" 단독 끝맺음 → "2.3조 원 돌파/기록")·목차형 어미("~동향"/"~현황")·모호한 명사 단독 종결("경계"·서술어 없는 배수)을 금지합니다. 세수 추계·전망 기사는 제목에 반드시 주체("개정세법" 등)와 "전망" 또는 "추계"를 병기해 확정 실적으로 오독되지 않게 하십시오. 만기-금리 병기 시 가운뎃점 양옆에 공백을 두어 큰글씨 줄바꿈 시 숫자가 갈라지지 않게 하십시오. 설정 권역 외 지명을 관련 없는 권역 기사에 혼입하지 말고, 한 호 전체(표지+브리핑+카드)에서 "관건"은 최대 1회, "점검"은 최대 2회까지만 쓰십시오. 강세 지표와 약세 지표를 하나로 뭉뚱그리지 말고 대비 방향을 선명히 쓰며, 기준 비율이 2% 미만인 비교에서는 과장 배율 대신 실제 수치로 대비시키십시오. **이슈 카드 독립성(Tier A)**: 각 이슈 카드의 제목·factLine·actionLine은 반드시 자기 \`[이슈 #N]\` 원천 Dossier에 존재하는 팩트·수치·기관만 사용하십시오. 월간 상단 차트의 평당가·ECOS 4.55%·'당사 예시 수익률'을 다른 언론 기사 카드(예: 매일일보 개발계획 카드, 기준금리 3.25% 기사 카드)에 절대 끌어다 섞지 마십시오.`,
    `   - \`factLine\` (1문장, 42~74자, '~습니다/~입니다'): 신문 리드 문장. 조사(기관명+시점 사이 조사 포함)·주체·수치·단위(%p 통일, %포인트 혼용 금지)·비교군·분모를 군더더기 없이 정확히 박습니다. **누적 변동 vs 단일 변동 분리(Tier A)**: 원문에 복수 회차 누적 변동(기간·횟수 포함)이 있으면 단발 회차 변동으로 축약하지 말고 누적 기간과 횟수를 보존하십시오(기준금리는 정책 결정 값이므로 '기록했고' 대신 '올려/결정해' 사용). **의결일 vs 기사 발행일 분리(Tier A)**: 원문 본문에 위원회 의결일·행사일(예: "지난 9일 도시·건축공동위원회에서 수정")이 있으면 기사 게재일(예: 12월 10일)을 기관 공식 발표일로 바꿔 쓰지 마십시오. **계획·추진 양태 보존(Tier A)**: 원문의 "확보할 계획/추진 예정"을 확정 금액("~원입니다")으로 단정하지 말고 "~할 계획입니다"로 보존하십시오. **세수 순증·세목별 분리(Tier A)**: 증감 세목이 상계된 순증 추계는 총 순증과 주요 세목 증감을 분리 기재하고 금액 표기 단위(조·억)를 통일하십시오. **약어 통일**: "경제협력개발기구" 대신 "OECD"로 통일하고 소유격 중복("OECD의 한국 총조세") 대신 "OECD 집계에서 한국의 총조세"로 쓰십시오. **잠정치 표기 통일**: 잠정 통계는 "지표명(잠정)"으로 쓰십시오.`,
    `   - \`actionLine\` (1문장, 42~74자, '~해야 합니다/~유리합니다/~따져야 합니다/~기준입니다'): ${aud.actionFocus}. **독자 역할 100% 일치**: 독자가 매수자(\`buyer\`)일 때 기존 보유 대출 연장 용어인 "차환"을 쓰지 말고 "인수 대출 / 신규 담보대출"을 사용하십시오. 반대로 건물주(\`owner\`)일 때 "매수/매입" 권유를 쓰지 마십시오. **무생물 주어·병렬 오류 금지(Tier A)**: "상가는 ~따져야 합니다 / 오피스는 ~계산해야 합니다"처럼 무생물을 행위 주어로 쓰지 말고 "상가를 검토할 때는 / 매수자는"으로 쓰며, "법인과 공동명의별" 대신 "개인·법인 명의와 공동소유 지분별"로 정확히 구분하십시오. **상가·업무용 빌딩 종부세 정확성**: 주택 중심 종부세 개편 기사를 상가·꼬마빌딩에 일반화하지 말고 "상가·업무용 빌딩은 건물분 종부세가 없고 부속토지 공시가격이 80억 원을 넘을 때만 과세되므로 토지 공시가격부터 확인"으로 안내하십시오. **시황별 맞춤 처방(상투문 금지)**: 공실률 5% 미만 초저공실 권역 건물주에게 천편일률적인 "공실 대비"를 붙이지 말고 "낮은 공실을 바탕으로 갱신 시 시세 반영 임대 조건 협의"로, 공실이 높은 권역에만 "계약 만기와 갱신요구권 행사 기간을 확인해 임차인과 사전 협의"로 차별화하십시오. **사업지 귀속 구분**: 특정 정비·개발구역의 공공기여 조건을 인근 매물에 직접 부과되는 것처럼 쓰지 마십시오.`,
    `   - **법정 세목·용어 품격·출처 불변**: 비법정 조어("승계세" 금지 → "상속·증여세"), 임의 조어("공실기" → "공실 기간", "잠정금리" → "기업대출금리(잠정)"), 과장어("파장"), 주식 방어 용어("방어선"), 프롬프트 방어 문구("제공되지 않았습니다", "확인되지 않았습니다", "보도에 제시된")를 절대 쓰지 마십시오. 원천 Dossier에 없는 행정 안건명·법인명 수식어를 창작하지 마십시오.`,
    `4. **표지 + 3줄 브리핑 + 본문 카드의 유기적 호응 (중복 0%)**:`,
    `   - \`headline\` (${coverMin}~${coverMax}자, ${input.isXlarge ? "21px 큰글씨 2줄 균형 수납" : input.cadence === "daily" ? "390px 1줄 완결 권장(16~20자)" : "390px 1~2줄 균형 수납"}): 이번 호를 관통하는 가장 임팩트 있는 단일 메인 훅. ${input.cadence === "monthly" ? "**월간호 표지 원칙**: 표지는 상단 월간 차트의 마감월 공식 수치 또는 권역 공식 공실·금리 지표만 쓰며('당사 예시 수익률' 등 내부 참고치 용어 표지 금지), 하단 개별 언론 기사 카드에 차트 수치를 억지로 섞지 마십시오." : "**일간·주간 표지 원칙**: 표지와 1번 이슈 카드의 비교 권역·핵심 지표를 일치시키고, 'A 대비 B 공실'처럼 비교 결론(예: '2.4배', '격차 확대') 없이 끝나지 않게 완결하십시오."} 자산 유형·분모 한정어("통건물", "연면적 평당가", "중대형 상가" 등)를 누락하거나 일반 시세를 신기록("기록")처럼 오독시키지 말고, 설정 권역(${input.preferredRegions.join("·")})에 속한 지역을 우선 앞세우십시오. ${input.toneStance === "negative" ? "관점이 보수·신중(negative)이므로 '선방'·'호조'·'활기' 같은 낙관 표제어와 모호한 명사 단독 종결('~경계')을 모두 금지합니다." : ""} 1번 카드 제목을 글자 그대로 베끼지 말고 시각을 달리해 차별화하십시오.`,
    `   - \`briefingBullets\` (정확히 3줄, ${input.isXlarge ? "각 24~36자 (21px 큰글씨 2줄 완결·고아 어절 금지)" : "각 28~42자 (390px 2줄 완결·고아 어절 금지)"}, '~습니다/~입니다'): 서로 다른 3개 축(① 표지·메인 이슈·차트 결론 — **월간호 1줄차는 마감월 1~2개 핵심 수치만 1문장 42자 이내로 간결하게 요약하며, 6개월 전체 시계열 나열·괄호 묶음·파이프(|)·범례 표기('그래프(...)')를 절대 금지** ② 1줄·3줄과 논지가 자연스럽게 이어지는 2번째 핵심 정량 수치·비교 근거 — '평균을 밑돌며 최저' 같은 동어반복 및 '오피스와 대비됩니다' 같은 모호 서술어 금지 ③ 해당 호의 권역·이슈 고유 맥락을 담은 독자 실전 체크포인트 — 서로 무관한 두 이슈를 '각각'으로 억지 병합 금지)을 담으십시오. 비공식 예시 수익률을 인용할 때는 반드시 "당사 예시 수익률"임을 명시하고, 기관명은 "경제협력개발기구" 대신 "OECD"로 쓰십시오.`,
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
        ? `\n[월간 저표본 표지 규칙] 이번 달 마감 실거래 표본이 3건 미만(저표본)입니다. 표지 헤드라인에는 실거래 평당가나 내부 가정치('당사 예시 수익률')를 쓰지 말고, 권역 공식 지표(공실률·기준금리·대출금리·거래 건수 변화)로 작성하십시오. 브리핑 1줄차는 42자 이내 1문장으로 마감월 저표본(예: "10월 통건물 거래가 1건에 그쳐 표본이 적습니다.")만 간결히 요약하십시오. 하단 이슈 카드는 절대 차트 수치나 당사 예시 수익률을 끌어다 섞지 말고 각 카드의 원천 Dossier만 독립 서술하십시오.`
        : `\n[월간 데이터 표지 규칙] 표지 헤드라인은 반드시 **권역명(예: 영등포 / 송파·강동) + 통건물 연면적 평당가 + 마감월 대표값** 형식(예: "영등포 통건물 연면적 평당가 2,528만 원", "송파·강동 통건물 연면적 평당가 2,933만 원")으로 쓰고, 권역명과 '통건물'·'연면적 평당가'를 절대 생략하지 마십시오('중앙값' 단어는 표지에서 생략 가능). 신고 집계 중인 잠정월(11월 잠정) 수치는 표지 단독 확정값으로 절대 쓰지 말고, 브리핑에서 언급할 때도 반드시 '(잠정)'을 붙이십시오. 브리핑 1줄차는 42자 이내 1문장으로 마감월 핵심 변화만 요약(6개월 전체 나열 금지)하고, 하단 이슈 카드에는 상단 차트 수치나 당사 예시 수익률을 절대 섞지 마십시오.`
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
    `4. 금리 목표범위(Range)·누적 인상 기간 및 횟수·근삿값('약'/'초과')·부분 매각 범위·국제 비교 분모 및 순위·다년 세수 순증과 세목별 증감 분리·제목 '전망/추계' 병기·원문 위원회 의결일(기사 발행일로 치환 금지)·'확보할 계획' 양태를 100% 보존하십시오.`,
    `5. 매수자(buyer) 호 '차환' 금지(인수 대출/신규 담보대출 사용), 건물주(owner) 호 매수 권유 금지, negative 호 낙관 표제어('선방/호조')·모호한 명사 종결('~경계') 금지, 월간 평당가 표지 마감월 대표값 고정+'통건물 연면적 평당가' 명시(11월 잠정치 단독 표지 금지·'당사 예시' 표지 금지), 브리핑 6개월 시계열 나열·파이프(|)·'그래프(...)' 금지(42자 이내 1문장), 언론 보도 출처 카드에 원문에 없는 차트 수치·ECOS 4.55%·당사 예시 수익률 혼입 금지(한국은행 ECOS 출처 카드 자체에는 원문 '연 4.55%' 포함), '경제협력개발기구'→'OECD' 통일, 무생물 주어('상가는 ~따져야') 금지, 비법정·임의 조어('승계세'·'잠정금리'·'이자 버퍼'·'공실기') 및 '관건' 2회+/'점검' 3회+ 반복을 금지하십시오.`,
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
