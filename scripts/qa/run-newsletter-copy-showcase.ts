/**
 * @file scripts/qa/run-newsletter-copy-showcase.ts
 * @description 부동산 뉴스(매거진) 구성·카피 상용화 골든 평가 및 가시적 쇼케이스 리포트 생성기 (`npm run ppgt:newsletter`).
 *
 * 기능 ($0 오프라인 결정론 실행):
 *  1. 10대 이중 행위자 페르소나(`NL-MG-01~06` 중개사/운영 + `NL-RD-01~04` 독자 눈높이) R1/R2 채점
 *  2. 봉인 홀드아웃(`NL-RD-02` 60대 건물주 간편판 · `NL-MG-06` 대표 중개사 발행 관문) 및 양·음성 대조군 검증
 *  3. 일반판 vs 60대 간편판, 긍정 vs 중립 vs 보수 매물 브릿지, 이메일 프리헤더·카카오 알림톡 첫 60자 훅 실제 문장 쇼케이스 산출
 */

import fs from 'node:fs';
import path from 'node:path';
import * as dotenv from 'dotenv';

dotenv.config({ path: path.resolve(process.cwd(), '.env.local') });
dotenv.config({ path: path.resolve(process.cwd(), '.env') });
if (!process.env.NEXT_PUBLIC_SUPABASE_URL) {
  process.env.NEXT_PUBLIC_SUPABASE_URL = 'https://offline-showcase.supabase.co';
}
if (!process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY) {
  process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY = 'offline-showcase-anon-key';
}

const OUT_DIR = path.resolve(process.cwd(), 'artifacts/qa/ppgt-newsletter');

