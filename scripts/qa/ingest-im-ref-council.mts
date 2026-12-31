/**
 * @file scripts/qa/ingest-im-ref-council.mts
 * @description 3대 프론티어 LLM(Claude · ChatGPT · Gemini)의 제안서(IM) 카피 응답을 수집해
 *              Stage 1 헌법·산술·법령 게이트 및 Stage 2 5축 BARS 루브릭을 거쳐 포용 정합(Inclusive Synthesis)하는 인제스터.
 *
 * 실행:
 *   npm run qa:im:ref-ingest
 *   npx tsx --tsconfig tsconfig.json scripts/qa/ingest-im-ref-council.mts --promote-ssot
 *   npx tsx --tsconfig tsconfig.json scripts/qa/ingest-im-ref-council.mts --self-test
 */

import * as fs from 'node:fs';
import * as path from 'node:path';
import type { FrontierProvider } from '@/lib/qa/frontier-council';
import type {
  FrontierImCopyCouncilReply,
  SynthesizedImCopyCouncilBundle,
} from '@/lib/qa/im-copy-ref-council';

(process.env as Record<string, string | undefined>).NODE_ENV ??= 'test';
process.env.NEXT_PUBLIC_SUPABASE_URL ??= 'https://offline-im-council.supabase.co';
process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY ??= 'offline-im-council-anon-key';
process.env.SUPABASE_SERVICE_ROLE_KEY ??= 'offline-im-council-service-role-key';

const IM_COPY_REF_COUNCIL_SCHEMA_VERSION = 'cre-im-copy-ref-council/1.0' as const;

const ROOT = process.cwd();
const DEFAULT_RESPONSES_DIR = path.join(ROOT, '.data', 'im-ref-council', 'responses');
const DEFAULT_SYNTHESIZED_DIR = path.join(ROOT, '.data', 'im-ref-council', 'synthesized');
const PROMOTED_IM_REF_SSOT_PATH = path.join(
  ROOT,
  'src',
  'domain',
  'building',
  'mobile-im',
  'reference-db',
  'im-golden-references.v1.json',
);
const PROMOTED_IM_RUBRIC_SSOT_PATH = path.join(
  ROOT,
  'src',
  'domain',
  'building',
  'mobile-im',
  'reference-db',
  'im-rubric-and-judge-spec.v1.json',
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

function loadProviderRepliesFromDir(
  responsesDir: string,
  extractFn: (raw: string) => FrontierImCopyCouncilReply,
): FrontierImCopyCouncilReply[] {
  const aliases: Record<FrontierProvider, string[]> = {
    claude: ['claude'],
    chatgpt: ['chatgpt', 'openai'],
    gemini: ['gemini'],
  };
  const providers: FrontierProvider[] = ['claude', 'chatgpt', 'gemini'];
  const replies: FrontierImCopyCouncilReply[] = [];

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
    const parsed = extractFn(loadedRaw);
    replies.push({
      ...parsed,
      provider: prov,
    });
  }
  return replies;
}

