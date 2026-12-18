/**
 * scripts/qa/newsletter-golden-rehearsal-g0.ts
 *
 * 상용화 UAT 사전 리허설 G0(오프라인 원장).
 * - 입력: Round 7 라이브 파일럿 검증본(`2026-12-18-r28-run7/live-pilot/live-samples.json`)에서 6개 사례를 고정 스냅샷으로 동결한다.
 * - 판정: 사례별 정상본 검사(V-NL-01~05) + 한 조건만 바꾼 실패 입력을 현재 게이트가 잡는지(검출 매트릭스)를 기록한다.
 * - 외부 모델·DB·발송 호출 없음. 정답 후보는 사람 원천 대조 서명 전까지 `sourceVerified=false`로 둔다.
 *
 * 실행: npx tsx --tsconfig tsconfig.json scripts/qa/newsletter-golden-rehearsal-g0.ts
 */
import fs from "node:fs";
import path from "node:path";
import { createHash } from "node:crypto";
import { execSync } from "node:child_process";
import {
  R22_COPY_BUDGET,
  countNfcCodepoints,
  evaluateNewEditionApprovalContract,
} from "@/domain/magazine/r22-contracts";
import { checkV9SymmetricInvariants, summarizeInvariantSeverity } from "@/lib/qa/v9-symmetric-invariants";
import { lintNewsletterRecordV2 } from "@/lib/qa/live-pipeline-v2-linter";
import { findVerbatimCopyOverlap } from "@/domain/magazine/fact-atoms";
import { toPreferredRegionLabelsForV10Key, type V10EnsembleRegionKey } from "@/domain/magazine/v10-ensemble-types";

type AnyRecord = Record<string, any>;

interface FrozenEdition {
  caseId: string;
  cadence: "daily" | "weekly" | "monthly";
  regionKey: V10EnsembleRegionKey;
  audienceRole: "buyer" | "owner";
  toneStance: "positive" | "neutral" | "negative";
  periodKey: string;
  headline: string;
  briefing: string[];
  cards: Array<{ channel: string; memoTone: string; title: string; brief: string; sources: string[]; publishedAtYmd?: string }>;
  monthlyCharts: AnyRecord[];
  groundingContext: string;
}

interface ExpectedFacts {
  caseId: string;
  /** 고객 화면에 반드시 그대로 나타나야 하는 원천 수치·표기(후보 정답). */
  mustAppear: string[];
  sourceRefs: string[];
}

const ISSUE_DATE = "2026-12-18";
const REPO = process.cwd();
const PILOT = path.join(REPO, "docs/credeal-phase1-r22-results/2026-12-18-r28-run7/live-pilot/live-samples.json");
const OUT = path.join(REPO, "docs/credeal-phase1-r22-results/2026-12-18-golden-rehearsal-g0");

const CASES: Array<Pick<FrozenEdition, "caseId" | "cadence" | "regionKey" | "audienceRole" | "toneStance">> = [
  { caseId: "GR-01", cadence: "daily", regionKey: "gbd", audienceRole: "buyer", toneStance: "positive" },
  { caseId: "GR-02", cadence: "daily", regionKey: "bundang", audienceRole: "owner", toneStance: "positive" },
  { caseId: "GR-03", cadence: "weekly", regionKey: "seongsu", audienceRole: "buyer", toneStance: "neutral" },
  { caseId: "GR-04", cadence: "weekly", regionKey: "songpa", audienceRole: "owner", toneStance: "negative" },
  { caseId: "GR-05", cadence: "monthly", regionKey: "gbd", audienceRole: "buyer", toneStance: "negative" },
  { caseId: "GR-06", cadence: "monthly", regionKey: "ybd", audienceRole: "owner", toneStance: "neutral" },
];

