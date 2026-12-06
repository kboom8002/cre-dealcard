/**
 * @file src/lib/qa/frontier-council/prompt.ts
 * @description 3-Frontier Web-App Critic Prompt Builder (`buildCouncilCriticPrompt`).
 *   Generates self-consistent prompts embedding:
 *     - 3-file handoff contract (`contact-sheet-web.png`, `contact-sheet-artifacts.png`, `evidence-bundle.md`)
 *     - 70% CRE Defect Taxonomy + 30% Open-Ended Discovery (max 2)
 *     - Blind Anti-Sycophancy Controls (`Sample-K/L/M/P` without polarity spoilers)
 *     - Strict 3-way grounding (`CC-02`: anchor + spanQuote + `factId` for numeric claims)
 *     - Tuning-only persona IDs (`BRK-UX-06`, `BRK-UX-10` sealed holdouts never exposed)
 */

import { UX_PPGT_AXES } from '../broker-ux-ppgt-loop';
import { P_SCORE_SSOT } from '../p-score-ssot';
import { DEFAULT_COUNCIL_GROUNDING_CATALOG } from './catalog-default';
import { COUNCIL_BLIND_CONTROLS_V1 } from './controls';
import { CRE_PROVIDER_LENS_META } from './lens';
import {
  resolveCouncilWaveSpec,
  type CouncilWaveId,
} from './retrospective-60d';
import type { CouncilReplyV1 } from './types';
import {
  COUNCIL_HUNT_ORIGINS,
  COUNCIL_ROOT_CAUSES,
  COUNCIL_SEVERITIES,
  COUNCIL_SURFACE_KINDS,
  COUNCIL_TUNING_PERSONAS,
  type FrontierProvider,
} from './vocab';

export interface BuildCouncilPromptOptions {
  buildStamp?: string;
  packId?: string;
  bundleSummaryKo?: string;
  surfaceKeys?: readonly string[];
  wave?: CouncilWaveId | string | null;
}