function buildImSynthesisReportMarkdown(bundle: SynthesizedImCopyCouncilBundle): string {
  const byPosture: Record<string, number> = {};
  const byTier: Record<string, number> = {};
  for (const ref of bundle.references) {
    byPosture[ref.posture] = (byPosture[ref.posture] ?? 0) + 1;
    byTier[ref.priceTier] = (byTier[ref.priceTier] ?? 0) + 1;
  }

  const lines: string[] = [
    '# CREDEAL 제안서(IM) 카피 3-LLM 모범 레퍼런스 DB & 2단 채점 루브릭 포용 정합 리포트',
    '',
    `- **생성 시각**: ${bundle.synthesizedAt}`,
    `- **참여 프론티어 모델**: ${bundle.participatingProviders.join(', ')}`,
    `- **투표권 배제 구현자(CC-01)**: \`${bundle.builderExcludedFromQuorum}\``,
    '',
    '## 1. 포용 정합 요약 통계',
    `- **총 수록 모범 IM 레퍼런스**: **${bundle.stats.totalReferenceEntries}건** (시드 15건 중 ${bundle.stats.seedReferenceCount}건 + 공개 50~500억 실매물 ${bundle.stats.publicWebReferenceCount}건)`,
    `- **포스처 분포**: 임대수익형(\`income\`) ${byPosture.income ?? 0}건 · 사옥형(\`owner_occupied\`) ${byPosture.owner_occupied ?? 0}건 · 신축/개발형(\`development\`) ${byPosture.development ?? 0}건`,
    `- **가격대 분포**: 50~100억 ${byTier['50_100_eok'] ?? 0}건 · 100~250억 ${byTier['100_250_eok'] ?? 0}건 · 250~500억 ${byTier['250_500_eok'] ?? 0}건`,
    `- **통과 투자 포인트 수**: ${bundle.stats.acceptedPointCount}개 / **통과 슬라이드 해설 수**: ${bundle.stats.acceptedSlideNarrativeCount}개 / **실격 탈락**: ${bundle.stats.rejectedByHardGateCount}건`,
    `- **IM 격상·실익 변환 패턴 수록**: ${bundle.stats.imUpgradePatternCount}건`,
    `- **2/3 합의 승격 Hard-Gate 규칙**: ${bundle.stats.consensusHardRuleCount}건 (보류 자문 백로그: ${bundle.stats.advisoryRuleBacklogCount}건)`,
    '',
    '## 2. 상위 점수 모범 IM 레퍼런스 샘플 (Top 10)',
    '',
  ];

  const topRefs = [...bundle.references]
    .sort((a, b) => (b.rubricScore100 ?? 0) - (a.rubricScore100 ?? 0))
    .slice(0, 10);

  for (const ref of topRefs) {
    lines.push(
      `### [${ref.refId}] ${ref.region} · ${ref.assetLabel} (${ref.priceBand}, \`${ref.posture}\`, 점수 **${ref.rubricScore100 ?? '-'}점**, 기여: ${ref.contributedBy.join('+')})`,
    );
    ref.goldInvestmentPoints3.forEach((pt, idx) => {
      lines.push(`- **투자포인트 ${idx + 1} [${pt.axis}]**: **${pt.title}** — ${pt.body}`);
    });
    const narKeys = Object.keys(ref.slideNarratives);
    if (narKeys.length > 0) {
      lines.push(`- **수록 슬라이드 해설**: ${narKeys.join(', ')}`);
    }
    lines.push('');
  }

  if (bundle.consensusHardRules.length > 0) {
    lines.push('## 3. 2/3 합의 통과 신규 IM Hard-Gate 규칙');
    for (const r of bundle.consensusHardRules) {
      lines.push(`- **${r.ruleId} (${r.titleKo})** [동의: ${r.agreedBy.join(', ')}] — \`/${r.regexSource}/${r.regexFlags ?? 'u'}\``);
    }
    lines.push('');
  }

  if (bundle.hardGateRejectionsLog.length > 0) {
    lines.push('## 4. Stage 1 도메인 헌법·산술 게이트 자동 차단 로그');
    for (const rej of bundle.hardGateRejectionsLog.slice(0, 15)) {
      lines.push(`- \`[${rej.provider}] ${rej.targetId}\` → 위반: ${rej.violations.join(', ')}`);
    }
    lines.push('');
  }

  return lines.join('\n');
}

