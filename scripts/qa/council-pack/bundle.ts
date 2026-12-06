/**
 * @file scripts/qa/council-pack/bundle.ts
 * @description Synthesizes `evidence-bundle.md`, `grounding-catalog.json`, `prompt-{claude,chatgpt,gemini}.md`,
 *   and `pack-manifest.json` inside `.data/qa-council/latest-pack/`.
 */

import * as fs from 'node:fs';
import * as path from 'node:path';
import { P_SCORE_CONFIG_SHA256 } from '../../../src/lib/qa/p-score-ssot';
import {
  COUNCIL_BLIND_CONTROLS_V1,
  COUNCIL_WEIGHTS_SHA256,
  FRONTIER_PROVIDERS,
  buildCouncilCriticPrompt,
  resolveCouncilWaveSpec,
  type CouncilGroundTruthEntry,
  type CouncilWaveId,
} from '../../../src/lib/qa/frontier-council';

export interface PackManifestV1 {
  schemaVersion: 'cre-council-pack-manifest/1.0';
  packId: string;
  generatedAtIso: string;
  buildStamp: string;
  captureMode: 'live_isolated' | 'skip_capture';
  waveId?: CouncilWaveId | null;
  surfacesIncluded: string[];
  policySha256: string;
  weightsSha256: string;
  catalogEntryCount: number;
  webSheetWritten: boolean;
  artifactSheetWritten: boolean;
}

export function writeCouncilEvidenceBundleFiles(params: {
  packDir: string;
  packId: string;
  generatedAtIso: string;
  buildStamp: string;
  captureMode: 'live_isolated' | 'skip_capture';
  waveId?: CouncilWaveId | null;
  surfacesIncluded: string[];
  catalog: readonly CouncilGroundTruthEntry[];
  webSheetWritten: boolean;
  artifactSheetWritten: boolean;
}): { writtenFiles: Array<{ where: string; absPath: string; text: string }>; manifest: PackManifestV1 } {
  fs.mkdirSync(params.packDir, { recursive: true });

  const waveSpec = resolveCouncilWaveSpec(params.waveId);
  const bundleLines: string[] = [
    `# CRE DealCard 3대 프론티어 심층 증거 번들 (v2.0)`,
    '',
    `- Pack ID: \`${params.packId}\` · 생성 시각: \`${params.generatedAtIso}\``,
    `- 빌드 스탬프: \`${params.buildStamp}\` · 캡처 모드: \`${params.captureMode}\`${waveSpec ? ` · 순차 범위: \`${waveSpec.shortLabelKo}\`` : ''}`,
    `- 포함 표면군: \`${params.surfacesIncluded.join(', ')}\` (총 ${params.catalog.length}개 표면 엔트리)`,
    `- 안전 고지: 본 번들의 모든 매물·중개사·수신자 정보는 외부 반출 게이트(CC-05)를 통과한 100% 가상 데이터입니다.`,
    '',
    `## 1. 블라인드 반동조 평가 샘플 요약 (\`Sample-K/L/M/P\`)`,
    '',
    ...COUNCIL_BLIND_CONTROLS_V1.map(
      (c) => `- **${c.sampleId}** (${c.surfaceSummaryKo}): ${c.observedEvidenceKo}`,
    ),
    '',
    `## 2. 표면별 앵커 · 인체공학 · 사실표 · 본문 발췌`,
    '',
  ];

  for (const entry of params.catalog) {
    bundleLines.push(`### [${entry.surfaceKey}] (\`${entry.surfaceKind}\`)`);
    if (entry.knownAnchors.length > 0) {
      bundleLines.push(`- **알려진 앵커**: \`${entry.knownAnchors.slice(0, 24).join('`, `')}\``);
    }
    if (entry.ergonomics) {
      const e = entry.ergonomics;
      bundleLines.push(
        `- **인체공학 수치**: overflow=\`${e.overflowPx}px\`${e.postExpandOverflowPx !== undefined ? ` (펼침 후 ${e.postExpandOverflowPx}px)` : ''}, <44px단추=\`${e.sub44ButtonsCount}\`, <16px입력=\`${e.sub16PxInputs.length}\`, (0)건칩=\`${e.zeroCountChips.length}\``,
      );
    }
    if (entry.interactiveLinks && entry.interactiveLinks.length > 0) {
      const lkSummary = entry.interactiveLinks
        .slice(0, 14)
        .map((lk) => `[${lk.label} -> ${lk.hrefOrRole}]`)
        .join(', ');
      bundleLines.push(`- **인터랙티브 링크 맵**: ${lkSummary}`);
    }
    if (entry.facts && entry.facts.length > 0) {
      const factsLine = entry.facts
        .map((f) => `\`${f.factId}\`: ${f.labelKo}=${f.value}`)
        .join(' | ');
      bundleLines.push(`- **[사실표]**: ${factsLine}`);
    }
    bundleLines.push(`- **본문 발췌**: ${entry.visibleTextExcerpt.slice(0, 900)}`);
    bundleLines.push('');
  }

  const bundleMd = bundleLines.join('\n');
  const catalogJson = JSON.stringify(params.catalog, null, 2);

  const manifest: PackManifestV1 = {
    schemaVersion: 'cre-council-pack-manifest/1.0',
    packId: params.packId,
    generatedAtIso: params.generatedAtIso,
    buildStamp: params.buildStamp,
    captureMode: params.captureMode,
    waveId: waveSpec?.waveId ?? null,
    surfacesIncluded: params.surfacesIncluded,
    policySha256: P_SCORE_CONFIG_SHA256,
    weightsSha256: COUNCIL_WEIGHTS_SHA256,
    catalogEntryCount: params.catalog.length,
    webSheetWritten: params.webSheetWritten,
    artifactSheetWritten: params.artifactSheetWritten,
  };
  const manifestJson = JSON.stringify(manifest, null, 2);

  const surfaceKeys = params.catalog.map((c) => c.surfaceKey);
  const writtenFiles: Array<{ where: string; absPath: string; text: string }> = [];

  const writeTracked = (relName: string, content: string) => {
    const absPath = path.join(params.packDir, relName);
    fs.writeFileSync(absPath, content, 'utf8');
    writtenFiles.push({ where: relName, absPath, text: content });
  };

  writeTracked('evidence-bundle.md', bundleMd);
  writeTracked('grounding-catalog.json', catalogJson);
  writeTracked('pack-manifest.json', manifestJson);

  for (const prov of FRONTIER_PROVIDERS) {
    const promptMd = buildCouncilCriticPrompt(prov, {
      buildStamp: params.buildStamp,
      packId: params.packId,
      surfaceKeys,
      wave: waveSpec?.waveId ?? null,
    });
    writeTracked(`prompt-${prov}.md`, promptMd);
  }

  return { writtenFiles, manifest };
}
