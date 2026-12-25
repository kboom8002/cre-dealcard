/**
 * @file scripts/qa/export-pipeline-whitebox-kit.mts
 * @description 시장동향 · 뉴스 수집/분석 · 뉴스레터 작성 파이프라인의 프론티어 3-LLM(Claude·ChatGPT·Gemini)
 *              화이트박스 아키텍처 감사 패키지 자동 생성기 (읽기 전용 · 무균 스캔 강제).
 *
 * 실행:
 *   npm run qa:pipeline:whitebox-kit
 *
 * 출력 (.data/pipeline-whitebox-audit/):
 *   - 01-pipeline-code-whitebox.md      (3계층 실제 핵심 코드 + 모듈 줄수 맵 + 5대 병목 정의)
 *   - 02-live-db-sample-pack.json       (실DB external_news 60건·매크로 최신값·통건물 거래 25건·대표 발행본 4종)
 *   - ready-prompts/01-claude-prompt.md (데이터 저널리즘·단일 스냅샷 통합·레거시 감산 아키텍트)
 *   - ready-prompts/02-chatgpt-prompt.md(시점·팩트 교차검증·TopicRanker 단작화 방지 수식·크론 엔지니어)
 *   - ready-prompts/03-gemini-prompt.md (한국 30억~300억 빌딩 1차 공공/공시 소스 확장·정밀 검색식 전문가)
 */

import * as fs from "node:fs";
import * as path from "node:path";
import { createClient } from "@supabase/supabase-js";
import {
  evaluateCreArticleEligibility,
  type CreNewsHardBlockReason,
} from "../../src/domain/editorial/cre-news-relevance-ssot";
import { isWholeBuildingLedgerRow, type TrendRawTransaction } from "../../src/domain/trends/tx-ledger";

const ROOT = process.cwd();
const OUT_DIR = path.join(ROOT, ".data", "pipeline-whitebox-audit");
const PROMPTS_DIR = path.join(OUT_DIR, "ready-prompts");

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

function readCodeSlice(relPath: string, startLine = 1, maxLines = 260): string {
  const abs = path.join(ROOT, relPath);
  if (!fs.existsSync(abs)) return `// [MISSING] ${relPath}`;
  const lines = fs.readFileSync(abs, "utf8").split(/\r?\n/);
  const slice = lines.slice(startLine - 1, startLine - 1 + maxLines);
  const truncatedNote =
    lines.length > startLine - 1 + maxLines
      ? `\n// ... [truncated: showing lines ${startLine}-${startLine - 1 + slice.length} of ${lines.length}]`
      : "";
  return sanitizeText(slice.join("\n") + truncatedNote);
}

function listDomainFilesWithLoc(relDir: string): Array<{ file: string; loc: number }> {
  const absDir = path.join(ROOT, relDir);
  const out: Array<{ file: string; loc: number }> = [];
  if (!fs.existsSync(absDir)) return out;
  const walk = (dir: string) => {
    for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
      const full = path.join(dir, entry.name);
      if (entry.isDirectory()) {
        if (entry.name === "__tests__" || entry.name === "node_modules") continue;
        walk(full);
      } else if (entry.name.endsWith(".ts") || entry.name.endsWith(".tsx")) {
        const loc = fs.readFileSync(full, "utf8").split(/\r?\n/).length;
        out.push({ file: path.relative(ROOT, full).replace(/\\/g, "/"), loc });
      }
    }
  };
  walk(absDir);
  return out.sort((a, b) => a.file.localeCompare(b.file));
}