function buildSelfTestMockReplies(): FrontierImCopyCouncilReply[] {
  return [
    {
      schemaVersion: IM_COPY_REF_COUNCIL_SCHEMA_VERSION,
      provider: 'claude',
      modelLabel: 'claude-opus-im-self-test',
      seedRewrites: [
        {
          seedId: 'IM-SEED-11',
          goldInvestmentPoints3: [
            {
              title: '홍대입구역 도보 4분 · 2021년 외관 개선',
              body: '8m 도로 코너에 접한 1998년 준공 건물로, 2021년 외관 리모델링과 승강기 교체를 마쳐 초기 외장 수선 부담을 덜었습니다.',
              axis: 'location_physical',
            },
            {
              title: '계약 월세 합계 2,780만 원 · 렌트프리 반영',
              body: '실투자금 141억 8,000만 원 기준 실투자 수익률은 2.35%이며, 1층 연 1개월 렌트프리 반영 시 2.29% 구조입니다.',
              axis: 'lease_cashflow',
            },
            {
              title: '5개 호실 임차 운영 및 2층 공실 활용',
              body: '식당·카페·IT법인 등 5개 호실이 영업 중이며, 현재 공실인 2층은 신규 임차 조건 협의나 직접 사용으로 구성할 수 있습니다.',
              axis: 'risk_mitigation',
            },
          ],
          slideNarratives: {
            location:
              '마포구 동교동 내 홍대입구역 도보 4분 동선에 자리해 유동 수요와 오피스 통근 수요가 동시에 유입되는 상권입니다.',
            land:
              '제2종일반주거지역 대지 약 102평(337.19㎡) 코너 필지로, 개별공시지가 2017~2026 10개년 연평균 변동률 +6.2%를 기록하고 있습니다.',
          },
          dcUpgradePrincipleKo: '딜카드의 2,700만원대 구간 표현을 정밀 계약 월세 2,780만 원과 렌트프리 반영 수익률 2.29%로 격상',
        },
      ],
      imUpgradePatterns: [
        {
          posture: 'income',
          slot: 'dc_to_im_handoff',
          rawFactOrTeaserExample: '2층 공실 제외 월 임대료 2,700만원대',
          badImCopyExample: '월 임대료 2,700만원대로 안정적인 수익이 보장됩니다.',
          goodImCopyExample:
            '2층 공실 1개 층을 제외한 현행 계약 월세 합계는 2,780만 원이며, 1층 연 1개월 렌트프리 반영 시 2.29% 구조입니다.',
          rationale: '구간 표현과 보장 금칙어를 제거하고 공실·렌트프리 반영 수치를 정직하게 명시',
        },
      ],
      proposedHardGateRules: [
        {
          ruleId: 'IM-HG-TEST-01',
          titleKo: '상세 IM 내 딜카드 월세 구간어 잔존 차단',
          regexSource: '월\\s*임대료\\s*[\\d,]+만원대',
          targetSlot: 'both',
          rationale: '상세 공개 IM에서는 정확한 만 원 단위 계약 월세를 기재해야 함',
          mustBlockExamples: ['월 임대료 2,700만원대 수취'],
          mustAllowExamples: ['계약 월세 합계 2,780만 원 구조입니다.'],
        },
      ],
    },
    {
      schemaVersion: IM_COPY_REF_COUNCIL_SCHEMA_VERSION,
      provider: 'chatgpt',
      modelLabel: 'gpt-thinking-im-self-test',
      seedRewrites: [
        {
          seedId: 'IM-SEED-11',
          goldInvestmentPoints3: [
            {
              title: '홍대입구역 코너 · 승강기 교체 완료',
              body: '홍대입구역 도보 4분 거리 8m 코너 근린생활시설로 2021년 외관 리모델링 및 승강기 교체가 완료된 자산입니다.',
              axis: 'location_physical',
            },
            {
              title: '보증금 3억 2,000만 원 · 월세 2,780만 원',
              body: '실투자 수익률 2.35%에 1층 연 1개월 렌트프리 반영 시 2.29%이며, 2층 공실 1개 층의 추가 임대 여지가 남아 있습니다.',
              axis: 'lease_cashflow',
            },
            {
              title: '식음·디자인·IT 다업종 층별 분산',
              body: '지하 1층부터 지상 6층까지 단일 업종 편중 없이 5개 임차인이 층별로 분산 입주해 운영 중입니다.',
              axis: 'occupancy_handover',
            },
          ],
        },
      ],
      proposedHardGateRules: [
        {
          ruleId: 'IM-HG-TEST-01',
          titleKo: '상세 IM 내 딜카드 월세 구간어 잔존 차단',
          regexSource: '월\\s*임대료\\s*[\\d,]+만원대',
          targetSlot: 'both',
          rationale: '상세 IM 구간어 차단 합의',
          mustBlockExamples: ['월 임대료 3,100만원대'],
          mustAllowExamples: ['계약 월세 합계 2,780만 원 구조입니다.'],
        },
      ],
    },
  ];
}

