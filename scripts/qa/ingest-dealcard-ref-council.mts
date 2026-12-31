/**
 * @file scripts/qa/ingest-dealcard-ref-council.mts
 * @description 3대 프론티어 LLM(Claude · ChatGPT · Gemini) 응답을 수집해 도메인 헌법 Hard-Gate(Stage 1) 및
 *              5축 BARS 루브릭(Stage 2)을 거쳐 포용적으로 정합(Inclusive Synthesis)하는 인제스터.
 *
 * 실행:
 *   npm run qa:dealcard:ref-ingest
 *   npx tsx scripts/qa/ingest-dealcard-ref-council.mts --builder=none
 *   npx tsx scripts/qa/ingest-dealcard-ref-council.mts --promote-ssot   # 인간 검수 완료 후 코드 SSoT로 승격
 *   npx tsx scripts/qa/ingest-dealcard-ref-council.mts --self-test      # 3-LLM 모의 응답 무오류 자가 검증
 */

import * as fs from 'node:fs';
import * as path from 'node:path';
import {
  DEALCARD_REF_COUNCIL_SCHEMA_VERSION,
  extractCouncilReplyJson,
  selectDynamicFewShotReferences,
  synthesizeDealCardCouncilReplies,
  verifyDealCardCouncilSterility,
  type FrontierDealCardCouncilReply,
  type SynthesizedDealCardCouncilBundle,
} from '@/lib/qa/dealcard-ref-council';
import type { FrontierProvider } from '@/lib/qa/frontier-council';

const ROOT = process.cwd();
const DEFAULT_RESPONSES_DIR = path.join(ROOT, '.data', 'dealcard-ref-council', 'responses');
const DEFAULT_SYNTHESIZED_DIR = path.join(ROOT, '.data', 'dealcard-ref-council', 'synthesized');
const PROMOTED_SSOT_PATH = path.join(
  ROOT,
  'src',
  'domain',
  'deal-card',
  'reference-db',
  'dealcard-golden-references.v1.json',
);
const PROMOTED_RUBRIC_SSOT_PATH = path.join(
  ROOT,
  'src',
  'domain',
  'deal-card',
  'reference-db',
  'dealcard-rubric-and-judge-spec.v1.json',
);

interface CliOptions {
  responsesDir: string;
  outDir: string;
  builder: FrontierProvider | 'none';
  promoteSsot: boolean;
  selfTest: boolean;
}

function parseCliOptions(argv: string[]): CliOptions {
  let responsesDir = DEFAULT_RESPONSES_DIR;
  let outDir = DEFAULT_SYNTHESIZED_DIR;
  let builder: FrontierProvider | 'none' = 'none';
  let promoteSsot = false;
  let selfTest = false;

  for (const arg of argv) {
    if (arg === '--promote-ssot') promoteSsot = true;
    else if (arg === '--self-test') selfTest = true;
    else if (arg.startsWith('--responses-dir=')) {
      responsesDir = path.resolve(ROOT, arg.slice('--responses-dir='.length).trim());
    } else if (arg.startsWith('--out-dir=')) {
      outDir = path.resolve(ROOT, arg.slice('--out-dir='.length).trim());
    } else if (arg.startsWith('--builder=')) {
      const b = arg.slice('--builder='.length).trim().toLowerCase();
      if (b === 'claude' || b === 'chatgpt' || b === 'gemini') builder = b;
    }
  }
  return { responsesDir, outDir, builder, promoteSsot, selfTest };
}

function loadProviderRepliesFromDir(responsesDir: string): FrontierDealCardCouncilReply[] {
  const aliases: Record<FrontierProvider, string[]> = {
    claude: ['claude'],
    chatgpt: ['chatgpt', 'openai'],
    gemini: ['gemini'],
  };
  const providers: FrontierProvider[] = ['claude', 'chatgpt', 'gemini'];
  const replies: FrontierDealCardCouncilReply[] = [];

  if (!fs.existsSync(responsesDir)) return replies;

  for (const prov of providers) {
    let loadedRaw: string | null = null;
    for (const stem of aliases[prov]) {
      for (const ext of ['json', 'md', 'txt']) {
        const candidatePath = path.join(responsesDir, `${stem}.${ext}`);
        if (fs.existsSync(candidatePath) && fs.statSync(candidatePath).size > 20) {
          loadedRaw = fs.readFileSync(candidatePath, 'utf8');
          break;
        }
      }
      if (loadedRaw) break;
    }
    if (!loadedRaw) continue;
    const parsed = extractCouncilReplyJson(loadedRaw);
    replies.push({
      ...parsed,
      provider: prov,
    });
  }
  return replies;
}

