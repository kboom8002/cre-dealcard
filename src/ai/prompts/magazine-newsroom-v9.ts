/**
 * @file src/ai/prompts/magazine-newsroom-v9.ts
 * @description CRE DealCard v9 — Positive Editorial OS 통합 편집 프롬프트 빌더.
 *
 * v7(26.7KB, ~85개 부정 금지어 + 자기오염) 대비 구조 혁신:
 *  1. 시스템 프롬프트 80%+ 경량화: Claude 15원칙 긍정 스타일북(1,615자, 시장 수치 0개) +
 *     ChatGPT 법령·통계 SSOT 압축판(~600자)만 탑재해 주의력 희석과 자기오염을 원천 차단.
 *  2. 결정론적 편성표(`buildV9EditionSlotPlan`): 슬롯별 역할·글자 수·이슈별 자문 축(angle)·
 *     비중복 자문 종결어미(E1~E8)를 생성 전 코드가 사전 배정.
 *  3. 동적 Positive Few-Shot(`pickV9GoldenExemplars`): 조건 매칭 상위 2개 골든 호만 주입
 *     (실패 문장 Part B는 절대 작성 프롬프트에 넣지 않음).
 *  4. Claim-IR 귀속 잠금(`extractIssueClaimEnvelope`): 복수 사업 합계(신사/강남구청 3곳 1,572억 vs 풍납동 33층),
 *     금리 수준 vs 변동폭, OECD 분모, NABO 5년 추계를 구조화 잠금 메모로 투입.
 */

import type { AxiosUnitIssue, MonthlyRegionalChart } from "@/domain/magazine/types";
import type { NewsPoolItem } from "@/domain/magazine/news-channels";
import { formatFactAtomsForLlm } from "@/domain/magazine/fact-atoms";
import {
  buildMonthlyChartClaimContext,
  extractIssueClaimEnvelope,
  type IssueClaimEnvelope,
} from "@/domain/magazine/claim-ir";
import { V9_POSITIVE_STYLEBOOK } from "./v9/stylebook";
import { V9_CRE_TAX_LEASE_COMPACT_SSOT } from "./v9/cre-tax-lease-factsheet";
import {
  buildV9EditionSlotPlan,
  type V9AudienceRole,
  type V9Cadence,
  type V9EditionSlotPlan,
  type V9ToneStance,
} from "./v9/editorial-matrix";
import { pickV9GoldenExemplars } from "./v9/golden-copy-bank";
import {
  finalizeV7HolisticEdition,
  type V7HolisticEditionInput,
  type V7HolisticEditionOutput,
} from "./magazine-newsroom-v7";

export interface V9HolisticEditionInput extends V7HolisticEditionInput {
  monthlyCharts?: readonly MonthlyRegionalChart[];
  selectedDealSummary?: string;
}

export interface V9HolisticPromptBundle {
  systemPrompt: string;
  userPrompt: string;
  groundingContext: string;
  slotPlan: V9EditionSlotPlan;
  claimEnvelopes: IssueClaimEnvelope[];
  /** 슬롯별 허용 팩트 맵 (Slot-Freeze 수선 및 로컬 비평가 투입용) */
  allowedFactsBySlot: Record<string, string>;
}

const AUDIENCE_LABEL: Record<V9AudienceRole, string> = {
  buyer: "매수·사옥 검토 대표 (관심 건물·매입가·인수 대출·자기자본·실사 중심 — '보유 건물/차환/대환' 금지)",
  owner: "빌딩 보유 건물주 대표 (보유 건물·임대차 만기·재계약·대환·보유세·매각 시점 중심 — 매수 권유·'관심 건물/자기자본 비중' 금지)",
};

const STANCE_LABEL: Record<V9ToneStance, string> = {
  positive: "긍정·선별 기회 (기회 수치와 선별 기준 전면 배치, 하락·부담 팩트도 숨기지 않고 병기)",
  neutral: "객관·균형 자문 (호재 지표와 부담 변수를 대등한 무게로 대비)",
  negative: "보수·리스크 방어 (양호 수치 단독 표지 금지 — 반드시 취약 수치와 대비해 취약 쪽으로 종결, 하방 방어 중심)",
};

function matchSourceForIssue(
  issue: AxiosUnitIssue,
  safeSourcePool: readonly NewsPoolItem[],
): NewsPoolItem | undefined {
  return safeSourcePool.find(
    (s) =>
      String(s.id ?? "") === String(issue.id ?? "") ||
      (issue.url && s.url && issue.url.trim() === s.url.trim()),
  );
}