async function main() {
  const { adaptBuildingToMagazineDeal } = await import('../../src/domain/magazine/deal-adapter');
  const {
    buildMobileLead60CharHook,
    evaluateCounterfactualStanceDiscrimination,
    evaluateNewsletterEditorialCraft,
    glossStandardReaderCopy,
  } = await import('../../src/domain/magazine/editorial-copy-contract');
  const { renderMagazineEmail, renderMagazineKakaoText } = await import(
    '../../src/domain/magazine/email-template'
  );
  const { humanizeBuyerCopy } = await import('../../src/domain/magazine/issue-clustering');
  const { buildDefaultMonthlyGraphicPair } = await import(
    '../../src/domain/magazine/monthly-stats-hydration'
  );
  const {
    NEWSLETTER_DUAL_ACTOR_PERSONAS,
    NEWSLETTER_SEALED_HOLDOUT_IDS,
    buildNewsletterMetricsFromEdition,
    rankNewsletterPpgtBacklog,
    scoreNewsletterPpgtRun,
    verifyNewsletterAntiSycophancyControls,
    verifyNewsletterCopyControlPairs,
  } = await import('../../src/lib/qa/newsletter-ppgt-personas');
  const { buildNewsletterCopyReviewPacks } = await import(
    '../../src/lib/qa/newsletter-copy-review-pack'
  );

  const buildShowcaseEditions = () => {
  const baseIssues = [
    {
      id: 'show-1',
      channel: 'real_estate',
      title: '강남·성수 역세권 근생 빌딩 실수요 거래 회복세',
      brief:
        '강남·성수 50억~100억대 근생 빌딩을 중심으로 사옥 겸용 실수요 문의가 전월 대비 늘었습니다. 매수 검토 시 기존 임차인의 잔여 계약 기간과 임대료 수준을 함께 확인하시면 유리합니다.',
      source: '한국경제',
    },
    {
      id: 'show-2',
      channel: 'economy_finance',
      title: '한은 기준금리 동결 속 담보대출 금리 우대폭 차별화',
      brief:
        '시중은행 빌딩 담보대출 금리가 담보인정비율(LTV)과 차주 조건에 따라 분화되고 있습니다. 잔금 전 부채상환비율(DSCR) 여력과 은행별 우대 조건을 미리 비교해 현금흐름을 점검하세요.',
      source: '매일경제',
    },
    {
      id: 'show-3',
      channel: 'commercial_trend',
      title: '병의원·약국 업종 역세권 코너 건물 장기 임차 선호',
      brief:
        '피부과·약국 등 메디컬 업종의 핵심 상권 1~3층 임차 수요가 꾸준히 이어집니다. 승강기 유무와 출입구 가시성을 확보하면 공실 위험을 낮추고 안정적인 월세를 유지하기 좋습니다.',
      source: '서울경제',
    },
    {
      id: 'show-4',
      channel: 'tax_wealth',
      title: '꼬마빌딩 증여·상속 감정평가 기준 사전 점검 필수',
      brief:
        '수익형 빌딩 승계 시 감정평가 기준에 따라 예상 세액 차이가 크게 벌어집니다. 계약 전 개인·법인 명의 유불리와 과거 대수선 공사비 증빙을 미리 챙기시는 것이 안전합니다.',
      source: '조선비즈',
    },
    {
      id: 'show-5',
      channel: 'culture_lifestyle',
      title: '노후 근생 외관 리모델링으로 우량 오피스 임차 유치',
      brief:
        '신축 공사비 부담 속에 준공 25년 이상 건물의 외벽·출입구 수선이 실속형 대안으로 부상했습니다. 시설 보수비(CapEx) 투입 대비 예상 임대료 상승 폭을 보수적으로 따져보시기 바랍니다.',
      source: '헤럴드경제',
    },
  ];

  const makeDealForStance = (
    stance: 'positive' | 'neutral' | 'negative',
    marketTemp: string,
    formatMode: 'standard' | 'simple' = 'standard',
  ) =>
    adaptBuildingToMagazineDeal({
      building: {
        id: '44444444-4444-4444-8444-444444444488',
        raw_address: '서울특별시 강남구 역삼동 736-12',
        area_signal: '역삼역 도보 4분',
        asset_type: '근린생활시설',
        price_band: '68억 원',
        status: 'public_signal_ready',
        layers: {
          depositWon: 400_000_000,
          monthlyRentWon: 24_000_000,
          noiCapRate: 4.35,
          zoning: '제2종일반주거지역',
        },
      },
      imDoc: null,
      editionContext: { toneStance: stance, marketTemp, formatMode },
    });

  const standardMonthly = {
    schemaVersion: 1,
    kind: 'monthly',
    format: 'standard',
    headline: '12월 강남·성수 중소형 빌딩 선별 매수세와 대출 조건 점검',
    briefing: glossStandardReaderCopy(
      [
        '• 금리 동결 이후 강남·성수 역세권 근생 빌딩을 중심으로 실수요 문의가 회복되고 있습니다.',
        '• NOI 기준 Cap Rate 4.3% 내외와 LTV 한도 충족 여부가 실거래 성사를 가르고 있습니다.',
        '• 추격 매수보다 주변 실거래 단가와 기존 임차인 만기 일정을 대조해 선별 접근하시기 바랍니다.',
      ].join('\n'),
    ),
    market_temp: '선별 매수',
    unitIssues: baseIssues,
    monthlyCharts: buildDefaultMonthlyGraphicPair('gbd', 'molit_bok').map((ch, idx) => ({
      ...ch,
      brokerNote:
        idx === 0
          ? '전월 대비 역세권 소형 오피스 공실률이 2%대 후반으로 방어되며 우량 임차 수요가 유지됩니다.'
          : '기준금리 동결 이후 전월 대비 50억~100억대 실수요 선별 거래가 완만히 증가하는 흐름입니다.',
    })),
    featured_deals: [
      {
        id: '44444444-4444-4444-8444-444444444488',
        title: '역삼역 도보 4분 코너 근생 빌딩',
        address: '서울특별시 강남구 역삼동',
        priceWon: 6_800_000_000,
        investmentPoint: makeDealForStance('neutral', '선별 매수', 'standard').investmentPoint,
      },
    ],
  };

  const positiveWeekly = {
    ...standardMonthly,
    kind: 'weekly',
    headline: '이번 주 강남·성수 역세권 빌딩 거래 회복세와 대수선 가치 제고',
    briefing: glossStandardReaderCopy(
      [
        '• 역세권 코너 근생 빌딩으로 사옥·임대 겸용 매수 문의가 뚜렷이 유입되고 있습니다.',
        '• NOI 기준 Cap Rate 4.35% 수준 자산의 거래 체결 속도가 빨라지는 모습입니다.',
        '• 외관 개선과 임대 재구성 여력이 있는 자산을 선제적으로 비교 점검하시기 바랍니다.',
      ].join('\n'),
    ),
    market_temp: '적극 매수',
    featured_deals: [
      {
        ...standardMonthly.featured_deals[0],
        investmentPoint: makeDealForStance('positive', '적극 매수', 'standard').investmentPoint,
      },
    ],
  };

  const negativeWeekly = {
    ...standardMonthly,
    kind: 'weekly',
    headline: '이번 주 이면 상권 공실 경계와 보수적 현금흐름 방어 점검',
    briefing: glossStandardReaderCopy(
      [
        '• 대출 심사 선별 기조와 이면 상권 공실 부담으로 신중한 관망세가 이어지고 있습니다.',
        '• DSCR 여력과 NOI 방어력이 검증된 역세권 자산 위주로만 제한적 거래가 이뤄집니다.',
        '• 예상 공실 기간과 이자 비용을 보수적으로 반영해 현금흐름 안전마진을 우선 확인하세요.',
      ].join('\n'),
    ),
    market_temp: '관망',
    featured_deals: [
      {
        ...standardMonthly.featured_deals[0],
        investmentPoint: makeDealForStance('negative', '관망', 'standard').investmentPoint,
      },
    ],
  };

  const simple60sEdition = {
    schemaVersion: 1,
    kind: 'weekly',
    format: 'simple',
    headline: humanizeBuyerCopy('역세권 우량 상가빌딩 실수요 문의와 임대차·대출 점검 포인트'),
    briefing: humanizeBuyerCopy(standardMonthly.briefing),
    market_temp: '선별 매수',
    unitIssues: baseIssues.slice(0, 3).map((u) => ({
      ...u,
      title: humanizeBuyerCopy(u.title),
      brief: humanizeBuyerCopy(u.brief),
    })),
    featured_deals: [
      {
        ...standardMonthly.featured_deals[0],
        investmentPoint: makeDealForStance('neutral', '선별 매수', 'simple').investmentPoint,
      },
    ],
  };

  return { standardMonthly, positiveWeekly, negativeWeekly, simple60sEdition };
  };

  const { standardMonthly, positiveWeekly, negativeWeekly, simple60sEdition } = buildShowcaseEditions();

  const runs = NEWSLETTER_DUAL_ACTOR_PERSONAS.map((persona) => {
    const isSimpleReader = persona.id === 'NL-RD-02';
    const edition = isSimpleReader ? simple60sEdition : standardMonthly;
    const metrics = buildNewsletterMetricsFromEdition(persona.id, edition, {
      surface: isSimpleReader ? '/magazine/simple-60s' : '/magazine/standard-monthly',
      cadence: isSimpleReader ? 'weekly' : 'monthly',
      formatMode: isSimpleReader ? 'simple' : 'standard',
    });
    return scoreNewsletterPpgtRun(metrics);
  });

  const backlog = rankNewsletterPpgtBacklog(runs);
  const uiControls = verifyNewsletterAntiSycophancyControls();
  const copyControls = verifyNewsletterCopyControlPairs();
  const stanceDisc = evaluateCounterfactualStanceDiscrimination({
    positive: positiveWeekly,
    neutral: standardMonthly,
    negative: negativeWeekly,
  });

  const stdCraft = evaluateNewsletterEditorialCraft(standardMonthly, {
    cadence: 'monthly',
    formatMode: 'standard',
  });
  const simpleCraft = evaluateNewsletterEditorialCraft(simple60sEdition, {
    cadence: 'weekly',
    formatMode: 'simple',
  });

  const emailRendered = renderMagazineEmail({
    brokerName: '김도윤 대표중개사',
    officeName: '한성빌딩부동산중개법인',
    brokerContact: '02-555-2026',
    senderAddress: '서울특별시 강남구 테헤란로 152, 8층',
    officeRegNumber: '11680-2024-00987',
    representativeName: '김도윤',
    subscriberName: '최정숙',
    edition: {
      cadence: 'monthly',
      title: standardMonthly.headline,
      headline: standardMonthly.briefing,
      marketTemp: standardMonthly.market_temp,
      date: '2026-12-04',
      url: 'https://credeal.kr/magazine/hanseong-cre/2026-12-04',
      deals: [
        {
          title: standardMonthly.featured_deals[0].title,
          address: standardMonthly.featured_deals[0].address,
          price: standardMonthly.featured_deals[0].priceWon,
          investmentPoint: standardMonthly.featured_deals[0].investmentPoint,
        },
      ],
    },
    unsubscribeUrl: 'https://credeal.kr/unsubscribe?t=showcase',
    isAd: true,
  });

  const kakaoRendered = renderMagazineKakaoText({
    brokerName: '김도윤 대표중개사',
    officeName: '한성빌딩부동산중개법인',
    brokerContact: '02-555-2026',
    senderAddress: '서울특별시 강남구 테헤란로 152, 8층',
    officeRegNumber: '11680-2024-00987',
    representativeName: '김도윤',
    subscriberName: '최정숙',
    edition: {
      cadence: 'monthly',
      title: standardMonthly.headline,
      headline: standardMonthly.briefing,
      marketTemp: standardMonthly.market_temp,
      date: '2026-12-04',
      url: 'https://credeal.kr/magazine/hanseong-cre/2026-12-04',
    },
    unsubscribeUrl: 'https://credeal.kr/unsubscribe?t=showcase',
    isAd: true,
  });

  const holdoutRuns = runs.filter((r) =>
    (NEWSLETTER_SEALED_HOLDOUT_IDS as readonly string[]).includes(r.personaId),
  );
  const holdoutHealthy = holdoutRuns.every((r) => !r.floorRisk && r.weightedOverall >= 4.5);
  const anyFloorRisk = runs.some((r) => r.floorRisk);
  const meanR2 =
    Math.round((runs.reduce((acc, r) => acc + r.weightedOverall, 0) / runs.length) * 100) / 100;

  const passed =
    !anyFloorRisk &&
    holdoutHealthy &&
    uiControls.passed &&
    copyControls.passed &&
    stanceDisc.passed &&
    stdCraft.passedAllApplicable &&
    simpleCraft.passedAllApplicable;

  fs.mkdirSync(OUT_DIR, { recursive: true });

  const jsonPayload = {
    generatedAt: new Date().toISOString(),
    passed,
    meanR2,
    backlogCount: backlog.length,
    holdoutHealthy,
    stanceDiscrimination: stanceDisc,
    standardCraftScore: stdCraft.craftScore,
    simpleCraftScore: simpleCraft.craftScore,
    uiAntiSycophancyPassed: uiControls.passed,
    copyControlPairs: copyControls,
    personaScores: runs.map((r) => ({
      personaId: r.personaId,
      r2Overall: r.weightedOverall,
      floorRisk: r.floorRisk,
      r2Axes: r.r2Axes,
    })),
  };

  const mdLines: string[] = [
    '# 부동산 뉴스(매거진) 구성·카피 상용화 골든 & 쇼케이스 리포트 (v2.2)',
    '',
    `- **종합 판정**: **${passed ? 'PASS' : 'FAIL'}** (평균 R2: **${meanR2.toFixed(2)} / 5.00**, 과락: **${runs.filter((r) => r.floorRisk).length}건**, 잔존 백로그: **${backlog.length}건**)`,
    `- **결정론 크래프트 점수**: 일반판 **${stdCraft.craftScore}/100** · 60대 간편판 **${simpleCraft.craftScore}/100**`,
    `- **기조 반사실 변별도**: 헤드라인 비유사도 **${(stanceDisc.minHeadlineDissimilarity * 100).toFixed(1)}%** · 브리핑 비유사도 **${(stanceDisc.minBriefingDissimilarity * 100).toFixed(1)}%** · 매물 브릿지 분화 **${stanceDisc.distinctDealBridges ? '정상' : '미분화'}**`,
    `- **봉인 홀드아웃(` + NEWSLETTER_SEALED_HOLDOUT_IDS.join(', ') + `)**: **${holdoutHealthy ? '정상 보호' : '드리프트 감지'}**`,
    `- **양·음성 대조군**: UI 3종 **${uiControls.passed ? 'PASS' : 'FAIL'}** · 카피 7종(` +
      `${copyControls.positiveControls.length} PC + ${copyControls.negativeControls.length} NC) **${copyControls.passed ? 'PASS' : 'FAIL'}**`,
    '',
    '## 1. 10대 이중 행위자(6 중개사/운영 + 4 독자 눈높이) 페르소나 성적표',
    '',
    '| 페르소나 ID | 구분 | 역할 요약 | R2 종합 | 과락 위험 |',
    '|:---|:---|:---|---:|:---|',
    ...NEWSLETTER_DUAL_ACTOR_PERSONAS.map((p) => {
      const r = runs.find((x) => x.personaId === p.id)!;
      const group = p.id.startsWith('NL-RD-') ? '독자 눈높이' : '중개사·운영';
      const holdoutTag = (NEWSLETTER_SEALED_HOLDOUT_IDS as readonly string[]).includes(p.id)
        ? ' *(Holdout)*'
        : '';
      return `| \`${p.id}\`${holdoutTag} | ${group} | ${p.nameKo} | **${r.weightedOverall.toFixed(2)}** | ${r.floorRisk ? '🚨 위험' : '정상'} |`;
    }),
    '',
    '## 2. 독자 눈높이 카피 비교 쇼케이스 (`Standard` 일반판 vs `Simple` 60대 건물주 간편판)',
    '',
    '### 2-1. 일반판 (`standard` — 전문용어 첫 등장 한글 병기)',
    `- **헤드라인**: ${standardMonthly.headline}`,
    '- **3줄 브리핑**:',
    ...standardMonthly.briefing.split('\n').map((l) => `  ${l}`),
    '',
    '### 2-2. 60대 건물주 간편판 (`simple` — 영문 금융·부동산 약어 0건)',
    `- **헤드라인**: ${simple60sEdition.headline}`,
    '- **3줄 브리핑**:',
    ...simple60sEdition.briefing.split('\n').map((l) => `  ${l}`),
    '',
    '## 3. 시장 기조별 추천 매물 자문형 브릿지 (`Story-to-Deal Bridge` 반사실 대조)',
    '',
    `- **긍정(적극 매수) 기조**: ${positiveWeekly.featured_deals[0].investmentPoint}`,
    `- **중립(선별 매수) 기조**: ${standardMonthly.featured_deals[0].investmentPoint}`,
    `- **보수(관망) 기조**: ${negativeWeekly.featured_deals[0].investmentPoint}`,
    '',
    '## 4. 모바일 첫 60자 완결 훅 & 알림톡 미리보기',
    '',
    `- **모바일 60자 핵심 훅**: \`${buildMobileLead60CharHook({ headline: standardMonthly.headline, briefing: standardMonthly.briefing })}\``,
    `- **이메일 제목**: \`${emailRendered.subject}\``,
    '- **카카오 알림톡 본문 상단**:',
    '```text',
    kakaoRendered.text.split('\n').slice(0, 6).join('\n'),
    '```',
    '',
    '---',
    '',
    '## 5. 인간 중개인 검수용 6대 실전·경계 시나리오 × 전 구성 요소 전문 (`Full Review Pack`)',
    '',
    '> 인터랙티브 빨간펜 검수 보드: `docs/04-newsletter-copy-redpen-kit-v2.html` (`/api/public/testguide-assets/kits/newsletter-copy`)',
    '',
    ...(() => {
      const { packs, abVoteItems } = buildNewsletterCopyReviewPacks();
      const lines: string[] = [];
      for (const pack of packs) {
        lines.push(`### ${pack.titleKo}`);
        lines.push(`- **대상 독자**: ${pack.targetAudienceKo} | **주기·기조**: ${pack.cadenceLabelKo} · ${pack.stanceAndVoiceKo}`);
        lines.push(`- **중점 검수 포인트**: ${pack.focusCheckKo}`);
        lines.push('');
        for (const slot of pack.slots) {
          lines.push(`#### ${slot.labelKo} (\`${slot.canonicalSlot}\`)`);
          lines.push(`- *검수 질문*: ${slot.evaluationPromptKo}`);
          lines.push('```text');
          lines.push(...slot.copyLines);
          lines.push('```');
          lines.push('');
        }
      }
      lines.push('### 블라인드 카피 A/B 선호 투표 문항 (Tier 1 직결)');
      lines.push('');
      for (const vote of abVoteItems) {
        lines.push(`- **\`${vote.agendaId}\` — ${vote.questionKo}**`);
        lines.push(`  - **${vote.optionALabel}**: ${vote.optionACopy.replace(/\n/g, ' / ')}`);
        lines.push(`  - **${vote.optionBLabel}**: ${vote.optionBCopy.replace(/\n/g, ' / ')}`);
      }
      lines.push('');
      return lines;
    })(),
  ];

  const jsonPath = path.join(OUT_DIR, 'newsletter-copy-showcase-report.json');
  const mdPath = path.join(OUT_DIR, 'newsletter-copy-showcase-report.md');
  fs.writeFileSync(jsonPath, JSON.stringify(jsonPayload, null, 2), 'utf8');
  fs.writeFileSync(mdPath, mdLines.join('\n'), 'utf8');

  console.log(
    `[ppgt:newsletter] verdict=${passed ? 'PASS' : 'FAIL'} personas=${runs.length} meanR2=${meanR2.toFixed(2)} craft(std=${stdCraft.craftScore},simple=${simpleCraft.craftScore}) backlog=${backlog.length}`,
  );
  console.log(`[ppgt:newsletter] report written to ${mdPath}`);

  if (!passed) {
    process.exitCode = 1;
  }
}

void main();