function buildSynthesisReportMarkdown(bundle: SynthesizedDealCardCouncilBundle): string {
  const byPosture: Record<string, number> = {};
  const byTier: Record<string, number> = {};
  for (const ref of bundle.references) {
    byPosture[ref.posture] = (byPosture[ref.posture] ?? 0) + 1;
    byTier[ref.priceTier] = (byTier[ref.priceTier] ?? 0) + 1;
  }

  const lines: string[] = [
    '# CREDEAL 딜카드 3-LLM 모범 레퍼런스 DB & 채점 루브릭 포용 정합 리포트',
    '',
    `- **생성 시각**: ${bundle.synthesizedAt}`,
    `- **참여 프론티어 모델**: ${bundle.participatingProviders.join(', ')}`,
    `- **투표권 배제 구현자(CC-01)**: \`${bundle.builderExcludedFromQuorum}\``,
    '',
    '## 1. 포용 정합 요약 통계',
    `- **총 수록 모범 레퍼런스**: **${bundle.stats.totalReferenceEntries}건** (시드 리라이팅 ${bundle.stats.seedReferenceCount}건 + 온라인 공개 50억~500억 실매물 ${bundle.stats.publicWebReferenceCount}건)`,
    `- **포스처 분포**: 임대수익형(\`income\`) ${byPosture.income ?? 0}건 · 사옥형(\`owner_occupied\`) ${byPosture.owner_occupied ?? 0}건 · 신축/밸류애드(\`value_add\`) ${byPosture.value_add ?? 0}건`,
    `- **가격대 분포**: 50~100억 ${byTier['50_100_eok'] ?? 0}건 · 100~250억 ${byTier['100_250_eok'] ?? 0}건 · 250~500억 ${byTier['250_500_eok'] ?? 0}건`,
    `- **헌법 Hard-Gate 통과 문구 수**: ${bundle.stats.acceptedCandidateLines}줄 / **실격 탈락**: ${bundle.stats.rejectedByHardGateCount}건`,
    `- **Feature → Buyer Benefit 변환 패턴 수록**: ${bundle.stats.featureToBenefitPatternCount}건`,
    `- **2/3 합의 승격 Hard-Gate 규칙**: ${bundle.stats.consensusHardRuleCount}건 (보류 자문 백로그: ${bundle.stats.advisoryRuleBacklogCount}건)`,
    '',
    '## 2. 상위 점수 모범 레퍼런스 샘플 (Top 10)',
    '',
  ];

  const topRefs = [...bundle.references]
    .sort((a, b) => (b.rubricScore100 ?? 0) - (a.rubricScore100 ?? 0))
    .slice(0, 10);

  for (const ref of topRefs) {
    lines.push(
      `### [${ref.refId}] ${ref.region} · ${ref.use} (${ref.priceBand}, \`${ref.posture}\`, 점수 **${ref.rubricScore100 ?? '-'}점**, 기여: ${ref.contributedBy.join('+')})`,
    );
    lines.push(`- **제목**: \`${ref.goldHeadline}\``);
    lines.push(
      `- **Top 3**: ① \`${ref.goldTop3Points[0].text}\` (${ref.goldTop3Points[0].axis}) · ② \`${ref.goldTop3Points[1].text}\` (${ref.goldTop3Points[1].axis}) · ③ \`${ref.goldTop3Points[2].text}\` (${ref.goldTop3Points[2].axis})`,
    );
    if (ref.reservePoints.length > 0) {
      lines.push(`- **포용 예비 후보**: ${ref.reservePoints.map((r) => `\`${r.text}\``).join(', ')}`);
    }
    if (ref.hardNegativePoints.length > 0) {
      lines.push(
        `- **Hard-Negative(금지 대조쌍)**: ${ref.hardNegativePoints
          .slice(0, 2)
          .map((n) => `× \`${n.badText}\` (${n.whyBrokersReject})`)
          .join(' / ')}`,
      );
    }
    lines.push('');
  }

  if (bundle.consensusHardRules.length > 0) {
    lines.push('## 3. 2/3 합의 통과 신규 Hard-Gate 규칙');
    for (const r of bundle.consensusHardRules) {
      lines.push(`- **${r.ruleId} (${r.titleKo})** [동의: ${r.agreedBy.join(', ')}] — \`/${r.regexSource}/${r.regexFlags ?? 'u'}\` (${r.rationale})`);
    }
    lines.push('');
  }

  if (bundle.advisoryRuleBacklog.length > 0) {
    lines.push('## 4. 마스터 검토 대기 자문 규칙 (단독 제안 또는 오탐 보류)');
    for (const r of bundle.advisoryRuleBacklog) {
      lines.push(`- **${r.ruleId} (${r.titleKo})** [제안: ${r.proposedBy.join(', ')}, 보류사유: \`${r.holdReason}\`] — \`/${r.regexSource}/\``);
    }
    lines.push('');
  }

  if (bundle.hardGateRejectionsLog.length > 0) {
    lines.push('## 5. Stage 1 도메인 헌법 게이트 자동 차단 로그');
    for (const rej of bundle.hardGateRejectionsLog.slice(0, 15)) {
      lines.push(`- \`[${rej.provider}] ${rej.targetId}\` 제목="${rej.headline}" → 위반: ${rej.violations.join(', ')}`);
    }
    lines.push('');
  }

  lines.push('## 6. SSoT 승격 안내 (헌법 §8 인간 최종 확인 후 실행)');
  lines.push('```powershell');
  lines.push('npx tsx scripts/qa/ingest-dealcard-ref-council.mts --promote-ssot');
  lines.push('```');
  return lines.join('\n');
}