function buildIssueDossierV9(
  issue: AxiosUnitIssue,
  idx: number,
  safeSourcePool: readonly NewsPoolItem[],
): { block: string; envelope: IssueClaimEnvelope } {
  const matched = matchSourceForIssue(issue, safeSourcePool);
  const license = matched?.licenseKind ?? "publisher_link_only";
  const sourceLabel = (issue.sources || []).join(" · ") || matched?.source || "경제·업계 보도";
  const pubDate = issue.publishedAtYmd || matched?.publishedAt?.slice(0, 10) || "최근";

  const envelope = extractIssueClaimEnvelope(
    matched ?? {
      id: issue.id,
      title: issue.title,
      summary: issue.brief,
      source: sourceLabel,
      channel: issue.channel,
      licenseKind: "publisher_link_only",
    },
    issue.id,
    idx,
  );

  let coreFactText = "";
  if (license === "public_stat_open" || license === "gov_notice_fact") {
    coreFactText = `[1차 공공원천 · 자유이용] 제목: ${matched?.title ?? issue.title} | 팩트: ${matched?.summary ?? issue.brief}`;
  } else if (matched?.factAtoms && matched.factAtoms.version === 1) {
    coreFactText = `[비저작성 Fact-Atom · 문장 재창작 필수] ${formatFactAtomsForLlm(matched.factAtoms, {
      clusterSources: matched.clusterSources,
    })}`;
  } else {
    coreFactText = `[비저작성 핵심 팩트 · 재창작 필수] 사건=${matched?.title ?? issue.title}`;
  }

  const lines = [
    `[이슈 #${idx + 1}] id="${issue.id}" | channel="${issue.channel}" | pub="${pubDate}" | 출처="${sourceLabel}"`,
    `  ${coreFactText}`,
    ...envelope.lockedSummaryLines.map((l) => `  ${l}`),
    ...envelope.scopeGuardNotes.map((g) => `  [귀속잠금] ${g}`),
  ];

  return { block: lines.join("\n"), envelope };
}

/**
 * v9 통합 편집 프롬프트를 조립한다.
 */
