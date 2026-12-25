/**
 * @file scripts/qa/newsletter-editorial-gate.mts
 * @description Offline deterministic editorial golden gate for Track 1 (`npm run qa:newsletter:editorial`).
 *
 * Zero network / zero LLM cost. Asserts:
 *  1) All 8 canonical Market Trends regions return strictly 4 Live-DB Truth Pillars, zero frozen `2026-10` /
 *     fabricated `#5~#8` strings, zero malformed Korean money tokens, and valid `CompactRegionalFactSheet`.
 *  2) Empty-DB `syntheticFallbackAllowed: false` honestly reports `no_data` / `delayed` without fallback numbers.
 *  3) Newsletter v11.5 money formatters (`formatKoreanWonShort`, `normalizeKoreanNumberCommas`, `formatPriceKo`)
 *     enforce commas and `만 원` under 1억.
 *  4) `evaluateGateG11` blocks `G11_KOREAN_MONEY_FORMAT` and 4-slot `G11_CROSS_SLOT_STAT_ECHO`, and passes clean drafts.
 *  5) `buildMobileLead60CharHook` / `trimPreservingAtomicNumbers` never slice decimals/units mid-number at 28 or 58 chars.
 *  6) Scans any cached JSON drafts in `.data/newsletter-v115-oracle/` (non-fatal if directory only holds snapshots).
 */

import * as fs from "node:fs";
import * as path from "node:path";
import {
  buildCompactRegionalFactSheet,
  buildLiveTrendAnalyses,
  type TrendRentalRow,
} from "../../src/domain/trends/analysis-engine";
import type { TrendRawTransaction } from "../../src/domain/trends/tx-ledger";
import { R22_REGION_SCOPE_MAP, type R22CanonicalRegionKey } from "../../src/domain/magazine/r22-contracts";
import { formatKoreanWonShort } from "../../src/domain/magazine/v11/fact-pack-builder";
import { evaluateGateG11 } from "../../src/domain/magazine/v11/gate-g11-editorial-honesty";
import { normalizeKoreanNumberCommas } from "../../src/domain/magazine/v11/whole-edition-writer";
import { buildMobileLead60CharHook } from "../../src/domain/magazine/editorial-copy-contract";
import { formatPriceKo } from "../../src/lib/magazine/view-helpers";
import type { DraftV115, FactPackV11 } from "../../src/domain/magazine/v11/types";

interface GateCheckResult {
  name: string;
  passed: boolean;
  detail: string;
}

const REGIONS: readonly R22CanonicalRegionKey[] = [
  "gbd",
  "cbd",
  "ybd",
  "seongsu",
  "mapo",
  "songpa",
  "bundang",
  "seoul_all",
] as const;

const BANNED_TRENDS_STRINGS = [
  "2026-10-01",
  "2026-10-31",
  "11조 7,427억",
  "8건 → 7건",
  "심의 완료 2건",
  "+0.16%",
  "8월 거래 1건 계약 해제가 오늘",
] as const;

const SUB_EOK_RE = /(?<![\d,.])0\.\d+\s*억(?:\s*원)?/;
const UNCOMMA_MONEY_RE = /(?<![\d,.])\d{4,}(?:\.\d+)?\s*(?:억|만|조)(?:\s*원)?/;

function makeSampleDecTx(regionKey: R22CanonicalRegionKey): TrendRawTransaction[] {
  const code = R22_REGION_SCOPE_MAP[regionKey].codeSet[0] ?? "11680";
  return [
    { id: `d1-${regionKey}`, sigungu_code: code, transaction_date: "2026-12-05", transaction_price: 9_500_000_000, building_area: 600, building_type: "일반" },
    { id: `d2-${regionKey}`, sigungu_code: code, transaction_date: "2026-12-10", transaction_price: 12_000_000_000, building_area: 750, building_type: "일반" },
    { id: `d3-${regionKey}`, sigungu_code: code, transaction_date: "2026-12-14", transaction_price: 8_200_000_000, building_area: 520, building_type: "일반" },
    { id: `d4-${regionKey}`, sigungu_code: code, transaction_date: "2026-12-18", transaction_price: 6_800_000_000, building_area: 480, building_type: "일반" },
    { id: `d5-${regionKey}`, sigungu_code: code, transaction_date: "2026-12-20", transaction_price: 15_000_000_000, building_area: 800, building_type: "일반", cdeal_type: "O" },
    { id: `p1-${regionKey}`, sigungu_code: code, transaction_date: "2026-11-04", transaction_price: 7_500_000_000, building_area: 500, building_type: "일반" },
    { id: `p2-${regionKey}`, sigungu_code: code, transaction_date: "2026-11-11", transaction_price: 11_000_000_000, building_area: 700, building_type: "일반" },
    { id: `p3-${regionKey}`, sigungu_code: code, transaction_date: "2026-11-19", transaction_price: 9_000_000_000, building_area: 620, building_type: "일반" },
  ];
}

