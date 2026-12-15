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
  | "INV-15";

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

  // ── 슬롯별 불변식 점검 ──
  for (const s of slots) {
    const t = s.text.trim();
    if (!t) continue;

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
        if (!ctxCompact.includes(joCompact)) {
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

    // INV-03 (S0/S1): 행위자 오류(서울시가 짓는다) · 주술 비호응(한국은행은 ... 따져야) · 무주어 나열 · 조사 누락('한국부동산원 3분기 강남권...')
    const missingAgencyParticle = t.match(
      /한국부동산원\s+(?:(?:20)?\d\d년\s*)?[1-4]분기\s+(?!조사|집계|발표|임대동향|통계)[가-힣]/,
    );
    if (missingAgencyParticle) {
      push({
        slotId: s.slotId,
        invariantId: "INV-03",
        severity: "S1",
        exactQuote: missingAgencyParticle[0],
        message: "기관명과 분기 사이에 조사가 빠져 압축 비문이 됐습니다.",
        fixInstruction: "'한국부동산원 조사에서 2026년 3분기 ...' 또는 '한국부동산원의 2026년 3분기 ...'로 조사를 복원하십시오.",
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
    if (s.kind === "factLine" && /11조\s*7,?427억/.test(t) && /10\.5조/.test(ctx) && !/10\.5조/.test(t)) {
      push({
        slotId: s.slotId,
        invariantId: "INV-06",
        severity: "S0",
        exactQuote: t.slice(0, 44),
        message: "개정세법 세수 순증 추계(11조 7,427억 원) 첫 문장에 주요 세목 증감(종부세 약 10.5조 원 증가)이 누락됐습니다.",
        fixInstruction:
          "'국회예산정책처는 2027~2031년 개정세법 전체 세수 11조 7,427억 원 순증, 종부세 10.5조 원 증가를 추계했습니다.'처럼 60자 이내에 종부세 10.5조 원 증가를 병기하십시오.",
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
    if (s.kind !== "headline" && /서울\s*평균\s*\(?\s*(?:5\.38|9\.90)%/.test(t) && !/서울\s*(?:오피스|중대형\s*상가|소규모\s*상가)\s*평균/.test(t)) {
      const mAvg = t.match(/서울\s*평균\s*\(?\s*(?:5\.38|9\.90)%\)?/);
      if (mAvg && !/(?:오피스|중대형\s*상가|상가)[^.\n]{0,20}서울\s*평균/.test(t)) {
        push({
          slotId: s.slotId,
          invariantId: "INV-07",
          severity: "S1",
          exactQuote: mAvg[0],
          message: "'서울 평균' 앞에 자산 유형(오피스 vs 중대형 상가)이 불명확합니다.",
          fixInstruction: "반드시 '서울 오피스 평균 5.38%' 또는 '서울 중대형 상가 평균 9.90%'처럼 자산 유형을 밝히십시오.",
        });
      }
    }

    // INV-08 (S0/S1): 저표본(n<=6) 시세 단정 · 마감월(10월)을 '잠정'으로 오표기 차단
    if (
      /(?:2026-10\s*마감|마감월\(10월\)|10월\s*마감)/.test(ctx) &&
      (/10월(?:은|의|에|도|\s*실거래|\s*거래)?\s*잠정/.test(t) || /10월\s*(?:실거래|거래)(?:는|가|량)?(?:(?!\.\s)[^\n]){0,14}잠정/.test(t))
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
          "'상업용 빌딩 건물 자체는 종부세 제외이며 부속토지 공시지가 기반 과세가격(소유자별 전국 별도합산 합계 80억 원 초과) 기준'으로 정정하십시오.",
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
          fixInstruction: "반드시 '소유자별 전국 별도합산 토지 공시가격 80억 원 초과 여부'로 과세 구분과 합산 주체를 명시하십시오.",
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
          "상속·증여 평가기준일과 매매·감정 시가 자료 확인 또는 소유자별 전국 별도합산 토지 공시가격 80억 원 초과 여부 확인으로 고치십시오.",
      });
    }
    const regionStr = (edition.preferredRegions ?? []).join(" ");
    const isNonSeoulOnly =
      /(?:분당|판교|성남|수원|용인|인천|부산|대구)/.test(regionStr) &&
      !/(?:서울|강남|서초|용산|성수|마포|강동|여의도|송파|종로|중구)/.test(regionStr);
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

    // INV-10 (S1): 독자 역할(buyer/owner) 어휘 이탈 & negative 표지 양호수치 단독 배치
    if (edition.audienceRole === "buyer" && s.kind === "actionLine") {
      const mOwnerLeak = t.match(/보유\s*(?:건물|빌딩)|보유\s*자산|차환|대환|매각\s*(?:시점|희망가)/);
      if (mOwnerLeak && !/기존\s*보유\s*토지/.test(t)) {
        push({
          slotId: s.slotId,
          invariantId: "INV-10",
          severity: "S1",
          exactQuote: mOwnerLeak[0],
          message: `매수자(buyer) 호 자문에 건물주(owner) 전용 표현('${mOwnerLeak[0]}')이 혼입됐습니다.`,
          fixInstruction: "관심 건물·매입가·인수 대출·신규 담보대출 등 매수자(buyer) 어휘로 교체하십시오.",
        });
      }
    }
    if (edition.audienceRole === "owner" && (s.kind === "actionLine" || s.kind === "briefing")) {
      const mBuyerLeak = t.match(/관심\s*(?:건물|빌딩)|매입(?:을|가|을\s*검토)|인수\s*대출|신규\s*매수|자기자본\s*비중/);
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
            "반드시 24자 이내로 '양호 A X%, 취약 B Y%' 대비 구조로 쓰십시오(예: '압구정 4.87%, 청담 26.40%' 또는 '판교 4.10%, 분당역세권 10.91%').",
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
    const internalLeak = t.match(/게재를\s*보류|발행을\s*보류|근거가\s*없어|증명\s*불가|제공되지\s*않았습니다/);
    if (internalLeak) {
      push({
        slotId: s.slotId,
        invariantId: "INV-15",
        severity: "S0",
        exactQuote: t.slice(0, 44),
        message: `내부 검증·보류 문구('${internalLeak[0]}')가 독자 본문에 유출됐습니다.`,
        fixInstruction: "보류 문구를 즉시 제거하고 허용 Fact에 명시된 검증된 기관·수치 사실 1문장으로 교체하십시오.",
      });
    }
    if (
      (s.kind === "briefing" || s.kind === "factLine" || s.kind === "actionLine") &&
      /(?:않았다|없었다|이었다|였다|됐다|치다|높다|낮다|크다|적다|많다|본다|한다|된다|있다|없다)\.$/.test(t)
    ) {
      push({
        slotId: s.slotId,
        invariantId: "INV-15",
        severity: "S1",
        exactQuote: t.slice(-16),
        message: "독자 브리핑/이슈 본문에 평어체(반말 '~다.')가 혼입됐습니다.",
        fixInstruction: "모든 독자 문장은 반드시 정중한 격식체('~습니다.' / '~입니다.')로 종결하십시오.",
      });
    }
    if (/,(?=[가-힣A-Za-z])/.test(t)) {
      push({
        slotId: s.slotId,
        invariantId: "INV-15",
        severity: "S2",
        exactQuote: t.slice(0, 32),
        message: "쉼표(,) 뒤에 공백이 누락됐습니다.",
        fixInstruction: "쉼표 뒤에 한 칸 띄어쓰기를 넣으십시오.",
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
      /^(?:한국부동산원|한국은행|OECD|국회예산정책처|부동산플래닛)(?:\s*조사)?[,\s].*(?:조사|발표|집계|확인)$/.test(t)
    ) {
      push({
        slotId: s.slotId,
        invariantId: "INV-15",
        severity: "S2",
        exactQuote: t,
        message: "이슈 제목이 '기관명, ~ 조사/발표/집계' 통신사식 나열로 독자 임팩트가 약합니다.",
        fixInstruction:
          "기관명+조사/발표/집계 대신 권역·자산·핵심 변화를 앞세운 A급 경제지 체언형 제목(예: '테헤란로 오피스 공실, 서울 평균 밑돌아')으로 고치십시오.",
      });
    }
    if (s.kind === "headline" && /^20\d\d년\s*[1-4]분기\s+/.test(t)) {
      push({
        slotId: "headline",
        invariantId: "INV-15",
        severity: "S2",
        exactQuote: t,
        message: "표지 제목이 공문서식 '2026년 3분기' 연도·분기 접두어로 시작해 훅이 약합니다.",
        fixInstruction: "연도·분기 접두어를 빼고 권역·지표·핵심 판단으로 간결하게 쓰십시오.",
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
    }
    // 표지 제목 길이 상한 (15px <= 26자, 21px <= 24자)
    const coverLimit = isXlarge ? 24 : edition.cadence === "monthly" ? 28 : 26;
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
        /한국은행/.test(a) && /한국은행/.test(b) && /11월\s*26일|기준금리/.test(a) && /11월\s*26일|기준금리/.test(b);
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

  // ── INV-14 & INV-15 길이/정렬 (이슈 내부 factLine↔actionLine, 월간 표지↔브리핑 정합, L0 글자 상한 선제 차단) ──
  if (
    edition.cadence === "monthly" &&
    /공실/.test(edition.headline) &&
    !/공실/.test(edition.briefingBody) &&
    bullets.length > 0
  ) {
    push({
      slotId: "briefing[0]",
      invariantId: "INV-15",
      severity: "S0",
      exactQuote: bullets[0].slice(0, 36),
      message: "월간 표지가 '공실' 지표인데 브리핑 3줄에 공실 설명이 0건이라 표지와 브리핑이 단절됐습니다.",
      fixInstruction: "briefing[0]에 표지 권역의 오피스/상가 공실 격차 사실 1문장을 명확히 연결하십시오.",
    });
  }
  if (
    edition.cadence === "monthly" &&
    /청담|26\.40%/.test(edition.headline) &&
    !/청담|26\.40%/.test(edition.briefingBody) &&
    bullets.length >= 3
  ) {
    push({
      slotId: "briefing[2]",
      invariantId: "INV-15",
      severity: "S0",
      exactQuote: bullets[2].slice(0, 36),
      message: "월간 표지가 '청담 공실 26.40%'인데 브리핑 3줄에 청담·공실 설명이 빠져 첫 화면 논지가 단절됐습니다.",
      fixInstruction:
        "briefing[2]를 '한국부동산원 3분기 조사에서 청담 중대형 상가 공실률은 서울 평균을 크게 웃도는 26.40%였습니다.'처럼 청담 공실 팩트 1문장으로 교체하십시오.",
    });
  }

  edition.unitIssues.forEach((u, idx) => {
    const { factLine, actionLine } = splitTwoSentences(u.brief);
    const briefLen = Array.from(u.brief.trim()).length;
    const factLen = Array.from(factLine.trim()).length;
    const actionLen = Array.from(actionLine.trim()).length;
    const maxFact = isXlarge ? 62 : 76;
    const maxAction = isXlarge ? 64 : 72;
    const maxBriefTotal = isXlarge ? 130 : 142;

    if (factLen > maxFact) {
      push({
        slotId: `issues[${idx}].factLine`,
        invariantId: "INV-15",
        severity: "S0",
        exactQuote: factLine.slice(0, 36),
        message: `${isXlarge ? "21px 큰글씨 " : ""}이슈 첫 문장(볼드)이 ${factLen}자로 상한(${maxFact}자)을 초과합니다.`,
        fixInstruction: /11조/.test(factLine)
          ? `반드시 ${maxFact}자 이내로 압축하되 '개정세법', '5년', '11조 7,427억 원', '종부세 10.5조 원 증가'를 모두 포함하십시오(예: '국회예산정책처는 5년 개정세법 세수 11조 7,427억 원 순증, 종부세 10.5조 원 증가를 추계했습니다.').`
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
        fixInstruction: `반드시 1문장 ${maxAction - 4}자 이내로 압축하십시오(예: '건물 제외, 부속토지 소유자별 전국 별도합산 80억 원 초과 여부를 확인하는 일이 먼저입니다.').`,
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
  for (const s of slots) {
    const matches = s.text.match(/\d+\.\d+%/g) ?? [];
    for (const num of new Set(matches)) {
      const list = pctCounter.get(num) ?? [];
      list.push(s.slotId);
      pctCounter.set(num, list);
    }
  }
  for (const [num, slotList] of pctCounter.entries()) {
    if (slotList.length >= 3) {
      const targetSlot = slotList[slotList.length - 1];
      push({
        slotId: targetSlot,
        invariantId: "INV-15",
        severity: "S2",
        exactQuote: num,
        message: `동일 수치('${num}')가 한 호에서 ${slotList.length}회(${slotList.join(", ")}) 반복됐습니다.`,
        fixInstruction: `이 슬롯에서 '${num}' 수치 반복을 빼고 비교 기준·방향·실행 판단으로 바꿔 쓰십시오.`,
      });
    }
  }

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
          severity: "S2",
          exactQuote: cap.label,
          message: `호 전체에서 '${cap.label}' 표현이 ${hits.length}회(상한 ${cap.max}회) 반복돼 템플릿 어조가 발생합니다.`,
          fixInstruction: `'${cap.label}' 대신 다른 자연스러운 동사·종결어미로 바꾸십시오.`,
        });
      }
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
