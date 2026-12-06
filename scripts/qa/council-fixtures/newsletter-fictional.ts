/**
 * @file scripts/qa/council-fixtures/newsletter-fictional.ts
 * @description 100% Synthetic Newsletter Editions (`monthly`, `daily`, `special`) for External Council Pack (`CC-05`).
 *   Reuses `NEWSLETTER_COPY_CONTROL_FIXTURES` with fictional broker metadata and dong-only synthetic deals.
 */

import {
  renderMagazineEmail,
  type MagazineEmailDealInput,
  type MagazineEmailMonthlyChartInput,
  type MagazineEmailNewsInput,
} from '../../../src/domain/magazine/email-template';
import type {
  NewsletterEdition,
  NewsletterSection,
} from '../../../src/lib/qa/frontier-council';

export interface RenderedFictionalNewsletter {
  edition: NewsletterEdition;
  subject: string;
  html: string;
  text: string;
  sections: Array<{
    section: NewsletterSection;
    knownAnchors: string[];
    excerpt: string;
  }>;
}

const FICTIONAL_BROKER = {
  brokerName: '가상 담당 공인중개사',
  officeName: '가상 부동산중개법인',
  brokerContact: '연락처 비공개(예시)',
  senderAddress: '서울특별시 샘플구 예시로 (예시 주소)',
  senderEmail: '전자우편 비공개(예시)',
  officeRegNumber: '예시-중개등록번호',
  representativeName: '가상 대표',
};

const MONTHLY_TOP_NEWS: MagazineEmailNewsInput[] = [
  {
    title: '한국은행 기준금리 동결 속 서울 역세권 중소형 빌딩 거래량 완만한 회복',
    source: '경제종합',
    publishedAtYmd: '2026-12-05',
    brief: '차입 금리 상단이 진정되면서 보증금 차감 현행 수익률 4%대 초중반 우량 근생·오피스 자산부터 선별 체결이 재개되고 있습니다.',
  },
  {
    title: '주요 업무권역 중소형 오피스 공실률 2%대 후반 방어, 임차인 재계약률 상승',
    source: '시장브리핑',
    publishedAtYmd: '2026-12-03',
    brief: '신규 공급 부담이 적은 중저층 업무·병의원 복합 빌딩을 중심으로 임대료 방어력이 유지되고 있습니다.',
  },
  {
    title: '상업용 빌딩 매수 검토 시 담보인정비율(LTV)·이자보상배율 사전 점검 필수',
    source: '금융리포트',
    publishedAtYmd: '2026-12-01',
    brief: '금융권 기업시설자금 심사 시 기존 임대차 만기 분포와 순영업소득(NOI) 대비 이자 상환 여력을 중점 확인하고 있습니다.',
  },
];

const DAILY_TOP_NEWS: MagazineEmailNewsInput[] = [
  {
    title: '오늘의 금리·자금시장 점검: 우량 담보 상업용 시설자금 금리 보합권 유지',
    source: '일간금융',
    publishedAtYmd: '2026-12-06',
    brief: '시중은행 중소법인 시설자금 가산금리가 보합세를 보이며 현금흐름이 검증된 임대수익형 자산 문의가 이어집니다.',
  },
  {
    title: '역세권 대로변 1층 식음·의원 업종 임차 수요 견조, 공실 흡수 속도 개선',
    source: '상권동향',
    publishedAtYmd: '2026-12-06',
    brief: '배후 직장인·거주 수요가 뒷받침되는 코너 상가빌딩 위주로 신규 임차 문의가 꾸준히 유입되고 있습니다.',
  },
  {
    title: '연말 임대차 만기 도래 빌딩, 관리비 정산·원상회복 특약 사전 확인 권고',
    source: '임대관리',
    publishedAtYmd: '2026-12-05',
    brief: '재계약 협상 시 임대료 인상 폭뿐 아니라 공용 관리비 비목과 시설 유지보수 범위를 명확히 합의하는 것이 안전합니다.',
  },
];

const SPECIAL_TAX_TOP_NEWS: MagazineEmailNewsInput[] = [
  {
    title: '상업용 빌딩 세대 승계 시 일반 증여·부담부증여 합산 세액 비교 점검',
    source: '세무브리핑',
    publishedAtYmd: '2026-12-05',
    brief: '담보대출과 임대보증금 승계 비율에 따라 수증자 증여세와 증여자 양도소득세 합산 부담이 달라져 사전 모의계산이 필수입니다.',
  },
  {
    title: '중소형 빌딩 감정평가 기준 시가 반영 강화, 증여 전 평가 시점 관리 중요',
    source: '자산승계',
    publishedAtYmd: '2026-12-04',
    brief: '기준시가와 추정 시가 격차가 큰 상업용 부동산은 감정평가 기준일과 임대차 현황 정리를 먼저 마쳐야 세무 리스크를 줄일 수 있습니다.',
  },
  {
    title: '개인 보유 대 가족법인 전환 검토 시 취득세 중과 제외 요건·보유세 비교',
    source: '법인세무',
    publishedAtYmd: '2026-12-02',
    brief: '단순 소득세율 비교만으로 법인 전환을 결정하기보다 설립 경과 연수, 본점 소재지, 배당·가업승계 일정까지 종합 검토해야 합니다.',
  },
];