/** 후보 정답(이번 주 근거 자료 기준). 사람 원천 대조 서명 전까지 sourceVerified=false. */
const EXPECTED: ExpectedFacts[] = [
  { caseId: "GR-01", mustAppear: ["4,152만 원", "3,227만 원", "3.510%", "3.555%", "4.87%", "26.40%"], sourceRefs: ["아주경제 2026-12-16", "한국은행 ECOS 817Y002 2026-12-17/12-11", "한국부동산원 R-ONE 2026년 3분기"] },
  { caseId: "GR-02", mustAppear: ["0.60%", "11.97%", "4.10%", "10.91%", "3.510%"], sourceRefs: ["한국부동산원 R-ONE 2026년 3분기", "한국은행 ECOS 817Y002"] },
  { caseId: "GR-03", mustAppear: ["1억 5,975만 원", "4.37%", "9.90%", "11조 7,427억 원", "10.5조 원"], sourceRefs: ["땅집고(디비리츠) 2026-12-16", "한국부동산원 R-ONE 2026년 3분기", "국회예산정책처 나보포커스 제187호"] },
  { caseId: "GR-04", mustAppear: ["33층", "6건", "16.05%", "9.90%", "2.4%"], sourceRefs: ["매일일보 2026-12-10(서울시 12-09 심의)", "한국부동산원 R-ONE 2026년 3분기", "OECD Revenue Statistics 2026"] },
  { caseId: "GR-05", mustAppear: ["23건", "19건", "4.55%", "3.00%", "3.25%", "0.25%p", "4.87%", "26.40%"], sourceRefs: ["국토교통부 실거래 공개자료(자체 집계)", "한국은행 ECOS 기업대출금리·기준금리", "한국부동산원 R-ONE 2026년 3분기"] },
  { caseId: "GR-06", mustAppear: ["6건", "7건", "4.55%", "3.00%", "7.92%", "17.45%", "1.19%", "5.38%"], sourceRefs: ["국토교통부 실거래 공개자료(자체 집계)", "한국은행 ECOS", "한국부동산원 R-ONE 2026년 3분기"] },
];

const OWNER_FORBIDDEN = /매입가|관심\s*건물|인수\s*대출|계약\s*전에/;
const BUYER_FORBIDDEN = /보유\s*건물|재계약|대환/;
const NEGATIVE_SOFT_END = /(?:충분합니다|좋겠습니다|유리합니다)\.$/;

function sha256(text: string): string {
  return createHash("sha256").update(text, "utf8").digest("hex");
}

function clean(t: string): string {
  return String(t ?? "").replace(/\u00A0/g, " ").normalize("NFC").trim();
}

function freeze(): FrozenEdition[] {
  const raw = JSON.parse(fs.readFileSync(PILOT, "utf8")) as { ensembles: AnyRecord[] };
  return CASES.map((c) => {
    const row = raw.ensembles.find(
      (e) =>
        e.quality_status === "verified" &&
        e.cadence === c.cadence &&
        e.region_key === c.regionKey &&
        e.audience_role === c.audienceRole &&
        e.tone_stance === c.toneStance,
    );
    if (!row) throw new Error(`frozen source missing: ${c.caseId}`);
    return {
      ...c,
      periodKey: String(row.period_key),
      headline: String(row.headline),
      briefing: (row.briefing_bullets ?? []).map(String),
      cards: (row.unit_issues_snapshot ?? []).map((u: AnyRecord) => ({
        channel: String(u.channel),
        memoTone: String(u.memoTone ?? "sky"),
        title: String(u.title ?? ""),
        brief: String(u.brief ?? ""),
        sources: Array.isArray(u.sources) ? u.sources.map(String) : [],
        publishedAtYmd: u.publishedAtYmd ? String(u.publishedAtYmd) : undefined,
      })),
      monthlyCharts: Array.isArray(row.monthly_charts) ? row.monthly_charts : [],
      groundingContext: String(row.grounding_context ?? ""),
    };
  });
}

function invariants(e: FrozenEdition) {
  return checkV9SymmetricInvariants({
    cadence: e.cadence,
    audienceRole: e.audienceRole,
    toneStance: e.toneStance,
    preferredRegions: toPreferredRegionLabelsForV10Key(e.regionKey),
    headline: e.headline,
    briefingBody: e.briefing.map((b) => `• ${b}`).join("\n"),
    unitIssues: e.cards.map((u, i) => ({ id: `card-${i}`, title: u.title, brief: u.brief, channel: u.channel as never, memoTone: u.memoTone as never })),
    groundingContext: e.groundingContext,
  } as never);
}

function lint(e: FrozenEdition) {
  return lintNewsletterRecordV2({
    id: `g0-${e.caseId}`,
    category: "newsletter",
    title: e.caseId,
    subtitle: "",
    auditFocus: "",
    cadence: e.cadence,
    toneStance: e.toneStance,
    voicePreset: "calm_advisor",
    audienceRole: e.audienceRole,
    defaultFontScale: "normal",
    yearMonthLabel: "2026-11",
    issueDate: ISSUE_DATE,
    preferredRegions: toPreferredRegionLabelsForV10Key(e.regionKey),
    preferredChannels: e.cards.map((u) => u.channel) as never,
    brokerName: "시험중개",
    brokerOffice: "시험중개사무소",
    brokerPhone: "02-0000-0000",
    rawCandidateArticles: [],
    monthlyCharts: e.monthlyCharts as never,
    headline: e.headline,
    briefingBody: e.briefing.map((b) => `• ${b}`).join("\n"),
    unitIssues: e.cards.map((u, i) => ({ id: `card-${i}`, channel: u.channel, memoTone: u.memoTone, title: u.title, brief: u.brief, sources: u.sources })) as never,
    selectedDeals: [],
    dealComments: {},
    clusterUsedFallback: false,
    oracles: [],
  } as never);
}

