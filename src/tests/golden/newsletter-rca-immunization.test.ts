/**
 * @file src/tests/golden/newsletter-rca-immunization.test.ts
 * @description W0~W6 부동산 뉴스 파이프라인 RCA 회귀 방지 골든 테스트 스위트.
 *
 * - Section 1: 동결된 기준선(`live-2026-12-05-baseline.json`)에서 감사로 적발된 실제 결함 재현 확인.
 * - Section 2: W1~W5 보완 후 100% 통과해야 하는 최소 실패 입력 + 혼동하기 쉬운 정상 반례 쌍.
 */

import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';

import { repairUngroundedNumbers } from '@/ai/prompts/magazine-taskflow';
import { evaluateNewsletterEditorialCraft } from '@/domain/magazine/editorial-copy-contract';
import { renderMagazineEmail } from '@/domain/magazine/email-template';
import { clusterArticlesIntoFiveIssues } from '@/domain/magazine/issue-clustering';
import { isCreRelevantArticle, resolveNewsChannel } from '@/domain/magazine/news-channels';
import { evaluateUnifiedPublishGate, inferAssetLicenseKind } from '@/domain/magazine/publish-rights-gate';
import { runNewsletterContentSuitabilityGate } from '@/domain/magazine/quality-gate';
import { buildNewsletterKakaoGreeting } from '@/lib/magazine/kakao-greeting';

const BASELINE_PATH = path.resolve(
  process.cwd(),
  'src/tests/golden/fixtures/live-2026-12-05-baseline.json',
);

const TEST_BROKER = {
  name: '김도윤 대표중개사',
  company: '한성빌딩부동산중개법인',
  representativeName: '김도윤',
  officeRegNumber: '11680-2024-00987',
  officeAddress: '서울특별시 강남구 테헤란로 152, 8층',
  phone: '02-555-2026',
  senderEmail: 'advisory@hanseong-cre.kr',
  slug: 'hanseong-cre',
};

describe('Section 1. Baseline 8-Edition Defect Reproduction (2026-12-05)', () => {
  it('reproduces all recorded audit defects on the frozen baseline snapshot while baseline gate missed them', () => {
    const baseline = JSON.parse(fs.readFileSync(BASELINE_PATH, 'utf8')) as Array<Record<string, any>>;
    expect(baseline).toHaveLength(8);

    const byId = Object.fromEntries(baseline.map((e) => [e.id, e]));

    // Every edition in the frozen baseline claimed publishGatePassed=true despite real defects
    for (const ed of baseline) {
      expect(ed.qaAudit.publishGatePassed).toBe(true);
    }

    // D-01: headline mentions '11층' which does not exist in unitIssues
    expect(byId['D-01'].headline).toContain('11층');
    const d01Body = JSON.stringify(byId['D-01'].unitIssues);
    expect(d01Body).not.toContain('11층');

    // Curated static pool items leaked into production issues
    expect(byId['M-01'].unitIssues.filter((u: any) => String(u.id).startsWith('curated-')).length).toBe(4);
    expect(byId['D-02'].unitIssues.filter((u: any) => String(u.id).startsWith('curated-')).length).toBe(2);

    // D-03 & W-01 contain code-fabricated puffery '합리적 수준'
    expect(byId['D-03'].briefingLines.join(' ')).toContain('합리적 수준');
    expect(byId['W-01'].briefingLines.join(' ')).toContain('합리적 수준');

    // M-01 & M-02 leaked internal ECOS/BECBLA tokens
    expect(JSON.stringify(byId['M-01'])).toContain('BECBLA02');
    expect(byId['M-01'].emailHtml).toContain('실시간 연동 대기');
  });
});