function buildCodeWhiteboxMarkdown(): string {
  const treeSections = [
    "src/domain/editorial",
    "src/domain/external",
    "src/domain/trends",
    "src/domain/magazine",
    "src/app/api/cron",
  ];
  const inventoryLines: string[] = [];
  for (const dir of treeSections) {
    const files = listDomainFilesWithLoc(dir);
    const totalLoc = files.reduce((acc, f) => acc + f.loc, 0);
    inventoryLines.push(`### \`${dir}\` (${files.length} files · ${totalLoc.toLocaleString("ko-KR")} LOC)`);
    for (const f of files) {
      inventoryLines.push(`- \`${f.file}\` (${f.loc} lines)`);
    }
    inventoryLines.push("");
  }

  const codeTargets: ReadonlyArray<{ title: string; relPath: string; startLine?: number; maxLines?: number }> = [
    { title: "0. 도메인 헌법 (불변 제약)", relPath: ".agents/rules/00-domain-constitution.md", startLine: 1, maxLines: 100 },
    { title: "1. 단일 오프토픽·뉴스 적합성 SSoT", relPath: "src/domain/editorial/cre-news-relevance-ssot.ts", startLine: 1, maxLines: 220 },
    { title: "2. 단일 에디토리얼 어휘·포매터 SSoT", relPath: "src/domain/editorial/cre-editorial-lexicon-ssot.ts", startLine: 1, maxLines: 180 },
    { title: "3. 뉴스 수집 크론 (news-ingest)", relPath: "src/app/api/cron/news-ingest/route.ts", startLine: 1, maxLines: 140 },
    { title: "4. 1차 공시 수집기 — OpenDART 유형자산·리츠 공시", relPath: "src/domain/external/opendart-cre-collector.ts", startLine: 1, maxLines: 140 },
    { title: "5. 1차 심의 수집기 — 서울시 도시·건축공동위원회", relPath: "src/domain/external/seoul-urban-plan-collector.ts", startLine: 1, maxLines: 130 },
    { title: "6. 네이버 뉴스·커뮤니티 수집 및 요약 프롬프트", relPath: "src/domain/external/naver-search.ts", startLine: 1, maxLines: 170 },
    { title: "7. 다채널 크롤러·공식 보도자료 추출기 (핵심부)", relPath: "src/domain/external/market-crawlers.ts", startLine: 1, maxLines: 210 },
    { title: "8. 시장동향 통합 스냅샷 로더 (UnifiedRegionalMarketSnapshot)", relPath: "src/domain/trends/unified-market-snapshot.ts", startLine: 1, maxLines: 220 },
    { title: "8b. 시장동향 통합 스냅샷 쿼리·뉴스 결합부", relPath: "src/domain/trends/unified-market-snapshot.ts", startLine: 470, maxLines: 170 },
    { title: "9. 사건 중복 제거 & TopicRanker 수식", relPath: "src/domain/magazine/v11/topic-ranker.ts", startLine: 1, maxLines: 160 },
    { title: "10. 권역 공공통계 앵커 팩트 합성기", relPath: "src/domain/magazine/v11/regional-anchor-facts.ts", startLine: 1, maxLines: 240 },
    { title: "11. 뉴스레터 v12 라이브 배치 & 주기별 블루프린트 선별기", relPath: "src/domain/magazine/v11/v11-live-batch.ts", startLine: 210, maxLines: 230 },
    { title: "11b. 뉴스레터 v12 라이브 배치 DB 로딩·오케스트레이션", relPath: "src/domain/magazine/v11/v11-live-batch.ts", startLine: 510, maxLines: 260 },
    { title: "12. 2단계 역순 집필기 & 1-Shot Repair 루프", relPath: "src/domain/magazine/v11/whole-edition-writer.ts", startLine: 1, maxLines: 220 },
    { title: "13. 뉴스레터 v12 시스템·유저 프롬프트", relPath: "src/ai/prompts/v11/whole-edition-prompt-v115.ts", startLine: 1, maxLines: 160 },
    { title: "14. Gate G11 에디토리얼 정직성 검증기", relPath: "src/domain/magazine/v11/gate-g11-editorial-honesty.ts", startLine: 1, maxLines: 260 },
    { title: "15. 뉴스레터 앙상블 배치 크론 라우트", relPath: "src/app/api/cron/newsletter-ensemble-batch/route.ts", startLine: 1, maxLines: 220 },
    { title: "16. Vercel Cron 스케줄 토폴로지", relPath: "vercel.json", startLine: 115, maxLines: 95 },
  ];

  const blocks = codeTargets.map((t) => {
    const ext = t.relPath.endsWith(".json") ? "json" : t.relPath.endsWith(".md") ? "markdown" : "ts";
    return `## ${t.title}\n파일: \`${t.relPath}\`\n\n\`\`\`${ext}\n${readCodeSlice(t.relPath, t.startLine ?? 1, t.maxLines ?? 220)}\n\`\`\`\n`;
  });

  return `# CREDEAL 시장동향 · 뉴스 수집/분석 · 뉴스레터 작성 파이프라인 화이트박스 코드 번들 (v1.0)

## 실운영에서 관측된 5대 구조 병목 (감사 핵심 타깃)
1. **1차 고급 알파 수집기 미작동 및 소스 풀 협소**: \`OpenDART\`(유형자산 양수·양도 공시)와 \`서울시 도시·건축공동위\` 심의 수집기가 키 미설정(\`skipped_no_key(0)\`) 상태이며, 30억~300억 중소형 빌딩 실무 알파(건축인허가·착공, 대법원 경매/온비드 공매, 자치구 고시공고, 상업용 전문 리포트)가 부족합니다.
2. **권역별 고유 기사 고갈 → 8개 권역의 거시 금리 기사 단작화(Monoculture)**: 비관련 기사를 엄격히 차단한 결과 다수 권역이 \`news=1/1~2/2\`로 줄면서 동일한 한국은행/피치 금리 기사를 8개 권역이 공유하고 있습니다. 권역별 실제 대형 실거래·신고가·공실 격차를 데이터 저널리즘 스토리 아톰으로 승격하고 권역 간 중복을 제어할 아키텍처가 필요합니다.
3. **수집·팩트팩 구간의 시점·거시 수치 교차검증(Temporal & Macro-SSOT Cross-Check) 부재**: 과거 연도 기사의 재색인 또는 요약 시 연도 탈락(예: *"지난 11월 기준금리를 0.25%p 올려 연 3.25%로"* 문구가 현행 \`BOK_BASE_RATE\` 실측치와 대조 없이 유입)을 차단하는 결정론적 시점·수치 검증 게이트가 없습니다.
4. **시장동향(\`UnifiedRegionalMarketSnapshot\`) ↔ 뉴스레터(\`v11-live-batch\`) 데이터 조립 이원화 및 레거시 공존**: 두 시스템이 동일한 \`external_transactions\`·\`market_macro_series\`·\`external_news\`를 각기 조회·집계하며, \`src/domain/magazine/\` 안에 구버전(\`v3\`, \`v9\`, \`v10\`) 파일 40여 개가 현행 \`v11/\`과 혼재해 있습니다.
5. **크론 토폴로지 중첩(\`vercel.json\`)**: 신형 \`newsletter-ensemble-batch\` 외에 구형 \`morning-briefing\`, \`weekly-magazine\`, \`pulse/generate\` 크론이 함께 등록되어 있습니다.

---

## 도메인 모듈 파일·라인 인벤토리
${inventoryLines.join("\n")}

---

${blocks.join("\n---\n\n")}`;
}