export function buildV9HolisticEditionPrompt(
  input: V9HolisticEditionInput,
): V9HolisticPromptBundle {
  const cadence: V9Cadence = input.cadence;
  const isXlarge = Boolean(input.isXlarge);
  const chartCtx = buildMonthlyChartClaimContext(input.monthlyCharts);
  const isLowSample = Boolean(input.isLowSampleMonthlyTx || chartCtx.isLowSampleTx);

  const slotPlan = buildV9EditionSlotPlan({
    cadence,
    audienceRole: input.audienceRole,
    toneStance: input.toneStance,
    isXlarge,
    isLowSampleMonthlyTx: isLowSample,
    preferredRegions: input.preferredRegions,
    issues: input.candidateIssues.map((u) => ({
      id: u.id,
      channel: u.channel,
      title: u.title,
      brief: u.brief,
    })),
  });

  const dossierResults = input.candidateIssues.map((u, idx) =>
    buildIssueDossierV9(u, idx, input.safeSourcePool),
  );
  const dossierBlocks = dossierResults.map((r) => r.block);
  const claimEnvelopes = dossierResults.map((r) => r.envelope);

  // Part A Positive Golden Exemplars 상위 2개 동적 선택
  const exemplars = pickV9GoldenExemplars(
    {
      cadence,
      audienceRole: input.audienceRole,
      toneStance: input.toneStance,
      isXlarge,
    },
    2,
  );

  const exemplarBlock = exemplars
    .map((ex, i) =>
      [
        `[모범 예시 ${i + 1} (${ex.id}) — 문체·길이·구조만 참고, 아래 수치·지명 복사 절대 금지]`,
        JSON.stringify(
          {
            headline: ex.headline,
            briefingBullets: ex.briefingBullets,
            issues: ex.issues.map((it) => ({
              title: it.title,
              factLine: it.factLine,
              actionLine: it.actionLine,
            })),
          },
          null,
          2,
        ),
      ].join("\n"),
    )
    .join("\n\n");

  const slotPlanBlock = [
    `## 이번 호 편성표 (slotPlan — 지정된 역할·종결·글자 수 엄수)`,
    `- headline (${slotPlan.headlineChars[0]}~${slotPlan.headlineChars[1]}자, 체언형·서술어/말줄임표/화살표/연도·분기 접두어 금지): ${slotPlan.headlineFormula}`,
    `- 공통 문체·정합 잠금: (1) 표지는 반드시 핵심 수치와 판단을 포함하며(숫자 없는 주제명 단독·',금리' 절단 금지), 표지에 쓴 % 수치와 표지에 비교 축으로 언급한 권역(예: '성수 대비 홍대·합정')은 반드시 본문 공실·핵심 이슈 카드(unitIssues 중 1개 이상 factLine)에도 해당 권역의 공실률(%)과 함께 근거로 해설해야 함(브리핑에만 쓰고 이슈 카드에서 누락 금지). (2) 모든 이슈는 정확히 factLine(1문장) + actionLine(1문장) = 2문장, 제목과 factLine의 권역·수치가 정확히 일치해야 함. (3) 원천에 없는 연도('2024년')·'잠정'·법령 기준일('6월 1일 전')·공제액('80억 원') 임의 삽입 금지, 'OECD가 12월 14일 발표한' 금지(반드시 '12월 14일 보도된 OECD 통계에서'로 기사 보도일 구분), '11조 7,427억 원' 뒤 '순증/증가' 누락 및 '개정세법 전체 5년간 세수 ... 순증, 종부세 ... 증가를 추계' 같은 조사 탈락 비문 금지(반드시 '개정세법 전체로 5년간 세수가 11조 7,427억 원 순증하고, 종부세는 약 10.5조 원 증가할 것으로 추계했습니다' 완결 복문 사용), '1.55%p' 쓸 때 '당시 기준금리(연 3.00%)' 누락 금지, '조건부 가결' 누락 금지, 기사 게재일을 서울시 발표일로 표기 금지, 한은 7·8·11월 인상을 '연속 인상' 표기 금지. (4) 이슈 제목은 '한국부동산원,'·'한국은행,'·'국회예산정책처,'·'CBRE 코리아,' 같은 통신사식 기관명 머리말 없이 권역·지표·사건을 바로 앞세운 경제지 헤드라인으로 쓰며, 전국 통계 제목에 특정 권역명을 억지로 붙이지 말 것. (5) ${cadence === "monthly" ? "월간호이므로 '이번 주' 절대 금지 · 근거 없는 '이달 안에'/'만기 석 달 전' 금지" : "주제별 시제 다양화"}. (6) 현업 표준어('대출 가능 금액과 담보인정비율(LTV), 고정·변동 금리' — '담보 비중'·'대출 한도(LTV)' 혼용 및 가운뎃점 연쇄 금지, 건물주 호는 '대환' 통일), 호칭 규칙('대표님께서는 ... 일이 먼저입니다/편이 안전합니다/수월해집니다' 비호응 절대 금지 · '대표님' 호당 최대 1회), 띄어쓰기('압구정 공실', '11조 7,427억 원', '약 10.5조 원', '2027~2031년', 쉼표 뒤 공백)·공식 상권명('분당역세권')·'중대형 상가' 구분·정중한 격식체 엄수.`,
    `- briefing[0] (${slotPlan.briefingChars[0]}~${slotPlan.briefingChars[1]}자): ${slotPlan.briefingRoles[0]}`,
    `- briefing[1] (${slotPlan.briefingChars[0]}~${slotPlan.briefingChars[1]}자): ${slotPlan.briefingRoles[1]}`,
    `- briefing[2] (${slotPlan.briefingChars[0]}~${slotPlan.briefingChars[1]}자): ${slotPlan.briefingRoles[2]}`,
    ...slotPlan.issues.map(
      (p) =>
        `- issues[${p.issueIndex}] (id="${p.issueId}" · ${p.issueType}): title=${p.titleChars[0]}~${p.titleChars[1]}자(기관명 머리말 금지 · 권역·지표·핵심 변화 체언형 · 어말 절단 금지 · 전국 통계에 지역명 억지 부착 금지) | factLine=${p.factChars[0]}~${p.factChars[1]}자(기관·시점·구체 수치 1문장, ${isXlarge ? "최대 64자" : "최대 72자"}) | actionLine=${p.actionChars[0]}~${p.actionChars[1]}자(fact+action 합계 ${isXlarge ? "128자" : "140자"} 이내 · 자문축="${p.angle}" · 지정종결=${p.ending.id}("${p.ending.pattern}"))`,
    ),
  ].join("\n");

  const systemPrompt = [
    V9_POSITIVE_STYLEBOOK,
    "",
    V9_CRE_TAX_LEASE_COMPACT_SSOT,
  ].join("\n");

  const userPrompt = [
    `## 발행 조건`,
    `- 호수/일시: ${input.monthLabel} (${input.issueDate} · ${cadence})`,
    `- 독자 역할: ${input.audienceRole} — ${AUDIENCE_LABEL[input.audienceRole]}`,
    `- 거래 관점: ${input.toneStance} — ${STANCE_LABEL[input.toneStance]}`,
    `- 설정 주력 권역: ${input.preferredRegions.join(", ") || "서울 주요 상권"}`,
    `- 글자 크기: ${isXlarge ? "21px 시니어 큰글씨 (괄호 복합어 금지, 짧은 문장, 무공백 9자+ 어절 금지)" : "15px 표준 모바일"}`,
    input.selectedDealSummary ? `- 동봉 매물 요약(참고): ${input.selectedDealSummary}` : "",
    input.usedHeadlines && input.usedHeadlines.length > 0
      ? `- 직전 호 표지(중복 금지): ${input.usedHeadlines.join(" / ")}`
      : "",
    "",
    slotPlanBlock,
    cadence === "monthly" && (input.monthlyChartSummary || chartCtx.lockedChartLines.length > 0)
      ? [
          "\n## 월간 실측 차트 근거 (100% 공식 공공데이터 — 이슈 카드에 차트 수치 재탕 금지)",
          ...chartCtx.lockedChartLines,
          input.monthlyChartSummary ?? "",
        ]
          .filter(Boolean)
          .join("\n")
      : "",
    input.cadenceDigestSummary
      ? `\n## 주기별 공식 시장 롤업 근거\n${input.cadenceDigestSummary}`
      : "",
    input.brokerStyleGuidelines
      ? `\n## 중개사 문체 스타일 참고\n${input.brokerStyleGuidelines}`
      : "",
    `\n## 이번 호 확정 이슈 원천 Dossier (${input.candidateIssues.length}건 — id 순서와 개수 유지, 각 이슈는 자기 #N 원천만 사용)`,
    ...dossierBlocks,
    `\n## Positive Golden Exemplars (형식·리듬 참고 전용 — 수치·지명 복사 금지)`,
    exemplarBlock,
    `\n## 출력 JSON 스키마 (코드펜스 없이 순수 JSON 객체만 반환)`,
    `{`,
    `  "headline": "편성표 글자 수와 관점 공식 준수",`,
    `  "briefingBullets": ["briefing[0]", "briefing[1]", "briefing[2]"],`,
    `  "issues": [`,
    `    { "id": "원천 id 그대로", "title": "...", "factLine": "...", "actionLine": "..." }`,
    `  ]`,
    `}`,
  ]
    .filter((line) => line !== undefined)
    .join("\n");

  const groundingContext = [
    ...chartCtx.lockedChartLines,
    input.monthlyChartSummary ?? "",
    ...dossierBlocks,
  ]
    .filter(Boolean)
    .join("\n");

  const allowedFactsBySlot: Record<string, string> = {
    headline: groundingContext,
    "briefing[0]": [chartCtx.lockedChartLines[0] ?? "", dossierBlocks[0] ?? "", groundingContext.slice(0, 1200)]
      .filter(Boolean)
      .join("\n"),
    "briefing[1]": [chartCtx.lockedChartLines[1] ?? "", dossierBlocks[1] ?? "", groundingContext.slice(0, 1200)]
      .filter(Boolean)
      .join("\n"),
    "briefing[2]": [dossierBlocks[2] ?? dossierBlocks[0] ?? "", groundingContext.slice(0, 1200)]
      .filter(Boolean)
      .join("\n"),
  };

  dossierBlocks.forEach((blk, idx) => {
    allowedFactsBySlot[`issues[${idx}].title`] = blk;
    allowedFactsBySlot[`issues[${idx}].factLine`] = blk;
    allowedFactsBySlot[`issues[${idx}].actionLine`] = [
      blk,
      input.selectedDealSummary ? `동봉 매물 요약: ${input.selectedDealSummary}` : "",
    ]
      .filter(Boolean)
      .join("\n");
  });

  return {
    systemPrompt,
    userPrompt,
    groundingContext,
    slotPlan,
    claimEnvelopes,
    allowedFactsBySlot,
  };
}

/**
 * v9 비파괴 후처리: v7의 무파괴 정제(공백·NBSP·OECD·연준 범위 보존·출처/채널 불변)에
 * `넉\u00A0달`, `전\u00A0층`, `서울\u00A09.90%` 보호 및 v9 길이 상한을 결합한다.
 */
export function finalizeV9HolisticEdition(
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
  const base = finalizeV7HolisticEdition(raw, baselineIssues, opts);
  const addSafeNbsp = (s: string) =>
    s
      .replace(/([가-힣])(\d+\.\d+%)/g, "$1 $2")
      .replace(/넉\s+달/g, "넉\u00A0달")
      .replace(/전\s+층/g, "전\u00A0층")
      .replace(/서울\s+(5\.38|9\.90)%/g, "서울\u00A0$1%");

  return {
    headline: addSafeNbsp(base.headline),
    briefingBody: addSafeNbsp(base.briefingBody),
    unitIssues: base.unitIssues.map((u) => ({
      ...u,
      title: addSafeNbsp(u.title),
      brief: addSafeNbsp(u.brief),
    })),
  };
}
