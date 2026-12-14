/**
 * @file scripts/qa/council-pack/egress.ts
 * @description Final Fail-Loud Pack Egress Gate (`CC-05`).
 *   Scans all emitted bundle/catalog/prompt/manifest files against live source golden needles + PII regexes.
 *   On ANY hit: writes `EGRESS_AUDIT.md`, deletes prompts & evidence bundle immediately, and fails closed.
 */

import * as fs from 'node:fs';
import * as path from 'node:path';
import { auditEgressPack, type EgressHit } from '../../../src/lib/qa/frontier-council';
import { collectSourceGoldenNeedles } from '../council-fixtures/fictionalize-golden';

const PUBLIC_SUBWAY_STATION_RE = /^[가-힣0-9]{2,8}역$/;
const PUBLIC_SEOUL_NEWS_PLACES = new Set([
  '신사동',
  '신사·압구정권역',
  '잠원·신사권역',
  '잠원동',
  '서초동',
  '서초권역',
  '도산대로',
  '논현로',
  '테헤란로',
  '대현동',
  '이대권역',
  '이대점',
]);

export function runFinalPackEgressAudit(params: {
  rootDir: string;
  packDir: string;
  writtenFiles: ReadonlyArray<{ where: string; absPath: string; text: string }>;
  extraNeedles?: readonly string[];
  allowPublicSeoulNewsPlaces?: boolean;
}): { passed: boolean; hits: EgressHit[] } {
  const sourceNeedles = [
    ...collectSourceGoldenNeedles(params.rootDir).filter(
      (n) =>
        !PUBLIC_SUBWAY_STATION_RE.test(n) &&
        !(params.allowPublicSeoulNewsPlaces && PUBLIC_SEOUL_NEWS_PLACES.has(n)),
    ),
    ...(params.extraNeedles ?? []),
  ];

  const auditRes = auditEgressPack(
    params.writtenFiles.map((f) => ({ where: f.where, text: f.text })),
    { needles: sourceNeedles, allowDemoSeedUuids: true },
  );

  const auditReportPath = path.join(params.packDir, 'EGRESS_AUDIT.md');

  if (!auditRes.passed) {
    // Immediately quarantine/delete external handoff files so operator cannot accidentally upload leaked pack!
    for (const f of params.writtenFiles) {
      if (f.where.startsWith('prompt-') || f.where === 'evidence-bundle.md') {
        try {
          fs.rmSync(f.absPath, { force: true });
        } catch {
          // ignore
        }
      }
    }

    const reportMd = [
      `# ❌ EGRESS AUDIT FAILED (CC-05 External Upload Blocked)`,
      '',
      `- Total Violations: **${auditRes.hits.length}**`,
      `- Action Taken: \`prompt-*.md\` 및 \`evidence-bundle.md\` 즉시 자동 폐기 완료`,
      '',
      `| 파일 | 위반 유형 | 검출 샘플 |`,
      `|:---|:---|:---|`,
      ...auditRes.hits.slice(0, 50).map((h) => `| \`${h.where}\` | \`${h.kind}\` | \`${h.sample}\` |`),
    ].join('\n');

    fs.writeFileSync(auditReportPath, reportMd, 'utf8');
    return auditRes;
  }

  // Clean up any stale EGRESS_AUDIT.md from a prior failed run
  if (fs.existsSync(auditReportPath)) {
    fs.rmSync(auditReportPath, { force: true });
  }

  return auditRes;
}