async function buildLiveDbEvidencePack(): Promise<Record<string, unknown>> {
  const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const serviceKey = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!supabaseUrl || !serviceKey) {
    throw new Error("MISSING_ENV: NEXT_PUBLIC_SUPABASE_URL / SUPABASE_SERVICE_ROLE_KEY");
  }
  const sb = createClient(supabaseUrl, serviceKey, {
    auth: { persistSession: false, autoRefreshToken: false },
  });

  const nowMs = Date.now();
  const iso72h = new Date(nowMs - 3 * 86_400_000).toISOString();
  const iso7d = new Date(nowMs - 7 * 86_400_000).toISOString();

  const [newsRes, macroRes, txRes, healthRes, ensembleRes] = await Promise.all([
    sb
      .from("external_news")
      .select("id, title, summary, source, published_at, created_at, regions, channel, topic, importance_score, event_cluster_id")
      .order("published_at", { ascending: false, nullsFirst: false })
      .limit(80),
    sb
      .from("market_macro_series")
      .select("provider, series_code, region_key, period_type, period_label, value, unit, is_provisional, fetched_at")
      .order("period_label", { ascending: false })
      .limit(240),
    sb
      .from("external_transactions")
      .select("district, dong, transaction_price, building_area, land_area, transaction_date, usage_type, building_type, share_dealing_type, cdeal_type, is_provisional, sigungu_code")
      .order("transaction_date", { ascending: false })
      .limit(80),
    sb
      .from("collector_health_logs")
      .select("collector_name, status, metrics, warnings, duration_ms, created_at")
      .order("created_at", { ascending: false })
      .limit(12),
    sb
      .from("newsletter_master_ensembles")
      .select("cadence, period_key, region_key, audience_role, headline, briefing_bullets, unit_issues_snapshot, verified_at")
      .eq("quality_status", "verified")
      .eq("tone_stance", "neutral")
      .eq("audience_role", "buyer")
      .in("region_key", ["gbd", "mapo", "seoul_all", "songpa"])
      .order("verified_at", { ascending: false })
      .limit(16),
  ]);

  const rawNews = Array.isArray(newsRes.data) ? newsRes.data : [];
  const blockCounts: Record<string, number> = {};
  const eligibleByRegion7d: Record<string, number> = {
    gbd: 0,
    seongsu: 0,
    mapo: 0,
    cbd: 0,
    ybd: 0,
    songpa: 0,
    bundang: 0,
    all: 0,
    provincial: 0,
  };
  let eligible72hCount = 0;

  const recentExternalNews60 = rawNews.slice(0, 60).map((r) => {
    const verdict = evaluateCreArticleEligibility(
      { title: r.title, summary: r.summary, regions: r.regions },
      { requireHighSignal: true },
    );
    if (!verdict.eligible) {
      const k = verdict.reason ?? "unknown";
      blockCounts[k] = (blockCounts[k] ?? 0) + 1;
    } else {
      const pubIso = String(r.published_at ?? r.created_at ?? "");
      if (pubIso >= iso72h) eligible72hCount += 1;
      if (pubIso >= iso7d) {
        const regs = Array.isArray(r.regions) && r.regions.length > 0 ? r.regions : ["all"];
        for (const rg of regs) {
          eligibleByRegion7d[rg] = (eligibleByRegion7d[rg] ?? 0) + 1;
        }
      }
    }
    return {
      id: r.id,
      title: sanitizeText(String(r.title ?? "")),
      summary: sanitizeText(String(r.summary ?? "").slice(0, 260)),
      source: sanitizeText(String(r.source ?? "")),
      published_at: r.published_at,
      created_at: r.created_at,
      regions: r.regions,
      channel: r.channel ?? r.topic ?? null,
      importance_score: r.importance_score,
      event_cluster_id: r.event_cluster_id,
      ssotEligible: verdict.eligible,
      ssotBlockReason: verdict.reason as CreNewsHardBlockReason | null,
    };
  });

  // Deduplicate latest macro value per (series_code, region_key)
  const latestMacroMap = new Map<string, Record<string, unknown>>();
  for (const m of macroRes.data ?? []) {
    const key = `${m.series_code ?? ""}|${m.region_key ?? "national"}`;
    if (!latestMacroMap.has(key)) {
      latestMacroMap.set(key, {
        provider: m.provider,
        series_code: m.series_code,
        region_key: m.region_key,
        period_type: m.period_type,
        period_label: m.period_label,
        value: m.value,
        unit: m.unit,
        is_provisional: m.is_provisional,
        fetched_at: m.fetched_at,
      });
    }
  }

  const wholeBuildingTx25 = ((txRes.data ?? []) as TrendRawTransaction[])
    .filter((t) => isWholeBuildingLedgerRow(t) && !t.cdeal_type)
    .slice(0, 25)
    .map((t) => ({
      district: t.district,
      dong: t.dong,
      sigungu_code: t.sigungu_code,
      transaction_date: t.transaction_date,
      transaction_price_krw: t.transaction_price,
      land_area_sqm: t.land_area,
      building_area_sqm: t.building_area,
      usage_type: t.usage_type,
      is_provisional: t.is_provisional,
    }));

  const targetCombos = new Set([
    "daily/gbd",
    "weekly/mapo",
    "monthly/seoul_all",
    "daily/songpa",
  ]);
  const pickedCombos = new Set<string>();
  const sampleVerifiedEnsembles4: Array<Record<string, unknown>> = [];
  for (const e of ensembleRes.data ?? []) {
    const ck = `${e.cadence}/${e.region_key}`;
    if (!targetCombos.has(ck) || pickedCombos.has(ck)) continue;
    pickedCombos.add(ck);
    sampleVerifiedEnsembles4.push({
      cadence: e.cadence,
      period_key: e.period_key,
      region_key: e.region_key,
      verified_at: e.verified_at,
      headline: sanitizeText(String(e.headline ?? "")),
      briefing_bullets: (Array.isArray(e.briefing_bullets) ? e.briefing_bullets : []).map((b: unknown) =>
        sanitizeText(String(b ?? "")),
      ),
      cards: (Array.isArray(e.unit_issues_snapshot) ? e.unit_issues_snapshot : []).map((c: Record<string, unknown>) => {
        const v115 = (c.v115 ?? {}) as Record<string, unknown>;
        return {
          channel: c.channel,
          eventClusterId: c.eventClusterId,
          title: sanitizeText(String(c.title ?? "")),
          sources: c.sources,
          kpiItems: v115.kpiItems,
          zoneABody: sanitizeText(String(v115.zoneABody ?? "")),
          zoneBPoint: sanitizeText(String(v115.zoneBPoint ?? "")),
        };
      }),
    });
  }

  return {
    schemaVersion: "cre-pipeline-whitebox-evidence/1.0",
    exportedAtIso: new Date().toISOString(),
    diagnosticsSummary: {
      sampledNewsCount: recentExternalNews60.length,
      eligible72hInSample: eligible72hCount,
      blockedInSampleByReason: blockCounts,
      eligibleByRegion7dInSample: eligibleByRegion7d,
      latestMacroSeriesCount: latestMacroMap.size,
      sampledWholeBuildingTxCount: wholeBuildingTx25.length,
      collectorHealthAvailable: !healthRes.error,
      collectorHealthErrorIfAny: healthRes.error ? healthRes.error.message : null,
    },
    recentCollectorHealth10: (healthRes.data ?? []).map((h) => ({
      collector_name: h.collector_name,
      status: h.status,
      metrics: h.metrics,
      warnings: h.warnings,
      duration_ms: h.duration_ms,
      created_at: h.created_at,
    })),
    latestMacroSeries: [...latestMacroMap.values()],
    recentWholeBuildingTxSample25: wholeBuildingTx25,
    recentExternalNews60,
    sampleVerifiedEnsembles4,
  };
}