function makeMinimalPack(): FactPackV11 {
  return {
    id: "pack-editorial-gate",
    mode: "fixture",
    cutoff: "2026-12-23T12:00:00.000Z",
    packHash: "gatehash",
    sources: [],
    facts: [],
    rules: [],
  };
}

function makeMinimalDraft(overrides: Partial<DraftV115> = {}): DraftV115 {
  return {
    cadence: "weekly",
    packHash: "gatehash",
    audience: "buyer",
    region: "seongsu",
    period: ["2026-12-16", "2026-12-23"],
    factTable: [],
    cover: {
      title: { text: "성수 공실률 4.37%, 매입가 협상 구간 진입", slots: [], claims: [] },
      titleChunks: ["성수 공실률 4.37%,", "매입가 협상 구간 진입"],
      lead: { text: "최근 거래와 조달금리, 상권 공실을 함께 점검했습니다.", slots: [], claims: [] },
    },
    briefing: [
      { text: "성수 실거래 총액은 2,250억 9,000만 원으로 거래 선별이 뚜렷했습니다.", slots: [], claims: [] },
      { text: "대환 시 연 4.55% 대출금리를 반영한 월 이자 여력을 먼저 확인해야 합니다.", slots: [], claims: [] },
      { text: "저층 상가와 상층 오피스 임대료 감내력을 분리해 실사하는 편이 유리합니다.", slots: [], claims: [] },
    ],
    cards: [
      {
        id: "c1",
        eventId: "ev1",
        leadFactId: "f1",
        memoTone: "sky",
        headline: { text: "성수 중대형 상가 공실 안정세 유지", slots: [], claims: [] },
        headlineChunks: ["성수 중대형 상가", "공실 안정세 유지"],
        strip: [],
        kpiItems: [{ text: "공실률 4.37%", tone: "green", factIds: ["f1"] }],
        zoneA: { text: "한국부동산원 2026년 3분기 통계 비교 결과 성수 공실률은 4.37%였습니다.", slots: [], claims: [] },
        zoneB: { text: "저층부 임차인 갱신 시 주변 임대료를 대조해 보세요.", slots: [], claims: [] },
        pointLabel: "매수 포인트",
        notes: [],
        sourceRefs: [],
      },
    ],
    charts: [],
    l3: [],
    sourceRefs: [],
    teaser: {
      title: { text: "성수 공실률 4.37%, 매입가 협상 구간 진입", slots: [], claims: [] },
      bullets: [{ text: "실거래 2,250억 9,000만 원 및 금리 여력 점검", slots: [], claims: [] }],
    },
    ...overrides,
  };
}

