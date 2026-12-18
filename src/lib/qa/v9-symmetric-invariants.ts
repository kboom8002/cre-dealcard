/**
 * @file src/lib/qa/v9-symmetric-invariants.ts
 * @description CRE DealCard v9 — ChatGPT 15대 범용 대칭 불변식(INV-01~INV-15) + Claude 편집 상한/리듬 +
 *   Gemini 21px 토큰 폭 검증 통합 엔진.
 *
 * 원칙:
 *  - 모든 위반은 정확한 `slotId` (`headline`, `briefing[0..2]`, `issues[i].title|factLine|actionLine`,
 *    `deals[i].comment`)에 바인딩되어 Slot-Freeze 핀포인트 수선기가 해당 슬롯만 외과 수술적으로 고치게 한다.
 *  - S0 = 자동 발행/발송 차단 (팩트·귀속·금리차원·세법·포스처·블라인드)
 *  - S1 = 필수 슬롯 수선 (주술비호응·무주어비문·역할/관점 이탈·비교차원·비논리접합)
 *  - S2 = 품질 고도화 (수치 3회+ 반복·종결 중복·어간 상한·21px 장문복합어·길이)
 */

import {
  V9_ACTION_ENDINGS,
  V9_EDITION_STEM_CAPS,
  V9_LEXICON_REPLACEMENTS,
  type V9AudienceRole,
  type V9Cadence,
  type V9ToneStance,
} from "@/ai/prompts/v9/editorial-matrix";
import {
  measureVisualChars,
  TENANT_HINT_FORBIDDEN_RE,
  V9_VISUAL_BUDGET,
} from "@/domain/magazine/visual-budget-v9";
import { parseMarketBriefingBullets } from "@/domain/magazine/issue-clustering";
import type { AxiosUnitIssue } from "@/domain/magazine/types";

export type InvariantSeverity = "S0" | "S1" | "S2";

export type InvariantId =
  | "INV-01"
  | "INV-02"
  | "INV-03"
  | "INV-04"
  | "INV-05"
  | "INV-06"
  | "INV-07"
  | "INV-08"
  | "INV-09"
  | "INV-10"
  | "INV-11"
  | "INV-12"
  | "INV-13"
  | "INV-14"
  | "INV-15"
  | "INV-16"
  | "INV-17"
  | "INV-REG-01";

export interface SymmetricInvariantViolation {
  slotId: string;
  invariantId: InvariantId;
  severity: InvariantSeverity;
  exactQuote: string;
  message: string;
  fixInstruction: string;
}

export interface V9EditionSnapshot {
  cadence: V9Cadence;
  audienceRole: V9AudienceRole;
  toneStance: V9ToneStance;
  isXlarge?: boolean;
  isLowSampleMonthlyTx?: boolean;
  hasFreshDailyLead?: boolean;
  preferredRegions?: readonly string[];
  headline: string;
  briefingBody: string;
  unitIssues: readonly AxiosUnitIssue[];
  groundingContext: string;
  selectedDeals?: ReadonlyArray<{
    id: string;
    title?: string;
    memo?: string;
    occupancy?: string;
    region?: string;
  }>;
  dealComments?: Record<string, string>;
}

function splitTwoSentences(brief: string): { factLine: string; actionLine: string } {
  const sents = String(brief ?? "")
    .split(/(?<=[.!?])\s+/)
    .map((s) => s.trim())
    .filter(Boolean);
  return {
    factLine: sents[0] ?? "",
    actionLine: sents.slice(1).join(" "),
  };
}

/**
 * v9 15대 범용 대칭 불변식 검증기 (결정론적 · 슬롯 귀속).
 */