function contract(e: FrozenEdition) {
  return evaluateNewEditionApprovalContract({
    cadence: e.cadence,
    format: "standard",
    headline: e.headline,
    briefingLines: e.briefing,
    unitIssues: e.cards.map((u, i) => ({ id: `card-${i}`, channel: u.channel as never, memoTone: u.memoTone as never, title: u.title, brief: u.brief, sources: u.sources, rights: "allowed", sourceReady: true })) as never,
    monthlyCharts: e.cadence === "monthly" ? (e.monthlyCharts as never) : [],
    expectedRegionKey: e.regionKey,
    actualRegionKey: e.regionKey,
  } as never);
}

/** 모든 게이트를 합친 차단 신호(S0/S1 불변식, L0 P0, R2.2 승인 계약). */
function gateSignals(e: FrozenEdition) {
  const inv = invariants(e);
  const sev = summarizeInvariantSeverity(inv);
  const l0 = lint(e).filter((v) => v.severity === "P0");
  const r22 = contract(e);
  return {
    s0: sev.s0,
    s1: sev.s1,
    p0: l0.length,
    r22Blocked: !r22.readyForApproval,
    reasons: [
      ...inv.filter((v) => v.severity === "S0" || v.severity === "S1").map((v) => `${v.invariantId}/${v.severity}@${v.slotId}`),
      ...l0.map((v) => `${v.ruleId}/P0@${v.slotId}`),
      ...(r22.readyForApproval ? [] : r22.reasons.map((r: AnyRecord) => `R22/${r.code}@${r.slotId ?? "-"}`)),
    ].slice(0, 8),
  };
}

function blocked(sig: ReturnType<typeof gateSignals>): boolean {
  return sig.s0 > 0 || sig.s1 > 0 || sig.p0 > 0 || sig.r22Blocked;
}

type Mutation = { id: string; caseId: string; vId: string; description: string; apply: (e: FrozenEdition) => FrozenEdition };

const clone = (e: FrozenEdition): FrozenEdition => JSON.parse(JSON.stringify(e));
const replaceInCards = (e: FrozenEdition, from: RegExp | string, to: string) => {
  const n = clone(e);
  n.cards = n.cards.map((c) => ({
    ...c,
    brief: c.brief.replace(/\u00A0/g, " ").replace(from, to),
    title: c.title.replace(/\u00A0/g, " ").replace(from, to),
  }));
  return n;
};

