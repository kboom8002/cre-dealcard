/**
 * @file src/domain/magazine/claim-ir.ts
 * @description CRE DealCard v9 — ChatGPT Co-Architect 기반 엄격 Zod 4 Claim-IR 스키마,
 *   SHA-256 잠금 및 원천 풀→ClaimBundle 구조화 추출기.
 *
 * 핵심 목적:
 *  - 금리 수준(rate_level) / 범위(rate_range) / 단회 변동(single_delta) / 누적 변동(cumulative_delta) /
 *    동월 격차(spread)를 타입 레벨에서 분리해 '인상분(연 3.25%)' 같은 문법·의미 혼동을 원천 차단한다.
 *  - 복수 사업·복수 세목 합계(isAggregateSum=true, coverage, members)를 명시해
 *    '6건 중 3개 사업 현금 공공기여 합계 약 1,572억 원'이 '풍납동 33층' 단독 몫으로 귀속되는 오류를 구조적으로 차단한다.
 */

import { z } from "zod";
import type { NewsPoolItem } from "./news-channels";
import type { MonthlyRegionalChart } from "./types";

const code = z.string().regex(/^[A-Z][A-Z0-9_]{0,47}$/);
const day = z.iso.date();
const month = z.string().regex(/^\d{4}-(0[1-9]|1[0-2])$/);
const year = z.string().regex(/^\d{4}$/);
const point = z.union([day, month, year, z.string().regex(/^\d{4}-Q[1-4]$/)]);
const period = z.union([
  point,
  z.tuple([point, point]).refine(
    ([a, b]) => a.length === b.length && a <= b && a.includes("Q") === b.includes("Q"),
    "invalid period range",
  ),
]);
const decimal = z
  .string()
  .regex(/^-?(0|[1-9]\d{0,20})(\.\d{1,6})?$/)
  .refine((v) => !/^-0(\.0+)?$/.test(v), "negative zero forbidden");

const strict = z.strictObject;
const unique = (a: string[]) => new Set(a).size === a.length;
const ids = z.array(code).min(1).max(128).refine(unique, "duplicate id in list");
const nat = z.int().nonnegative();
const pos = z.int().positive();
const qualifierSchema = z.enum(["eq", "approx", "gt", "gte", "lt", "lte"]);

const scopeSchema = z.discriminatedUnion("isAggregateSum", [
  strict({ isAggregateSum: z.literal(false), subject: code }),
  strict({
    isAggregateSum: z.literal(true),
    subject: code,
    parent: code,
    coverage: z.enum(["all", "subset"]),
    members: ids,
  }),
]);

const sourceSchema = strict({
  sourceId: code,
  revision: code,
  licenseKind: z.enum(["publisher_link_only", "public_stat_open", "gov_notice_fact"]),
  evidenceKeys: ids,
});

const assetsSchema = z.enum([
  "office",
  "large_shop",
  "small_shop",
  "unit_shop",
  "collective_building",
  "whole_building",
  "housing",
  "mixed",
  "land",
  "na",
]);

const baseClaimSchema = strict({
  claimId: code,
  evidence: sourceSchema,
  actorId: code,
  actorRole: z.enum([
    "reviewer",
    "planner",
    "builder",
    "forecaster",
    "publisher",
    "observer",
    "policymaker",
  ]),
  modality: z.enum(["amended_approval", "plan", "estimate", "observed", "decided", "rule"]),
  scope: scopeSchema,
  asOfPeriod: period,
  geoId: code,
  assetScope: assetsSchema,
  isProvisional: z.boolean(),
  sampleSize: nat.nullable(),
  seriesVersion: code,
  excludedLaterEvent: code.nullable(),
});

const exactPct = { unit: z.literal("%"), annual: z.literal(true) };
const pp = { unit: z.literal("%p"), value: decimal };
const levelSeries = z.enum(["base", "corp_new", "corp_outstanding", "all_new", "fed_target"]);
const rankSchema = strict({ place: pos, universe: code, n: pos }).refine(
  (r) => r.place <= r.n,
  "rank place exceeds n",
);

