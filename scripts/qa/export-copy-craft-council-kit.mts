/**
 * @file scripts/qa/export-copy-craft-council-kit.mts
 * @description Gold-10 Round 4 산출물(부동산뉴스 3 · 시장동향 2 · 딜카드 2 · 제안서 IM 3)의 카피·문체·소구력 대수술을 위한
 *              프론티어 3-LLM(Claude · ChatGPT · Gemini) 실물 리라이팅 & 2-Pass 편집장 아키텍처 위원회 패키지 생성기.
 *
 * 실행:
 *   npm run qa:editorial:craft-kit
 *
 * 출력 (.data/copy-craft-council/):
 *   - 01-gold10-r4-before-and-raw-facts.json (Gold-10 R4 10종 Before 원문 + 실DB 원천 뉴스/보강본문/실거래/매크로/매물 팩트)
 *   - 02-copy-engines-whitebox.md            (도메인 헌법 v1.1 + 4대 산출물 실제 프롬프트·템플릿·후처리 TypeScript 코드)
 *   - ready-prompts/01-claude-prompt.md      (수석 경제지 데스크·PB 문체 총괄: 10종 실물 리라이팅 + 프롬프트 감옥 해체)
 *   - ready-prompts/02-chatgpt-prompt.md     (2-Pass Fact-Lock → Chief Editor → Craft Judge 4.0 아키텍트 + 10종 리라이팅)
 *   - ready-prompts/03-gemini-prompt.md      (강남·여의도 수석 빌딩 중개팀장: 딜카드/IM/시황 세일즈 카피 + 권역·원문 인과 설계 + 10종 리라이팅)
 *   - README.md                              (3개 LLM 첨부·복붙 1분 실행 안내)
 */

import * as fs from "node:fs";
import * as path from "node:path";
import dotenv from "dotenv";
import { createClient } from "@supabase/supabase-js";
import { evaluateCreArticleEligibility } from "../../src/domain/editorial/cre-news-relevance-ssot";
import { enrichTopNewsSummaries } from "../../src/domain/magazine/v11/article-fact-enricher";
import type { RawNewsRow } from "../../src/domain/magazine/v11/fact-pack-builder";
import { buildLiveTrendAnalyses } from "../../src/domain/trends/analysis-engine";
import { composePbKakaoBrief } from "../../src/domain/trends/asset-composer";
import { loadUnifiedRegionalMarketSnapshot } from "../../src/domain/trends/unified-market-snapshot";
import { isWholeBuildingLedgerRow, type TrendRawTransaction } from "../../src/domain/trends/tx-ledger";

dotenv.config({ path: path.resolve(process.cwd(), ".env.local") });
dotenv.config({ path: path.resolve(process.cwd(), ".env") });

const ROOT = process.cwd();
const OUT_DIR = path.join(ROOT, ".data", "copy-craft-council");
const PROMPTS_DIR = path.join(OUT_DIR, "ready-prompts");

const SYNTH_PHONE_MAP: ReadonlyArray<readonly [RegExp, string]> = [
  [/010-7777-1212/g, "010-XXXX-1212(합성테스트소유주A)"],
  [/010-5555-3434/g, "010-XXXX-3434(합성테스트소유주B)"],
];

