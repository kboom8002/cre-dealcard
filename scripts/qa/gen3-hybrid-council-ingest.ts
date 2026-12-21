/**
 * @file scripts/qa/gen3-hybrid-council-ingest.ts
 * @description Gen 3 MECE `1-A` Unified 5-Domain Consensus Ingestor (`npm run qa:gen3:ingest`).
 *
 * Merges:
 *   1) Automated OpenAI Frontier API Report for Domains ② · ③ · ⑤ (`.data/qa-council/gen3-hybrid-auto/GEN3_AUTO_AUDIT_REPORT.json`)
 *   2) External 3-Frontier Web-App Replies for Domains ① · ④ (`.data/qa-council/gen3-hybrid-inbox/{claude,chatgpt,gemini}.{json,md,txt}`)
 *
 * Enforces `CC-01` Builder Exclusion, `CC-02` Verbatim Span Grounding, `CC-03` Anti-Sycophancy Gate,
 * cross-family consensus P-Score boost (`1.35x`), and `CC-04` Auto-Patch vs Human Tier 1/2 separation.
 */

import * as fs from 'node:fs';
import * as path from 'node:path';
import {
  FRONTIER_PROVIDERS,
  evaluateAndGroundGen3Reply,
  type FrontierProvider,
  type Gen3GroundedFinding,
  type Gen3ModelDomainResponse,
  type Gen3RawFinding,
} from '../../src/lib/qa/frontier-council';

interface IngestArgs {
  builder: FrontierProvider | 'none';
  allowAutoOnly: boolean;
}

function parseArgs(argv: string[]): IngestArgs {
  let builder: FrontierProvider | 'none' = 'none';
  let allowAutoOnly = false;
  for (const a of argv) {
    if (a === '--allow-auto-only') allowAutoOnly = true;
    else if (a.startsWith('--builder=')) {
      const b = a.slice('--builder='.length).trim().toLowerCase();
      if (b === 'claude' || b === 'chatgpt' || b === 'gemini') builder = b;
    }
  }
  return { builder, allowAutoOnly };
}

function extractJsonObjectFromRawText(raw: string): Record<string, unknown> {
  const trimmed = raw.trim();
  const fenced = trimmed.match(/```(?:json)?\s*([\s\S]*?)```/i);
  const candidate = fenced ? fenced[1]!.trim() : trimmed;
  const firstBrace = candidate.indexOf('{');
  const lastBrace = candidate.lastIndexOf('}');
  if (firstBrace === -1 || lastBrace === -1 || lastBrace <= firstBrace) {
    throw new Error('Could not locate JSON object in reply file');
  }
  return JSON.parse(candidate.slice(firstBrace, lastBrace + 1)) as Record<string, unknown>;
}

function loadVisualInboxReplies(inboxDir: string): Partial<Record<FrontierProvider, string>> {
  const out: Partial<Record<FrontierProvider, string>> = {};
  const aliases: Record<FrontierProvider, string[]> = {
    claude: ['claude'],
    chatgpt: ['chatgpt', 'openai'],
    gemini: ['gemini'],
  };
  for (const prov of FRONTIER_PROVIDERS) {
    for (const stem of aliases[prov]) {
      let found = false;
      for (const ext of ['json', 'md', 'txt']) {
        const p = path.join(inboxDir, `${stem}.${ext}`);
        if (fs.existsSync(p) && fs.statSync(p).size > 10) {
          out[prov] = fs.readFileSync(p, 'utf8');
          found = true;
          break;
        }
      }
      if (found) break;
    }
  }
  return out;
}

