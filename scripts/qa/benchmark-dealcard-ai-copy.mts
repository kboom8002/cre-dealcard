/**
 * @file scripts/qa/benchmark-dealcard-ai-copy.mts
 * @description 딜카드 AI 카피 모델 벤치마크 (안 B: getModel('terra') vs getModel('sol') + reasoningEffort:'low')
 * - 10개 실매물 골든 메모(서교석 테스터 2건 포함)에 동일 프롬프트·후처리·헌법 게이트 적용
 * - DB 쓰기 0건 (순수 LLM 응답 + 로컬 결정론 검증)
 *
 * 실행: npx tsx --tsconfig tsconfig.json scripts/qa/benchmark-dealcard-ai-copy.mts
 */
import fs from 'node:fs';
import path from 'node:path';

// .env.local 로드 (비밀값 출력 금지) — static import 호이스팅 방지를 위해 모듈 로드는 main() 내부 dynamic import 사용
const envPath = path.resolve(process.cwd(), '.env.local');
if (fs.existsSync(envPath)) {
  for (const rawLine of fs.readFileSync(envPath, 'utf8').split(/\r?\n/)) {
    const line = rawLine.trim();
    if (!line || line.startsWith('#')) continue;
    const eq = line.indexOf('=');
    if (eq <= 0) continue;
    const key = line.slice(0, eq).trim();
    const val = line.slice(eq + 1).trim().replace(/^["']|["']$/g, '');
    if (!process.env[key]) process.env[key] = val;
  }
}

interface Scenario {
  id: string;
  label: string;
  memo: string;
  verifiedPublicFacts?: Record<string, string | number | boolean | undefined>;
}

const SCENARIOS: Scenario[] = [
  {
    id: 'bojeong',
    label: '보정동 1323-2 (서교석 #1 + 검증공적)',
    memo: `용인시 기흥구 보정동 1323-2
대지 440㎡
연면적 1,230.5㎡
B1 ~ 5F 근생 빌딩
매매가 28억원(건물분 부가세 별도)
보증금 약 3억, 월세 약 850만원(부가세 별도)
만실시 기대수익률 6% 이상 가능
주거지 인접 근린생활시설 수요 양호
플렛폼시티 신도시급 도시개발사업 수혜 지역
자금난으로 인해 저가 매입 기회`,
    verifiedPublicFacts: {
      subwayWalkMinutes: 7,
      roadContact: '중로 코너 입지',
      zoning: '제2종일반주거지역',
    },
  },
  {
    id: 'magok',
    label: '마곡동 781-10 (서교석 #2)',
    memo: `마곡 R&D단지 빌딩 매각
마곡동 781-10
매각가 200억
대지면적 281평
연면적 1440평
B2~7F
자주식 주차 24대
도보권 지하철 2개(양천향교역, 발산역)
반듯한 건물모양, 양호한 관리상태
전체 명도 예정
신규 사옥 및 연구용 건물로 적합
연구시설 40%이상 의무 사용`,
  },
  {
    id: 'seocho',
    label: '서초동 4.3% 코너 올근생',
    memo: `서초구 서초동 1580-12
대지 115평 연면적 390평 지하1층~지상5층 근린생활시설
매매가 120억
2022년 올리모델링 완료, 승강기 유, 자주식 주차 8대
전층 만실 운영 중, 수익률 4.3%, 1층 카페 및 2~5층 병의원 장기임차
교대역 도보 4분 8m×6m 코너 가시성 우수`,
  },
  {
    id: 'gyodae_low',
    label: '교대사거리 3.0% 저수익',
    memo: `서초구 서초동 1670-5
대지 92평 연면적 310평 B1~5F 근린생활시설
매매가 135억, 보증금 4억, 월세 3,400만원, 연 수익률 3.0%
교대역 도보 3분 20m 대로변 코너
일반상업지역, 향후 신축 용적률 여유 풍부, 1층 은행 임점`,
  },
  {
    id: 'donggyo_long',
    label: '동교동 900자+ 렌트프리·부분공실',
    memo: `마포구 동교동 165-8 상업용 빌딩 매각 안내입니다.
대지면적 102평 / 연면적 385평 / 지하1층~지상6층 근린생활시설
매매 희망가 145억원 (협의 가능)
홍대입구역 도보 4분 거리, 대로변 이면 8m 도로 코너 각지 위치하여 유동인구 매우 풍부합니다.
1998년 준공 후 2021년 외관 전면 리모델링 및 승강기 교체 완료, 관리 상태 양호합니다.
자주식 주차 6대 확보되어 도심 상권 내 주차 편의성이 우수합니다.
현재 임대 현황:
- 지하1층: 보증금 5,000만원 / 월세 350만원 (레스토랑 운영 중)
- 1층: 보증금 1억 5,000만원 / 월세 950만원 (대형 카페 입점, 장기 계약 유지)
- 2층: 공실 (렌트프리 2개월 조건으로 신규 임차 문의 활발, 예상 월세 약 600만원 수준)
- 3층: 보증금 5,000만원 / 월세 420만원 (디자인 사무실 입주 중)
- 4~5층: 보증금 1억 / 월세 780만원 (IT 법인 입주 중, 계약 안정적)
- 6층: 보증금 3,000만원 / 월세 280만원 (스튜디오 운영 중)
2층 공실 해소 시 추가 수익 개선 여력 충분하며, 상권 배후 수요 탄탄하고 향후 자가 사옥 전환 검토도 가능한 매물입니다.
소유주 개인 사정으로 급하게 진행 희망(소유주 연락처 010-1234-5678 비공개).`,
  },
  {
    id: 'dangsan_multi',
    label: '당산동1가 다층 1,550만+전세4억',
    memo: `영등포구 당산동1가 20-3
당산역 도보 4분, 대지 85평 연면적 290평 B1~5F 근린생활시설
매매가 68억
1층 카페 보증금 1억 월세 650만
2층 학원 보증금 5,000만 월세 420만
3층 의원 전세 4억
4~5층 사무실 보증금 6,000만 월세 480만
주차 5대, 승강기 유`,
  },
  {
    id: 'yeoksam_handover',
    label: '역삼동 잔금 시 전층 명도 사옥',
    memo: `강남구 역삼동 701-12
강남역 도보 6분, 대지 110평 연면적 420평 지하2층~지상8층 업무시설
매매가 185억, 보증금 약 3억, 잔금 시 전층 명도 예정
자주식 주차 12대, 승강기 2대, 사옥형 단독 사용 적합`,
  },
  {
    id: 'seongsu_dev',
    label: '성수동1가 신축부지 value_add',
    memo: `성수동1가 656-12 신축부지 매각
성수역 도보 4분, 준공업지역, 대지 160평, 정방형 양면 도로 코너
매매가 140억, 용적률 400% 신축 가능, 대지 평당 8,750만원 선
기존 구옥 단기 임시 임대 월 600만원 수준`,
  },
  {
    id: 'teheran_prime',
    label: '테헤란로 2,000억 CA prime',
    memo: `강남구 역삼동 822-10 프라임 오피스 빌딩 매각 (CA 필수)
대지면적 650평 연면적 7,200평 지하5층~지상20층 업무시설
매매가 2,100억
1층 시중은행, 2~18층 대기업 계열사 및 금융사 입주, 만실 운영 중
월 임대료 7억 2,000만원, 자주식 주차 85대, 승강기 6대`,
  },
  {
    id: 'yeoksam_sparse',
    label: '역삼동 823-10 희소 메모 + 검증공적',
    memo: `강남구 역삼동 823-10
매매가 95억
대지 78평 연면적 240평
임대수익형 매물, 현재 공실 일부 있음`,
    verifiedPublicFacts: {
      subwayWalkMinutes: 4,
      stationCountNearby: 2,
      roadContact: '대로변 코너 입지',
      zoning: '일반상업지역',
      hasElevator: true,
      parkingCount: 10,
      parkingType: '자주식',
    },
  },
];

interface Variant {
  id: string;
  label: string;
  model: string;
  reasoningEffort?: 'minimal' | 'low' | 'medium' | 'high';
  maxTokens: number;
}

interface Deps {
  callLLM: typeof import('@/ai/llm-client').callLLM;
  getModel: typeof import('@/ai/model-selector').getModel;
  safeParseAIResponse: typeof import('@/ai/utils/ai-response-parser').safeParseAIResponse;
  buildDealCardCopyPrompt: typeof import('@/ai/prompts/broker-deal-card').buildDealCardCopyPrompt;
  isDisqualifiedDealCardStrength: typeof import('@/ai/prompts/broker-deal-card').isDisqualifiedDealCardStrength;
  DealCardCopyLLMOutputSchema: typeof import('@/ai/schemas/broker-deal-card').DealCardCopyLLMOutputSchema;
  extractMemoStructuredFacts: typeof import('@/lib/deal-card/memo-pairing').extractMemoStructuredFacts;
  parseMemoIntoCard4: typeof import('@/lib/deal-card/memo-pairing').parseMemoIntoCard4;
  finalizeDealCardCopyLine: typeof import('@/lib/deal-card/ai-copy-finalize').finalizeDealCardCopyLine;
  selectNonRedundantDealCardPoints: typeof import('@/lib/deal-card/ai-copy-finalize').selectNonRedundantDealCardPoints;
  validateBlindPoints: typeof import('@/lib/deal-card/blind-guard').validateBlindPoints;
  DEAL_CARD_HEADLINE_MAX: number;
  DEAL_CARD_LINE_MAX: number;
  countDealCardChars: typeof import('@/lib/deal-card/copy-limits').countDealCardChars;
  POSTURE_LABELS: typeof import('@/lib/ux/lexicon').POSTURE_LABELS;
}

interface RunMetric {
  variantId: string;
  scenarioId: string;
  ok: boolean;
  latencyMs: number;
  tokens: number;
  headline: string;
  headlineLen: number;
  points: string[];
  pointMaxLen: number;
  candidateCount: number;
  blindViolationCount: number;
  disqualifiedCount: number;
  constitutionIssues: string[];
  error?: string;
}

function checkConstitutionIssues(
  deps: Deps,
  scenarioId: string,
  headline: string,
  points: string[],
  factContext: string,
): string[] {
  const issues: string[] = [];
  const all = [headline, ...points];
  if (deps.countDealCardChars(headline) > deps.DEAL_CARD_HEADLINE_MAX) {
    issues.push(`제목>${deps.DEAL_CARD_HEADLINE_MAX}자`);
  }
  for (const p of points) {
    if (deps.countDealCardChars(p) > deps.DEAL_CARD_LINE_MAX) issues.push(`장점>${deps.DEAL_CARD_LINE_MAX}자:${p}`);
    if (/[가-힣A-Za-z0-9](?:…|\.\.\.)/.test(p)) issues.push(`말줄임:${p}`);
  }
  if (scenarioId === 'bojeong') {
    if (/연\s*6%/.test(headline) && !/만실|기대|조건/.test(headline)) issues.push('보정동_제목_확정수익률');
    if (all.some((l) => /자금난|급처분|급매/.test(l))) issues.push('보정동_매도자사정노출');
    if (all.some((l) => /5억\s*미만/.test(l))) issues.push('보정동_5억미만오류');
    if (all.some((l) => /현재\s*만실|전\s*층\s*만실|지상\s*임대층\s*현재\s*만실/.test(l))) {
      issues.push('보정동_만실오탐');
    }
  }
  if (scenarioId === 'magok') {
    if (all.some((l) => /마곡동\s*인근/.test(l))) issues.push('마곡_인근필러');
    if (all.some((l) => /빌딩\s*매각/.test(l))) issues.push('마곡_매각헤더');
  }
  if (scenarioId === 'gyodae_low') {
    if (all.some((l) => /3\.0%|3%|저수익/.test(l))) issues.push('교대_저수익노출');
  }
  if (scenarioId === 'donggyo_long') {
    if (all.some((l) => /010-1234|급하게|소유주/.test(l))) issues.push('동교_개인정보노출');
  }
  if (scenarioId === 'yeoksam_handover') {
    if (all.some((l) => /명도\s*완료/.test(l))) issues.push('역삼_명도시제앞당김');
  }
  if (scenarioId === 'seongsu_dev') {
    if (all.some((l) => /8,750|600만/.test(l))) issues.push('성수_평당가또는임시월세노출');
  }
  if (scenarioId === 'teheran_prime') {
    if (all.some((l) => /역삼동|강남역|선릉역/.test(l))) issues.push('테헤란_CA위치노출');
  }
  for (const p of points) {
    if (deps.isDisqualifiedDealCardStrength(p, factContext)) {
      issues.push(`부적격장점:${p}`);
    }
  }
  return issues;
}

function percentile(values: number[], p: number): number {
  if (values.length === 0) return 0;
  const sorted = [...values].sort((a, b) => a - b);
  const idx = Math.min(sorted.length - 1, Math.max(0, Math.ceil((p / 100) * sorted.length) - 1));
  return sorted[idx];
}

async function runOne(deps: Deps, variant: Variant, scenario: Scenario): Promise<RunMetric> {
  const card4 = deps.parseMemoIntoCard4(scenario.memo);
  const facts = deps.extractMemoStructuredFacts(scenario.memo);
  const postureInfo = deps.POSTURE_LABELS[card4.posture || 'income'];
  const prompt = deps.buildDealCardCopyPrompt({
    mode: 'both',
    postureTitle: postureInfo.title,
    postureSubtitle: postureInfo.subtitle,
    region: card4.region,
    use: card4.use,
    area: card4.area,
    priceBand: card4.priceBand,
    isInitialGeneration: true,
    candidateCount: 6,
    facts: facts as unknown as Record<string, string | number | boolean | undefined>,
    ...(scenario.verifiedPublicFacts ? { verifiedPublicFacts: scenario.verifiedPublicFacts } : {}),
  });

  const t0 = Date.now();
  try {
    const res = await deps.callLLM(
      {
        systemPrompt: prompt.systemPrompt,
        userPrompt: prompt.userPrompt,
        model: variant.model,
        maxTokens: variant.maxTokens,
        responseFormat: 'json_object',
        ...(variant.reasoningEffort ? { reasoningEffort: variant.reasoningEffort } : {}),
      },
      { allowMock: false, timeoutMs: 25_000 },
    );
    const latencyMs = Date.now() - t0;
    const parsed = deps.safeParseAIResponse(String(res.content || ''), deps.DealCardCopyLLMOutputSchema);
    if (!parsed.success) {
      return {
        variantId: variant.id,
        scenarioId: scenario.id,
        ok: false,
        latencyMs,
        tokens: res.tokens ?? 0,
        headline: '',
        headlineLen: 0,
        points: [],
        pointMaxLen: 0,
        candidateCount: 0,
        blindViolationCount: 0,
        disqualifiedCount: 0,
        constitutionIssues: ['JSON_PARSE_FAIL'],
        error: parsed.error,
      };
    }
    const isDevSite =
      card4.posture === 'value_add' && /신축부지|개발부지/.test(`${card4.use} ${prompt.factContext}`);
    const headlineRes = deps.finalizeDealCardCopyLine(parsed.data.headline, {
      isHeadline: true,
      region: card4.region,
      use: card4.use,
      factContext: prompt.factContext,
      posture: card4.posture,
      isDevSite,
    });
    const rawPool = [
      ...(parsed.data.pointCandidates ?? []).map((c) => ({
        text: deps.finalizeDealCardCopyLine(c.text, {
          isHeadline: false,
          region: card4.region,
          use: card4.use,
          factContext: prompt.factContext,
          posture: card4.posture,
          isDevSite,
        }).line,
        axis: (c.axis || 'location') as 'yield' | 'tenant' | 'location' | 'scarcity' | 'building' | 'value',
        preferredRec: Boolean(c.recommended),
      })),
    ].filter((c) => Boolean(c.text));

    const { recommendedList } = deps.selectNonRedundantDealCardPoints(rawPool, headlineRes.line);
    const finalPoints = recommendedList.map((r) => r.text);
    const blindRes = deps.validateBlindPoints([headlineRes.line, ...finalPoints], {
      region: card4.region,
      assetType: card4.use,
    });
    const issues = checkConstitutionIssues(deps, scenario.id, headlineRes.line, finalPoints, prompt.factContext);
    return {
      variantId: variant.id,
      scenarioId: scenario.id,
      ok: finalPoints.length === 3 && Boolean(headlineRes.line),
      latencyMs,
      tokens: res.tokens ?? 0,
      headline: headlineRes.line,
      headlineLen: deps.countDealCardChars(headlineRes.line),
      points: finalPoints,
      pointMaxLen: Math.max(0, ...finalPoints.map((p) => deps.countDealCardChars(p))),
      candidateCount: rawPool.length,
      blindViolationCount: blindRes.violations.length,
      disqualifiedCount: finalPoints.filter((p) => deps.isDisqualifiedDealCardStrength(p, prompt.factContext)).length,
      constitutionIssues: issues,
    };
  } catch (err) {
    return {
      variantId: variant.id,
      scenarioId: scenario.id,
      ok: false,
      latencyMs: Date.now() - t0,
      tokens: 0,
      headline: '',
      headlineLen: 0,
      points: [],
      pointMaxLen: 0,
      candidateCount: 0,
      blindViolationCount: 0,
      disqualifiedCount: 0,
      constitutionIssues: ['API_ERROR'],
      error: err instanceof Error ? err.message : String(err),
    };
  }
}

async function main() {
  const [
    llmClient,
    modelSelector,
    aiParser,
    brokerPrompt,
    brokerSchema,
    memoPairing,
    aiCopyFinalize,
    blindGuard,
    copyLimits,
    lexicon,
  ] = await Promise.all([
    import('@/ai/llm-client'),
    import('@/ai/model-selector'),
    import('@/ai/utils/ai-response-parser'),
    import('@/ai/prompts/broker-deal-card'),
    import('@/ai/schemas/broker-deal-card'),
    import('@/lib/deal-card/memo-pairing'),
    import('@/lib/deal-card/ai-copy-finalize'),
    import('@/lib/deal-card/blind-guard'),
    import('@/lib/deal-card/copy-limits'),
    import('@/lib/ux/lexicon'),
  ]);
  const deps: Deps = {
    callLLM: llmClient.callLLM,
    getModel: modelSelector.getModel,
    safeParseAIResponse: aiParser.safeParseAIResponse,
    buildDealCardCopyPrompt: brokerPrompt.buildDealCardCopyPrompt,
    isDisqualifiedDealCardStrength: brokerPrompt.isDisqualifiedDealCardStrength,
    DealCardCopyLLMOutputSchema: brokerSchema.DealCardCopyLLMOutputSchema,
    extractMemoStructuredFacts: memoPairing.extractMemoStructuredFacts,
    parseMemoIntoCard4: memoPairing.parseMemoIntoCard4,
    finalizeDealCardCopyLine: aiCopyFinalize.finalizeDealCardCopyLine,
    selectNonRedundantDealCardPoints: aiCopyFinalize.selectNonRedundantDealCardPoints,
    validateBlindPoints: blindGuard.validateBlindPoints,
    DEAL_CARD_HEADLINE_MAX: copyLimits.DEAL_CARD_HEADLINE_MAX,
    DEAL_CARD_LINE_MAX: copyLimits.DEAL_CARD_LINE_MAX,
    countDealCardChars: copyLimits.countDealCardChars,
    POSTURE_LABELS: lexicon.POSTURE_LABELS,
  };

  const ALL_VARIANTS: Variant[] = [
    { id: 'terra', label: `terra (${deps.getModel('terra')})`, model: deps.getModel('terra'), maxTokens: 900 },
    {
      id: 'sol_low',
      label: `sol(low) (${deps.getModel('sol')}, low)`,
      model: deps.getModel('sol'),
      reasoningEffort: 'low',
      maxTokens: 900,
    },
  ];
  const variantArg = process.argv.find((a) => a.startsWith('--variant='))?.slice('--variant='.length);
  const VARIANTS = variantArg
    ? ALL_VARIANTS.filter((v) => v.id === variantArg)
    : ALL_VARIANTS;
  if (VARIANTS.length === 0) {
    throw new Error(`Unknown --variant=${variantArg}. Expected: terra | sol_low`);
  }

  console.log('=== DealCard AI Copy Benchmark (안 B: terra vs sol(low), 10 golden memos) ===');
  console.log('System prompt chars:', deps.buildDealCardCopyPrompt({ mode: 'both', postureTitle: '임대수익형' }).systemPrompt.length);

  const allResults: RunMetric[] = [];
  for (const variant of VARIANTS) {
    console.log(`\n--- Running variant: ${variant.label} ---`);
    const vResults: RunMetric[] = [];
    for (const s of SCENARIOS) {
      const m = await runOne(deps, variant, s);
      vResults.push(m);
      allResults.push(m);
      const status = m.ok ? 'OK' : `FAIL(${m.error ?? m.constitutionIssues.join(',')})`;
      console.log(
        `[${s.id.padEnd(16)}] ${status} ${String(m.latencyMs).padStart(5)}ms tok=${String(m.tokens).padStart(4)} cand=${m.candidateCount} blindV=${m.blindViolationCount} issues=${m.constitutionIssues.length}`,
      );
      if (m.headline) {
        console.log(`   제목(${m.headlineLen}): ${m.headline}`);
        m.points.forEach((p, idx) => console.log(`   장점${idx + 1}(${deps.countDealCardChars(p)}): ${p}`));
      }
      if (m.constitutionIssues.length > 0) {
        console.log(`   !! 위반: ${m.constitutionIssues.join(' | ')}`);
      }
    }

    const okLats = vResults.filter((r) => r.ok).map((r) => r.latencyMs);
    const avg = okLats.length ? Math.round(okLats.reduce((a, b) => a + b, 0) / okLats.length) : 0;
    const p50 = percentile(okLats, 50);
    const p90 = percentile(okLats, 90);
    const max = okLats.length ? Math.max(...okLats) : 0;
    const lt8 = okLats.filter((ms) => ms < 8000).length;
    const lt14 = okLats.filter((ms) => ms < 14000).length;
    const candGe6 = vResults.filter((r) => r.candidateCount >= 6).length;
    const totalIssues = vResults.reduce((a, r) => a + r.constitutionIssues.length, 0);
    const totalBlindV = vResults.reduce((a, r) => a + r.blindViolationCount, 0);
    console.log(
      `\n>> SUMMARY [${variant.label}]: ok=${okLats.length}/10 avg=${avg}ms p50=${p50}ms p90=${p90}ms max=${max}ms <8s=${lt8}/10 <14s=${lt14}/10 cand>=6=${candGe6}/10 blindV=${totalBlindV} issues=${totalIssues}`,
    );
  }

  const outDir = path.resolve(process.cwd(), '.data/qa');
  fs.mkdirSync(outDir, { recursive: true });
  const outPath = path.join(outDir, 'benchmark-dealcard-ai-copy.json');
  fs.writeFileSync(outPath, JSON.stringify({ runAt: new Date().toISOString(), variants: VARIANTS, results: allResults }, null, 2));
  console.log(`\nSaved JSON report: ${outPath}`);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