const MONTHLY_CHARTS: MagazineEmailMonthlyChartInput[] = [
  {
    title: '서울 주요 업무·상업 권역 중소형 오피스 공실률 추이',
    label: '2026년 3분기 평균 공실률',
    value: '2.8%',
    deltaText: '전기 대비 0.3%p 하락 · 역세권 우량 임차 방어력 유지',
    authorityLabel: '한국부동산원 상업용부동산 임대동향조사 (서울 도심·강남·여의도 표본)',
    asOf: '2026년 3분기 확정치 기준',
    readingGuide: '역세권 중소형 빌딩일수록 병의원·전문직 장기 임차 비중이 높아 공실 변동 폭이 낮게 나타납니다.',
    includeReportingLagNotice: false,
  },
  {
    title: '서울 주요 상업·업무 권역 근생·오피스 빌딩 실거래 추이',
    label: '2026년 11월 집계 건수',
    value: '전월 대비 완만한 회복 (50억~100억대 선별 체결)',
    deltaText: '금리 동결 기조 속 현금흐름 검증 자산 중심 거래 재개',
    authorityLabel: '국토교통부 실거래가 공개시스템 상업·업무용 집계 (서울 주요 권역)',
    asOf: '2026년 11월 계약분 (2026.12.05 공개 기준)',
    readingGuide: '호가 추격 매수보다 보증금 차감 실수익률과 대수선 여지가 확인된 매물 위주로 체결되고 있습니다.',
    includeReportingLagNotice: true,
  },
];