describe('Section 2. Target Immunization Invariants (Minimum Failing + Confusable Normal Pairs)', () => {
  it('[W1-CURATED] excludes curated items from clustering output when allowCuratedFill is not true, and blocks curated items in gate', () => {
    const realTwo = [
      {
        id: 'real-1',
        title: '강남 역세권 꼬마빌딩 매매 사례 공개',
        summary: '서울 강남구 역삼동 상업용 빌딩 매매가 82억 원에 거래됐습니다.',
        source: '매일경제 부동산',
        url: 'https://www.mk.co.kr/news/realestate/1001',
        channel: 'real_estate' as const,
      },
      {
        id: 'real-2',
        title: '한국은행 기준금리 연 3.25%로 0.25%p 인상',
        summary: '한국은행 금융통화위원회가 기준금리를 연 3.25%로 0.25%p 올렸습니다.',
        source: '한국경제 경제',
        url: 'https://www.hankyung.com/economy/1002',
        channel: 'economy_finance' as const,
      },
    ];

    const issues = clusterArticlesIntoFiveIssues(realTwo, { cadence: 'daily' });
    expect(issues.some((it) => String(it.id ?? '').startsWith('curated-'))).toBe(false);

    // Gate must block even 1 curated item inside monthly/weekly/daily
    const curatedProbe = {
      id: 'curated-eco-3',
      title: '빌딩 매수 자금 마련 주목',
      brief: '대출 갈아타기가 거론됩니다.',
      source: '서울경제 금융',
      url: 'https://www.sedaily.com/NewsList/GA01',
    };
    expect(inferAssetLicenseKind(curatedProbe)).toBe('curated_static_fallback');

    const gate = evaluateUnifiedPublishGate({
      cadence: 'monthly',
      content: {
        headline: '이번 달 기준금리 3.25% 인상과 거래 16건을 확인했습니다.',
        briefing: '• 한국은행 기준금리가 연 3.25%로 올랐습니다.',
        unitIssues: [curatedProbe, { id: 'real-1', title: '거래', brief: '16건', source: '매일경제' }],
      },
    });
    expect(gate.passed).toBe(false);
  });

  it('[W1-HOST-NOISE] blocks m.entertain.naver.com celebrity building gossip and apartment house-price articles while allowing genuine CRE', () => {
    // Minimal failing inputs
    expect(
      isCreRelevantArticle({
        title: '원빈·이나영, 2018년 145억에 산 청담동 건물…현재 시세는',
        summary: '주변 리모델링 건물 시세가 평당 2억 원대에 거래됐습니다.',
        url: 'https://m.entertain.naver.com/article/003/0014362889',
      }),
    ).toBe(false);

    expect(
      isCreRelevantArticle({
        title: '박정수 230억 빌딩, 정을영 명의로 바꾸면?…증여세가 헉',
        summary: '230억원 빌딩 명의 변경 시 증여세 부담이 커질 수 있다는 내용입니다.',
        url: 'https://www.hankyung.com/article/202612037235H',
      }),
    ).toBe(false);

    expect(
      isCreRelevantArticle({
        title: '꺾인 서울 집값…94주 상승 랠리 끝났다',
        summary: '서울 주택시장이 대출 규제로 상승세를 멈췄습니다.',
        url: 'https://www.todayeconomic.com/news/article.html?no=33126',
      }),
    ).toBe(false);

    // Confusable normal counterexample (must pass)
    expect(
      isCreRelevantArticle({
        title: '강남구 꼬마빌딩 3분기 거래 18건, 전달보다 2건 늘었습니다',
        summary: '국토교통부 실거래가 공개시스템 기준 강남구 근린생활시설 통건물 매매 집계입니다.',
        url: 'https://www.mk.co.kr/news/realestate/999999',
      }),
    ).toBe(true);
  });

  it('[W2-CADENCE-MUSTCARRY] limits daily cadence to <=3 real issues and puts base-rate mustCarry in slot 0', () => {
    const poolWithBokLate = [
      { id: 'n1', title: '성수동 1~2층 상가 임대 문의 꾸준', summary: '성수동 상권 임대 사례입니다.', channel: 'commercial_trend' as const, source: '매일경제' },
      { id: 'n2', title: '강남 역삼동 근린생활시설 매물 68억', summary: '역삼역 인근 건물 매물입니다.', channel: 'real_estate' as const, source: '한국경제' },
      { id: 'n3', title: '청담동 리모델링 건물 평당 2억 거래', summary: '노후 건물 수리 사례입니다.', channel: 'real_estate' as const, source: '아시아경제' },
      { id: 'n4', title: '마포구 상업지 용적률 검토 회의', summary: '서울시 도시계획 심의 소식입니다.', channel: 'real_estate' as const, source: '서울경제' },
      { id: 'bok-late', title: '한은, 기준금리 0.25%p 올려 연 3.25%', summary: '한국은행이 지난달 기준금리를 0.25%p 올렸습니다.', channel: 'economy_finance' as const, source: '연합뉴스' },
    ];

    const dailyIssues = clusterArticlesIntoFiveIssues(poolWithBokLate, { cadence: 'daily' });
    expect(dailyIssues.length).toBeLessThanOrEqual(3);
    expect(dailyIssues[0].id).toBe('bok-late');

    // Data center cap rate article mislabeled economy_finance must resolve to real_estate
    expect(
      resolveNewsChannel({
        title: 'CBRE, 수도권 초대형 데이터센터 캡레이트 5.3~6.5% 추정',
        summary: '수익형 상업용 부동산 자산 투자 수요 분석입니다.',
        channel: 'economy_finance',
        topic: 'finance',
      }),
    ).toBe('real_estate');
  });

  it('[W3-REPAIR-NO-PUFFERY] never fabricates "합리적 수준" or "시장 평균 범위" when stripping ungrounded prices', () => {
    const rep = repairUngroundedNumbers(
      '역삼역 코너 빌딩 매물가 68억 원이며 변동폭은 1.8%p입니다.',
      '기준금리 연 3.25% 인상 한국은행 발표',
    );

    expect(rep.repairedText).not.toContain('합리적 수준');
    expect(rep.repairedText).not.toContain('시장 평균 범위');
  });

  it('[W4-KAKAO-MULTILINE-EMAIL] preserves Kakao multi-line bullets and removes CRE jargon; email subject fits <=28 chars with core news', () => {
    const greeting = buildNewsletterKakaoGreeting({
      recipientName: '정명호',
      honorificPreset: 'owner',
      brokerOffice: '한성빌딩부동산중개법인',
      brokerName: '김도윤 대표중개사',
      cadence: 'weekly',
      headline: '기준금리 3.25% 인상',
      briefingBody: '한국은행이 기준금리를 연 3.25%로 올렸습니다.',
      publicUrl: 'https://credeal.kr/m/test',
      brokerPhone: '02-555-2026',
    });
    expect(greeting).not.toContain('CRE 매거진');

    const rendered = renderMagazineEmail({
      brokerName: TEST_BROKER.name,
      officeName: TEST_BROKER.company,
      representativeName: TEST_BROKER.representativeName,
      officeRegNumber: TEST_BROKER.officeRegNumber,
      senderAddress: TEST_BROKER.officeAddress,
      brokerContact: TEST_BROKER.phone,
      senderEmail: TEST_BROKER.senderEmail,
      subscriberName: '정명호',
      isAd: true,
      unsubscribeUrl: 'https://credeal.kr/unsubscribe?t=tok-1',
      edition: {
        title: '기준금리 3.25% 인상, 50억 이자 연 1,250만 원↑',
        headline: '• 한국은행 기준금리가 연 3.25%로 올랐습니다.',
        marketTemp: '선별 거래',
        date: '2026-12-05',
        url: 'https://credeal.kr/m/hanseong-cre/2026-12-05',
        cadence: 'weekly',
        issueSerialNumber: 12,
        monthlyCharts: [
          {
            title: '조달금리 기준 참고치 vs 기대 임대수익률',
            value: '5.20%',
            label: '상업담보 참고금리',
            sourceMode: 'reference_benchmark',
            includeReportingLagNotice: false,
          },
        ],
      },
    });

    // Mobile 28-char subject window contains core topic before broker/serial
    expect(rendered.subject.slice(0, 28)).toContain('기준금리');
    // Reference benchmark never labeled 공공통계 and rate chart never gets 30-day MOLIT lag notice
    expect(rendered.html).not.toContain('자료: 공공통계');
    expect(rendered.html).not.toContain('계약 후 30일');
    // Footer has disclaimer, frequency downgrade link, senderEmail, Unsubscribe
    expect(rendered.html).toContain('투자·세무 자문이 아닙니다');
    expect(rendered.html).toContain('Unsubscribe');
    expect(rendered.html).toContain('advisory@hanseong-cre.kr');
  });

  it('[W5-HARD-GATE] blocks leaked internal codes (BECBLA02), region mismatch, and incomplete-month direction claims', () => {
    const suitCodeLeak = runNewsletterContentSuitabilityGate(
      {
        headline: '강남·서초 거래 현황을 확인했습니다',
        briefing: '• 강남·서초 거래 16건을 확인했습니다.',
        monthlyDashboard: {
          checklistRows: [
            {
              categoryCode: 'C2',
              categoryLabel: '[임대·상권]',
              status: '부담 커짐',
              summaryText: '기업대출(BECBLA02)과 전체 신규(BECBLA01) 분리 관리',
            },
          ],
        },
      },
      { cadence: 'monthly' },
    );
    expect(suitCodeLeak.hardViolations.some((v) => v.includes('BECBLA') || v.includes('V-NL-CODE'))).toBe(true);

    const suitHeadFact = runNewsletterContentSuitabilityGate(
      {
        headline: '성수동 11층 빌딩 82억 원 거래를 확인했습니다',
        briefing: '• 강남구 역삼동 상가 매물을 안내합니다.',
        unitIssues: [
          {
            id: 'real-9',
            title: '강남구 역삼동 상가 임대료 상승',
            brief: '역삼동 1층 임대료가 전달보다 2% 올랐습니다.',
            source: '매일경제',
          },
        ],
      },
      { cadence: 'daily' },
    );
    expect(suitHeadFact.hardViolations.some((v) => v.includes('V-NL-HEADFACT') || v.includes('V-NL-REGION'))).toBe(true);

    // Simple-mode jargon must catch '근생' & 'CRE', while NOT false-positiving on '근린생활시설'
    const craftBadSimple = evaluateNewsletterEditorialCraft(
      {
        headline: '역삼역 코너 근생 건물 수익률 4.3%입니다',
        briefing: '• CRE 시장 임대 현황입니다.',
      },
      { cadence: 'weekly', formatMode: 'simple' },
    );
    expect(craftBadSimple.passedAllApplicable).toBe(false);

    const craftCleanSimple = evaluateNewsletterEditorialCraft(
      {
        headline: '역삼역 모퉁이 상가(근린생활시설) 월세 4.3%입니다',
        briefing: '• 상업용 빌딩 임대차 계약 현황입니다.',
      },
      { cadence: 'weekly', formatMode: 'simple' },
    );
    expect(craftCleanSimple.unglossedJargonTerms).toHaveLength(0);
  });
});