async function main(): Promise<void> {
  const rootDir = process.cwd();
  const args = parseArgs(process.argv.slice(2));
  const councilDir = path.join(rootDir, '.data', 'qa-council');
  const autoReportPath = path.join(councilDir, 'gen3-hybrid-auto', 'GEN3_AUTO_AUDIT_REPORT.json');
  const packDir = path.join(councilDir, 'gen3-hybrid-pack');
  const inboxDir = path.join(councilDir, 'gen3-hybrid-inbox');

  const autoReport = fs.existsSync(autoReportPath)
    ? (JSON.parse(fs.readFileSync(autoReportPath, 'utf8')) as {
        evaluatedBuild: string;
        domainScores5: Record<string, number>;
        autoPatchQueue: Gen3GroundedFinding[];
        humanTier12Queue: Gen3GroundedFinding[];
      })
    : null;

  const bundlePath = path.join(packDir, 'gen3-visual-evidence-bundle.md');
  const manifestPath = path.join(packDir, 'pack-manifest.json');
  const visualCorpus = fs.existsSync(bundlePath) ? fs.readFileSync(bundlePath, 'utf8') : '';
  const manifest = fs.existsSync(manifestPath)
    ? (JSON.parse(fs.readFileSync(manifestPath, 'utf8')) as {
        packId: string;
        buildStamp: string;
        factIds: string[];
      })
    : { packId: 'gen3-unpacked', buildStamp: 'local', factIds: [] };

  const rawWebReplies = loadVisualInboxReplies(inboxDir);
  const loadedProviders = FRONTIER_PROVIDERS.filter((p) => Boolean(rawWebReplies[p]?.trim()));

  if (loadedProviders.length === 0 && !args.allowAutoOnly) {
    throw new Error(
      `[qa:gen3:ingest] No external web-app replies found in ${inboxDir}. Save claude.{md,json}, chatgpt.{md,json}, gemini.{md,json} (or pass --allow-auto-only).`,
    );
  }

  const visualFindings: Gen3GroundedFinding[] = [];
  const rejectedVisual: Array<{ provider: string; findingId: string; reason: string }> = [];
  const d1Scores: number[] = [];
  const d4Scores: number[] = [];

  for (const prov of loadedProviders) {
    const obj = extractJsonObjectFromRawText(rawWebReplies[prov]!);
    const domScores = (obj.domainScores5 as Record<string, number> | undefined) ?? {};
    const isAdvisoryBuilder = args.builder === prov;

    if (!isAdvisoryBuilder) {
      if (typeof domScores.D1_4SPACE_CONSTANCY === 'number') d1Scores.push(domScores.D1_4SPACE_CONSTANCY);
      if (typeof domScores.D4_OUTBOUND_MOBILE_INAPP === 'number') d4Scores.push(domScores.D4_OUTBOUND_MOBILE_INAPP);
    }

    const adaptedReply: Gen3ModelDomainResponse = {
      schemaVersion: 'cre-gen3-hybrid/1.0',
      domainId: 'D1_4SPACE_CONSTANCY',
      provider: prov,
      modelLabel: String(obj.modelLabel || prov),
      evaluatedBuild: String(obj.evaluatedBuild || manifest.buildStamp),
      domainScore5: Number(domScores.D1_4SPACE_CONSTANCY ?? 4.0),
      controlScores: obj.controlScores as Gen3ModelDomainResponse['controlScores'],
      executiveSummaryKo: String(obj.executiveSummaryKo || ''),
      findings: (Array.isArray(obj.findings) ? obj.findings : []) as Gen3RawFinding[],
    };

    const evalRes = evaluateAndGroundGen3Reply({
      reply: adaptedReply,
      corpusText: visualCorpus,
      registeredFactIds: new Set(manifest.factIds),
    });

    for (const f of evalRes.acceptedFindings) {
      visualFindings.push({
        ...f,
        provider: isAdvisoryBuilder ? `${prov}(builder_advisory)` : prov,
        pScore: isAdvisoryBuilder ? Number((f.pScore * 0.5).toFixed(2)) : f.pScore,
      });
    }
    for (const rej of evalRes.rejectedFindings) {
      rejectedVisual.push({
        provider: prov,
        findingId: rej.finding.findingId || 'unknown',
        reason: rej.reason,
      });
    }
  }

  // Cross-provider consensus boost (1.35x when >= 2 distinct providers flag same surfaceOrFile + domainId)
  const surfaceProviderMap = new Map<string, Set<string>>();
  for (const vf of visualFindings) {
    if (vf.provider.includes('builder_advisory')) continue;
    const key = `${vf.domainId}::${vf.surfaceOrFile}`;
    if (!surfaceProviderMap.has(key)) surfaceProviderMap.set(key, new Set());
    surfaceProviderMap.get(key)!.add(vf.provider);
  }
  for (const vf of visualFindings) {
    const key = `${vf.domainId}::${vf.surfaceOrFile}`;
    if ((surfaceProviderMap.get(key)?.size ?? 0) >= 2) {
      vf.pScore = Number((vf.pScore * 1.35).toFixed(2));
    }
  }

  const allFindings: Gen3GroundedFinding[] = [
    ...(autoReport?.autoPatchQueue ?? []),
    ...(autoReport?.humanTier12Queue ?? []),
    ...visualFindings,
  ].sort((a, b) => b.pScore - a.pScore);

  const unifiedAutoQueue = allFindings.filter((f) => f.governanceScope === 'auto_patchable');
  const unifiedHumanQueue = allFindings.filter((f) => f.governanceScope === 'human_tier1_2_decision');

  const mean = (arr: number[]) =>
    arr.length > 0 ? Number((arr.reduce((a, b) => a + b, 0) / arr.length).toFixed(2)) : null;

  const unifiedScores = {
    D1_4SPACE_CONSTANCY: mean(d1Scores),
    D2_KCRE_BYOD_RECOVERY: autoReport?.domainScores5?.D2_KCRE_BYOD_RECOVERY ?? null,
    D3_IM_CHART_KPI_PARITY: autoReport?.domainScores5?.D3_IM_CHART_KPI_PARITY ?? null,
    D4_OUTBOUND_MOBILE_INAPP: mean(d4Scores),
    D5_DEMO_UAT_GUIDE_DRIFT: autoReport?.domainScores5?.D5_DEMO_UAT_GUIDE_DRIFT ?? null,
  };

  const outJsonPath = path.join(councilDir, 'GEN3_HYBRID_UNIFIED_REPORT.json');
  const outMdPath = path.join(councilDir, 'GEN3_HYBRID_UNIFIED_REPORT.md');

  const unifiedObj = {
    schemaVersion: 'cre-gen3-unified-report/1.0',
    generatedAt: new Date().toISOString(),
    evaluatedBuild: manifest.buildStamp || autoReport?.evaluatedBuild || 'local',
    builderExcluded: args.builder,
    loadedWebProviders: loadedProviders,
    domainScores5: unifiedScores,
    totalFindings: allFindings.length,
    autoPatchQueue: unifiedAutoQueue,
    humanTier12Queue: unifiedHumanQueue,
    rejectedVisual,
  };

  fs.writeFileSync(outJsonPath, JSON.stringify(unifiedObj, null, 2), 'utf8');

  const md = [
    `# Gen 3 (1-A 하이브리드) 5대 영역 통합 공진화 리포트`,
    `- **평가 빌드**: \`${unifiedObj.evaluatedBuild}\` · **구현자 배제(CC-01)**: \`${args.builder}\``,
    `- **수신된 외부 웹앱 위원**: ${loadedProviders.length > 0 ? loadedProviders.map((p) => `\`${p}\``).join(', ') : '(미수신 — API ②·③·⑤ 단독 요약)'}`,
    `- **5대 MECE 영역 점수 (5.0 만점)**:`,
    `  - 영역 ① (4대 공간·항상성·시인성): \`${unifiedScores.D1_4SPACE_CONSTANCY ?? '웹앱 대기'}\``,
    `  - 영역 ② (K-CRE 전세·더티 BYOD·422 복구): \`${unifiedScores.D2_KCRE_BYOD_RECOVERY ?? '-'}\``,
    `  - 영역 ③ (IM 산출물 차트-수치 정합): \`${unifiedScores.D3_IM_CHART_KPI_PARITY ?? '-'}\``,
    `  - 영역 ④ (고객 수신 퍼널·모바일 인앱): \`${unifiedScores.D4_OUTBOUND_MOBILE_INAPP ?? '웹앱 대기'}\``,
    `  - 영역 ⑤ (15분 시연·10인 UAT 가이드 정합): \`${unifiedScores.D5_DEMO_UAT_GUIDE_DRIFT ?? '-'}\``,
    '',
    `## 1. 자동 패치 우선 큐 (\`auto_patchable\`: ${unifiedAutoQueue.length}건 · P-Score 순)`,
    ...unifiedAutoQueue.map(
      (f, i) =>
        `${i + 1}. **[P-Score ${f.pScore} · ${f.severity.toUpperCase()}]** \`[${f.domainId} / ${f.provider}]\` \`${f.surfaceOrFile}\` (${f.selectorOrAnchor}) — ${f.problemKo}\n   - 인용: \`${f.spanQuote}\`\n   - 처방: ${f.fixProposalKo}`,
    ),
    '',
    `## 2. 마스터/기획자 결정 대기 큐 (\`human_tier1_2_decision\` CC-04: ${unifiedHumanQueue.length}건)`,
    ...(unifiedHumanQueue.length === 0
      ? ['- 해당 없음']
      : unifiedHumanQueue.map(
          (f, i) =>
            `${i + 1}. **[P-Score ${f.pScore}]** \`[${f.domainId} / ${f.provider}]\` \`${f.surfaceOrFile}\` — ${f.problemKo}`,
        )),
  ].join('\n');

  fs.writeFileSync(outMdPath, md, 'utf8');

  console.log(`✅ [qa:gen3:ingest] Unified 5-Domain Report compiled!`);
  console.log(`   - Loaded Web Providers: ${loadedProviders.join(', ') || 'none (auto-only)'}`);
  console.log(`   - Auto-Patch Queue:     ${unifiedAutoQueue.length} items`);
  console.log(`   - Human CC-04 Queue:    ${unifiedHumanQueue.length} items`);
  console.log(`   - Report Saved:         ${outMdPath}`);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