const SHARED_JSON_SCHEMA_BLOCK = `\`\`\`json
{
  "schemaVersion": "cre-pipeline-whitebox-audit/1.0",
  "provider": "claude | chatgpt | gemini",
  "specialtyRole": "역할명",
  "rootCauseFindings": [
    {
      "id": "RC-01",
      "layer": "ingestion | temporal_validation | ranking_diversity | snapshot_unification | writer_gate | cron_ops",
      "severity": "P0 | P1 | P2",
      "fileAndSymbol": "파일 경로 및 함수/상수명",
      "empiricalEvidenceFromDbPack": "02-live-db-sample-pack.json에서 확인한 구체적 증거(기사 ID, 수치, 분포 등)",
      "whyItCausesQualityDropKo": "원인 및 산출물 품질 저하 메커니즘"
    }
  ],
  "architectureUpgrades": [
    {
      "id": "UP-01",
      "priority": "P0 | P1 | P2",
      "titleKo": "개선안 제목",
      "targetFiles": ["수정·신설·삭제 대상 파일 목록"],
      "exactDesignSpecKo": "수식·알고리즘·API 엔드포인트·데이터 스키마·의사코드 수준의 구체적 설계",
      "expectedImpactKo": "기대 효과(권역 고유 스토리 비중, 시점 오류율 0%, 지연·비용 감축 등)",
      "regressionTestSpecKo": "검증할 결정론적 단위/통합 테스트 조건"
    }
  ],
  "legacyDeprecationPlan": {
    "safeToDeleteOrArchiveImmediately": ["즉시 아카이브/제거 가능한 구버전 파일"],
    "consolidateIntoUnifiedSnapshot": ["단일 스냅샷으로 합칠 중복 모듈 쌍"],
    "cronCleanupActions": ["vercel.json 크론 정리 조치"]
  }
}
\`\`\``;