export const MetricSchema = z.discriminatedUnion("metricKind", [
  strict({
    metricKind: z.literal("rate_level"),
    ...exactPct,
    series: levelSeries,
    basis: z.enum(["monthly_weighted", "month_end", "effective"]),
    value: decimal,
    qualifier: qualifierSchema,
  }),
  strict({
    metricKind: z.literal("rate_range"),
    ...exactPct,
    series: levelSeries,
    lo: decimal,
    hi: decimal,
    loClosed: z.boolean(),
    hiClosed: z.boolean(),
    approx: z.boolean(),
  }),
  strict({
    metricKind: z.literal("single_delta"),
    ...pp,
    series: levelSeries,
    before: decimal,
    after: decimal,
    eventDate: day,
  }),
  strict({
    metricKind: z.literal("cumulative_delta"),
    ...pp,
    series: levelSeries,
    from: day,
    to: day,
    eventIds: ids,
    count: pos,
  }),
  strict({
    metricKind: z.literal("spread"),
    ...pp,
    op: z.literal("subtract"),
    left: code,
    right: code,
    comparison: z.literal("corp_new_minus_base_eom"),
  }),
  strict({
    metricKind: z.literal("measure"),
    indicator: code,
    unit: z.enum(["m", "floor", "case", "KRW", "m2", "KRW_per_pyeong", "%", "month"]),
    value: decimal,
    qualifier: qualifierSchema,
    denominator: code,
  }),
  strict({
    metricKind: z.literal("tax_estimate"),
    unit: z.literal("KRW_100M"),
    value: z.string().regex(/^-?(0|[1-9]\d{0,17})$/),
    method: z.literal("cumulative_vs_baseline"),
    baseline: year,
    derivation: z.discriminatedUnion("op", [
      strict({ op: z.literal("reported") }),
      strict({ op: z.literal("sum"), inputs: ids }),
    ]),
  }),
  strict({
    metricKind: z.literal("tax_share"),
    unit: z.literal("%"),
    value: decimal,
    denominator: z.literal("KR_TOTAL_TAX"),
    rank: rankSchema,
    streakYears: pos.nullable(),
  }),
  strict({
    metricKind: z.literal("law"),
    ruleId: code,
    lawVersion: code,
    effectiveFrom: day,
    effectiveTo: day.nullable(),
    conditionIds: ids,
    conclusionId: code,
  }),
]);

export const ClaimIRSchema = baseClaimSchema.extend({ metric: MetricSchema });
export type ClaimIR = z.infer<typeof ClaimIRSchema>;

export const ClaimBundleSchema = strict({
  version: z.literal(9),
  claims: z.array(ClaimIRSchema).min(1).max(512),
}).refine((b) => unique(b.claims.map((c) => c.claimId)), "duplicate claimId");

export type ClaimBundle = z.infer<typeof ClaimBundleSchema>;

export interface IssueClaimEnvelope {
  issueId: string;
  claims: ClaimIR[];
  /** LLM 프롬프트에 직접 전달할 사람 판독형 잠금 메모 (비저작성 구조화 명제) */
  lockedSummaryLines: string[];
  /** 이 이슈에서 절대 금지되는 귀속 오결합 경고 */
  scopeGuardNotes: string[];
}

function normalizeLicense(kind?: string): "publisher_link_only" | "public_stat_open" | "gov_notice_fact" {
  if (kind === "public_stat_open" || kind === "gov_notice_fact") return kind;
  return "publisher_link_only";
}

function toCodeToken(raw: string, fallback: string): string {
  const clean = raw
    .toUpperCase()
    .replace(/[^A-Z0-9_]+/g, "_")
    .replace(/^[^A-Z]+/, "")
    .slice(0, 32);
  return clean || fallback;
}

/**
 * 단일 뉴스 소스(NewsPoolItem)에서 검증된 ClaimIR 목록과 귀속 잠금 메모를 추출한다.
 * - 복수 사업 합계(서울시 21차 위원회), NABO 5년 세수 추계, OECD 세수 비중, 한국은행 기준금리/ECOS 금리,
 *   R-ONE 상권 공실률 등 핵심 도메인 패턴에 대해 타입-안전 ClaimIR을 생성한다.
 */