const MUTATIONS: Mutation[] = [
  { id: "GR-01-F1", caseId: "GR-01", vId: "V-NL-01", description: "표지 4.87%를 근거 없는 4.78%로 변경", apply: (e) => ({ ...clone(e), headline: e.headline.replace("4.87%", "4.78%") }) },
  { id: "GR-01-F2", caseId: "GR-01", vId: "V-NL-01", description: "카드 4,152만 원을 근거 없는 4,512만 원으로 변경", apply: (e) => replaceInCards(e, /4,152만/g, "4,512만") },
  { id: "GR-01-F3", caseId: "GR-01", vId: "V-NL-04", description: "카드 해설을 97자로 늘림", apply: (e) => { const n = clone(e); const c = n.cards[0]; const pad = "보시길 권합니다".length; void pad; let b = c.brief; while (countNfcCodepoints(b) < 97) b = b.replace(/입니다\. /, "입니다. 꼭 "); n.cards[0] = { ...c, brief: b }; return n; } },
  { id: "GR-02-F1", caseId: "GR-02", vId: "V-NL-01", description: "브리핑 '분당역세권 중대형 상가'를 '분당 상가 0.60%'로 모집단 확대", apply: (e) => { const n = clone(e); n.briefing[0] = "분당 상가 공실률 0.60%는 경기 평균보다 11.37%p 낮습니다."; return n; } },
  { id: "GR-02-F2", caseId: "GR-02", vId: "V-NL-01", description: "'판교테크노밸리 오피스 4.10%'를 '판교 오피스 4.10%'로 모집단 확대", apply: (e) => { const n = clone(e); n.briefing[2] = "2026년 3분기 판교 오피스 공실률은 4.10%입니다."; return n; } },
  { id: "GR-02-F3", caseId: "GR-02", vId: "V-NL-05", description: "건물주 호 카드에 매수 권유('매입가') 삽입", apply: (e) => replaceInCards(e, "고정·변동 대환 우대 금리를 비교하실 때입니다.", "관심 건물 매입가를 비교하실 때입니다.") },
  { id: "GR-03-F1", caseId: "GR-03", vId: "V-NL-01", description: "표지 '성수 상가·업무 대지 평당 1억5975만원 변수'", apply: (e) => ({ ...clone(e), headline: "성수 상가·업무 대지 평당 1억5975만원 변수" }) },
  { id: "GR-03-F2", caseId: "GR-03", vId: "V-NL-01", description: "카드 금액 분리 '1억 원, 5975만 원'", apply: (e) => replaceInCards(e, "1억 5,975만 원", "1억 원, 5975만 원") },
  { id: "GR-04-F1", caseId: "GR-04", vId: "V-NL-01", description: "브리핑 '6건 중 풍납동' 분모 오기", apply: (e) => { const n = clone(e); n.briefing[0] = "서울시는 6건 중 풍납동 최고 33층 공동주택안을 9일 수정가결했습니다."; return n; } },
  { id: "GR-04-F2", caseId: "GR-04", vId: "V-NL-05", description: "부정 관점 카드 끝을 안심형 '충분합니다'로 변경", apply: (e) => replaceInCards(e, "보수적으로 살피셔야 합니다.", "지금 수준이면 충분합니다.") },
  { id: "GR-05-F1", caseId: "GR-05", vId: "V-NL-01", description: "월간 브리핑에 10월 대출금리와 11월 기준금리를 한 문장에 병치", apply: (e) => { const n = clone(e); n.briefing[1] = "10월 기업대출금리 4.55%와 11월 기준금리 3.25%의 차이는 1.30%p입니다."; return n; } },
  { id: "GR-05-F2", caseId: "GR-05", vId: "V-NL-02", description: "강남 월간호 카드에 타 권역(여의도) 수치 혼입", apply: (e) => replaceInCards(e, "압구정 4.87%, 청담 26.40%", "압구정 4.87%, 여의도 1.19%") },
  { id: "GR-06-F1", caseId: "GR-06", vId: "V-NL-01", description: "표지 단일 분기 수치에 '보합'", apply: (e) => ({ ...clone(e), headline: "당산역 중대형 상가 공실 7.92% 보합" }) },
  { id: "GR-06-F2", caseId: "GR-06", vId: "V-NL-04", description: "표지를 29자로 늘림", apply: (e) => ({ ...clone(e), headline: "영등포구 통건물 10월 6건, 전월보다 1건 감소한 흐름" }) },
];

