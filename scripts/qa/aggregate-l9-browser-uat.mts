/**
 * L9(3^4) Orthogonal 9-Persona Frontier Browser UAT Result Aggregator & P-Score Ranker
 *
 * Usage:
 *   npm run qa:l9:aggregate
 *   npx tsx scripts/qa/aggregate-l9-browser-uat.mts --dir=.data/l9-browser-uat/reports
 */
import fs from 'node:fs';
import path from 'node:path';
import {
  aggregateL9ReportsWithPScore,
  validateL9AgentReport,
  type L9BrowserAgentReport,
} from '../../src/lib/qa/l9-orthogonal-browser-uat.ts';

function main() {
  const dirArg = process.argv.find((a) => a.startsWith('--dir='))?.split('=')[1];
  const reportsDir = path.resolve(process.cwd(), dirArg || '.data/l9-browser-uat/reports');
  const outDir = path.resolve(process.cwd(), '.data/l9-browser-uat');
  fs.mkdirSync(reportsDir, { recursive: true });
  fs.mkdirSync(outDir, { recursive: true });

  const files = fs
    .readdirSync(reportsDir)
    .filter((f) => f.toLowerCase().endsWith('.json'))
    .sort();

  if (files.length === 0) {
    console.log(`ℹ️ No JSON reports found in ${reportsDir}.`);
    console.log(`Save Claude/ChatGPT/Gemini JSON outputs as L9-P01.json .. L9-P09.json in ${reportsDir} and re-run.`);
    return;
  }

  const validReports: L9BrowserAgentReport[] = [];
  const validationFailures: Array<{ file: string; errors: string[] }> = [];

  for (const file of files) {
    const fullPath = path.join(reportsDir, file);
    try {
      const parsed = JSON.parse(fs.readFileSync(fullPath, 'utf8'));
      const check = validateL9AgentReport(parsed);
      if (!check.valid || !check.report) {
        validationFailures.push({ file, errors: check.errors });
      } else {
        validReports.push(check.report);
      }
    } catch (err: any) {
      validationFailures.push({ file, errors: [`JSON parse error: ${err?.message || String(err)}`] });
    }
  }

  if (validationFailures.length > 0) {
    console.error('❌ Schema validation errors:');
    for (const vf of validationFailures) {
      console.error(`  - ${vf.file}: ${vf.errors.join('; ')}`);
    }
    process.exitCode = 1;
  }

  const summary = aggregateL9ReportsWithPScore(validReports);
  const summaryJsonPath = path.join(outDir, 'l9-aggregated-summary.json');
  const summaryMdPath = path.join(outDir, 'l9-aggregated-summary.md');

  fs.writeFileSync(summaryJsonPath, JSON.stringify(summary, null, 2), 'utf8');

  const mdLines: string[] = [
    '# L9(3^4) 직교 9페르소나 × 3대 프론티어 브라우저 에이전트 실전 UAT 집계 리포트',
    '',
    `- **수집 리포트**: ${summary.reportCount}건 / 9건`,
    `- **6단계 완주율**: ${(summary.completed6StepRate * 100).toFixed(0)}% (중도 이탈 ${summary.abandonCount}건)`,
    `- **블라인드 누출 건수**: ${summary.blindLeakCount}건`,
    `- **비보상형 종합 평균 (5점 만점)**: **${summary.meanOverall5.toFixed(2)} / 5.00**`,
    `- **10인 실전 UAT 진입 판정**: **${summary.uat10GoNoGo}**`,
    '',
    '## 1. 5대 전문가 평가축 평균',
    '| 평가축 | 평균 (5.0) |',
    '|:---|---:|',
    `| U1 공간 항상성·시각 위계 | ${summary.axisMeans5.U1_spatialConstancyAndHierarchy.toFixed(2)} |`,
    `| U2 한국 현업 중개인 어휘·명료성 | ${summary.axisMeans5.U2_koreanBrokerLexiconAndClarity.toFixed(2)} |`,
    `| U3 블라인드 보안·데이터 정직성 | ${summary.axisMeans5.U3_blindSecurityAndDataHonesty.toFixed(2)} |`,
    `| U4 산출물 편집 심미성·격조 | ${summary.axisMeans5.U4_deliverableEditorialAesthetics.toFixed(2)} |`,
    `| U5 4-Door 순환 연속성·원클릭 복구 | ${summary.axisMeans5.U5_fourDoorContinuityAndRecovery.toFixed(2)} |`,
    '',
    '## 2. Taguchi L9 요인별 주효과(Main Effects)',
    `- **기기/시야(A)**: ${JSON.stringify(summary.taguchiMainEffects.byDevice)}`,
    `- **비정형 메모(B)**: ${JSON.stringify(summary.taguchiMainEffects.byMemo)}`,
    `- **매물 포스처(C)**: ${JSON.stringify(summary.taguchiMainEffects.byPosture)}`,
    `- **무관용 렌즈(D)**: ${JSON.stringify(summary.taguchiMainEffects.byVetoLens)}`,
    `- **브라우저 모델**: ${JSON.stringify(summary.taguchiMainEffects.byProvider)}`,
    '',
    '## 3. P-Score 우선순위 수정 백로그',
    '| 순위 | P-Score | 심각도 | 거버넌스 | 화면/경로 | 합의 모델 | 영향 페르소나 | 관측 인용(Span) | 권고 수정안 |',
    '|---:|---:|:---|:---|:---|:---|:---|:---|:---|',
  ];

  summary.rankedFindings.forEach((f, idx) => {
    mdLines.push(
      `| ${idx + 1} | **${f.pScore.toFixed(2)}** | ${f.severity} | ${f.governanceScope} | \`${f.surfaceOrUrl}\` | ${f.providersAgreeing.join(',')} | ${f.affectedPersonas.join(',')} | ${f.spanQuotes[0]?.replace(/\|/g, '\\|') || ''} | ${f.fixProposalKo.replace(/\|/g, '\\|')} |`,
    );
  });

  fs.writeFileSync(summaryMdPath, mdLines.join('\n'), 'utf8');
  console.log(`✅ Aggregated ${summary.reportCount} reports -> ${summaryMdPath}`);
  console.log(`   Overall=${summary.meanOverall5}/5.00 | Abandon=${summary.abandonCount} | BlindLeaks=${summary.blindLeakCount} | Verdict=${summary.uat10GoNoGo}`);
}

main();
