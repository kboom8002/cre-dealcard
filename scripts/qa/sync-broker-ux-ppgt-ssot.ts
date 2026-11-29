/**
 * @file scripts/qa/sync-broker-ux-ppgt-ssot.ts
 * @description Generates or verifies (`--check`) 3-way SSOT parity between:
 *   1. Code SSOT: `src/lib/qa/broker-ux-ppgt-loop.ts`
 *   2. JSON Schema & Catalog: `docs/qa/ppgt-broker-ux/persona-catalog.schema.json` & `persona-catalog.json`
 *   3. Markdown Profiles: `docs/qa/ppgt-broker-ux/PERSONA_PROFILES.md`
 */

import * as fs from 'node:fs';
import * as path from 'node:path';
import {
  BROKER_UX_DIMENSION_DEFS,
  BROKER_UX_PERSONAS,
  PROHIBITED_DIMENSION_PATTERN,
  UX_PPGT_AXES,
  validateBrokerUxPersonas,
} from '../../src/lib/qa/broker-ux-ppgt-loop';

const ROOT_DIR = process.cwd();
const OUT_DIR = path.join(ROOT_DIR, 'docs', 'qa', 'ppgt-broker-ux');

export function buildPersonaCatalogSchemaJson(): string {
  const schema = {
    $schema: 'https://json-schema.org/draft/2020-12/schema',
    $id: 'https://credeal.net/schemas/ppgt-broker-ux-persona-catalog.v1.json',
    title: 'CRE DealCard Broker & Recipient UI/UX Parametric Persona Catalog',
    type: 'object',
    additionalProperties: false,
    required: ['schemaVersion', 'calibrationStatus', 'axes', 'dimensionCatalog', 'personas'],
    properties: {
      schemaVersion: { const: '1.0.0' },
      calibrationStatus: { const: 'exploratory_sandbox' },
      prohibitedDimensionPattern: { type: 'string', const: PROHIBITED_DIMENSION_PATTERN.source },
      axes: {
        type: 'array',
        items: { enum: [...UX_PPGT_AXES] },
        minItems: 6,
        maxItems: 6,
      },
      dimensionCatalog: {
        type: 'array',
        minItems: 22,
        maxItems: 24,
        items: {
          type: 'object',
          required: ['dimensionId', 'category', 'labelKo', 'lowAnchorKo', 'highAnchorKo', 'mappedAxes'],
          properties: {
            dimensionId: { type: 'string' },
            category: { enum: ['general_consumer', 'cre_domain_extension'] },
            labelKo: { type: 'string' },
            lowAnchorKo: { type: 'string' },
            highAnchorKo: { type: 'string' },
            mappedAxes: { type: 'array', items: { enum: [...UX_PPGT_AXES] }, minItems: 1 },
          },
        },
      },
      personas: {
        type: 'array',
        minItems: 8,
        maxItems: 16,
        items: {
          type: 'object',
          required: [
            'id',
            'nameKo',
            'archetypeKo',
            'betaCohortGroup',
            'status',
            'populationShare',
            'populationShareMetadata',
            'gtmTier',
            'gtmWeight',
            'syntheticLabelRequired',
            'individualTargetingProhibited',
            'routingAxes',
            'viewportProfile',
            'targetRoute',
            'stableDimensions',
            'transientState',
            'attractors',
            'falsificationCriteriaKo',
          ],
          properties: {
            id: { type: 'string', pattern: '^BRK-UX-\\d{2}$' },
            status: { enum: ['draft', 'evidence_pending', 'provisional', 'survey_pending', 'calibrated'] },
            populationShare: { type: ['number', 'null'] },
            populationShareMetadata: { type: ['object', 'null'] },
            syntheticLabelRequired: { const: true },
            individualTargetingProhibited: { const: true },
          },
        },
      },
    },
  };
  return `${JSON.stringify(schema, null, 2)}\n`;
}

export function buildPersonaCatalogJson(): string {
  const payload = {
    schemaVersion: '1.0.0',
    calibrationStatus: 'exploratory_sandbox',
    prohibitedDimensionPattern: PROHIBITED_DIMENSION_PATTERN.source,
    axes: UX_PPGT_AXES,
    dimensionCatalog: BROKER_UX_DIMENSION_DEFS,
    personas: BROKER_UX_PERSONAS,
  };
  return `${JSON.stringify(payload, null, 2)}\n`;
}