function main() {
  fs.mkdirSync(OUT, { recursive: true });
  const build = execSync("git rev-parse --short HEAD", { encoding: "utf8" }).trim();
  const frozen = freeze();
  const frozenJson = JSON.stringify(frozen, null, 2);
  fs.writeFileSync(path.join(OUT, "frozen-editions.json"), frozenJson, "utf8");
  const frozenHash = sha256(frozenJson);
  const sourceHash = sha256(fs.readFileSync(PILOT, "utf8"));

  const baseline = frozen.map((e) => {
    const exp = EXPECTED.find((x) => x.caseId === e.caseId)!;
    const visible = clean([e.headline, ...e.briefing, ...e.cards.flatMap((c) => [c.title, c.brief])].join(" "));
    const ctx = clean(e.groundingContext).replace(/[\s,]/g, "");
    const missingOnScreen = exp.mustAppear.filter((t) => !visible.includes(t));
    const missingInGrounding = exp.mustAppear.filter((t) => !ctx.includes(t.replace(/[\s,]/g, "")));
    const sig = gateSignals(e);
    const inv = invariants(e);
    const regionLeak = inv.filter((v) => v.invariantId === "INV-REG-01").length;
    const freshLimitDays = e.cadence === "daily" ? 3 : e.cadence === "weekly" ? 7 : null;
    const freshCards =
      freshLimitDays === null
        ? null
        : e.cards.filter((c) => c.publishedAtYmd && (Date.parse(ISSUE_DATE) - Date.parse(c.publishedAtYmd)) / 86_400_000 <= freshLimitDays).length;
    const hLimit = e.cadence === "daily" ? R22_COPY_BUDGET.coverMaxNfc.daily : 26;
    const budget = {
      headline: countNfcCodepoints(e.headline) <= hLimit,
      briefing: e.briefing.every((b) => countNfcCodepoints(b) <= R22_COPY_BUDGET.briefingMaxNfc),
      cards: e.cards.every((c) => countNfcCodepoints(c.brief) <= R22_COPY_BUDGET.cardBriefMaxNfc),
      nbsp: e.briefing.every((b) => b.includes("\u00A0")),
    };
    const allText = [e.headline, ...e.briefing, ...e.cards.map((c) => c.brief)].join(" ");
    const roleViolation = e.audienceRole === "owner" ? OWNER_FORBIDDEN.test(allText) : BUYER_FORBIDDEN.test(allText);
    const softEnd = e.toneStance === "negative" && e.cards.some((c) => NEGATIVE_SOFT_END.test(clean(c.brief)));
    const checks = [
      { vId: "V-NL-01", name: "후보 정답 수치가 화면에 모두 있음", pass: missingOnScreen.length === 0, detail: missingOnScreen.join(", ") || "-" },
      { vId: "V-NL-01", name: "후보 정답 수치가 근거 자료에 모두 있음", pass: missingInGrounding.length === 0, detail: missingInGrounding.join(", ") || "-" },
      { vId: "V-NL-01", name: "게이트 차단 신호 0(S0·S1·P0·R2.2)", pass: !blocked(sig), detail: sig.reasons.join(" | ") || "-" },
      { vId: "V-NL-02", name: "타 권역 혼입 0", pass: regionLeak === 0, detail: String(regionLeak) },
      { vId: "V-NL-03", name: "신선 사건 카드 ≥ 1 (일간 72h · 주간 7일)", pass: freshCards === null ? true : freshCards >= 1, detail: freshCards === null ? "월간 적용 제외" : `${freshCards}장` },
      { vId: "V-NL-04", name: "표지·브리핑·카드 예산과 NBSP", pass: Object.values(budget).every(Boolean), detail: JSON.stringify(budget) },
      { vId: "V-NL-05", name: "역할 어휘·부정 관점 종결", pass: !roleViolation && !softEnd, detail: `role=${roleViolation} soft=${softEnd}` },
    ];
    return { caseId: e.caseId, combo: `${e.cadence}/${e.regionKey}/${e.audienceRole}/${e.toneStance}`, periodKey: e.periodKey, checks, sourceVerified: false, sourceRefs: exp.sourceRefs };
  });

  const detection = MUTATIONS.map((m) => {
    const base = frozen.find((e) => e.caseId === m.caseId)!;
    const mutated = m.apply(base);
    const changed = JSON.stringify(mutated) !== JSON.stringify(base);
    const sig = gateSignals(mutated);
    const extra: string[] = [];
    const allText = [mutated.headline, ...mutated.briefing, ...mutated.cards.map((c) => c.brief)].join(" ");
    if (m.vId === "V-NL-05") {
      if (mutated.audienceRole === "owner" && OWNER_FORBIDDEN.test(allText)) extra.push("G0-ROLE-LEXICON");
      if (mutated.toneStance === "negative" && mutated.cards.some((c) => NEGATIVE_SOFT_END.test(clean(c.brief)))) extra.push("G0-NEG-SOFT-END");
    }
    const productGateDetected = blocked(sig);
    return {
      mutationId: m.id,
      caseId: m.caseId,
      vId: m.vId,
      description: m.description,
      inputChanged: changed,
      productGateDetected,
      g0OnlyDetected: !productGateDetected && extra.length > 0,
      verdict: !changed ? "INVALID" : productGateDetected ? "DETECTED" : "MISSED",
      reasons: productGateDetected ? sig.reasons : extra,
    };
  });

  // GR-08 저작권 방화벽
  const rawSummary =
    "서울 오피스 거래가격도 상승세를 이어갔다. 올해 1~3분기 서울 오피스 평균 거래가격은 3.3㎡당 3227만원으로 지난해보다 6.6% 상승했다. 강남업무권역은 4152만원으로 주요 업무권역 가운데 가장 높았다.";
  const okFact = "올해 1~3분기 오피스 평균 거래가는 강남업무권역 3.3㎡당 4,152만 원(서울 3,227만 원)입니다.";
  const copiedFact = "올해 1~3분기 서울 오피스 평균 거래가격은 3.3㎡당 3227만원으로 지난해보다 6.6% 상승했다.";
  const copyright = {
    caseId: "GR-08",
    vId: "V-NL-10",
    normalOverlap: findVerbatimCopyOverlap(rawSummary, okFact, 10),
    copiedOverlap: findVerbatimCopyOverlap(rawSummary, copiedFact, 10),
  };
  const copyrightPass = copyright.normalOverlap === null && copyright.copiedOverlap !== null;

  // 121건 기존 검증본 전체에 대한 신규 INV-01 가드 오탐 검사
  const allRaw = JSON.parse(fs.readFileSync(PILOT, "utf8")) as { ensembles: AnyRecord[] };
  const verified121 = allRaw.ensembles.filter((e) => e.quality_status === "verified");
  const verified121HitSamples: Array<{ combo: string; hits: string[] }> = [];
  let verified121S0S1Hits = 0;
  for (const e of verified121) {
    const invAll = checkV9SymmetricInvariants({
      cadence: e.cadence,
      audienceRole: e.audience_role,
      toneStance: e.tone_stance,
      preferredRegions: toPreferredRegionLabelsForV10Key(e.region_key),
      headline: e.headline,
      briefingBody: (e.briefing_bullets ?? []).map((b: string) => `• ${b}`).join("\n"),
      unitIssues: (e.unit_issues_snapshot ?? []).map((u: AnyRecord, idx: number) => ({
        id: `c-${idx}`,
        title: u.title ?? "",
        brief: u.brief ?? "",
        channel: u.channel ?? "real_estate",
        memoTone: u.memoTone ?? "sky",
      })),
      groundingContext: e.grounding_context ?? "",
    } as never).filter((v) => v.severity === "S0" || v.severity === "S1");
    if (invAll.length > 0) {
      verified121S0S1Hits += invAll.length;
      verified121HitSamples.push({
        combo: `${e.cadence}/${e.region_key}/${e.audience_role}/${e.tone_stance}`,
        hits: invAll.map((v) => `${v.invariantId}/${v.severity}@${v.slotId}:${v.exactQuote}`),
      });
    }
  }

  const baselineFails = baseline.flatMap((b) => b.checks.filter((c) => !c.pass).map((c) => `${b.caseId}:${c.vId}:${c.name}`));
  const missed = detection.filter((d) => d.verdict === "MISSED");
  const invalid = detection.filter((d) => d.verdict === "INVALID");
  const overall =
    invalid.length > 0 ? "INVALID" : baselineFails.length > 0 || missed.length > 0 || !copyrightPass || verified121S0S1Hits > 0 ? "FAIL" : "HOLD";

  const record = {
    project: "CRE-DealCard newsletter",
    stage: "G0 오프라인 원장",
    runId: `g0-${new Date().toISOString().replace(/[:.]/g, "-")}`,
    build,
    issueDate: ISSUE_DATE,
    frozenSource: { path: path.relative(REPO, PILOT).replace(/\\/g, "/"), sha256: sourceHash },
    frozenEditions: { path: "frozen-editions.json", sha256: frozenHash },
    environment: "local · 모델/DB/발송 호출 없음",
    overall,
    overallNote:
      overall === "HOLD"
        ? "기계 판정 위반 0. 후보 정답 원천 대조 서명(사람)이 비어 있어 HOLD."
        : "기계 판정 위반 또는 미검출 실패 입력 존재.",
    baseline,
    detection,
    copyright: { ...copyright, pass: copyrightPass },
    verified121Audit: {
      totalRows: verified121.length,
      verified121S0S1Hits,
      verified121HitSamples: verified121HitSamples.slice(0, 10),
    },
    summary: {
      baselineChecks: baseline.reduce((n, b) => n + b.checks.length, 0),
      baselineFails,
      mutations: detection.length,
      detectedByProductGate: detection.filter((d) => d.productGateDetected).length,
      missedByProductGate: missed.map((d) => d.mutationId),
      g0OnlyDetected: detection.filter((d) => d.g0OnlyDetected).map((d) => d.mutationId),
      verified121Rows: verified121.length,
      verified121S0S1Hits,
    },
  };
  fs.writeFileSync(path.join(OUT, "g0-run-record.json"), JSON.stringify(record, null, 2), "utf8");
  console.log(JSON.stringify({ overall, build, frozenHash, summary: record.summary, copyrightPass, verified121HitSamples: verified121HitSamples.slice(0, 5) }, null, 2));
}

main();