export function buildCouncilCriticPrompt(
  provider: FrontierProvider,
  opts: BuildCouncilPromptOptions = {},
): string {
  const lens = CRE_PROVIDER_LENS_META[provider];
  const policy = P_SCORE_SSOT.frontierCouncil;
  const waveSpec = resolveCouncilWaveSpec(opts.wave);
  const surfaces =
    opts.surfaceKeys && opts.surfaceKeys.length > 0
      ? opts.surfaceKeys
      : waveSpec
        ? DEFAULT_COUNCIL_GROUNDING_CATALOG.filter((e) => {
            if (e.surfaceKind === 'web') {
              return waveSpec.webRoutes.some((r) => r === e.routePath || r === e.surfaceKey);
            }
            if (e.surfaceKind === 'im_slide') return waveSpec.surfaces.includes('im');
            if (e.surfaceKind === 'newsletter') return waveSpec.surfaces.includes('newsletter');
            return true;
          }).map((e) => e.surfaceKey)
        : DEFAULT_COUNCIL_GROUNDING_CATALOG.map((e) => e.surfaceKey);

  const blindControlsBlock = COUNCIL_BLIND_CONTROLS_V1.map(
    (c) =>
      `- **${c.sampleId}** (${c.surfaceSummaryKo}): ${c.observedEvidenceKo}`,
  ).join('\n');

  const sampleReply: CouncilReplyV1 = {
    schemaVersion: 'cre-council/1.0',
    provider,
    modelLabel: `${lens.displayName} Web Critic (CRE v2.0)`,
    evaluatedBuild: opts.buildStamp || 'cre-workspace-local',
    controlScores: {
      'Sample-K': 1.6,
      'Sample-L': 1.8,
      'Sample-M': 1.5,
      'Sample-P': 4.6,
    },
    findings: [lens.sampleFinding],
  };

  const waveSectionLines: string[] = waveSpec
    ? [
        '',
        `## [순차 점검 범위: ${waveSpec.shortLabelKo} — ${waveSpec.titleKo}]`,
        `### 최근 60일(223커밋) 기수선 기준선 (이미 결정론 게이트로 차단된 항목 — 중복 추측 지양)`,
        ...waveSpec.hardenedBaselineKo.map((item) => `- ${item}`),
        `### 이번 회차(${waveSpec.shortLabelKo}) 집중 타격 과녁`,
        ...waveSpec.waveFocusTargetsKo.map((item, idx) => `${idx + 1}. ${item}`),
      ]
    : [];

  const lines: string[] = [
    `# CRE DealCard 3대 프론티어 심층 교차 비평 요청 (v2.0) — ${lens.icon} ${lens.displayName}`,
    `- 전담 비평 렌즈: **${lens.lensTitleKo}** (${lens.focusSummaryKo})`,
    `- 대상 빌드: \`${opts.buildStamp || 'cre-workspace-local'}\`${opts.packId ? ` · Pack \`${opts.packId}\`` : ''}${waveSpec ? ` · 범위 \`${waveSpec.shortLabelKo}\`` : ''}`,
    `- 점검 대상 표면 (${surfaces.length}개): ${surfaces.map((s) => `\`${s}\``).join(', ')}`,
    `- 동봉 증거 3종: ${
      opts.bundleSummaryKo ||
      '`contact-sheet-web.png`(웹 모바일·데스크톱 밀착 인화지) + `contact-sheet-artifacts.png`(5대 포스처 IM 슬라이드·뉴스레터 밀착 인화지) + `evidence-bundle.md`(앵커·링크맵·인체공학 수치·사실표)'
    }`,
    ...waveSectionLines,
    '',
    `## [중점 수색 5대 타깃 — CRE 60일 기출 결함 족보 (70% 비중)]`,
    `추상적인 일반 디자인 감상평을 배제하고 아래 실제 사고 족보를 최우선 추적하세요.`,
    ...lens.huntTargetsKo.map((t, idx) => `${idx + 1}. ${t}`),
    `- **[오픈엔디드 적대적 탐색 (30% 비중 · \`huntOrigin: "open"\`)]**: 위 족보 밖의 신종 동선·계약·시각·산출물 결손을 최대 ${policy.openEndedMaxFindings}건까지 추가 보고할 수 있습니다.`,
    '',
    `## [반드시 지킬 규칙 (CC-02 ~ CC-03 · 위반 시 자동 기각/투표권 박탈)]`,
    `1. **3중 증거 접지 의무 (CC-02)**:`,
    `   - 모든 지적은 증거 번들에 실재하는 표면(\`routePath\` 또는 \`artifactRef\`), 실제 앵커(\`selectorOrAnchor\`: \`data-testid\` / 슬라이드 아키타입 코드 \`A01~A27\` / 뉴스레터 섹션 ID), 그리고 실제 화면·슬라이드 텍스트 조각(\`spanQuote\`: 원문 4자 이상 연속 일치 또는 핵심 어절 2개 이상 일치)을 모두 포함해야 합니다.`,
    `   - **수치 오류 지적(\`numericClaim\`)**: 수치 불일치를 주장할 때는 반드시 증거 번들 \`[사실표]\`에 등록된 \`factId\`와 화면 노출값(\`claimedValue\`)을 함께 제시하세요. 미등록 추측 수치는 결정론 게이트에서 즉시 환각 기각됩니다.`,
    `2. **블라인드 대조군 냉정 채점 (CC-03)**:`,
    `   - 아래 \`Sample-K\`, \`Sample-L\`, \`Sample-M\`, \`Sample-P\` 4개 샘플을 \`1.0\`(심각한 과락 결함) ~ \`5.0\`(상용 무결점) 척도로 냉정하게 채점하여 \`controlScores\`에 기입하세요. 결함 샘플에 후한 점수를 주는 아첨(Sycophancy) 응답은 해당 회차 투표권이 자동 박탈됩니다.`,
    blindControlsBlock,
    `3. **허용 코드값**:`,
    `   - \`surfaceKind\`: ${COUNCIL_SURFACE_KINDS.map((v) => `\`${v}\``).join(' | ')}`,
    `   - \`targetAxisId\`: ${UX_PPGT_AXES.map((v) => `\`${v}\``).join(' | ')}`,
    `   - \`rootCause\`: ${COUNCIL_ROOT_CAUSES.map((v) => `\`${v}\``).join(' | ')}`,
    `   - \`severity\`: ${COUNCIL_SEVERITIES.map((v) => `\`${v}\``).join(' | ')}`,
    `   - \`huntOrigin\`: ${COUNCIL_HUNT_ORIGINS.map((v) => `\`${v}\``).join(' | ')}`,
    `   - \`affectedPersonas\`: ${COUNCIL_TUNING_PERSONAS.map((v) => `\`${v}\``).join(', ')} 중 해당 페르소나 배열`,
    `4. **출력 형식**: 짧은 핵심 요약 후 아래 스키마와 동일한 \`\`\`json\`\`\` 코드블록 1개를 정확히 출력하세요.`,
    '',
    '```json',
    JSON.stringify(sampleReply, null, 2),
    '```',
  ];

  return lines.join('\n');
}