function buildSelfTestMockReplies(): FrontierDealCardCouncilReply[] {
  return [
    {
      schemaVersion: DEALCARD_REF_COUNCIL_SCHEMA_VERSION,
      provider: 'claude',
      modelLabel: 'claude-opus-self-test',
      seedRewrites: [
        {
          seedId: 'SEED-07',
          goldHeadline: '언남동 월세 1,700만원대 코너 근생',
          goldTop3Points: [
            { text: '역 도보 7분 중로 코너 입지', axis: 'location', provenance: 'public' },
            { text: '대단지 주거지 인접 탄탄한 근생 수요', axis: 'tenant', provenance: 'memo' },
            { text: '신도시급 도시개발 수혜·합리적 매입기회', axis: 'value', provenance: 'memo' },
          ],
          reservePoints: [
            { text: '공실 해소 시 연 6%대 기대(조건부)', axis: 'yield', provenance: 'memo' },
          ],
          hardNegativePoints: [
            { badText: '언남동 연 6% 근생', defectCategory: 'conditional_yield_spin', whyBrokersReject: '조건부 수익률을 확정 수익률 제목으로 과장' },
          ],
          expertRationale: '매도자 자금 사정을 합리적 매입기회로 중화하고 공적장부 코너·도보 7분을 결합',
        },
      ],
      featureToBenefitPatterns: [
        {
          posture: 'income',
          rawFeatureExample: '소유주 자금난으로 급매, 만실시 6% 가능',
          badCopyExample: '자금난 급처분 연 6% 빌딩',
          goodBenefitCopy: '시세 대비 합리적 매입 단가·기회',
          rationale: '매도인 민감 사정 보호(헌법 §1) 및 매수자 가격 메리트 전환',
        },
      ],
      proposedHardGateRules: [
        {
          ruleId: 'HG-TEST-01',
          titleKo: '단순 층수 소개 헤더 차단',
          regexSource: '^지하\\s*\\d+층\\s*~\\s*지상\\s*\\d+층\\s*규모입니다$',
          targetSlot: 'point',
          rationale: '문장형 단순 규모 나열 차단',
          mustBlockExamples: ['지하 1층 ~ 지상 5층 규모입니다'],
          mustAllowExamples: ['전층 단독 사옥 활용 적합'],
        },
      ],
    },
    {
      schemaVersion: DEALCARD_REF_COUNCIL_SCHEMA_VERSION,
      provider: 'chatgpt',
      modelLabel: 'gpt-thinking-self-test',
      seedRewrites: [
        {
          seedId: 'SEED-07',
          goldHeadline: '언남동 도시개발 수혜 코너 근생빌딩',
          goldTop3Points: [
            { text: '신도시급 도시개발 수혜 권역', axis: 'value', provenance: 'memo' },
            { text: '역 도보 7분·승강기 갖춘 코너 건물', axis: 'building', provenance: 'public' },
            { text: '시세 대비 합리적인 매입 단가', axis: 'yield', provenance: 'memo' },
          ],
          reservePoints: [
            { text: '만실 시 기대수익률 연 6%대(조건부)', axis: 'yield', provenance: 'memo' },
          ],
        },
      ],
      scoringAlgorithmNotes: {
        judgeArchitectureKo: 'Stage 1 헌법 과락 후 Stage 2 5축 BARS + (A,B)/(B,A) 양방향 Pairwise 판정',
        biasMitigationTactics: ['Bradley-Terry 승률 정규화로 심판 관대함 편차 제거'],
      },
      proposedHardGateRules: [
        {
          ruleId: 'HG-TEST-01',
          titleKo: '단순 층수 소개 헤더 차단',
          regexSource: '^지하\\s*\\d+층\\s*~\\s*지상\\s*\\d+층\\s*규모입니다$',
          targetSlot: 'point',
          rationale: '2/3 합의 검증용 동일 규칙',
          mustBlockExamples: ['지하 1층 ~ 지상 5층 규모입니다'],
          mustAllowExamples: ['전층 단독 사옥 활용 적합'],
        },
      ],
    },
    {
      schemaVersion: DEALCARD_REF_COUNCIL_SCHEMA_VERSION,
      provider: 'gemini',
      modelLabel: 'gemini-pro-self-test',
      publicListings: [
        {
          listingId: 'PUB-SELFTEST-01',
          sourceUrl: 'https://www.hankyung.com/realestate/sample',
          priceTier: '100_250_eok',
          posture: 'owner_occupied',
          region: '강남구 논현동',
          use: '사옥형 빌딩',
          areaBand: '연면적 400평 이상 500평 미만',
          priceBand: '160억대',
          edgeTags: ['closing_handover_tense', 'self_parking_hq'],
          rawPublicSummary:
            '강남구 논현동 학동역 도보 4분 사옥형 빌딩, 매매가 165억, 대지 약 108평 연면적 약 430평, 2020년 준공, 잔금 시 전층 명도 예정, 자주식 주차 12대, 승강기 운행',
          goldHeadline: '학동역 도보 4분 전층 단독 사옥',
          goldTop3Points: [
            { text: '잔금 시 전층 명도 예정, 단독 입주', axis: 'tenant', provenance: 'memo' },
            { text: '자주식 주차 10대 이상 확보', axis: 'building', provenance: 'derived_band' },
            { text: '2020년대 준공 깔끔한 사옥 컨디션', axis: 'value', provenance: 'derived_band' },
          ],
        },
        {
          // 의도적 헌법 위반 매물(자금난 직접 노출) -> Hard-Gate에서 자동 차단되어야 함
          listingId: 'PUB-SELFTEST-BAD',
          posture: 'income',
          region: '강남구 역삼동',
          use: '근린생활시설',
          areaBand: '연면적 200평대',
          priceBand: '90억대',
          rawPublicSummary: '역삼동 근생 매매 95억',
          goldHeadline: '역삼동 자금난 급처분 빌딩',
          goldTop3Points: [
            { text: '소유주 자금난 급처분 매물', axis: 'yield' },
            { text: '역세권 입지 조건 양호', axis: 'location' },
            { text: '상권 배후 수요 풍부', axis: 'tenant' },
          ],
        },
      ],
    },
  ];
}