function buildRolePrompt(params: {
  provider: "claude" | "chatgpt" | "gemini";
  roleTitle: string;
  primaryMandateBullets: string[];
}): string {
  return `# CREDEAL 시장동향 · 뉴스 수집/분석 · 뉴스레터 파이프라인 화이트박스 아키텍처 감사 의뢰

당신은 **${params.roleTitle}**입니다.
첨부된 두 파일은 현재 상용 운영 중인 한국 중소형 상업용 빌딩(30억~300억 원) 중개 플랫폼 **CREDEAL**의 실제 화이트박스 코드와 방금 운영 DB에서 추출한 무균 실물 데이터입니다.

1. \`01-pipeline-code-whitebox.md\` — 수집·스냅샷·랭킹·집필·게이트·크론 3계층 실제 TypeScript 코드 및 도메인 파일 인벤토리
2. \`02-live-db-sample-pack.json\` — 운영 Supabase \`external_news\` 최근 60건(오프토픽 차단 판정 포함), \`market_macro_series\` 최신 시리즈, \`external_transactions\` 통건물 25건, \`newsletter_master_ensembles\` 실물 4종

---

## 절대 불변 제약 (Domain Constitution v1.1)
- **합성·추정 폴백 영구 금지(\`syntheticFallbackAllowed: false\`)**: 기사가 부족하거나 거래가 0건일 때 가짜·과거·타 권역 숫자로 채우는 제안은 절대 금지합니다.
- **확정치 우선**: 실거래 기본 비교 창은 \`settled_30d\`(D-60~D-31 확정)이며 최근 30일은 \`잠정\` 시차 표기만 허용합니다.
- **가변 편성 & 무(無) 패딩**: 적격 뉴스가 1~2건뿐일 때 억지 비관련 카드를 채우지 않되, **진정한 권역 상업용 부동산 알파 소스(실거래·공시·인허가·경매·상권 변화)**의 수집·데이터 저널리즘 승격으로 콘텐츠 밀도를 높여야 합니다.
- **실고객 발송 잠금(\`MAGAZINE_SEND_ENABLED=false\`)** 유지.

---

## 귀하의 중점 감사 및 고도화 설계 과제
${params.primaryMandateBullets.map((b, idx) => `${idx + 1}. ${b}`).join("\n")}

공통 필수 검토 항목(3자 교차 합의용):
- **A. 수집 소스 확장 & 쿼리 정밀화**: 8대 권역(\`gbd, seongsu, mapo, cbd, ybd, songpa, bundang, seoul_all\`)에서 30억~300억 매수자·건물주에게 실제 돈이 되는 기사와 1차 공시/고시가 매일 안정적으로 쌓이게 할 구체적 수집 설계
- **B. 시점·거시 수치 교차검증(Temporal & Macro-SSOT Cross-Check)**: \`02-live-db-sample-pack.json\`에 실제 유입된 과거 시점/연도 누락 거시 기사(예: 기준금리 3.25% 기사 vs DB \`BOK_BASE_RATE\` 현행 값)를 수집·팩트팩 단계에서 결정론적으로 걸러내는 알고리즘
- **C. 권역 간 단작화(Monoculture) 해소 & 데이터 저널리즘 스토리 아톰**: 8개 권역이 똑같은 금리 기사 1~2개를 돌려쓰지 않도록 \`external_transactions\` 개별 주목 거래·권역 집계와 \`RONE_*\` 서브마켓 격차를 뉴스급 스토리 카드로 승격하는 구조 및 \`TopicRanker\` 다양성 수식
- **D. \`UnifiedRegionalMarketSnapshot\` ↔ \`FactPackV11\` 단일 스냅샷 통합 & \`src/domain/magazine/\` 레거시(\`v3~v10\`) 감산 로드맵**
- **E. \`vercel.json\` 크론 토폴로지 정리 및 비용·지연시간 최적화**

---

## 출력 형식 (반드시 아래 2가지를 모두 제출)
1. **심층 한국어 화이트박스 감사 & 아키텍처 고도화 설계서 (Markdown)**: 파일명·함수명·수식·데이터 스키마·의사코드를 명시해 개발팀이 즉시 구현 계획으로 전환할 수 있는 구체적 명세
2. **3자 합의 집계용 구조화 JSON 블록** (\`provider: "${params.provider}"\`):

${SHARED_JSON_SCHEMA_BLOCK}
`;
}