export function buildPersonaProfilesMarkdown(): string {
  const lines: string[] = [];
  lines.push('# CRE DealCard — 중개인·수신자 UI/UX 파라메트릭 페르소나 카탈로그 (PPGT-Loop SSOT)');
  lines.push('');
  lines.push('> **상태**: `exploratory_sandbox` (`status: provisional`, `populationShare: null` — 소표본 인간 중개인 베타 보정 전)');
  lines.push('> **단일 진실 공급원(SSOT)**: `src/lib/qa/broker-ux-ppgt-loop.ts` ↔ `persona-catalog.json` ↔ 본 문서');
  lines.push('');
  lines.push('## 1. 10대 마이크로 타겟 코호트 요약 (`BRK-UX-01` ~ `BRK-UX-10`)');
  lines.push('');
  lines.push('| ID | 페르소나 | 베타 코호트 | 진입 채널 | 뷰포트 · 글씨크기 | GTM 가중치 |');
  lines.push('|:---|:---|:---|:---|:---|:---:|');
  for (const p of BROKER_UX_PERSONAS) {
    const vp = `${p.viewportProfile.width}×${p.viewportProfile.height} · ${p.viewportProfile.fontScale}${p.viewportProfile.isKakaoInApp ? ' (카톡 인앱)' : ''}`;
    lines.push(
      `| \`${p.id}\` | ${p.nameKo} | \`${p.betaCohortGroup}\` | \`${p.routingAxes.entryChannel}\` | ${vp} | ${p.gtmWeight.toFixed(1)} (\`${p.gtmTier}\`) |`,
    );
  }
  lines.push('');
  lines.push('## 2. 23개 행동·도메인 차원 정의 (일반 18 + CRE 도메인 5)');
  lines.push('');
  lines.push('| 차원 ID | 구분 | 한국어 정의 | 낮은 앵커 (`0.0`) | 높은 앵커 (`1.0`) | 매핑 축 |');
  lines.push('|:---|:---|:---|:---|:---|:---|');
  for (const d of BROKER_UX_DIMENSION_DEFS) {
    lines.push(
      `| \`${d.dimensionId}\` | \`${d.category}\` | ${d.labelKo} | ${d.lowAnchorKo} | ${d.highAnchorKo} | ${d.mappedAxes.map((a) => `\`${a}\``).join(', ')} |`,
    );
  }
  lines.push('');
  lines.push('## 3. 페르소나별 상세 프로파일 및 7단계 패턴 어트랙터');
  lines.push('');

  for (const p of BROKER_UX_PERSONAS) {
    lines.push(`### ${p.id}: ${p.nameKo}`);
    lines.push(`- **아키타입**: ${p.archetypeKo}`);
    lines.push(`- **대상 경로**: \`${p.targetRoute}\``);
    lines.push(
      `- **라우팅 5축**: 문해력=\`${p.routingAxes.literacyDistance}\`, 채널=\`${p.routingAxes.entryChannel}\`, 모드=\`${p.routingAxes.mode}\`, 도메인=\`${p.routingAxes.domainScope}\`, 기기역할=\`${p.routingAxes.roleAndDevice}\``,
    );
    lines.push(
      `- **일시 상태(Transient)**: 관계=\`${p.transientState.relationshipState}\` / 제약="${p.transientState.taskConstraints}" / 노출=\`${p.transientState.exposureState}\``,
    );
    const observed = p.stableDimensions.filter((d) => d.estimate !== null);
    const missing = p.stableDimensions.filter((d) => d.estimate === null);
    lines.push(
      `- **관측 차원 (${observed.length}개)**: ${observed.map((d) => `\`${d.dimensionId}\`=${d.estimate?.toFixed(2)}`).join(', ')}`,
    );
    lines.push(
      `- **미관측·비적용 차원 (${missing.length}개, TC23 ` + '`0.5` 대입 금지)**: ' +
        missing.map((d) => `\`${d.dimensionId}\`(\`${d.missingReason}\`)`).join(', '),
    );
    for (const att of p.attractors) {
      lines.push(`- **${att.kind === 'core' ? '핵심(Core)' : '이탈경계(Boundary)'} 어트랙터 (\`${att.id}\`)**: ${att.titleKo}`);
      att.steps.forEach((step, idx) => {
        lines.push(`  ${idx + 1}. ${step}`);
      });
    }
    lines.push(`- **반증 조건(Falsification)**: ${p.falsificationCriteriaKo}`);
    lines.push('');
  }

  return `${lines.join('\n')}\n`;
}

function main(): void {
  const checkOnly = process.argv.includes('--check');
  const inv = validateBrokerUxPersonas();
  if (!inv.valid) {
    console.error('[PPGT-SSOT] Invariant check failed:\n' + inv.violations.join('\n'));
    process.exit(1);
  }

  const schemaPath = path.join(OUT_DIR, 'persona-catalog.schema.json');
  const catalogPath = path.join(OUT_DIR, 'persona-catalog.json');
  const mdPath = path.join(OUT_DIR, 'PERSONA_PROFILES.md');

  const expectedSchema = buildPersonaCatalogSchemaJson();
  const expectedCatalog = buildPersonaCatalogJson();
  const expectedMd = buildPersonaProfilesMarkdown();

  if (checkOnly) {
    const diffs: string[] = [];
    if (!fs.existsSync(schemaPath) || fs.readFileSync(schemaPath, 'utf8') !== expectedSchema) {
      diffs.push('persona-catalog.schema.json out of sync');
    }
    if (!fs.existsSync(catalogPath) || fs.readFileSync(catalogPath, 'utf8') !== expectedCatalog) {
      diffs.push('persona-catalog.json out of sync');
    }
    if (!fs.existsSync(mdPath) || fs.readFileSync(mdPath, 'utf8') !== expectedMd) {
      diffs.push('PERSONA_PROFILES.md out of sync');
    }
    if (diffs.length > 0) {
      console.error('[PPGT-SSOT] Drift detected:\n' + diffs.join('\n'));
      process.exit(1);
    }
    console.log('[PPGT-SSOT] 3-way SSOT parity verified (10 personas, 23 dimensions).');
    return;
  }

  fs.mkdirSync(OUT_DIR, { recursive: true });
  fs.writeFileSync(schemaPath, expectedSchema, 'utf8');
  fs.writeFileSync(catalogPath, expectedCatalog, 'utf8');
  fs.writeFileSync(mdPath, expectedMd, 'utf8');
  console.log(`[PPGT-SSOT] Wrote synced SSOT artifacts to ${OUT_DIR}`);
}

const isDirectRun =
  process.argv[1] &&
  path.resolve(process.argv[1]).toLowerCase() ===
    path.resolve(ROOT_DIR, 'scripts/qa/sync-broker-ux-ppgt-ssot.ts').toLowerCase();

if (isDirectRun) {
  main();
}
