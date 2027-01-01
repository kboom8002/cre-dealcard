/**
 * @file scripts/qa/export-c1-whitebox-and-copy-advisory-kit.mts
 * @description Cycle 1 (T1 블라인드 딜카드 · T2 지번 전체 공개 IM, 헌법 v1.2) 근본 고도화를 위한
 *              Claude · ChatGPT 화이트박스 아키텍처 기술 자문 + 한국 CRE 실무 카피 리서치·레퍼런스 수집 통합 키트 생성기.
 *
 * 실행:
 *   npm run qa:c1:whitebox-advisory-kit
 *
 * 출력 (.data/c1-whitebox-advisory/ — CC-05 외부 반출 무균 감사 100% 통과본만 기록, git 비스테이징):
 *   - 01-c1-pipeline-whitebox-and-rca.md           (헌법 v1.2 + R1~R5 P0/P1 재발 근본원인 해부 + T1/T2 15개 핵심 모듈 실제 코드)
 *   - 02-c1-seeds-and-copy-baseline.json           (무균 50억~500억 MECE 시드 12건 + 현행 결정론 베이스라인 출력 + 조사 과제 스키마)
 *   - ready-prompts/01-claude-advisory-prompt.md   (Claude용: 단일 원장·Allowlist 아키텍처 재설계 + 웹검색 한국 CRE 딜카드/IM 카피 조사·모범쌍)
 *   - ready-prompts/02-chatgpt-advisory-prompt.md  (ChatGPT용: 파서·산술·불변식 포렌식 검증기 설계 + 웹검색 기관급 IM 표기 표준·Pre-Publish Linter)
 *   - README.md                                    (1분 첨부·복붙 실행 안내)
 *   - CREDEAL-C1-Whitebox-Copy-Advisory-Kit.zip    (Claude · ChatGPT 동시 첨부용 무균 압축본)
 */

import * as fs from 'node:fs';
import * as path from 'node:path';
import { execFileSync } from 'node:child_process';
import {
  extractMemoStructuredFacts,
  parseMemoIntoCard4,
} from '@/lib/deal-card/memo-pairing';
import {
  DEALCARD_FORBIDDEN_EGRESS_NEEDLES,
  DEFAULT_DEALCARD_RUBRIC_5AXES,
  STERILE_DEALCARD_SEEDS_12,
  evaluateDealCardWithRubric,
  formatVerifiedPublicFactsContext,
  verifyDealCardCouncilSterility,
} from '@/lib/qa/dealcard-ref-council';

(process.env as Record<string, string | undefined>).NODE_ENV ??= 'test';
process.env.NEXT_PUBLIC_SUPABASE_URL ??= 'https://offline-c1-advisory.supabase.co';
process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY ??= 'offline-c1-advisory-anon-key';
process.env.SUPABASE_SERVICE_ROLE_KEY ??= 'offline-c1-advisory-service-role-key';

const ROOT = process.cwd();
const OUT_DIR = path.join(ROOT, '.data', 'c1-whitebox-advisory');
const PROMPTS_DIR = path.join(OUT_DIR, 'ready-prompts');
const RESPONSES_DIR = path.join(OUT_DIR, 'responses');

