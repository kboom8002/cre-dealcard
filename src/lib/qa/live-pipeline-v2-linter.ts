/**
 * @file src/lib/qa/live-pipeline-v2-linter.ts
 * @description Live Pipeline 테스트 고도화 v2 — Layer 0(L0) Pre-LLM 결정론적 린터 &
 *   Smart Frontier Council(L3, <=12건) 자동 샘플러.
 */

import { isDisqualifiedDealCardStrength } from "@/ai/prompts/broker-deal-card";
import {
  CHANNEL_FIXED_TONE,
  charLength,
  parseMarketBriefingBullets,
} from "@/domain/magazine/issue-clustering";
import {
  areArticlesSameEvent,
  hasUnanchoredMultiplierClaim,
  inferPublisherFromUrl,
  isArticleFreshForCadence,
  isCreRelevantArticle,
  type SpecificNewsChannelId,
} from "@/domain/magazine/news-channels";
import {
  classifyNewsLicenseKind,
  findVerbatimCopyOverlap,
} from "@/domain/magazine/fact-atoms";
import { validateBlindPoints } from "@/lib/deal-card/blind-guard";
import { toKstDate } from "@/lib/magazine/kst";
import {
  DEAL_CARD_HEADLINE_MAX,
  DEAL_CARD_LINE_MAX,
  countDealCardChars,
  findUngroundedNumbers,
  isCompleteDealCardLine,
} from "@/lib/deal-card/copy-limits";
import type {
  Live14CaseShowcaseDataset,
  LiveDealCardCaseRecord,
  LiveNewsletterCaseRecord,
} from "@/lib/qa/live-14case-showcase-types";

export interface L0Violation {
  ruleId: string;
  caseId: string;
  slotId: string;
  severity: "P0" | "P1";
  excerpt: string;
  message: string;
}

export interface L0LintResult {
  passed: boolean;
  p0Count: number;
  p1Count: number;
  violations: L0Violation[];
}

const NL_PROMO_NOISE_RE =
  /AI\s*거품|빅테크|첨단\s*대출|생산적\s*금융|종신보험|사망보험|특판\s*예금|특판\s*적금|파킹통장|주택담보대출|주담대|분양\s*잔금|수분양자\s*잔금|보금자리론|스탬프\s*투어|경품\s*(?:증정|이벤트|추첨)|치킨\s*등\s*경품|보드게임\s*참여|오늘밤\s*서울은|서울윈터페스티벌|야간\s*명소\s*안내\s*캠페인|테마코스\s*안내/i;

const NON_STATION_YEOK_RE =
  /(?:지역|권역|구역|영역|광역|전역|내역|이역|무역|검역|방역|면역|번역|통역|배역|주역|역할|역세|지하철역|전철역|환승역|기차역)$/;

function findLeakedStationToken(text: string): string | null {
  for (const m of text.matchAll(/[가-힣0-9]{2,8}역(?![가-힣])/g)) {
    const tok = m[0];
    if (!NON_STATION_YEOK_RE.test(tok)) return tok;
  }
  return null;
}