function main(): void {
  const checks: GateCheckResult[] = [];
  const asOfIso = "2026-12-23T12:00:00+09:00";
  const macroRows = [
    { series_code: "BOK_CORP_LOAN_NEW", period_label: "202611", value: 4.55 },
    { series_code: "BOK_CORP_LOAN_NEW", period_label: "202610", value: 4.49 },
    { series_code: "BOK_BASE_RATE", period_label: "202611", value: 3.0 },
    { series_code: "BOK_BASE_RATE", period_label: "202610", value: 3.0 },
    { series_code: "KTB_3Y", period_label: "20261222", value: 3.12 },
  ];
  const seoulRentalRows: TrendRentalRow[] = [
    { region: "seoul", quarter: "2026Q3", vacancy_rate: 8.95, rental_index: 101.2 },
  ];

  // 1) 8-region Live-DB rolling sweep
  const regionViolations: string[] = [];
  for (const rk of REGIONS) {
    const details = buildLiveTrendAnalyses({
      regionKey: rk,
      transactionsOverride: makeSampleDecTx(rk),
      macroRows,
      rentalRows: [{ region: rk, quarter: "2026Q3", vacancy_rate: 4.37, rental_index: 102.4 }],
      seoulRentalRows,
      asOfIso,
      windowMode: "rolling_30d",
      syntheticFallbackAllowed: false,
    });
    if (details.length !== 4) {
      regionViolations.push(`${rk}: expected 4 pillars, got ${details.length}`);
    }
    if (details[0]?.periodLabel !== "최근 30일" || details[1]?.periodLabel !== "최근 30일") {
      regionViolations.push(`${rk}: tx/py periodLabel not rolling 30d`);
    }
    const serialized = JSON.stringify(details);
    for (const banned of BANNED_TRENDS_STRINGS) {
      if (serialized.includes(banned)) {
        regionViolations.push(`${rk}: banned string "${banned}" leaked`);
      }
    }
    if (SUB_EOK_RE.test(serialized)) {
      regionViolations.push(`${rk}: sub-1억 decimal format leaked`);
    }
    if (UNCOMMA_MONEY_RE.test(serialized)) {
      regionViolations.push(`${rk}: uncomma'd 4-digit money token leaked`);
    }
    const sheet = buildCompactRegionalFactSheet(details);
    if (sheet.items.length !== 4 || sheet.synthetic) {
      regionViolations.push(`${rk}: invalid CompactRegionalFactSheet`);
    }
  }
  checks.push({
    name: "trends_8region_live_rolling_sweep",
    passed: regionViolations.length === 0,
    detail: regionViolations.length === 0 ? "8/8 regions passed (4 pillars, 0 static leaks, 0 money errors)" : regionViolations.join(" | "),
  });

  // 2) Empty-DB honesty check (no synthetic fallback numbers)
  const emptyDetails = buildLiveTrendAnalyses({
    regionKey: "seongsu",
    transactionsOverride: [],
    macroRows: [],
    rentalRows: [],
    seoulRentalRows: [],
    asOfIso,
    windowMode: "rolling_30d",
    syntheticFallbackAllowed: false,
  });
  const emptyStr = JSON.stringify(emptyDetails);
  const emptyLeaks = ["4.37", "9.9", "4.55", "5.38"].filter((tok) => emptyStr.includes(tok));
  const emptyStatesOk =
    emptyDetails[0]?.availabilityState === "no_data" &&
    emptyDetails[2]?.availabilityState === "delayed" &&
    emptyDetails[3]?.availabilityState === "delayed" &&
    emptyLeaks.length === 0;
  checks.push({
    name: "trends_empty_db_honesty",
    passed: emptyStatesOk,
    detail: emptyStatesOk
      ? "PASS (no_data/delayed states honored, 0 fabricated fallbacks)"
      : `FAIL states=${emptyDetails.map((d) => d.availabilityState).join(",")} leaks=${emptyLeaks.join(",")}`,
  });

  // 3) Korean CRE money & comma formatters (헌법 §3 · R6 §0-4 대표 승인: 10억 이상 소수점 억 금지, 10,000억 이상 조 단위)
  const fmtWonBig = formatKoreanWonShort(BigInt(225_090_000_000));
  const fmtWonJo = formatKoreanWonShort(BigInt("1050000000000"));
  const fmtWonSub = formatKoreanWonShort(BigInt(54_000_000));
  const normText = normalizeKoreanNumberCommas("평당 0.54억 원, 대지 0.53억/평, 총 2250.9억 원 (2026년 3066억 원)");
  const fmtPrice = formatPriceKo(225_090_000_000);
  const moneyOk =
    fmtWonBig === "2,250억 9,000만 원" &&
    fmtWonJo === "1조 500억 원" &&
    fmtWonSub === "5,400만 원" &&
    normText === "평당 5,400만 원, 대지 5,300만 원/평, 총 2,250억 9,000만 원 (2026년 3,066억 원)" &&
    fmtPrice === "2,250억 9,000만";
  checks.push({
    name: "korean_cre_money_formatters",
    passed: moneyOk,
    detail: moneyOk
      ? `PASS (${fmtWonBig} · ${fmtWonSub} · ${fmtPrice})`
      : `FAIL big="${fmtWonBig}" sub="${fmtWonSub}" norm="${normText}" price="${fmtPrice}"`,
  });

  // 4) G11 money format & cross-slot stat echo gates
  const cleanReport = evaluateGateG11(makeMinimalDraft(), makeMinimalPack());
  const badMoneyReport = evaluateGateG11(
    makeMinimalDraft({
      briefing: [
        { text: "평당 0.54억 원, 총액 2250.9억 원 거래가 확인됐습니다.", slots: [], claims: [] },
        { text: "금리 변동을 함께 살펴봐야 합니다.", slots: [], claims: [] },
        { text: "상권별 임대료 차이를 비교하세요.", slots: [], claims: [] },
      ],
    }),
    makeMinimalPack(),
  );
  const badEchoReport = evaluateGateG11(
    makeMinimalDraft({
      cover: {
        title: { text: "성수 공실률 4.37% 하락 흐름", slots: [], claims: [] },
        lead: { text: "성수 상권을 점검했습니다.", slots: [], claims: [] },
      },
      briefing: [
        { text: "성수 공실률 4.37%로 집계됐습니다.", slots: [], claims: [] },
        { text: "금리 여력을 함께 확인하세요.", slots: [], claims: [] },
        { text: "임차 갱신 협상 시점을 보세요.", slots: [], claims: [] },
      ],
      cards: [
        {
          id: "c1",
          eventId: "ev1",
          leadFactId: "f1",
          memoTone: "sky",
          headline: { text: "성수 공실률 4.37% 저점 유지", slots: [], claims: [] },
          strip: [],
          kpiItems: [{ text: "공실률 4.37%", tone: "green", factIds: ["f1"] }],
          zoneA: { text: "한국부동산원 2026년 3분기 통계 비교 성수 공실률 4.37%였습니다.", slots: [], claims: [] },
          zoneB: { text: "1층과 상층부 조건을 분리해 보세요.", slots: [], claims: [] },
          pointLabel: "매수 포인트",
          notes: [],
          sourceRefs: [],
        },
      ],
    }),
    makeMinimalPack(),
  );
  const g11Ok =
    cleanReport.blockCount === 0 &&
    badMoneyReport.findings.some((f) => f.code === "G11_KOREAN_MONEY_FORMAT" && f.severity === "BLOCK") &&
    badEchoReport.findings.some((f) => f.code === "G11_CROSS_SLOT_STAT_ECHO" && f.severity === "BLOCK");
  checks.push({
    name: "g11_money_and_cross_slot_echo_gate",
    passed: g11Ok,
    detail: g11Ok
      ? "PASS (clean=0 blocks, badMoney=BLOCK, 4-slot echo=BLOCK)"
      : `FAIL cleanBlocks=${cleanReport.blockCount} badMoney=${badMoneyReport.findings.map((f) => f.code).join(",")} badEcho=${badEchoReport.findings.map((f) => f.code).join(",")}`,
  });

  // 5) Atomic numeric span preservation in Kakao 28-char / 58-char hooks
  const hookSamples = [
    { raw: "성수 중대형 상가 공실률 4.37% 하락 흐름", maxChars: 28, forbiddenRe: /(?:4\.3%|4\.3(?=\s|$)|4\.(?=\s|$))/ },
    { raw: "강남·홍대 상권 공실률 격차 21.53%p 확대 주의", maxChars: 28, forbiddenRe: /(?:21\.5%|(?<!\d\.)53%p|21\.(?=\s|$))/ },
    { raw: "성수동 통건물 실거래 합계 2,250.9억 원 돌파", maxChars: 28, forbiddenRe: /(?:2,250\.(?=\s|$)|2,250억)/ },
    { raw: "성수 상권 공실률 4.37% · 강남 대비 낮은 공실률로 임대 방어력 확인", maxChars: 58, forbiddenRe: /(?:4\.3%|4\.(?=\s|$))/ },
  ];
  const hookErrors: string[] = [];
  for (const s of hookSamples) {
    const out = buildMobileLead60CharHook({ headline: s.raw, maxChars: s.maxChars });
    if (Array.from(out).length > s.maxChars) {
      hookErrors.push(`len>${s.maxChars}: "${out}"`);
    }
    if (s.forbiddenRe.test(out)) {
      hookErrors.push(`sliced(${s.forbiddenRe}) in "${out}"`);
    }
    if (/\d+\.$/.test(out)) {
      hookErrors.push(`dangling decimal in "${out}"`);
    }
  }
  checks.push({
    name: "kakao_hook_atomic_numeric_preservation",
    passed: hookErrors.length === 0,
    detail: hookErrors.length === 0 ? "PASS (4/4 28/58-char samples intact)" : hookErrors.join(" | "),
  });

  // 5b) G11 news-ratio floor & anti-robotic prose gate
  const newsOnlyPack: FactPackV11 = {
    ...makeMinimalPack(),
    facts: [
      { id: "fn1", sourceIds: [], eventId: "ev-n1", region: "gbd", place: "역삼동", asset: "news", stage: "contract", structure: "assetDeal", metric: "SK하이닉스 역삼동 3,135평 매입", denominator: "대지", sample: { kind: "case", n: 1 }, status: "final", eventAt: "2026-12-23T00:00:00Z", firstPublicAt: "2026-12-23T00:00:00Z", asOf: "2026-12-23", cause: null, comparisonMode: "lead" },
      { id: "fn2", sourceIds: [], eventId: "ev-n2", region: "all", place: "서울", asset: "news", stage: "observation", structure: "financing", metric: "HUG 임대리츠 회사채 지원", denominator: "금리", sample: { kind: "series" }, status: "final", eventAt: "2026-12-23T00:00:00Z", firstPublicAt: "2026-12-23T00:00:00Z", asOf: "2026-12-23", cause: null, comparisonMode: "lead" },
    ],
  };
  const anchorOnlyDailyReport = evaluateGateG11(
    makeMinimalDraft({
      cadence: "daily",
      region: "gbd",
      cover: { title: { text: "강남 공실률 26.40% 점검", slots: [], claims: [] }, lead: { text: "강남 지표입니다.", slots: [], claims: [] } },
      cards: [
        {
          id: "c1",
          eventId: "ev-anchor-tx-gbd-daily-2026-12-21",
          leadFactId: "fa1",
          memoTone: "sky",
          headline: { text: "강남 통건물 집계", slots: [], claims: [] },
          strip: [],
          kpiItems: [{ text: "20건", tone: "neutral", factIds: [] }],
          zoneA: { text: "집계가 나왔습니다. 수치가 컸습니다. 거래가 줄었습니다.", slots: [], claims: [] },
          zoneB: { text: "해당 조건을 차분히 확인해 두셔야 합니다.", slots: [], claims: [] },
          pointLabel: "매수 포인트",
          notes: [],
          sourceRefs: [],
        },
      ],
    }),
    newsOnlyPack,
  );
  const journalismGateOk =
    anchorOnlyDailyReport.findings.some((f) => f.code === "G11_NEWS_RATIO_FLOOR" && f.severity === "BLOCK") &&
    anchorOnlyDailyReport.findings.some((f) => f.code === "G11_ROBOTIC_PROSE" && f.severity === "BLOCK");
  checks.push({
    name: "g11_news_ratio_and_robotic_prose_gate",
    passed: journalismGateOk,
    detail: journalismGateOk
      ? "PASS (anchor-only daily & v10 boilerplate blocked)"
      : `FAIL findings=${anchorOnlyDailyReport.findings.map((f) => f.code).join(",")}`,
  });

  // 6) Optional cached oracle draft telemetry scan (non-fatal if no draft outputs cached)
  const oracleDir = path.join(process.cwd(), ".data", "newsletter-v115-oracle");
  let cachedDraftCount = 0;
  let cachedIssueCount = 0;
  if (fs.existsSync(oracleDir)) {
    const jsonFiles = fs.readdirSync(oracleDir).filter((f) => f.endsWith(".json"));
    for (const jf of jsonFiles) {
      try {
        const parsed = JSON.parse(fs.readFileSync(path.join(oracleDir, jf), "utf8")) as Record<string, unknown>;
        if (parsed && parsed.version === "v11.5" && Array.isArray(parsed.cards) && Array.isArray(parsed.briefing)) {
          cachedDraftCount += 1;
          const r = evaluateGateG11(parsed as unknown as DraftV115, makeMinimalPack());
          cachedIssueCount += r.findings.filter(
            (f) => f.code === "G11_KOREAN_MONEY_FORMAT" || f.code === "G11_CROSS_SLOT_STAT_ECHO",
          ).length;
        }
      } catch {
        // ignore non-draft JSON snapshots
      }
    }
  }

  console.log("=== qa:newsletter:editorial ===");
  for (const c of checks) {
    console.log(`[${c.passed ? "PASS" : "FAIL"}] ${c.name}: ${c.detail}`);
  }
  console.log(`[INFO] cached_oracle_drafts=${cachedDraftCount} new_gate_findings=${cachedIssueCount}`);

  const failed = checks.filter((c) => !c.passed);
  if (failed.length > 0) {
    console.error(`EDITORIAL_GATE_FAIL: ${failed.length}/${checks.length} checks failed`);
    process.exit(1);
  }
  console.log(`EDITORIAL_GATE_PASS: ${checks.length}/${checks.length} checks passed`);
}

main();