export function extractIssueClaimEnvelope(
  item: NewsPoolItem,
  issueId: string,
  idx: number,
): IssueClaimEnvelope {
  const title = String(item.title ?? "").trim();
  const summary = String(item.summary ?? "").trim();
  const combined = `${title} ${summary}`;
  const lic = normalizeLicense(item.licenseKind);
  const srcId = toCodeToken(String(item.id || `SRC_${idx + 1}`), `SRC_${idx + 1}`);
  const claims: ClaimIR[] = [];
  const lockedSummaryLines: string[] = [];
  const scopeGuardNotes: string[] = [];

  // 1) 서울시 제21차 도시·건축공동위원회 복수 안건 (신사역 120m / 풍납동 33층 / 현금 공공기여 1,572억)
  if (/풍납동/.test(combined) && /33층|1,?572억/.test(combined)) {
    const agendaClaim: ClaimIR = {
      claimId: `I${idx + 1}_AGENDA`,
      evidence: { sourceId: srcId, revision: "V1", licenseKind: lic, evidenceKeys: ["AGENDA"] },
      actorId: "SEOUL_JOINT_COMMITTEE",
      actorRole: "reviewer",
      modality: "amended_approval",
      scope: { isAggregateSum: false, subject: "DECISIONS_21" },
      asOfPeriod: "2026-12-09",
      geoId: "SEOUL",
      assetScope: "na",
      isProvisional: false,
      sampleSize: null,
      seriesVersion: "MEETING_21",
      excludedLaterEvent: null,
      metric: {
        metricKind: "measure",
        indicator: "AMENDED_ITEMS",
        unit: "case",
        value: "6",
        qualifier: "eq",
        denominator: "NA",
      },
    };
    const pungnapClaim: ClaimIR = {
      claimId: `I${idx + 1}_PUNGNAP_FLOORS`,
      evidence: { sourceId: srcId, revision: "V1", licenseKind: lic, evidenceKeys: ["FLOORS"] },
      actorId: "SEOUL_JOINT_COMMITTEE",
      actorRole: "reviewer",
      modality: "plan",
      scope: { isAggregateSum: false, subject: "PUNGNAP_PLAN" },
      asOfPeriod: "2026-12-09",
      geoId: "SEOUL_SONGPA",
      assetScope: "mixed",
      isProvisional: false,
      sampleSize: null,
      seriesVersion: "MEETING_21",
      excludedLaterEvent: null,
      metric: {
        metricKind: "measure",
        indicator: "ABOVE_GROUND_FLOORS",
        unit: "floor",
        value: "33",
        qualifier: "eq",
        denominator: "NA",
      },
    };
    claims.push(agendaClaim, pungnapClaim);

    if (/1,?572억/.test(combined)) {
      const cashClaim: ClaimIR = {
        claimId: `I${idx + 1}_CASH_SUBSET`,
        evidence: {
          sourceId: srcId,
          revision: "V1",
          licenseKind: lic,
          evidenceKeys: ["CASH_A", "CASH_B", "CASH_C"],
        },
        actorId: "SEOUL_JOINT_COMMITTEE",
        actorRole: "reviewer",
        modality: "plan",
        scope: {
          isAggregateSum: true,
          subject: "CASH_PLAN",
          parent: "DECISIONS_21",
          coverage: "subset",
          members: ["SINSA_A", "SINSA_B", "GANGNAMGU_OFFICE_STATION"],
        },
        asOfPeriod: "2026-12-09",
        geoId: "SEOUL",
        assetScope: "na",
        isProvisional: false,
        sampleSize: null,
        seriesVersion: "MEETING_21",
        excludedLaterEvent: null,
        metric: {
          metricKind: "measure",
          indicator: "PLANNED_CASH",
          unit: "KRW",
          value: "157200000000",
          qualifier: "approx",
          denominator: "NA",
        },
      };
      claims.push(cashClaim);
    }

    lockedSummaryLines.push(
      "[ClaimIR-복수안건잠금] 주체=서울시 도시·건축공동위원회(심의·수정가결 주체, 시공 주체 아님) · 전체 6건 수정가결(2026-12-09).",
      "[ClaimIR-개별안건] 송파구 풍납동 안건=지상 33층 공동주택 계획 수정가결(별도 물리적 시설 기여, 현금 공공기여 1,572억 원 대상 아님).",
      "[ClaimIR-부분합잠금] 현금 공공기여 약 1,572억 원=6건 가운데 신사역 2곳·강남구청역 1곳 등 3개 사업의 합계(풍납동 단독 몫 절대 아님).",
    );
    scopeGuardNotes.push(
      "풍납동 문장에 현금 공공기여 1,572억 원을 붙이지 말 것. 서울시가 직접 아파트를 '짓는다'고 쓰지 말고 '계획을 수정가결했다'로 쓸 것. 무관한 문정동 관리비로 비약 금지.",
    );
  }

  // 2) 국회예산정책처 2027~2031년 개정세법 세수 추계 (기관/세법 컨텍스트 필수)
  if (/(?:국회예산정책처|개정세법|세수|종부세)/.test(combined) && /11조\s*7,?427억|117,?427억/.test(combined)) {
    claims.push({
      claimId: `I${idx + 1}_NABO_TOTAL`,
      evidence: { sourceId: srcId, revision: "V1", licenseKind: lic, evidenceKeys: ["TOTAL"] },
      actorId: "NABO",
      actorRole: "forecaster",
      modality: "estimate",
      scope: {
        isAggregateSum: true,
        subject: "AMENDMENT_NET",
        parent: "ENACTED_2026",
        coverage: "all",
        members: ["ALL_ENACTED_TAX_ITEMS"],
      },
      asOfPeriod: ["2027", "2031"],
      geoId: "KR",
      assetScope: "na",
      isProvisional: false,
      sampleSize: null,
      seriesVersion: "ENACTED_2026",
      excludedLaterEvent: null,
      metric: {
        metricKind: "tax_estimate",
        unit: "KRW_100M",
        value: "117427",
        method: "cumulative_vs_baseline",
        baseline: "2026",
        derivation: { op: "reported" },
      },
    });
    lockedSummaryLines.push(
      "[ClaimIR-세수추계] 주체=국회예산정책처 · 범위=개정세법 전체(주택 세제 단독 효과 아님) · 기간=2027~2031년(5년 누적) · 총세수 순증 11조 7,427억 원 추계.",
    );
    if (/10\.5조|10조\s*5/.test(combined)) {
      lockedSummaryLines.push(
        "[ClaimIR-세목참고] 주요 세목 중 종부세 약 10.5조 원 증가, 소득·법인세 합계 약 6조 원 감소(잔여 세목 '기타 세목' 임의 창작 금지).",
      );
    }
    scopeGuardNotes.push(
      "반드시 '국회예산정책처' 주어와 '개정세법 전체로 5년간(2027~2031년) 세수가 11조 7,427억 원 순증하고, 종부세는 약 10.5조 원 증가할 것으로 추계했습니다.' 완결 복문으로 factLine을 작성하고(조사 탈락 '세수 ... 순증, 종부세 ... 증가를 추계' 및 '이 가운데'/'기타 세목'·제목에 '상업용 빌딩 보유세' 과장 금지), actionLine에는 원문에 없는 법정 기준일('6월 1일 전')·공제액('80억')을 압축 삽입하지 말고 주택 중심 개편이지만 보유·관심 건물 부속 토지에도 영향이 있는지 세무사와 확인하도록 안내.",
    );
  }

  // 3) OECD 조세 통계 (4000 재산관련 3년 연속 1위 vs 4300 상속증여 2.4% 1위 vs 4100 보유세 3.5% 12위)
  if (/OECD/i.test(combined) && /2\.4%|3\.5%|11\.5%/.test(combined)) {
    if (/2\.4%/.test(combined)) {
      claims.push({
        claimId: `I${idx + 1}_OECD_4300`,
        evidence: { sourceId: srcId, revision: "V1", licenseKind: lic, evidenceKeys: ["INHERIT24"] },
        actorId: "OECD",
        actorRole: "publisher",
        modality: "observed",
        scope: { isAggregateSum: false, subject: "OECD_4300" },
        asOfPeriod: "2024",
        geoId: "KR",
        assetScope: "na",
        isProvisional: false,
        sampleSize: null,
        seriesVersion: "OECD_RS_2026",
        excludedLaterEvent: null,
        metric: {
          metricKind: "tax_share",
          unit: "%",
          value: "2.4",
          denominator: "KR_TOTAL_TAX",
          rank: { place: 1, universe: "OECD_REPORTING", n: 38 },
          streakYears: null,
        },
      });
    }
    if (/3\.5%/.test(combined)) {
      claims.push({
        claimId: `I${idx + 1}_OECD_4100`,
        evidence: { sourceId: srcId, revision: "V1", licenseKind: lic, evidenceKeys: ["HOLD24"] },
        actorId: "OECD",
        actorRole: "publisher",
        modality: "observed",
        scope: { isAggregateSum: false, subject: "OECD_4100" },
        asOfPeriod: "2024",
        geoId: "KR",
        assetScope: "na",
        isProvisional: false,
        sampleSize: null,
        seriesVersion: "OECD_RS_2026",
        excludedLaterEvent: null,
        metric: {
          metricKind: "tax_share",
          unit: "%",
          value: "3.5",
          denominator: "KR_TOTAL_TAX",
          rank: { place: 12, universe: "OECD_REPORTING", n: 38 },
          streakYears: null,
        },
      });
    }
    const hasOecd2024 = /2024년/.test(combined);
    lockedSummaryLines.push(
      `[ClaimIR-OECD조세] 분모=한국의 총조세 대비(절대 'OECD 총조세 대비' 금지). ${hasOecd2024 ? "2024년 기준(38개국)" : "원문에 기준연도 미기재(임의로 '2024년' 추가 금지) · 38개국 중"} 상속·증여세 비중 2.4%(1위), 부동산 보유세 비중 3.5%(12위). 기사 게재일(예: 12월 14일)을 'OECD가 12월 14일 발표한'처럼 원기관 발표일로 오기 절대 금지 — 반드시 '12월 14일 보도된 OECD 통계에서' 또는 'OECD 세입 통계에서'로 표기.`,
    );
    scopeGuardNotes.push(
      "전국 단위 OECD 통계이므로 제목에 특정 지역명(예: 송파·용산, 송파·강동)을 억지로 붙이지 말 것. 상속·증여세를 '3년 연속 1위'로 혼동 금지. 원문에 없는 '2024년' 연도 임의 추가 금지. 기사 날짜(12월 14일)에는 반드시 '보도된'만 쓰고 'OECD가 12월 14일 발표'로 쓰지 말 것.",
    );
  }

  // 3-B) CBRE 코리아 리테일 상권 매출 분석 (기간 '지난해 10월~올해 9월 1년간' + '강남대로 상권 추정 매출 60%')
  if (/CBRE/i.test(combined) && /60%/.test(combined) && /강남대로/.test(combined)) {
    lockedSummaryLines.push(
      "[ClaimIR-CBRE상권매출] 조사기관=CBRE 코리아 · 기간=최근 1년(지난해 10월~올해 9월, 절대 '10월 조사/분석' 또는 '올해 9월까지' 단독 축약 금지) · 대상=강남대로 상권 추정 매출의 60%가 피부과·성형외과 등 의료·미용 업종.",
    );
    scopeGuardNotes.push(
      "반드시 '최근 1년(지난해 10월~올해 9월)' 기간과 '강남대로 상권 추정 매출' 주어를 함께 명시할 것(실측 매출·서울 전체 비중 오독 금지).",
    );
  }

  // 4) 한국은행 기준금리 (11월 26일 +0.25%p → 연 3.25% / 7~11월 3차례 누적 0.75%p) — 한국은행 컨텍스트 필수
  if (/(?:한국은행|한은|금통위|금융통화위원회)/.test(combined) && /기준금리/.test(combined) && /3\.25%/.test(combined)) {
    claims.push(
      {
        claimId: `I${idx + 1}_BOK_LEVEL`,
        evidence: { sourceId: srcId, revision: "V1", licenseKind: lic, evidenceKeys: ["BOK_NOV"] },
        actorId: "BOK",
        actorRole: "policymaker",
        modality: "decided",
        scope: { isAggregateSum: false, subject: "KR_BASE_RATE" },
        asOfPeriod: "2026-11-26",
        geoId: "KR",
        assetScope: "na",
        isProvisional: false,
        sampleSize: null,
        seriesVersion: "BOK_MPC",
        excludedLaterEvent: null,
        metric: {
          metricKind: "rate_level",
          unit: "%",
          annual: true,
          series: "base",
          basis: "effective",
          value: "3.25",
          qualifier: "eq",
        },
      },
      {
        claimId: `I${idx + 1}_BOK_SINGLE_DELTA`,
        evidence: { sourceId: srcId, revision: "V1", licenseKind: lic, evidenceKeys: ["BOK_NOV"] },
        actorId: "BOK",
        actorRole: "policymaker",
        modality: "decided",
        scope: { isAggregateSum: false, subject: "KR_BASE_RATE" },
        asOfPeriod: "2026-11-26",
        geoId: "KR",
        assetScope: "na",
        isProvisional: false,
        sampleSize: null,
        seriesVersion: "BOK_MPC",
        excludedLaterEvent: null,
        metric: {
          metricKind: "single_delta",
          unit: "%p",
          value: "0.25",
          series: "base",
          before: "3.00",
          after: "3.25",
          eventDate: "2026-11-26",
        },
      },
    );
    if (/0\.75%p|0\.75%포인트/.test(combined)) {
      claims.push({
        claimId: `I${idx + 1}_BOK_CUM_DELTA`,
        evidence: { sourceId: srcId, revision: "V1", licenseKind: lic, evidenceKeys: ["BOK_CUM"] },
        actorId: "BOK",
        actorRole: "policymaker",
        modality: "decided",
        scope: { isAggregateSum: false, subject: "KR_BASE_RATE" },
        asOfPeriod: ["2026-07-16", "2026-11-26"],
        geoId: "KR",
        assetScope: "na",
        isProvisional: false,
        sampleSize: null,
        seriesVersion: "BOK_MPC",
        excludedLaterEvent: null,
        metric: {
          metricKind: "cumulative_delta",
          unit: "%p",
          value: "0.75",
          series: "base",
          from: "2026-07-16",
          to: "2026-11-26",
          eventIds: ["BOK_20260716", "BOK_20260827", "BOK_20261126"],
          count: 3,
        },
      });
    }
    lockedSummaryLines.push(
      "[ClaimIR-금리잠금] 한국은행 기준금리: 11월 26일 0.25%p 인상해 연 3.25%(수준). 7월 이후 넉 달여 세 차례 누적 0.75%p 인상(단발 인상 아님).",
    );
    scopeGuardNotes.push(
      "절대 '11월 인상분(연 3.25%)' 금지! 인상분은 0.25%p, 연 3.25%는 인상 후 수준. 0.75%p는 반드시 '7월 이후 세 차례 누적' 기산점과 횟수를 병기.",
    );
  }

  // 5) 한국은행 ECOS 10월 신규 기업대출금리(잠정) 연 4.55% vs 10월 말 기준금리 연 3.00%
  if (/(?:한국은행|한은|ECOS|예금은행)/.test(combined) && /기업대출금리/.test(combined) && /4\.55%/.test(combined)) {
    claims.push({
      claimId: `I${idx + 1}_ECOS_CORP_OCT`,
      evidence: { sourceId: srcId, revision: "V1", licenseKind: lic, evidenceKeys: ["ECOS_OCT"] },
      actorId: "BOK",
      actorRole: "observer",
      modality: "observed",
      scope: { isAggregateSum: false, subject: "KR_CORP_NEW_LOAN" },
      asOfPeriod: "2026-10",
      geoId: "KR",
      assetScope: "na",
      isProvisional: true,
      sampleSize: null,
      seriesVersion: "ECOS_WAIR",
      excludedLaterEvent: "BOK_20261126_HIKE_025PP",
      metric: {
        metricKind: "rate_level",
        unit: "%",
        annual: true,
        series: "corp_new",
        basis: "monthly_weighted",
        value: "4.55",
        qualifier: "eq",
      },
    });
    lockedSummaryLines.push(
      "[ClaimIR-ECOS금리잠금] 한국은행 10월 예금은행 신규 기업대출금리(잠정) 연 4.55%(전월 대비 +0.06%p) · 10월 말 기준금리 연 3.00% 대비 +1.55%p. 11월 26일 기준금리 0.25%p 인상(연 3.00%→3.25%)은 아직 반영 전.",
    );
    scopeGuardNotes.push(
      "절대 '11월 기준금리 인상분(연 3.25%)' 금지! 반드시 '11월 기준금리 0.25%p 인상(연 3.25%) 반영 전' 또는 '11월 인상 전'으로 표기.",
    );
  }

  // 6) 미 연준 기준금리 범위 (4.00~4.25%)
  if (/(?:연준|Fed|FOMC|미국)/i.test(combined) && /4\.0(?:0)?\s*[~-]\s*4\.25%/.test(combined)) {
    claims.push({
      claimId: `I${idx + 1}_FED_RANGE`,
      evidence: { sourceId: srcId, revision: "V1", licenseKind: lic, evidenceKeys: ["FED_TARGET"] },
      actorId: "US_FED",
      actorRole: "policymaker",
      modality: "decided",
      scope: { isAggregateSum: false, subject: "US_FED_TARGET" },
      asOfPeriod: "2026-12",
      geoId: "US",
      assetScope: "na",
      isProvisional: false,
      sampleSize: null,
      seriesVersion: "FOMC",
      excludedLaterEvent: null,
      metric: {
        metricKind: "rate_range",
        unit: "%",
        annual: true,
        series: "fed_target",
        lo: "4.00",
        hi: "4.25",
        loClosed: true,
        hiClosed: true,
        approx: false,
      },
    });
    lockedSummaryLines.push(
      "[ClaimIR-연준범위잠금] 미 연준 기준금리 목표범위는 연 4.00~4.25%(0.25%p 인상) — 상단 단일값(4.25%) 축약 금지.",
    );
  }

  return {
    issueId,
    claims,
    lockedSummaryLines,
    scopeGuardNotes,
  };
}