const NL_BROKEN_OVERMASK_PATTERNS: readonly RegExp[] = [
  /일대\s*[~-]\s*\d+\s*층|일대-\d+|일대\s+일대|인근·2층|인근층|샘플동|입지으로|OO(?:사옥|빌딩|타워|스퀘어|프라자)|●●●|OO-OO|OO번지|https?:\/\/|…|\.{2,}|대형\s*프랜차이즈|외관\s*리모델링\s*수익\s*개선|\d{1,2}m\s*[×xX·,/]\s*\d{1,2}m|(?<!평당\s*)\d+\s*억(?:원)?(?:대)?\s+[\d,]+\s*만(?:원)?대|개인이\s+[^.\n]{0,30}개인\s*명의|보여\s+[^.\n]{0,18}보였습니다|부담이\s*제기됐습니다|부문\s+[가-힣A-Za-z0-9]{2,16}(?:이|가)\s+|부문을\s+[^.\n]{0,30}(?:매각됐|거래됐|팔렸)|살피십시오|로\s+인상과|(?:법무법인|세무법인|법무·세무법인)\s*입점|차량\s*접근이\s*편리합니다|금리차\s*\d+(?:\.\d+)?\s*(?:%포인트|%p)\s*(?:확대|축소)|건물로[^.\n]{1,20}건물에|도로변에\s*승강기를/,
  /([가-힣A-Za-z]{2,})\s+\1(?=\s|$|[,.])/,
  /([가-힣]{2,4})에게\s+\1의\s+/,
  /([가-힣]{2,})(?:을|를)\s+[가-힣\s]{1,12}\1(?:을|를)\s+/,
  /브이플렉스가를\s+|증가\s*추계했습니다|주식의\s*시가\s*넘을\s*때|역세권에\s*접근\s*가능한|추정\s*시가보다\s*10억\s*원?\s*이상\s*낮은/,
  /[\u2580-\u259F\u25A0-\u25FF]|【[^】]*통계\s*그래픽|그래프\s*\(\s*=|\(\s*=1건\s*\)|\|/,
];

const NL_UNIT_DISTORTION_RE =
  /기준금리(?:를|가)?\s*(?:연\s*)?\d+\.\d+%\s*인상|기준금리[^.\n]{0,28}자금\s*계획의\s*기준|무신사[^.]{0,20}공사비|성수\s*매장[^.]{0,12}공사비|임대\s*순수입|임대순수입|미국\s*저금리\s*(?:부동산\s*)?(?:개발\s*)?대출|(?<!약\s)전월의\s*12배|월\s*임대료\s*[^\n.]{1,20}현금흐름|보다\s*연\s*\d+\.\d+%(?!p|포인트)|현금\s*비중을\s*60%|(?:2,?700|[1-9],?\d{3})\s*억[^.\n]{0,80}(?:가격을\s*비교|시세\s*비교\s*사례)/;

const STATUTORY_BARE_60_RE =
  /(?<!상증세법\s*제?)(?<!증여세법\s*제?)(?<!법\s*제?)(?:제\s*)?60조(?=\s*(?:관련|의|상|아래|원칙|시가|규정|기준|제1항|,))/;

const STATUTORY_WRONG_WINDOW_RE =
  /전\s*6개월\s*[~·부터]\s*후\s*6개월|전후\s*6개월|증여(?:일)?\s*전\s*[·,/~]?\s*후\s*(?:각\s*)?[36]\s*개월|전\s*[·,/~]?\s*후\s*(?:각\s*)?3\s*개월(?=\s*(?:등\s*)?평가)/;

function matchesForbiddenToken(text: string, tok: string): boolean {
  if (tok === "0%") {
    return /(?<![0-9.])0(?:\.0+)?\s*%/.test(text);
  }
  return text.toLowerCase().includes(tok.toLowerCase());
}

/**
 * L0-NL-01 ~ L0-NL-10: 부동산뉴스 1건의 결정론적 계약 검사.
 */
export function lintNewsletterRecordV2(
  nl: LiveNewsletterCaseRecord,
  dealMap?: ReadonlyMap<string, LiveDealCardCaseRecord>,
): L0Violation[] {
  const violations: L0Violation[] = [];
  const push = (
    ruleId: string,
    slotId: string,
    severity: "P0" | "P1",
    excerpt: string,
    message: string,
  ) => {
    violations.push({
      ruleId,
      caseId: nl.id,
      slotId,
      severity,
      excerpt: excerpt.slice(0, 120),
      message,
    });
  };

  const commentText = Object.values(nl.dealComments).join(" ");
  const allCopy = [
    nl.headline,
    nl.briefingBody,
    ...nl.unitIssues.map((u) => `${u.title} ${u.subtitle ?? ""} ${u.brief}`),
    commentText,
  ].join(" ");

  // L0-NL-01: Promo/giveaway/off-domain noise
  if (NL_PROMO_NOISE_RE.test(allCopy)) {
    const m = allCopy.match(NL_PROMO_NOISE_RE);
    push("L0-NL-01", "allCopy", "P0", m?.[0] ?? "", "행사·경품·비부동산 노이즈가 뉴스레터 본문에 포함되었습니다.");
  }
  const refIssueMs = Date.parse(nl.issueDate || "");
  const effectiveRefMs = Number.isFinite(refIssueMs) ? refIssueMs : Date.now();
  for (let i = 0; i < nl.unitIssues.length; i += 1) {
    const u = nl.unitIssues[i];
    if (nl.cadence === "daily" && u.channel === "culture_lifestyle") {
      push("L0-NL-01", `issue[${i}].channel`, "P0", u.title, "Policy 3-A: 일간호에 문화·라이프 채널 기사가 포함되었습니다.");
    }
    if (!isCreRelevantArticle({ title: u.title, summary: u.brief })) {
      push("L0-NL-01", `issue[${i}]`, "P0", u.title, "isCreRelevantArticle 기준 비적합 이슈가 포함되었습니다.");
    }
    if (hasUnanchoredMultiplierClaim(`${u.title} ${u.brief}`)) {
      push("L0-NL-04", `issue[${i}]`, "P0", u.title, "비교 기준 시점이 누락된 배수 표현('10배 껑충' 등)이 포함되었습니다.");
    }
    const matchedRaw = (nl.rawCandidateArticles || []).find(
      (a) => (u.url && a.url === u.url) || areArticlesSameEvent(a.title, u.title),
    );
    const pubAt = u.publishedAt ?? matchedRaw?.publishedAt;
    const isOfficialPublicStat =
      String(matchedRaw?.id ?? u.id ?? "").startsWith("pub-") ||
      String(u.eventClusterId ?? "").startsWith("pubstat:") ||
      /공공데이터\s*분석|한국부동산원\s*R-ONE|한국은행\s*(?:ECOS|경제통계시스템)|국회예산정책처(?:\s*나보포커스)?|OECD\s*세입통계|국토교통부\s*실거래가\s*공개시스템\s*공개자료\s*자체\s*집계/.test(
        `${matchedRaw?.source ?? ""} ${(u.sources ?? []).join(" ")}`,
      );
    const isFresh = (() => {
      if (!pubAt) return true;
      if (!isOfficialPublicStat) {
        return isArticleFreshForCadence(pubAt, nl.cadence, effectiveRefMs);
      }
      const pubMs = Date.parse(String(pubAt).trim());
      if (!Number.isFinite(pubMs)) return true;
      const ageDays = (effectiveRefMs - pubMs) / 86_400_000;
      return ageDays >= -2 && ageDays <= 105.5;
    })();
    if (pubAt && !isFresh) {
      push(
        "L0-NL-01",
        `issue[${i}].publishedAt`,
        "P0",
        `${u.title} (${pubAt})`,
        `주기(${nl.cadence}) 신선도 한도를 초과한 노후 기사가 편입되었습니다.`,
      );
    }
    if (pubAt && nl.issueDate && /^\d{4}-\d{2}-\d{2}$/.test(nl.issueDate)) {
      const pubMs = Date.parse(pubAt);
      if (Number.isFinite(pubMs)) {
        const pubKstYmd = toKstDate(new Date(pubMs));
        if (pubKstYmd > nl.issueDate) {
          push(
            "L0-NL-11",
            `issue[${i}].publishedAt`,
            "P0",
            `발행일 ${nl.issueDate} < 기사일 ${pubKstYmd}`,
            "표시 발행일보다 미래에 공개된 기사가 수록되었습니다(시간 역전 금지).",
          );
        }
      }
    }
  }
  const hasTruncatedTwoTimesTitle = (nl.rawCandidateArticles || []).some(
    (a) =>
      /(?:…|\.{2,})\s*$/.test(String(a.title ?? "")) &&
      /두\s*배/.test(String(a.title ?? "")) &&
      !/두\s*배/.test(String(a.summary ?? "")),
  );
  if (hasTruncatedTwoTimesTitle && /두\s*배(?:로)?\s*(?:늘었|늘었다|증가|커졌)/.test(allCopy)) {
    push(
      "L0-NL-04",
      "allCopy",
      "P0",
      "두 배로 늘었습니다",
      "말줄임표로 절단된 원문제목만으로 비교 기준 없는 시계열 증가('두 배로 늘었습니다')를 단정했습니다.",
    );
  }

  const titlesToCheck = [
    { slot: "headline", text: nl.headline },
    ...nl.unitIssues.map((u, idx) => ({ slot: `issue[${idx}].title`, text: u.title })),
  ];
  for (const t of titlesToCheck) {
    if (/(?:·후|·전|일부|\s약|\s총)$/.test(t.text.trim())) {
      push("L0-NL-09", t.slot, "P0", t.text, "제목 말미가 어절 중간('·후/·전/일부/약/총')에서 절단되었습니다.");
    }
  }

  // L0-NL-02: Chart metadata & unit leaks
  for (let i = 0; i < nl.monthlyCharts.length; i += 1) {
    const ch = nl.monthlyCharts[i];
    const seriesLabels = ch.series.map((s) => s.label).join(" ");
    const labelStr = `${ch.authorityLabel ?? ""} ${ch.title} ${ch.highlightMetric?.label ?? ""} ${seriesLabels}`;
    if (/v2026-H2|가정\s*대출|표준\s*건축비|표준\s*평균/.test(labelStr)) {
      push("L0-NL-02", `chart[${i}]`, "P0", labelStr, "내부 버전 코드(v2026-H2) 또는 금지된 가정치/표준건축비/표준평균 라벨이 노출되었습니다.");
    }
    if (/\bvs\b/i.test(ch.title)) {
      push("L0-NL-02", `chart[${i}].title`, "P0", ch.title, "한국어 지면 차트 제목에 영어 약어 'vs'가 노출되었습니다 ('와 ... 비교' 사용 필수).");
    }
    if (/\(가정치\)|동봉\s*매물과\s*무관/.test(`${ch.highlightMetric?.value ?? ""} ${ch.highlightMetric?.deltaText ?? ""}`)) {
      push(
        "L0-NL-02",
        `chart[${i}].highlightMetric`,
        "P0",
        ch.highlightMetric?.value || ch.highlightMetric?.deltaText || "",
        "차트 대표값 또는 deltaText에 불필요한 '(가정치)' 꼬리 또는 내부 QA 문구('동봉 매물과 무관')가 남아 있습니다.",
      );
    }
    if (/보다\s*연\s*\d+\.\d+%(?!p|포인트)|현금\s*비중을\s*60%|충분히\s*감당할\s*수/.test(ch.buyerImplication ?? "")) {
      push(
        "L0-NL-02",
        `chart[${i}].buyerImplication`,
        "P0",
        ch.buyerImplication ?? "",
        "차트 시사점에 '%p' 단위 누락, 현금 비중(60%) 처방, 또는 총임대료 예시 기준 '충분히 감당' 과장 안심 문구가 포함되어 있습니다.",
      );
    }
    if (
      ch.chartType === "bok_loan_rate_cap_spread" &&
      /수익률/.test(ch.buyerImplication ?? "") &&
      !/예시|참고/.test(ch.buyerImplication ?? "")
    ) {
      push(
        "L0-NL-02",
        `chart[${i}].buyerImplication`,
        "P0",
        ch.buyerImplication ?? "",
        "금리·수익률 차트 시사점에서 비공식 '당사 참고 예시' 꼬리표가 누락되었습니다.",
      );
    }
    if (nl.audienceRole === "owner" && /매물\s*실사로\s*확인/.test(ch.buyerImplication ?? "")) {
      push(
        "L0-NL-02",
        `chart[${i}].buyerImplication`,
        "P0",
        ch.buyerImplication ?? "",
        "건물주(owner) 호 차트 체크포인트에 매수자용 '매물 실사' 문구가 잔존합니다.",
      );
    }
    if (ch.highlightMetric?.deltaText && /월평균\s*\d+(?:\.\d+)?건\s*대비\s*저점\s*\(-\d+건\)/.test(ch.highlightMetric.deltaText)) {
      push(
        "L0-NL-02",
        `chart[${i}].highlightMetric.deltaText`,
        "P0",
        ch.highlightMetric.deltaText,
        "월평균 대비 기준과 전월 대비 차감(-N건)을 한 괄호에 혼합 표기했습니다.",
      );
    }
    if (
      ch.regionKey === "seongsu" &&
      !nl.preferredRegions.some((r) => r.includes("광진")) &&
      /광진/.test(`${ch.regionLabel} ${ch.title} ${ch.subtitle ?? ""} ${ch.buyerImplication ?? ""}`)
    ) {
      push(
        "L0-NL-02",
        `chart[${i}].regionLabel`,
        "P0",
        `${ch.regionLabel} / ${ch.title}`,
        "성수·성동 권역 차트에 설정에 없는 '광진' 지명이 노출되었습니다.",
      );
    }
  }

  // L0-NL-03: Statutory tax precision & non-statutory tax coinage guard (v7 R2)
  if (/승계세/.test(allCopy)) {
    push("L0-NL-03", "allCopy", "P0", "승계세", "현행 세법에 없는 비법정 세목 조어('승계세')가 사용되었습니다 ('상속·증여세' 사용 필수).");
  }
  if (STATUTORY_BARE_60_RE.test(allCopy) || STATUTORY_WRONG_WINDOW_RE.test(allCopy)) {
    const m = allCopy.match(STATUTORY_BARE_60_RE) || allCopy.match(STATUTORY_WRONG_WINDOW_RE);
    push("L0-NL-03", "allCopy", "P0", m?.[0] ?? "", "상증세법 제60조 약칭 누락 또는 평가기간 오기(전·후 3개월 / 전후 6개월)가 검출되었습니다.");
  }
  if (/전\s*6개월[·~]후\s*3개월\s*감정\s*사례로\s*평가/.test(allCopy) && !/매매·감정|시가/.test(nl.briefingBody)) {
    push("L0-NL-03", "briefingBody", "P0", nl.briefingBody, "증여재산 시가 평가 원칙과 매매 사례를 생략하고 감정 사례만으로 좁혀 표기했습니다.");
  }
  for (let i = 0; i < nl.unitIssues.length; i += 1) {
    if (/^상증세법\s*제?60조,\s*꼬마빌딩\s*사후\s*감정/.test(nl.unitIssues[i].title.trim())) {
      push(
        "L0-NL-03",
        `issue[${i}].title`,
        "P0",
        nl.unitIssues[i].title,
        "사후 감정 과세 쟁점 제목 전면에 시가 원칙 조항(제60조)이 단독 배치되어 근거 조항 오독을 유발합니다.",
      );
    }
  }

  // L0-NL-04: Unit / scope distortion (including partial-sale scope qualifier like '오피스·상가 부문')
  if (NL_UNIT_DISTORTION_RE.test(allCopy)) {
    const m = allCopy.match(NL_UNIT_DISTORTION_RE);
    push("L0-NL-04", "allCopy", "P0", m?.[0] ?? "", "금리·배수·비용 범위 또는 임대 순수입 단위 왜곡이 검출되었습니다.");
  }
  if (
    /(?:재산세·상속세[^.\n]{0,28}OECD|OECD[^.\n]{0,28}재산세·상속세)/.test(allCopy) &&
    !/재산\s*관련\s*세/.test(allCopy)
  ) {
    push(
      "L0-NL-04",
      "allCopy",
      "P0",
      "재산세·상속세 OECD",
      "OECD 재산 관련 세수 통계(취득세·증권거래세·재산세·상증세 합계)를 '재산세·상속세'만으로 축소 왜곡했습니다.",
    );
  }
  if (/(\d+%|\s*이상)(?:가|이)\s+[가-힣·]+(?:가|이)\s+차지했습니다/.test(allCopy)) {
    push(
      "L0-NL-04",
      "allCopy",
      "P0",
      allCopy.match(/(\d+%|\s*이상)(?:가|이)\s+[가-힣·]+(?:가|이)\s+차지했습니다/)?.[0] ?? "",
      "이중 주격 조사 비문('...가 ...가 차지했습니다')이 검출되었습니다.",
    );
  }
  const hasPartialScopeSource = (nl.rawCandidateArticles || []).some((art) => {
    const srcText = `${art.title} ${art.summary}`;
    const scopeMatch = srcText.match(/([가-힣·]+)\s*부문/);
    if (!scopeMatch) return false;
    const sharedNum = srcText.match(/\d{3,4}억/)?.[0];
    if (!sharedNum) return false;
    return nl.unitIssues.some((u) => {
      const txt = `${u.title} ${u.brief}`;
      return txt.includes(sharedNum) && !txt.includes("부문");
    });
  });
  if (hasPartialScopeSource) {
    push(
      "L0-NL-04",
      "issue[0].brief",
      "P0",
      nl.unitIssues[0]?.brief ?? nl.headline,
      "원문의 부분 매각 범위('OO 부문')가 생략되어 건물 전체 매각처럼 넓어졌습니다.",
    );
  }

  // L0-NL-05: Cadence chart contract (R2.2: exactly 2 distinct non-placeholder public_db charts in monthly, no construction-cost chart on rental-buyer editions)
  if (nl.cadence === "monthly") {
    const distinctChartTypes = new Set(
      nl.monthlyCharts.map((ch) => String(ch.chartType ?? ch.id ?? "").trim()).filter(Boolean),
    );
    const validCharts =
      nl.monthlyCharts.length === 2 &&
      distinctChartTypes.size === 2 &&
      nl.monthlyCharts.every(
        (ch) =>
          Boolean(ch.authorityLabel || ch.subtitle) &&
          Array.isArray(ch.series) &&
          ch.series.length >= 2 &&
          (ch as { isPlaceholder?: boolean }).isPlaceholder !== true &&
          ((ch as { sourceMode?: string }).sourceMode === undefined ||
            (ch as { sourceMode?: string }).sourceMode === "public_db"),
      );
    if (!validCharts) {
      push(
        "L0-NL-05",
        "monthlyCharts",
        "P0",
        `${nl.monthlyCharts.length} charts (distinct=${distinctChartTypes.size})`,
        "월간 뉴스레터는 서로 다른 2개의 실측(public_db·비플레이스홀더) 통계 그래픽을 모두 포함해야 합니다.",
      );
    }
    const hasDevDealInNl = nl.selectedDeals.some((d) => {
      const dcRec = dealMap?.get(d.id);
      return Boolean(dcRec && dcRec.finalCard4.posture === "value_add" && /신축부지|개발부지/.test(dcRec.rawWildMemo));
    });
    if (
      nl.monthlyCharts.length === 2 &&
      nl.monthlyCharts[0].chartType === "reference_cost_financing" &&
      nl.monthlyCharts[1].chartType === "bok_loan_rate_cap_spread"
    ) {
      push(
        "L0-NL-05",
        "monthlyCharts",
        "P0",
        `${nl.monthlyCharts[0].title} -> ${nl.monthlyCharts[1].title}`,
        "Policy 1-A: 권역 금리·수익률 차트(공식 한은 기준금리 포함)가 비공식 서울 공사비 참고표보다 먼저 배치되어야 합니다.",
      );
    }
    if (
      nl.audienceRole === "buyer" &&
      !hasDevDealInNl &&
      nl.monthlyCharts.some(
        (ch) => ch.chartType === "reference_cost_financing" || /신축\s*공사비/.test(ch.title),
      )
    ) {
      push("L0-NL-05", "monthlyCharts", "P0", nl.monthlyCharts[0]?.title ?? "", "Policy 2-A: 신축부지가 없는 임대형 매수자 월간호에 신축 공사비 차트가 노출되었습니다.");
    }
  } else if (nl.monthlyCharts.length !== 0) {
    push("L0-NL-05", "monthlyCharts", "P0", `${nl.monthlyCharts.length} charts`, "일간/주간 뉴스레터 무차트 원칙(0개)에 위배됩니다.");
  }

  // L0-NL-06: Channel uniqueness, variable honest count (daily 2..3, weekly/monthly 3..5) & pastel mapping
  const minIssues = nl.cadence === "daily" ? 2 : 3;
  const maxIssues = nl.cadence === "daily" ? 3 : 5;
  const usedChannels = new Set<string>();
  if (nl.unitIssues.length < minIssues || nl.unitIssues.length > maxIssues) {
    push(
      "L0-NL-06",
      "unitIssues",
      "P0",
      `${nl.unitIssues.length} (${minIssues}~${maxIssues})`,
      `주기(${nl.cadence}) 이슈 개수가 허용 범위(${minIssues}~${maxIssues}건)를 벗어났습니다.`,
    );
  }
  for (let i = 0; i < nl.unitIssues.length; i += 1) {
    const u = nl.unitIssues[i];
    const ch = u.channel as SpecificNewsChannelId | undefined;
    if (!ch || !(ch in CHANNEL_FIXED_TONE)) {
      push("L0-NL-06", `issue[${i}].channel`, "P0", String(ch ?? ""), "유효한 5대 채널 ID가 아닙니다.");
      continue;
    }
    if (usedChannels.has(ch)) {
      push("L0-NL-06", `issue[${i}].channel`, "P0", ch, `동일 채널(${ch})이 한 호에 중복 배치되었습니다.`);
    }
    usedChannels.add(ch);
    const expectedTone = CHANNEL_FIXED_TONE[ch];
    if (u.memoTone !== expectedTone) {
      push("L0-NL-06", `issue[${i}].memoTone`, "P0", `${ch}:${u.memoTone}`, `채널(${ch}) 고정 파스텔 톤(${expectedTone})과 불일치합니다.`);
    }
  }

  // L0-NL-07: Overmasking / broken tokens / raw URLs / same-sentence zone dup
  if (/[↑↓]/.test(`${nl.headline} ${nl.unitIssues.map((u) => u.title).join(" ")}`)) {
    push("L0-NL-07", "titles", "P0", nl.headline, "제목에 화살표 기호(↑/↓)가 남아 있습니다 (완결 한국어 서술 사용 필수).");
  }
  const brokenMatch = NL_BROKEN_OVERMASK_PATTERNS.map((re) => allCopy.match(re)).find(Boolean);
  if (brokenMatch) {
    push("L0-NL-07", "allCopy", "P0", brokenMatch[0] ?? "", "과잉 마스킹 어절 중복, 교차도로 폭 직출, OO플레이스홀더, URL 노출 또는 말줄임표가 검출되었습니다.");
  }
  if (/(여의도권|강남권|도심권)[^.\n]{0,22}\1/.test(allCopy)) {
    const m = allCopy.match(/(여의도권|강남권|도심권)[^.\n]{0,22}\1/);
    push("L0-NL-07", "allCopy", "P0", m?.[0] ?? "", "한 문장 내 광역 권역명 중복 비문이 검출되었습니다.");
  }
  const allowedPressTokens = new Set<string>();
  for (const art of nl.rawCandidateArticles || []) {
    const pubFromUrl = inferPublisherFromUrl(art.url);
    if (pubFromUrl) allowedPressTokens.add(pubFromUrl);
    const rawSrc = String(art.source ?? "").trim();
    if (rawSrc) {
      allowedPressTokens.add(rawSrc);
      const basePress = rawSrc.split(/\s+/)[0];
      if (basePress) allowedPressTokens.add(basePress);
    }
    if (Array.isArray(art.clusterSources)) {
      for (const cs of art.clusterSources) {
        const csSrc = String(cs?.source ?? "").trim();
        if (csSrc) {
          allowedPressTokens.add(csSrc);
          const baseCs = csSrc.split(/\s+/)[0];
          if (baseCs) allowedPressTokens.add(baseCs);
        }
        const csPub = inferPublisherFromUrl(cs?.url);
        if (csPub) allowedPressTokens.add(csPub);
      }
    }
  }
  const MAJOR_PRESS_RE =
    /^(매일경제|한국경제|서울경제|조선비즈|조선일보|중앙일보|동아일보|이데일리|아시아경제|머니투데이|파이낸셜뉴스|헤럴드경제|연합뉴스|비즈워치|뉴데일리)/;
  for (let i = 0; i < nl.unitIssues.length; i += 1) {
    const u = nl.unitIssues[i];
    if ((u.sources || []).some((s) => /^https?:\/\//i.test(String(s)))) {
      push("L0-NL-07", `issue[${i}].sources`, "P0", String(u.sources?.[0] ?? ""), "이슈 출처 라벨에 원시 URL이 노출되었습니다.");
    }
    if ((nl.rawCandidateArticles || []).length > 0) {
      for (const s of u.sources || []) {
        const pressMatch = String(s ?? "").trim().match(MAJOR_PRESS_RE);
        if (pressMatch && !allowedPressTokens.has(pressMatch[1])) {
          push(
            "L0-NL-07",
            `issue[${i}].sources`,
            "P0",
            String(s),
            `투입된 원문 기사 풀에 없는 언론사 출처(${s})가 창작 노출되었습니다.`,
          );
        }
      }
    }
  }

  // L0-NL-08: Cover headline length & anti-duplication
  const isNarrativeBnikka = (str: string): boolean => {
    const clean = str.trim().replace(/[.!?]+$/, "");
    if (/(?:습니다|입니다|해요|예요|에요|어요|아요|네요|죠)$/.test(clean)) return true;
    if (!clean.endsWith("니다") || clean.length < 3) return false;
    const prevCode = clean.charCodeAt(clean.length - 3) - 0xac00;
    return prevCode >= 0 && prevCode < 11172 && prevCode % 28 === 17;
  };
  const headlineTrim = nl.headline.trim();
  const hLen = charLength(headlineTrim);
  const maxCover = nl.defaultFontScale === "xlarge" ? 26 : 45;
  if (hLen < 12 || hLen > maxCover) {
    push("L0-NL-08", "headline", "P0", headlineTrim, `표지 제목 길이(${hLen}자)가 기준(12~${maxCover}자)을 벗어났습니다.`);
  }
  if (/^(?:이번\s*달\s*\d+월호는|이번\s*주\s*(?:\d+월\s*\d+주차\s*)?소식은)|(?:다룹니다|짚습니다|정리했습니다|주요\s*쟁점|핵심\s*변수|[과와]\s*구분)\.?$/.test(headlineTrim)) {
    push("L0-NL-08", "headline", "P0", headlineTrim, "표지 제목에 메타 소개문·빈 꼬리('핵심 변수'/'구분')가 포함되었습니다.");
  }
  const hasTruncatedRangeFrom = (str: string): boolean => {
    if (!/[가-힣0-9]부터(?![^\n]*까지)/.test(str)) return false;
    // "내년부터 5년 / 2027년부터 3년간"처럼 시점 + 명시 기간이 이어지는 완결 표현은 절단으로 보지 않음
    if (/(?:내년|올해|이달|다음달|\d{4}년|\d{1,2}월)부터\s+\d+(?:년간|년|개월|일간|주간)/.test(str)) {
      return false;
    }
    return true;
  };
  if (hasTruncatedRangeFrom(headlineTrim)) {
    push("L0-NL-08", "headline", "P0", headlineTrim, "표지 제목이 '~부터' 뒤 종결 범위('까지') 없이 절단되었습니다.");
  }
  if (isNarrativeBnikka(headlineTrim)) {
    push("L0-NL-08", "headline", "P0", headlineTrim, "표지 제목은 서술문 종결(~습니다/~입니다/~ㅂ니다) 대신 간결한 체언형이어야 합니다.");
  }
  const isCompletePyeongUnitHeadline = /평당가\s*(?:중앙값\s*)?\d[\d,]*\s*만\s*원$/.test(headlineTrim);
  if (
    /(?:일부가|일부를|단일|넘어|금리차|참고\s*수익률|예시\s*수익률|중앙값|동향|현황|경계)$|(?:\s|^)차$/.test(headlineTrim) ||
    (!isCompletePyeongUnitHeadline && /(?:약\s*)?\d[\d,.]*\s*(?:조|억|만)(?:\s*원)?$/.test(headlineTrim))
  ) {
    push("L0-NL-08", "headline", "P0", headlineTrim, "표지 제목이 미완결 어절·금액·모호한 명사('경계') 또는 수치 없는 목차형('중앙값'/'동향'/'현황')으로 끝났습니다.");
  }
  if (/평당가[^.\n]{0,14}원선$/.test(headlineTrim)) {
    push("L0-NL-08", "headline", "P0", headlineTrim, "정확한 평당가 중앙값 뒤에 근사 꼬리('원선')를 붙였습니다 ('연면적 평당가 2,528만 원' 사용 필수).");
  }
  if (nl.cadence === "monthly" && /청담/.test(headlineTrim) && !/\d/.test(headlineTrim)) {
    push("L0-NL-08", "headline", "P0", headlineTrim, "월간 청담 표지 제목에 핵심 수치(26.4%)가 누락되었습니다 ('청담 상가 공실 26.4%, 서울 평균 2.7배' 권장).");
  }
  if (/평당\s*중앙값|(?:평당가?|중앙값)[^.\n]{0,16}기록$/.test(headlineTrim)) {
    push("L0-NL-08", "headline", "P0", headlineTrim, "표지 제목에 '평당가' 탈자('평당 중앙값') 또는 신고가 오독 어미('기록')가 사용되었습니다 ('연면적 평당가 N만 원' 사용 필수).");
  }
  if (nl.cadence === "monthly" && /(?:당사\s*예시|참고\s*수익률)/.test(headlineTrim)) {
    push("L0-NL-08", "headline", "P0", headlineTrim, "월간호 표지 제목에 공식 지표 대신 내부 가정치 용어('당사 예시/참고 수익률')가 사용되었습니다.");
  }
  if (/대비[^.\n]{1,18}공실$|(?:오피스|상가)\s+공실$|[와과]\s*(?:갱신|거래)$|%\s*와\s*[가-힣]+\s*대비$|,\s*전월\s*\d+건$|의\s*셈법$|평당가\s*공백$|지역차$|공실(?:률)?[^.\n]{0,12}강세/.test(headlineTrim)) {
    push("L0-NL-08", "headline", "P0", headlineTrim, "표지 제목이 미완결/어색한 표현('1.19%와 상가 대비', '~평당가와 거래', ', 전월 8건', '공실 강세', '~의 셈법')으로 끝났습니다.");
  }
  const hasLowSampleTxChart =
    nl.cadence === "monthly" &&
    nl.monthlyCharts.some(
      (c) => c.chartType === "molit_tx_price_trend" && Boolean(c.highlightMetric?.value && /표본\s*부족/.test(c.highlightMetric.value)),
    );
  if (hasLowSampleTxChart && /평당가/.test(headlineTrim) && !/(?:3개월|참고)[^.\n]{0,12}\d[\d,]*만/.test(headlineTrim)) {
    push(
      "L0-NL-08",
      "headline",
      "P0",
      headlineTrim,
      "마감월 실거래 저표본(3건 미만·단월 평당가 미산출) 호의 표지 제목에 수치 없는 '평당가'를 앞세웠습니다 (거래 급감형 또는 공실률형 표지 사용 필수).",
    );
  }
  if (nl.cadence === "monthly" && /평당가/.test(headlineTrim)) {
    if (!/통건물/.test(headlineTrim)) {
      push("L0-NL-08", "headline", "P0", headlineTrim, "월간 통건물 평당가 표지에 자산유형('통건물')이 누락되어 아파트 평당가로 오인될 수 있습니다.");
    }
    if (!/(?:강남|서초|성동|성수|영등포|여의도|마포|용산|종로|중구|송파|강동|분당|판교)/.test(headlineTrim)) {
      push("L0-NL-08", "headline", "P0", headlineTrim, "월간 통건물 평당가 표지에 권역명(예: 영등포 / 송파·강동)이 누락되었습니다.");
    }
    if (!/\d{1,2}월/.test(headlineTrim)) {
      push("L0-NL-08", "headline", "P0", headlineTrim, "월간 통건물 평당가 표지에 기준월(예: '10월')이 누락되었습니다.");
    }
  }
  // v8 R3 Tier-A P0: 월간 표지 ↔ 직하단 브리핑 논지 단절 차단 (M2 청담 vs 성동구 / M4 공실 4.10% vs 거래 1건)
  if (nl.cadence === "monthly") {
    if (/청담|26\.40%/.test(headlineTrim) && !/청담|26\.40%/.test(nl.briefingBody)) {
      push("L0-NL-08", "briefingBody", "P0", headlineTrim, "월간 표지가 '청담 공실 26.40%'인데 바로 아래 브리핑 3줄에 청담·공실 언급이 0건이라 첫 화면 논지가 단절됐습니다.");
    }
    if (/공실/.test(headlineTrim) && !/공실/.test(nl.briefingBody)) {
      push("L0-NL-08", "briefingBody", "P0", headlineTrim, "월간 표지가 '공실' 지표인데 바로 아래 브리핑 3줄에 공실 설명이 0건이라 표지와 브리핑이 단절됐습니다.");
    }
  }
  if (
    nl.toneStance === "negative" &&
    /당사\s*예시\s*수익률(?:은|이)\s*대출금리보다\s*0\.05%p\s*높습니다/.test(nl.briefingBody) &&
    !/빠듯|부담|운영비|공실/.test(nl.briefingBody.split("\n").find((l) => /0\.05%p/.test(l)) ?? "")
  ) {
    push("L0-NL-04", "briefingBody", "P0", nl.briefingBody, "부정(negative) 건물주 브리핑에 공실·운영비 미차감 당사 예시 +0.05%p를 단독 안심 문장처럼 서술했습니다 ('공실·운영비를 빼면 이자 감당이 빠듯합니다' 병기 필수).");
  }
  if (nl.cadence === "monthly") {
    const txChartForCover = nl.monthlyCharts.find((c) => c.chartType === "molit_tx_price_trend");
    if (txChartForCover) {
      const provPts = (txChartForCover.series || []).filter((p) => /잠정/.test(p.label) && p.secondaryValue);
      const closedPts = (txChartForCover.series || []).filter((p) => !/잠정/.test(p.label) && p.secondaryValue);
      if (closedPts.length > 0 && provPts.length > 0) {
        const provVal = provPts[provPts.length - 1].secondaryValue!;
        const closedVal = closedPts[closedPts.length - 1].secondaryValue!;
        const provStr = provVal.toLocaleString("ko-KR");
        if (provVal !== closedVal && headlineTrim.includes(provStr) && !/잠정/.test(headlineTrim)) {
          push(
            "L0-NL-08",
            "headline",
            "P0",
            headlineTrim,
            `월간 표지에 11월 잠정 평당가(${provStr}만 원)를 '(잠정)' 없이 확정값처럼 썼습니다 (마감월 대표값 ${closedVal.toLocaleString("ko-KR")}만 원 사용 필수).`,
          );
        }
      }
    }
  }
  if (/5\.38%p/.test(headlineTrim) && /서울\s*평균\s*5\.38%/.test(allCopy)) {
    push("L0-NL-04", "headline", "P0", headlineTrim, "표지 공실률 격차(5.38%p)가 본문의 '서울 평균 5.38%'와 숫자가 겹쳐 오독 위험이 있습니다 ('2.4배 차' 사용 필수).");
  }
  if (nl.toneStance === "negative" && /선방|호조|활기/.test(headlineTrim)) {
    push("L0-NL-08", "headline", "P0", headlineTrim, "보수·신중(negative) 관점 뉴스레터 표지에 낙관 표제어('선방'/'호조'/'활기')가 사용되었습니다.");
  }
  if (/약?\s*9\.9배/.test(headlineTrim)) {
    push("L0-NL-08", "headline", "P0", headlineTrim, "1%대 저기저에서 산출된 과장 배율('9.9배')이 표지에 쓰였습니다 (실제 공실률 수치 대비 사용 필수).");
  }
  if (/\bvs\.?\b/i.test(headlineTrim)) {
    push("L0-NL-08", "headline", "P0", headlineTrim, "한국어 표지 제목에 영어 약어 'vs'가 포함되었습니다 ('대비' 또는 '·' 사용 필수).");
  }
  if (
    /\d+(?:\.\d+)?\s*(?:%포인트|%p|%)$/.test(headlineTrim) &&
    !/(?:공실|인상|인하|동결|차이|변동|부담|확대|축소|급등|하락|돌파|전망|주의|점검|주시)/.test(headlineTrim)
  ) {
    push("L0-NL-08", "headline", "P0", headlineTrim, "표지 제목이 수치/단위(%포인트)에서 불완전하게 절단되었습니다.");
  }
  if (nl.unitIssues[0]?.title) {
    const normHead = headlineTrim.replace(/[\s,·.!?()'"“”]/g, "");
    const normFirst = nl.unitIssues[0].title.replace(/[\s,·.!?()'"“”]/g, "");
    if (normHead === normFirst) {
      push("L0-NL-08", "headline", "P0", headlineTrim, "표지 제목이 1번 이슈 제목과 글자 그대로 중복됩니다.");
    }
  }
  const has40BreakthroughSrc = (nl.rawCandidateArticles || []).some((a) =>
    /40%\s*(?:돌파|초과|넘)/.test(`${a.title} ${a.summary}`),
  );
  if (has40BreakthroughSrc && /40%\s*차지/.test(headlineTrim)) {
    push("L0-NL-08", "headline", "P0", headlineTrim, "원문의 '40% 돌파/초과' 통계를 '40% 차지'로 축소 왜곡했습니다.");
  }
  if (/59층안에/.test(allCopy)) {
    push("L0-NL-09", "allCopy", "P0", "59층안에", "중의적 압축 표현('59층안에')이 포함되었습니다 ('59층 재건축안에' 사용 필수).");
  }
  const missingNounMatch = allCopy.match(/[가-힣]{1,6}(?:은|는|이|가|을|를)\s+입니다[.!?]?/);
  if (missingNounMatch) {
    push("L0-NL-09", "allCopy", "P0", missingNounMatch[0], "숫자·서술어 탈락으로 조사 뒤에 바로 '입니다'가 이어지는 깨진 문장이 검출되었습니다.");
  }
  if (/제공된\s*(?:자료|후보)(?:에|에서|상)\s*(?:비교\s*기준은\s*없|근거가\s*없|인물\s*관련\s*내용을\s*제외)|독립적인\s*사실을\s*확인할\s*수\s*없|독립\s*정보\s*부족|제공되지\s*않았습니다|확인되지\s*않았습니다|보도에\s*제시된/.test(allCopy)) {
    push("L0-NL-09", "allCopy", "P0", "제공된 자료/후보 메타 거부 문구", "프롬프트 내부 방어/거부 문구가 고객 본문에 누출되었습니다.");
  }

  // v5 R3: 한국어 받침-조사(을/를) 결정론적 L0 P0 검증기 — "60세 이상를 넘었습니다"류 비문 원천 차단
  const EUL_STEM_SUFFIXES = ["서울", "가을", "마을", "거울", "겨울", "노을", "여울", "바울", "사울", "지을", "이을", "나을", "저을", "그을", "부을"];
  const findBrokenKoreanObjectParticle = (text: string): string | null => {
    const tokens = String(text ?? "").match(/[가-힣]{2,}(?=\s|[.,!?()'"“”]|$)/g) ?? [];
    for (const tok of tokens) {
      const last = tok[tok.length - 1];
      const prev = tok.charCodeAt(tok.length - 2);
      if (prev < 0xac00 || prev > 0xd7a3) continue;
      const jongseong = (prev - 0xac00) % 28;
      if (last === "를" && jongseong !== 0) return tok;
      if (last === "을" && jongseong === 0 && !EUL_STEM_SUFFIXES.some((suf) => tok.endsWith(suf))) return tok;
    }
    return null;
  };
  const brokenSlots: Array<[string, string]> = [
    ["headline", nl.headline],
    ["briefingBody", nl.briefingBody],
    ...nl.unitIssues.flatMap((u, i): Array<[string, string]> => [
      [`issue[${i}].title`, u.title],
      [`issue[${i}].brief`, u.brief],
    ]),
    ...Object.entries(nl.dealComments).map(([id, c]): [string, string] => [`dealComments[${id}]`, c]),
  ];
  for (const [slotId, txt] of brokenSlots) {
    const badTok = findBrokenKoreanObjectParticle(txt);
    if (badTok) {
      push(
        "L0-NL-09",
        slotId,
        "P0",
        badTok,
        `한국어 받침-조사 오결합("${badTok}")이 검출되었습니다. 표지 전용 정규식이나 압축 후처리 손상을 교정하십시오.`,
      );
    }
  }

  // L0-NL-09: Structural completeness
  for (let i = 0; i < nl.unitIssues.length; i += 1) {
    const u = nl.unitIssues[i];
    if (typeof u.subtitle === "string" && u.subtitle.trim().length > 0) {
      push("L0-NL-09", `issue[${i}].subtitle`, "P0", u.subtitle, "2단 카드 원칙에 반하는 중간 subtitle이 남아 있습니다.");
    }
    if (Array.isArray(u.bullets) && u.bullets.length > 0) {
      push("L0-NL-09", `issue[${i}].bullets`, "P0", u.bullets[0] ?? "", "2단 카드 원칙 및 저작권 방화벽에 반하는 원문 스니펫 bullets 박스가 남아 있습니다.");
    }
    const titleTrim = u.title.trim();
    if (/\bvs\.?\b/i.test(titleTrim)) {
      push("L0-NL-09", `issue[${i}].title`, "P0", titleTrim, "한국어 이슈 제목에 영어 약어 'vs'가 포함되었습니다 ('대비' 또는 '·' 사용 필수).");
    }
    if (isNarrativeBnikka(titleTrim)) {
      push("L0-NL-09", `issue[${i}].title`, "P0", titleTrim, "이슈 제목은 서술문 종결(~습니다/~입니다) 대신 간결한 체언형이어야 합니다.");
    }
    if (hasTruncatedRangeFrom(titleTrim)) {
      push("L0-NL-09", `issue[${i}].title`, "P0", titleTrim, "이슈 제목이 '~부터' 뒤 종결 범위('까지') 없이 절단되었습니다.");
    }
    if (/(?:일부가|일부를|단일|넘어)$|(?:\s|^)차$|(?:약\s*)?\d[\d,.]*\s*(?:조|억|만)(?:\s*원)?$/.test(titleTrim)) {
      push("L0-NL-09", `issue[${i}].title`, "P0", titleTrim, "이슈 제목이 미완결 어절·금액('일부가'/'단일'/'넘어'/'차'/'2,700억')에서 절단되었습니다.");
    }
    const briefTrim = u.brief.trim();
    if (!/(?:다|요|죠)[.!?]$/.test(briefTrim)) {
      push("L0-NL-09", `issue[${i}].brief`, "P0", briefTrim, "이슈 해설 끝맺음이 완결 종결어미가 아닙니다.");
    }
    if (/(?:참고할\s*수\s*있습니다|참고할\s*만합니다|비교할\s*만합니다|파악하는\s*데\s*참고할\s*수\s*있습니다|참고할\s*지표입니다|임차\s*수요\s*지표입니다|변화도\s*중요합니다)\.?$/.test(briefTrim)) {
      push("L0-NL-09", `issue[${i}].brief`, "P0", briefTrim, "이슈 해설 끝문장이 공허한 상투 어미('참고할 수 있습니다/지표입니다/변화도 중요합니다')로 마무리되었습니다.");
    }
    if (/고금리\s*재조달|고금리\s*차환을\s*앞둘|돈을\s*구하기\s*어려워|이\s*회사는[^.\n]{0,40}자문을\s*제공합니다|약세를\s*보이며\s*개인투자자\s*부담|최고\s*\d+층에\s+|임대료\s*인하는\s*난항|신인\s*완판|건전성이\s*우려|설계변경(?:을|\s*금액\s*등을)?\s*검토했습니다|본\s*(?:개발\s*)?사업\s*대출|부동산\s*취득세·증권거래세|육박해[^.\n]{0,24}61건\s*적습니다|권역별\s*임차\s*수요와\s*인허가·건축\s*조건을\s*함께\s*살펴야\s*합니다|금리와\s*차입\s*조건을\s*함께\s*살펴야\s*합니다/.test(`${titleTrim} ${briefTrim}`)) {
      push("L0-NL-09", `issue[${i}].brief`, "P0", `${titleTrim} ${briefTrim}`, "비표준 금융어·구어체·본PF 어휘 훼손·상투 폴백 꼬리·매달린 수식어 또는 압축 비문이 포함되었습니다.");
    }
    if (/202\d년\s*1[0-2]월\s*\d{1,2}일부터\s*[1-3]월\s*\d{1,2}일까지/.test(briefTrim)) {
      push("L0-NL-09", `issue[${i}].brief`, "P0", briefTrim, "연도를 넘기는 행사 기간에서 종료 연도가 생략되었습니다.");
    }
    const sents = briefTrim.split(/(?<=[.!?])\s+/).filter((s) => s.trim().length >= 8);
    if (sents.length < 2) {
      push("L0-NL-09", `issue[${i}].brief`, "P0", briefTrim, "이슈 해설이 2문장 미만입니다.");
    }
  }
  const briefingParsed = parseMarketBriefingBullets(nl.briefingBody);
  const minBriefLines = Math.min(3, Math.max(2, nl.unitIssues.length));
  if (
    briefingParsed.items.length < minBriefLines ||
    briefingParsed.items.length > 3 ||
    !briefingParsed.items.every((b) => /(?:다|요|죠)[.!?]$/.test(b.trim()))
  ) {
    push("L0-NL-09", "briefingBody", "P0", nl.briefingBody, `시장 브리핑 ${minBriefLines}~3줄 완결 서술문 요건을 충족하지 못했습니다.`);
  }

  // L0-NL-10: Deal bridge honesty
  for (const deal of nl.selectedDeals) {
    if (/규모\s*상세확인|면적\s*IM\s*참조/.test(String(deal.areaLabel ?? ""))) {
      push(
        "L0-NL-10",
        `selectedDeals[${deal.id}].areaLabel`,
        "P0",
        String(deal.areaLabel ?? ""),
        "결측 면적 타일에 내부 플레이스홀더('규모 상세확인') 또는 미준비 자료 암시('면적 IM 참조')가 노출되었습니다 ('면적 확인 중' 사용 필수).",
      );
    }
    if (/평\s*이상\s*\d[\d,]*\s*평\s*미만/.test(String(deal.areaLabel ?? ""))) {
      push(
        "L0-NL-10",
        `selectedDeals[${deal.id}].areaLabel`,
        "P0",
        String(deal.areaLabel ?? ""),
        "4분할 매물 타일 면적 라벨이 장문 구간('N평 이상 M평 미만')으로 남아 말줄임('…')을 유발합니다 ('연면적 300평대' 축약 필수).",
      );
    }
    if (/매매가\s*협의|매가\s*협의|가격\s*협의|급매|네고/.test(String(deal.title ?? ""))) {
      push(
        "L0-NL-10",
        `selectedDeals[${deal.id}].title`,
        "P0",
        String(deal.title ?? ""),
        "매도인 협상 메모('매가 협의' 등)가 공개 추천 매물 제목(이메일 포함)에 노출되었습니다.",
      );
    }
    const dc = dealMap?.get(deal.id);
    const comment = nl.dealComments[deal.id] ?? "";
    if (!comment || comment.trim().length < 20) {
      push("L0-NL-10", `dealComments[${deal.id}]`, "P0", comment, "연결 매물 추천 코멘트가 누락되었거나 과도하게 짧습니다.");
    }
    if (/매매가\s*협의|가격\s*협의|협의가?\s*가능|네고/.test(comment)) {
      push("L0-NL-10", `dealComments[${deal.id}]`, "P0", comment, "매도인 협상 메모('매매가 협의 가능' 등)가 공개 추천 코멘트에 노출되었습니다.");
    }
    if (/공실\s*비용을\s*감안해도|준주거\s+서교동|임대면적과\s*보증금을\s*견줄/.test(comment)) {
      push("L0-NL-10", `dealComments[${deal.id}]`, "P0", comment, "추천 매물 코멘트에 비논리적 양보절·매달린 수식어 또는 호응 오류가 포함되었습니다.");
    }
    if (/(?:^|[\s,·(])역\s*도보\s*\d+\s*분/.test(comment)) {
      push("L0-NL-10", `dealComments[${deal.id}]`, "P0", comment, "역명 제거 잔재('역 도보 N분')가 남아 있습니다 ('지하철역 도보 N분' 사용 필수).");
    }
    if (/(?:참고할\s*수\s*있습니다|참고할\s*만합니다|비교할\s*만합니다)\.?$/.test(comment.trim())) {
      push("L0-NL-10", `dealComments[${deal.id}]`, "P0", comment, "추천 매물 코멘트에 공허한 상투 어미('참고할 수 있습니다/만합니다')가 포함되었습니다.");
    }
    if (/([가-힣]{2,4}동(?:\d+가)?)\s+역\s*도보/.test(comment)) {
      push("L0-NL-10", `dealComments[${deal.id}]`, "P0", comment, "동 명칭 바로 뒤에 '역 도보'가 붙어 실존하지 않는 역 이름('서교동 역')으로 오독됩니다.");
    }
    if (/역세권\s*용적률|보유\s*건물의\s*개발\s*기준으로|보유\s*건물과\s*비교하는\s*기준입니다/.test(comment)) {
      push("L0-NL-10", `dealComments[${deal.id}]`, "P0", comment, "용도지역 왜곡('역세권 용적률') 또는 명세서투·일반화 비교 문구가 포함되었습니다.");
    }
    if (dc) {
      if (/잔금일\s*명도/.test(dc.rawWildMemo) && /잔금\s*지급\s*후\s*명도/.test(comment)) {
        push("L0-NL-10", `dealComments[${deal.id}]`, "P0", comment, "원문의 '잔금일 명도 조건'이 '잔금 지급 후 명도'로 거래 이행 순서가 변조되었습니다.");
      }
      const dealScopeText = [deal.title, deal.address, deal.areaSignal, deal.price, deal.priceBand, deal.areaLabel, comment]
        .filter(Boolean)
        .join(" ");
      for (const tok of dc.forbiddenBlindTokens) {
        if (matchesForbiddenToken(dealScopeText, tok)) {
          push("L0-NL-10", `dealComments[${deal.id}]`, "P0", tok, `뉴스레터에 매물(${deal.id}) 금지 블라인드 토큰(${tok})이 노출되었습니다.`);
        }
      }
      if (dc.finalCard4.posture === "value_add" && /0\.\d+\s*%(?!p|포인트)/.test(comment)) {
        push("L0-NL-10", `dealComments[${deal.id}]`, "P0", comment, `신축부지(${deal.id}) 왜곡 저수익률(0.x%)이 노출되었습니다.`);
      }
      if (/자주식/.test(comment) && !/자주식/.test(dc.rawWildMemo)) {
        push("L0-NL-10", `dealComments[${deal.id}]`, "P0", comment, `원문 메모에 없는 '자주식' 주차 표기가 추천 코멘트에 창작되었습니다.`);
      }
      if (/대로변/.test(comment) && !/대로변|대로|(?<![0-9])(?:2[0-9]|[3-9]\d)\s*m/.test(dc.rawWildMemo)) {
        push("L0-NL-10", `dealComments[${deal.id}]`, "P0", comment, "원문 메모에 대로(20m↑) 근거가 없는데 추천 코멘트에 '대로변'을 창작했습니다.");
      }
      if (/간판\s*(?:노출|효과|가시성)/.test(comment) && !/간판/.test(dc.rawWildMemo)) {
        push("L0-NL-10", `dealComments[${deal.id}]`, "P0", comment, "원문 메모에 근거 없는 '간판 노출/효과'를 추천 코멘트에 창작했습니다.");
      }
      if (/근생|근린생활/.test(comment) && !/근생|근린생활/.test(`${dc.rawWildMemo} ${dc.finalCard4.use}`)) {
        push("L0-NL-10", `dealComments[${deal.id}]`, "P0", comment, "원문 메모 및 매물 타일에 근거 없이 '근생'을 추천 코멘트에 단정했습니다.");
      }
      if (
        /대기업\s*계열사/.test(dc.rawWildMemo) &&
        !/대기업\s*본사/.test(dc.rawWildMemo) &&
        /대기업(?!\s*계열사)/.test(comment)
      ) {
        push("L0-NL-10", `dealComments[${deal.id}]`, "P0", comment, "원문 '대기업 계열사'에서 '계열사' 한정어를 삭제해 신용도를 과장했습니다.");
      }
      if (
        dc.finalCard4.posture === "income" &&
        /2층[^.\n]{0,12}공실/.test(dc.rawWildMemo) &&
        !/2층(?:은|이)?\s*(?:현재\s*)?공실|현재\s*2층(?:은|이)?\s*공실|공실인?\s*2층/.test(comment)
      ) {
        push(
          "L0-NL-10",
          `dealComments[${deal.id}]`,
          "P0",
          comment,
          "현재 확정된 2층 공실 사실을 '2층 신규 임대 여지' 등으로 완곡 대체했습니다 ('현재 2층은 공실' 명시 필수).",
        );
      }
      if (
        dc.finalCard4.posture === "income" &&
        /공실/.test(dc.rawWildMemo) &&
        /월(?:세|\s*임대료)?\s*[\d,]+\s*만/.test(dc.rawWildMemo) &&
        !/단기\s*임시|임시\s*임대|월세\s*0원/.test(dc.rawWildMemo) &&
        !/[\d,]+\s*만\s*원대|[\d,]+\s*억\s*원대/.test(comment)
      ) {
        push("L0-NL-10", `dealComments[${deal.id}]`, "P0", comment, "부분 공실 수익형 매물의 현행 월 임대료 구간이 추천 코멘트에서 누락되었습니다.");
      }
      const leakedCommentStation = dc.finalCard4.region.trim()
        ? findLeakedStationToken(comment)
        : null;
      if (leakedCommentStation) {
        push(
          "L0-NL-10",
          `dealComments[${deal.id}]`,
          "P0",
          leakedCommentStation,
          `Policy 1-A: 매물 타일(${dc.finalCard4.region})과 수위를 맞추기 위해 추천 코멘트에서 특정 역명(${leakedCommentStation}) 노출을 금지합니다.`,
        );
      }
      if (
        (/CA|기밀/.test(dc.rawWildMemo) || (dc.finalCard4.gfaPyung ?? 0) >= 1000) &&
        /\d{2}m/.test(comment)
      ) {
        push("L0-NL-07", `dealComments[${deal.id}]`, "P0", comment, "CA 프라임 격상 매물의 추천 코멘트에 정확한 도로 폭(35m 등)이 노출되었습니다.");
      }
      if (
        dc.finalCard4.posture === "value_add" &&
        /신축부지|개발부지/.test(dc.rawWildMemo) &&
        /평당\s*\d/.test(comment)
      ) {
        push("L0-NL-04", `dealComments[${deal.id}]`, "P0", comment, "Policy 1-A: 신축부지 공개 추천 코멘트에 대지 평당가 수치가 노출되었습니다.");
      }
      if (/(?<![0-9.])([1-9]\d{1,3})\s*평(?!\s*대|당)/.test(comment)) {
        push(
          "L0-NL-10",
          `dealComments[${deal.id}]`,
          "P0",
          comment,
          "블라인드 가드(v5): 공개 추천 코멘트에 구간화('~평대') 없는 정확한 층별·부분 면적(예: '2층(52평)')이 노출되었습니다.",
        );
      }
      if (
        /(?:지하\s*)?B1\s*~\s*B\d[^.\n]{0,20}미확인/.test(dc.rawWildMemo) &&
        !/미확인|추가\s*확인|확인(?:이\s*필요|할\s*수)/.test(comment)
      ) {
        push(
          "L0-NL-10",
          `dealComments[${deal.id}]`,
          "P0",
          comment,
          "지하층 미확인 일관 공시 가드(v5 R2): 원문에 지하층(B1~B2/B4) 임대 내역 미확인이 명시돼 있으나 코멘트에 누락되었습니다.",
        );
      }
      if (
        /(?:지하\s*)?B1\s*~\s*B\d[^.\n]{0,20}미확인/.test(dc.rawWildMemo) &&
        /(?:지상층\s*월\s*임대료|지상층은[^.\n]{0,28}월\s*[\d,]+[억만])/.test(comment)
      ) {
        push(
          "L0-NL-10",
          `dealComments[${deal.id}]`,
          "P0",
          comment,
          "월세 층별 귀속 단정 차단(v5 R3): 지하층 미확인 매물에서 별도 층별 명세 없이 월 임대료를 지상층 전용으로 귀속했습니다.",
        );
      }
      if (
        /임차\s*구성이\s*안정적입니다/.test(comment) &&
        !/잔여\s*(?:계약)?기간|연체\s*없|장기\s*계약|우량\s*신용/.test(dc.rawWildMemo)
      ) {
        push(
          "L0-NL-10",
          `dealComments[${deal.id}]`,
          "P0",
          comment,
          "미근거 임차 안정성 단정 차단(v5 R3): 계약 만기·연체 이력 근거 없이 '임차 구성이 안정적입니다'로 단정했습니다.",
        );
      }
      if (/외관만\s*리모델링/.test(comment) && !/외관만/.test(dc.rawWildMemo)) {
        push(
          "L0-NL-10",
          `dealComments[${deal.id}]`,
          "P0",
          comment,
          "배타 조사 단정 차단(v6): 원문에 없는 '외관만 리모델링' 배타 단정('만')이 포함되었습니다.",
        );
      }
      if (
        deal.areaLabel &&
        /면적\s*IM\s*참조/.test(deal.areaLabel)
      ) {
        push(
          "L0-NL-10",
          `selectedDeals[${deal.id}].areaLabel`,
          "P0",
          deal.areaLabel,
          "미확인 면적 타일에 '면적 IM 참조'를 표기해 준비된 IM이 있는 것처럼 오독됩니다 ('면적 확인 중' 사용 필수).",
        );
      }
      if (
        /B1/.test(dc.rawWildMemo) &&
        !/B1[^.\n]{0,18}(?:임대|입점|입주|카페|스튜디오|은행|학원|병원|약국)/.test(dc.rawWildMemo) &&
        /나머지\s*층/.test(comment)
      ) {
        push(
          "L0-NL-10",
          `dealComments[${deal.id}]`,
          "P0",
          comment,
          "미확인 지하층(B1)을 임대 범위에 포함하는 '나머지 층' 표현이 검출되었습니다 (확인된 층수 '1·3·4층' 명시 필수).",
        );
      }
      if (
        /(?:지하\s*)?B1\s*~\s*B\d[^.\n]{0,20}미확인/.test(dc.rawWildMemo) &&
        /지하층[^.\n]{0,28}(?:CA|비밀유지)[^.\n]{0,20}확인할\s*수/.test(comment)
      ) {
        push(
          "L0-NL-10",
          `dealComments[${deal.id}]`,
          "P0",
          comment,
          "미확인 정보 확인 약속 차단(v6): 원문 '미확인' 지하층을 CA 체결 후 확인할 수 있다고 확대 약속했습니다.",
        );
      }
    }
  }
  if (
    nl.audienceRole === "owner" &&
    /(?:현장에서\s*실사|잔금\s*후\s*즉시\s*(?:사옥\s*)?입주\s*가능|매수\s*검토)/.test(commentText)
  ) {
    push("L0-NL-10", "dealComments", "P0", commentText, "건물주(owner) 뉴스레터에 매수자 실사·즉시입주 권유 문구가 포함되었습니다.");
  }

  // L0-NL-12 (v8 R5): 브리핑 ↔ 이슈 제목·첫 문장·actionLine(2문장) 복붙 방지
  const tokSet = (s: string) =>
    new Set((String(s ?? "").match(/[가-힣A-Za-z0-9]{2,}/g) ?? []).map((t) => t.toLowerCase()));
  for (let bi = 0; bi < briefingParsed.items.length; bi += 1) {
    const bTokens = tokSet(briefingParsed.items[bi]);
    if (bTokens.size < 4) continue;
    for (let ui = 0; ui < nl.unitIssues.length; ui += 1) {
      const issueSents = nl.unitIssues[ui].brief.split(/(?<=[.!?])\s+/).filter(Boolean);
      const firstSent = issueSents[0] ?? "";
      const actionSent = issueSents.slice(1).join(" ");
      const targets: Array<{ text: string; threshold: number; label: string }> = [
        { text: nl.unitIssues[ui].title, threshold: 0.82, label: "제목" },
        { text: firstSent, threshold: 0.80, label: "1문장" },
        { text: actionSent, threshold: 0.56, label: "실전 해설(actionLine)" },
      ];
      let hit = false;
      for (const cmp of targets) {
        const cTokens = tokSet(cmp.text);
        if (cTokens.size < 4) continue;
        let inter = 0;
        for (const t of bTokens) if (cTokens.has(t)) inter += 1;
        const union = bTokens.size + cTokens.size - inter;
        if (union > 0 && inter / union >= cmp.threshold) {
          push(
            "L0-NL-12",
            `briefing[${bi}]`,
            "P0",
            briefingParsed.items[bi],
            `브리핑 ${bi + 1}번 줄이 이슈 ${ui + 1}번 ${cmp.label}과 중복됩니다(Jaccard=${(inter / union).toFixed(2)}). 서로 다른 각도로 차별화하십시오.`,
          );
          hit = true;
          break;
        }
      }
      if (hit) break;
    }
  }

  // L0-NL-13 (v6): 저작권 방화벽 — Fact-Atom 내부 라벨 누출 및 publisher_link_only 원문 요약 10어절 이상 연속 직복제 차단
  const generatedNewsBody = [
    nl.headline,
    nl.briefingBody,
    ...nl.unitIssues.map((u) => `${u.title} ${u.brief}`),
  ].join(" ");
  const factAtomLeakMatch = generatedNewsBody.match(
    /(?:주체|유형|검증수치|적용범위|역할·분모)=|교차보도\(\d+[건곳]\)|\[비저작성\s*정형\s*팩트\s*원자\]/,
  );
  if (factAtomLeakMatch) {
    push(
      "L0-NL-13",
      "factAtomLeak",
      "P0",
      factAtomLeakMatch[0],
      `Fact-Atom 내부 프롬프트 라벨(${factAtomLeakMatch[0]})이 최종 뉴스레터 문구에 누출되었습니다.`,
    );
  }
  for (const art of nl.rawCandidateArticles || []) {
    const lic = classifyNewsLicenseKind({
      source: art.source,
      url: art.url,
      title: art.title,
      summary: art.summary,
    });
    if (lic !== "publisher_link_only") continue;
    const copiedSpan = findVerbatimCopyOverlap(art.summary, generatedNewsBody, 10);
    if (copiedSpan) {
      push(
        "L0-NL-13",
        "copyright",
        "P0",
        copiedSpan,
        `저작권 방화벽 위반: 언론사 기사(${art.source}) 원문 요약 10어절 이상이 그대로 복제되었습니다.`,
      );
      break;
    }
  }

  // L0-NL-14 (v7): A급 한국 경제지 카피 품격 · 범위 보존 · 미출처 잠정통계 · 과장 라벨 · 단위 정합 차단
  const V7_R2_SCOPE_AND_TONE_GUARDS: ReadonlyArray<{ re: RegExp; ruleId: string; msg: string }> = [
    {
      re: /주택\s*세제\s*개편(?:에|으로)[^.\n]{0,20}11조\s*7,?427억/,
      ruleId: "L0-NL-04",
      msg: "개정세법 전체 5년간 세수 순증액(11조7,427억 원)을 주택 세제 개편 단독 효과로 오귀속했습니다.",
    },
    {
      re: /기타\s*세목(?:도)?\s*합산/,
      ruleId: "L0-NL-04",
      msg: "원문 스니펫에 근거가 없는 '기타 세목도 합산한 추계' 문구를 창작했습니다.",
    },
    {
      re: /(?:성수|강남|여의도|마포)\s*수익률\s*역전|참고\s*수익률을?\s*앞질렀/,
      ruleId: "L0-NL-04",
      msg: "당사 예시 수익률(공식 통계 아님, 8월부터 이미 상회)을 신규 시장 수익률 역전으로 과장 단정했습니다.",
    },
    {
      re: /차환\s*금리와[^.\n]{0,22}순임대수익(?!률)/,
      ruleId: "L0-NL-04",
      msg: "금리(%)와 순임대수익 금액(원)을 직접 대조해 단위가 불일치합니다 ('연간 이자비용 vs 연간 순임대수익' 또는 '순임대수익률' 사용 필수).",
    },
    {
      re: /(?:통건물\s*)?거래량[·,]?\s*평당가\s*동반\s*(?:하락|상승)/,
      ruleId: "L0-NL-04",
      msg: "소표본(10건 미만) 월간 실거래를 '거래량·평당가 동반 하락' 추세로 과잉 단정했습니다.",
    },
    {
      re: /공실기|임대수익\s*방어선|순증\s*파장/,
      ruleId: "L0-NL-14",
      msg: "비표준 조어('공실기') 또는 주식·과장 표현('방어선'/'파장')이 사용되었습니다.",
    },
    {
      re: /(?:건물|후보지|대출)(?:은|는)\s*[^.\n]{0,28}(?:안주하지|얹지|믿지)\s*말고/,
      ruleId: "L0-NL-14",
      msg: "무생물 주어에 인간 행위를 부여한 주술 호응 오류('건물은 안주하지/후보지는 얹지/대출은 믿지')가 검출되었습니다.",
    },
    {
      re: /중심로\s*(?:위|국)/,
      ruleId: "L0-NL-07",
      msg: "도로명 정규식 과잉 치환 잔재('중심로 위/국')가 검출되었습니다.",
    },
  ];
  for (const g of V7_R2_SCOPE_AND_TONE_GUARDS) {
    const m = generatedNewsBody.match(g.re);
    if (m) {
      push(g.ruleId, "allCopy", "P0", m[0], g.msg);
    }
  }
  const rawAllText = (nl.rawCandidateArticles || []).map((a) => `${a.title} ${a.summary}`).join(" ");
  if (/쿠시먼앤드웨이크필드\s*코리아/.test(generatedNewsBody) && !/쿠시먼앤드웨이크필드\s*코리아/.test(rawAllText)) {
    push("L0-NL-04", "allCopy", "P0", "쿠시먼앤드웨이크필드 코리아", "원문에 없는 '코리아' 법인 수식어를 출처 기관명에 임의 추가했습니다.");
  }
  if (/2\.4배/.test(rawAllText) && /(?<!약\s)두\s*배\s*격차/.test(nl.headline)) {
    push("L0-NL-04", "headline", "P0", nl.headline, "실제 약 2.4배(2.38배) 공실률 격차를 표지에서 '두 배 격차'로 축소 표기했습니다.");
  }
  if (
    /영등포역\s*중대형\s*상가/.test(rawAllText) &&
    /영등포\s*상가\s*17\.45%/.test(generatedNewsBody)
  ) {
    push("L0-NL-04", "allCopy", "P0", "영등포 상가 17.45%", "원문 '영등포역 중대형 상가 17.45%'의 역세권·중대형 한정어가 생략되었습니다.");
  }
  if (/기반시설\s*검토안/.test(generatedNewsBody) && !/기반시설/.test(rawAllText)) {
    push("L0-NL-04", "allCopy", "P0", "기반시설 검토안", "투입 원문 스니펫에 없는 행정 안건명('기반시설 검토안')이 창작 표기되었습니다 ('계획 변경안' 사용 필수).");
  }
  if (/총임대료\s*참고치/.test(nl.briefingBody)) {
    push("L0-NL-04", "briefingBody", "P0", nl.briefingBody, "브리핑에서 '수익률' 단위를 빼고 '총임대료 참고치'로 축약했습니다 ('당사 예시 수익률' 사용 필수).");
  }
  if (
    nl.cadence === "monthly" &&
    /(?:참고\s*수익률|총임대료\s*수익률|0\.25%p|0\.35%p)/.test(nl.briefingBody) &&
    !/(?:당사\s*예시|예시\s*수익률|당사\s*권역\s*예시)/.test(nl.briefingBody)
  ) {
    push("L0-NL-04", "briefingBody", "P0", nl.briefingBody, "월간 브리핑에서 당사 예시 수익률을 언급하며 '당사 예시' 한정어가 누락되었습니다.");
  }
  if (nl.audienceRole === "buyer" && /차환/.test(generatedNewsBody)) {
    push("L0-NL-14", "allCopy", "P0", "매수자(buyer) 호 '차환' 혼입", "신규 매수자(buyer) 대상 호에 건물주 용어인 '차환'이 사용되었습니다 ('인수 대출' 또는 '신규 담보대출' 사용 필수).");
  }
  if (/월세의\s*이자\s*부담\s*시험대|내렸지만\s*회사채|임대(?:가격)?지수[^.\n]{0,28}(?:모두\s*서울\s*평균을?\s*(?:상회|웃돌)|공실률?\s*모두\s*(?:서울\s*)?평균\s*상회)|공실률[^.\n]{0,36}임대(?:가격)?지수[^.\n]{0,24}모두\s*서울\s*평균을?\s*(?:상회|웃돌)|주택이\s*섞인\s*겸용\s*건물주|개정세법\s*전체로|서울\s*평균\s*9\.90%를\s*사이에\s*뒀|잠정금리|이자\s*버퍼|갱신\s*일정을?\s*앞당|기준금리(?:는|를)[^.\n]{0,18}기록했|한국부동산원\s+202\d년\s+\d분기\s+(?:오피스|중대형|상가)/.test(generatedNewsBody)) {
    const m = generatedNewsBody.match(/월세의\s*이자\s*부담\s*시험대|내렸지만\s*회사채|임대(?:가격)?지수[^.\n]{0,28}(?:모두\s*서울\s*평균을?\s*(?:상회|웃돌)|공실률?\s*모두\s*(?:서울\s*)?평균\s*상회)|공실률[^.\n]{0,36}임대(?:가격)?지수[^.\n]{0,24}모두\s*서울\s*평균을?\s*(?:상회|웃돌)|주택이\s*섞인\s*겸용\s*건물주|개정세법\s*전체로|서울\s*평균\s*9\.90%를\s*사이에\s*뒀|잠정금리|이자\s*버퍼|갱신\s*일정을?\s*앞당|기준금리(?:는|를)[^.\n]{0,18}기록했|한국부동산원\s+202\d년\s+\d분기\s+(?:오피스|중대형|상가)/);
    push("L0-NL-14", "allCopy", "P0", m?.[0] ?? "", "억지 역접·비표준 조어('잠정금리'/'이자 버퍼')·상가임대차법 오해('갱신 일정 앞당김')·기준금리 '기록했고'·조사 누락이 검출되었습니다.");
  }
  // v7 R4 Tier-A P0: 누적 인상(넉 달·세 차례 0.75%p)을 단일 시점 인상으로 왜곡 차단
  if (/(?:세\s*번째\s*인상|넉\s*달여?\s*만에|누적)/.test(rawAllText) && /0\.75%/.test(rawAllText)) {
    const checkSentences = [
      ...briefingParsed.items.map((text, idx) => ({ slot: `briefing[${idx}]`, text })),
      ...nl.unitIssues.flatMap((u, idx) =>
        u.brief.split(/(?<=[.!?])\s+/).map((text) => ({ slot: `issue[${idx}].brief`, text })),
      ),
    ];
    for (const s of checkSentences) {
      if (!/0\.75%p?/.test(s.text)) continue;
      const hasCumQualifier = /넉\s*달|세\s*차례|7월\s*이후|7~11월|7·8·11월|세\s*번/.test(s.text);
      const hasSingleStepFraming = /(?:지난\s*11월[^.\n]{0,20}인상\s*폭은\s*0\.75%p?|연\s*3\.25%로\s*0\.75%p?\s*인상|연\s*3\.25%로,\s*누적\s*0\.75%p?)/.test(s.text);
      if (!hasCumQualifier || hasSingleStepFraming) {
        push(
          "L0-NL-04",
          s.slot,
          "P0",
          s.text,
          "4개월 3차례 누적 기준금리 인상 폭(0.75%p)에서 누적 기간·횟수가 생략되어 11월 단일 인상처럼 왜곡되었습니다 ('7월 이후 넉 달 새 세 차례 누적 0.75%p' 명시 필수).",
        );
      }
    }
  }
  // v7 R4 Tier-A P0: 세수 순증(11.7조)에 소득·법인세 -6조 상계를 가리는 '이 가운데 종부세 10.5조' 차단
  if (/(?:순증|늘)(?:하고|하며|해)[^.\n]{0,16}이\s*가운데\s*종부세/.test(generatedNewsBody)) {
    const m = generatedNewsBody.match(/(?:순증|늘)(?:하고|하며|해)[^.\n]{0,16}이\s*가운데\s*종부세/);
    push(
      "L0-NL-04",
      "allCopy",
      "P0",
      m?.[0] ?? "순증 ... 이 가운데 종부세",
      "소득·법인세 6조 감소가 상계된 순증액(11.7조)을 두고 '이 가운데 종부세 10.5조'로 써 비중을 오독시킵니다 ('세목별로는 종부세가 10.5조 원 증가' 사용 필수).",
    );
  }
  // v7 R4 Tier-B P0: 표지↔이슈01 권역 축 이탈 차단 + 한 호당 '관건'/'점검' 상투어 남발 차단
  if (
    /성수/.test(headlineTrim) &&
    /홍대/.test(headlineTrim) &&
    nl.unitIssues[0]?.title &&
    /신촌/.test(nl.unitIssues[0].title) &&
    !/홍대/.test(nl.unitIssues[0].title)
  ) {
    push(
      "L0-NL-14",
      "issue[0].title",
      "P0",
      nl.unitIssues[0].title,
      "표지는 '성수·홍대·합정'을 내세웠으나 1번 이슈 제목은 권역 밖 '신촌·이대'로 비교 축이 갈렸습니다.",
    );
  }
  const gwanggeonCount = (generatedNewsBody.match(/관건/g) ?? []).length;
  if (gwanggeonCount >= 2) {
    push("L0-NL-14", "allCopy", "P0", `관건 ${gwanggeonCount}회 반복`, `한 호 안에 상투어 '관건'이 ${gwanggeonCount}회 반복되었습니다 (최대 1회 허용).`);
  }
  const jeomgeomCount = (generatedNewsBody.match(/점검/g) ?? []).length;
  if (jeomgeomCount >= 3) {
    push("L0-NL-14", "allCopy", "P0", `점검 ${jeomgeomCount}회 반복`, `한 호 안에 목차투 상투어 '점검'이 ${jeomgeomCount}회 반복되었습니다 (최대 2회 허용).`);
  }
  if (/당사\s*총임대료\s*수익률/.test(nl.briefingBody) && !/참고|예시/.test(nl.briefingBody)) {
    push("L0-NL-04", "briefingBody", "P0", nl.briefingBody, "당사 예시 수익률을 인용하면서 '참고' 또는 '예시' 한정어가 누락되었습니다.");
  }
  for (let bi = 0; bi < briefingParsed.items.length; bi += 1) {
    const bLine = briefingParsed.items[bi];
    if (/공실률/.test(bLine) && /상속·증여세/.test(bLine)) {
      push("L0-NL-14", `briefing[${bi}]`, "P0", bLine, "서로 무관한 오피스 공실률과 OECD 상속·증여세 통계를 브리핑 1줄에 쉼표로 억지 병합했습니다.");
    }
  }
  const HOLLOW_TAIL_RE =
    /(?:확인할\s*필요가\s*있습니다|살펴볼\s*필요가\s*있습니다|살펴볼\s*수\s*있습니다|검토할\s*필요가\s*있습니다|상의할\s*필요가\s*있습니다|칼럼이\s*나왔습니다)\.?$/;
  for (let i = 0; i < nl.unitIssues.length; i += 1) {
    const u = nl.unitIssues[i];
    if (/(?:100\.58|임대(?:가격)?지수)/.test(u.title) && !/임대(?:가격)?지수|100\.58/.test(u.brief)) {
      push(
        "L0-NL-14",
        `issue[${i}].brief`,
        "P0",
        u.title,
        "제목에 제시한 '오피스 임대지수(100.58)' 지표가 이슈 해설 본문에서 누락되었습니다.",
      );
    }
    if (/상속·증여세[^.\n]{0,22}3년(?:째|\s*연속)/.test(`${u.title} ${u.brief}`)) {
      push(
        "L0-NL-04",
        `issue[${i}]`,
        "P0",
        `${u.title} ${u.brief.slice(0, 60)}`,
        "재산 관련 세수 전체의 3년 연속 OECD 1위를 상속·증여세 개별 세목의 연속 순위로 오적용했습니다 ('3년째' 삭제, '상속·증여세 비중 OECD 1위' 사용 필수).",
      );
    }
    if (/10조\s*5,?000억/.test(`${u.title} ${u.brief}`)) {
      push(
        "L0-NL-04",
        `issue[${i}].brief`,
        "P0",
        u.brief,
        "원문의 반올림 요약치('10.5조원')를 '10조5,000억 원'으로 풀어 과잉 정밀화했습니다 ('약 10.5조 원' 및 '약 6조 원' 사용 필수).",
      );
    }
    if (/종부세/.test(u.brief) && /80억/.test(u.brief) && (!/별도합산/.test(u.brief) || !/전국\s*합산|소유자별/.test(u.brief))) {
      push(
        "L0-NL-03",
        `issue[${i}].brief`,
        "P0",
        u.brief,
        "상가·업무용 빌딩 종부세 80억 원 기준에 '별도합산토지' 과세 구분 또는 '소유자별 전국 합산' 요건이 누락되었습니다 (종합합산토지 5억 원과 구분 필수).",
      );
    }
    if (/(?:감당할까|될까|있을까)\??$/.test(u.title.trim())) {
      push("L0-NL-14", `issue[${i}].title`, "P0", u.title, "이슈 제목에 연성 의문형('~할까')이 쓰였습니다 (체언형 명사구 종결 필수).");
    }
    if (/지구단위계획/.test(rawAllText) && /서울시의\s*결정·변경안/.test(u.brief.split(/(?<=[.!?])\s+/)[0] ?? "")) {
      push("L0-NL-14", `issue[${i}].brief`, "P0", u.brief, "1문장에서 법정 계획명('지구단위계획 등') 없이 모호하게 '서울시의 결정·변경안'으로 축약했습니다.");
    }
    if (/을\s*다뤘습니다\.?|이\s*관심사입니다\.?|금리를\s*올려[^.\n]{0,18}되면서|금리와\s*자기자본\s*비중을\s*조정|협의하고[^.\n]{0,26}협의해야/.test(u.brief)) {
      push("L0-NL-14", `issue[${i}].brief`, "P0", u.brief, "목차투('~을 다뤘습니다'/'~이 관심사입니다'), 서술어 오접합, '금리 조정' 실무 오류 또는 '협의' 중복이 검출되었습니다.");
    }
    if (/상속·증여세\s*6배/.test(u.title) && !/비중/.test(u.title)) {
      push(
        "L0-NL-04",
        `issue[${i}].title`,
        "P0",
        u.title,
        "OECD 상속·증여세 6배 제목에 '비중' 한정어가 빠져 세율·세 부담 6배로 오독될 수 있습니다.",
      );
    }
    if (/보유세[^.\n]{0,16}3\.5%/.test(u.brief) && !/12위/.test(u.brief)) {
      push(
        "L0-NL-04",
        `issue[${i}].brief`,
        "P0",
        u.brief,
        "부동산 보유세 비중(3.5%) 서술에 '38개국 중 12위' 순위 맥락이 빠져 최상위 부담으로 오독될 수 있습니다.",
      );
    }
    if (/11조\s*7,?427억|11\.7조/.test(u.title) && !/전망|추계|예상/.test(u.title)) {
      push(
        "L0-NL-04",
        `issue[${i}].title`,
        "P0",
        u.title,
        "향후 5년 세수 추계 제목에 '전망/추계' 한정어가 빠져 확정 징수 실적으로 오독될 수 있습니다.",
      );
    }
    if (/거래액\s*약?\s*12배,\s*단일\s*거래가\s*48%/.test(u.title.trim()) && !/(?:급증|증가|확대|껑충)/.test(u.title)) {
      push(
        "L0-NL-09",
        `issue[${i}].title`,
        "P0",
        u.title,
        "거래액 배수 제목에 서술 명사('급증/확대')가 빠져 미완결 구문이 되었습니다 ('서울 오피스 거래액 12배 급증, 단일 거래 48%' 사용 필수).",
      );
    }
    if (/12배/.test(u.title) && (!/12배/.test(u.brief) || (/48%/.test(u.title) && !/48%/.test(u.brief)))) {
      push(
        "L0-NL-04",
        `issue[${i}].brief`,
        "P0",
        u.brief,
        "이슈 제목에 제시한 '전월의 약 12배' 또는 '48%' 근거 수치가 상세 해설 본문에 누락되었습니다.",
      );
    }
    if (/풍납/.test(`${u.title} ${u.brief}`) && /2,?528만/.test(`${u.title} ${u.brief}`)) {
      push(
        "L0-NL-14",
        `issue[${i}]`,
        "P0",
        u.title,
        "송파 풍납동 개발계획 카드에 상단 영등포구 월간 차트 수치(2,528만 원/6건)를 억지 혼합했습니다 (각 카드는 해당 원천 이슈만 독립 서술 필수).",
      );
    }
    if (/풍납동/.test(u.title) && /신사역/.test(u.title) && !nl.preferredRegions.some((r) => /강남|신사/.test(r))) {
      push(
        "L0-NL-14",
        `issue[${i}].title`,
        "P0",
        u.title,
        "여의도·송파 권역 호의 풍납동 기사 제목에 설정 권역 밖 '신사역'이 혼입되었습니다.",
      );
    }
    if (
      /11조\s*7,?427억/.test(u.brief) &&
      /10\.5조/.test(rawAllText) &&
      !/10\.5조|종부세/.test(u.brief.split(/(?<=[.!?])\s+/)[0] ?? "")
    ) {
      push(
        "L0-NL-04",
        `issue[${i}].brief`,
        "P0",
        u.brief,
        "개정세법 세수 순증 추계(11조7,427억 원) 첫 문장에 종부세 10.5조 원 증가 등 주요 세목 증감 분리가 누락되었습니다.",
      );
    }
    // v8 R2 Tier-A P0: 월간 차트↔개별 언론 기사 교차 오염 및 출처 오귀속 원천 차단
    const srcLabelStr = (u.sources || []).join(" ");
    const isPressBackedCard =
      Boolean(srcLabelStr) &&
      !/한국은행|ECOS|국토교통부|한국부동산원|당사\s*예시/.test(srcLabelStr);
    const cardMatchedRaw = (nl.rawCandidateArticles || []).find(
      (a) => (u.url && a.url === u.url) || areArticlesSameEvent(a.title, u.title),
    );
    const cardMatchedText = cardMatchedRaw ? `${cardMatchedRaw.title} ${cardMatchedRaw.summary}` : "";
    if (
      isPressBackedCard &&
      /(?:당사\s*예시|기업대출금리\(잠정\)|4\.55%)/.test(`${u.title} ${u.brief}`) &&
      !/(?:당사\s*예시|4\.55%)/.test(cardMatchedText)
    ) {
      push(
        "L0-NL-04",
        `issue[${i}].brief`,
        "P0",
        `${srcLabelStr}: ${u.brief.slice(0, 90)}`,
        "언론 보도 출처 카드에 해당 기사에 없는 ECOS 기업대출금리(4.55%) 또는 당사 예시 수익률을 혼입해 출처를 오귀속했습니다.",
      );
    }
    if (/평당가\s*[\d,]+\s*만/.test(u.title) && !/평당가|실거래/.test(u.brief)) {
      push(
        "L0-NL-04",
        `issue[${i}].title`,
        "P0",
        u.title,
        "이슈 카드 제목에 상단 월간 차트 평당가를 억지 접합했으나 본문 해설에는 해당 수치 설명이 전혀 없습니다.",
      );
    }
    if (/지난\s*9일/.test(rawAllText) && /12월\s*10일[^.\n]{0,28}발표/.test(u.brief)) {
      push(
        "L0-NL-04",
        `issue[${i}].brief`,
        "P0",
        u.brief,
        "기사 게재일(12월 10일)을 서울시 공식 발표일로 바꿨습니다 (원문 위원회 의결일 '12월 9일 수정' 보존 필수).",
      );
    }
    if (/1,?572억[^.\n]{0,18}확보할\s*계획/.test(rawAllText) && /1,?572억\s*원입니다/.test(u.brief)) {
      push(
        "L0-NL-04",
        `issue[${i}].brief`,
        "P0",
        u.brief,
        "원문의 '약 1,572억 원 확보할 계획'을 확정 금액('~원입니다')으로 단정했습니다 ('확보할 계획입니다' 보존 필수).",
      );
    }
    if (/기업대출금리\(잠정\)/.test(u.brief) && /4\.55%/.test(rawAllText) && !/4\.55%/.test(u.brief)) {
      push(
        "L0-NL-14",
        `issue[${i}].brief`,
        "P0",
        u.brief,
        "신규 기업대출금리(잠정) 카드 본문(factLine)에 핵심 금리 수준(연 4.55%)이 누락되었습니다. 반드시 factLine에 '연 4.55%'를 넣고 국고채 3년물(연 3.68%) 등 원문 지표를 함께 서술해 브리핑과 차별화하십시오.",
      );
    }
    if (/기준금리\s*인상/.test(`${u.title} ${u.brief}`) && /3\.25%/.test(rawAllText) && /월세/.test(`${u.title} ${u.brief}`) && !/3\.25%/.test(u.brief)) {
      push(
        "L0-NL-14",
        `issue[${i}].brief`,
        "P0",
        u.brief,
        "원문에 기준금리 연 3.25% 수치가 있음에도 해설에서 핵심 수치가 누락되었습니다.",
      );
    }
    if (HOLLOW_TAIL_RE.test(u.brief.trim())) {
      push(
        "L0-NL-14",
        `issue[${i}].brief`,
        "P0",
        u.brief.slice(-45),
        "v7 A급 카피 위반: 공허한 관료체 어미('확인할 필요가 있습니다/살펴볼 수 있습니다/칼럼이 나왔습니다')가 검출되었습니다.",
      );
    }
    if (/관련.{1,16}관련/.test(u.title)) {
      push(
        "L0-NL-14",
        `issue[${i}].title`,
        "P0",
        u.title,
        "v7 제목 중복 위반: 한 제목 안에 '관련' 어절이 2회 이상 중복되었습니다.",
      );
    }
    if (/집합건물\s*통계/.test(`${u.title} ${u.brief}`) && !/40%/.test(`${u.title} ${u.brief}`)) {
      push(
        "L0-NL-14",
        `issue[${i}]`,
        "P0",
        u.title,
        "v7 뉴스 완결성 위반: 핵심 사건(60세 이상 첫 40% 돌파) 없이 통계 설명 주석만 남은 뉴스 카드입니다.",
      );
    }
    if (!/\d/.test(u.brief) && !/(?:가결|심의|시행|발표|개편|인상|인하|동결|공실|명도|매각|인수|건보료|건강보험료)/.test(u.brief)) {
      push(
        "L0-NL-14",
        `issue[${i}].brief`,
        "P0",
        u.brief,
        "v7 팩트 밀도 위반: 숫자나 검증된 단계·사건 없이 일반론만 서술한 이슈 카드입니다.",
      );
    }
  }
  // v8 R2 Tier-A P0: 월간 브리핑 6개월 시계열 원시 덤프·과다 길이 및 문체·문법(Tier B) P0 잠금
  for (let bi = 0; bi < briefingParsed.items.length; bi += 1) {
    const bLine = briefingParsed.items[bi];
    const monthHits = (bLine.match(/\b\d{1,2}월/g) ?? []).length;
    if (monthHits >= 4 || charLength(bLine) > 72) {
      push(
        "L0-NL-12",
        `briefing[${bi}]`,
        "P0",
        bLine,
        `브리핑 ${bi + 1}번 줄이 ${charLength(bLine)}자(${monthHits}개 월 나열)로 상단 차트 시계열을 중복 덤프했습니다 (42자 내외 1문장 요약 필수).`,
      );
    }
  }
  if (/경제협력개발기구/.test(generatedNewsBody)) {
    push("L0-NL-14", "allCopy", "P0", "경제협력개발기구", "기관명이 '경제협력개발기구'로 풀어쓰여 390px 고아 줄바꿈을 유발합니다 ('OECD'로 통일 필수).");
  }
  if (/OECD의\s*한국\s*총조세|법인[·과]\s*공동명의별|서울\s*평균을\s*밑돌며\s*서울\s*최저|오피스와\s*대비됩니다|통건물은\s*1건이라/.test(generatedNewsBody)) {
    const m = generatedNewsBody.match(/OECD의\s*한국\s*총조세|법인[·과]\s*공동명의별|서울\s*평균을\s*밑돌며\s*서울\s*최저|오피스와\s*대비됩니다|통건물은\s*1건이라/);
    push("L0-NL-14", "allCopy", "P0", m?.[0] ?? "", "번역투·병렬 분류 오류·동어반복 또는 어절 누락이 검출되었습니다.");
  }
  if (
    nl.toneStance === "negative" &&
    briefingParsed.items[2] &&
    /당사\s*예시\s*수익률은\s*연\s*\d+\.\d+%입니다/.test(briefingParsed.items[2])
  ) {
    push("L0-NL-14", "briefing[2]", "P0", briefingParsed.items[2], "브리핑 3줄차는 단순 수치 나열이 아니라 독자의 실전 체크포인트(공실·운영비·차환 부담 점검 등)로 마무리해야 합니다.");
  }
  const inanimateSubjMatch = generatedNewsBody.match(
    /(?:중대형\s*상가|소규모\s*상가|상가|오피스|빌딩|건물)(?:은|는)\s+[^.\n]{0,36}(?:따져야|계산해야|비교해야|살펴야|점검해야)\s*합니다/,
  );
  if (inanimateSubjMatch) {
    push(
      "L0-NL-14",
      "allCopy",
      "P0",
      inanimateSubjMatch[0],
      "무생물 주어('상가는/오피스는 ... 따져야 합니다') 주술 호응 오류가 검출되었습니다 ('~를 검토할 때는'으로 교정 필수).",
    );
  }
  if (
    nl.cadence === "monthly" &&
    nl.monthlyCharts.some((c) => c.chartType === "molit_tx_price_trend") &&
    /평당가/.test(headlineTrim) &&
    !/연면적/.test(headlineTrim)
  ) {
    push("L0-NL-08", "headline", "P0", headlineTrim, "월간 통건물 평당가 표지에 분모 기준('연면적')이 누락되었습니다.");
  }
  if (
    nl.unitIssues.some((u) => /11조\s*7,?427억/.test(u.title) && !/개정세법|세법/.test(u.title))
  ) {
    push("L0-NL-14", "issue.title", "P0", "5년 세수 11조7,427억 원", "세수 추계 제목에 주어('개정세법')가 누락되었습니다.");
  }
  if (
    /4\.0(?:0)?\s*[~-]\s*4\.25%/.test(rawAllText) &&
    /연\s*4\.25%/.test(generatedNewsBody) &&
    !/4\.0(?:0)?\s*[~-]\s*4\.25%/.test(generatedNewsBody)
  ) {
    push(
      "L0-NL-14",
      "allCopy",
      "P0",
      "연 4.25% (목표범위 4.00~4.25% 축약)",
      "v7 범위 보존 위반: 연준 기준금리 목표범위(4.00~4.25%)를 상단 단일값(연 4.25%)으로 축약했습니다.",
    );
  }
  if (/14일간\s*\d+건/.test(generatedNewsBody) && !/14일간\s*\d+건/.test(rawAllText)) {
    push(
      "L0-NL-14",
      "briefingBody",
      "P0",
      generatedNewsBody.match(/14일간\s*\d+건/)?.[0] ?? "14일간 N건",
      "v7 출처 정합성 위반: 원문 후보 기사에 근거가 없는 신고기한 내 잠정 거래건수('14일간 N건')를 단정했습니다.",
    );
  }
  for (const deal of nl.selectedDeals) {
    const dc = dealMap?.get(deal.id);
    const comment = nl.dealComments[deal.id] ?? "";
    if (dc && /프라임\s*오피스/.test(comment) && !/프라임/.test(dc.rawWildMemo)) {
      push(
        "L0-NL-14",
        `dealComments[${deal.id}]`,
        "P0",
        comment,
        "v7 매물 등급 정직성 위반: 원문 메모에 근거가 없는 '프라임 오피스' 등급을 임의 격상했습니다.",
      );
    }
  }

  // v8 R4 Tier-A P0 가드: 브리핑 문법·단위·매물 포스처·중복 어미·21px 카드 길이 일괄 잠금
  const allSentencesForEndingCheck = [
    ...briefingParsed.items,
    ...nl.unitIssues.map((u) => u.brief),
  ];
  const repeatedEndingChecks: ReadonlyArray<{ label: string; re: RegExp; limit: number }> = [
    { label: "보시길 권합니다", re: /보시길\s*권합니다/g, limit: 4 },
    { label: "보시기 바랍니다", re: /보시기\s*바랍니다/g, limit: 4 },
    { label: "살펴보시면 좋습니다", re: /살펴보시면\s*좋습니다/g, limit: 4 },
    { label: "것이 좋습니다", re: /것이\s*좋습니다/g, limit: 4 },
    { label: "~할 수 있습니다", re: /(?:비교|계산|검토|따져|점검|가늠|대비|활용|논의|판단)(?:해\s*볼?|볼)?\s*수\s*있습니다/g, limit: 4 },
  ];
  for (const ec of repeatedEndingChecks) {
    const cnt = allSentencesForEndingCheck.reduce((s, t) => s + (t.match(ec.re) ?? []).length, 0);
    if (cnt >= ec.limit) {
      push(
        "L0-NL-14",
        "allCopy",
        "P0",
        `'${ec.label}' ${cnt}회 반복`,
        `한 호 안에서 동일 종결어미('${ec.label}')가 ${cnt}회 반복되었습니다 (최대 2~3회로 순환 필수).`,
      );
    }
  }
  const maxBriefChars = nl.defaultFontScale === "xlarge" ? 132 : 146;
  for (let i = 0; i < nl.unitIssues.length; i += 1) {
    const bLen = charLength(nl.unitIssues[i].brief);
    if (bLen > maxBriefChars) {
      push(
        "L0-NL-14",
        `issue[${i}].brief`,
        "P0",
        `${bLen}자 (${nl.unitIssues[i].brief.slice(0, 48)}...)`,
        `${nl.defaultFontScale === "xlarge" ? "21px 큰글씨" : "15px 표준"} 이슈 해설이 ${bLen}자로 카드 밀도 상한(${maxBriefChars}자)을 초과했습니다 (간결하게 압축 필수).`,
      );
    }
  }
  if (/빈자리|수지\s*계산|맞물렸습니다|3\.90%의\s*경쟁력|성동구\s*사옥\s*후보지|올리면서[^.\n]{0,36}인상했습니다|연결된\s+[가-힣]{2,8}\s*매물|연결\s*매물|동봉\s*(?:매물|빌딩)|평당가\s*(?:미산출|연면적\s*기준|표본\s*부족|집계)|전망·추계|권역\s*내\s*대비|미산출됐습니다|OECD\s+총조세\s*대비|풍납동\s*일대\s*매물|영등포역\s*상가를\s*검토할\s*때|[+-]약\s*\d|준공\s*빌딩을\s*살필\s*때/.test(generatedNewsBody)) {
    const m = generatedNewsBody.match(/빈자리|수지\s*계산|맞물렸습니다|3\.90%의\s*경쟁력|성동구\s*사옥\s*후보지|올리면서[^.\n]{0,36}인상했습니다|연결된\s+[가-힣]{2,8}\s*매물|연결\s*매물|동봉\s*(?:매물|빌딩)|평당가\s*(?:미산출|연면적\s*기준|표본\s*부족|집계)|전망·추계|권역\s*내\s*대비|미산출됐습니다|OECD\s+총조세\s*대비|풍납동\s*일대\s*매물|영등포역\s*상가를\s*검토할\s*때|[+-]약\s*\d|준공\s*빌딩을\s*살필\s*때/);
    push("L0-NL-14", "allCopy", "P0", m?.[0] ?? "", "시스템어('연결된 OO 매물')·보고서체('미산출됐습니다')·부호결합('+약'/'-약')·분모 오독('OECD 총조세 대비' → '한국의 총조세 대비')·비존재 매물 또는 번역투가 검출되었습니다.");
  }
  // v8 R5 Tier-A P0: 월간 차트02 10월 기업대출금리(4.55%) vs 11월 기준금리(3.25%) 시점 불일치(+1.30%p) 및 '11월 3.25% 인상' 오독 차단
  if (nl.cadence === "monthly" && /4\.55%/.test(generatedNewsBody) && /1\.30%p/.test(generatedNewsBody)) {
    push(
      "L0-NL-04",
      "briefing[1]",
      "P0",
      "10월 4.55% vs 11월 3.25% (1.30%p 시점 불일치)",
      "10월 기업대출금리(연 4.55%)를 11월 인상 후 기준금리(연 3.25%)와 비교해 +1.30%p로 시점이 어긋났습니다 (10월 당시 기준금리 연 3.00% 대비 +1.55%p, 11월 인상분 반영 전 명시 필수).",
    );
  }
  if (/11월\s*(?:기준금리\s*)?(?:연\s*)?3\.25%\s*인상/.test(generatedNewsBody)) {
    push(
      "L0-NL-04",
      "allCopy",
      "P0",
      generatedNewsBody.match(/11월\s*(?:기준금리\s*)?(?:연\s*)?3\.25%\s*인상/)?.[0] ?? "11월 3.25% 인상",
      "기준금리 수준(연 3.25%)이 인상 폭처럼 읽히는 '11월 3.25% 인상' 표현이 검출되었습니다 ('11월 기준금리 0.25%p 인상(연 3.25%) 전' 사용 필수).",
    );
  }
  for (let i = 0; i < nl.unitIssues.length; i += 1) {
    const u = nl.unitIssues[i];
    if (/국고채\s*3년물/.test(u.title) && !/국고채/.test(u.brief)) {
      push(
        "L0-NL-14",
        `issue[${i}].brief`,
        "P0",
        u.title,
        "제목에 제시한 '국고채 3년물(연 3.68%)' 수치가 이슈 본문(factLine)에서 누락되었습니다 (브리핑과 차별화해 국고채·회사채 금리 커브를 factLine에 명시 필수).",
      );
    }
  }
  // v8 R5 Tier-B P0: 건물주(owner) 어조 이탈('관심 건물', '~해야 합니다' 3회+), 원문 없는 '입주 전 공사비', 행정 문서명 종결, 21px 볼드 벽, 브리핑 주어/수치 누락 차단
  if (nl.audienceRole === "owner" && /관심\s*건물/.test(generatedNewsBody)) {
    push("L0-NL-14", "allCopy", "P0", "관심 건물", "건물주(owner) 호에 매수자 어휘인 '관심 건물'이 사용되었습니다 ('보유 건물' 사용 필수).");
  }
  if (nl.audienceRole === "owner") {
    const mustDoCount = allSentencesForEndingCheck.reduce((s, t) => s + (t.match(/해야\s*합니다/g) ?? []).length, 0);
    if (mustDoCount >= 3) {
      push(
        "L0-NL-14",
        "allCopy",
        "P0",
        `'~해야 합니다' ${mustDoCount}회 반복`,
        `건물주(owner) 호에 지시형 종결어미('~해야 합니다')가 ${mustDoCount}회 반복되었습니다 (최대 2회, 권유형 '~권합니다/~바랍니다/~좋습니다' 순환 필수).`,
      );
    }
  }
  if (/입주\s*전\s*공사비/.test(generatedNewsBody) && !/공사비/.test(rawAllText)) {
    push("L0-NL-04", "allCopy", "P0", "입주 전 공사비", "원문에 없는 가정('입주 전 공사비')을 한남동 매물 브리핑/해설에 창작했습니다.");
  }
  for (let i = 0; i < nl.unitIssues.length; i += 1) {
    const u = nl.unitIssues[i];
    if (/결정·변경안$/.test(u.title.trim())) {
      push(
        "L0-NL-14",
        `issue[${i}].title`,
        "P0",
        u.title,
        "이슈 제목이 서술 명사('수정가결'/'조건부 가결') 없이 행정 문서명('결정·변경안')으로 끝났습니다.",
      );
    }
    if (nl.defaultFontScale === "xlarge") {
      const leadSent = u.brief.split(/(?<=[.!?])\s+/)[0] ?? "";
      if (charLength(leadSent) > 68) {
        push(
          "L0-NL-14",
          `issue[${i}].brief`,
          "P0",
          `${charLength(leadSent)}자 (${leadSent.slice(0, 44)}...)`,
          `21px 큰글씨 모드에서 이슈 1문장(볼드)이 ${charLength(leadSent)}자로 68자를 초과해 굵은 글씨 벽을 만듭니다 (56자 내외 압축 필수).`,
        );
      }
    }
    if (/대치동\s*매물/.test(u.brief) && /공실\s*기간/.test(u.brief)) {
      push(
        "L0-NL-14",
        `issue[${i}].brief`,
        "P0",
        u.brief,
        "지상 전 층 임대 중인 대치동 학원 빌딩에 '공실 기간을 가늠하라'고 어색하게 연결했습니다 (강남권 입지별 공실 격차·임대차 만기 일반 자문으로 교정 필수).",
      );
    }
    if (
      nl.audienceRole === "owner" &&
      /삼성동|브이플렉스/.test(u.brief) &&
      /인근\s*통건물/.test(u.brief) &&
      !/성수|마포|강동|보유/.test(u.brief)
    ) {
      push(
        "L0-NL-14",
        `issue[${i}].brief`,
        "P0",
        u.brief,
        "강남 삼성동 대형 거래 해설에 지시 대상 없는 '인근 통건물'을 썼습니다 ('성수·마포·강동 보유 빌딩 실거래와 구분'으로 명확화 필수).",
      );
    }
  }
  for (let bi = 0; bi < briefingParsed.items.length; bi += 1) {
    const bLine = briefingParsed.items[bi];
    if (bi === 0 && /서울\s*오피스\s*평균\s*공실률은\s*5\.38%로\s*강남권/.test(bLine) && !/3\.90%|9\.28%/.test(bLine)) {
      push("L0-NL-14", "briefing[0]", "P0", bLine, "브리핑 1줄차가 서울 평균만 제시하고 강남권 내부 격차 수치(테헤란로 3.90%·논현 9.28%)를 누락했습니다.");
    }
    if (bi === 0 && /^서울\s*중대형\s*상가\s*평균\s*공실률은/.test(bLine) && !/성수/.test(bLine)) {
      push("L0-NL-14", "briefing[0]", "P0", bLine, "브리핑 1줄차의 주어가 뒤바뀌고 설정 권역 핵심 수치(성수 4.37%)가 누락되었습니다.");
    }
    if (/8\s*~\s*10월\s*22건을\s*참고하며/.test(bLine) && !/5,070만/.test(bLine)) {
      push("L0-NL-14", `briefing[${bi}]`, "P0", bLine, "브리핑에 8~10월 22건 참고 중앙값(5,070만 원)이 누락되고 서술어가 어색하게 접합됐습니다.");
    }
  }
  if (
    nl.selectedDeals.length > 0 &&
    !nl.selectedDeals.some((d) => /신축부지|개발부지|토지/.test(`${d.assetType ?? ""} ${d.title ?? ""}`)) &&
    /후보지/.test(generatedNewsBody)
  ) {
    push("L0-NL-14", "allCopy", "P0", "후보지", "동봉 매물이 준공 건물임에도 개발용 토지 표현인 '후보지'를 사용했습니다 ('매물/빌딩' 사용 필수).");
  }
  if (nl.audienceRole === "owner" && /자기자본\s*비중/.test(generatedNewsBody)) {
    push("L0-NL-14", "allCopy", "P0", "자기자본 비중", "건물주(owner) 호에 매수자 인수금융 용어인 '자기자본 비중'이 포함되었습니다 ('고정·변동 선택과 일부 상환 여부' 사용 필수).");
  }
  if (
    nl.audienceRole === "owner" &&
    nl.selectedDeals.some((d) => /신축부지|개발부지/.test(`${d.assetType ?? ""} ${d.title ?? ""}`)) &&
    briefingParsed.items.some((b) => /성수[·\s]*대치동\s*빌딩의\s*임대차\s*만기/.test(b))
  ) {
    push("L0-NL-14", "briefing[2]", "P0", briefingParsed.items[2] ?? "", "건물주 호에서 신축부지(성수)를 일반 임대 빌딩으로 묶어 '임대차 만기'를 점검하라고 오기했습니다.");
  }
  if (
    nl.selectedDeals.some((d) => /한남/.test(`${d.address ?? ""} ${d.title ?? ""}`) && /사옥/.test(`${d.assetType ?? ""} ${d.title ?? ""}`)) &&
    nl.unitIssues.some((u) => /용산[^.\n]{0,20}매물[^.\n]{0,30}재계약\s*의사/.test(u.brief))
  ) {
    push("L0-NL-04", "issue.brief", "P0", "용산 매물 재계약 의사", "동봉된 용산 한남동 매물은 전 층 명도 완료(현재 공실) 사옥형인데 '임차인 재계약 의사'를 확인하라고 모순 서술했습니다.");
  }
  if (
    /서울\s*평균\s*(?:공실률\s*)?5\.38%/.test(generatedNewsBody) &&
    /9\.90%/.test(generatedNewsBody) &&
    !/서울\s*오피스\s*평균/.test(generatedNewsBody)
  ) {
    push("L0-NL-04", "briefing[0]", "P0", "서울 평균 5.38%", "한 호 안에 오피스(5.38%)와 상가(9.90%) 서울 평균이 공존하므로 '서울 오피스 평균 5.38%'처럼 자산유형을 명시해야 합니다.");
  }
  for (let bi = 0; bi < briefingParsed.items.length; bi += 1) {
    const bLine = briefingParsed.items[bi];
    if (bi === 0 && /^[가-힣·\s]{2,14}공실률도\s/.test(bLine)) {
      push("L0-NL-14", "briefing[0]", "P0", bLine, "브리핑 첫 줄이 보조사 '도'로 시작해 표지에 기대는 매달린 문장이 됐습니다.");
    }
    if (/기업대출금리/.test(bLine) && /4\.55%/.test(nl.monthlyCharts.map((c) => c.highlightMetric?.value ?? "").join(" ")) && !/4\.55%/.test(bLine)) {
      push("L0-NL-04", `briefing[${bi}]`, "P0", bLine, "월간 브리핑에서 기업대출금리를 언급하면서 공식 수치(연 4.55%)가 누락되었습니다.");
    }
    if (/기업대출금리/.test(bLine) && (!/10월/.test(bLine) && nl.cadence === "monthly")) {
      push("L0-NL-04", `briefing[${bi}]`, "P0", bLine, "월간 브리핑의 기업대출금리 문장에 기준월('10월')이 누락되었습니다.");
    }
    if (/기업대출금리(?:\(잠정\))?는\s*연\s*\d+\.\d+%로\s*차환\s*부담을/.test(bLine) || /연\s*\d+\.\d+%,\s*[가-힣]+\s*부담도\s*살펴야/.test(bLine)) {
      push("L0-NL-14", `briefing[${bi}]`, "P0", bLine, "브리핑 금리 문장에 서술어 탈락(쉼표 비문) 또는 주술 호응 오류가 검출되었습니다.");
    }
    if (/10월\s*1건으로,\s*인근\s*거래가와\s*비교/.test(bLine)) {
      push("L0-NL-14", `briefing[${bi}]`, "P0", bLine, "10월 1건 저표본인데 그대로 인근 거래가 비교를 권유하는 논리 모순이 검출되었습니다 ('최근 3개월 거래와 함께 참고'로 교정 필수).");
    }
    if (/(?<!\d)5억\s+이상/.test(bLine)) {
      push("L0-NL-14", `briefing[${bi}]`, "P0", bLine, "브리핑 금액 표기에 단위 '원'이 누락되었습니다 ('5억 원 이상' 필수).");
    }
    if (/48%/.test(bLine) && /삼성동/.test(bLine) && (!/10월/.test(bLine) || !/오피스빌딩/.test(bLine))) {
      push("L0-NL-04", `briefing[${bi}]`, "P0", bLine, "삼성동 48% 거래액 브리핑에 기준월('10월') 또는 자산 범위('오피스빌딩')가 누락되었습니다.");
    }
  }
  if (
    nl.cadence === "monthly" &&
    nl.monthlyCharts.some((c) => c.chartType === "molit_tx_price_trend" && c.highlightMetric?.value && !/표본\s*부족/.test(c.highlightMetric.value)) &&
    /평당가/.test(headlineTrim) &&
    !/중앙값/.test(headlineTrim)
  ) {
    push("L0-NL-08", "headline", "P0", headlineTrim, "월간 통건물 평당가 표지에 통계량('중앙값')이 누락되었습니다.");
  }

  return violations;
}

/**
 * L0-DC-01 ~ L0-DC-07: 블라인드 딜카드 1건의 결정론적 계약 검사.
 */
export function lintDealCardRecordV2(dc: LiveDealCardCaseRecord): L0Violation[] {
  const violations: L0Violation[] = [];
  const push = (
    ruleId: string,
    slotId: string,
    severity: "P0" | "P1",
    excerpt: string,
    message: string,
  ) => {
    violations.push({
      ruleId,
      caseId: dc.id,
      slotId,
      severity,
      excerpt: excerpt.slice(0, 120),
      message,
    });
  };

  const c = dc.finalCard4;
  const headline = String(c.headline ?? "").trim();
  const points = Array.isArray(c.points) ? c.points.map((p) => String(p ?? "").trim()) : [];
  const publicConcat = [c.region, c.use, c.area, c.priceBand, headline, ...points]
    .filter(Boolean)
    .join(" ");

  // L0-DC-01: Forbidden tokens & blind guard
  for (const tok of dc.forbiddenBlindTokens) {
    if (matchesForbiddenToken(publicConcat, tok)) {
      push("L0-DC-01", "card4", "P0", tok, `블라인드 금지 식별자(${tok})가 공개 카드에 노출되었습니다.`);
    }
  }
  const blindRes = validateBlindPoints([headline, ...points]);
  if (!blindRes.isValid) {
    push(
      "L0-DC-01",
      "card4",
      "P0",
      blindRes.violations.map((v) => v.reason).join(", "),
      "validateBlindPoints 블라인드 검증을 통과하지 못했습니다.",
    );
  }
  const leakedCardStation = c.region.trim()
    ? findLeakedStationToken(`${headline} ${points.join(" ")}`)
    : null;
  if (leakedCardStation) {
    push(
      "L0-DC-01",
      "card4",
      "P0",
      leakedCardStation,
      `Policy 1-A: 상단 타일(${c.region})과 제목·장점의 위치 수위를 일치시키기 위해 특정 역명(${leakedCardStation}) 노출을 금지합니다.`,
    );
  }
  if (/^(?:(?:중|서|동|남|북)구|[가-힣]{2,5}구|도심권|강남권|여의도권)$/.test(c.region.trim())) {
    const leakedDongs = Array.from(`${headline} ${points.join(" ")}`.matchAll(/([가-힣]{2,5}동(?:\d+가)?)(?!구|도|로|시|리)/g))
      .map((m) => m[1])
      .filter((tok) => !/^(?:유동|변동|연동|자동|공동|활동|운동|이동|전동|차동|기동|가동|진동|단독)$/.test(tok));
    if (leakedDongs.length > 0) {
      push(
        "L0-DC-01",
        "card4",
        "P0",
        leakedDongs[0],
        `Policy 1-A: 상단 타일(${c.region})에 없는 하위 동명(${leakedDongs[0]})이 제목·장점에 노출되었습니다.`,
      );
    }
  }
  if (
    (/CA|기밀/.test(dc.rawWildMemo) || (c.gfaPyung ?? 0) >= 1000) &&
    /\d{2}m/.test(`${headline} ${points.join(" ")}`)
  ) {
    const m = `${headline} ${points.join(" ")}`.match(/\d{2}m/);
    push("L0-DC-01", "card4", "P0", m?.[0] ?? "", "CA 프라임 격상 매물에 정확한 도로 폭(35m 등)이 노출되었습니다.");
  }
  if (
    c.posture === "value_add" &&
    /신축부지|개발부지/.test(dc.rawWildMemo) &&
    /평당\s*\d/.test(`${headline} ${points.join(" ")}`)
  ) {
    push("L0-DC-01", "card4", "P0", `${headline} / ${points.join(" ")}`, "Policy 1-A: 신축부지 공개 딜카드에 대지 평당가 수치가 노출되었습니다.");
  }
  if (c.use === "창고시설" && !/물류센터|창고시설|물류창고|단독\s*창고/.test(dc.rawWildMemo)) {
    push("L0-DC-01", "card4.use", "P0", c.use, "지하 부속 창고를 전체 건물 용도(창고시설)로 오분류했습니다.");
  }
  if (
    c.use === "근린생활시설" &&
    /(?:증권|자산운용|대기업\s*계열사|파이낸스타워)/.test(dc.rawWildMemo) &&
    !/근린생활시설|근생/.test(dc.rawWildMemo)
  ) {
    push("L0-DC-01", "card4.use", "P0", c.use, "대형 법인/금융 오피스 자산을 근린생활시설로 오분류했습니다.");
  }

  // L0-DC-02: Char budgets, completeness, uniqueness
  const hChars = countDealCardChars(headline);
  if (!headline || hChars > DEAL_CARD_HEADLINE_MAX || !isCompleteDealCardLine(headline, DEAL_CARD_HEADLINE_MAX)) {
    push("L0-DC-02", "card4.headline", "P0", headline, `제목(${hChars}자)이 길이 한도(${DEAL_CARD_HEADLINE_MAX}자) 또는 완결성 요건을 위반했습니다.`);
  }
  if (points.length !== 3 || new Set(points.map((p) => p.replace(/\s+/g, ""))).size < 3) {
    push("L0-DC-02", "card4.points", "P0", points.join(" / "), "핵심 장점 3줄이 정확히 비중복 3개여야 합니다.");
  }
  points.forEach((pt, idx) => {
    const pChars = countDealCardChars(pt);
    if (!pt || pChars > DEAL_CARD_LINE_MAX || !isCompleteDealCardLine(pt, DEAL_CARD_LINE_MAX)) {
      push("L0-DC-02", `card4.points[${idx}]`, "P0", pt, `장점 ${idx + 1}(${pChars}자)이 길이 한도(${DEAL_CARD_LINE_MAX}자) 또는 완결성을 위반했습니다.`);
    }
  });
  if (/…|\.{2,}/.test(publicConcat)) {
    push("L0-DC-02", "card4", "P0", publicConcat, "말줄임표(…)가 포함되어 있습니다.");
  }

  // L0-DC-03: Decade-banded years, dual-decade preservation & price band honesty
  const exactYearMatch = publicConcat.match(/(?<![0-9])(19\d{2}|20\d{2})\s*년\s*(?:외관\s*|전면\s*|부분\s*|올|로비\s*)?(?:준공|리모델링|신축급)/);
  if (exactYearMatch) {
    push("L0-DC-03", "card4", "P0", exactYearMatch[0], "정확한 준공/리모델링 연도가 10년 단위 구간화 없이 노출되었습니다.");
  }
  const memoCompYr = dc.rawWildMemo.match(/(?<![0-9])(19\d{2}|20\d{2})\s*년\s*준공/)?.[1];
  const memoRemYr = dc.rawWildMemo.match(/(?<![0-9])(19\d{2}|20\d{2})\s*년\s*(?:외관\s*|로비\s*|전면\s*|올)?(?:리모델링|대수선)/)?.[1];
  if (memoCompYr && memoRemYr) {
    const compDecade = `${Math.floor(parseInt(memoCompYr, 10) / 10) * 10}년대`;
    const remDecade = `${Math.floor(parseInt(memoRemYr, 10) / 10) * 10}년대`;
    if (compDecade !== remDecade) {
      for (let idx = 0; idx < points.length; idx += 1) {
        const pt = points[idx];
        if (/준공/.test(pt) && /(?:리모델링|외관\s*개선|로비\s*개선)/.test(pt) && !pt.includes(remDecade)) {
          push(
            "L0-DC-03",
            `card4.points[${idx}]`,
            "P0",
            pt,
            `원문에 준공(${compDecade})과 리모델링(${remDecade})이 별도 연대로 존재하나 리모델링 연대가 생략되어 시점 오독을 유발합니다.`,
          );
        }
      }
    }
  }
  if (/\d+억(?!원?대|\s*이상|\s*~)/.test(publicConcat) && !/평당/.test(publicConcat)) {
    const m = publicConcat.match(/\d+억(?!원?대|\s*이상|\s*~)/);
    push("L0-DC-03", "card4.priceBand", "P0", m?.[0] ?? "", "매가가 'OO억대' 구간화 없이 정확한 금액으로 노출되었습니다.");
  }

  // L0-DC-04: Disqualified strength phrases & headline rules
  points.forEach((pt, idx) => {
    if (isDisqualifiedDealCardStrength(pt)) {
      push("L0-DC-04", `card4.points[${idx}]`, "P0", pt, "실격 장점 표현(경고/전문용어/협의 기회/OO빌딩 등)이 포함되었습니다.");
    }
  });
  if (
    /급매|매입\s*조건\s*협의|협의\s*기회|등기부|외관\s*리모델링\s*수익\s*개선|대형\s*프랜차이즈|소형\s*빌딩$|현금흐름|(?:법무법인|세무법인|법무·세무법인)\s*입점|신축\s*구상|(?:빌딩|건물)\s*노출$|도로\s*접면|검토\s*기준|역세권\s*용적률|준주거지(?![가-힣])|지상\s*임대층|법인\s*임대\s*빌딩|상층\s*입주\s*사옥/.test(
      publicConcat,
    ) ||
    (/전\s*층\s*승강기/.test(publicConcat) && !/전\s*층\s*승강기/.test(dc.rawWildMemo)) ||
    /^\s*차량\s*접근|차량\s*접근\s*편리/.test(publicConcat) && !/차량/.test(dc.rawWildMemo) ||
    /\d{1,2}m\s*[×xX·,/]\s*\d{1,2}m/.test(publicConcat) ||
    /([가-힣A-Za-z]{2,})\s+\1(?=\s|$|[,.])/.test(publicConcat) ||
    (/우량\s+/.test(publicConcat) && !/신용등급|연체\s*없|지급보증|신용\s*우수/.test(dc.rawWildMemo)) ||
    (/대로변/.test(`${headline} ${points.join(" ")}`) && !/대로변|대로|(?<![0-9])(?:2[0-9]|[3-9]\d)\s*m/.test(dc.rawWildMemo)) ||
    (/간판\s*(?:노출|효과|가시성)/.test(`${headline} ${points.join(" ")}`) && !/간판/.test(dc.rawWildMemo)) ||
    (/근생|근린생활/.test(`${headline} ${points.join(" ")}`) && !/근생|근린생활/.test(`${dc.rawWildMemo} ${c.use}`)) ||
    (/대기업\s*계열사/.test(dc.rawWildMemo) && !/대기업\s*본사/.test(dc.rawWildMemo) && /대기업(?!\s*계열사)/.test(`${headline} ${points.join(" ")}`)) ||
    /임차\s*시\s*수익\s*개선|금융·(?:대)?기업(?!\s*계열사)|기업\s*입점|역세권\s*,\s*역세권/.test(`${headline} ${points.join(" ")}`)
  ) {
    const m =
      publicConcat.match(/급매|매입\s*조건\s*협의|협의\s*기회|등기부|외관\s*리모델링\s*수익\s*개선|대형\s*프랜차이즈가\s*임차|소형\s*빌딩$|월\s*임대료[^\n]*현금흐름|현금흐름|(?:법무법인|세무법인|법무·세무법인)\s*입점|신축\s*구상|(?:빌딩|건물)\s*노출$|도로\s*접면|검토\s*기준|역세권\s*용적률|준주거지(?![가-힣])|지상\s*임대층|법인\s*임대\s*빌딩|상층\s*입주\s*사옥|전\s*층\s*승강기|차량\s*접근\s*편리|\d{1,2}m\s*[×xX·,/]\s*\d{1,2}m|([가-힣A-Za-z]{2,})\s+\1|우량\s+|대로변|간판\s*(?:노출|효과|가시성)|근생|근린생활|대기업|임차\s*시\s*수익\s*개선|금융·(?:대)?기업|기업\s*입점|역세권\s*,\s*역세권/);
    push("L0-DC-04", "card4", "P0", m?.[0] ?? "", "원문 미근거 속성(대로변·간판·근생·대기업 본사 오인·차량·우량) 또는 금지된 어휘·어절 중복이 남아 있습니다.");
  }
  if (
    c.posture === "income" &&
    /공실/.test(dc.rawWildMemo) &&
    /월(?:세|\s*임대료)?\s*[\d,]+\s*만/.test(dc.rawWildMemo) &&
    !/단기\s*임시|임시\s*임대|월세\s*0원/.test(dc.rawWildMemo) &&
    !/[\d,]+만원대|[\d,]+억원대/.test(`${headline} ${points.join(" ")}`)
  ) {
    push("L0-DC-06", "card4.points", "P0", points.join(" / "), "부분 공실 수익형(income) 딜카드에서 현행 월 임대료 금액대가 누락되었습니다.");
  }
  if (/대형\s*카페|1층\s*카페/.test(headline)) {
    push("L0-DC-04", "card4.headline", "P0", headline, "제목(headline)에 카페/브랜드 연상 업종이 노출되었습니다.");
  }

  // L0-DC-05: Overmasking / broken postposition / unbanded compound money
  if (/일대\s*[~-]\s*\d+\s*층|샘플동|인근·2층|인근층|입지으로|만원대원대|주차\s+이상|,[^\s\d]|OO(?:사옥|빌딩|타워)|●●●|(?<!평당\s*)\d+\s*억(?:원)?(?:대)?\s+[\d,]+\s*만(?:원)?대/.test(publicConcat)) {
    const m = publicConcat.match(/일대\s*[~-]\s*\d+\s*층|샘플동|인근·2층|인근층|입지으로|만원대원대|주차\s+이상|,[^\s\d]|OO(?:사옥|빌딩|타워)|●●●|(?<!평당\s*)\d+\s*억(?:원)?(?:대)?\s+[\d,]+\s*만(?:원)?대/);
    push("L0-DC-05", "card4", "P0", m?.[0] ?? "", "과잉 마스킹 어절 파괴 또는 복합 금액/조사·쉼표 깨짐이 검출되었습니다.");
  }

  // L0-DC-06: Edge posture honesty
  if (c.posture === "value_add" && /용적률/.test(dc.rawWildMemo) && /0\.\d+\s*%/.test(publicConcat)) {
    push("L0-DC-06", "card4", "P0", publicConcat, "신축부지 임시 단기 월세의 0.x% 왜곡 수익률이 노출되었습니다.");
  }
  if (
    c.posture === "value_add" &&
    /용적률/.test(dc.rawWildMemo) &&
    /(?:단기\s*임시\s*임대|임시\s*월세|월\s*임대료\s*[\d,]+만원대)/.test(points.join(" "))
  ) {
    push("L0-DC-06", "card4.points", "P0", points.join(" / "), "신축부지(value_add) 장점 3줄에 0.x% 저수익 역산을 유발하는 단기 임시 월세가 노출되었습니다.");
  }
  if (/NaN|Infinity/.test(publicConcat)) {
    push("L0-DC-06", "card4", "P0", publicConcat, "공실/결측 매물 계산에 NaN 또는 Infinity가 노출되었습니다.");
  }
  if (/공실/.test(dc.rawWildMemo) && !/공실\s*없/.test(dc.rawWildMemo) && /전\s*층\s*만실|전층\s*만실/.test(publicConcat)) {
    push("L0-DC-06", "card4", "P0", publicConcat, "공실 포함 매물에 '전 층 만실' 허위 표기가 포함되었습니다.");
  }
  if (/자주식/.test(publicConcat) && !/자주식/.test(dc.rawWildMemo)) {
    push("L0-DC-06", "card4", "P0", publicConcat, "원문 메모에 없는 '자주식' 주차가 창작되었습니다.");
  }

  // L0-DC-07: Number grounding (P1 signal against memo + parsed baseline + banded rent/price equivalents)
  const bandedHints: string[] = [];
  for (const m of dc.rawWildMemo.matchAll(/월(?:세|임대료)?\s*([\d,]+)\s*만/g)) {
    const val = parseInt(m[1].replace(/,/g, ""), 10);
    if (Number.isFinite(val) && val >= 100) {
      const fl = Math.floor(val / 100) * 100;
      bandedHints.push(String(fl), fl.toLocaleString("ko-KR"));
    }
  }
  const factCtx = [
    dc.rawWildMemo,
    dc.parsedBaselineCard4.area,
    dc.parsedBaselineCard4.priceBand,
    ...dc.parsedBaselineCard4.points,
    c.area,
    c.priceBand,
    ...bandedHints,
    "1990년대 2000년대 2010년대 2020년대 1층 2층 3층 4층 5층 10대 이상 20대 이상 30대 이상",
  ].join(" ");
  const ungrounded = findUngroundedNumbers([headline, ...points].join(" "), factCtx);
  if (ungrounded.length > 0) {
    push("L0-DC-07", "card4", "P1", ungrounded.join(", "), `원문 메모 근거 밖 숫자(${ungrounded.join(", ")})가 포함되었습니다.`);
  }

  return violations;
}

/**
 * 전체 Live Dataset (v1 또는 v2) 에 대해 L0 결정론적 린터를 실행한다.
 */
export function lintLiveDatasetV2(dataset: Live14CaseShowcaseDataset): L0LintResult {
  const dealMap = new Map(dataset.dealCardCases.map((d) => [d.id, d]));
  const violations: L0Violation[] = [];

  for (const dc of dataset.dealCardCases) {
    violations.push(...lintDealCardRecordV2(dc));
  }
  for (const nl of dataset.newsletterCases) {
    violations.push(...lintNewsletterRecordV2(nl, dealMap));
  }

  const p0Count = violations.filter((v) => v.severity === "P0").length;
  const p1Count = violations.filter((v) => v.severity === "P1").length;
  return {
    passed: p0Count === 0,
    p0Count,
    p1Count,
    violations,
  };
}

/**
 * L3 Smart Frontier Council 샘플러 (최대 12건):
 * - 뉴스레터 전수(최대 6건) + 고위험/경계/DOM·L0 이슈 우선순위 딜카드 6건(총 <= 12건) 선별.
 */
export function selectSmartCouncilSubset(
  dataset: Live14CaseShowcaseDataset,
  opts?: {
    maxCases?: number;
    domFindingsByCase?: Record<string, number>;
  },
): {
  selectedNewsletterIds: string[];
  selectedDealCardIds: string[];
  selectedAllIds: string[];
  selectionReasons: Record<string, string>;
} {
  const maxCases = Math.min(12, Math.max(1, opts?.maxCases ?? 12));
  const lint = lintLiveDatasetV2(dataset);
  const l0ByCase: Record<string, number> = {};
  for (const v of lint.violations) {
    l0ByCase[v.caseId] = (l0ByCase[v.caseId] ?? 0) + (v.severity === "P0" ? 10 : 1);
  }
  const domByCase = opts?.domFindingsByCase ?? {};

  const selectedNewsletterIds = dataset.newsletterCases.slice(0, maxCases).map((n) => n.id);
  const remainingSlots = Math.max(0, maxCases - selectedNewsletterIds.length);

  const scoredDeals = dataset.dealCardCases.map((dc, idx) => {
    const l0Score = l0ByCase[dc.id] ?? 0;
    const domScore = (domByCase[dc.id] ?? 0) * 5;
    const oracleFails = dc.oracles.filter((o) => !o.passed).length * 20;
    // Edge posture complexity bias: dev/vacancy/missing/trophy get priority over vanilla cards
    const isEdgePosture = /공실|용적률|추후확인|미확인|명도|여의도|도심/.test(dc.rawWildMemo) ? 3 : 1;
    const riskScore = oracleFails + l0Score + domScore + isEdgePosture;
    const reasonParts: string[] = [];
    if (oracleFails > 0) reasonParts.push("오라클 실패");
    if (l0Score > 0) reasonParts.push(`L0=${l0Score}`);
    if (domScore > 0) reasonParts.push(`DOM=${domByCase[dc.id]}`);
    if (reasonParts.length === 0) {
      reasonParts.push(isEdgePosture > 1 ? "경계/복합 포스처 우선 샘플" : `대표 기본 샘플(#${idx + 1})`);
    }
    return { id: dc.id, riskScore, idx, reason: reasonParts.join(" · ") };
  });

  scoredDeals.sort((a, b) => b.riskScore - a.riskScore || a.idx - b.idx);
  const pickedDeals = scoredDeals.slice(0, remainingSlots);
  const selectedDealCardIds = pickedDeals.map((d) => d.id);
  const selectedAllIds = [...selectedNewsletterIds, ...selectedDealCardIds];

  const selectionReasons: Record<string, string> = {};
  for (const nl of dataset.newsletterCases) {
    if (selectedNewsletterIds.includes(nl.id)) {
      selectionReasons[nl.id] =
        nl.defaultFontScale === "xlarge" ? "21px 큰글씨 + 월간 차트 2선" : `편집/팩트/브릿지 (${nl.cadence})`;
    }
  }
  for (const d of pickedDeals) {
    selectionReasons[d.id] = d.reason;
  }

  return {
    selectedNewsletterIds,
    selectedDealCardIds,
    selectedAllIds,
    selectionReasons,
  };
}