function sterilizeTextForExternalEgress(raw: string): string {
  let out = String(raw ?? '');

  for (const needle of DEALCARD_FORBIDDEN_EGRESS_NEEDLES) {
    if (!needle) continue;
    out = out.split(needle).join('[가명건물]');
  }

  out = out
    .replace(/\bsk-[A-Za-z0-9_-]{16,}\b/g, '[REDACTED_API_KEY]')
    .replace(/\bAIza[0-9A-Za-z_-]{20,}\b/g, '[REDACTED_GCP_KEY]')
    .replace(/\beyJ[A-Za-z0-9_-]{20,}\.[A-Za-z0-9_-]{20,}\.[A-Za-z0-9_-]{10,}\b/g, '[REDACTED_JWT]')
    .replace(/\bsbp_[A-Za-z0-9]{16,}\b/g, '[REDACTED_SB_TOKEN]')
    .replace(/[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/g, '[REDACTED_EMAIL]')
    .replace(/\b01[016789][-\s]?\d{3,4}[-\s]?\d{4}\b/g, '[REDACTED_MOBILE]')
    .replace(/\b0(?:2|[3-6][1-5])[-\s]?\d{3,4}[-\s]?\d{4}\b/g, '[REDACTED_TEL]')
    .replace(/\b\d{5}-20\d{2}-\d{5}\b/g, '[REDACTED_REGNO]')
    .replace(/\b\d{19}\b/g, '[REDACTED_PNU]')
    .replace(
      /\b[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\b/gi,
      'f1111111-1111-4111-8111-111111111111',
    )
    .replace(/\b3[3-8]\.\d{4,}\b/g, '37.500')
    .replace(/\b12[4-9]\.\d{4,}\b/g, '127.000')
    .replace(
      /([가-힣0-9]{1,12}(?:동|[1-9]가|(?<!끝자|앞자|뒷자)리)\s+)(?:산\s*)?[1-9]\d{0,3}(?:-[1-9]\d{0,3})?(?:\s*번지)?(?![\d.,·~×x*-]|\s*(?:층|호|호실|단계|억|만|원|%|년|월|일(?!대)|건|실|대|평|㎡|km|cm|mm|m|분|초|배|점|세|인|회|개|곳|개소|단지|필지|블록|세대|가구|채|명|줄|장|자|번))/g,
      '$1일대',
    )
    .replace(
      /(?:^|(?<=[\s(·,/'"`]))([가-힣0-9]{1,14}(?:대로|로|길)\s+)\d+(?:-\d+)?(?![\d.,·~×x*-]|\s*(?:길|번길|일대|인근|권역|단계|조|천|백|십|억|만|원|%|년|월|일(?!대)|주|시간|분|초|건|실|대|평|㎡|km|cm|mm|m|배|점|회|개|명|번|자|줄|장|호선|층|F))/g,
      '$1인근',
    )
    .replace(/(?<![0-9A-Za-z-])\b[1-9]\d{1,3}-[1-9]\d{0,3}\b(?![0-9A-Za-z-])/g, 'OO-OO');

  return out;
}

function readSterileCodeSlice(relPath: string, startLine = 1, maxLines = 220): string {
  const abs = path.join(ROOT, relPath);
  if (!fs.existsSync(abs)) return `// [MISSING] ${relPath}`;
  const lines = fs.readFileSync(abs, 'utf8').split(/\r?\n/);
  const slice = lines.slice(startLine - 1, startLine - 1 + maxLines);
  const endLine = startLine - 1 + slice.length;
  const note =
    lines.length > endLine
      ? `\n// ... [truncated: showing lines ${startLine} to ${endLine} of ${lines.length} total lines]`
      : `\n// [total lines: ${lines.length}]`;
  return sterilizeTextForExternalEgress(slice.join('\n') + note);
}

function countLines(relPath: string): number {
  const abs = path.join(ROOT, relPath);
  if (!fs.existsSync(abs)) return 0;
  return fs.readFileSync(abs, 'utf8').split(/\r?\n/).length;
}

function buildWhiteboxAndRcaMarkdown(): string {
  const locInventory = [
    'src/lib/deal-card/memo-pairing.ts',
    'src/lib/deal-card/blind-guard.ts',
    'src/lib/deal-card/memo-redaction-chips.ts',
    'src/lib/deal-card/private-entity-extractor.ts',
    'src/lib/deal-card/llm-memo-facts-extractor.ts',
    'src/lib/deal-card/llm-memo-facts-reconciler.ts',
    'src/lib/deal-card/publish-content-gate.ts',
    'src/lib/deal-card/surface-projector.ts',
    'src/ai/prompts/broker-deal-card.ts',
    'src/app/api/broker/deal-card/ai-copy/route.ts',
    'src/lib/im-lite/llm-im-memo-extractor.ts',
    'src/app/api/broker/workspace/im/from-dealcard/route.ts',
    'src/lib/rent-roll/memo-rent-roll-parser.ts',
    'src/domain/building/mobile-im/im-points-generator.ts',
    'src/domain/building/mobile-im/workspace-ai-enhancer.ts',
    'src/domain/building/mobile-im/highlight-number-parity.ts',
    'src/domain/building/mobile-im/im-snapshot-projector.ts',
    'src/app/(broker)/broker/w/im/page.tsx',
    'src/app/(broker)/broker/w/im/_components/ImEditorPanels.tsx',
    'src/app/(public)/im-lite/[buildingId]/mobile-im-viewer.tsx',
  ].map((rel) => `- \`${rel}\`: **${countLines(rel).toLocaleString('ko-KR')} lines**`);

  const codeSections: Array<{
    title: string;
    relPath: string;
    startLine: number;
    maxLines: number;
    lang?: string;
  }> = [
    {
      title: '0. 도메인 헌법 v1.2 (.agents/rules/00-domain-constitution.md) — IM 비공개 전면 배제 & 단일 상세 공개 확정본',
      relPath: '.agents/rules/00-domain-constitution.md',
      startLine: 1,
      maxLines: 90,
      lang: 'markdown',
    },
    {
      title: '1. 한국 중소형 빌딩 편집 표준 (.agents/rules/20-korean-cre-editorial-ssot.md)',
      relPath: '.agents/rules/20-korean-cre-editorial-ssot.md',
      startLine: 1,
      maxLines: 50,
      lang: 'markdown',
    },
    {
      title: '2. T1 딜카드 LLM Strict JSON 메모 추출기 (src/lib/deal-card/llm-memo-facts-extractor.ts)',
      relPath: 'src/lib/deal-card/llm-memo-facts-extractor.ts',
      startLine: 1,
      maxLines: 220,
    },
    {
      title: '3. T1 딜카드 LLM 추출 ↔ 결정론 정합기 (src/lib/deal-card/llm-memo-facts-reconciler.ts)',
      relPath: 'src/lib/deal-card/llm-memo-facts-reconciler.ts',
      startLine: 1,
      maxLines: 220,
    },
    {
      title: '4. T1 비공개 고유명사 추출기 (src/lib/deal-card/private-entity-extractor.ts)',
      relPath: 'src/lib/deal-card/private-entity-extractor.ts',
      startLine: 1,
      maxLines: 220,
    },
    {
      title: '5. T1 블라인드 가드 & 면적/금액 누출 탐지기 (src/lib/deal-card/blind-guard.ts)',
      relPath: 'src/lib/deal-card/blind-guard.ts',
      startLine: 1,
      maxLines: 230,
    },
    {
      title: '6. T1 메모 제약 조건 강제 반영기 (src/lib/deal-card/memo-pairing.ts — ensureMemoLeaseConstraintsInPoints)',
      relPath: 'src/lib/deal-card/memo-pairing.ts',
      startLine: 2965,
      maxLines: 255,
    },
    {
      title: '7. T1 AI 카피 생성 API 오케스트레이터 (src/app/api/broker/deal-card/ai-copy/route.ts)',
      relPath: 'src/app/api/broker/deal-card/ai-copy/route.ts',
      startLine: 1,
      maxLines: 230,
    },
    {
      title: '8. T1 딜카드 시스템 프롬프트 핵심부 (src/ai/prompts/broker-deal-card.ts)',
      relPath: 'src/ai/prompts/broker-deal-card.ts',
      startLine: 350,
      maxLines: 230,
    },
    {
      title: '9. T2 IM LLM Strict JSON 메모 추출기 & 정규식 교차검증 (src/lib/im-lite/llm-im-memo-extractor.ts)',
      relPath: 'src/lib/im-lite/llm-im-memo-extractor.ts',
      startLine: 1,
      maxLines: 250,
    },
    {
      title: '10. T2 딜카드 → IM 전환 라우트 (src/app/api/broker/workspace/im/from-dealcard/route.ts)',
      relPath: 'src/app/api/broker/workspace/im/from-dealcard/route.ts',
      startLine: 1,
      maxLines: 250,
    },
    {
      title: '11. T2 층별 임대차 정규식 파서 (src/lib/rent-roll/memo-rent-roll-parser.ts)',
      relPath: 'src/lib/rent-roll/memo-rent-roll-parser.ts',
      startLine: 1,
      maxLines: 220,
    },
    {
      title: '12. T2 IM 핵심 투자 포인트 3선 생성기 (src/domain/building/mobile-im/im-points-generator.ts)',
      relPath: 'src/domain/building/mobile-im/im-points-generator.ts',
      startLine: 1,
      maxLines: 230,
    },
    {
      title: '13. T2 하이라이트 수치 정합 & Stale 무효화기 (src/domain/building/mobile-im/highlight-number-parity.ts)',
      relPath: 'src/domain/building/mobile-im/highlight-number-parity.ts',
      startLine: 1,
      maxLines: 210,
    },
    {
      title: '14. T2 단일 IM 표시 스냅샷 투영기 (src/domain/building/mobile-im/im-snapshot-projector.ts)',
      relPath: 'src/domain/building/mobile-im/im-snapshot-projector.ts',
      startLine: 120,
      maxLines: 230,
    },
  ];

  const header = sterilizeTextForExternalEgress(`# CREDEAL Cycle 1 (T1 블라인드 딜카드 · T2 상세 공개 IM) 화이트박스 아키텍처 & R1~R5 결함 해부서

> **도메인 헌법 v1.2 핵심 변경 확정 (2027-01-01 대표 승인)**:
> 1. **T1 딜카드(\`/dc/[id]\` · 카톡 OG)** = 불특정·1차 매수자용 티저이므로 **항상 100% 블라인드**(지번·도로명 번지·고유 건물명·소유주 연락처·임차 상호·정밀 매매가·정밀 면적 비공개, 동 단위 + 면적/금액 밴드만 표기).
> 2. **T2 제안서 IM(\`/im-lite/[buildingId]?token=…\` · \`/s/[code]\` · Basic IM Studio · PPTX · Vector PDF)** = 담당 중개인이 승인한 검토 고객 전용 투자설명서이므로 **항상 지번 전체·상세 공개 단일 모드**로 고정되었다. **기존에 T2 P0/P1의 절반 이상을 유발하던 \`동까지만 비공개\` IM 설정 UI와 비공개 IM 렌더링 모드는 파이프라인/UX에서 전면 배제되었다.** (단, 매도인 직거래 방지를 위한 소유주 직통 연락처 \`hideOwnerContact: true\` 및 중개인 내부 비공개 메모 \`private_memo\` 차단만 상시 유지한다.)

---

## A. 왜 R1 → R5 블랙박스 감사 라운드에서 P0/P1이 박멸되지 않고 재발·증가했는가? (4대 구조적 원인)

1. **원인 1 — 불필요했던 '비공개 IM' 이중 우주(현재 헌법 v1.2로 제거 완료)**:
   - 기존에는 상세 투자설명서인 IM에까지 '동까지만 비공개' 모드를 두어 \`5개 출력면 × 2개 공개모드 × 3개 매물유형 = 30개 조합\`에서 이중 마스킹(\`약 비공개대\`), 상호 잔존, PPTX 반출 18건 오탐 차단, SSR Flight JSON 정밀치 역산 누출이 매 라운드 두더지 잡기처럼 교차 발생했다. 이제 IM은 **단일 상세 공개 모드**이므로 이 축의 복잡도는 영구 소거되었다.
2. **원인 2 — 비정형 한국어 메모 파싱의 'LLM Strict JSON ↔ 3,200줄 정규식(\`memo-pairing.ts\`)' 이중 진실 충돌**:
   - 자유 형식 중개 메모에서 LLM 추출기를 1차로 승격한 직후(R5), LLM의 단위 착오(\`128억 → 128,000만원 = 12.8억\` 10배 축소)와 요약행 중복 추출(\`1~3층 개별 행\` + \`전층 합계\` 행 동시 생성 → 월세·수익률 2배 뻥튀기 및 \`50F\` 층수 오탐)이라는 신규 전환 결함이 발생했다.
   - 또한 \`보증금 총 8억 3,500만(1층 보 2억, 7층 전세 4억 포함)\`, \`4층 공실로 부분 공실 상태\` vs \`4층 절반 공실\`, \`2층 매년 2개월 렌트프리\` vs \`올해 2월 말까지 일회성 렌트프리\`처럼 한국어 중개 메모 특유의 **전체 요약 vs 층별 내역·범위 한정어·반복 주기**가 단일 스키마(Canonical Ledger)로 정규화되지 않고 여러 후처리 함수에서 문자열 치환으로 덧칠되고 있다.
3. **원인 3 — T1 딜카드 블라인드 방화벽의 '블랙리스트 정규식' 구조 한계**:
   - 자유 텍스트를 먼저 생성한 뒤 블랙리스트 정규식으로 고유명사·단일 숫자를 지우는 구조 때문에, 매 라운드 새로운 한국어 조사·접두·접미 변형(\`홍연분식이\`, \`소리울합주실에서\`, \`별잎공방과는\`, \`모래빛제과는\`, \`㈜누리온텍이\`, \`브랜드사옥 모노그라운드\`, \`금화장여관\`, \`연무장길 인근\`, \`연남동 98평\`, \`성수동 2010년대 → 인근년대\`)에서 미탐(누출 P0) 또는 오탐(비문 P1)이 반복되었다.
   - **자문 핵심 질문**: 자유 생성 후 블랙리스트 마스킹 대신, **검증된 비식별 구조화 슬롯(Allowlist Fact Slots: 동명, 용도지역, 면적 밴드, 가격/보증금/월세 밴드, 업종 카테고리, 공실/전세/RF/명도 제약 Enum)**만을 입력받아 문장을 조립·검증하는 **Allowlist-First 합성 아키텍처**로 어떻게 전환할 것인가?
4. **원인 4 — T2 IM 5면(편집기 · 미리보기 · Web IM · Studio · PPTX/PDF) 간 서술문 숫자 박제(Baked-in Numbers) 및 파생 산식 분산**:
   - 딜카드→IM 전환 직후 생성된 AI 투자 포인트 문장에 구버전 숫자(\`월 임대료 0원 · 산출 대기\`)가 문자열로 박제되어, 이후 임대차 표를 수정해도 서술문과 수지표가 불일치(P0)하거나, \`월 임대료 합계\`를 \`연간 임대수입\` 칸에 대입(0.19% P0), 미확인 호실(B1)을 공실률 분모에 혼입(\`5/6\` vs \`6/7\`)하는 결함이 발생했다.

---

## B. 핵심 파이프라인 모듈 규모 (LOC 인벤토리)

${locInventory.join('\n')}

---

## C. 실제 핵심 파이프라인 화이트박스 코드 슬라이스 (무균 처리본)
`);

  const renderedBlocks = codeSections.map((sec) => {
    const lang = sec.lang ?? 'typescript';
    const body = readSterileCodeSlice(sec.relPath, sec.startLine, sec.maxLines);
    return `### ${sec.title}\n파일: \`${sec.relPath}\`\n\n\`\`\`${lang}\n${body}\n\`\`\`\n`;
  });

  return `${header}\n${renderedBlocks.join('\n')}`;
}

async function main() {
  const {
    DEFAULT_IM_COPY_RUBRIC_5AXES,
    STERILE_IM_SEEDS_15,
    buildSeedDeterministicBaseline,
    verifyImCopyCouncilSterility,
  } = await import('@/lib/qa/im-copy-ref-council');

  fs.mkdirSync(OUT_DIR, { recursive: true });
  fs.mkdirSync(PROMPTS_DIR, { recursive: true });
  fs.mkdirSync(RESPONSES_DIR, { recursive: true });

  const dealcardSeedsWithBaseline = STERILE_DEALCARD_SEEDS_12.map((seed) => {
    const parsedCard = parseMemoIntoCard4(seed.sterileBrokerMemo, seed.posture);
    const structuredFacts = extractMemoStructuredFacts(seed.sterileBrokerMemo, parsedCard.area);
    const publicFactsContext = formatVerifiedPublicFactsContext(seed.verifiedPublicFacts);
    const factContext = [
      seed.regionBlind,
      seed.useLabel,
      seed.areaBand,
      seed.priceBand,
      seed.sterileBrokerMemo,
      publicFactsContext,
    ].join(' ');
    const rubricScorecard = evaluateDealCardWithRubric({
      headline: parsedCard.headline || '',
      points: parsedCard.points,
      posture: seed.posture,
      region: seed.regionBlind,
      use: seed.useLabel,
      factContext,
    });

    return {
      seedId: seed.seedId,
      priceTier: seed.priceTier,
      posture: seed.posture,
      regionBlind: sterilizeTextForExternalEgress(seed.regionBlind),
      useLabel: sterilizeTextForExternalEgress(seed.useLabel),
      areaBand: sterilizeTextForExternalEgress(seed.areaBand),
      priceBand: sterilizeTextForExternalEgress(seed.priceBand),
      edgeTags: seed.edgeTags,
      knownFailureTraps: seed.knownFailureTraps.map((t) => sterilizeTextForExternalEgress(t)),
      sterileBrokerMemo: sterilizeTextForExternalEgress(seed.sterileBrokerMemo),
      verifiedPublicFacts: seed.verifiedPublicFacts ?? null,
      verifiedPublicFactsPromptBlock: sterilizeTextForExternalEgress(publicFactsContext),
      currentT1DeterministicBaseline: {
        parsedPosture: parsedCard.posture,
        headline: sterilizeTextForExternalEgress(parsedCard.headline),
        region: sterilizeTextForExternalEgress(parsedCard.region),
        use: sterilizeTextForExternalEgress(parsedCard.use),
        areaBand: sterilizeTextForExternalEgress(parsedCard.area),
        priceBand: sterilizeTextForExternalEgress(parsedCard.priceBand),
        points: parsedCard.points.map((p) => sterilizeTextForExternalEgress(p)),
        structuredFactsSnapshot: JSON.parse(
          sterilizeTextForExternalEgress(JSON.stringify(structuredFacts)),
        ),
        rubricScorecard,
      },
    };
  });

  // 헌법 v1.2: 모든 IM 시드를 단일 상세 공개 모드('detailed_a2')로 정규화하여 SSOT FactSheet 및 현행 베이스라인 산출
  const imSeedsWithBaseline = STERILE_IM_SEEDS_15.map((rawSeed) => {
    const seed = { ...rawSeed, disclosureMode: 'detailed_a2' as const };
    const baseline = buildSeedDeterministicBaseline(seed);
    return {
      seedId: seed.seedId,
      pairedDealCardSeedId: seed.pairedDealCardSeedId ?? null,
      priceTier: seed.priceTier,
      posture: seed.posture,
      disclosureMode: 'detailed_single_v12' as const,
      regionLabel: sterilizeTextForExternalEgress(seed.regionLabel),
      assetLabel: sterilizeTextForExternalEgress(seed.assetLabel),
      priceBand: sterilizeTextForExternalEgress(seed.priceBand),
      edgeTags: seed.edgeTags,
      knownFailureTraps: seed.knownFailureTraps.map((t) => sterilizeTextForExternalEgress(t)),
      pairedDealCardTeaser: {
        headline: sterilizeTextForExternalEgress(seed.pairedDealCardTeaser.headline),
        top3Points: seed.pairedDealCardTeaser.top3Points.map((p) =>
          sterilizeTextForExternalEgress(p),
        ),
      },
      factInput: JSON.parse(sterilizeTextForExternalEgress(JSON.stringify(seed.factInput))),
      supplementalContext: JSON.parse(
        sterilizeTextForExternalEgress(JSON.stringify(seed.supplementalContext)),
      ),
      precomputedFactSheet: JSON.parse(
        sterilizeTextForExternalEgress(
          JSON.stringify({
            canonicalPosture: baseline.factSheet.canonicalPosture,
            goldenPriceBand: baseline.factSheet.goldenPriceBand,
            askingPriceEokText: baseline.factSheet.askingPriceEokText,
            netInvestmentEokText: baseline.factSheet.netInvestmentEokText,
            landAreaSqm: baseline.factSheet.landAreaSqm,
            landAreaPyeong: baseline.factSheet.landAreaPyeong,
            gfaSqm: baseline.factSheet.gfaSqm,
            gfaPyeong: baseline.factSheet.gfaPyeong,
            grossYieldPct: baseline.factSheet.grossYieldPct,
            netYieldPct: baseline.factSheet.netYieldPct,
            rentFreeAdjustedYieldPct: baseline.factSheet.rentFreeAdjustedYieldPct,
            landPricePerPyeongManwon: baseline.factSheet.landPricePerPyeongManwon,
            gfaPricePerPyeongManwon: baseline.factSheet.gfaPricePerPyeongManwon,
            officialLandCoveragePct: baseline.factSheet.officialLandCoveragePct,
            factSheetPromptBlock: baseline.factSheet.factSheetPromptBlock,
          }),
        ),
      ),
      currentT2DeterministicBaseline: JSON.parse(
        sterilizeTextForExternalEgress(
          JSON.stringify({
            investmentPoints3: baseline.baselinePoints,
            slideNarratives: baseline.baselineNarratives,
            rubricScorecard: baseline.scorecard,
          }),
        ),
      ),
    };
  });

  // Fail-Closed 비어 있음(Empty Payload) 무결성 검증 — 1건이라도 빈 문자열이면 즉시 에러로 중단!
  for (const s of dealcardSeedsWithBaseline) {
    if (!s.seedId || s.sterileBrokerMemo.trim().length < 25) {
      throw new Error(`EMPTY_SEED_MEMO_GUARD: ${s.seedId || 'unknown'} sterileBrokerMemo is empty/short`);
    }
    if (s.currentT1DeterministicBaseline.headline.trim().length < 4) {
      throw new Error(`EMPTY_T1_HEADLINE_GUARD: ${s.seedId} headline is empty`);
    }
    if (
      s.currentT1DeterministicBaseline.points.length !== 3 ||
      s.currentT1DeterministicBaseline.points.some((p) => p.trim().length < 4)
    ) {
      throw new Error(`EMPTY_T1_POINTS_GUARD: ${s.seedId} has empty baseline point(s)`);
    }
  }
  for (const s of imSeedsWithBaseline) {
    if (!s.seedId || String(s.precomputedFactSheet?.factSheetPromptBlock || '').trim().length < 40) {
      throw new Error(`EMPTY_IM_FACTSHEET_GUARD: ${s.seedId || 'unknown'} factSheetPromptBlock is empty`);
    }
    if (
      !Array.isArray(s.currentT2DeterministicBaseline?.investmentPoints3) ||
      s.currentT2DeterministicBaseline.investmentPoints3.length !== 3
    ) {
      throw new Error(`EMPTY_IM_POINTS_GUARD: ${s.seedId} investmentPoints3 is incomplete`);
    }
  }

  const baselineJsonObj = {
    kitVersion: 'cre-c1-whitebox-and-copy-advisory/1.1',
    constitutionVersion: 'v1.2-single-full-disclosure-im',
    generatedAt: new Date().toISOString(),
    targetMarket: '대한민국 50억~500억 중소형 상업·업무용 빌딩 (임대수익형 · 사옥형 · 신축/개발형)',
    domainBoundarySummary: {
      T1_DealCard:
        '불특정 1차 매수자용 공개 티저(/dc/[id] · 카톡 OG) — 100% 블라인드(지번·도로명번지·고유건물명·임차상호·소유주연락처·정밀면적·정밀금액 절대 비노출, 동 단위 + 면적/금액 구간 + 핵심 제약 정직 고지)',
      T2_IM:
        '승인 고객 전용 상세 투자설명서(/im-lite?token= · /s/[code] · Studio · PPTX · Vector PDF) — 100% 지번 전체·상세 공개 단일 모드(동까지만 비공개 모드 전면 폐지; 지번·건물명·지적도·정밀 면적·평당가·수익률·층별 임차 상호 전면 공개, 단 소유주 직통 연락처 및 중개인 내부 비공개 메모만 상시 차단)',
    },
    dealcardRubric5Axes100: DEFAULT_DEALCARD_RUBRIC_5AXES,
    imCopyRubric5Axes100: DEFAULT_IM_COPY_RUBRIC_5AXES,
    dealcardSterileSeeds12: dealcardSeedsWithBaseline,
    imSterileSeeds15: imSeedsWithBaseline,
  };

  const baselineJsonStr = JSON.stringify(baselineJsonObj, null, 2);
  const whiteboxMdStr = buildWhiteboxAndRcaMarkdown();

  const claudePromptStr = `# [CREDEAL C1 근본 고도화 자문 의뢰 — Claude 수석 아키텍트 & 빌딩 매각 에디터] (웹 검색 ON 필수)

첨부된 두 파일(\`01-c1-pipeline-whitebox-and-rca.md\`, \`02-c1-seeds-and-copy-baseline.json\`)을 먼저 끝까지 정독하십시오.
우리의 목표는 블랙박스 UI 감사 라운드에서 P0/P1이 두더지 잡기처럼 재발하던 루프를 끊고, **1회의 근본적인 파이프라인 구조 개편 + 한국 실무 중개 카피 표준 내재화**를 완료한 뒤 Cycle 1을 단번에 졸업(Hard Gate PASS + Craft ≥ 4.2/5.0 + 중개인 무수정 발송률 Send-As-Is ≥ 80%)하는 것입니다.

> **중요 전제 (헌법 v1.2 확정)**:
> - **T1 딜카드**: 불특정 매수자용 카톡 블라인드 티저 (100% 블라인드 유지).
> - **T2 제안서(IM)**: 승인 고객 전용 **지번 전체·상세 공개 단일 모드** (\`동까지만 비공개\` IM 설정·렌더링은 이미 전면 폐지됨; 소유주 직통 연락처·내부 비공개 메모만 차단). 비공개 IM 관련 조언은 하지 말고 단일 상세 공개 IM 완성도에만 집중하십시오.

---

## Part 1. 화이트박스 아키텍처 & 코드 수준 근본 재설계 자문

첨부 코드(\`01-c1-pipeline-whitebox-and-rca.md\`)의 4대 구조적 원인을 해결할 **구체적이고 즉시 구현 가능한 TypeScript 아키텍처 명세**를 제시하십시오.

1. **단일 정규화 매물 원장(\`CanonicalPropertyLedger\`) & 파서 이원화 해소**:
   - 자유 한국어 메모 → \`LLM Strict JSON 추출\` ↔ \`결정론 검증/보정기\`가 충돌하지 않도록, 총액 vs 층별 합산, 다필지 면적 합산, 층별/건물 단위 부분 공실 구분, 렌트프리(적용 층 범위 · 개월수 · 매년 반복 vs 첫해/종료일 일회성 · 계약월세 vs 현수납월세), 관리비, 미확인 호실(\`unconfirmed\`), 명도/철거/인허가 미확정 제약을 담는 **정본 TypeScript 스키마**와 **Fail-Closed 정합 규칙**을 설계하십시오.
   - \`memo-pairing.ts\`(3,200줄)에서 어떤 정규식 후처리를 제거·축소하고 어디로 책임을 단일화해야 사이드이펙트가 사라지는지 모듈 경계를 짚어 주십시오.
2. **T1 딜카드 'Allowlist-First' 블라인드 카피 합성 아키텍처**:
   - 자유 문장 생성 후 블랙리스트 정규식으로 고유명사/단일 평수를 지우다 조사·접미 변형(\`모래빛제과는\`, \`㈜누리온텍이\`, \`브랜드사옥 모노그라운드\`, \`연남동 98평\`, \`2010년대→인근년대\`)에서 뚫리거나 비문이 되는 문제를 근본적으로 끝내기 위해, **LLM에게 원문 고유명사를 아예 주지 않거나 비식별 Fact Slot(Allowlist)만으로 생성·검증하는 2단 파이프라인**을 코드 수준으로 설계하십시오.
3. **T2 상세 IM 5면(편집기 · 미리보기 · Web IM · Studio · PPTX/PDF) Stale 숫자 박멸 & 단일 투영 구조**:
   - 임대차·매매가 수정 시 서술문(\`highlights\`)에 옛 숫자가 남거나 면마다 확인 호실 수·단위·평당가가 어긋나는 문제를 원천 차단하는 **슬롯 바인딩 / 파생 해시 무효화 설계**를 제시하십시오.

---

## Part 2. 웹 검색 기반 한국 50억~500억 빌딩 딜카드·상세 IM 실무 카피 조사 & 레퍼런스 수집

**반드시 웹 검색을 가동**하여 대한민국 중소형 빌딩(50억~500억, 강남·서초·성수·마포·여의도·도심·송파 등) 전문 중개법인·자산운용·PB가 실제 사용하는 매물 티저 및 매각 IM 문법·어휘·구성 표준을 조사·분석하십시오.

1. **현업 한국 CRE 카피 조사 보고서**:
   - 3대 매물 유형(**임대수익형 · 사옥형 · 신축/개발형**)별로 매수자(법인 대표·자산가·시행사)가 첫 3초 안에 확인하는 핵심 팩트 우선순위와 **제약 조건(공실·전세 승계·렌트프리·명도 미합의·철거비/도로 조건)을 신뢰감 있게 적는 현업 문장 공식**.
   - **AI 냄새/번역투 금기어 vs 현업 대체어 사전 (최소 25쌍)**: 중개인이 즉시 고쳐 쓰게 만드는 추상 상투어(\`임차 구성\`, \`단계적 활용 가능성\`, \`합리적 매입 단가\`, \`입지·상권 여건\` 등)와 실제 중개 실무 표현 대조표.
   - **T1(블라인드 티저) → T2(지번 전체·상세 공개 IM) 격상 규칙**: 딜카드의 구간/업종 표현을 상세 IM에서 지번·건물명·정밀 ㎡/평·층별 임차 상호·3종 수익률(총수익률·실투자 수익률·렌트프리 반영 시)로 격상할 때의 문체·밀도 원칙 및 4대 슬라이드(Summary · Overview/Land · RentRoll · Yield) 간 비동어반복 역할 분담표.
2. **골든 레퍼런스 & 대조쌍 데이터셋 (구조화 JSON 블록 포함)**:
   - 첨부 \`02-c1-seeds-and-copy-baseline.json\`의 **T1 딜카드 시드 12건(\`dealcardSterileSeeds12\`: \`SEED-01\`~\`SEED-12\`) 및 T2 상세 IM 시드 15건(\`imSterileSeeds15\`: \`IM-SEED-01\`~\`IM-SEED-15\`) 전수**에 대해 현행 베이스라인의 문제점을 짚고, **① 모범 T1 블라인드 딜카드(제목 + 포인트 3줄) + ② 모범 T2 상세 공개 IM(표지 부제 + 핵심 투자 포인트 3선 제목/본문 + 4대 슬라이드 해설) + ③ 나쁜 AI 카피 반례(Anti-Pattern)**를 작성하십시오.
   - 추가로 웹 검색으로 확인한 국내 공개 빌딩 매물/리포트 사례 **8~10건**(식별정보는 가명·비식별화하되 재무·임대·입지 구조는 현실 그대로 유지)을 동일한 T1+T2 골든 쌍으로 추가 작성하십시오.
`;

  const chatgptPromptStr = `# [CREDEAL C1 근본 고도화 자문 의뢰 — ChatGPT 파서·산술·보안 포렌식 수석 엔지니어 & 기관급 IM 심사역] (웹 검색 ON 필수)

첨부된 두 파일(\`01-c1-pipeline-whitebox-and-rca.md\`, \`02-c1-seeds-and-copy-baseline.json\`)을 먼저 정밀 검토하십시오.
목표는 R1~R5에서 반복된 파싱·산술·블라인드·5면 정합성 P0/P1 결함을 **수학적·기계적 불변식(Fail-Closed Invariants)과 실무 편집 린터(Pre-Publish Linter)**로 영구 박멸하고, 국내 상업용 부동산 실무 레퍼런스를 확충하여 Cycle 1을 단번에 졸업하는 것입니다.

> **중요 전제 (헌법 v1.2 확정)**:
> - **T1 딜카드(\`/dc/[id]\` · 카톡 OG)** = 불특정 매수자용 **100% 블라인드 티저**.
> - **T2 제안서(IM)** = 승인 고객 전용 **100% 지번 전체·상세 공개 단일 모드** (\`동까지만 비공개\` IM 설정·렌더링은 파이프라인/UX에서 전면 폐지 완료; 매도인 직거래 방지용 소유주 직통 연락처 및 중개인 비공개 메모만 상시 차단).

---

## Part 1. 화이트박스 포렌식 감사 & Fail-Closed 불변식/검증기 설계

첨부된 실제 운영 코드(\`01-c1-pipeline-whitebox-and-rca.md\`)를 라인 단위로 감사하여 아직 숨어 있는 P0/P1 시한폭탄을 모두 찾아내고 근본 해결 코드를 설계하십시오.

1. **코드 화이트박스 잠재 결함 전수 적발 (P0/P1 Bomb Hunt)**:
   - 첨부된 15개 모듈 코드에서 향후 새로운 한국어 메모나 엣지케이스 입력 시 터질 수 있는 **미발견 결함(단위 환산, 다필지/묶음층/지하층 합산, 전세+월세 혼합 보증금, 렌트프리 차감 산식, 공실률 분모, 조사/어간 경계, 편집기 저장→재로딩 상태 덮어쓰기 등)**을 파일명·함수명·원인·정확한 수정 코드와 함께 전수 적발하십시오.
2. **LLM 추출기 ↔ 결정론 파서 교차검증 프로토콜 & 20대 Property-Based 불변식**:
   - \`128억 → 12.8억\`(만원 단위 10배 착오), \`전층 합계\` 중복 산입, \`총보증금 8.35억\` vs 층별 부분 합산 충돌처럼 LLM과 정규식이 서로 다른 값을 낼 때 **어느 값을 채택·기각·보류(\`미확인\` 승격)할지 결정하는 수학적 판정 테이블**과 Vitest \`fast-check\` / 매트릭스 테스트로 즉시 잠글 **20대 불변식 명세**를 작성하십시오.
3. **발행 직전 단일 하드 게이트(\`PrePublishDeliverableVerifier\`) 설계**:
   - T1(블라인드 5종 + 단일 면적/금액 역산 차단 + 원문 핵심 제약 누락 차단)과 T2(수지표 ↔ 서술문 숫자 100% 일치 + 연=월×12 + 실투자수익률/렌트프리수익률 분모 일치 + 소유주 연락처/내부 메모 0건)를 발행/다운로드 직전에 단일 함수로 검증하는 아키텍처를 제시하십시오.

---

## Part 2. 웹 검색 기반 한국 CRE 투자설명서(IM)·딜카드 표기 표준 조사 & 채점 오라클

**반드시 웹 검색을 가동**하여 국내 상업용 부동산 시장(중소형 빌딩 중개법인, CBRE/JLL/젠스타메이트/알스퀘어/쿠시먼 등 국내 리포트 및 매각 티저·IM 관행, 감정평가·건축물대장·토지이음 공적장부 표기 관행)을 조사·정리하십시오.

1. **국내 CRE 재무·임대차·공법·리스크 표기 실무 표준서**:
   - **수익률·임대료 표기**: 총수익률(매매가 대비) vs 실투자 수익률(보증금 차감 자기자본 대비) vs 렌트프리 반영 수익률(첫해 일회성 vs 매년 반복), 관리비 별도/포함, 전세 보증금 레버리지 효과를 오해 없이 표기하는 한국 실무 표준.
   - **면적·단가·공적장부 표기**: 다필지(\`외 N필지\`) 대지면적 합계와 필지별 내역, 공부 확인 완료 vs 미조회/충돌 상태 표기, 건폐율/용적률(대장 현황 vs 용도지역 법정 상한) 구분 표준.
   - **무수정 발송률(\`Send-As-Is ≥ 80%\`) 저해 요인 TOP 10 체크리스트**: 현업 중개인이 AI 생성 딜카드/IM에서 손으로 다시 고치게 만드는 결함 패턴 10가지와 기계적 사전 교정 규칙.
2. **시드 12건 + 공개 시장 구조 8~10건 정밀 검산 & 모범 카피 JSON**:
   - 첨부 \`02-c1-seeds-and-copy-baseline.json\`의 **T1 딜카드 시드 12건(\`dealcardSterileSeeds12\`) 및 T2 상세 IM 시드 15건(\`imSterileSeeds15\`)** 각각에 대해 **정확한 검산 수치(보증금 합계·월세 합계·연 임대수입·실투자금·총수익률·실투자 수익률·렌트프리 반영 수익률·면적 구간)**와 **모범 T1 딜카드 + 모범 T2 상세 IM 카피**를 JSON 블록으로 반환하십시오.
   - 웹 검색 기반 현실 매물 아키타입 8~10건(가명·비식별화 필수)을 추가 수집하여 동일한 검산값 + 모범 T1/T2 카피 세트로 제공하십시오.
`;

  const readmeStr = `# CREDEAL Cycle 1 화이트박스 아키텍처 기술 자문 & 실무 카피 리서치 키트 (헌법 v1.2)

> **CC-05 무균 반출 검증 통과본** — 실고객 PII, 실매물 지번/도로명 번지, PNU, 전화번호, 이메일, API 키 0건 검증 완료.

## 1. 포함 파일
1. \`01-c1-pipeline-whitebox-and-rca.md\`: 도메인 헌법 v1.2(IM 단일 상세 공개 확정) + R1~R5 P0/P1 재발 4대 구조 원인 해부 + T1/T2 핵심 파이프라인 15개 모듈 실제 코드
2. \`02-c1-seeds-and-copy-baseline.json\`: 50억~500억 중소형 빌딩 MECE 무균 시드 12건 + 현행 베이스라인 출력
3. \`ready-prompts/01-claude-advisory-prompt.md\`: **Claude (웹 검색 ON)** 전달용 프롬프트
4. \`ready-prompts/02-chatgpt-advisory-prompt.md\`: **ChatGPT (웹 검색 ON / Deep Research 또는 Pro/Thinking)** 전달용 프롬프트

## 2. 사용 방법 (1분 완료)
1. **Claude**와 **ChatGPT** 새 대화를 열고 **웹 검색(Web Search)**을 켭니다.
2. 두 대화 모두에 \`01-c1-pipeline-whitebox-and-rca.md\`와 \`02-c1-seeds-and-copy-baseline.json\` 두 파일을 첨부합니다(또는 통합 압축본 \`CREDEAL-C1-Whitebox-Copy-Advisory-Kit.zip\` 첨부).
3. Claude에는 \`ready-prompts/01-claude-advisory-prompt.md\` 전문을, ChatGPT에는 \`ready-prompts/02-chatgpt-advisory-prompt.md\` 전문을 붙여넣어 실행합니다.
4. 두 모델의 응답을 받아 채팅창에 붙여넣거나 \`.data/c1-whitebox-advisory/responses/claude.md\`, \`chatgpt.md\`로 저장해 주시면 즉시 교차 합의안 도출 및 근본 고도화 구현에 착수합니다.
`;

  const responsesReadmeStr = `# 자문 응답 저장 폴더 (.data/c1-whitebox-advisory/responses/)

- \`claude.md\` : Claude 화이트박스 아키텍처 자문 + 한국 CRE 카피 조사·레퍼런스 응답 원문
- \`chatgpt.md\` : ChatGPT 화이트박스 포렌식·불변식 자문 + IM 표기 표준·검산 레퍼런스 응답 원문
`;

  const filesToAuditAndWrite: Array<{ absPath: string; where: string; content: string }> = [
    {
      absPath: path.join(OUT_DIR, '01-c1-pipeline-whitebox-and-rca.md'),
      where: '01-c1-pipeline-whitebox-and-rca.md',
      content: whiteboxMdStr,
    },
    {
      absPath: path.join(OUT_DIR, '02-c1-seeds-and-copy-baseline.json'),
      where: '02-c1-seeds-and-copy-baseline.json',
      content: baselineJsonStr,
    },
    {
      absPath: path.join(PROMPTS_DIR, '01-claude-advisory-prompt.md'),
      where: 'ready-prompts/01-claude-advisory-prompt.md',
      content: claudePromptStr,
    },
    {
      absPath: path.join(PROMPTS_DIR, '02-chatgpt-advisory-prompt.md'),
      where: 'ready-prompts/02-chatgpt-advisory-prompt.md',
      content: chatgptPromptStr,
    },
    {
      absPath: path.join(OUT_DIR, 'README.md'),
      where: 'README.md',
      content: readmeStr,
    },
    {
      absPath: path.join(RESPONSES_DIR, 'README.md'),
      where: 'responses/README.md',
      content: responsesReadmeStr,
    },
  ];

  const sterilityDc = verifyDealCardCouncilSterility(
    filesToAuditAndWrite.map((f) => ({ where: f.where, text: f.content })),
  );
  const sterilityIm = verifyImCopyCouncilSterility(
    filesToAuditAndWrite.map((f) => ({ where: f.where, text: f.content })),
  );
  const combinedHits = [...sterilityDc.hits, ...sterilityIm.hits];
  if (!sterilityDc.passed || !sterilityIm.passed) {
    const preview = combinedHits
      .slice(0, 10)
      .map((h) => `[${h.where}] ${h.kind}: "${h.sample}"`)
      .join('\n');
    throw new Error(`CC-05 EGRESS STERILITY AUDIT FAILED (${combinedHits.length} hits):\n${preview}`);
  }

  for (const f of filesToAuditAndWrite) {
    fs.writeFileSync(f.absPath, f.content, 'utf8');
  }

  const zipPath = path.join(OUT_DIR, 'CREDEAL-C1-Whitebox-Copy-Advisory-Kit.zip');
  if (fs.existsSync(zipPath)) fs.unlinkSync(zipPath);
  try {
    execFileSync(
      'powershell.exe',
      [
        '-NoProfile',
        '-Command',
        `Compress-Archive -Path '${path.join(OUT_DIR, '01-c1-pipeline-whitebox-and-rca.md')}', '${path.join(OUT_DIR, '02-c1-seeds-and-copy-baseline.json')}', '${path.join(OUT_DIR, 'README.md')}', '${PROMPTS_DIR}' -DestinationPath '${zipPath}' -Force`,
      ],
      { stdio: 'inherit' },
    );
  } catch (err) {
    console.warn('[WARN] ZIP 생성 생략:', err instanceof Error ? err.message : err);
  }

  console.log('=== qa:c1:whitebox-advisory-kit COMPLETE (CC-05 Sterility Verified: 0 hits) ===');
  console.log(`Out Dir: ${OUT_DIR}`);
  for (const f of filesToAuditAndWrite) {
    const kb = (fs.statSync(f.absPath).size / 1024).toFixed(1);
    console.log(`  - ${path.relative(ROOT, f.absPath)} (${kb} KB)`);
  }
  if (fs.existsSync(zipPath)) {
    console.log(`  - ${path.relative(ROOT, zipPath)} (${(fs.statSync(zipPath).size / 1024).toFixed(1)} KB)`);
  }
}

main().catch((err) => {
  console.error('EXPORT_C1_WHITEBOX_ADVISORY_KIT_FAILED:', err);
  process.exit(1);
});