async function main(): Promise<void> {
  fs.mkdirSync(PROMPTS_DIR, { recursive: true });

  console.log("=== [1/3] Building Pipeline Code White-Box Bundle ===");
  const codeBundleMd = buildCodeWhiteboxMarkdown();
  assertSterileContent("01-pipeline-code-whitebox.md", codeBundleMd);
  const codeBundlePath = path.join(OUT_DIR, "01-pipeline-code-whitebox.md");
  fs.writeFileSync(codeBundlePath, codeBundleMd, "utf8");

  console.log("=== [2/3] Exporting Sterile Live DB Sample Pack ===");
  const dbEvidence = await buildLiveDbEvidencePack();
  const dbEvidenceJson = sanitizeText(JSON.stringify(dbEvidence, null, 2));
  assertSterileContent("02-live-db-sample-pack.json", dbEvidenceJson);
  const dbEvidencePath = path.join(OUT_DIR, "02-live-db-sample-pack.json");
  fs.writeFileSync(dbEvidencePath, dbEvidenceJson, "utf8");

  console.log("=== [3/3] Generating 3 Frontier LLM White-Box Audit Prompts ===");
  const claudePrompt = buildRolePrompt({
    provider: "claude",
    roleTitle: "수석 데이터 저널리즘 아키텍트 & 도메인 단일화(감산) 편집장 (Claude)",
    primaryMandateBullets: [
      "**데이터 저널리즘 스토리 아톰(Data-Journalism Story Atoms) 아키텍처**: 언론 기사가 적은 권역에서도 `external_transactions`(주목할 통건물 실거래·대지 평당가 분포)와 `RONE_*` 세부 상권 공실 격차(예: 홍대·합정 vs 망원역, 청담 vs 테헤란로), 공시/도시계획 심의를 결합해 억지 통계 낭독이 아닌 '경제지 1면급 스토리 카드'를 서버에서 결정론적으로 조립하는 `FactV11` 확장 스키마를 설계하십시오.",
      "**시장동향(`UnifiedRegionalMarketSnapshot`) ↔ 뉴스레터(`v11-live-batch` / `regional-anchor-facts`) 단일 데이터 파이프라인 통합**: 현재 이원화된 DB 로딩·집계를 하나의 단일 스냅샷 계층으로 합치고, 시장동향 서랍에서 중개인이 본 숫자와 뉴스레터 초안 숫자가 100% 일치하게 만드는 모듈 구조를 제시하십시오.",
      "**`src/domain/magazine/` 레거시(`v3`, `v9`, `v10` 등 40여 파일) 감산 로드맵**: 인벤토리 목록을 토대로 즉시 아카이브/제거 가능한 파일, 통합 대상 파일, 유지할 정본(`v11/` + `editorial/`)을 명확히 분류하십시오.",
      "**역순 집필 프롬프트(`whole-edition-prompt-v115.ts`) 및 `Gate G11` 고도화**: `02-live-db-sample-pack.json`의 `sampleVerifiedEnsembles4` 실물 문장을 비평하고, 독자(50~70대 빌딩 매수자·건물주) 체감 품질을 한 단계 더 끌어올릴 프롬프트·게이트 개선안을 제시하십시오.",
    ],
  });

  const chatgptPrompt = buildRolePrompt({
    provider: "chatgpt",
    roleTitle: "분산 수집·시계열 무결성 엔지니어 & 랭킹·크론 수식 감사관 (ChatGPT)",
    primaryMandateBullets: [
      "**시점·거시 수치 교차검증 게이트(Temporal & Macro-SSOT Cross-Check)**: `02-live-db-sample-pack.json`의 `recentExternalNews60`과 `latestMacroSeries`를 대조해, 과거 연도 기사의 재색인·RSS 날짜 오기재·요약문 연도 탈락(예: 과거 '11월 기준금리 3.25% 인상' 기사가 현행 `BOK_BASE_RATE`와 충돌한 채 최신 기사로 유입되는 현상)을 수집 단계와 `FactPackV11` 조립 단계에서 결정론적으로 차단하는 알고리즘·정규식·상태전이 규칙을 설계하십시오.",
      "**권역 간 단작화(Cross-Region Monoculture) 방지 `TopicRanker` & 블루프린트 수식 재설계**: 현재 `topic-ranker.ts`와 `selectCadenceBlueprintFacts`에서 동일 거시 기사가 8개 권역 전체의 리드 카드를 독점하는 수리적 원인을 부검하고, 권역 고유성 점수·전역 노출 상한(Global Exposure Cap)·채널/권역 다양성 제약식을 구체적 수식과 TypeScript 코드로 제안하십시오.",
      "**`vercel.json` 크론 토폴로지·멱등성·시간 예산(300s) 최적화**: `news-ingest`, `molit-tx-sync`, `macro-stats-sync`, `newsletter-ensemble-batch`와 구형 크론(`morning-briefing`, `weekly-magazine`, `pulse/generate`)의 실행 순서·충돌 위험·실패 복구(Dead-letter / Partial retry) 아키텍처를 재설계하십시오.",
      "**LLM 호출 비용·지연시간 최적화**: 현재 호당 ~40~90초·10k~24k 토큰이 소요되는 `writeWholeEditionV115` + 1-shot repair 구조에서 품질 저하 없이(헌법 §6 준수) 지연과 토큰을 줄일 구조적 개선안을 제시하십시오.",
    ],
  });

  const geminiPrompt = buildRolePrompt({
    provider: "gemini",
    roleTitle: "한국 상업용 부동산(30억~300억) 1차 공공·민간 데이터 파이프라인 & 검색식 전문가 (Gemini)",
    primaryMandateBullets: [
      "**한국 30억~300억 중소형 빌딩 1차 알파 데이터 소스 확장 설계**: 현재 `skipped_no_key` 상태인 `OpenDART`·`서울시 도시·건축공동위`의 즉시 활성화 및 무키(KOGL-1 RSS/HTML) 보완책은 물론, 한국 공공데이터포털(`data.go.kr`)·건축행정 세움터(건축인허가·착공·용도변경)·서울시/성남시 고시공고(지구단위계획·역세권 활성화)·온비드 공매/법원경매 통계 등 중소형 빌딩 매수자·건물주가 가장 목말라하는 합법적 1차 원천 API 파이프라인을 구체적 엔드포인트·필드 매핑과 함께 설계하십시오.",
      "**네이버 뉴스·빅카인즈·RSS 8대 권역 × 5대 채널 검색 쿼리 매트릭스 전면 개편**: `02-live-db-sample-pack.json`의 `eligibleByRegion7dInSample`(권역별 적격 기사 분포 불균형)과 `blockedInSampleByReason`을 분석하여, 가십·아파트·서민금융 노이즈는 원천 배제하고 각 권역(`강남·서초`, `성수·광진`, `마포·용산`, `도심 CBD`, `여의도·영등포`, `송파·강동`, `분당·판교`)의 실제 빌딩 매매·사옥 매입·임대차·개발 기사를 고밀도로 건져 올리는 정밀 검색식 세트를 작성하십시오.",
      "**기사 본문 팩트 추출(`article-fact-enricher` / `NEWS_SUMMARY_SYSTEM_PROMPT`) 정밀화**: 네이버 요약 스니펫의 정보 손실(거래 금액·대지 평당가·매수 주체·기준 연도 누락)을 보완하고 `FactTable` 8개 컬럼(`what/value_unit/denominator/event_date/place/sample/parties/cause`)의 채움률을 극대화할 추출 파이프라인을 제안하십시오.",
      "**시장동향 ↔ 뉴스레터 상호 시너지 극대화**: 수집된 1차 공시·심의·실거래 시그널을 시장동향 서랍(`TrendMarketSignal`)과 뉴스레터(`FactPackV11`) 양쪽에 손실 없이 동시 공급하는 이벤트 스키마를 제시하십시오.",
    ],
  });

  const promptFiles: ReadonlyArray<readonly [string, string]> = [
    ["01-claude-prompt.md", claudePrompt],
    ["02-chatgpt-prompt.md", chatgptPrompt],
    ["03-gemini-prompt.md", geminiPrompt],
  ];
  for (const [fname, content] of promptFiles) {
    assertSterileContent(fname, content);
    fs.writeFileSync(path.join(PROMPTS_DIR, fname), content, "utf8");
  }

  const codeSizeKb = Math.round(Buffer.byteLength(codeBundleMd, "utf8") / 1024);
  const dbSizeKb = Math.round(Buffer.byteLength(dbEvidenceJson, "utf8") / 1024);
  console.log(
    `WHITEBOX_KIT_READY: code=${codeSizeKb}KB dbSample=${dbSizeKb}KB prompts=3 sterility=PASS -> ${OUT_DIR}`,
  );
  process.exit(0);
}

main().catch((err) => {
  console.error("WHITEBOX_KIT_FAIL:", err);
  process.exit(1);
});