async function main() {
  const {
    extractImCouncilReplyJson,
    synthesizeImCopyCouncilReplies,
    verifyImCopyCouncilSterility,
  } = await import('@/lib/qa/im-copy-ref-council');

  const opts = parseCliOptions(process.argv.slice(2));

  if (opts.selfTest) {
    const mockBundle = synthesizeImCopyCouncilReplies({
      replies: buildSelfTestMockReplies(),
      builderProvider: 'none',
    });
    const sterility = verifyImCopyCouncilSterility([
      { where: 'self-test-im-bundle.json', text: JSON.stringify(mockBundle, null, 2) },
    ]);
    if (!sterility.passed || mockBundle.stats.totalReferenceEntries < 1 || mockBundle.stats.consensusHardRuleCount < 1) {
      throw new Error(`IM SELF-TEST FAILED: sterility=${sterility.passed}, stats=${JSON.stringify(mockBundle.stats)}`);
    }
    console.log('=== qa:im:ref-ingest --self-test PASS ===');
    console.log(JSON.stringify(mockBundle.stats, null, 2));
    return;
  }

  const replies = loadProviderRepliesFromDir(opts.responsesDir, extractImCouncilReplyJson);
  if (replies.length === 0) {
    console.log(`[INFO] ${opts.responsesDir} 에 수집된 프론티어 응답 파일(claude/chatgpt/gemini)이 아직 없습니다.`);
    console.log('먼저 npm run qa:im:ref-kit 로 생성된 프롬프트를 실행해 응답을 저장하거나 --self-test 로 파이프라인을 검증하세요.');
    return;
  }

  const bundle = synthesizeImCopyCouncilReplies({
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
      imUpgradePatterns: bundle.imUpgradePatterns,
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

  const reportMd = buildImSynthesisReportMarkdown(bundle);

  const sterility = verifyImCopyCouncilSterility([
    { where: 'im-golden-reference-db.json', text: referenceDbJson },
    { where: 'im-rubric-and-judge-spec.json', text: rubricSpecJson },
    { where: 'IM_SYNTHESIS_REPORT.md', text: reportMd },
  ]);
  if (!sterility.passed) {
    throw new Error(
      `CC-05 STERILITY FAILED on synthesized IM output (${sterility.hits.length} hits): ${JSON.stringify(sterility.hits.slice(0, 5))}`,
    );
  }

  fs.mkdirSync(opts.outDir, { recursive: true });
  fs.writeFileSync(path.join(opts.outDir, 'im-golden-reference-db.json'), referenceDbJson, 'utf8');
  fs.writeFileSync(path.join(opts.outDir, 'im-rubric-and-judge-spec.json'), rubricSpecJson, 'utf8');
  fs.writeFileSync(path.join(opts.outDir, 'IM_SYNTHESIS_REPORT.md'), reportMd, 'utf8');

  if (opts.promoteSsot) {
    fs.mkdirSync(path.dirname(PROMOTED_IM_REF_SSOT_PATH), { recursive: true });
    fs.writeFileSync(PROMOTED_IM_REF_SSOT_PATH, referenceDbJson, 'utf8');
    fs.writeFileSync(PROMOTED_IM_RUBRIC_SSOT_PATH, rubricSpecJson, 'utf8');
    console.log(`[PROMOTED IM SSoT] -> ${path.relative(ROOT, PROMOTED_IM_REF_SSOT_PATH)}`);
    console.log(`[PROMOTED IM RUBRIC SSoT] -> ${path.relative(ROOT, PROMOTED_IM_RUBRIC_SSOT_PATH)}`);
  }

  console.log('=== qa:im:ref-ingest COMPLETE (CC-05 Sterility: 0 hits) ===');
  console.log(`Providers loaded: ${bundle.participatingProviders.join(', ')}`);
  console.log(
    `References synthesized: ${bundle.stats.totalReferenceEntries} (seeds=${bundle.stats.seedReferenceCount}, public50_500eok=${bundle.stats.publicWebReferenceCount}), rejectedByHardGate=${bundle.stats.rejectedByHardGateCount}`,
  );
  console.log(`Out Dir: ${opts.outDir}`);
}

main().catch((err) => {
  console.error('INGEST_IM_REF_COUNCIL_FAILED:', err);
  process.exit(1);
});