export function checkV9SymmetricInvariants(
  edition: V9EditionSnapshot,
): SymmetricInvariantViolation[] {
  const violations: SymmetricInvariantViolation[] = [];
  const push = (v: SymmetricInvariantViolation) => {
    // 동일 슬롯·규칙·인용 중복 제거
    const exists = violations.some(
      (x) =>
        x.slotId === v.slotId &&
        x.invariantId === v.invariantId &&
        x.exactQuote === v.exactQuote,
    );
    if (!exists) violations.push(v);
  };

  const bullets = parseMarketBriefingBullets(edition.briefingBody).items;
  const ctx = edition.groundingContext || "";
  const isXlarge = Boolean(edition.isXlarge);

  const slots: Array<{ slotId: string; text: string; kind: "headline" | "briefing" | "title" | "factLine" | "actionLine" }> = [
    { slotId: "headline", text: edition.headline, kind: "headline" },
    ...bullets.map((b, i) => ({ slotId: `briefing[${i}]`, text: b, kind: "briefing" as const })),
  ];

  edition.unitIssues.forEach((u, idx) => {
    const { factLine, actionLine } = splitTwoSentences(u.brief);
    slots.push({ slotId: `issues[${idx}].title`, text: u.title, kind: "title" });
    slots.push({ slotId: `issues[${idx}].factLine`, text: factLine, kind: "factLine" });
    if (actionLine) {
      slots.push({ slotId: `issues[${idx}].actionLine`, text: actionLine, kind: "actionLine" });
    }
  });

  const allSlotsText = slots.map((x) => x.text).join("\n");
  const regionStr = (edition.preferredRegions ?? []).join(" ");
  const isNonSeoulOnly =
    /(?:분당|판교|성남|수원|용인|인천|부산|대구)/.test(regionStr) &&
    !/(?:서울|강남|서초|용산|성수|마포|강동|여의도|송파|종로|중구)/.test(regionStr);

  // ── 슬롯별 불변식 점검 ──
  for (const s of slots) {
    const t = s.text.trim();
    if (!t) continue;

    // INV-01 (S0): 기사 보도일(12월 14일 등) → OECD 공식 발표일 오기 차단
    const oecdDateHall = t.match(/OECD(?:가|는)\s*(?:\d{1,2}월\s*\d{1,2}일)\s*발표|\d{1,2}월\s*\d{1,2}일\s*OECD\s*발표/);
    if (oecdDateHall) {
      push({
        slotId: s.slotId,
        invariantId: "INV-01",
        severity: "S0",
        exactQuote: oecdDateHall[0],
        message: "언론 기사 게재일(예: 12월 14일)을 통계 기관 OECD의 공식 발표일로 잘못 귀속했습니다.",
        fixInstruction: "'12월 14일 보도된 OECD 통계에서' 또는 'OECD 2024년 기준 집계에서'로 보도일과 기준연도를 구분하십시오.",
      });
    }
    // v10.2 Tier-A 포렌식 차단: 국고채 3년물 관측금리 ↔ 한은 최종 기준금리 전망치 혼동 차단
    const ktbTerminalConflation = t.match(/국고채[^.\n]{0,18}최종\s*금리/);
    if (ktbTerminalConflation) {
      push({
        slotId: s.slotId,
        invariantId: "INV-01",
        severity: "S0",
        exactQuote: ktbTerminalConflation[0],
        message: "국고채 시장 관측금리와 한국은행 최종 기준금리 전망치를 혼합해 '국고채 최종금리'라는 오류 개념을 만들었습니다.",
        fixInstruction: "한국은행 ECOS 공식 국고채·기업대출·기준금리 확정/잠정 사실로 교체하고 '국고채 최종금리' 표현을 제거하십시오.",
      });
    }
    // v10.2 Tier-A 포렌식 차단: 언론사를 시장 전망 주체('연합뉴스의 예상치' 등)로 오귀속 차단
    const mediaAsForecaster = t.match(
      /(?:연합뉴스|뉴시스|뉴스1|매일경제|한국경제|서울경제|아시아경제|머니투데이|이데일리|조선비즈|파이낸셜뉴스)의\s+(?:\d{1,2}월\s*)?(?:\d{1,2}일\s*)?[^.\n]{0,24}(?:예상치|전망치)/,
    );
    if (mediaAsForecaster) {
      push({
        slotId: s.slotId,
        invariantId: "INV-02",
        severity: "S0",
        exactQuote: mediaAsForecaster[0],
        message: "보도 매체를 시장 금리·지표 전망 주체('~의 예상치')로 오귀속했습니다.",
        fixInstruction: "공식 통계 기관(한국은행·한국부동산원·국회예산정책처·OECD) 사실 문장으로 교체하십시오.",
      });
    }
    // v10.2 Tier-A 포렌식 차단: 비교 분모·모의실험 맥락 없는 '충격 2배' 단정 차단
    const unanchoredShockMult = t.match(
      /(?:충격|부실|손실|위험)(?:이|을|은)?\s*(?:약\s*)?\d+(?:\.\d+)?\s*배(?:로|라고|입니다)/,
    );
    if (unanchoredShockMult && !/(?:대비|보다|축소액|원금|평균|모의실험)/.test(t)) {
      push({
        slotId: s.slotId,
        invariantId: "INV-04",
        severity: "S0",
        exactQuote: unanchoredShockMult[0],
        message: "비교 기준(분모)과 모의실험 가정 없이 '충격 N배'만 단독 단정했습니다.",
        fixInstruction: "비교 기준이 명확한 공식 금리·공실·실거래 사실 문장으로 교체하십시오.",
      });
    }
    // v10.2 압축 조사 탈락('예정처 개정세법') 및 하위·상위 집계 범위 전도('여의도 통건물 거래는 영등포 포함') 차단
    if (/(?:^|\s)예정처\s+개정세법/.test(t)) {
      push({
        slotId: s.slotId,
        invariantId: "INV-03",
        severity: "S0",
        exactQuote: "예정처 개정세법",
        message: "'예정처' 뒤에 주격 조사('는')가 빠져 비문이 됐습니다.",
        fixInstruction: "'예정처는 개정세법으로...' 또는 '국회예산정책처는 개정세법으로...'로 조사를 복원하십시오.",
      });
    }
    const scopeReversal = t.match(
      /여의도\s*통건물[^.\n]{0,16}영등포(?:구)?\s*포함|성수(?:동)?\s*통건물[^.\n]{0,16}성동(?:구)?\s*포함|판교\s*통건물[^.\n]{0,16}분당(?:구)?\s*포함/,
    );
    if (scopeReversal) {
      push({
        slotId: s.slotId,
        invariantId: "INV-02",
        severity: "S0",
        exactQuote: scopeReversal[0],
        message: "상위 자치구와 하위 권역의 포함 관계가 뒤집혔습니다.",
        fixInstruction: "'영등포구(여의도 포함) 통건물 10월 거래는 6건...'처럼 상위 집계 범위를 먼저 쓰십시오.",
      });
    }
    // v10.4 R-ONE 4.10% 표본구역 정밀화 ('판교 오피스 4.10%' -> '판교테크노밸리 오피스 공실 4.10%', '판교보다' -> '판교테크노밸리(4.10%)보다') 및 풍납동 심의 안건 분모 오류('전체 6건 중') 차단
    const pangyoOfficeOverbroad = t.match(/(?<!테크노밸리)판교(?:·?분당)?\s*오피스[^.\n]{0,16}4\.10%/);
    if (pangyoOfficeOverbroad && /판교테크노밸리/.test(ctx)) {
      push({
        slotId: s.slotId,
        invariantId: "INV-07",
        severity: "S0",
        exactQuote: pangyoOfficeOverbroad[0],
        message: "한국부동산원 R-ONE 4.10%는 판교 전역이 아닌 '판교테크노밸리' 오피스 공실률입니다.",
        fixInstruction: "'판교테크노밸리 오피스 공실 4.10% 양호'처럼 공식 표본 상권명 '판교테크노밸리'와 '공실'을 명시하십시오.",
      });
    }
    if (/판교보다/.test(t) && !/판교테크노밸리/.test(t) && /판교테크노밸리/.test(ctx)) {
      push({
        slotId: s.slotId,
        invariantId: "INV-07",
        severity: "S0",
        exactQuote: "판교보다",
        message: "'판교보다'에서 공식 R-ONE 표본 상권명('판교테크노밸리')과 비교 수치가 생략됐습니다.",
        fixInstruction: "'오피스 공실률은 판교테크노밸리 4.10%, 분당역세권 10.91%입니다.'처럼 공식 상권명과 양쪽 수치를 명시하십시오.",
      });
    }
    if (/(?:^|[\s,(])(?:전체|총)?\s*6건\s*(?:중|가운데)[^.\n]{0,28}풍납동/.test(t)) {
      push({
        slotId: s.slotId,
        invariantId: "INV-01",
        severity: "S0",
        exactQuote: "전체 6건 중 풍납동",
        message: "서울시 제21차 도시·건축공동위원회(12월 9일)는 전체 7건을 심의해 6건을 수정가결(1건 보류)했는데, 수정가결 건수(6건)를 전체 안건 분모로 오기했습니다.",
        fixInstruction: "'전체 7건 심의 중 풍납동 최고 33층 공동주택안 등 6건을 수정가결했습니다.' 또는 '풍납동 최고 33층 공동주택 계획안 등 6건을 수정가결했습니다.'로 정정하십시오.",
      });
    }
    const missingMedRetailScope = t.match(/(?:압구정|청담|잠실·?송파)\s*상가[^.\n]{0,14}(?:4\.87|26\.40|16\.05)%/);
    if (missingMedRetailScope && /중대형\s*상가/.test(ctx)) {
      push({
        slotId: s.slotId,
        invariantId: "INV-07",
        severity: "S1",
        exactQuote: missingMedRetailScope[0],
        message: "한국부동산원 R-ONE 중대형 상가 공실률에서 '중대형' 모집단 한정어가 빠져 소규모·집합상가와 구분되지 않습니다.",
        fixInstruction: "'압구정 중대형 상가 공실 4.87% 양호', '잠실·송파 중대형 상가 공실 16.05% 고공실'처럼 '중대형 상가'를 명시하십시오.",
      });
    }
    if (
      s.kind === "factLine" &&
      ((/분당역세권\s*공실(?:률)?은\s*0\.60%/.test(t) && !/중대형\s*상가[^.\n]{0,18}0\.60%/.test(t)) ||
        (/잠실·?송파\s*16\.05%/.test(t) && !/중대형\s*상가\s*공실(?:률)?[^.\n]{0,18}16\.05%/.test(t)))
    ) {
      push({
        slotId: s.slotId,
        invariantId: "INV-07",
        severity: "S1",
        exactQuote: t.slice(0, 44),
        message: "첫 절의 공실 수치 앞에 자산유형·지표명('중대형 상가 공실률')이 생략됐습니다.",
        fixInstruction: "'2026년 3분기 중대형 상가 공실률은 분당역세권 0.60%, 경기 평균 11.97%입니다.'처럼 첫 절 앞에 '중대형 상가 공실률은'을 명시하십시오.",
      });
    }
    if (s.kind === "factLine" && /국고채[^.\n]{0,18}3\.68%/.test(t) && /월평균/.test(ctx) && !/월평균/.test(t)) {
      push({
        slotId: s.slotId,
        invariantId: "INV-07",
        severity: "S1",
        exactQuote: t.slice(0, 44),
        message: "한국은행 ECOS 월별 국고채 3년물(연 3.68%) 서술에 '월평균' 기준이 생략됐습니다.",
        fixInstruction: "'한국은행 집계 2026년 11월 국고채 3년물 월평균 금리는 연 3.68%(전월비 -0.18%p)입니다.'로 '월평균'을 명시하십시오.",
      });
    }
    if (/[가-힣]+·[가-힣]+\s+[^.\n]{2,18}은\s+\d+\.\d+%·\d+\.\d+%/.test(t)) {
      push({
        slotId: s.slotId,
        invariantId: "INV-15",
        severity: "S1",
        exactQuote: t.slice(0, 44),
        message: "두 지역과 두 수치를 가운뎃점으로만 짝지어('A·B 공실은 X%·Y%') 가독성이 떨어집니다.",
        fixInstruction: "'당산역 7.92%, 영등포역 17.45%입니다.'처럼 지역마다 수치를 바로 옆에 붙이십시오.",
      });
    }
    // v10.2 / v10.3 R-ONE 0.60% 표본구역 정밀화 ('분당 상가 0.60%'·'분당·판교 중대형 상가 0.60%' -> '분당역세권 중대형 상가 0.60%')
    const bbdRetailOverbroad = t.match(/분당(?!역세권)(?:·?판교)?\s*(?:중대형\s*)?상가[^.\n]{0,16}0\.60%/);
    if (bbdRetailOverbroad) {
      push({
        slotId: s.slotId,
        invariantId: "INV-07",
        severity: "S0",
        exactQuote: bbdRetailOverbroad[0],
        message: "한국부동산원 R-ONE 0.60%는 분당이나 분당·판교 전체가 아닌 '분당역세권' 중대형 상가 공실률입니다.",
        fixInstruction: "'분당역세권 중대형 상가 0.60%' (또는 표지 예산 시 '분당역세권 상가 공실 0.60%')로 정확한 표본 상권명을 쓰십시오.",
      });
    }
    if (
      s.kind === "briefing" &&
      /상속·?증여세[^.\n]{0,24}2\.4%/.test(t) &&
      (!/OECD/i.test(t) || !/1위/.test(t))
    ) {
      push({
        slotId: s.slotId,
        invariantId: "INV-07",
        severity: "S1",
        exactQuote: t.slice(0, 40),
        message: "상속·증여세 비중(2.4%) 브리핑에 핵심 비교 맥락('OECD 38개국 중 1위')이 누락됐습니다.",
        fixInstruction: "'2024년 한국 상속·증여세 비중은 2.4%로 OECD 38개국 중 1위입니다.'처럼 'OECD 38개국 중 1위'를 함께 명시하십시오.",
      });
    }
    if (
      s.kind === "briefing" &&
      edition.cadence !== "monthly" &&
      !/10월\s*잠정/.test(t) &&
      /통건물[^.\n]{0,28}잠정\s*\d+건/.test(t) &&
      !/45일|\d{1,2}\/\d{1,2}~/.test(t)
    ) {
      push({
        slotId: s.slotId,
        invariantId: "INV-08",
        severity: "S1",
        exactQuote: t.slice(0, 42),
        message: "브리핑의 통건물 잠정 거래건수에 조회 기간('최근 45일')이 빠져 수치의 의미를 판단할 수 없습니다.",
        fixInstruction: "'최근 45일 성동구 5억 이상 통건물 계약은 자체 집계 잠정 5건입니다.'처럼 조회 기간('최근 45일')을 명시하십시오.",
      });
    }
    // INV-03 (S0): 높임 주어 '대표님께서는/건물주께서는/독자께서는/소유주께서는' + 비높임/무주어 서술어 불호응 차단
    const honorificMismatch = t.match(
      /(?:대표님|건물주|독자|소유주)(?:은|께서는|에게는)\s+(?:(?!\.\s)[^\n]){4,84}(?:일이\s*먼저입니다|편이\s*(?:안전|정확)합니다|수월해집니다|쉬워집니다|때입니다)/,
    );
    if (honorificMismatch) {
      push({
        slotId: s.slotId,
        invariantId: "INV-03",
        severity: "S0",
        exactQuote: honorificMismatch[0].slice(0, 44),
        message: "높임 주어('대표님께서는/건물주께서는/독자께서는/소유주께서는')와 비높임·무주어 서술어('일이 먼저입니다/편이 안전합니다/수월해집니다')가 호응하지 않습니다.",
        fixInstruction: "문두 호칭('대표님에게는/건물주께서는' 등)을 빼고 간결한 어조로 다시 쓰십시오.",
      });
    }
    // INV-01 (S0): 연준 목표범위 4.00~4.25% 단일화 / 금리 '연' 누락 / 미근거 소수점 백분율·조단위 금액 창작 차단
    if (ctx.length > 40) {
      const pctTokens = t.match(/\d+\.\d+%/g) ?? [];
      for (const pct of new Set(pctTokens)) {
        if (!ctx.includes(pct)) {
          const idxPct = t.indexOf(pct);
          const nextChar = t[idxPct + pct.length] ?? "";
          if (nextChar === "p" || nextChar === "포") continue;
          push({
            slotId: s.slotId,
            invariantId: "INV-01",
            severity: "S0",
            exactQuote: pct,
            message: `원천 근거에 없는 미검증 수치('${pct}')를 출력했습니다.`,
            fixInstruction:
              s.kind === "briefing" && edition.cadence === "monthly" && /공실/.test(edition.headline)
                ? `허용 Fact에 명시된 실제 원천 공실 수치로 교체하고 '공실' 단어를 유지하십시오('${pct}' 삭제).`
                : `허용 Fact에 명시된 정확한 원천 수치만 사용하십시오('${pct}' 삭제 후 실제 원천 수치로 교체).`,
          });
        }
      }
      const ctxCompact = ctx.replace(/[\s,]/g, "");
      const joTokens = t.match(/\d+(?:\.\d+)?조(?:\s*\d[\d,]*억)?/g) ?? [];
      for (const jo of new Set(joTokens)) {
        const joCompact = jo.replace(/[\s,]/g, "");
        // 단위 별칭: '15.9조'는 원천의 '15조 9,000억(원)'·'15조9천억'과 같은 금액이다(소수 조 단위 → 조+억 단위).
        const decimalJo = joCompact.match(/^(\d+)\.(\d{1,4})조$/);
        const aliasCompacts = decimalJo
          ? [
              `${decimalJo[1]}조${decimalJo[2].padEnd(4, "0").replace(/^0+(?=\d)/, "")}억`,
              ...(decimalJo[2].length === 1 ? [`${decimalJo[1]}조${decimalJo[2]}천억`] : []),
            ]
          : [];
        if (!ctxCompact.includes(joCompact) && !aliasCompacts.some((a) => ctxCompact.includes(a))) {
          push({
            slotId: s.slotId,
            invariantId: "INV-01",
            severity: "S0",
            exactQuote: jo,
            message: `원천 근거에 없는 미검증 금액('${jo}')을 사전지식으로 보완·창작했습니다.`,
            fixInstruction: `허용 Fact에 명시된 수치만 사용하고 원문에 없는 금액('${jo}')은 삭제하십시오.`,
          });
        }
      }
      // G0 리허설(GR-01-F2) 면역: '4,152만 원'·'1억 5,975만 원' 같은 만원·억원 금액도 근거에 같은 값이 있어야 한다.
      const manTokens = t.match(/(?<![\d,.])\d+억\s*\d[\d,]*만\s*원?|(?<![\d,.억]\s?)\d{1,3}(?:,\d{3})+만\s*원?|(?<![\d,.억]\s?)\d{4,}만\s*원?/g) ?? [];
      for (const man of new Set(manTokens)) {
        const manCompact = man.replace(/[\s,]/g, "").replace(/원$/, "");
        if (!ctxCompact.includes(manCompact)) {
          push({
            slotId: s.slotId,
            invariantId: "INV-01",
            severity: "S0",
            exactQuote: man,
            message: `원천 근거에 없는 미검증 금액('${man.trim()}')을 출력했습니다.`,
            fixInstruction: `허용 Fact에 명시된 금액만 사용하고 원문에 없는 금액('${man.trim()}')은 삭제하십시오.`,
          });
        }
      }
      // G0 리허설(GR-03-F2) 면역: 원천의 복합 금액('1억5975만원')을 '1억 원, 5975만 원'처럼 두 금액으로 쪼개지 않는다.
      const splitCurrency = t.match(/(\d+)억\s*원\s*[,·]\s*(\d[\d,]*)만\s*원/);
      if (splitCurrency && ctxCompact.includes(`${splitCurrency[1]}억${splitCurrency[2].replace(/,/g, "")}만`)) {
        push({
          slotId: s.slotId,
          invariantId: "INV-01",
          severity: "S0",
          exactQuote: splitCurrency[0],
          message: "원천의 단일 복합 금액을 두 개의 금액으로 쪼개 의미를 바꿨습니다.",
          fixInstruction: `'${splitCurrency[1]}억 ${splitCurrency[2]}만 원'처럼 하나의 금액으로 쓰십시오.`,
        });
      }
    }
    if (/4\.0(?:0)?\s*[~-]\s*4\.25%/.test(ctx)) {
      const mFed = t.match(/(?:연준|미국|미)\s*(?:기준)?금리(?:(?!\.\s)[^\n]){0,20}(?:연\s*)?4\.25%(?![~-])/);
      if (mFed && !/4\.0(?:0)?\s*[~-]\s*4\.25%/.test(t)) {
        push({
          slotId: s.slotId,
          invariantId: "INV-01",
          severity: "S0",
          exactQuote: mFed[0],
          message: "연준 기준금리 목표범위(연 4.00~4.25%)를 단일 상단값(4.25%)으로 절단했습니다.",
          fixInstruction: "반드시 범위 그대로 '연 4.00~4.25%'로 복원하십시오.",
        });
      }
    }
    if (s.kind !== "headline" && s.kind !== "title") {
      const bareRate = t.match(/(?:기업대출금리|기준금리|국고채\s*\d+년물)(?:\(잠정\))?[은는이가]?\s*(\d+\.\d+%)(?!p|포인트)/);
      if (bareRate && !new RegExp(`연\\s*${bareRate[1].replace(".", "\\.")}`).test(t)) {
        push({
          slotId: s.slotId,
          invariantId: "INV-01",
          severity: "S1",
          exactQuote: bareRate[0],
          message: `금리 표기(${bareRate[1]})에 '연' 단위가 누락되었습니다.`,
          fixInstruction: `'${bareRate[1]}' 앞에 '연 '을 붙여 '연 ${bareRate[1]}'로 통일하십시오.`,
        });
      }
    }

    // INV-02 (S0): 복수 사업 합계(1,572억) 풍납동 단독 귀속 차단 / 개정세법 전체→주택세제 단독 차단
    if (/풍납동/.test(t) && /1,?572억/.test(t) && !/(?:신사역|강남구청역|3개\s*사업|세\s*사업|세\s*곳)/.test(t)) {
      push({
        slotId: s.slotId,
        invariantId: "INV-02",
        severity: "S0",
        exactQuote: t.slice(0, 48),
        message: "신사역·강남구청역 등 3개 사업 현금 공공기여 합계(약 1,572억 원)를 풍납동 단독 몫처럼 귀속했습니다.",
        fixInstruction:
          "풍납동 33층 계획 문장에서 1,572억 원을 분리하거나, '신사역 두 곳·강남구청역 한 곳 등 3개 사업 합계 약 1,572억 원'으로 정확한 귀속 범위를 명시하십시오.",
      });
    }
    if (/주택\s*세제\s*개편(?:만)?으로[^.\n]{0,16}11조/.test(t) || /주택\s*세제[^.\n]{0,12}11조\s*7,?427억/.test(t)) {
      push({
        slotId: s.slotId,
        invariantId: "INV-02",
        severity: "S0",
        exactQuote: t.slice(0, 48),
        message: "개정세법 전체 5년 순증(11조 7,427억 원)을 주택 세제 단독 효과로 축소 왜곡했습니다.",
        fixInstruction: "'개정세법 전체의 영향으로 2027~2031년 세수가 11조 7,427억 원 순증'으로 전체 범위를 명시하십시오.",
      });
    }
    const molitAgencyMisattr = t.match(
      /국토(?:교통)?부\s*(?:집계로|자료\s*집계상)(?=\s|$)|국토(?:교통)?부\s*(?:집계상|자료상)[^.\n]{0,32}(?:최근\s*\d+일|45일|잠정\s*\d+건)/,
    );
    if (molitAgencyMisattr) {
      push({
        slotId: s.slotId,
        invariantId: "INV-02",
        severity: "S0",
        exactQuote: molitAgencyMisattr[0],
        message: "국토교통부 실거래 공개자료를 당사가 자체 집계한 수치인데 국토부 공식 집계 발표처럼 오표기했습니다.",
        fixInstruction: "반드시 '국토부 공개자료 자체 집계 기준' 또는 '국토부 실거래 공개자료 기준'으로 고치십시오.",
      });
    }

    // INV-03 (S0/S1): 행위자 오류(서울시가 짓는다) · 주술 비호응(한국은행은 ... 따져야) · 무주어 나열 · 조사 누락('한국부동산원 3분기 강남권...')
    const missingAgencyParticle = t.match(
      /한국부동산원\s+(?:(?:20)?\d\d년\s*)?[1-4]분기\s+(?!조사|집계|발표|임대동향|통계)[가-힣]/,
    );
    if (missingAgencyParticle) {
      push({
        slotId: s.slotId,
        invariantId: "INV-03",
        severity: "S0",
        exactQuote: missingAgencyParticle[0],
        message: "기관명과 분기 사이에 조사가 빠져 압축 비문이 됐습니다.",
        fixInstruction: "'한국부동산원 조사에서 2026년 3분기 ...' 또는 '한국부동산원의 2026년 3분기 ...'로 조사를 복원하십시오.",
      });
    }
    const agencyRecorded = t.match(/한국부동산원[은이]\s+[^.\n]{0,48}기록했/);
    if (agencyRecorded) {
      push({
        slotId: s.slotId,
        invariantId: "INV-03",
        severity: "S0",
        exactQuote: agencyRecorded[0],
        message: "통계 조사 기관('한국부동산원')이 공실률을 '기록했다'고 서술해 주어와 서술어가 어긋났습니다.",
        fixInstruction: "'한국부동산원 조사에서 2026년 3분기 오피스 공실률은 분당·판교 4.10%, 분당역세권 10.91%였습니다.'처럼 기관과 지표를 분리하십시오.",
      });
    }
    if (/(?:한국부동산원\s+한국부동산원|한국은행\s+한국은행)/.test(t)) {
      push({
        slotId: s.slotId,
        invariantId: "INV-15",
        severity: "S0",
        exactQuote: t.slice(0, 32),
        message: "기관명이 두 번 중복 노출됐습니다.",
        fixInstruction: "중복된 기관명을 1회로 정리하십시오.",
      });
    }
    if (/잔금\s*전\s*확정일|평당가를\s*못\s*내/.test(t)) {
      const mColloq = t.match(/잔금\s*전\s*확정일|평당가를\s*못\s*내/);
      push({
        slotId: s.slotId,
        invariantId: "INV-15",
        severity: "S1",
        exactQuote: mColloq?.[0] ?? t.slice(0, 32),
        message: "어색한 축약('잔금 전 확정일') 또는 구어체('평당가를 못 내')가 쓰였습니다.",
        fixInstruction: "'잔금 전 금리 확정 시점' 또는 '평당가 표본이 부족해'처럼 격식체 현업 어휘로 고치십시오.",
      });
    }
    const seoulBuild = t.match(/서울시[는가가]?\s*(?:(?!\.\s)[^\n]){0,24}(?:아파트를|건물을|공동주택을)\s*짓/);
    if (seoulBuild) {
      push({
        slotId: s.slotId,
        invariantId: "INV-03",
        severity: "S0",
        exactQuote: seoulBuild[0],
        message: "심의·수정가결 주체인 서울시를 아파트 직접 시공 주체('짓고/짓는다')로 왜곡했습니다.",
        fixInstruction: "'서울시 도시·건축공동위원회가 풍납동 33층 공동주택 계획을 수정가결했습니다'로 심의 주체와 행위를 정확히 쓰십시오.",
      });
    }
    const bokSubjectMismatch = t.match(
      /한국은행[은이]\s*(?:(?!\.\s)[^\n]){0,56}(?:따져야|계산해야|점검해야|확인해야|살펴야|보셔야|권합니다|바랍니다)/,
    );
    if (bokSubjectMismatch) {
      push({
        slotId: s.slotId,
        invariantId: "INV-03",
        severity: "S1",
        exactQuote: bokSubjectMismatch[0],
        message: "문장 주어가 '한국은행'인데 서술어가 독자 자문('따져야 합니다' 등)으로 끝나 주술이 호응하지 않습니다.",
        fixInstruction:
          "사실 문장('한국은행은 11월 기준금리를 0.25%p 올려 연 3.25%로 정했습니다.')과 독자 자문 문장을 완전히 분리하십시오.",
      });
    }
    if (s.kind === "factLine" || s.kind === "briefing") {
      if (/^(?:약\s*)?\d[\d,.]*(?:조|억|만|%)\s*(?:(?!\.\s)[^\n]){0,24},\s*(?:(?!\.\s)[^\n]){0,38}(?:추계|전망|집계)입니다\.?$/.test(t)) {
        push({
          slotId: s.slotId,
          invariantId: "INV-03",
          severity: "S1",
          exactQuote: t.slice(0, 42),
          message: "기관 주어와 서술어 없이 명사·수치만 나열된 압축 비문입니다.",
          fixInstruction: "반드시 '[기관명]은 [대상·기간]을 [수치]로 추계했습니다.' 형태의 완결문으로 고치십시오.",
        });
      }
    }

    // INV-04 (S0): 금리 수준(연 %) vs 변동폭(%p) 문법 혼동 ('인상분(연 3.25%)' 등) + 0.75%p 누적기간 탈락
    const levelAsDelta = t.match(
      /(?:인상분|인상폭|인하분|인하폭|변동폭|격차)\s*\(\s*연\s*\d+\.\d+%\s*\)|기준금리\s*연?\s*3\.25%\s*(?:인상분|인상폭|인상\b)/,
    );
    if (levelAsDelta) {
      push({
        slotId: s.slotId,
        invariantId: "INV-04",
        severity: "S0",
        exactQuote: levelAsDelta[0],
        message: "금리 수준(연 3.25%)을 금리 변동폭('인상분/인상폭', 실제 0.25%p)으로 혼동했습니다.",
        fixInstruction:
          "절대 '인상분(연 3.25%)'을 쓰지 말고, '11월 기준금리 0.25%p 인상(연 3.00%→3.25%) 반영 전' 또는 '11월 기준금리 인상 전'으로 고치십시오.",
      });
    }
    if (/0\.75%p|0\.75%포인트/.test(t) && !/(?:7월|넉\s*달|세\s*차례|3차례|누적|합계)/.test(t)) {
      push({
        slotId: s.slotId,
        invariantId: "INV-04",
        severity: "S0",
        exactQuote: t.slice(0, 42),
        message: "기준금리 0.75%p를 7~11월 세 차례 누적 인상 기간·횟수 없이 단발 인상처럼 표기했습니다.",
        fixInstruction: "'7~11월 세 차례 누적 0.75%p 올라 연 3.25%가 됐다'처럼 시작월과 누적 횟수를 반드시 병기하십시오.",
      });
    }
    if (/연속\s*인상/.test(t) && /기준금리|금리|한국은행/.test(t)) {
      push({
        slotId: s.slotId,
        invariantId: "INV-04",
        severity: "S0",
        exactQuote: "연속 인상",
        message: "2026년 10월 동결을 사이에 둔 7·8·11월 세 차례 인상을 '연속 인상'으로 왜곡했습니다.",
        fixInstruction: "'연속 인상'을 삭제하고 '세 차례 누적 인상' 또는 '누적 0.75%p 인상'으로 수정하십시오.",
      });
    }

    if (/1\.55%p|1\.55%포인트/.test(t) && !/(?:동월|당시|10월\s*기준금리|3\.00%)/.test(t)) {
      push({
        slotId: s.slotId,
        invariantId: "INV-04",
        severity: "S0",
        exactQuote: t.slice(0, 44),
        message: "1.55%p 금리 격차는 10월 기준금리(연 3.00%) 대비 수치인데 비교 기준 시점('동월/당시 기준금리(연 3.00%)')이 빠져 11월 3.25%와 충돌합니다.",
        fixInstruction: "'10월 신규 기업대출금리(잠정)는 연 4.55%로, 당시 기준금리(연 3.00%)보다 1.55%p 높았습니다.'로 비교 기준을 명시하십시오.",
      });
    }

    // INV-05 (S0): 10월 대출금리(4.55%) vs 11월 기준금리(3.25%) 시점 혼용 (+1.30%p)
    if (/4\.55%/.test(t) && /1\.30%p|1\.3%p/.test(t)) {
      push({
        slotId: s.slotId,
        invariantId: "INV-05",
        severity: "S0",
        exactQuote: t.slice(0, 42),
        message: "10월 기업대출금리(4.55%)에서 11월 기준금리(3.25%)를 차감한 시점 불일치 격차(1.30%p)입니다.",
        fixInstruction: "10월 말 기준금리(연 3.00%)와 비교한 '+1.55%p'를 쓰고 11월 26일 인상은 반영 전임을 명시하십시오.",
      });
    }

    // INV-06 (S0): 세수 순증 오독 ('이 가운데 종부세 10.5조' / 미근거 '기타 세목' / 주요 세목 분리 누락)
    const badTaxPart = t.match(/이\s*가운데\s*종부세[^.\n]{0,16}10\.5조|기타\s*세목/);
    if (badTaxPart) {
      push({
        slotId: s.slotId,
        invariantId: "INV-06",
        severity: "S0",
        exactQuote: badTaxPart[0],
        message: "상계된 순증 합계(11.7조)와 개별 세목(+10.5조/-6조)을 구성비로 오독하거나 원문에 없는 '기타 세목'을 창작했습니다.",
        fixInstruction: "'주요 세목 중 종부세는 약 10.5조 원 늘고 소득·법인세는 약 6조 원 줄어든다'로 분리 서술하십시오.",
      });
    }
    if (
      /11조\s*7,?427억\s*원/.test(t) &&
      !/11조\s*7,?427억\s*원(?:\s*(?:이|가|을|로))?\s*(?:순증|늘|증가)/.test(t) &&
      !/(?:순증|늘|증가)[^.\n]{0,18}11조\s*7,?427억\s*원/.test(t)
    ) {
      push({
        slotId: s.slotId,
        invariantId: "INV-06",
        severity: "S0",
        exactQuote: t.slice(0, 44),
        message: "개정세법 5년 '11조 7,427억 원' 뒤에 '순증' 또는 '늘고'가 빠져 총 세수 규모로 오독됩니다.",
        fixInstruction: "'개정세법으로 2027~2031년 세수가 11조 7,427억 원 순증하고, 이 가운데 종부세가 약 10.5조 원 증가할 것으로 추계했습니다.'처럼 '순증'을 반드시 명시하십시오.",
      });
    }
    if (/총\s*세수\s*11조\s*7,?427억/.test(t)) {
      push({
        slotId: s.slotId,
        invariantId: "INV-06",
        severity: "S0",
        exactQuote: "총세수 11조 7,427억",
        message: "'총세수'와 '순증'이 한 문장 안에서 모순됩니다(개정세법 전체 세수 증가분).",
        fixInstruction: "'국회예산정책처는 개정세법 전체 세수가 5년간 11조 7,427억 원 순증하고 종부세는 약 10.5조 원 증가할 것으로 추계했습니다.'로 고치십시오.",
      });
    }
    if (s.kind === "factLine" && /11조\s*7,?427억/.test(t) && /10\.5조/.test(ctx) && !/10\.5조/.test(t)) {
      push({
        slotId: s.slotId,
        invariantId: "INV-06",
        severity: "S0",
        exactQuote: t.slice(0, 44),
        message: "개정세법 세수 순증 추계(11조 7,427억 원) 첫 문장에 주요 세목 증감(종부세 약 10.5조 원 증가)이 누락됐습니다.",
        fixInstruction:
          "'국회예산정책처는 2027~2031년 개정세법 전체로 세수가 11조 7,427억 원 순증하고 종부세는 10.5조 원 늘 것으로 추계했습니다.'처럼 완결 복문으로 병기하십시오.",
      });
    }

    // INV-07 (S0): OECD 분모/연속순위 혼동 · 서울 평균 자산유형 누락
    const oecdErr = t.match(/OECD\s*총조세\s*대비|상속·?증여세[^.\n]{0,18}3년\s*(?:연속|째)\s*1위/);
    if (oecdErr) {
      push({
        slotId: s.slotId,
        invariantId: "INV-07",
        severity: "S0",
        exactQuote: oecdErr[0],
        message: "OECD 조세 분모('한국의 총조세 대비') 또는 3년 연속 1위 대상(재산 관련 세수 전체)을 혼동했습니다.",
        fixInstruction: "'한국의 총조세 대비 상속·증여세 비중은 2.4%(38개국 중 1위), 부동산 보유세는 3.5%(12위)'로 정확히 구분하십시오.",
      });
    }
    if (
      s.kind !== "headline" &&
      /서울\s*평균(?:은|이|도|\s)*\(?\s*(?:5\.38|9\.90)%/.test(t) &&
      !/서울\s*(?:오피스|중대형\s*상가|소규모\s*상가|상가)\s*평균/.test(t)
    ) {
      const mAvg = t.match(/서울\s*평균(?:은|이|도|\s)*\(?\s*(?:5\.38|9\.90)%\)?/);
      const hasBothAvgs = /5\.38%/.test(allSlotsText) && /9\.90%/.test(allSlotsText);
      if (mAvg && (hasBothAvgs || !/(?:오피스|중대형\s*상가|상가)[^.\n]{0,20}서울\s*평균/.test(t))) {
        push({
          slotId: s.slotId,
          invariantId: "INV-07",
          severity: hasBothAvgs ? "S0" : "S1",
          exactQuote: mAvg[0],
          message: "'서울 평균' 앞에 자산 유형(오피스 vs 중대형 상가)이 불명확합니다.",
          fixInstruction: "반드시 '서울 오피스 평균 5.38%' 또는 '서울 중대형 상가 평균 9.90%'처럼 자산 유형을 '서울' 바로 뒤에 붙이십시오.",
        });
      }
    }
    if (/서울\s*오피스\s*평균[^.\n]{0,14}9\.90%/.test(t)) {
      push({
        slotId: s.slotId,
        invariantId: "INV-07",
        severity: "S0",
        exactQuote: t.match(/서울\s*오피스\s*평균[^.\n]{0,14}9\.90%/)?.[0] ?? "서울 오피스 평균 9.90%",
        message: "9.90%는 서울 중대형 상가 평균 공실률인데 '서울 오피스 평균'으로 자산 유형을 오기했습니다.",
        fixInstruction: "'서울 상가 평균 9.90%' 또는 '서울 중대형 상가 평균 9.90%'로 정정하십시오.",
      });
    }
    if (/서울\s*(?:중대형\s*|소규모\s*)?상가\s*평균[^.\n]{0,14}5\.38%/.test(t)) {
      push({
        slotId: s.slotId,
        invariantId: "INV-07",
        severity: "S0",
        exactQuote: t.match(/서울\s*(?:중대형\s*|소규모\s*)?상가\s*평균[^.\n]{0,14}5\.38%/)?.[0] ?? "서울 상가 평균 5.38%",
        message: "5.38%는 서울 오피스 평균 공실률인데 '서울 상가 평균'으로 자산 유형을 오기했습니다.",
        fixInstruction: "'서울 오피스 평균 5.38%'로 정정하십시오.",
      });
    }

    if (/오피스·상가\s*공실률/.test(t) && /4\.37%/.test(t) && /26\.40%/.test(t)) {
      push({
        slotId: s.slotId,
        invariantId: "INV-07",
        severity: "S0",
        exactQuote: t.slice(0, 44),
        message: "성수(4.37%)와 청담(26.40%)은 모두 중대형 상가 공실률인데 '오피스·상가 공실률은 각각'으로 자산 유형을 오기했습니다.",
        fixInstruction: "'한국부동산원의 3분기 중대형 상가 공실률은 성수 4.37%, 청담 26.40%로 서울 평균(9.90%)과 격차가 컸습니다.'로 정정하십시오.",
      });
    }
    const ybdSinchonMisattr = t.match(/영등포·?여의도\s*소규모\s*상가[^.\n]{0,18}8\.06%|여의도·?영등포\s*소규모\s*상가[^.\n]{0,18}8\.06%/);
    if (ybdSinchonMisattr) {
      push({
        slotId: s.slotId,
        invariantId: "INV-07",
        severity: "S0",
        exactQuote: ybdSinchonMisattr[0],
        message: "R-ONE 소규모 상가 8.06%(clsId 510005)는 서대문 신촌이 합산된 '서울 영등포신촌' 통계인데 '영등포·여의도'로 모집단을 오기했습니다.",
        fixInstruction: "순수 YBD 표본인 '영등포역 중대형 상가(17.45%)' 또는 '영등포역 소규모 상가(4.27%)'만 사용하고 '영등포·여의도 소규모 상가 8.06%'는 제거하십시오.",
      });
    }

    // INV-08 (S0/S1): 저표본(n<=6) 시세 단정 · 마감월(10월)/부동산플래닛 비잠정 통계를 '잠정'으로 오표기 차단
    // F09 수정: 한국은행 ECOS '10월 잠정 기업대출금리' 정상 문구는 오탐하지 않고 실거래 문맥만 검사한다.
    const isBokLoanRateSentence = /기업대출|대출금리|신규\s*취급|한국은행|ECOS/.test(t);
    if (
      /(?:2026-10\s*마감|마감월\(10월\)|10월\s*마감)/.test(ctx) &&
      !isBokLoanRateSentence &&
      (/10월(?:은|의|에|도|\s*실거래|\s*거래|\s*통건물)?\s*잠정/.test(t) ||
        /10월\s*(?:실거래|거래|통건물)(?:는|가|량|은)?(?:(?!\.\s)[^\n]){0,16}잠정/.test(t) ||
        /잠정(?:치)?(?:인)?\s*10월\s*(?:실거래|통건물|거래)/.test(t))
    ) {
      push({
        slotId: s.slotId,
        invariantId: "INV-08",
        severity: "S0",
        exactQuote: t.slice(0, 42),
        message: "마감 완료된 10월 실거래를 '잠정'으로 오표기했습니다(잠정월은 11월입니다).",
        fixInstruction: "'10월 확정 실거래는 1건으로 평당가 표본이 부족합니다.'처럼 마감월에서 '잠정'을 제거하십시오.",
      });
    }
    if (
      /부동산플래닛[^.\n]{0,28}잠정/.test(t) ||
      (/부동산플래닛/.test(ctx) && /(?:오피스빌딩|거래액)[^.\n]{0,22}잠정|잠정\s*집계/.test(t))
    ) {
      push({
        slotId: s.slotId,
        invariantId: "INV-08",
        severity: "S0",
        exactQuote: t.slice(0, 42),
        message: "원문에 없는 '잠정' 한정어를 부동산플래닛 거래액 집계에 임의 추가했습니다.",
        fixInstruction: "'잠정' 단어를 제거하고 '서울 오피스빌딩 10월 거래액, 대형 거래 1건에 급증' 또는 '부동산플래닛 집계 10월 서울 오피스빌딩 거래액 8,815억 원'으로 원문 그대로 쓰십시오.",
      });
    }
    if (/표본별\s*편차는\s*확인할\s*수\s*없습니다/.test(t)) {
      push({
        slotId: s.slotId,
        invariantId: "INV-08",
        severity: "S1",
        exactQuote: "표본별 편차는 확인할 수 없습니다",
        message: "원자료에서 편차 확인이 가능한데 '확인할 수 없습니다'로 부정확하고 길게 서술했습니다.",
        fixInstruction: "'연면적 평당가 중앙값은 표본이 적어 참고용입니다.'처럼 간결하게 고치십시오.",
      });
    }
    if (edition.isLowSampleMonthlyTx && (s.kind === "headline" || s.kind === "briefing")) {
      if (/(?:평당가\s*(?:급락|하락세|상승세|시세\s*형성)|시세를\s*(?:보여|반영))/.test(t)) {
        push({
          slotId: s.slotId,
          invariantId: "INV-08",
          severity: "S0",
          exactQuote: t.slice(0, 42),
          message: "저표본 월간 거래를 대표 시세나 가격 추세로 단정했습니다.",
          fixInstruction: "거래 건수가 적어 대표 시세로 삼기 어렵다는 점을 정직하게 밝히십시오.",
        });
      }
    }

    // INV-09 (S0/S1): 상업용(비주거) 빌딩 종부세·재산세·환산보증금 법령 정합
    const badCreTax = t.match(/(?:건물|매물)의?\s*공시가격|공시가격과\s*기존\s*보유분을\s*함께/);
    if (badCreTax && /종부세|종합부동산세|보유세/.test(t)) {
      push({
        slotId: s.slotId,
        invariantId: "INV-09",
        severity: "S0",
        exactQuote: badCreTax[0],
        message: "순수 비주거 상가·오피스 건물 자체는 종부세 대상이 아니며 부속토지(별도합산 80억 원 초과) 기준인데 '건물/매물의 공시가격'으로 오기재했습니다.",
        fixInstruction:
          "'건물 공시가격' 표현을 빼고 '개정 세법이 건물 부속 토지의 세 부담에 미치는 영향을 세무사와 확인해 보시기 바랍니다.'로 정정하십시오.",
      });
    }
    if (/80억/.test(t) && /종부세|종합부동산세|별도합산/.test(t)) {
      const hasOwnerScope = /(?:소유자별|납세의무자별|납세자별)/.test(t);
      const hasSeparateType = /별도합산/.test(t);
      if (!hasOwnerScope || !hasSeparateType) {
        push({
          slotId: s.slotId,
          invariantId: "INV-09",
          severity: "S0",
          exactQuote: t.slice(0, 44),
          message: "상업용 빌딩 종부세 80억 원 기준에 '소유자별(납세의무자별) 전국 별도합산' 요건이 누락됐습니다.",
          fixInstruction:
            "원문에 없는 '80억 원' 기준을 빼고 '개정 세법이 건물 부속 토지의 세 부담에 미치는 영향을 세무사와 확인해 보시기 바랍니다.'로 고치십시오.",
        });
      }
    }
    const badPropTaxMerge = t.match(/재산세\s*납세의무자별|총조세\s*대비.{0,18}(?:확인|점검)/);
    if (badPropTaxMerge && s.kind === "actionLine") {
      push({
        slotId: s.slotId,
        invariantId: "INV-09",
        severity: "S0",
        exactQuote: badPropTaxMerge[0],
        message: "재산세(시군구별 과세)를 전국 토지 합산과 혼동하거나 독자에게 거시 총조세 비중 자체를 확인하라는 어색한 자문입니다.",
        fixInstruction:
          "증여와 상속 방식 및 건물 가액 평가 기준을 세무사와 미리 상의하거나, 개정 세법이 부속 토지 세 부담에 미치는 영향을 세무사와 확인하도록 고치십시오.",
      });
    }
    // 비주거 한정 없이 '건물은 종부세 제외' 일괄 단정 + '6월 1일 전' 법정 기준일 혼동 + 개조식 세무 파편('비주거 건물 빼고/제외, 80억 초과를') 원천 차단
    const badTaxDate = t.match(/6월\s*1일\s*전(?:에)?/);
    if (badTaxDate && /종부세|별도합산|80억|과세|토지/.test(t)) {
      push({
        slotId: s.slotId,
        invariantId: "INV-09",
        severity: "S0",
        exactQuote: badTaxDate[0],
        message: "법정 과세기준일('6월 1일 현재')과 사전 점검 시점을 혼동해 '6월 1일 전'으로 오기재했습니다.",
        fixInstruction:
          "원문에 없는 과세기준일·80억 공제 문구 대신 '개정 세법 내용이 보유(또는 관심) 건물 부속 토지의 세 부담에 영향을 주는지 세무사와 확인해 보시기 바랍니다.'처럼 자연스럽게 쓰십시오.",
      });
    }
    const bareBldgExcl = t.match(/(?:^|\s)(?:비주거(?:용)?\s*)?건물(?:분|은|이|을)?\s*(?:종부세\s*제외|빼고|뺀|제외,)/);
    if (bareBldgExcl) {
      push({
        slotId: s.slotId,
        invariantId: "INV-09",
        severity: "S0",
        exactQuote: bareBldgExcl[0].trim(),
        message: "비주거 한정 누락 또는 구어체·개조식 압축('건물 빼고'/'비주거건물 제외,') 세무 문장입니다.",
        fixInstruction:
          "원문에 없는 종부세 세부 요건을 억지 압축하지 말고 '개정 세법이 보유(또는 관심) 건물 부속 토지의 세 부담을 얼마나 바꾸는지 세무사와 미리 확인해 보시기 바랍니다.'로 고치십시오.",
      });
    }
    if (s.kind === "title" && /상업용\s*빌딩\s*보유세/.test(t) && /실거주\s*중심\s*세제개편/.test(ctx)) {
      push({
        slotId: s.slotId,
        invariantId: "INV-02",
        severity: "S0",
        exactQuote: t,
        message: "원문은 실거주 중심 개정세법 전체 세수 추계인데 제목을 '상업용 빌딩 보유세' 이슈로 과장했습니다.",
        fixInstruction: "'개정세법, 5년간 종부세 10.5조 원 증가 추계'처럼 원문 범위대로 쓰십시오.",
      });
    }
    if (/OECD/i.test(t) && /2024년/.test(t) && !/2024년/.test(ctx)) {
      push({
        slotId: s.slotId,
        invariantId: "INV-01",
        severity: "S0",
        exactQuote: "2024년",
        message: "투입된 OECD 기사 원문에 없는 '2024년' 기준연도를 임의 삽입했습니다.",
        fixInstruction: "'2024년'을 삭제하고 'OECD 집계에서 한국의 총조세 대비...'로 원문에 있는 사실만 쓰십시오.",
      });
    }
    // 근거 없는 '승계일' / 시니어 결례 문구('상속·증여 시점을 이번 주에 확인') / 난해한 압축 조어('상증세법 평가기간 시가', '증여·상속 비중') 차단
    const badSuccession = t.match(/승계일|상속·?증여\s*시점을?\s*이번\s*주|상증세법\s*평가기간\s*시가|증여·상속\s*비중/);
    if (badSuccession) {
      push({
        slotId: s.slotId,
        invariantId: "INV-09",
        severity: "S0",
        exactQuote: badSuccession[0],
        message: `원문 근거 없는 접합어 또는 시니어 독자가 해독하기 어려운 압축 조어('${badSuccession[0]}')가 쓰였습니다.`,
        fixInstruction: "'승계를 계획하신다면 증여와 상속을 어떻게 나눌지, 건물 가액을 어떤 기준으로 평가받는지 세무사와 미리 상의해 보시길 권합니다.'로 자연스럽게 풀어 쓰십시오.",
      });
    }
    // 월간호에 '이번 주' 시제 혼입 + 근거 없는 '이달 안에 ... 때입니다' / '만기 석 달 전 만기일' 순환 논리 차단
    if (edition.cadence === "monthly" && /이번\s*주/.test(t)) {
      push({
        slotId: s.slotId,
        invariantId: "INV-10",
        severity: "S0",
        exactQuote: "이번 주",
        message: "월간호(monthly)에 주간호 시제 표현('이번 주')이 혼입됐습니다.",
        fixInstruction: "'이번 주'를 제거하고 '재계약 전에'·'만기 연장 전에'·'취득 전에' 등 사안에 맞는 자연스러운 표현으로 교체하십시오.",
      });
    }
    const circularTiming = t.match(/만기\s*석\s*달\s*전[^.\n]{0,20}만기일|이달\s*안에[^.\n]{0,44}때입니다|비교\s*시[^.\n]{0,38}비교|선제[^.\n]{0,14}먼저/);
    if (circularTiming) {
      push({
        slotId: s.slotId,
        invariantId: "INV-15",
        severity: "S1",
        exactQuote: circularTiming[0].slice(0, 36),
        message: `순환 논리·동어반복 표현('${circularTiming[0].slice(0, 24)}')이 검출됐습니다.`,
        fixInstruction: "중복된 동사/시점 표현을 빼고 자연스러운 중개 자문 1문장으로 다듬으십시오.",
      });
    }
    // 압축 절단 결함 차단: 압구정공실 / 인상 전 기준보다 / 잔금 전 확정 시점 / 전월보다 약 12배였습니다 / 평당 누락 중앙값 / 전국 통계 억지 권역화
    const gluedVacancy = t.match(/(?<![가-힣])([가-힣]{2,4})공실(?=\s|[.,·?!]|$|률|이|은|을|도)/);
    if (gluedVacancy && !/^(?:극저|초저|저|고|무|부분|단기|장기|만성|일시|자연|실질|표면|평균|상가|오피스)$/.test(gluedVacancy[1])) {
      push({
        slotId: s.slotId,
        invariantId: "INV-15",
        severity: "S0",
        exactQuote: gluedVacancy[0],
        message: `글자 수를 줄이려 '${gluedVacancy[0]}' 띄어쓰기를 생략했습니다.`,
        fixInstruction: `'${gluedVacancy[1]} 공실'로 띄어쓰기를 복원하십시오.`,
      });
    }
    if (/인상\s*전\s*기준보다|기업\s*신규\s*대출\s*잠정|잔금\s*전\s*확정\s*시점/.test(t)) {
      const mCut = t.match(/인상\s*전\s*기준보다|기업\s*신규\s*대출\s*잠정|잔금\s*전\s*확정\s*시점/);
      push({
        slotId: s.slotId,
        invariantId: "INV-15",
        severity: "S0",
        exactQuote: mCut?.[0] ?? t.slice(0, 32),
        message: "압축 과정에서 '금리'('기준금리'/'대출금리'/'금리 확정 시점')가 탈락한 비문입니다.",
        fixInstruction: "반드시 '기준금리', '신규 기업대출금리', '잔금 전 금리 확정 시점'으로 완전한 금융 용어를 복원하십시오.",
      });
    }
    if (/전월보다\s*약?\s*12배였/.test(t)) {
      push({
        slotId: s.slotId,
        invariantId: "INV-15",
        severity: "S0",
        exactQuote: "전월보다 약 12배였",
        message: "'전월보다 12배였습니다'는 비문이며 대형 거래 집중(48%) 설명이 빠졌습니다.",
        fixInstruction: "'부동산플래닛에 따르면 10월 서울 오피스빌딩 거래액은 8,815억 원으로 전월의 약 12배였고, 삼성동 대형 거래 1건이 48%를 차지했습니다.'로 고치십시오.",
      });
    }
    if (s.kind === "briefing" && /중앙값(?:은|이)?\s*[\d,]+\s*만\s*원/.test(t) && !/평당/.test(t)) {
      push({
        slotId: s.slotId,
        invariantId: "INV-04",
        severity: "S0",
        exactQuote: t.slice(0, 44),
        message: "평당가 중앙값(만 원)에서 '연면적 평당' 단위가 빠져 건물 전체 가격으로 오독됩니다.",
        fixInstruction: "'연면적 평당 중앙값 N만 원(M건 참고용)'처럼 반드시 '평당' 단위와 표본 건수를 함께 명시하거나, 표본 부족 한계만 간결히 밝히십시오.",
      });
    }
    if (
      s.kind === "briefing" &&
      (/통건물(?:의|은|이)?\s*10월\s*거래(?:는|가)\s*[^.\n]{0,24}(?:참고값|참고치)입니다/.test(t) ||
        /통건물(?:은|이|의)?[^.\n]{0,28},\s*(?:참고값|참고치)입니다/.test(t))
    ) {
      push({
        slotId: s.slotId,
        invariantId: "INV-03",
        severity: "S0",
        exactQuote: t.slice(0, 44),
        message: "'통건물은/거래는 … 참고값입니다'로 주어와 서술어가 호응하지 않습니다.",
        fixInstruction: "'국토부 공개자료 기준 최근 45일간 성동구 통건물 신고는 잠정 5건입니다.'처럼 주술을 맞추십시오.",
      });
    }
    if (s.kind === "headline" && /선별\s*기준은\s*업종/.test(t) && /논현|도산/.test(ctx)) {
      push({
        slotId: "headline",
        invariantId: "INV-16",
        severity: "S0",
        exactQuote: "선별 기준은 업종",
        message: "원문은 테헤란로(3.90%) vs 논현·도산(9.28%) 입지 격차인데 표지가 '선별 기준은 업종'으로 논지를 왜곡했습니다.",
        fixInstruction: "'테헤란로 공실 3.90%, 논현·도산 9.28%'처럼 원문의 입지 격차를 표지에 반영하십시오.",
      });
    }
    if (s.kind === "headline" && edition.cadence === "monthly" && /공동주택/.test(t)) {
      push({
        slotId: "headline",
        invariantId: "INV-16",
        severity: "S0",
        exactQuote: "공동주택",
        message: "상업용 빌딩 월간호 표지에 주거용 '공동주택'을 앞세워 상단 브리핑(통건물·금리·상가 공실)과 논지가 단절됐습니다.",
        fixInstruction: "브리핑에 등장하는 상업용 핵심 지표(예: '잠실·송파 상가 공실 16.05%, 천호 9.49%')로 표지를 교체하십시오.",
      });
    }
    if (
      s.kind === "title" &&
      /(?:송파·용산|송파·강동|여의도·송파|전국\s*인수\s*금융)/.test(t) &&
      (/상속·?증여세|OECD|기준금리|인수\s*금융/.test(t))
    ) {
      push({
        slotId: s.slotId,
        invariantId: "INV-10",
        severity: "S1",
        exactQuote: t,
        message: "전국 거시 통계(OECD 조세·한국은행 기준금리) 제목에 특정 권역명이나 '전국 인수 금융'을 억지로 붙였습니다.",
        fixInstruction: "'한국 상속·증여세 비중, OECD 1위' 또는 '기준금리 연 3.25%, 빌딩 인수 대출 부담'처럼 담백하게 쓰십시오.",
      });
    }
    // 다모델 합의 Tier-B 가드 (담보 비중, 한도(LTV) 혼동, 조사 파괴, 세수 비문, 이중 동사, 압축 비문, DB 필터 누수, OECD 브리핑 불일치)
    if (/담보\s*비중/.test(t)) {
      push({
        slotId: s.slotId,
        invariantId: "INV-15",
        severity: "S1",
        exactQuote: "담보 비중",
        message: "비표준 표현 '담보 비중' 또는 가운뎃점 연쇄('담보 비중·고정·변동')가 쓰였습니다.",
        fixInstruction: "현업 표준어 '대출 가능 금액과 담보인정비율(LTV), 고정·변동 금리, 잔금 전 금리 확정 시점'으로 교체하십시오.",
      });
    }
    const ltvLimitConflation = t.match(/(?:대출\s*)?한도\s*\(\s*(?:LTV|대출\s*한도\s*비율)\s*\)/);
    if (ltvLimitConflation) {
      push({
        slotId: s.slotId,
        invariantId: "INV-15",
        severity: "S0",
        exactQuote: ltvLimitConflation[0],
        message: `대출 가능 금액(한도)과 담보인정비율(LTV)을 괄호로 동의어 처리('${ltvLimitConflation[0]}')했습니다.`,
        fixInstruction: "'대출 가능 금액과 담보인정비율(LTV)'로 개념을 분리하십시오.",
      });
    }
    const brokenLtvJosa = t.match(/대출\s*한도\s*비율(?:와|는|가|를)(?=\s|[.,]|$)/);
    if (brokenLtvJosa) {
      push({
        slotId: s.slotId,
        invariantId: "INV-15",
        severity: "S0",
        exactQuote: brokenLtvJosa[0],
        message: `용어 치환 뒤 받침 조사 교정이 누락돼 한국어 비문('${brokenLtvJosa[0]}')이 노출됐습니다.`,
        fixInstruction: "'대출 한도 비율과(은/이/을)' 또는 '담보인정비율(LTV)과'로 조사를 교정하십시오.",
      });
    }
    const brokenTaxSentence = t.match(
      /개정세법\s*전체\s*(?:2027~2031년\s*)?5년간?\s*세수\s*11조\s*7,?427억\s*원\s*순증,\s*종부세/,
    );
    if (brokenTaxSentence) {
      push({
        slotId: s.slotId,
        invariantId: "INV-03",
        severity: "S0",
        exactQuote: t.slice(0, 44),
        message: "'개정세법 전체 5년간 세수 ... 순증, 종부세 ...'처럼 주격 조사가 빠지고 쉼표로 절단된 비문입니다.",
        fixInstruction: "'국회예산정책처는 개정세법 전체로 5년간 세수가 11조 7,427억 원 순증하고, 종부세는 약 10.5조 원 증가할 것으로 추계했습니다.'로 고치십시오.",
      });
    }
    const awkwardR3Phrase = t.match(
      /집계에서[^.\n]{0,48}집계됐습니다|인상해[^.\n]{0,18}올렸습니다|10월\s*(?:삼성동\s*)?브이플렉스|10월\s*전월의|이력을\s+같은\s+권역\s+내\s+격차를|(?<!만기\s)(?<!만기가\s)임박\s*시|건물\s*주소로\s*상권을\s*가늠|조건을\s*정리하고[^.\n]{0,14}조건을/,
    );
    if (awkwardR3Phrase) {
      push({
        slotId: s.slotId,
        invariantId: "INV-15",
        severity: "S1",
        exactQuote: awkwardR3Phrase[0].slice(0, 36),
        message: `동어반복·압축 비문('${awkwardR3Phrase[0].slice(0, 24)}')이 검출됐습니다.`,
        fixInstruction: "중복 서술어·누락된 조사·모호한 지시어를 보완해 자연스러운 완결 문장으로 다듬으십시오.",
      });
    }
    if (/,\s*말\s*기준금리/.test(t) || /중대형상가/.test(t)) {
      const mGlued = t.match(/,\s*말\s*기준금리|중대형상가/);
      push({
        slotId: s.slotId,
        invariantId: "INV-15",
        severity: "S0",
        exactQuote: mGlued?.[0] ?? t.slice(0, 32),
        message: "'월말 기준금리'에서 '월'이 탈락했거나 '중대형 상가' 띄어쓰기가 빠졌습니다.",
        fixInstruction: "'월말 기준금리' 및 '중대형 상가'로 띄어쓰기·단어를 복원하십시오.",
      });
    }
    if (
      edition.cadence === "monthly" &&
      edition.toneStance === "negative" &&
      s.slotId === "briefing[2]" &&
      /성수[^.\n]{0,18}4\.37%/.test(ctx) &&
      /청담[^.\n]{0,18}26\.40%/.test(ctx) &&
      (!/성수/.test(t) || !/청담/.test(t) || !/26\.40%/.test(t))
    ) {
      push({
        slotId: "briefing[2]",
        invariantId: "INV-16",
        severity: "S0",
        exactQuote: t.slice(0, 44),
        message: "성수·청담 부정 월간호 브리핑 3번에 핵심 대비 수치(성수 4.37%, 청담 26.40%)가 누락돼 표지와 L0 연동이 막혔습니다.",
        fixInstruction: "'한국부동산원의 2026년 3분기 중대형 상가 공실률은 성수 4.37%, 청담 26.40%였습니다.'로 성수와 청담을 명시하십시오.",
      });
    }
    if (s.kind === "briefing" && /5억\s*원?\s*이상\s*중\s*해제/.test(t)) {
      push({
        slotId: s.slotId,
        invariantId: "INV-15",
        severity: "S1",
        exactQuote: t.slice(0, 42),
        message: "차트 각주에 적힌 DB 집계 조건('5억원 이상 중 해제·지분을 빼')을 브리핑 본문에 그대로 옮겼습니다.",
        fixInstruction: "'성동구 통건물 거래는 전월 8건에서 10월 1건으로 줄어 단월 평당가를 산출하지 않았습니다.'처럼 간결한 수급 흐름으로 바꾸십시오.",
      });
    }
    if (s.kind === "briefing" && ((t.match(/OECD/gi) ?? []).length >= 2 || (/0\.4%/.test(t) && !/2\.4%/.test(t)))) {
      push({
        slotId: s.slotId,
        invariantId: "INV-16",
        severity: "S1",
        exactQuote: t.slice(0, 44),
        message: "OECD 브리핑 문장에 'OECD'가 2회 중복되거나 핵심 한국 수치(2.4%) 없이 OECD 평균(0.4%)만 남았습니다.",
        fixInstruction: "'한국의 총조세 대비 상속·증여세 비중은 2.4%로 OECD 평균(0.4%)의 6배입니다.'로 보완하십시오.",
      });
    }
    if (
      s.kind === "briefing" &&
      /보유세[^.\n]{0,16}3\.5%/.test(t) &&
      edition.unitIssues.some((u) => /상속·?증여세/.test(u.brief) && !/3\.5%/.test(u.brief))
    ) {
      push({
        slotId: s.slotId,
        invariantId: "INV-16",
        severity: "S1",
        exactQuote: t.slice(0, 44),
        message: "브리핑 3번(보유세 3.5%·12위)과 본문 이슈 03(상속·증여세 2.4%·1위)의 지표가 서로 엇갈립니다.",
        fixInstruction: "'OECD 통계에서 한국의 총조세 대비 상속·증여세 비중은 2.4%로 38개국 중 1위입니다.'처럼 본문 이슈와 지표·세목을 일치시키십시오.",
      });
    }
    if (isNonSeoulOnly && s.slotId === "briefing[2]" && /서울\s*오피스/.test(t) && !/분당|판교/.test(t)) {
      push({
        slotId: s.slotId,
        invariantId: "INV-10",
        severity: "S1",
        exactQuote: t.slice(0, 44),
        message: "분당·판교 단독 권역 호 브리핑에 분당 수치 없이 '서울 오피스' 평균(5.38%)만 단독 표기했습니다.",
        fixInstruction: "'한국부동산원의 2026년 3분기 조사에서 분당·판교 오피스 공실률은 4.10%로 서울 평균(5.38%)보다 낮았습니다.'로 분당·판교 수치를 병기하십시오.",
      });
    }
    if (edition.audienceRole === "owner" && /차환/.test(t)) {
      push({
        slotId: s.slotId,
        invariantId: "INV-15",
        severity: "S2",
        exactQuote: "차환",
        message: "건물주 호 대출 연장 용어를 표준 '대환'으로 통일해야 합니다('차환' 혼용).",
        fixInstruction: "'대환'으로 용어를 통일하십시오.",
      });
    }

    // 브리핑 주어·명칭·어미 결손 및 빈 메타 문장 차단
    if (s.kind === "briefing") {
      if (
        /(?:한은|한국은행)(?:의)?\s*(?:20\d{2}년\s*)?(?:\d{1,2}월\s*)?(?:예금은행\s*)?(?:신규\s*)?(?:기업)?대출(?:금리)?|10월\s*대출과/.test(
          t,
        )
      ) {
        push({
          slotId: s.slotId,
          invariantId: "INV-10",
          severity: "S0",
          exactQuote: t.slice(0, 36),
          message: "'한은/한국은행 대출금리'(한국은행 직접 대출로 오독) 또는 '10월 대출'(금리 누락) 오표기입니다.",
          fixInstruction: "'2026년 10월 예금은행 신규 기업대출금리는 잠정 연 4.55%입니다.'로 정확한 주체('예금은행')를 쓰십시오.",
        });
      }
      if (/인상\s*전입니다\.?$/.test(t) && !/수치입니다\.?$|기준입니다\.?$/.test(t)) {
        push({
          slotId: s.slotId,
          invariantId: "INV-03",
          severity: "S1",
          exactQuote: t.slice(-18),
          message: "주어(금리 수치)와 서술어('인상 전입니다')가 호응하지 않습니다.",
          fixInstruction: "'11월 기준금리 인상이 반영되기 전 수치입니다.'로 서술어를 완결하십시오.",
        });
      }
      if (/석\s*달\s*값|조사\s*권역을\s*구분합니다|향후\s*세수\s*순증을\s*추계했습니다/.test(t)) {
        push({
          slotId: s.slotId,
          invariantId: "INV-15",
          severity: "S0",
          exactQuote: t.slice(0, 42),
          message: "전보식 압축('석 달 값') 또는 구체 수치가 빠진 공허한 브리핑 문장입니다.",
          fixInstruction: "권역·대상·구체 수치가 모두 담긴 완결 사실 1문장(32~48자)으로 다시 쓰십시오.",
        });
      }
      if (/OECD상/.test(t)) {
        push({
          slotId: s.slotId,
          invariantId: "INV-15",
          severity: "S1",
          exactQuote: "OECD상",
          message: "압축 비문('OECD상')이 쓰였습니다.",
          fixInstruction: "'OECD 통계에서' 또는 'OECD 집계에 따르면'으로 고치십시오.",
        });
      }
      const maxBriefLine = isXlarge ? 52 : 56;
      if (Array.from(t).length > maxBriefLine) {
        push({
          slotId: s.slotId,
          invariantId: "INV-15",
          severity: "S1",
          exactQuote: t.slice(0, 36),
          message: `브리핑 한 줄이 ${Array.from(t).length}자로 상한(${maxBriefLine}자)을 넘어 상단 리듬이 무너집니다.`,
          fixInstruction: `핵심 권역·수치만 남겨 ${maxBriefLine - 6}자 이내의 1문장으로 간결하게 압축하십시오.`,
        });
      }
    }
    if (s.kind === "headline" && /\d+(?:\.\d+)?%·[가-힣]/.test(t)) {
      push({
        slotId: "headline",
        invariantId: "INV-16",
        severity: "S1",
        exactQuote: t,
        message: "표지에서 '%' 바로 뒤에 가운뎃점(·)으로 단어를 붙여 띄어쓰기·줄바꿈이 뭉개집니다.",
        fixInstruction: "가운뎃점 대신 쉼표와 공백(', ')으로 구분하십시오(예: '여의도 오피스 공실 1.19%, 변수는 금리').",
      });
    }
    if (s.kind === "title") {
      if (/비중\s*선두/.test(t) || /기준,\s*기준금리/.test(t) || /핫플/.test(t)) {
        push({
          slotId: s.slotId,
          invariantId: "INV-15",
          severity: "S1",
          exactQuote: t,
          message: "어색한 제목 표현('비중 선두', '기준, 기준금리' 중복 또는 가벼운 구어체 '핫플')입니다.",
          fixInstruction: "자연스러운 경제지 체언형 제목(예: '서울 주요 7대 상권 업종별 매출 비중')으로 바꾸십시오.",
        });
      }
    }
    const badFloating = t.match(/1층\s*유동(?!\s*인구)(?:은|이|을|도|\s|$)/);
    if (badFloating) {
      push({
        slotId: s.slotId,
        invariantId: "INV-15",
        severity: "S1",
        exactQuote: badFloating[0].trim(),
        message: "'유동 인구'에서 '인구'가 탈락했습니다.",
        fixInstruction: "'1층 유동 인구'로 복원하십시오.",
      });
    }
    if (isNonSeoulOnly && /서울(?:시|의|\s*지역)?\s*환산보증금\s*9억/.test(t)) {
      push({
        slotId: s.slotId,
        invariantId: "INV-09",
        severity: "S0",
        exactQuote: "서울 환산보증금 9억",
        message: "비서울 권역(분당·판교 등 성남시) 호에 '서울 환산보증금 9억 원' 기준을 오적용했습니다(수도권 과밀억제권역은 6억 9,000만 원).",
        fixInstruction: "'수도권 과밀억제권역 환산보증금 6억 9,000만 원 기준'으로 수정하거나 계약별 증액 한도 확인으로 고치십시오.",
      });
    }

    // INV-10 (S0/S1): 독자 역할(buyer/owner) 어휘 이탈 & negative 표지 양호수치 단독 배치
    if (edition.audienceRole === "buyer" && s.kind === "actionLine") {
      const mOwnerLeak = t.match(/보유\s*(?:건물|빌딩)|보유\s*자산|차환|대환|재계약|매각\s*(?:시점|희망가)/);
      if (mOwnerLeak && !/기존\s*보유\s*토지/.test(t)) {
        push({
          slotId: s.slotId,
          invariantId: "INV-10",
          severity: mOwnerLeak[0] === "재계약" ? "S0" : "S1",
          exactQuote: mOwnerLeak[0],
          message: `매수자(buyer) 호 자문에 건물주(owner) 전용 표현('${mOwnerLeak[0]}')이 혼입됐습니다.`,
          fixInstruction: "관심 건물·매입가·인수 대출·신규 담보대출·계약 실사 등 매수자(buyer) 어휘로 교체하십시오.",
        });
      }
    }
    if (edition.audienceRole === "owner" && (s.kind === "actionLine" || s.kind === "briefing")) {
      const mBuyerLeak = t.match(/관심\s*(?:건물|빌딩)|매입(?:을|가|을\s*검토)|인수\s*대출|신규\s*매수|자기자본\s*비중|(?<!재)계약\s*전에/);
      if (mBuyerLeak) {
        push({
          slotId: s.slotId,
          invariantId: "INV-10",
          severity: "S1",
          exactQuote: mBuyerLeak[0],
          message: `건물주(owner) 호에 매수자(buyer) 전용 표현('${mBuyerLeak[0]}')이 혼입됐습니다.`,
          fixInstruction: "보유 건물·임대차 만기·재계약·대환·보유세·매각 시점 등 건물주 관점으로 교체하십시오.",
        });
      }
    }
    if (
      s.kind === "actionLine" &&
      edition.toneStance === "negative" &&
      /(?:충분합니다|좋겠습니다|유리합니다)[.!?]?$/.test(t)
    ) {
      push({
        slotId: s.slotId,
        invariantId: "INV-10",
        severity: "S1",
        exactQuote: t.slice(-18),
        message: "보수·리스크 점검(negative) 호 카드 자문이 안심·완화형 어미('충분합니다/좋겠습니다/유리합니다')로 끝났습니다.",
        fixInstruction: "'~확인하셔야 합니다.', '~살피시는 편이 안전합니다.'처럼 리스크 점검형 종결로 바꾸십시오.",
      });
    }
    if (s.kind === "headline" && edition.toneStance === "negative") {
      // 양호 단일 수치(<5%, 예: 4.87%/4.37%/4.10%)만 노출 — 대비 취약 수치(≥8% 또는 리스크 대비어) 없으면 위반
      const hasLowVacancy = /공실[^0-9]{0,16}[0-4]\.\d+%/.test(t) || /(?:성수|판교|분당|압구정|망원)[^0-9]{0,16}[0-4]\.\d+%/.test(t);
      const hasHighContrast = /(?:[89]\.\d+%|[12]\d\.\d+%|두\s*자릿수|2\.\d+배|부담|경고|주의)/.test(t);
      const hasOnlyLowVacancy = hasLowVacancy && !hasHighContrast;
      if (hasOnlyLowVacancy) {
        push({
          slotId: "headline",
          invariantId: "INV-10",
          severity: "S0",
          exactQuote: t,
          message: "negative(리스크 방어) 호 표지에 양호한 저공실 수치(<5%)만 단독 배치해 취약 상권 대비가 누락됐습니다.",
          fixInstruction:
          "반드시 23자 이내로 '양호 A X%, 취약 B Y%' 대비 구조로 쓰십시오(예: '성수 공실 4.37%, 청담 26.40%' 또는 '판교 4.10%, 분당역세권 10.91%').",
        });
      }
    }

    // INV-13 (S1): 비교 불가능한 물리량 직접 비교 ('만기와 공실률을 비교')
    const badCompare = t.match(/(?:임대차\s*)?만기와\s*(?:인근\s*)?공실률을\s*비교/);
    if (badCompare) {
      push({
        slotId: s.slotId,
        invariantId: "INV-13",
        severity: "S1",
        exactQuote: badCompare[0],
        message: "차원이 다른 지표('임대차 만기'와 '공실률')를 직접 비교하라고 서술했습니다.",
        fixInstruction: "'층별 계약 만기를 확인하고, 인근 공실률은 재임대 여건 참고 자료로 살피십시오'처럼 역할을 분리하십시오.",
      });
    }

    // INV-15 (S0/S1/S2): 내부 보류/프롬프트 문구 유출 차단 · 반말체(~다.) 차단 · 쉼표 공백 누락 · 21px 괄호 복합어
    const internalLeak = t.match(
      /게재를\s*보류|발행을\s*보류|근거가\s*없어|증명\s*불가|제공되지\s*않았습니다|지표가\s*불명확|내용이\s*불명확|확인이\s*어렵습니다/,
    );
    if (internalLeak) {
      push({
        slotId: s.slotId,
        invariantId: "INV-15",
        severity: "S0",
        exactQuote: t.slice(0, 44),
        message: `내부 검증·보류·불명확 문구('${internalLeak[0]}')가 독자 본문에 유출됐습니다.`,
        fixInstruction: "불명확·보류 문구를 즉시 제거하고 허용 Fact에 명시된 검증된 기관·수치 사실 1문장으로 교체하십시오.",
      });
    }
    if (
      (s.kind === "briefing" || s.kind === "factLine" || s.kind === "actionLine") &&
      (/(?:않았다|없었다|이었다|였다|됐다|치다|높다|낮다|크다|적다|많다|본다|한다|된다|있다|없다)\.$/.test(t) ||
        /\d+(?:\.\d+)?(?:%|%p|원|건|배|위)다\.$/.test(t))
    ) {
      push({
        slotId: s.slotId,
        invariantId: "INV-15",
        severity: s.kind === "factLine" ? "S0" : "S1",
        exactQuote: t.slice(-16),
        message: "독자 브리핑/이슈 본문에 평어체(반말 '~다.')가 혼입됐습니다.",
        fixInstruction: "모든 독자 문장은 반드시 정중한 격식체('~습니다.' / '~입니다.')로 종결하십시오.",
      });
    }
    if (/,(?=[가-힣A-Za-z])|(?<![0-9]),(?=[0-9])/.test(t)) {
      push({
        slotId: s.slotId,
        invariantId: "INV-15",
        severity: s.kind === "headline" || s.kind === "title" ? "S0" : "S1",
        exactQuote: t.slice(0, 32),
        message: "쉼표(,) 뒤에 공백이 누락됐습니다.",
        fixInstruction: "쉼표 뒤에 한 칸 띄어쓰기를 넣으십시오.",
      });
    }
    if (/[다요죠][.!?]+\s*입니다/.test(t)) {
      push({
        slotId: s.slotId,
        invariantId: "INV-15",
        severity: "S0",
        exactQuote: t.slice(-18),
        message: "문장 종결어미 뒤에 '입니다.'가 이중 결합('낮았습니다. 입니다.')되었습니다.",
        fixInstruction: "뒤에 덧붙은 '입니다.'를 제거해 단일 완결 문장으로 끝맺으십시오.",
      });
    }
    if (
      (s.kind === "headline" || s.kind === "title") &&
      (/\s(?:밑|위|밖|안|앞|뒤|폭|률|세|건|억|조)$/.test(t.trim()) ||
        (s.kind === "headline" && /,\s*(?:금리|오피스|상가|통건물|공실|세제|대출|거래|비교|분석)$/.test(t.trim())))
    ) {
      push({
        slotId: s.slotId,
        invariantId: "INV-15",
        severity: "S0",
        exactQuote: t,
        message: "제목 끝이 글자 수 압축으로 절단('평균 밑', ', 금리' 등)된 비문입니다.",
        fixInstruction: "절단 없이 완결된 체언형 헤드라인으로 고치십시오(예: '영등포 오피스 공실 4.74%, 변수는 금리' 또는 '영등포·당산 오피스 공실, 서울 평균 하회').",
      });
    }
    if (s.kind === "headline" && !/\d/.test(t) && Array.from(t.trim()).length < 18) {
      push({
        slotId: "headline",
        invariantId: "INV-16",
        severity: "S0",
        exactQuote: t,
        message: "표지 제목이 수치와 판단 없는 단순 주제 나열입니다.",
        fixInstruction: "16~24자 이내로 핵심 수치와 대비/판단을 담으십시오(예: '테헤란로 공실 3.90%, 논현·도산 9.28%').",
      });
    }
    if (s.kind === "headline" && /분당역세권/.test(ctx) && /(?<!분당)역세권\s*10\.91%/.test(t)) {
      push({
        slotId: "headline",
        invariantId: "INV-15",
        severity: "S1",
        exactQuote: t,
        message: "공식 상권명 '분당역세권'을 일반명사 '역세권'으로 축약했습니다.",
        fixInstruction: "'판교 4.10%, 분당역세권 10.91%'처럼 공식 상권명을 살려 23자 이내로 쓰십시오.",
      });
    }
    const crammedNum = t.match(/20\d\d~20\d\d\s+[가-힣]|\d+조\d{4}억|약\d+(?:\.\d+)?조원/);
    if (crammedNum) {
      push({
        slotId: s.slotId,
        invariantId: "INV-15",
        severity: "S0",
        exactQuote: crammedNum[0],
        message: `글자 수를 줄이려 연도 단위('년')나 금액 쉼표·띄어쓰기를 생략('${crammedNum[0]}')했습니다.`,
        fixInstruction: "'2027~2031년', '11조 7,427억 원', '약 10.5조 원'처럼 표준 한국어 숫자·단위 띄어쓰기를 복원하십시오.",
      });
    }
    const tightKorPct = t.match(/[가-힣]\d+\.\d+%/);
    if (tightKorPct) {
      push({
        slotId: s.slotId,
        invariantId: "INV-15",
        severity: "S1",
        exactQuote: tightKorPct[0],
        message: `한글과 수치('${tightKorPct[0]}') 사이 띄어쓰기가 누락됐습니다.`,
        fixInstruction: `한글과 숫자 사이에 공백을 넣으십시오(예: '${tightKorPct[0].replace(/([가-힣])(\d)/, "$1 $2")}').`,
      });
    }
    if (/분당역세권/.test(ctx) && /분당역(?!세권)/.test(t)) {
      push({
        slotId: s.slotId,
        invariantId: "INV-15",
        severity: "S0",
        exactQuote: "분당역",
        message: "공식 상권명 '분당역세권'을 존재하지 않는 역명 '분당역'으로 임의 축약했습니다.",
        fixInstruction: "반드시 원문 공식 상권명 그대로 '분당역세권'으로 복원하십시오.",
      });
    }
    if (/닮은\s*개별/.test(t)) {
      push({
        slotId: s.slotId,
        invariantId: "INV-15",
        severity: "S2",
        exactQuote: "닮은 개별",
        message: "어색한 번역투 표현('닮은 개별')이 사용됐습니다.",
        fixInstruction: "'비슷한 개별' 또는 '유사한 개별'로 교체하십시오.",
      });
    }
    if (
      s.kind === "title" &&
      /^(?:한국부동산원|부동산원|한국은행|OECD(?:\s*집계)?|국회예산정책처|부동산플래닛|CBRE\s*코리아)(?:\s*조사)?[,\s]/.test(t)
    ) {
      push({
        slotId: s.slotId,
        invariantId: "INV-15",
        severity: "S1",
        exactQuote: t,
        message: "이슈 제목이 통신사식 기관명 머리말('한국부동산원,', '한국은행,' 등)로 시작해 독자 임팩트가 약합니다.",
        fixInstruction:
          "기관명 머리말을 빼고 권역·지표·핵심 변화를 앞세운 A급 경제지 체언형 헤드라인(예: '강남권 오피스 공실 양극화, 테헤란로 vs 논현', '기준금리 연 3.25% 인상, 인수 금융 부담', '개정세법 5년 세수 11.7조 순증 추계')으로 고치십시오.",
      });
    }
    if (s.kind === "headline" && /^(?:20)?\d\d년\s*[1-4]분기\s+/.test(t)) {
      push({
        slotId: "headline",
        invariantId: "INV-15",
        severity: "S0",
        exactQuote: t,
        message: "표지 제목이 공문서식 '26년/2026년 3분기' 연도·분기 접두어로 시작해 훅이 깨집니다.",
        fixInstruction: "연도·분기 접두어를 빼고 권역·지표·핵심 대비(예: '성수 공실 4.37%, 청담 26.40%')로 간결하게 쓰십시오.",
      });
    }
    if ((s.kind === "headline" || s.kind === "title") && (/</.test(t) || />/.test(t) || /[\u4E00-\u9FFF]/.test(t) || /(?<!%)\b\d+\.\d+·\d+\.\d+%/.test(t))) {
      push({
        slotId: s.slotId,
        invariantId: "INV-15",
        severity: "S0",
        exactQuote: t,
        message: "제목에 수학 부등호('<'/'>'), 한자('韓'), 또는 '%' 단위가 빠진 복합 수치('3.90·9.28%')가 쓰였습니다.",
        fixInstruction: "부등호·한자 없이 완전한 한국어와 '%' 단위(예: '성수 공실 4.37%, 청담 26.40%' 또는 '테헤란로 3.90%, 논현·도산 9.28%')로 쓰십시오.",
      });
    }
    if ((s.kind === "headline" || s.kind === "title") && /(?:참고값|참고치)/.test(t)) {
      push({
        slotId: s.slotId,
        invariantId: "INV-15",
        severity: "S0",
        exactQuote: t,
        message: "제목에 내부 메타 태그('참고값'/'참고치')가 노출됐습니다.",
        fixInstruction: "제목에서 ', 참고값'을 삭제하고 '성동구 통건물 잠정 5건(직전 6건)'처럼 사실 표현만 남기십시오.",
      });
    }
    if ((s.kind === "headline" || s.kind === "title") && /\d+층\s+안(?=\s|수정|조건부|가결|$)/.test(t)) {
      push({
        slotId: s.slotId,
        invariantId: "INV-15",
        severity: "S1",
        exactQuote: t,
        message: "제목에 '33층 안'처럼 어색한 공문서 약어가 쓰였습니다.",
        fixInstruction: "'33층 계획안' 또는 '33층 공동주택안'으로 자연스럽게 붙여 쓰십시오.",
      });
    }
    if (isXlarge && (s.kind === "briefing" || s.kind === "factLine" || s.kind === "actionLine")) {
      const parenCompound = t.match(/[가-힣]{3,}\([^)]{1,14}\)[은는이가을를의로와과도만]?/);
      if (parenCompound && measureVisualChars(parenCompound[0]) > V9_VISUAL_BUDGET.senior21pxToken.maxUnspacedTokenChars) {
        push({
          slotId: s.slotId,
          invariantId: "INV-15",
          severity: "S2",
          exactQuote: parenCompound[0],
          message: `21px 큰글씨에서 괄호 복합어('${parenCompound[0]}')가 줄바꿈 구멍과 8줄 팽창을 유발합니다.`,
          fixInstruction: "괄호를 풀어 짧은 평서문으로 분해하십시오(예: '기업대출금리는 잠정 연 4.55%입니다').",
        });
      }
    }
    for (const lex of V9_LEXICON_REPLACEMENTS) {
      const mLex = t.match(lex.bad);
      if (mLex) {
        push({
          slotId: s.slotId,
          invariantId: "INV-15",
          severity: "S2",
          exactQuote: mLex[0],
          message: `비표준 어휘('${mLex[0]}')가 사용됐습니다.`,
          fixInstruction: `표준 현업 어휘 '${lex.standard}'로 교체하십시오.`,
        });
      }
    }
    // 브리핑에 출처 없는 공통 당부문 / 빈 산출 문장 차단
    if (s.kind === "briefing") {
      if (/계약별\s*법적\s*증액\s*제한과\s*주변\s*시세를\s*함께\s*확인/.test(t)) {
        push({
          slotId: s.slotId,
          invariantId: "INV-15",
          severity: "S1",
          exactQuote: t.slice(0, 36),
          message: "시장 브리핑 칸에 출처 없는 공통 당부문이 들어갔습니다.",
          fixInstruction: "기관명이나 법령 기준(예: 상가임대차법 환산보증금 9억 원 기준) 또는 원천 기사 수치가 담긴 사실 문장으로 교체하십시오.",
        });
      }
      const maxBriefLine = isXlarge ? 54 : 58;
      if (Array.from(t).length > maxBriefLine) {
        push({
          slotId: s.slotId,
          invariantId: "INV-15",
          severity: Array.from(t).length > maxBriefLine + 8 ? "S0" : "S1",
          exactQuote: t.slice(0, 36),
          message: `브리핑 한 줄이 ${Array.from(t).length}자로 상한(${maxBriefLine}자)을 초과했습니다.`,
          fixInstruction: `반드시 1문장 ${maxBriefLine - 4}자 이내로 간결하게 압축하십시오(2문장 금지).`,
        });
      }
      if (/대표값을\s*산출하지\s*않았습니다/.test(t) && !/참고\s*중앙값|건뿐/.test(t)) {
        push({
          slotId: s.slotId,
          invariantId: "INV-15",
          severity: "S2",
          exactQuote: t.slice(0, 36),
          message: "브리핑 한 칸이 산출 불가 안내로만 비어 있습니다.",
          fixInstruction: "최근 3개월 참고 중앙값 또는 표본 건수 한계를 시장 정보와 함께 담으십시오.",
        });
      }
      if (
        /(?:공실(?:률)?(?:은|이)?\s+[^.\n]{0,28}(?:낮았습니다|낮습니다|낮은\s*수준입니다|높았습니다|높습니다|높은\s*수준입니다|두\s*자릿수입니다)|저공실입니다)\.?$/u.test(
          t,
        ) &&
        !/\d+(?:\.\d+)?%|\d+(?:\.\d+)?%p|\d+(?:\.\d+)?배|절반/.test(t) &&
        (!/보다|대비|평균/.test(t) ||
          /오피스[^.\n]{0,18}상가보다|상가[^.\n]{0,18}오피스보다/.test(t))
      ) {
        push({
          slotId: s.slotId,
          invariantId: "INV-15",
          severity: "S1",
          exactQuote: t.slice(0, 42),
          message: "브리핑 공실 문장에 구체 수치(%)나 동일 자산군 비교 기준이 없어 정보 밀도가 비어 있습니다.",
          fixInstruction:
            "표지에 쓰지 않은 다른 카드의 구체 수치(예: '판교테크노밸리 오피스 공실률은 4.10%입니다.', '강남권 테헤란로 오피스 공실률은 3.90%입니다.', '서울 오피스 평균 5.38%보다 낮습니다.')로 34~42자 사실 문장을 쓰십시오.",
        });
      }
      if (
        ctx.length > 40 &&
        (() => {
          const strippedMetricCheck = t
            .replace(/20\d{2}년/g, "")
            .replace(/\d{1,2}(?:분기|월|일|년물)/g, "");
          return (
            !/\d+(?:\.\d+)?(?:%|%p|bp|원|조|억|만|건|층|위|배|가구|㎡|평|m)|절반/.test(
              strippedMetricCheck,
            ) ||
            /공실(?:률)?(?:은|이)?\s*컸습니다|차입\s*비용을\s*보여줍니다|흐름을\s*보여줍니다|배경을\s*설명했습니다/.test(
              t,
            )
          );
        })()
      ) {
        push({
          slotId: s.slotId,
          invariantId: "INV-15",
          severity: "S1",
          exactQuote: t.slice(0, 42),
          message: "브리핑 문장에 실제 통계·금액·건수 수치가 빠졌거나('차입 비용을 보여줍니다'/'공실은 컸습니다') 추상 서술만 남았습니다.",
          fixInstruction:
            "반드시 표지에 쓰지 않은 본문 이슈의 구체 수치(예: '11월 기준금리는 0.25%p 오른 연 3.25%입니다.', '청담 중대형 상가 공실률은 26.40%입니다.', '서울 중대형 상가 평균 공실률은 9.90%입니다.')를 담은 32~42자 사실 문장으로 쓰십시오.",
        });
      }
      if (
        /오피스\s*공실(?:률)?(?:은|이)?[^.\n]{0,30}상가(?:의|\s*공실(?:률)?|\s*평균)?\s*(?:\(?\d+\.\d+%\)?)?보다\s*(?:낮|높)|상가\s*공실(?:률)?(?:은|이)?[^.\n]{0,30}오피스(?:의|\s*공실(?:률)?|\s*평균)?\s*(?:\(?\d+\.\d+%\)?)?보다\s*(?:낮|높)/.test(
          t,
        )
      ) {
        push({
          slotId: s.slotId,
          invariantId: "INV-07",
          severity: "S0",
          exactQuote: t.slice(0, 44),
          message: "오피스 공실률과 상가 공실률을 서로 다른 모집단·자산유형 간 직접 우열 비교('~보다 낮습니다/높습니다')했습니다.",
          fixInstruction:
            "동일 자산유형 평균(예: '여의도 오피스 공실률은 1.19%로 서울 오피스 평균(5.38%)보다 낮습니다.' 또는 '영등포역 중대형 상가 공실률은 17.45%로 당산역(7.92%)보다 높습니다.')과 비교하십시오.",
        });
      }
      if (/(?:봤|왔|갔|냈|됐|했|났|졌|썼|뒀)다(?=[.!?]|\s|$)/.test(t)) {
        push({
          slotId: s.slotId,
          invariantId: "INV-03",
          severity: "S0",
          exactQuote: t.slice(0, 44),
          message: "경어체('~습니다/~입니다') 지면에 평서 반말 종결어미('~봤다./~했다.')가 혼입됐습니다.",
          fixInstruction: "모든 문장을 정중한 경어체('~봤습니다./~추계했습니다.')로 통일하십시오.",
        });
      }
    }
    if ((s.kind === "headline" || s.kind === "briefing") && /분당역세권\s*공실/.test(t) && !/오피스|중대형\s*상가/.test(t)) {
      push({
        slotId: s.slotId,
        invariantId: "INV-07",
        severity: "S0",
        exactQuote: t.slice(0, 44),
        message: "'분당역세권 공실'에 자산유형('중대형 상가' 또는 '오피스')이 빠져 모집단이 불명확합니다.",
        fixInstruction: "'분당역세권 중대형 상가 공실 0.60%' 또는 '분당역세권 오피스 공실 10.91%'로 자산유형을 명시하십시오.",
      });
    }
    if (
      s.kind === "headline" &&
      /(\d+(?:\.\d+)?%)(?:(?:\s*(?:와|과))?\s*격차)$/u.test(t) &&
      (t.match(/\d+(?:\.\d+)?%/g) ?? []).length === 1
    ) {
      push({
        slotId: "headline",
        invariantId: "INV-16",
        severity: "S0",
        exactQuote: t,
        message: "표지에 단일 수준 수치(%) 하나만 적고 비교 대상 없이 '격차'로 끝내 해당 수치가 격차(%p)인 것처럼 오독됩니다.",
        fixInstruction: "비교할 두 상권 수치를 함께 적거나('당산 7.92%·영등포역 17.45% 격차') 단일 지표 표기('영등포역 중대형 상가 공실 17.45% 집계')로 완결하십시오.",
      });
    }
    if (s.kind === "briefing") {
      if (/종부세\s*대상에서\s*제외됩니다/.test(t)) {
        push({
          slotId: s.slotId,
          invariantId: "INV-15",
          severity: "S1",
          exactQuote: t.slice(0, 42),
          message: "브리핑 칸에 시황 뉴스 대신 일반 세법 상식 문장이 들어갔습니다.",
          fixInstruction:
            "이 호의 세제 기사 출처 사실(예: '국회예산정책처는 5년간 세수 11.7조 원 순증을 추계했습니다.')을 34~42자로 서술하십시오.",
        });
      }
      if (
        edition.cadence === "monthly" &&
        /10월[^.\n]{0,24}4\.55%[^.\n]{0,24}11월[^.\n]{0,18}3\.25%/.test(t)
      ) {
        push({
          slotId: s.slotId,
          invariantId: "INV-07",
          severity: "S0",
          exactQuote: t.slice(0, 44),
          message: "10월 기업대출금리(연 4.55%)와 11월 기준금리(연 3.25%)를 한 줄에 병치해 허위 스프레드(1.30%p) 오독을 유발합니다.",
          fixInstruction: "차트 2와 동일하게 동월 기준으로 '10월 기업대출금리는 잠정 연 4.55%(동월 기준 연 3.00%)입니다.'처럼 쓰십시오.",
        });
      }
      if (
        /11월[^.\n]{0,16}기준금리[^.\n]{0,16}3\.25%/.test(t) &&
        !/인상|상향|올랐|올렸|0\.25%p/.test(t)
      ) {
        push({
          slotId: s.slotId,
          invariantId: "INV-15",
          severity: "S1",
          exactQuote: t.slice(0, 44),
          message: "11월 기준금리(연 3.25%) 브리핑에 핵심 변화 사실인 '0.25%p 인상'이 빠져 뉴스 가치가 떨어집니다.",
          fixInstruction: "'한국은행은 11월 기준금리를 연 3.25%로 0.25%p 인상했습니다.'로 인상 폭을 명시하십시오.",
        });
      }
      if (
        regionStr &&
        !/서울\s*전체|seoul_all/i.test(regionStr) &&
        /^(?:한국부동산원[^.\n]{0,18})?(?:20\d{2}년\s*)?(?:[1-4]분기\s*)?(?:서울|경기|전국)\s*(?:중대형\s*상가|소규모\s*상가|상가|오피스)\s*(?:평균\s*)?공실(?:률)?(?:은|이)\s*(?:평균\s*)?\d+\.\d+%입니다\.?$/.test(
          t.replace(/\u00A0/g, " "),
        )
      ) {
        push({
          slotId: s.slotId,
          invariantId: "INV-15",
          severity: "S1",
          exactQuote: t.slice(0, 44),
          message: "권역 브리핑 줄에 광역 평균 공실률만 적고 대상 권역 상권의 비교 수치가 빠져 단독 문장으로 비교가 성립하지 않습니다.",
          fixInstruction: "대상 권역 상권명과 평균 비교(예: '분당역세권 중대형 상가 공실률은 경기 평균(11.97%)을 크게 밑돕니다.')를 한 문장에 함께 담으십시오.",
        });
      }
    }
    // 표지 제목 길이 상한 (R2.2 단일 규격: 일간 <= 23자, 주간·월간 <= 26자)
    const coverLimit = edition.cadence === "daily" ? 23 : 26;
    if (s.kind === "headline" && Array.from(t).length > coverLimit) {
      push({
        slotId: "headline",
        invariantId: "INV-15",
        severity: "S1",
        exactQuote: t.slice(0, 32),
        message: `표지 제목이 ${Array.from(t).length}자로 상한(${coverLimit}자)을 초과했습니다.`,
        fixInstruction: `연도·불필요한 수식어를 줄이고 ${coverLimit - 2}자 이내의 임팩트 체언형으로 압축하십시오.`,
      });
    }
    // 이슈 제목 3줄 방지 (15px <= 32자, 21px <= 27자)
    const titleMax = isXlarge ? 27 : 32;
    if (s.kind === "title" && Array.from(t).length > titleMax) {
      push({
        slotId: s.slotId,
        invariantId: "INV-15",
        severity: "S2",
        exactQuote: t.slice(0, 32),
        message: `이슈 제목이 ${Array.from(t).length}자로 상한(${titleMax}자)을 초과해 390px에서 3줄로 꺾입니다.`,
        fixInstruction: `${titleMax - 4}자 이내의 임팩트 체언형으로 압축하십시오.`,
      });
    }
  }

  // ── INV-15 (S1): 상단 브리핑 3줄 간 동일 사건 중복 차단 ──
  for (let i = 0; i < bullets.length; i += 1) {
    for (let j = i + 1; j < bullets.length; j += 1) {
      const a = bullets[i] ?? "";
      const b = bullets[j] ?? "";
      const tokA = new Set(a.match(/[가-힣A-Za-z0-9]{2,}/g) ?? []);
      const tokB = new Set(b.match(/[가-힣A-Za-z0-9]{2,}/g) ?? []);
      let inter = 0;
      for (const tk of tokA) if (tokB.has(tk)) inter += 1;
      const union = tokA.size + tokB.size - inter;
      const jaccard = union > 0 ? inter / union : 0;
      const sameBokEvent =
        (/기준금리/.test(a) && /기준금리/.test(b)) ||
        (/한국은행/.test(a) && /한국은행/.test(b) && /11월\s*26일|기준금리/.test(a) && /11월\s*26일|기준금리/.test(b));
      if (jaccard >= 0.45 || sameBokEvent) {
        push({
          slotId: `briefing[${j}]`,
          invariantId: "INV-15",
          severity: "S1",
          exactQuote: b.slice(0, 42),
          message: `브리핑 ${j + 1}번 줄이 브리핑 ${i + 1}번 줄과 동일 사건을 중복 서술했습니다.`,
          fixInstruction: "이미 다룬 사건 대신 이 호의 다른 이슈(실거래·대출금리·세제 등)의 독립된 출처 사실 1문장으로 교체하십시오.",
        });
      }
    }
  }

  // ── INV-16 (S0): 표지 % 수치 ↔ 본문(unitIssues) 근거 앵커 + 표지 % 종결 전면 차단 + 매달린 꼬리 차단 ──
  const headlinePcts = Array.from(new Set(edition.headline.match(/\d+\.\d+%/g) ?? []));
  if (/\d+(?:\.\d+)?\s*(?:%포인트|%p|%)$/.test(edition.headline.trim())) {
    push({
      slotId: "headline",
      invariantId: "INV-16",
      severity: "S0",
      exactQuote: `${edition.headline} (% 종결)`,
      message: "표지 제목이 수치('%' 또는 '%p')로 끝나 서술·판단어가 절단된 미완성 헤드라인입니다.",
      fixInstruction: "반드시 '성수 중대형 상가 공실 4.37%, 서울 하회' 또는 '분당역세권 중대형 상가 0.60% 저공실'처럼 명사·판단어로 완결하십시오.",
    });
  } else if (
    headlinePcts.length >= 1 &&
    !/(?:공실|저공실|고공실|금리|수익률|비중|인상|인하|하락|상승)/.test(edition.headline)
  ) {
    push({
      slotId: "headline",
      invariantId: "INV-16",
      severity: "S1",
      exactQuote: edition.headline,
      message: "표지 제목에 % 수치만 있고 무엇의 지표('공실'/'금리' 등)인지 지표 명사가 빠져 수익률·공실률이 혼동됩니다.",
      fixInstruction: "반드시 '공실' 또는 '금리' 지표 명사를 포함하십시오(예: '판교테크노밸리 오피스 공실 4.10% 양호', '압구정 중대형 상가 공실 4.87% 양호').",
    });
  }
  if (
    /저공실·|고공실·|\d+\.\d+%\s*주목$|\d+\.\d+%(?:와|과)\s*(?:운영|관리|선별)$|\d+\.\d+%(?:의)?\s*(?:운영|관리|선별|점검|판단)\s*(?:기준|포인트|관점)$|\d+\.\d+%,?\s*(?:권역|입지|상권)\s*격차$|\d+\.\d+%,\s*(?:서울|경기)(?:\s*평균)?(?:과|와)\s*격차$|\d+\.\d+%,\s*(?:방어|대응|대비|관리|점검)$|\d+\.\d+%의\s*(?:부담|주의|우려|리스크)$|\d+\.\d+%(?:와|과)\s*\d+\.\d+%|,\s*(?:선별|입지별|권역별|상권별|업종별|세\s*부담|(?:입지별|권역별|상권별|업종별|상가)\s*(?:운영|관리|선별)|(?:상가|오피스|금리|임대|세제|공실)\s*(?:부담|주의|우려|강세|약세))$/.test(
      edition.headline.trim(),
    )
  ) {
    push({
      slotId: "headline",
      invariantId: "INV-16",
      severity: "S0",
      exactQuote: edition.headline,
      message: "표지에 '저공실·서울 평균' 비문, 의미 없는 '주목' 꼬리, 절단된 ', 선별'/', 입지별'/', 상가 부담' 꼬리, 또는 방향 없는 '%의 운영 기준'·'권역 격차'·'서울과 격차' 꼬리가 쓰여 오독을 유발합니다.",
      fixInstruction: "'성수 중대형 상가 공실 4.37%, 서울 하회', '압구정 중대형 상가 공실 4.87% 양호', '여의도 오피스 공실 1.19%, 서울 평균 하회'처럼 방향(하회·상회·양호·고공실)이 있는 판단어로 완결하십시오.",
    });
  }
  if (
    (/공실[^.\n]{0,14}\d+\.\d+%\s*보합$/.test(edition.headline.trim()) && !/전분기|보합/.test(ctx)) ||
    /성수(?!동1가)[^.\n]{0,16}1억\s*5,?975만|1억5975만원/.test(edition.headline.trim())
  ) {
    push({
      slotId: "headline",
      invariantId: "INV-16",
      severity: "S0",
      exactQuote: edition.headline,
      message: "단일 분기 스냅샷에 시계열 추세어('보합')를 붙였거나 '성수동1가' 한정어·금액 띄어쓰기가 누락된 표지입니다.",
      fixInstruction: "'당산역 중대형 상가 7.92%, 영등포역 하회' 또는 '성수 중대형 상가 공실 4.37%, 서울 하회'처럼 원문 근거와 일치하는 표지를 쓰십시오.",
    });
  }
  if (
    /(?:성수|분당역세권|판교테크노밸리|압구정|청담|테헤란로|논현|여의도|영등포역|당산역|잠실·?송파|망원|홍대)/.test(
      edition.headline,
    ) &&
    headlinePcts.length === 1 &&
    (headlinePcts[0] === "9.90%" || headlinePcts[0] === "5.38%" || headlinePcts[0] === "11.97%")
  ) {
    push({
      slotId: "headline",
      invariantId: "INV-16",
      severity: "S0",
      exactQuote: edition.headline,
      message: "표지에 세부 권역명을 내걸면서 정작 수치는 광역 평균(9.90%/5.38%/11.97%) 하나만 적어 해당 권역 수치로 오독됩니다.",
      fixInstruction: "반드시 해당 권역의 자체 실측 수치(예: '성수 중대형 상가 공실 4.37%, 서울 하회')를 표지에 적으십시오.",
    });
  }
  if (
    (/→|잠정\s*\d+건/.test(edition.headline) ||
      (edition.cadence !== "monthly" && /통건물\s*(?:계약|거래|신고)\s*\d+건/.test(edition.headline))) &&
    ctx.length > 40 &&
    /\d+\.\d+%/.test(ctx)
  ) {
    push({
      slotId: "headline",
      invariantId: "INV-16",
      severity: edition.cadence !== "monthly" ? "S0" : "S1",
      exactQuote: edition.headline,
      message: "신고기한 내 미신고 지연이 있는 45일 잠정 거래건수('잠정' 생략 포함)나 화살표('→')를 표지 훅으로 사용해 확정 통계로 오독됩니다.",
      fixInstruction: "확정 공실률·금리·인허가 팩트를 표지에 배치하십시오(예: '성수 중대형 상가 공실 4.37%, 서울 하회').",
    });
  }
  if (
    /\d+\.\d+%\s+공실(?:$|[,·\s])/.test(edition.headline) ||
    /^[가-힣·()]+\s+대비\s+/.test(edition.headline) ||
    /^(?:오피스|중대형\s*상가|상가)\s*격차,\s*/.test(edition.headline) ||
    /,\s*(?:분당은\s*선별|유지\s*부담|대출\s*부담|조달\s*부담|[가-힣·()]+\s*(?:중대형\s*)?(?:상가|오피스|통건물))$/.test(
      edition.headline.trim(),
    )
  ) {
    push({
      slotId: "headline",
      invariantId: "INV-16",
      severity: "S1",
      exactQuote: edition.headline,
      message: "표지 어순이 어색하거나('4.87% 공실'), 상대 수치가 없는 '대비/격차,' 또는 서술어 없는 명사구(', 영등포역 상가'/'분당은 선별'/'유지 부담')로 끊겼습니다.",
      fixInstruction: "'압구정 중대형 상가 공실 4.87% 양호', '논현·도산대로 오피스 공실 9.28% 고공실', '여의도 오피스 공실 1.19%, 서울 평균 하회'처럼 자연스러운 한국어 어순과 완결 비교로 쓰십시오.",
    });
  }
  if (/\d+\.\d+%\s+\d+\.\d+%/.test(edition.headline)) {
    push({
      slotId: "headline",
      invariantId: "INV-16",
      severity: "S1",
      exactQuote: edition.headline,
      message: "표지에 두 % 수치가 구분자 없이 공백만으로 나열('4.87% 26.40%')돼 가독성이 떨어집니다.",
      fixInstruction: "'압구정 4.87%·청담 26.40% 상가 격차'처럼 세부 상권명과 가운뎃점/쉼표·명사 종결로 정돈하십시오.",
    });
  }
  if (
    /강남·?서초\s+(?:압구정|청담|테헤란로|논현|역삼|삼성)|분당·?판교\s+(?:판교|분당역세권)|송파·?강동\s+(?:잠실|천호|문정)|마포·?용산\s+(?:홍대|망원|한남)/.test(
      edition.headline,
    )
  ) {
    push({
      slotId: "headline",
      invariantId: "INV-16",
      severity: "S1",
      exactQuote: edition.headline,
      message: "표지에 광역 권역명과 세부 상권명이 중복 표기돼 글자 예산을 낭비하고 어색합니다.",
      fixInstruction:
        "광역 접두어('강남·서초' 등)를 빼고 세부 상권명과 자산유형·대비를 선명하게 쓰십시오(예: '압구정·청담 상가 공실 21.5%p 격차', '테헤란로 오피스 3.90%, 논현 9.28%').",
    });
  }
  if (/임대료\s*조정|가격\s*조정/.test(edition.headline) && !/임대료\s*조정|가격\s*조정/.test(ctx)) {
    push({
      slotId: "headline",
      invariantId: "INV-16",
      severity: "S1",
      exactQuote: edition.headline,
      message: "본문 근거에 없는 '임대료/가격 조정'(시장 하락 어감)을 표지에 임의 삽입했습니다.",
      fixInstruction: "원문 사실에 부합하는 자산유형·공실·거래 대비 표현(예: '분당역세권 상가 공실 0.60% 초저공실')으로 바꾸십시오.",
    });
  }
  if (
    /(?:성수|성동|강남|서초|송파|강동|분당|판교|여의도|영등포|마포|용산|종로|중구)[^\n]{0,18}(?:(?:와|과)|,\s*)(?:종부세|상속세|증여세|개정세법)/.test(
      edition.headline,
    ) ||
    /[가-힣]\s*거래와\s/.test(edition.headline)
  ) {
    push({
      slotId: "headline",
      invariantId: "INV-16",
      severity: "S1",
      exactQuote: edition.headline,
      message: "지역 지표와 전국 세제 추계를 한 표지에 병렬 결합해 지역 세금처럼 오독되거나 수치 없는 '거래와'가 쓰였습니다.",
      fixInstruction: "권역 내 실거래 건수·공실 대비만으로 완결된 표지를 쓰십시오(예: '성동 통건물 잠정 5건·성수 공실 4.37%').",
    });
  }
  if (
    /\d+\.\d+%\s*선별$|,\s*(?:운영\s*주목|여건\s*점검|통건물\s*여건\s*점검)$/.test(edition.headline.trim())
  ) {
    push({
      slotId: "headline",
      invariantId: "INV-16",
      severity: "S1",
      exactQuote: edition.headline,
      message: "표지 끝맺음이 모호한 추상어('4.87% 선별', '운영 주목', '여건 점검')로 끝나 핵심 대비 훅이 약합니다.",
      fixInstruction: "구체적인 비교 상권 수치나 명확한 판단('압구정 상가 공실 4.87%, 청담 26.40%' 또는 '분당역세권 중대형 상가 0.60% 저공실')으로 쓰십시오.",
    });
  }
  if (
    /^강남·?서초\s+공실\s+\d+\.\d+%\s*(?:대비|vs|,)\s*\d+\.\d+%/.test(edition.headline) &&
    !/테헤란로|논현|도산|압구정|청담/.test(edition.headline)
  ) {
    push({
      slotId: "headline",
      invariantId: "INV-16",
      severity: "S1",
      exactQuote: edition.headline,
      message: "표지의 두 공실 수치가 각각 어느 세부 권역·자산인지 드러나지 않습니다.",
      fixInstruction: "'테헤란로 오피스 3.90%, 논현 9.28%'처럼 세부 상권명과 자산유형을 명시하십시오.",
    });
  }
  if (
    edition.toneStance === "negative" &&
    /\d+(?:\.\d+)?%\s*미만\s*전망|금리\s*(?:하락|완화)\s*전망/.test(edition.headline)
  ) {
    push({
      slotId: "headline",
      invariantId: "INV-10",
      severity: "S1",
      exactQuote: edition.headline,
      message: "보수·리스크 점검(negative) 호 표지에 금리 하락 호재 전망을 내걸어 관점이 어긋났습니다.",
      fixInstruction: "고공실·대출금리 인상(연 3.25%/4.55%)·세 부담 등 점검이 필요한 리스크 지표를 표지 전면에 배치하십시오.",
    });
  }
  if (
    /분당역세권/.test(ctx) &&
    /0\.60%/.test(ctx) &&
    (/분당\s*공실\s*4\.10%/.test(edition.headline) || /(?<!분당)역세권\s*10\.91%/.test(edition.headline))
  ) {
    push({
      slotId: "headline",
      invariantId: "INV-16",
      severity: "S0",
      exactQuote: edition.headline,
      message: "상가(0.60%)와 함께 실리는 호의 표지에서 '판교'·'오피스' 및 공식 권역명 '분당역세권'이 축약돼 대상 자산과 권역이 모호합니다.",
      fixInstruction: "반드시 26자 이내 '판교 오피스 4.10%, 분당역세권 10.91%'로 자산 유형(오피스)과 공식 상권명을 명확히 표기하십시오.",
    });
  }
  const issuesAnchorHaystack = edition.unitIssues.map((u) => `${u.title ?? ""}\n${u.brief ?? ""}`).join("\n");
  const issue0Pcts = Array.from(new Set((edition.unitIssues[0]?.brief ?? "").match(/\d+\.\d+%/g) ?? []));
  for (const hPct of headlinePcts) {
    if (!issuesAnchorHaystack.includes(hPct)) {
      const targetAnchorHint =
        issue0Pcts.length > 0
          ? `표지 수치('${hPct}')를 본문 이슈 01(또는 관련 이슈 카드)에 직접 포함해 해설하거나, 표지를 이슈 01 핵심 수치(${issue0Pcts.join(", ")})와 일치시키십시오.`
          : `표지 헤드라인을 본문 이슈 카드에 실제 등장하는 타깃 권역 수치로 일치시키십시오.`;
      push({
        slotId: "headline",
        invariantId: "INV-16",
        severity: "S0",
        exactQuote: `${edition.headline} (이슈 카드 미등장: ${hPct})`,
        message: `표지에 내건 수치('${hPct}')가 브리핑에만 있고 본문 이슈 카드(unitIssues) 어디에도 없어 표지와 본문 이슈가 단절됐습니다.`,
        fixInstruction: targetAnchorHint,
      });
      if (edition.cadence === "monthly" && bullets.length >= 3 && issue0Pcts.length > 0 && !issue0Pcts.some((p) => edition.briefingBody.includes(p))) {
        push({
          slotId: "briefing[2]",
          invariantId: "INV-16",
          severity: "S0",
          exactQuote: bullets[2].slice(0, 36),
          message: `월간 브리핑 3번 줄이 표지·이슈 01 핵심 공실 수치(${issue0Pcts.join(", ")})와 연결되지 않았습니다.`,
          fixInstruction: `briefing[2]에 이슈 01의 핵심 권역 공실률(${issue0Pcts.join(", ")})과 서울 평균 비교 사실 1문장(36~48자)을 쓰십시오.`,
        });
      }
    }
  }
  if (/공실|대비/.test(edition.headline)) {
    const coverRegionGroups: ReadonlyArray<{ label: string; tokens: readonly string[] }> = [
      { label: "성수(뚝섬)", tokens: ["성수", "뚝섬"] },
      { label: "청담", tokens: ["청담"] },
      { label: "신사", tokens: ["신사"] },
      { label: "압구정", tokens: ["압구정"] },
      { label: "망원", tokens: ["망원"] },
      { label: "홍대·합정", tokens: ["홍대", "합정"] },
      { label: "천호", tokens: ["천호"] },
      { label: "여의도", tokens: ["여의도"] },
      { label: "영등포·당산", tokens: ["영등포", "당산"] },
      { label: "테헤란로", tokens: ["테헤란로"] },
      { label: "논현·도산", tokens: ["논현", "도산"] },
      { label: "잠실·송파", tokens: ["잠실", "송파"] },
      { label: "판교", tokens: ["판교"] },
      { label: "분당역세권", tokens: ["분당역세권"] },
    ];
    const isComparisonCover = /대비/.test(edition.headline);
    const vacancyIssues = edition.unitIssues.filter((u) => {
      const txt = `${u.title ?? ""}\n${u.brief ?? ""}`;
      return /공실/.test(txt) && /\d+\.\d+%/.test(txt);
    });
    const vacancyAnchorHaystack = vacancyIssues.map((u) => `${u.title ?? ""}\n${u.brief ?? ""}`).join("\n");
    if (isComparisonCover && vacancyIssues.length > 0) {
      for (const grp of coverRegionGroups) {
        const appearsInCover = grp.tokens.some((tok) => edition.headline.includes(tok));
        if (!appearsInCover) continue;
        const appearsInVacancyIssue = grp.tokens.some((tok) => vacancyAnchorHaystack.includes(tok));
        if (!appearsInVacancyIssue) {
          push({
            slotId: "headline",
            invariantId: "INV-16",
            severity: "S0",
            exactQuote: `${edition.headline} (공실 이슈 미언급: ${grp.label})`,
            message: `표지에 비교 축으로 내건 권역('${grp.label}')의 공실 수치가 본문 공실 이슈 카드에 없어 표지와 본문 비교가 엇갈립니다.`,
            fixInstruction: `표지 비교 권역('${grp.label}')과 해당 공실률(%)을 공실 이슈 카드에 함께 해설하거나, 표지를 실제 본문 공실 이슈의 비교 권역으로 일치시키십시오.`,
          });
        }
      }
    }
  }
  if (/공실과\s*무관/.test(edition.briefingBody) && bullets.length >= 3) {
    push({
      slotId: "briefing[2]",
      invariantId: "INV-15",
      severity: "S0",
      exactQuote: "공실과 무관",
      message: "공실 규칙을 우회하려고 종부세 문장에 '공실과 무관하게'를 억지 삽입했습니다.",
      fixInstruction: "종부세 대신 실제 권역 공실률 사실 1문장(예: 한국부동산원의 2026년 3분기 청담 중대형 상가 공실률은 26.40%였습니다.)으로 교체하십시오.",
    });
  }
  // 월간호 브리핑 1번 줄 지역 주어 의무화 (차트보다 먼저 노출되므로 권역 주어 필수)
  if (
    edition.cadence === "monthly" &&
    bullets.length > 0 &&
    !/(?:영등포|여의도|성동|성수|송파|강동|분당|판교|강남|서초|마포|용산|종로|중구|도심|서울)/.test(bullets[0])
  ) {
    push({
      slotId: "briefing[0]",
      invariantId: "INV-10",
      severity: "S0",
      exactQuote: bullets[0].slice(0, 42),
      message: "월간호 첫 줄 브리핑이 차트보다 위에 놓이는데 권역·자산 주어('영등포·여의도 통건물' 등)가 빠졌습니다.",
      fixInstruction: "반드시 '[권역명] 통건물 10월 거래는 N건이며...'처럼 권역과 자산 유형 주어로 시작하십시오.",
    });
  }

  // ── INV-REG-01 (S0): 권역 하드 격리 및 이종 자산 표지 병치 차단 ──
  const reqRegions = edition.preferredRegions ?? [];
  if (reqRegions.length > 0 && !reqRegions.some((r) => /서울\s*(?:전체|공통|전역)|seoul_all|all/i.test(r))) {
    const reqHay = reqRegions.join(" ");
    const allowedForeignChecks: ReadonlyArray<{
      key: string;
      allowRe: RegExp;
      detectRe: RegExp;
      label: string;
    }> = [
      {
        key: "bundang",
        allowRe: /분당|판교|정자|서현|성남|bundang/i,
        detectRe: /분당역세권|분당·?판교|판교테크노밸리|분당구|판교/,
        label: "분당·판교",
      },
      {
        key: "gbd",
        allowRe: /강남|서초|역삼|테헤란|논현|청담|압구정|반포|gbd/i,
        detectRe: /테헤란로|논현·?도산|논현동|역삼동|대치동|삼성동|서초동|반포동|신사동|청담|압구정|강남권\s*오피스|강남구|서초구/,
        label: "강남·서초(GBD)",
      },
      {
        key: "ybd",
        allowRe: /여의도|영등포|당산|문래|ybd/i,
        detectRe: /여의도\s*오피스|영등포·?당산/,
        label: "여의도·영등포(YBD)",
      },
      {
        key: "seongsu",
        allowRe: /성수|성동|서울숲|뚝섬|왕십리|seongsu/i,
        detectRe: /성수(?:\(뚝섬\)|\s*(?:중대형|상가|오피스|공실))|뚝섬\s*상권/,
        label: "성수·성동",
      },
      {
        key: "songpa",
        allowRe: /송파|잠실|문정|풍납|강동|천호|songpa/i,
        detectRe: /잠실·?송파|문정동|강동\s*천호/,
        label: "송파·강동",
      },
      {
        key: "mapo",
        allowRe: /마포|홍대|합정|서교|망원|용산|한남|이태원|mapo/i,
        detectRe: /마포권|망원역|서교동|홍대·?합정|용산\s*전자상가/,
        label: "마포·용산",
      },
      {
        key: "cbd",
        allowRe: /종로|중구|광화문|을지로|명동|도심|cbd/i,
        detectRe: /도심\(CBD\)|종로·?중구|광화문·을지로/,
        label: "종로·중구(CBD)",
      },
      {
        key: "seoul_outer",
        allowRe: /금천|구로|관악|강서|노원|도봉|강북|은평/,
        detectRe: /금천구|서서울미술관|구로구|관악구|노원구|도봉구|강북구|은평구/,
        label: "비대상 외곽 자치구",
      },
    ];
    if (isNonSeoulOnly) {
      for (const s of slots) {
        if (s.kind === "title" || s.kind === "factLine" || s.kind === "headline" || s.kind === "briefing") {
          const seoulCityPlanHit = s.text.match(/서울시\s*(?:도시·?건축|건축위|수정가결|조건부\s*가결)/);
          if (seoulCityPlanHit) {
            push({
              slotId: s.slotId,
              invariantId: "INV-REG-01",
              severity: "S0",
              exactQuote: seoulCityPlanHit[0],
              message: `비서울 권역(${reqRegions.join(", ")}) 호에 서울시 개별 도시계획 심의 기사가 혼입됐습니다.`,
              fixInstruction: `설정 권역(${reqRegions.join(", ")}) 또는 전국 거시(금리·세제) 자료로 교체하십시오.`,
            });
          }
        }
      }
    }
    for (const chk of allowedForeignChecks) {
      if (chk.allowRe.test(reqHay)) continue;
      for (const s of slots) {
        if (s.kind === "title" || s.kind === "factLine" || s.kind === "headline" || s.kind === "briefing") {
          const hit = s.text.match(chk.detectRe);
          if (!hit) continue;
          if ((s.kind === "title" || s.kind === "factLine") && /인접\s*권역\s*비교/.test(s.text)) {
            continue;
          }
          push({
            slotId: s.slotId,
            invariantId: "INV-REG-01",
            severity: "S0",
            exactQuote: hit[0],
            message: `설정 권역(${reqRegions.join(", ")})과 무관한 타 권역('${chk.label}') 지표가 유입됐습니다.`,
            fixInstruction: `설정 권역(${reqRegions.join(", ")}) 또는 서울 전체·거시(금리·세제) 자료로만 교체하십시오.`,
          });
        }
      }
    }
  }
  if (/성수[^.\n]{0,12}공실/.test(edition.headline) && /분당[^.\n]{0,12}공실|분당역세권/.test(edition.headline)) {
    push({
      slotId: "headline",
      invariantId: "INV-REG-01",
      severity: "S0",
      exactQuote: edition.headline,
      message: "표지에서 성수 상가 공실과 분당 오피스 공실 등 이종 자산·이격 권역을 직접 병치했습니다.",
      fixInstruction: "대상 권역 내부 대비 또는 동일 자산 유형 비교 표지로 교체하십시오.",
    });
  }

  // ── INV-14 & INV-15 길이/정렬 (이슈 내부 factLine↔actionLine, 세목 일치, 2문장 규격, 조건부 가결 보존) ──
  if (
    edition.cadence === "monthly" &&
    /공실/.test(edition.headline) &&
    !/공실/.test(edition.briefingBody) &&
    bullets.length > 0
  ) {
    const targetBriefSlot = bullets.length >= 3 ? "briefing[2]" : `briefing[${bullets.length - 1}]`;
    push({
      slotId: targetBriefSlot,
      invariantId: "INV-15",
      severity: "S0",
      exactQuote: (bullets[bullets.length >= 3 ? 2 : bullets.length - 1] ?? "").slice(0, 36),
      message: "월간 표지가 '공실' 지표인데 브리핑 3줄에 공실 설명이 0건이라 표지와 브리핑이 단절됐습니다.",
      fixInstruction: `${targetBriefSlot}에 표지 권역의 오피스/상가 공실 격차 사실 1문장을 명확히 연결하십시오(briefing[0]의 차트01 풀이는 유지).`,
    });
  }

  edition.unitIssues.forEach((u, idx) => {
    const rawSents = String(u.brief ?? "")
      .split(/(?<=[.!?])\s+/)
      .map((s) => s.trim())
      .filter(Boolean);
    const { factLine, actionLine } = splitTwoSentences(u.brief);
    const briefLen = Array.from(u.brief.trim()).length;
    const factLen = Array.from(factLine.trim()).length;
    const actionLen = Array.from(actionLine.trim()).length;
    const maxFact = isXlarge ? 66 : /11조/.test(factLine) ? 78 : 74;
    const maxAction = isXlarge ? 62 : 68;
    const maxBriefTotal = isXlarge ? 130 : 140;

    if (rawSents.length > 2) {
      push({
        slotId: `issues[${idx}].actionLine`,
        invariantId: "INV-15",
        severity: "S0",
        exactQuote: actionLine.slice(0, 42),
        message: `이슈 해설이 ${rawSents.length}문장으로 2문장 규격(사실 1문장 + 자문 1문장)을 초과했습니다.`,
        fixInstruction: "자문(actionLine)을 반드시 단일 1문장(60자 이내)으로 통합하십시오(중간 단문 분리 금지).",
      });
    }
    // 세목 일치 가드 (D1/W1/M4): factLine이 상속·증여세(2.4%)만 말했는데 actionLine이 종부세 별도합산 80억으로 점프 차단
    if (
      /상속·?증여세/.test(factLine) &&
      !/보유세|종부세|종합부동산세/.test(factLine) &&
      /별도합산|80억/.test(actionLine) &&
      !/보유\s*중\s*(?:부담할\s*)?(?:토지분\s*)?종부세/.test(actionLine)
    ) {
      push({
        slotId: `issues[${idx}].actionLine`,
        invariantId: "INV-09",
        severity: "S0",
        exactQuote: actionLine.slice(0, 44),
        message: "첫 문장은 상속·증여세(2.4%)인데 자문 문장이 세목 전환 설명 없이 종부세 별도합산(80억)으로 단절됐습니다.",
        fixInstruction:
          edition.audienceRole === "owner"
            ? "'승계를 계획하신다면 증여와 상속을 어떻게 나눌지, 건물 가액 평가 기준을 세무사와 미리 상의해 두시길 권합니다.'처럼 상속·증여세 자문으로 일치시키십시오."
            : "'장기 보유와 승계를 염두에 두신다면 계약 전에 개인·법인 취득 명의와 건물 가액 평가 기준을 세무사와 점검해 보시길 권합니다.'처럼 상속·증여세 자문으로 일치시키십시오.",
      });
    }
    // 성수동 11층 IT 업무시설: 원문의 '조건부 가결' 누락 + 기사 게재일(12월 4일)을 서울시 발표일로 오기 차단
    if (/성수동/.test(factLine) && /11층|560%/.test(factLine) && /조건부\s*가결/.test(ctx)) {
      if (!/조건부\s*가결/.test(factLine)) {
        push({
          slotId: `issues[${idx}].factLine`,
          invariantId: "INV-02",
          severity: "S0",
          exactQuote: factLine.slice(0, 44),
          message: "성수동2가 11층 IT 업무시설 계획의 핵심 행정 상태('조건부 가결')가 누락됐습니다.",
          fixInstruction:
            "'12월 4일 보도에 따르면 서울시는 성수동2가 11층 IT 업무시설(용적률 560%) 계획 변경안을 조건부 가결했습니다.'로 고치십시오.",
        });
      }
      if (/서울시는\s*(?:2026년\s*)?12월\s*4일/.test(factLine)) {
        push({
          slotId: `issues[${idx}].factLine`,
          invariantId: "INV-02",
          severity: "S0",
          exactQuote: factLine.slice(0, 36),
          message: "기사 발행일(12월 4일)을 서울시 발표일로 오표기했습니다.",
          fixInstruction: "'12월 4일 보도에 따르면 서울시는 ...'으로 보도 시점과 행정 주체를 구분하십시오.",
        });
      }
    }
    // 저공실(0.60%) 호재 뒤에 '공실 층' 또는 '무상임대/렌트프리/상권 매출' 오적용 자문 차단 (M4 issue[3])
    if (/0\.60%/.test(factLine) && /(?:공실\s*층|무상임대|렌트프리|상권[^.\n]{0,12}매출|업종별\s*매출)/.test(actionLine)) {
      push({
        slotId: `issues[${idx}].actionLine`,
        invariantId: "INV-14",
        severity: "S0",
        exactQuote: actionLine.slice(0, 44),
        message: "초저공실(0.60%) 임대인 우위 지표 뒤에 '공실 층'·'무상임대 조정'·원문에 없는 '상권 매출'을 연결해 앞뒤가 충돌합니다.",
        fixInstruction: "'공실이 거의 없는 상권인 만큼, 재계약 때 주변 임대료 시세와 견주어 임대 조건과 우량 업종 구성을 점검해 보실 만합니다.'로 바꾸십시오.",
      });
    }
    // D2: 제목이 '대형 거래 영향'인데 본문에 48%(삼성동 대형 거래 집중) 누락 차단
    if (/대형\s*거래\s*영향/.test(u.title) && /48%/.test(ctx) && !/48%|절반|대형\s*거래/.test(factLine)) {
      push({
        slotId: `issues[${idx}].factLine`,
        invariantId: "INV-16",
        severity: "S0",
        exactQuote: factLine.slice(0, 44),
        message: "제목에 '대형 거래 영향'을 내걸고도 본문 사실 문장에 48% 집중 근거가 빠졌습니다.",
        fixInstruction: "'부동산플래닛에 따르면 10월 서울 오피스빌딩 거래액은 8,815억 원으로 전월의 약 12배였고, 삼성동 대형 거래 1건이 48%를 차지했습니다.'로 쓰십시오.",
      });
    }
    // W2: '중대형 상가' 원문인데 factLine에서 '중대형' 생략 차단 + 성수 11층 actionLine 단순 키워드 동어반복 차단
    if (/중대형\s*상가/.test(ctx) && /(?<!중대형\s)(?<!소규모\s)(?<!집합\s)상가\s*공실률/.test(factLine)) {
      push({
        slotId: `issues[${idx}].factLine`,
        invariantId: "INV-04",
        severity: "S0",
        exactQuote: factLine.slice(0, 44),
        message: "통계 모집단('중대형 상가')에서 '중대형'이 누락돼 소규모 상가와 혼동됩니다.",
        fixInstruction: "반드시 '중대형 상가 공실률'로 표기하십시오.",
      });
    }
    if (/조건부\s*가결/.test(factLine) && /560%/.test(factLine) && /조건부\s*가결/.test(actionLine) && /560%/.test(actionLine)) {
      push({
        slotId: `issues[${idx}].actionLine`,
        invariantId: "INV-14",
        severity: "S1",
        exactQuote: actionLine.slice(0, 44),
        message: "자문 문장이 첫 문장의 '조건부 가결'과 '용적률 560%'를 그대로 동어반복해 실무 시사점이 없습니다.",
        fixInstruction: "'성수 일대 매물을 보신다면 가결 조건과 후속 인허가 진행 상황, 주변 오피스 공급 시점을 함께 확인해 보셔야 합니다.'로 고치십시오.",
      });
    }
    // M1/M3: factLine에서 이미 서울 평균 비교를 끝냈는데 actionLine에서 '서울 평균/공실률 비교' 순환 지시 차단 + 순수 공실 카드에 근거 없는 '상권 매출' 자문 차단
    if (/서울[^.\n]{0,14}(?:평균|9\.90%|5\.38%)/.test(factLine) && /서울(?:의)?\s*(?:중대형\s*상가\s*)?(?:평균|공실률)(?:과|을)\s*비교/.test(actionLine)) {
      push({
        slotId: `issues[${idx}].actionLine`,
        invariantId: "INV-14",
        severity: "S1",
        exactQuote: actionLine.slice(0, 44),
        message: "첫 문장에서 이미 서울 평균과 비교했는데 자문 문장에서 다시 서울 공실률과 비교하라고 반복했습니다.",
        fixInstruction: "'관심 건물이 잠실·송파 통계 권역에 드는지 주소로 확인하고, 1층 점포의 공실 기간과 평일·주말 유동 인구를 현장에서 살피는 편이 정확합니다.'로 고치십시오.",
      });
    }
    if (/공실률/.test(factLine) && !/매출|CBRE/i.test(factLine) && /상권\s*매출/.test(actionLine)) {
      push({
        slotId: `issues[${idx}].actionLine`,
        invariantId: "INV-14",
        severity: "S1",
        exactQuote: actionLine.slice(0, 44),
        message: "공실률 통계 기사 뒤에 원문에 없는 '상권 매출' 자문을 어색하게 연결했습니다.",
        fixInstruction: "'관심 건물의 주소가 해당 통계 권역에 속하는지 확인하고, 1층 점포의 공실 기간과 입점 업종 구성을 현장에서 점검해 보시길 권합니다.'로 고치십시오.",
      });
    }
    // 제목↔본문 권역·수치·대비 정합: 제목의 핵심 권역/수치(%)가 본문 리드에 반드시 등장해야 함
    const titleDistricts = u.title.match(/여의도|잠실·송파|분당역세권|성수동|성수|청담|신사역|천호|망원역|홍대·합정|테헤란로/g) ?? [];
    for (const dist of new Set(titleDistricts)) {
      const coreToken = dist.replace(/동$/, "");
      if (!factLine.includes(coreToken) && ctx.includes(coreToken)) {
        push({
          slotId: `issues[${idx}].factLine`,
          invariantId: "INV-16",
          severity: "S0",
          exactQuote: factLine.slice(0, 48),
          message: `이슈 제목의 핵심 권역('${dist}')이 본문 리드(factLine)에 빠져 제목과 본문이 어긋났습니다.`,
          fixInstruction: `제목과 일치하도록 본문 첫 문장에 반드시 '${dist}'의 공식 수치를 포함하십시오.`,
        });
        break;
      }
    }
    const titlePcts = u.title.match(/\d+\.\d+%/g) ?? [];
    for (const tp of new Set(titlePcts)) {
      if (!factLine.includes(tp)) {
        push({
          slotId: `issues[${idx}].factLine`,
          invariantId: "INV-16",
          severity: "S0",
          exactQuote: factLine.slice(0, 48),
          message: `이슈 제목에 내건 핵심 수치('${tp}')가 본문 리드(factLine)에서 누락돼 제목과 본문이 단절됐습니다.`,
          fixInstruction: `본문 첫 문장에 제목의 수치('${tp}')와 해당 권역·기관을 정확히 제시하십시오.`,
        });
        break;
      }
    }
    if (/(?:양극화|격차)/.test(u.title) && /공실/.test(u.title) && (factLine.match(/\d+\.\d+%/g) ?? []).length < 2) {
      push({
        slotId: `issues[${idx}].factLine`,
        invariantId: "INV-16",
        severity: "S0",
        exactQuote: factLine.slice(0, 48),
        message: "제목에 상권 공실 '양극화/격차'를 내걸고도 본문 리드에 비교할 두 수치가 모두 제시되지 않았습니다.",
        fixInstruction: "비교 대상 두 상권의 공실률(예: '성수 4.37%, 청담 26.40%')을 본문 첫 문장에 나란히 명시하십시오.",
      });
    }
    if (
      /(?:금리\s*(?:하락|상승|급등|급락)|자산규모\s*(?:확대|증가|축소|감소))/.test(u.title) &&
      !/전월|전년|전분기|대비|[+-]?\d+(?:\.\d+)?%p|\d+(?:\.\d+)?bp|에서\s*연?\s*\d|올라|내려|상승|하락|인상|인하|증가|감소|확대|축소|돌파|넘어/.test(
        factLine,
      )
    ) {
      push({
        slotId: `issues[${idx}].title`,
        invariantId: "INV-16",
        severity: "S0",
        exactQuote: u.title,
        message: "카드 제목은 방향성 변화('하락'/'상승'/'확대')를 주장하나 본문 사실문에는 단일 시점 수준만 있고 비교·증감 근거가 없습니다.",
        fixInstruction: "본문에 전월/전년 대비 증감 수치를 명시하거나, 제목을 '국고채 3년물 금리와 대출 조건'·'국내 리츠 자산규모 현황'처럼 중립 수준 제목으로 고치십시오.",
      });
    }
    if (
      idx === 0 &&
      /강동/.test(regionStr) &&
      /천호[^.\n]{0,12}9\.49%/.test(ctx) &&
      /성수/.test(factLine) &&
      /홍대/.test(factLine) &&
      !/천호|강동/.test(factLine)
    ) {
      push({
        slotId: `issues[${idx}].factLine`,
        invariantId: "INV-10",
        severity: "S1",
        exactQuote: factLine.slice(0, 44),
        message: "설정 권역에 '강동구'가 포함됐고 원문에 천호(9.49%) 수치가 있는데도 강동 천호가 누락됐습니다.",
        fixInstruction: "'한국부동산원 조사에서 2026년 3분기 중대형 상가 공실률은 성수 4.37%, 홍대·합정 8.39%, 강동 천호 9.49%였습니다.'처럼 강동 천호를 포함하십시오.",
      });
    }
    // M4: 분당역세권(10.91%) 오피스 이슈에서 판교테크노밸리/분당·판교(4.10%) 대비 수치 누락 차단 (중대형 상가 0.60% 카드는 제외)
    if (
      (/분당역세권/.test(u.title) || /분당역세권/.test(factLine)) &&
      /오피스/.test(`${u.title} ${factLine}`) &&
      !/상가|0\.60%/.test(`${u.title} ${factLine}`) &&
      /4\.10%/.test(ctx) &&
      /10\.91%/.test(ctx) &&
      (!/10\.91%/.test(factLine) || !/4\.10%/.test(factLine))
    ) {
      push({
        slotId: `issues[${idx}].factLine`,
        invariantId: "INV-16",
        severity: "S0",
        exactQuote: factLine.slice(0, 48),
        message: "분당권 오피스 입지 격차 카드에서 분당·판교(4.10%)와 분당역세권(10.91%) 대비 수치가 빠졌습니다.",
        fixInstruction: "'한국부동산원 2026년 3분기 오피스 공실률은 분당·판교 4.10%, 분당역세권 10.91%로 입지 격차가 컸습니다.'로 양쪽 수치를 병기하십시오.",
      });
    }
    // CBRE 매출 분석 기사: 핵심 수치(59%/60%/41%) 누락 + 강남대로 주어 누락 + 기간('1년간')·'추정 매출' 누락 차단 (F10)
    if (/CBRE/.test(factLine)) {
      const hasPctInCtx = /\d+(?:\.\d+)?%/.test(ctx);
      if (!/\d+(?:\.\d+)?%/.test(factLine) && hasPctInCtx) {
        push({
          slotId: `issues[${idx}].factLine`,
          invariantId: "INV-15",
          severity: "S0",
          exactQuote: factLine.slice(0, 42),
          message: "CBRE 상권 매출 기사의 핵심 분석 수치(% 비중)가 빠져 내용이 비어 있습니다.",
          fixInstruction: "허용 Fact에 명시된 상권명과 CBRE 분석 수치(% 비중)를 factLine에 직접 포함하십시오.",
        });
      }
      if (/(?:59%|60%)/.test(factLine) && !/강남대로/.test(factLine) && /강남대로/.test(ctx)) {
        const matchedPct = factLine.match(/59%|60%/)?.[0] ?? "59%";
        push({
          slotId: `issues[${idx}].factLine`,
          invariantId: "INV-04",
          severity: "S0",
          exactQuote: factLine.slice(0, 48),
          message: `CBRE 보고서상 '강남대로 상권' 매출의 ${matchedPct}(의료·미용)를 상권 주어 없이 서울 전체 비중처럼 왜곡했습니다.`,
          fixInstruction: `'CBRE 코리아 분석에 따르면 최근 1년간 강남대로 상권 추정 매출의 ${matchedPct}는 의료·미용 업종이었습니다.'처럼 '강남대로 상권 추정 매출'을 명시하십시오.`,
        });
      }
      if (
        /(?:59%|60%)/.test(factLine) &&
        /지난해\s*10월부터\s*올해\s*9월|1년간/.test(ctx) &&
        (/10월\s*(?:조사|분석|집계|발표)/.test(factLine) || !/1년|지난해\s*10월/.test(factLine) || !/추정/.test(factLine))
      ) {
        const matchedPct = factLine.match(/59%|60%/)?.[0] ?? "59%";
        push({
          slotId: `issues[${idx}].factLine`,
          invariantId: "INV-04",
          severity: "S0",
          exactQuote: factLine.slice(0, 48),
          message: "CBRE 리테일 보고서의 집계 기간('최근 1년간') 또는 지표 성격('추정 매출')이 빠졌거나 왜곡됐습니다.",
          fixInstruction:
            `반드시 58자 이내로 'CBRE 코리아 분석에서 최근 1년간 강남대로 상권 추정 매출의 ${matchedPct}는 의료·미용이었습니다.'로 수정하십시오.`,
        });
      }
    }
    // 분당·판교 중대형 상가 저공실 카드에서 제목은 분당·판교인데 본문에 0.60%가 빠지고 서울 9.90%만 남은 단절 차단 (M4 issue[3])
    if (
      /분당·?판교/.test(u.title) &&
      /상가/.test(u.title) &&
      /0\.60%/.test(ctx) &&
      !/0\.60%/.test(factLine)
    ) {
      push({
        slotId: `issues[${idx}].factLine`,
        invariantId: "INV-16",
        severity: "S0",
        exactQuote: factLine.slice(0, 48),
        message: "이슈 제목은 '분당·판교 중대형 상가 낮은 공실'인데 본문 리드에 분당·판교 공실률(0.60%)이 빠졌습니다.",
        fixInstruction: "'한국부동산원 3분기 분당·판교 중대형 상가 공실률은 0.60%로 서울 상가 평균(9.90%)을 밑돌았습니다.'로 분당·판교 0.60%를 명시하십시오.",
      });
    }

    if (factLen > maxFact) {
      push({
        slotId: `issues[${idx}].factLine`,
        invariantId: "INV-15",
        severity: "S0",
        exactQuote: factLine.slice(0, 36),
        message: `${isXlarge ? "21px 큰글씨 " : ""}이슈 첫 문장(볼드)이 ${factLen}자로 상한(${maxFact}자)을 초과합니다.`,
        fixInstruction: /11조/.test(factLine)
          ? `반드시 ${maxFact}자 이내로 압축하되 '개정세법', '5년', '11조 7,427억 원', '종부세 10.5조 원'을 모두 완결 문장으로 쓰십시오(예: '국회예산정책처는 개정세법 전체로 5년 세수가 11조 7,427억 원 순증하고 종부세는 10.5조 원 늘 것으로 추계했습니다.').`
          : `핵심 기관·시점·필수 수치만 남기고 ${maxFact - 4}자 이내의 간결한 단문 1문장으로 압축하십시오.`,
      });
    }
    if (briefLen > maxBriefTotal && actionLen > maxAction) {
      push({
        slotId: `issues[${idx}].actionLine`,
        invariantId: "INV-15",
        severity: "S0",
        exactQuote: actionLine.slice(0, 36),
        message: `이슈 자문 문장이 ${actionLen}자(전체 ${briefLen}자 > ${maxBriefTotal}자)로 카드 밀도 상한을 초과했습니다.`,
        fixInstruction: `핵심 실행 1가지만 담아 ${maxAction - 4}자 이내의 자연스러운 완결 1문장으로 압축하십시오.`,
      });
    } else if (briefLen > maxBriefTotal && factLen <= maxFact) {
      push({
        slotId: `issues[${idx}].actionLine`,
        invariantId: "INV-15",
        severity: "S1",
        exactQuote: actionLine.slice(0, 36),
        message: `이슈 해설 합계가 ${briefLen}자로 상한(${maxBriefTotal}자)을 초과했습니다.`,
        fixInstruction: `actionLine을 핵심 행동 1가지만 담아 ${Math.max(46, maxBriefTotal - factLen - 4)}자 이내의 1문장으로 압축하십시오.`,
      });
    }
    if (/풍납동|지구단위계획|도시·건축/.test(factLine) && /문정동[^.\n]{0,20}(?:관리비|임대차\s*계약\s*만기)/.test(actionLine)) {
      push({
        slotId: `issues[${idx}].actionLine`,
        invariantId: "INV-14",
        severity: "S0",
        exactQuote: actionLine.slice(0, 42),
        message: "풍납동 도시계획 기사 직후 무관한 문정동 매물 관리비로 비논리적 급전환했습니다.",
        fixInstruction: "풍납동·송파권 구역 경계와 결정 고시 확인 등 해당 도시계획 이슈와 직접 연결되는 자문으로 교체하십시오.",
      });
    }
    // 서교동(망원역 도보 4분) 매물에 홍대·합정만 붙이고 원문에 있는 망원 1.25% 누락
    if (
      /서교동\s*매물/.test(actionLine) &&
      /홍대·합정[^.\n]{0,14}8\.39%/.test(actionLine) &&
      !/망원/.test(actionLine) &&
      /망원[^.\n]{0,10}1\.25%/.test(ctx)
    ) {
      push({
        slotId: `issues[${idx}].actionLine`,
        invariantId: "INV-14",
        severity: "S1",
        exactQuote: actionLine.slice(0, 42),
        message: "망원역 인접 서교동 매물에 근접 상권(망원 1.25%)을 배제하고 홍대·합정(8.39%)만 단일 연결했습니다.",
        fixInstruction: "마포권 상권별 편차(망원~홍대·합정)를 함께 구분해 살피고, 2층 공실 해소 기간의 비용을 확인하도록 수정하십시오.",
      });
    }
  });

  // ── INV-11 & INV-12 (S0): 매물 포스처 · 블라인드 · 밴딩 일관성 ──
  for (const deal of edition.selectedDeals ?? []) {
    const comment = edition.dealComments?.[deal.id] ?? "";
    const memo = `${deal.title ?? ""} ${deal.memo ?? ""} ${deal.occupancy ?? ""}`;
    if (TENANT_HINT_FORBIDDEN_RE.test(deal.title ?? "")) {
      push({
        slotId: `deals[${deal.id}].title`,
        invariantId: "INV-12",
        severity: "S0",
        exactQuote: (deal.title ?? "").slice(0, 28),
        message: "매물 제목에 1층 임차인 추정 단서('대형 브랜드' 등)가 노출됐습니다.",
        fixInstruction: "권역·도로·주용도 밴드 기반의 블라인드 제목으로 교체하십시오.",
      });
    }
    if (comment) {
      // 월세 밴딩 + 보증금 정밀값 혼용 차단 ('보증금 5억 원' vs '3,400만원대')
      const exactDeposit = comment.match(/보증금\s*\d+(?:\.\d+)?억\s*원(?![대])/);
      if (exactDeposit && /만\s*원대/.test(comment)) {
        push({
          slotId: `deals[${deal.id}].comment`,
          invariantId: "INV-12",
          severity: "S1",
          exactQuote: exactDeposit[0],
          message: "월세는 구간('~만원대')으로 묶으면서 보증금은 정밀값으로 노출해 밴딩 원칙이 깨졌습니다.",
          fixInstruction: "보증금을 생략하거나 '보증금 5억 원대'로 월세와 동일하게 밴딩하십시오.",
        });
      }
      // 전 층 명도 완료에 재계약 언급 차단
      if (/전\s*층\s*명도\s*완료/.test(memo) && /재계약|임차인\s*갱신/.test(comment)) {
        push({
          slotId: `deals[${deal.id}].comment`,
          invariantId: "INV-11",
          severity: "S0",
          exactQuote: comment.slice(0, 42),
          message: "전 층 명도 완료(공실) 매물 코멘트에 임차인 재계약을 언급했습니다.",
          fixInstruction: "즉시 입주 가능 조건과 사옥 이전·운영비 점검으로 고치십시오.",
        });
      }
      // 지하층 미확인에 '전 층 만실' / '나머지 층' 차단
      if (/지하.*미확인|B1.*미확인/.test(memo) && /(?:전\s*층\s*만실|전체\s*만실|나머지\s*층)/.test(comment)) {
        push({
          slotId: `deals[${deal.id}].comment`,
          invariantId: "INV-11",
          severity: "S0",
          exactQuote: comment.slice(0, 42),
          message: "지하층 임대 상태가 미확인인데 건물 전체/나머지 층 임대로 과장했습니다.",
          fixInstruction: "확인된 지상층 임대 범위와 지하층 미확인 상태를 명확히 분리하십시오.",
        });
      }
    }
  }

  // ── INV-15 (S2): 호 전체 수치 3회+ 과반복 · 자문 종결어미 중복 · 어간 상한 ──
  const pctCounter = new Map<string, string[]>();
  const currencyCounter = new Map<string, { label: string; slots: string[] }>();
  for (const s of slots) {
    const matches = s.text.match(/\d+\.\d+%/g) ?? [];
    for (const num of new Set(matches)) {
      const list = pctCounter.get(num) ?? [];
      list.push(s.slotId);
      pctCounter.set(num, list);
    }
    const priceMatches =
      s.text.match(/\d[\d,]*(?:\.\d+)?\s*(?:만\s*원|억\s*원|조\s*원)(?!\s*(?:이상|미만|이하))/g) ?? [];
    const seenPriceKeys = new Set<string>();
    for (const rawPrice of priceMatches) {
      const normKey = rawPrice.replace(/\s+/g, "");
      if (!normKey || seenPriceKeys.has(normKey)) continue;
      seenPriceKeys.add(normKey);
      const entry = currencyCounter.get(normKey) ?? { label: rawPrice.trim(), slots: [] };
      entry.slots.push(s.slotId);
      currencyCounter.set(normKey, entry);
    }
  }
  for (const [num, slotList] of pctCounter.entries()) {
    if (slotList.length >= 3) {
      const briefingTargets = slotList.filter((id) => id.startsWith("briefing["));
      const targetSlot =
        briefingTargets.length > 0
          ? briefingTargets[briefingTargets.length - 1]
          : slotList.includes("headline")
            ? "headline"
            : slotList[slotList.length - 1];
      push({
        slotId: targetSlot,
        invariantId: "INV-15",
        severity: "S2",
        exactQuote: num,
        message: `동일 수치('${num}')가 한 호에서 ${slotList.length}회(${slotList.join(", ")}) 반복됐습니다.`,
        fixInstruction: `이 슬롯에서 '${num}' 수치 직접 반복을 빼고 비교 대상 수치·격차(%p/배수)·방향으로 풀어서 서술하십시오.`,
      });
    }
  }
  for (const [, entry] of currencyCounter.entries()) {
    const slotList = entry.slots;
    if (slotList.length >= 3) {
      const briefingTargets = slotList.filter((id) => id.startsWith("briefing["));
      const targetSlot =
        briefingTargets.length > 0
          ? briefingTargets[briefingTargets.length - 1]
          : slotList.includes("headline")
            ? "headline"
            : slotList[slotList.length - 1];
      push({
        slotId: targetSlot,
        invariantId: "INV-15",
        severity: "S2",
        exactQuote: entry.label,
        message: `동일 금액('${entry.label}')이 한 호에서 ${slotList.length}회(${slotList.join(", ")}) 반복됐습니다.`,
        fixInstruction: `이 슬롯에서 '${entry.label}' 직접 반복을 빼고 서울 평균 등 비교 기준 금액이나 격차로 풀어서 서술하십시오.`,
      });
    }
  }

  // 브리핑과 본문 카드 간 복합 정밀 금액(예: '129조 8,152억 원') 완전 동일 반복 차단 (세법 표준 추계 11조 7,427억 원은 제외)
  const issueTextAll = edition.unitIssues.map((u) => `${u.title} ${u.brief}`).join("\n");
  bullets.forEach((bLine, bIdx) => {
    const complexKrw = bLine.match(/\d{2,}조\s*\d[\d,]{2,}억\s*원/g) ?? [];
    for (const krw of complexKrw) {
      if (/11조\s*7,?427억/.test(krw)) continue;
      const normKrw = krw.replace(/[,\s]/g, "");
      if (issueTextAll.replace(/[,\s]/g, "").includes(normKrw)) {
        push({
          slotId: `briefing[${bIdx}]`,
          invariantId: "INV-15",
          severity: "S1",
          exactQuote: krw,
          message: `브리핑 ${bIdx + 1}번 줄의 복합 정밀 금액('${krw}')이 본문 이슈 카드와 토씨까지 중복됩니다.`,
          fixInstruction: `브리핑에서는 '약 ${krw.split("조")[0]}조 원대'로 요약하거나 다른 핵심 이슈(공실·금리·실거래) 사실을 서술하십시오.`,
        });
      }
    }
  });

  // 자문 종결어미(E1~E8) 중복 검사
  const endingSeen = new Map<string, string>();
  edition.unitIssues.forEach((u, idx) => {
    const { actionLine } = splitTwoSentences(u.brief);
    if (!actionLine) return;
    for (const end of V9_ACTION_ENDINGS) {
      if (end.detectRe.test(actionLine.trim())) {
        const prev = endingSeen.get(end.id);
        if (prev) {
          push({
            slotId: `issues[${idx}].actionLine`,
            invariantId: "INV-15",
            severity: "S2",
            exactQuote: actionLine.slice(-14),
            message: `자문 종결어미 계열(${end.id}: ${end.pattern})이 ${prev}와 중복됐습니다.`,
            fixInstruction: "편성표의 다른 종결어미 계열(예: '~하실 때입니다', '~하는 일이 먼저입니다', '~편이 안전합니다')로 교체하십시오.",
          });
        } else {
          endingSeen.set(end.id, `issues[${idx}].actionLine`);
        }
        break;
      }
    }
  });

  // 호 전체 어간 상한 ('집계' 1, '수 있습니다' 1, '가늠' 1, '시기 바랍니다' 1)
  const fullEditionText = slots.map((s) => s.text).join("\n");
  for (const cap of V9_EDITION_STEM_CAPS) {
    const hits = fullEditionText.match(cap.re) ?? [];
    if (hits.length > cap.max) {
      // 가장 마지막에 해당 어간이 등장한 슬롯에 핀 부여
      const offendingSlot = [...slots].reverse().find((s) => cap.re.test(s.text));
      cap.re.lastIndex = 0;
      if (offendingSlot) {
        push({
          slotId: offendingSlot.slotId,
          invariantId: "INV-15",
          severity: cap.label.includes("대표님") ? "S1" : "S2",
          exactQuote: cap.label,
          message: `호 전체에서 '${cap.label}' 표현이 ${hits.length}회(상한 ${cap.max}회) 반복돼 템플릿 어조가 발생합니다.`,
          fixInstruction: `'${cap.label}' 대신 다른 자연스러운 동사·종결어미로 바꾸십시오.`,
        });
      }
    }
  }

  // INV-17: 일간호 주기 분리 & 표지 훅 가드 (72시간 신선 사건이 있을 때 분기 R-ONE 공실률 단독 표지 차단)
  if (edition.cadence === "daily") {
    if (
      edition.hasFreshDailyLead === true &&
      /(?:3분기|R-ONE|공실(?:\s*률)?\s*\d+\.\d+%)/.test(edition.headline) &&
      !/국고채|기준금리|대출금리|수정가결|심의|평당|통건물|거래\s*\d|매각|인수|착공|용적률|세수|종부세/.test(
        edition.headline,
      )
    ) {
      push({
        slotId: "headline",
        invariantId: "INV-17",
        severity: "S1",
        exactQuote: edition.headline,
        message: "72시간 이내 신선 사건이 있는데도 일간호 표지를 분기 공실률 단독 지표로 채웠습니다.",
        fixInstruction: "당일~72시간 내 실거래·개발 심의·언론 매각·일별 국고채 금리 변화를 표지 훅으로 쓰십시오.",
      });
    }
    if (/\s(?:양호|주목|집계)$/.test(edition.headline.trim())) {
      push({
        slotId: "headline",
        invariantId: "INV-17",
        severity: edition.hasFreshDailyLead === true ? "S1" : "S2",
        exactQuote: edition.headline,
        message: "일간호 표지가 맥없는 꼬리('양호'·'주목'·'집계')로 끝나 훅이 약합니다.",
        fixInstruction: "비교 수치·방향·사건 결과('서울 1위', '서울 하회', '수정가결', '주간 하락')로 끝맺으십시오.",
      });
    }
  }

  return violations;
}

export function summarizeInvariantSeverity(violations: readonly SymmetricInvariantViolation[]): {
  s0: number;
  s1: number;
  s2: number;
} {
  let s0 = 0;
  let s1 = 0;
  let s2 = 0;
  for (const v of violations) {
    if (v.severity === "S0") s0 += 1;
    else if (v.severity === "S1") s1 += 1;
    else s2 += 1;
  }
  return { s0, s1, s2 };
}