async function main(): Promise<void> {
  const opts = parseCliOptions(process.argv.slice(2));

  if (opts.selfTest) {
    const mockReplies = buildSelfTestMockReplies();
    const bundle = synthesizeDealCardCouncilReplies({
      replies: mockReplies,
      builderProvider: opts.builder,
    });
    const fewShots = selectDynamicFewShotReferences({
      references: bundle.references,
      posture: 'owner_occupied',
      limit: 2,
    });
    const sterility = verifyDealCardCouncilSterility([
      { where: 'self-test-bundle.json', text: JSON.stringify(bundle, null, 2) },
    ]);
    if (!sterility.passed) {
      throw new Error(`SELF-TEST STERILITY FAILED: ${JSON.stringify(sterility.hits)}`);
    }
    if (bundle.stats.totalReferenceEntries !== 2 || bundle.stats.rejectedByHardGateCount !== 1) {
      throw new Error(`SELF-TEST UNEXPECTED STATS: ${JSON.stringify(bundle.stats)}`);
    }
    console.log('=== qa:dealcard:ref-ingest --self-test PASSED ===');
    console.log(
      `Synthesized refs=${bundle.stats.totalReferenceEntries} (seed=${bundle.stats.seedReferenceCount}, pub=${bundle.stats.publicWebReferenceCount}), rejectedBad=${bundle.stats.rejectedByHardGateCount}, consensusRules=${bundle.stats.consensusHardRuleCount}, dynamicFewShots=${fewShots.length}, sterilityHits=0`,
    );
    return;
  }

  const replies = loadProviderRepliesFromDir(opts.responsesDir);
  if (replies.length === 0) {
    console.error(
      `[qa:dealcard:ref-ingest] 응답 파일이 없습니다: ${opts.responsesDir}\n` +
        '먼저 `npm run qa:dealcard:ref-kit`으로 프롬프트를 생성한 뒤 claude.md / chatgpt.md / gemini.md 응답을 저장하세요. (자가 검증은 `--self-test` 사용)',
    );
    process.exit(1);
  }

  const bundle = synthesizeDealCardCouncilReplies({
    replies,
    builderProvider: opts.builder,
  });

  const referenceDbJson = JSON.stringify(
    {
      schemaVersion: bundle.schemaVersion,
      synthesizedAt: bundle.synthesizedAt,
      participatingProviders: bundle.participatingProviders,
      stats: bundle.stats,
      references: bundle.references,
      featureToBenefitPatterns: bundle.featureToBenefitPatterns,
    },
    null,
    2,
  );

  const rubricSpecJson = JSON.stringify(
    {
      schemaVersion: bundle.schemaVersion,
      synthesizedAt: bundle.synthesizedAt,
      builderExcludedFromQuorum: bundle.builderExcludedFromQuorum,
      synthesizedRubric: bundle.synthesizedRubric,
      consensusHardRules: bundle.consensusHardRules,
      advisoryRuleBacklog: bundle.advisoryRuleBacklog,
    },
    null,
    2,
  );

  const reportMd = buildSynthesisReportMarkdown(bundle);

  const sterility = verifyDealCardCouncilSterility([
    { where: 'dealcard-golden-reference-db.json', text: referenceDbJson },
    { where: 'dealcard-rubric-and-judge-spec.json', text: rubricSpecJson },
    { where: 'SYNTHESIS_REPORT.md', text: reportMd },
  ]);
  if (!sterility.passed) {
    throw new Error(
      `CC-05 STERILITY FAILED on synthesized output (${sterility.hits.length} hits): ${JSON.stringify(sterility.hits.slice(0, 5))}`,
    );
  }

  fs.mkdirSync(opts.outDir, { recursive: true });
  fs.writeFileSync(path.join(opts.outDir, 'dealcard-golden-reference-db.json'), referenceDbJson, 'utf8');
  fs.writeFileSync(path.join(opts.outDir, 'dealcard-rubric-and-judge-spec.json'), rubricSpecJson, 'utf8');
  fs.writeFileSync(path.join(opts.outDir, 'SYNTHESIS_REPORT.md'), reportMd, 'utf8');

  if (opts.promoteSsot) {
    fs.mkdirSync(path.dirname(PROMOTED_SSOT_PATH), { recursive: true });
    fs.writeFileSync(PROMOTED_SSOT_PATH, referenceDbJson, 'utf8');
    fs.writeFileSync(PROMOTED_RUBRIC_SSOT_PATH, rubricSpecJson, 'utf8');
    console.log(`[PROMOTED SSoT] -> ${path.relative(ROOT, PROMOTED_SSOT_PATH)}`);
    console.log(`[PROMOTED RUBRIC SSoT] -> ${path.relative(ROOT, PROMOTED_RUBRIC_SSOT_PATH)}`);
  }

  console.log('=== qa:dealcard:ref-ingest COMPLETE (CC-05 Sterility: 0 hits) ===');
  console.log(`Providers loaded: ${bundle.participatingProviders.join(', ')}`);
  console.log(
    `References synthesized: ${bundle.stats.totalReferenceEntries} (seeds=${bundle.stats.seedReferenceCount}, public50_500eok=${bundle.stats.publicWebReferenceCount}), rejectedByHardGate=${bundle.stats.rejectedByHardGateCount}`,
  );
  console.log(`Out Dir: ${opts.outDir}`);
}

main().catch((err) => {
  console.error('INGEST_DEALCARD_REF_COUNCIL_FAILED:', err);
  process.exit(1);
});