const SECRET_OR_PII_SCRUB_RULES: ReadonlyArray<readonly [RegExp, string]> = [
  [/\bsk-[A-Za-z0-9_-]{16,}\b/g, "[REDACTED_API_KEY]"],
  [/\bAIza[0-9A-Za-z_-]{20,}\b/g, "[REDACTED_GCP_KEY]"],
  [/\beyJ[A-Za-z0-9_-]{20,}\.[A-Za-z0-9_-]{20,}\.[A-Za-z0-9_-]{10,}\b/g, "[REDACTED_JWT]"],
  [/\bsbp_[A-Za-z0-9]{16,}\b/g, "[REDACTED_SB_TOKEN]"],
  [/[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/g, "[REDACTED_EMAIL]"],
  [/\b01[016789]-\d{3,4}-\d{4}\b/g, "[REDACTED_MOBILE]"],
  [/\b0(?:2|[3-6][1-5])-\d{3,4}-\d{4}\b/g, "[REDACTED_TEL]"],
];

const STRICT_LEAK_VERIFY_RE =
  /\bsk-[A-Za-z0-9_-]{16,}\b|\bAIza[0-9A-Za-z_-]{20,}\b|\beyJ[A-Za-z0-9_-]{20,}\.[A-Za-z0-9_-]{20,}\b|\bsbp_[A-Za-z0-9]{16,}\b|[A-Za-z0-9._%+-]+@(?:credeal\.test|[A-Za-z0-9.-]+\.[A-Za-z]{2,})|\b01[016789]-\d{3,4}-\d{4}\b/;

function sanitizeText(raw: string): string {
  let out = raw;
  for (const [re, token] of SYNTH_PHONE_MAP) {
    out = out.replace(re, token);
  }
  for (const [re, token] of SECRET_OR_PII_SCRUB_RULES) {
    out = out.replace(re, token);
  }
  return out;
}

function assertSterileContent(label: string, content: string): void {
  const hit = content.match(STRICT_LEAK_VERIFY_RE);
  if (hit) {
    throw new Error(`STERILITY_VIOLATION in ${label}: matched "${hit[0]}"`);
  }
}

function readCodeSlice(relPath: string, startLine = 1, maxLines = 220): string {
  const abs = path.join(ROOT, relPath);
  if (!fs.existsSync(abs)) return `// [MISSING] ${relPath}`;
  const lines = fs.readFileSync(abs, "utf8").split(/\r?\n/);
  const slice = lines.slice(startLine - 1, startLine - 1 + maxLines);
  const endLine = startLine - 1 + slice.length;
  const note =
    lines.length > endLine
      ? `\n// ... [truncated: showing lines ${startLine}-${endLine} of ${lines.length}]`
      : "";
  return sanitizeText(slice.join("\n") + note);
}

function findLatestGold10ManifestPath(): string {
  const preferred = path.join(ROOT, ".data", "gold10", "board-20261225-1858", "manifest.json");
  if (fs.existsSync(preferred)) return preferred;
  const goldRoot = path.join(ROOT, ".data", "gold10");
  if (!fs.existsSync(goldRoot)) {
    throw new Error("Missing .data/gold10 directory — run npm run qa:gold10:board first.");
  }
  const boards = fs
    .readdirSync(goldRoot, { withFileTypes: true })
    .filter((d) => d.isDirectory() && d.name.startsWith("board-"))
    .map((d) => path.join(goldRoot, d.name, "manifest.json"))
    .filter((p) => fs.existsSync(p))
    .sort();
  if (boards.length === 0) {
    throw new Error("No manifest.json found under .data/gold10/board-*");
  }
  return boards[boards.length - 1]!;
}

function buildCopyEnginesWhiteboxMarkdown(): string {
  const sections: Array<{ title: string; relPath: string; startLine: number; maxLines: number; lang?: string }> = [
    {
      title: "0. 도메인 불변 헌법 v1.1 (.agents/rules/00-domain-constitution.md)",
      relPath: ".agents/rules/00-domain-constitution.md",
      startLine: 1,
      maxLines: 90,
      lang: "markdown",
    },
    {
      title: "0-B. 한국 CRE 편집 어휘·클리셰 차단 단일 코드 SSoT (src/domain/editorial/cre-editorial-lexicon-ssot.ts)",
      relPath: "src/domain/editorial/cre-editorial-lexicon-ssot.ts",
      startLine: 1,
      maxLines: 170,
    },
    {
      title: "1-A. [부동산뉴스] 역순 집필 시스템·유저 프롬프트 전문 (src/ai/prompts/v11/whole-edition-prompt-v115.ts)",
      relPath: "src/ai/prompts/v11/whole-edition-prompt-v115.ts",
      startLine: 1,
      maxLines: 160,
    },
    {
      title: "1-B. [부동산뉴스] 원문 HTML 스니펫 보강기 (src/domain/magazine/v11/article-fact-enricher.ts)",
      relPath: "src/domain/magazine/v11/article-fact-enricher.ts",
      startLine: 110,
      maxLines: 165,
    },
    {
      title: "1-C. [부동산뉴스] 권역 매핑 & LLM 호출 설정 (src/domain/magazine/v11/v11-live-batch.ts :: REGION_DISTRICTS_MAP & callMagazineJson)",
      relPath: "src/domain/magazine/v11/v11-live-batch.ts",
      startLine: 120,
      maxLines: 80,
    },
    {
      title: "1-D. [부동산뉴스] LLM 호출 티어·토큰·타임아웃 (src/domain/magazine/v11/v11-live-batch.ts lines 875-955)",
      relPath: "src/domain/magazine/v11/v11-live-batch.ts",
      startLine: 875,
      maxLines: 85,
    },
    {
      title: "2-A. [시장동향] 카톡 3줄 PB 시황 브리프 & 뉴스 카드 변환기 (src/domain/trends/asset-composer.ts)",
      relPath: "src/domain/trends/asset-composer.ts",
      startLine: 55,
      maxLines: 240,
    },
    {
      title: "3-A. [딜카드] AI 카피 생성 라우트 (src/app/api/broker/deal-card/ai-copy/route.ts lines 1-165)",
      relPath: "src/app/api/broker/deal-card/ai-copy/route.ts",
      startLine: 1,
      maxLines: 165,
    },
    {
      title: "3-B. [딜카드] TF8 프롬프트 계약 — 자체 모순 및 2,400자 경고문 병목 (src/ai/prompts/broker-deal-card.ts lines 425-565)",
      relPath: "src/ai/prompts/broker-deal-card.ts",
      startLine: 425,
      maxLines: 140,
    },
    {
      title: "3-C. [딜카드] 결정론 후처리·절단기 (src/lib/deal-card/ai-copy-finalize.ts lines 45-210)",
      relPath: "src/lib/deal-card/ai-copy-finalize.ts",
      startLine: 45,
      maxLines: 165,
    },
    {
      title: "4-A. [제안서 IM] quick-generate 하드코딩 if/else 우회로 (src/lib/im-lite/quick-generate/card4-and-markdown-builder.ts lines 68-335)",
      relPath: "src/lib/im-lite/quick-generate/card4-and-markdown-builder.ts",
      startLine: 68,
      maxLines: 268,
    },
    {
      title: "4-B. [제안서 IM] Neuro-Symbolic 3대 장점 LLM 생성기 (src/domain/building/mobile-im/im-points-generator.ts lines 100-265)",
      relPath: "src/domain/building/mobile-im/im-points-generator.ts",
      startLine: 100,
      maxLines: 165,
    },
    {
      title: "4-C. [제안서 IM] 개조식 명사 강제기 & 결정론 폴백 (src/domain/building/mobile-im/workspace-ai-enhancer.ts lines 850-1108)",
      relPath: "src/domain/building/mobile-im/workspace-ai-enhancer.ts",
      startLine: 850,
      maxLines: 260,
    },
  ];

  const blocks: string[] = [
    "# CREDEAL 4대 산출물(뉴스레터 · 시장동향 · 딜카드 · 제안서 IM) 카피 엔진 화이트박스 번들",
    "",
    "## 사전 부검으로 확인된 6대 구조적 병목 요약",
    "1. **모델 티어 하향 고정**: 환경변수에 플래그십 `AI_MODEL_SOL=gpt-6.2-sol`이 준비되어 있으나, 뉴스레터(`v11-live-batch.ts:905`), 딜카드(`deal-card/ai-copy/route.ts:117`), IM 장점(`im-points-generator.ts:216`) 3곳 모두 보급형 `terra`(`gpt-6.1-terra`, `temperature: 0.4`)를 호출 중.",
    "2. **뉴스레터 부정 규칙 40개 감옥 & 1-Shot 8작업 과부하**: `whole-edition-prompt-v115.ts`에 '~하지 마십시오' 제약이 40개 이상 누적되면서 모델이 안전지대로 도피해 프롬프트 속 GOOD 예시 2줄(`~어떨까/어떻게 볼까`, `임대차표에서 월세 입금이 없는 층이 공실인지 무상임대 기간인지 확인해 보십시오.`)을 전 권역에 복붙함. 또한 1회 JSON 호출로 `editorialPlan + factTable(8열) + cards + cover + briefing + teaser + deskPrompt`를 동시에 생성해 문장 호흡과 인과 밀도가 붕괴함.",
    "3. **뉴스 원문 인과 손실 & 권역 침범**: 기사에서 '매입가→대출·금리→월이자→월세 차감 적자' 같은 돈의 인과 체인이 추출 단계에서 잘려 단문 3토막 뒤에 무관한 전국 금리 1줄이 기계적으로 붙음. 또한 `mapo = ['마포구', '용산구']` 동일 가중치로 마포·홍대 주간호 1면을 용산구 한남동이 차지하고 분당 월간호에 강남구 수서동이 편성됨.",
    "4. **제안서(IM) `quick-generate`의 LLM 우회 하드코딩**: `quick-generate` 경로가 `generateImPoints` LLM을 아예 호출하지 않고 `card4-and-markdown-builder.ts :: resolveBrokerCopyAndDefaultPoints`의 하드코딩 `if/else` 문자열(`양면 접도 기반 진출입·노출 유리`, `기존 임대차계약 포괄 승계`)을 그대로 출력함. `im-points-generator.ts` 역시 `enforceNominalBulletStyle`로 자연스러운 서술문을 딱딱한 공문서 개조식으로 강제 변형함.",
    "5. **딜카드 프롬프트 자체 모순 & 22자 명사 절단기**: `DEAL_CARD_COPY_TF8_SPEC` 경고 12번('제목에 특정 역명 넣지 말라')과 13번('동 단위 카드에서 역명·도보 분을 제목에 살려라')이 정면 충돌하며, 후처리 절단기가 `'당산역 4분 업종분산 임대형'` 같은 현업에 없는 어색한 합성 조어를 생성함.",
    "6. **시장동향 100% 하드코딩 숫자 덤프 & '편집장 Craft 게이트' 부재**: `composePbKakaoBrief`가 괄호 중첩 숫자 나열만 수행해 시장 해석 문장이 없으며, 전 파이프라인에 정확성 게이트(`G01~G12`)만 있고 헤드라인 소구력·문장 완성도를 심사·자동 퇴고하는 Craft 게이트가 없음.",
    "",
  ];

  for (const sec of sections) {
    const lang = sec.lang ?? "typescript";
    blocks.push(`---`, ``, `## ${sec.title}`, ``, `\`\`\`${lang}`, readCodeSlice(sec.relPath, sec.startLine, sec.maxLines), `\`\`\``, ``);
  }

  return blocks.join("\n");
}

async function buildGold10BeforeAndRawFactsPack() {
  const manifestPath = findLatestGold10ManifestPath();
  const manifestRaw = JSON.parse(fs.readFileSync(manifestPath, "utf8")) as {
    generatedAt: string;
    base: string;
    items: Array<Record<string, unknown>>;
    parity: unknown;
  };

  const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL ?? "";
  const serviceKey = process.env.SUPABASE_SERVICE_ROLE_KEY ?? "";
  if (!supabaseUrl || !serviceKey) {
    throw new Error("Missing NEXT_PUBLIC_SUPABASE_URL or SUPABASE_SERVICE_ROLE_KEY");
  }
  const sb = createClient(supabaseUrl, serviceKey, {
    auth: { persistSession: false, autoRefreshToken: false },
  });

  // 1) Load exact live verified ensembles matching Gold-10 #1~3 + full external_news + live HTML enrichment
  const [ensRes, newsRes, macroRes, txRes, gbdSnap, songpaSnap] = await Promise.all([
    sb
      .from("newsletter_master_ensembles")
      .select("cadence, period_key, region_key, audience_role, tone_stance, headline, briefing_bullets, unit_issues_snapshot, verified_at")
      .eq("quality_status", "verified")
      .eq("tone_stance", "neutral")
      .eq("audience_role", "buyer")
      .in("region_key", ["gbd", "mapo", "bundang"])
      .order("verified_at", { ascending: false })
      .limit(24),
    sb
      .from("external_news")
      .select("id, title, summary, source, url, published_at, created_at, regions, channel, topic, importance_score, event_cluster_id")
      .order("published_at", { ascending: false, nullsFirst: false })
      .limit(260),
    sb
      .from("market_macro_series")
      .select("provider, series_code, region_key, period_type, period_label, value, unit, is_provisional")
      .order("period_label", { ascending: false })
      .limit(220),
    sb
      .from("external_transactions")
      .select("district, dong, transaction_price, building_area, land_area, transaction_date, usage_type, building_type, share_dealing_type, cdeal_type, is_provisional, sigungu_code")
      .in("district", ["강남구", "서초구", "마포구", "용산구", "성남시 분당구", "분당구", "송파구", "영등포구"])
      .order("transaction_date", { ascending: false })
      .limit(200),
    loadUnifiedRegionalMarketSnapshot(sb, { regionKey: "gbd" }),
    loadUnifiedRegionalMarketSnapshot(sb, { regionKey: "songpa" }),
  ]);

  const trendsGbd = buildLiveTrendAnalyses({
    regionKey: "gbd",
    asOfIso: gbdSnap.asOfIso,
    windowMode: "settled_30d",
    transactionsOverride: gbdSnap.transactions,
    macroRows: gbdSnap.macroRows,
    rentalRows: gbdSnap.rentalRows,
    seoulRentalRows: gbdSnap.seoulRentalRows,
    ronePoints: gbdSnap.ronePoints,
    delayedUpstream: gbdSnap.delayedUpstream,
    syntheticFallbackAllowed: false,
  });
  const trendsSongpa = buildLiveTrendAnalyses({
    regionKey: "songpa",
    asOfIso: songpaSnap.asOfIso,
    windowMode: "settled_30d",
    transactionsOverride: songpaSnap.transactions,
    macroRows: songpaSnap.macroRows,
    rentalRows: songpaSnap.rentalRows,
    seoulRentalRows: songpaSnap.seoulRentalRows,
    ronePoints: songpaSnap.ronePoints,
    delayedUpstream: songpaSnap.delayedUpstream,
    syntheticFallbackAllowed: false,
  });

  const rawNewsRows = (newsRes.data ?? []) as Array<Record<string, unknown>>;
  const eligibleNews = rawNewsRows.filter(
    (r) =>
      evaluateCreArticleEligibility(
        {
          title: String(r.title ?? ""),
          summary: String(r.summary ?? ""),
          regions: Array.isArray(r.regions) ? (r.regions as string[]) : [],
        },
        { requireHighSignal: true },
      ).eligible,
  );

  // Pick top news rows matching gbd, mapo, bundang + cited titles to enrich full readable body snippets (up to 1600 chars)
  const targetEnsembles = new Map<string, Record<string, unknown>>();
  for (const row of ensRes.data ?? []) {
    const key = `${row.cadence}/${row.region_key}`;
    if (
      (key === "daily/gbd" || key === "weekly/mapo" || key === "monthly/bundang") &&
      !targetEnsembles.has(key)
    ) {
      targetEnsembles.set(key, row as Record<string, unknown>);
    }
  }

  const citedUrls = new Set<string>();
  for (const ens of targetEnsembles.values()) {
    const cards = Array.isArray(ens.unit_issues_snapshot) ? (ens.unit_issues_snapshot as Array<Record<string, unknown>>) : [];
    for (const c of cards) {
      if (typeof c.url === "string" && c.url.startsWith("https://")) citedUrls.add(c.url);
      const refs = ((c.v115 as Record<string, unknown> | undefined)?.sourceRefs ?? []) as Array<Record<string, unknown>>;
      for (const r of refs) {
        if (typeof r.url === "string" && r.url.startsWith("https://")) citedUrls.add(r.url);
      }
    }
  }

  const citedUrlArr = [...citedUrls];
  const citedExactRes =
    citedUrlArr.length > 0
      ? await sb
          .from("external_news")
          .select("id, title, summary, source, url, published_at, created_at, regions, channel, topic, importance_score, event_cluster_id")
          .in("url", citedUrlArr)
      : { data: [] };

  const mergedNewsMap = new Map<string, Record<string, unknown>>();
  for (const r of [...(citedExactRes.data ?? []), ...eligibleNews]) {
    const id = String((r as Record<string, unknown>).id ?? "");
    if (id && !mergedNewsMap.has(id)) mergedNewsMap.set(id, r as Record<string, unknown>);
  }

  // Balanced selection: cited first, then mapo/bundang, then gbd
  const allMerged = [...mergedNewsMap.values()];
  const isCited = (r: Record<string, unknown>) => citedUrls.has(String(r.url ?? ""));
  const hasReg = (r: Record<string, unknown>, targets: string[]) =>
    (Array.isArray(r.regions) ? (r.regions as string[]) : []).some((rg) => targets.includes(rg));

  const prioritized = [
    ...allMerged.filter(isCited),
    ...allMerged.filter((r) => !isCited(r) && hasReg(r, ["mapo", "mapo_yongsan"])),
    ...allMerged.filter((r) => !isCited(r) && hasReg(r, ["bundang", "bundang_pangyo"])),
    ...allMerged.filter((r) => !isCited(r) && hasReg(r, ["gbd"])),
  ];
  const seenIds = new Set<string>();
  const dedupPrioritized = prioritized.filter((r) => {
    const id = String(r.id ?? "");
    if (!id || seenIds.has(id)) return false;
    seenIds.add(id);
    return true;
  });

  const candidateNewsForEnrich: RawNewsRow[] = dedupPrioritized
    .slice(0, 20)
    .map((r) => ({
      id: String(r.id ?? ""),
      title: String(r.title ?? ""),
      summary: String(r.summary ?? ""),
      source: String(r.source ?? ""),
      url: typeof r.url === "string" ? r.url : null,
      published_at: typeof r.published_at === "string" ? r.published_at : null,
      created_at: typeof r.created_at === "string" ? r.created_at : null,
      regions: Array.isArray(r.regions) ? (r.regions as string[]) : null,
      channel: typeof r.channel === "string" ? r.channel : null,
      topic: typeof r.topic === "string" ? r.topic : null,
      importance_score: typeof r.importance_score === "number" ? r.importance_score : null,
    }));

  const [enrichedMapA, enrichedMapB] = await Promise.all([
    enrichTopNewsSummaries(candidateNewsForEnrich.slice(0, 10), {
      maxFetch: 10,
      timeoutMs: 5000,
      maxChars: 1500,
    }),
    enrichTopNewsSummaries(candidateNewsForEnrich.slice(10, 20), {
      maxFetch: 10,
      timeoutMs: 5000,
      maxChars: 1500,
    }),
  ]);

  const enrichedById = new Map<string, string>([...enrichedMapA, ...enrichedMapB]);

  // Deduplicate latest macro values
  const latestMacros = new Map<string, Record<string, unknown>>();
  for (const m of macroRes.data ?? []) {
    const k = `${m.series_code}|${m.region_key ?? "national"}`;
    if (!latestMacros.has(k)) latestMacros.set(k, m as Record<string, unknown>);
  }

  // Balanced whole-building settled transactions across gbd / mapo / bundang / songpa / ybd
  const allValidWholeTx = ((txRes.data ?? []) as TrendRawTransaction[]).filter(
    (t) => isWholeBuildingLedgerRow(t) && !t.cdeal_type,
  );
  const pickByDistrict = (matcher: (d: string) => boolean, cap: number) =>
    allValidWholeTx.filter((t) => matcher(String(t.district ?? ""))).slice(0, cap);
  const balancedTx = [
    ...pickByDistrict((d) => d.includes("강남") || d.includes("서초"), 10),
    ...pickByDistrict((d) => d.includes("마포") || d.includes("용산"), 10),
    ...pickByDistrict((d) => d.includes("분당"), 8),
    ...pickByDistrict((d) => d.includes("송파") || d.includes("영등포"), 8),
  ];
  const wholeTx = balancedTx.map((t) => ({
      district: t.district,
      dong: t.dong,
      transaction_date: t.transaction_date,
      price_eok: Math.round((Number(t.transaction_price ?? 0) / 100_000_000) * 10) / 10,
      land_area_sqm: t.land_area,
      land_area_pyeong: t.land_area ? Math.round((Number(t.land_area) / 3.305785) * 10) / 10 : null,
      building_area_sqm: t.building_area,
      usage_type: t.usage_type,
      is_provisional: Boolean(t.is_provisional),
    }));

  // Authoritative pre-computed property math for Gold-10 #6~10 (0% LLM mental math)
  const propertyGroundTruth = {
    pairA_Dangsan_Income: {
      rawBrokerMemo:
        "서울 영등포구 당산동1가 72-1 금강빌딩 / 매매 98억 / 대지 145평 연면적 520평 / 지하1층~지상5층 / 1층 카페 보증금 1억 월세 650만 렌트프리 1개월 / 2층 학원 보증금 5천 월세 420만 / 3층 의원 전세 4억 / 4~5층 사무실 보증금 6천 월세 480만 / 당산역 도보 4분 / 소유주 010-XXXX-1212(합성테스트소유주A)",
      dealCardBlindBoundary: {
        mustHide: ["72-1", "금강빌딩", "010-XXXX-1212", "정밀 매매가 98억(90억대로 표기)", "정밀 연면적 520평(500~600평 구간 표기)", "호실별 세부 임대료"],
        allowedPublicAnchors: ["영등포구 당산동1가", "당산역 도보 4분", "90억대", "연면적 500평 이상 600평 미만", "계약 월세 합계 1,500만 원대", "카페·학원·의원·사무실 업종 구성", "전세 층(3층) 및 연 1개월 무상임대(렌트프리) 조건 존재"],
      },
      imOptionA2FullDisclosureFacts: {
        address: "서울특별시 영등포구 당산동1가 72-1",
        buildingName: "금강빌딩",
        scale: "지하 1층 ~ 지상 5층",
        landArea: "479.3㎡ (145평)",
        gfa: "1,719.0㎡ (520평)",
        askingPrice: "98억 원",
        landUnitPrice: "6,759만 원/평 (대지 기준)",
        gfaUnitPrice: "1,885만 원/평 (연면적 기준)",
        totalDeposit: "6억 1,000만 원 (월세 보증금 2억 1,000만 원 + 3층 의원 전세보증금 4억 원)",
        netEquityInvestment: "91억 9,000만 원 (매매가 98억 원 - 총보증금 6억 1,000만 원)",
        contractMonthlyRentTotal: "1,550만 원/월 (연 1억 8,600만 원)",
        rentFreeAnnualDeduction: "650만 원/년 (1층 카페 연 1개월 렌트프리 반영 시 실수입 연 1억 7,950만 원)",
        grossYield_총수익률: "1.90% (연 1억 8,600만 원 ÷ 매매가 98억 원)",
        netEquityYield_실투자수익률_대표지표: "2.02% (연 1억 8,600만 원 ÷ 실투자금 91억 9,000만 원)",
        rentFreeAdjustedYield_렌트프리반영수익률: "1.95% ((연 1억 8,600만 원 - 650만 원) ÷ 실투자금 91억 9,000만 원)",
        rentRollBreakdown: [
          "1층 카페(90평): 보증금 1억 원 / 월세 650만 원 / 연 1개월 렌트프리 (만기 2028.06)",
          "2층 학원(90평): 보증금 5,000만 원 / 월세 420만 원 (만기 2027.12)",
          "3층 의원(90평): 전세보증금 4억 원 / 월세 0원 [전세] (만기 2028.03 — 만기 시 월세 전환 협의 여력)",
          "4층 사무실(90평): 보증금 3,000만 원 / 월세 240만 원 (만기 2027.09)",
          "5층 사무실(90평): 보증금 3,000만 원 / 월세 240만 원 (만기 2027.09)",
        ],
        narrativeRule: "헌법 §1: IM 주소·표지에는 지번(72-1)과 건물명(금강빌딩)을 상세 공개하되, 핵심 장점(keyPoints) 서술 문장 안에서는 지번 숫자를 불필요하게 반복하지 않음.",
      },
    },
    pairB_Yeoksam_OwnerOccupied: {
      rawBrokerMemo:
        "서울 강남구 역삼동 832-7 한빛타워 / 매매 230억 / 대지 210평 연면적 980평 / 지하2층~지상8층 / 잔금 시 전층 명도 / 사옥용 즉시 입주 가능 / 강남역 도보 6분 / 주차 12대 / 소유주 010-XXXX-3434(합성테스트소유주B)",
      dealCardBlindBoundary: {
        mustHide: ["832-7", "한빛타워", "010-XXXX-3434", "정밀 매매가 230억(230억대로 표기)", "정밀 연면적 980평(900~1,000평 구간 표기)", "정밀 주차 12대(주차 10대 이상으로 구간화)"],
        allowedPublicAnchors: ["강남구 역삼동", "강남역 도보 6분", "230억대", "연면적 900평 이상 1,000평 미만", "잔금 시 전층 명도(명도 완료로 시제 앞당김 금지)", "단독 사옥 즉시 입주 가능", "주차 10대 이상"],
      },
      imOptionA2FullDisclosureFacts: {
        address: "서울특별시 강남구 역삼동 832-7",
        buildingName: "한빛타워",
        scale: "지하 2층 ~ 지상 8층",
        landArea: "694.2㎡ (210평)",
        gfa: "3,239.7㎡ (980평)",
        askingPrice: "230억 원",
        landUnitPrice: "1억 952만 원/평 (10,952만 원/평 · 대지 기준)",
        gfaUnitPrice: "2,347만 원/평 (연면적 기준)",
        handoverCondition: "잔금 지급과 동시에 전 층 명도(인도) — 임차인 명도 지연 없이 사옥 전체 즉시 입주",
        stationAndParking: "강남역 도보 6분 · 주차 12대",
        yieldStatus: "산출 대기 (전 층 사옥 명도 조건으로 임대수익률 미적용)",
      },
    },
    devIm_Daeheung_CornerSite: {
      rawInputSpec: {
        label: "개발·밸류애드형 · 역세권 코너 신축부지",
        address: "서울특별시 마포구 대흥동 12-41",
        buildingName: "(건물명 없음 — 노후 2층 기존 건물 소재 신축부지)",
        askingPrice: "78억 원",
        landArea: "330.6㎡ (100평)",
        existingBuildingGfa: "198.3㎡ (약 60평 · 지상 2층 기존 노후 건물 — 신축 시 철거 대상)",
        landUnitPrice: "7,799만 원/평 (원장 2자리 평 환산 정본 단가)",
        locationTraits: "마포구 대흥동 역세권 · 코너(양면 도로 접면) 부지",
        editorialGuard: "신축부지이므로 표지·본문 어디에서도 '근생빌딩 매각'으로 오표기 금지, 확인되지 않은 용도지역·도로폭(m)·건폐율·용적률 숫자 창작 금지.",
      },
    },
  };

  const formatTrendPillar = (d: Awaited<ReturnType<typeof buildLiveTrendAnalyses>>[number]) => ({
    topicKey: d.topicKey,
    topicLabel: d.topicLabel,
    periodLabel: d.periodLabel,
    asOf: d.asOf,
    availabilityState: d.availabilityState,
    currentHeadlineBefore: d.headline,
    currentExplanationBefore: d.explanationBody,
    kpis: d.kpis,
    tableRows: d.tableRows.slice(0, 6),
    previewsBefore: d.previews.magazine.buyer,
  });

  return {
    schemaVersion: "cre-copy-craft-evidence/1.0",
    exportedAtIso: new Date().toISOString(),
    sourceGold10Manifest: path.relative(ROOT, manifestPath).replace(/\\/g, "/"),
    gold10Round4BeforeItems: manifestRaw.items.map((it) => ({
      no: it.no,
      id: it.id,
      kind: it.kind,
      title: it.title,
      subtitle: it.subtitle,
      facts: it.facts,
      textsBefore: it.texts,
    })),
    liveNewsletterEnsemblesDetail: [...targetEnsembles.values()].map((e) => ({
      cadence: e.cadence,
      period_key: e.period_key,
      region_key: e.region_key,
      verified_at: e.verified_at,
      headlineBefore: e.headline,
      briefingBulletsBefore: e.briefing_bullets,
      cardsBefore: (Array.isArray(e.unit_issues_snapshot) ? e.unit_issues_snapshot : []).map((c: Record<string, unknown>) => ({
        title: c.title,
        channel: c.channel,
        eventClusterId: c.eventClusterId,
        sources: c.sources,
        url: c.url,
        v115: c.v115,
      })),
    })),
    enrichedSourceArticlesPool: candidateNewsForEnrich.map((r) => ({
      id: r.id,
      regions: r.regions,
      channel: r.channel ?? r.topic,
      source: r.source,
      published_at: r.published_at,
      title: r.title,
      dbSummaryShort: r.summary,
      liveEnrichedBodySnippet: (() => {
        const enr = enrichedById.get(`fact-news-${String(r.id ?? "")}`) ?? "";
        const dbS = String(r.summary ?? "");
        return enr.length > dbS.length ? enr : dbS;
      })(),
    })),
    regionalMacroAndRoneBenchmarks: [...latestMacros.values()],
    recentSettledWholeBuildingDeals30: wholeTx,
    liveTrendsRawPillars: {
      gbd: {
        regionLabel: "강남·서초",
        kakaoBriefBefore: composePbKakaoBrief("강남·서초", trendsGbd),
        pillars: trendsGbd.map(formatTrendPillar),
      },
      songpa: {
        regionLabel: "송파·잠실·문정",
        kakaoBriefBefore: composePbKakaoBrief("송파·잠실·문정", trendsSongpa),
        pillars: trendsSongpa.map(formatTrendPillar),
      },
    },
    dealCardAndImGroundTruthFacts: propertyGroundTruth,
  };
}

const SHARED_JSON_SCHEMA_BLOCK = `\`\`\`json
{
  "schemaVersion": "cre-copy-craft-council/1.0",
  "provider": "claude | chatgpt | gemini",
  "specialtyRole": "역할명",
  "autopsyOfRound4Failures": [
    {
      "targetKind": "newsletter | trends | dealcard | im",
      "fileAndSymbol": "병목을 일으킨 정확한 파일·프롬프트·함수명",
      "beforeQuote": "01-gold10-r4-before-and-raw-facts.json의 실제 저품질 문장 인용",
      "whyUnacceptableForCommercialUseKo": "현업 중개인·50~70대 빌딩 매수자·경제지 데스크 관점에서 왜 수준 미달인지 직설적 진단",
      "structuralFixKo": "프롬프트·모델·입력 팩트·후처리 코드 중 무엇을 어떻게 고쳐야 하는지"
    }
  ],
  "rewrittenGold10": {
    "nl_daily_gbd": {
      "selectedLeadArticleIds": ["enrichedSourceArticlesPool의 기사 id"],
      "coverTitle": "경제지 1면급 표지 헤드라인 (의문문 '~어떨까/볼까' 클리셰 금지, 20~32자)",
      "coverLead": "표지 서브리드 1~2문장",
      "briefing": ["메타 보고투('~확인했습니다/정리했습니다') 없는 핵심 통찰 브리핑 1~2줄"],
      "cards": [
        {
          "headline": "구체 지역·숫자·손익 결과가 직격하는 카드 제목",
          "kpiItems": ["핵심 수치 칩 2~3개"],
          "zoneA": "돈의 인과(매입가·임대료·금리·공실 맥락)가 한 호흡으로 매끄럽게 읽히는 본문 (창작 숫자 0%)",
          "zoneB": "'~확인해 보십시오' 천편일률 복붙을 벗어난 날카로운 실무 포인트 1문장"
        }
      ],
      "whyBetterKo": "Before 대비 무엇이 결정적으로 좋아졌는지 1줄"
    },
    "nl_weekly_mapo": {
      "selectedLeadArticleIds": ["마포·홍대 고유 기사 우선 선택"],
      "coverTitle": "",
      "coverLead": "",
      "briefing": [""],
      "cards": [{ "headline": "", "kpiItems": [""], "zoneA": "", "zoneB": "" }],
      "whyBetterKo": ""
    },
    "nl_monthly_bundang": {
      "selectedLeadArticleIds": ["분당·판교 고유 데이터/기사 우선 선택"],
      "coverTitle": "",
      "coverLead": "",
      "briefing": [""],
      "cards": [{ "headline": "", "kpiItems": [""], "zoneA": "", "zoneB": "" }],
      "whyBetterKo": ""
    },
    "trends_gbd": {
      "cardHeadlines4": ["거래 규모 해석 헤드라인", "평당가 해석 헤드라인", "조달금리 체감 헤드라인", "공실·임대 해석 헤드라인"],
      "pbKakaoBrief": "고객 카톡방에 바로 복붙해 보낼 품격 있고 해석이 살아 있는 3줄 시황 브리프 (원장 수치 100% 일치)",
      "whyBetterKo": ""
    },
    "trends_songpa_zero_tx": {
      "cardHeadlines4": ["무거래 정직 표기+맥락 헤드라인", "단가 보류 헤드라인", "조달금리 헤드라인", "중대형 상가 공실 대조 헤드라인"],
      "pbKakaoBrief": "확정 30일 거래 0건 권역에서 공실·금리·신고시차를 정직하고 세련되게 풀어낸 3줄 시황 브리프",
      "whyBetterKo": ""
    },
    "dc_A_dangsan_income": {
      "headline": "블라인드 준수 + 카톡 클릭을 부르는 현업 중개인 한 줄 제목 (<=22~24자, 어색한 합성조어 금지)",
      "points3": ["매수자 실익 중심 포인트 1 (<=28자)", "포인트 2 (<=28자)", "포인트 3 (<=28자)"],
      "whyBetterKo": ""
    },
    "dc_B_yeoksam_owner": {
      "headline": "사옥 수요자의 눈을 잡는 한 줄 제목 (잔금 시 명도 시제 준수)",
      "points3": ["포인트 1", "포인트 2", "포인트 3"],
      "whyBetterKo": ""
    },
    "im_A_dangsan_income": {
      "coverTitle": "승인 고객용 IM 표지 제목 (건물명 공개 + 핵심 포지셔닝)",
      "coverSubtitle": "주소·매매 희망가·실투자 수익률 요약",
      "highlights3": [
        { "title": "소구력 있는 핵심 장점 1 소제목", "body": "공문서 개조식('포괄 승계' 등)을 벗어난 매끄러운 전문가 완결 문장 본문 (지번 숫자 반복 금지)" },
        { "title": "핵심 장점 2 소제목", "body": "전세 4억·연 1개월 렌트프리·실투자 수익률 2.02%(렌트프리 반영 시 1.95%)를 투명하고 설득력 있게 해설" },
        { "title": "핵심 장점 3 소제목", "body": "입지·업종 구성·만기 재계약 업사이드 해설" }
      ],
      "whyBetterKo": ""
    },
    "im_B_yeoksam_owner": {
      "coverTitle": "",
      "coverSubtitle": "",
      "highlights3": [
        { "title": "", "body": "" },
        { "title": "", "body": "" },
        { "title": "", "body": "" }
      ],
      "whyBetterKo": ""
    },
    "im_DEV_daeheung_site": {
      "coverTitle": "신축부지 정체성이 명확한 표지 제목 ('근생빌딩' 오표기 금지)",
      "coverSubtitle": "",
      "highlights3": [
        { "title": "", "body": "" },
        { "title": "", "body": "" },
        { "title": "", "body": "" }
      ],
      "whyBetterKo": ""
    }
  },
  "engineSurgerySpecs": {
    "newsletterTwoPassPrompt": {
      "pass1TerraFactLockSchemaKo": "Pass 1(gpt-6.1-terra)이 원문 기사·통계에서 추출해 잠글 '돈의 인과 체인' JSON 스키마",
      "pass2SolChiefEditorSystemPromptKo": "Pass 2(gpt-6.2-sol)에 넣을 새 시스템 프롬프트 전문 (부정 규칙 40개 감옥을 대체할 긍정 편집 원칙 + 다양한 헤드라인·종결 문형 뱅크)",
      "regionSovereigntyRuleKo": "mapo(마포 우선 vs 용산 보조)·bundang(분당 고유 우선 vs 타 권역 제한) 편성 규칙"
    },
    "imAndDealCardPrompt": {
      "quickGenerateUnificationSpecKo": "card4-and-markdown-builder.ts 하드코딩 if/else 우회로를 걷어내고 gpt-6.2-sol 단일 생성기로 통합하는 설계 (타임아웃/비상 폴백 문장 포함)",
      "imChiefEditorPromptKo": "승인 고객용 IM 3대 장점(소제목+본문) 프롬프트 전문 (enforceNominalBulletStyle 공문서 절단 대체)",
      "dealCardCopyPromptV3Ko": "경고 12·13번 자체 모순을 해결하고 어색한 조어('업종분산 임대형')를 없앤 새 딜카드 프롬프트 & 후처리 완화 규칙"
    },
    "trendsBriefComposerSpecKo": "원장 수치는 100% 결정론으로 고정하되 시장 해석 리드와 자연스러운 PB 문장을 조립(또는 캐시형 sol 한 줄 해석 결합)하는 설계"
  },
  "craftGateSpec": {
    "deterministicHardBlocks": ["LLM Judge 호출 전 정규식/구조로 즉시 반려할 단조·복붙·메타투·조어 패턴 목록"],
    "judgeRubric4Axes": [
      { "axis": "C1_headlineHookAndSpecificity", "weight": 0.3, "score1Ko": "", "score3Ko": "", "score5Ko": "" },
      { "axis": "C2_causalDensityAndMoneyLogic", "weight": 0.25, "score1Ko": "", "score3Ko": "", "score5Ko": "" },
      { "axis": "C3_naturalKoreanRhythmAndZeroCliche", "weight": 0.25, "score1Ko": "", "score3Ko": "", "score5Ko": "" },
      { "axis": "C4_clientReadySendability", "weight": 0.2, "score1Ko": "", "score3Ko": "", "score5Ko": "" }
    ],
    "nonCompensatoryPassRule": "min(C1,C2,C3,C4) >= 4.0 이어야 통과, 미달 시 결함 구절(span)과 대안 문형을 찍어 gpt-6.2-sol 1회 자동 퇴고 프롬프트 템플릿"
  }
}
\`\`\``;

function buildCouncilPrompt(params: {
  provider: "claude" | "chatgpt" | "gemini";
  roleTitle: string;
  specialFocusBullets: string[];
}): string {
  return `# CREDEAL Gold-10 산출물 카피·문체 대수술 & 2-Pass 편집장 아키텍처 설계 의뢰

당신은 **${params.roleTitle}**입니다.
현재 한국 중소형 상업용 빌딩(30억~300억 원) 중개 플랫폼 **CREDEAL**은 팩트 무결성·블라인드 보안·UI 초에센셜리즘 자동 게이트를 모두 통과했으나, 대표(오너)가 최신 **Gold-10 Round 4 실물 보드**를 열람한 직후 다음과 같이 판정했습니다:

> *"잠깐 훑어봐도 내용 완성도나 헤드라인 카피 소구력, 본문 문장의 완성도와 문체가 너무 떨어진다. 어느 정도 봐줄 수준이 되어야 사람이 심사할 것 아닌가."*

첨부된 두 파일은 방금 추출한 **100% 실제 원천 데이터와 Before 출력물, 그리고 현재 프로덕션 카피 생성 코드**입니다.
1. \`01-gold10-r4-before-and-raw-facts.json\` — Gold-10 Round 4의 10개 산출물(부동산뉴스 3 · 시장동향 2 · 딜카드 2 · 제안서 IM 3) **Before 원문 전체** + **실DB 원천 기사(본문 보강 스니펫 포함)·실거래·금리·R-ONE 공실률·중개인 원본 메모·정밀 수익률 계산표**
2. \`02-copy-engines-whitebox.md\` — 도메인 헌법 v1.1 + 현재 4대 산출물을 생성하는 실제 TypeScript 프롬프트·하드코딩 템플릿·후처리 절단기 코드

---

## 절대 어기면 안 되는 도메인 헌법 (Domain Constitution v1.1)
1. **팩트·숫자 창작 0%**: \`01-gold10-r4-before-and-raw-facts.json\`에 있는 숫자·지명·거래당사자·날짜·임대조건만 사용하십시오. 원천에 없는 도로폭(m)·용도지역·준공연도·수익률·임차 브랜드를 절대 지어내지 마십시오.
2. **공개 경계 (§1)**:
   - **딜카드(\`dc_A\`, \`dc_B\`)**: 불특정 1차 고객용이므로 **항상 블라인드**(지번·건물명·소유주 연락처·임차 상호 비공개, 매매가·연면적·주차대수 구간화). 단, 동 단위 공개 카드에서 원문 메모에 있는 역명·도보 분(\`당산역 도보 4분\`, \`강남역 도보 6분\`)은 사용 가능하며, \`잔금 시 전층 명도\`를 \`명도 완료\`로 시제 왜곡 금지.
   - **제안서 IM(\`im_A\`, \`im_B\`, \`im_DEV\`)**: 승인 고객용이므로 **기본 상세 공개**(표지·개요에 지번·건물명·소유주 연락처·정밀 면적·정밀 금액 공개). 단, 핵심 장점(\`highlights3\`) AI 서술 문장 본문 안에서는 지번 숫자를 불필요하게 반복하지 않음.
3. **수익률·금액·시점 정직성 (§2~§5)**:
   - 허용 수익률 명칭은 **\`총수익률\` · \`실투자 수익률\`(대표) · \`렌트프리 반영 수익률\`(\`렌트프리 반영 시 X%\`)** 3가지뿐.
   - \`0.xx억\` 금지(\`5,400만 원\`, \`7,799만 원/평\`), 천 단위 쉼표 필수, 대지 평당가와 연면적 평당가 구분.
   - 실거래 기본 창은 \`확정 30일(settled_30d)\`이며 거래 0건이면 \`0원\`이 아닌 \`거래 없음\` 표기.
4. **모델 여건**: 프로덕션에 플래그십 **\`gpt-6.2-sol\`(\`tier: "sol"\`)**과 보급형 **\`gpt-6.1-terra\`(\`tier: "terra"\`)**가 모두 준비되어 있으며, 대표가 독자 노출 최종 카피에 플래그십 \`sol\` 투입을 검토 중입니다.

---

## 귀하의 핵심 임무 (추상적 조언 금지 — 실물 리라이팅 & 코드/프롬프트 전문 제시!)
${params.specialFocusBullets.map((b, i) => `${i + 1}. ${b}`).join("\n")}

### 3사 공통 필수 달성 목표
- **목표 1 (Gold-10 10종 전수 실물 리라이팅)**: \`01-gold10-r4-before-and-raw-facts.json\`의 동일 원천 팩트만 써서 10종 전부를 **"한국경제 집코노미 1면 데스크 + 강남 대형 빌딩중개법인 수석팀장이 직접 다듬은 수준"**으로 다시 써 주십시오. 귀하의 리라이팅 결과물이 곧 프로덕션 Few-Shot 정본과 Golden 기준선이 됩니다.
- **목표 2 (프롬프트 감옥 & 하드코딩 우회로 해체)**:
  - 뉴스레터 표지마다 반복되는 \`"~는 어떨까 / ~을 어떻게 볼까"\`, 카드마다 복붙되는 \`"~확인해 보십시오."\`, 브리핑의 \`"~확인했습니다 / ~정리했습니다"\` 메타 보고투, 단문 3토막 뒤 무관한 통계 붙이기를 구조적으로 끝낼 **2-Pass(\`terra\` 인과 팩트 잠금 → \`sol\` 수석 편집장 집필) 프롬프트 전문**을 작성하십시오.
  - IM \`quick-generate\`의 하드코딩 \`if/else\` 문자열(\`양면 접도 기반...\`, \`포괄 승계\`)과 \`enforceNominalBulletStyle\` 공문서 개조식, 딜카드의 \`업종분산 임대형\`류 어색한 조어 절단기를 대체할 설계와 프롬프트 전문을 제시하십시오.
- **목표 3 (사람 심사 전 '비보상 Craft 4.0 자동 편집장 게이트')**: 정확성 게이트 통과 후에도 문장력·헤드라인 훅이 \`4.0 / 5.0\` 미만이면 사람에게 올리지 않고 \`gpt-6.2-sol\`이 결함 구절을 자동 퇴고하게 만드는 정밀 루브릭과 퇴고 프롬프트를 설계하십시오.

---

## 출력 형식 (반드시 아래 2가지를 모두 포함)
1. **한국어 수석 편집장 진단 & Before → After 핵심 수술 해설 (Markdown)**
2. **집계·코드 직결용 구조화 JSON 블록** (\`provider: "${params.provider}"\`, 누락 필드 없이 10종 전수 작성):

${SHARED_JSON_SCHEMA_BLOCK}
`;
}

async function main(): Promise<void> {
  fs.mkdirSync(PROMPTS_DIR, { recursive: true });

  console.log("=== [1/3] Exporting Gold-10 Round 4 Before + Live Raw Facts Pack ===");
  const factsPack = await buildGold10BeforeAndRawFactsPack();
  const factsJson = sanitizeText(JSON.stringify(factsPack, null, 2));
  assertSterileContent("01-gold10-r4-before-and-raw-facts.json", factsJson);
  const factsPath = path.join(OUT_DIR, "01-gold10-r4-before-and-raw-facts.json");
  fs.writeFileSync(factsPath, factsJson, "utf8");

  console.log("=== [2/3] Exporting 4-Deliverable Copy Engines White-Box Code Pack ===");
  const whiteboxMd = buildCopyEnginesWhiteboxMarkdown();
  assertSterileContent("02-copy-engines-whitebox.md", whiteboxMd);
  const whiteboxPath = path.join(OUT_DIR, "02-copy-engines-whitebox.md");
  fs.writeFileSync(whiteboxPath, whiteboxMd, "utf8");

  console.log("=== [3/3] Generating 3 Frontier LLM Copy Surgery Prompts ===");
  const claudePrompt = buildCouncilPrompt({
    provider: "claude",
    roleTitle: "한국경제·매경 부동산 데스크 수석 편집장 겸 PB 에디토리얼 디렉터 (Claude)",
    specialFocusBullets: [
      "**뉴스레터 3종(`nl_daily_gbd`, `nl_weekly_mapo`, `nl_monthly_bundang`)을 실제 유료 경제지 1면 + PB 서한 수준으로 완전 리라이팅**: `enrichedSourceArticlesPool`(본문 보강 스니펫)과 확정 실거래·R-ONE 통계를 활용해, 왜 청담동 건물이 월세 2,850만 원을 받고도 적자인지, 마포·홍대 권역 고유 이슈(`enrichedSourceArticlesPool` 내 마포 기사 우선)가 매수자에게 어떤 임대차 기준을 요구하는지, 분당역세권(10.91%)과 판교(4.10%)의 공실 격차가 무엇을 뜻하는지 한 호흡의 품격 있는 한국어로 다시 쓰십시오.",
      "**부정 규칙 40개 감옥 해체 & `Pass 2 (gpt-6.2-sol)` 수석 편집장 프롬프트 전문 작성**: 모델이 겁먹고 프롬프트 예시를 복붙하지 않도록, 금지어 나열 대신 **편집 원칙 7계명 + 5가지 헤드라인 문형(수치 대조형·역설 직격형·실거래 시그널형·현금흐름 환산형·공실 분화형) + 다양한 실무 종결 호흡**으로 `whole-edition-prompt`를 처음부터 새로 써 주십시오.",
      "**딜카드·제안서(IM)·시장동향 7종 역시 한국어 문장 완성도 최고치로 리라이팅**: 공문서 한자어(`포괄 승계`, `양면 접도 기반`, `소재`)와 어색한 합성 조어(`업종분산 임대형`)를 현업에서 신뢰받는 세련된 한국어로 전면 교정하십시오.",
    ],
  });

  const chatgptPrompt = buildCouncilPrompt({
    provider: "chatgpt",
    roleTitle: "Neuro-Symbolic 2-Pass 카피 생성 & 비보상 Craft Judge 아키텍트 (ChatGPT)",
    specialFocusBullets: [
      "**1-Shot 과부하 해소를 위한 2-Pass(`Pass 1: terra 인과 팩트시트 잠금` → `Pass 2: sol 수석 편집장 집필`) 정밀 아키텍처 설계**: `whole-edition-writer.ts`, `im-points-generator.ts`, `deal-card/ai-copy/route.ts`에서 팩트 검증(Truthfulness)과 문장 창작(Editorial Craft)을 분리하는 정확한 입출력 JSON 스키마, 온도(`temperature`)·`reasoningEffort` 설정, 토큰·지연시간 예산을 설계하십시오.",
      "**`quick-generate` 하드코딩 우회로 폐기 & 단일 IM 카피 SSoT 통합 설계**: `card4-and-markdown-builder.ts :: resolveBrokerCopyAndDefaultPoints`가 LLM을 우회하던 문제를 부검하고, `quick-generate`·`from-dealcard`·`ai-points` 3개 경로가 동일한 `gpt-6.2-sol` 엔진과 고품질 폴백을 공유하도록 리팩터링 명세를 작성하십시오.",
      "**비보상 `Craft 4.0` 자동 편집장 게이트(`editorial-craft-gate.ts`) & 1-Shot 퇴고 루프 설계**: 반의미적(anti-sycophancy) 증거 인용(span-grounded) 채점 프롬프트와 결정론적 단조로움 차단 정규식(동일 어미 연속, 질문형 제목 남발, 프롬프트 예시 N-gram 복붙 탐지)을 즉시 구현 가능한 수준으로 설계하고, 10종 전체의 모범 리라이팅도 함께 제출하십시오.",
    ],
  });

  const geminiPrompt = buildCouncilPrompt({
    provider: "gemini",
    roleTitle: "강남·여의도·마포 30억~300억 빌딩 매각 전담 수석 중개팀장 & 세일즈 카피라이터 (Gemini)",
    specialFocusBullets: [
      "**현업 빌딩 중개사와 50~70대 자산가가 카톡에서 즉시 반응하는 딜카드·제안서(IM)·시장동향 실전 카피라이팅**: `dc_A/B`, `im_A/B/DEV`, `trends_gbd/songpa`를 중개사가 손님 단톡방에 자부심을 갖고 바로 포워딩할 만큼 매력적이고 자연스러운 현업 언어로 다시 쓰십시오(특히 `im_A`의 전세 4억 만기 월세 전환 여력·연 1개월 렌트프리 투명 고지, `im_B`의 강남역 6분 전층 명도 사옥 희소성, `im_DEV`의 대흥동 코너 신축부지 철거·평당가 소구).",
      "**딜카드 프롬프트(`DEAL_CARD_COPY_TF8_SPEC`) 경고 12·13번 충돌 해소 & 후처리 절단기(`ai-copy-finalize.ts`) 수술안**: 왜 현재 코드가 `'당산역 4분 업종분산 임대형'` 같은 어색한 문구를 뱉는지 코드 줄 단위로 짚고, 블라인드 안전성을 100% 지키면서도 입에 착 붙는 22~24자 제목과 28자 장점이 나오게 할 프롬프트·후처리 개편안을 작성하십시오.",
      "**권역 주권(`mapo` vs `yongsan`, `bundang` vs `수서`) 및 기사 본문 '돈의 인과' 추출 강화안**: 마포·홍대 구독자에게 한남동 기사가 1면으로 나가는 문제를 막을 주권 가중치 규칙과, 뉴스 원문에서 매입가·대출금·이자·평당가를 놓치지 않고 건져 올릴 추출 규칙을 설계하고 뉴스 3종 리라이팅으로 증명하십시오.",
    ],
  });

  const readmeMd = `# CREDEAL Gold-10 카피·문체 대수술 3-LLM 위원회 패키지

생성 시각: ${new Date().toISOString()}

## 1분 실행 방법 (Claude · ChatGPT · Gemini 동시 의뢰)

각 모델(Claude Opus / ChatGPT Pro·Codex / Gemini Pro) 새 대화창에 **아래 공통 첨부파일 2개**를 올리고, 모델별 전용 프롬프트를 그대로 붙여넣어 실행해 주세요.

### 공통 첨부 파일 (2개)
1. \`01-gold10-r4-before-and-raw-facts.json\` — Gold-10 Round 4 10종 Before 원문 + 실DB 원천 뉴스(본문 보강 포함)·실거래·금리·R-ONE·매물 정밀 수치
2. \`02-copy-engines-whitebox.md\` — 도메인 헌법 v1.1 + 4대 산출물 실제 프롬프트·하드코딩 템플릿·후처리 TypeScript 코드

### 모델별 복붙 프롬프트
- **Claude**: \`ready-prompts/01-claude-prompt.md\`
- **ChatGPT**: \`ready-prompts/02-chatgpt-prompt.md\`
- **Gemini**: \`ready-prompts/03-gemini-prompt.md\`

3개 응답(Markdown + \`cre-copy-craft-council/1.0\` JSON)을 대화창에 붙여넣어 주시면, 3사 합의 베스트 카피와 \`2-Pass(terra → gpt-6.2-sol) + Craft 4.0 게이트\`를 즉시 코드에 반영하고 **Before(R4) ↔ After(R5) 나란히 비교 보드**로 검증합니다.
`;

  const outFiles: ReadonlyArray<readonly [string, string]> = [
    [path.join(PROMPTS_DIR, "01-claude-prompt.md"), claudePrompt],
    [path.join(PROMPTS_DIR, "02-chatgpt-prompt.md"), chatgptPrompt],
    [path.join(PROMPTS_DIR, "03-gemini-prompt.md"), geminiPrompt],
    [path.join(OUT_DIR, "README.md"), readmeMd],
  ];

  for (const [absPath, content] of outFiles) {
    assertSterileContent(path.basename(absPath), content);
    fs.writeFileSync(absPath, content, "utf8");
  }

  const factsKb = Math.round(Buffer.byteLength(factsJson, "utf8") / 1024);
  const codeKb = Math.round(Buffer.byteLength(whiteboxMd, "utf8") / 1024);
  console.log(
    `COPY_CRAFT_COUNCIL_KIT_READY: facts=${factsKb}KB whiteboxCode=${codeKb}KB prompts=3 sterility=PASS -> ${OUT_DIR}`,
  );
}

main().catch((err) => {
  console.error("COPY_CRAFT_COUNCIL_KIT_FAIL:", err);
  process.exit(1);
});