export function renderFictionalNewsletterHtmls(): RenderedFictionalNewsletter[] {
  const specs: Array<{
    edition: NewsletterEdition;
    title: string;
    briefing: string;
    marketTemp: '선별 매수' | '관망';
    deals: MagazineEmailDealInput[];
    topNews: MagazineEmailNewsInput[];
    taxClinic: { title: string; scenario: string; conclusion: string } | null;
    monthlyCharts?: MagazineEmailMonthlyChartInput[];
    chartsSummary: string | null;
  }> = [
    {
      edition: 'monthly',
      title: '월간 상업용 부동산 자산관리 리포트 (샘플권역)',
      briefing:
        '• 한국은행 기준금리 동결 기조 속 핵심 역세권 근생 빌딩 실수요 문의가 회복되고 있습니다.\n• 순영업소득(NOI) 기준 연 임대수익률(Cap Rate) 4.4% 내외 자산이 가격 방어력을 보입니다.\n• 매수 검토 시 담보인정비율(LTV) 한도와 기존 임차인 만기 일정을 함께 점검하시기 바랍니다.',
      marketTemp: '선별 매수',
      deals: [
        {
          title: '샘플동 역세권 코너 근생빌딩',
          address: '서울특별시 샘플구 샘플동 (상세 지번 비공개)',
          areaLabel: '연면적 826㎡(약 250평)',
          price: 8_500_000_000,
          investmentPoint: '보증금 차감 현행 임대수익률 4.3% · 전층 우량 근생 임차 구성',
          dealUrl: 'https://example.invalid/dc/f1111111-1111-1111-1111-111111111111',
        },
      ],
      topNews: MONTHLY_TOP_NEWS,
      taxClinic: null,
      monthlyCharts: MONTHLY_CHARTS,
      chartsSummary: MONTHLY_CHARTS.map(
        (c) =>
          `${c.title}: ${c.value ?? ''} (${c.deltaText ?? ''}) [자료: ${c.authorityLabel} · 기준시점: ${c.asOf}${c.includeReportingLagNotice ? ' · 최근 달은 계약 후 30일 실거래 신고 기한 내 잠정치' : ''}]`,
      ).join(' '),
    },
    {
      edition: 'daily',
      title: '오늘의 상업용 부동산 일간 핵심 브리핑',
      briefing:
        '• 기준금리 동결 이후 역세권 우량 상가·오피스 빌딩 중심으로 선별 매수 상담이 이어집니다.\n• 무리한 차입보다 임대중 호실 점유율과 공실 리스크를 우선 확인하는 흐름입니다.',
      marketTemp: '관망',
      deals: [],
      topNews: DAILY_TOP_NEWS,
      taxClinic: null,
      chartsSummary: null,
    },
    {
      edition: 'special',
      title: '2026년 중소형 빌딩 승계·보유 세무 체크포인트 호외 특집',
      briefing:
        '• 상업용 빌딩 승계 시 일반 증여와 부담부증여, 법인 활용 간 세 부담 차이가 큽니다.\n• 보유 기간과 담보대출 잔액에 따라 양도세·증여세 합산 구조를 사전 점검해야 합니다.',
      marketTemp: '관망',
      deals: [],
      topNews: SPECIAL_TAX_TOP_NEWS,
      taxClinic: {
        title: '상업용 빌딩 승계 세무 체크',
        scenario: '시가 80억 원 규모 근생빌딩(담보대출 30억 원·보증금 5억 원 가정) 승계 시 일반 증여 대 부담부증여 비교',
        conclusion:
          '채무 승계분에 대한 증여자 양도소득세율과 수증자 증여세 누진 구간을 함께 비교해야 하며, 본 안내는 2026년 세법 기준 일반 참고용으로 실제 신고 전 담당 세무사 검토가 필요합니다.',
      },
      chartsSummary: null,
    },
  ];

  return specs.map((sp) => {
    const rendered = renderMagazineEmail({
      ...FICTIONAL_BROKER,
      subscriberName: '독자님',
      edition: {
        cadence: sp.edition,
        title: sp.title,
        headline: sp.briefing,
        marketTemp: sp.marketTemp,
        date: '2026-12-06',
        url: `https://example.invalid/magazine/sample/${sp.edition}`,
        deals: sp.deals,
        topNews: sp.topNews,
        monthlyCharts: sp.monthlyCharts,
        taxClinic: sp.taxClinic,
      },
      unsubscribeUrl: `https://example.invalid/unsubscribe?edition=${sp.edition}`,
      isAd: true,
    });

    const sections: RenderedFictionalNewsletter['sections'] = [
      {
        section: 'headline',
        knownAnchors: ['headline', 'nl-cover-banner'],
        excerpt: `${sp.title} ${FICTIONAL_BROKER.officeName} 시장 온도 ${sp.marketTemp}`,
      },
      {
        section: 'briefing',
        knownAnchors: ['briefing', 'nl-three-line-summary'],
        excerpt: sp.briefing.replace(/\s+/g, ' ').trim(),
      },
      {
        section: 'top_news',
        knownAnchors: ['top_news', 'nl-daily-digest'],
        excerpt: sp.topNews
          .map((i) => `${i.title} (${i.source}${i.publishedAtYmd ? ` · ${i.publishedAtYmd.replace(/-/g, '.')}` : ''})`)
          .join(' '),
      },
      {
        section: 'footer',
        knownAnchors: ['footer', 'nl-legal-footer'],
        excerpt: `(광고) 전송자: ${FICTIONAL_BROKER.brokerName} · 상호 ${FICTIONAL_BROKER.officeName} · 대표자 ${FICTIONAL_BROKER.representativeName} · 중개사무소 등록번호 ${FICTIONAL_BROKER.officeRegNumber} · 연락처 ${FICTIONAL_BROKER.brokerContact} · 소재지 ${FICTIONAL_BROKER.senderAddress} · 전자우편 ${FICTIONAL_BROKER.senderEmail} · 수신거부 (Unsubscribe) 및 월 1회 핵심 요약 주기 변경 제공`,
      },
    ];

    if (sp.deals.length > 0) {
      sections.push({
        section: 'deals',
        knownAnchors: ['deals', 'nl-featured-deals'],
        excerpt: sp.deals
          .map(
            (d) =>
              `${d.title} · ${d.address} · ${d.areaLabel ?? ''} · 매매가 85억 원 · ${d.investmentPoint ?? ''} [매물 상세(딜카드) 보기: ${d.dealUrl ?? ''}]`,
          )
          .join(' '),
      });
    }
    if (sp.chartsSummary) {
      sections.push({
        section: 'charts',
        knownAnchors: ['charts', 'nl-monthly-charts'],
        excerpt: sp.chartsSummary,
      });
    }
    if (sp.taxClinic) {
      sections.push({
        section: 'tax_clinic',
        knownAnchors: ['tax_clinic', 'nl-special-guide'],
        excerpt: `${sp.taxClinic.title} ${sp.taxClinic.scenario} ${sp.taxClinic.conclusion}`,
      });
    }

    return {
      edition: sp.edition,
      subject: rendered.subject,
      html: rendered.html,
      text: rendered.text,
      sections,
    };
  });
}