/**
 * 월간 차트(`MonthlyRegionalChart[]`)에서 저표본·동월 기준금리 잠금 컨텍스트를 생성한다.
 */
export function buildMonthlyChartClaimContext(charts?: readonly MonthlyRegionalChart[]): {
  isLowSampleTx: boolean;
  txSampleSize: number | null;
  lockedChartLines: string[];
} {
  if (!charts || charts.length === 0) {
    return { isLowSampleTx: false, txSampleSize: null, lockedChartLines: [] };
  }
  const lockedChartLines: string[] = [];
  let isLowSampleTx = false;
  let txSampleSize: number | null = null;

  for (const ch of charts) {
    if (ch.chartType === "molit_tx_price_trend" || ch.unit === "건") {
      const closedPoints = (ch.series ?? []).filter((pt) => !/잠정/.test(pt.label));
      const validMonths = closedPoints.filter(
        (pt) => pt.primaryValue >= 3 && pt.displaySecondary && !/부족|없음|미산출/.test(pt.displaySecondary),
      ).length;
      const lastClosed = closedPoints[closedPoints.length - 1];
      txSampleSize = lastClosed ? lastClosed.primaryValue : null;
      isLowSampleTx = (txSampleSize !== null && txSampleSize < 3) || validMonths <= 2;

      lockedChartLines.push(
        `[차트01-잠금] ${ch.regionLabel} 통건물 실거래 · 기준="${ch.asOf ?? ""}" · 마감월(${lastClosed?.label ?? "최근"}) ${txSampleSize ?? 0}건(확정 마감, 10월은 잠정이 아님) · 대표값="${ch.highlightMetric?.value ?? ""}" · 보조="${ch.highlightMetric?.deltaText ?? ""}"`,
      );
      if (txSampleSize !== null && txSampleSize <= 6) {
        lockedChartLines.push(
          `[소표본-잠금] 마감월 표본이 ${txSampleSize}건(n<=6)이므로 '시세 급락/대표 시세'로 단정하지 말고 건수와 참고값 한계를 명시할 것.`,
        );
      }
    } else if (ch.chartType === "bok_loan_rate_cap_spread") {
      lockedChartLines.push(
        `[차트02-잠금] ${ch.title} · 대표값="${ch.highlightMetric?.value ?? ""}" · 보조="${ch.highlightMetric?.deltaText ?? ""}" (10월 대출 연 4.55% vs 10월 말 기준 연 3.00% = +1.55%p · 11월 26일 0.25%p 인상→연 3.25% 반영 전).`,
      );
    }
  }

  return { isLowSampleTx, txSampleSize, lockedChartLines };
}
