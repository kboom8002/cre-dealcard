/**
 * @file scripts/qa/council-fixtures/newsletter-fictional.ts
 * @description 100% Synthetic Newsletter Editions (`monthly`, `daily`, `special`) for External Council Pack (`CC-05`).
 *   Reuses `NEWSLETTER_COPY_CONTROL_FIXTURES` with fictional broker metadata and dong-only synthetic deals.
 */

import { renderMagazineEmail } from '../../../src/domain/magazine/email-template';
import { NEWSLETTER_COPY_CONTROL_FIXTURES } from '../../../src/lib/qa/newsletter-ppgt-personas';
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
  brokerName: '가상 담당 중개사',
  officeName: '가상 부동산중개법인',
  brokerContact: '연락처 비공개(예시)',
  senderAddress: '서울특별시 샘플구 예시로 (예시 주소)',
  officeRegNumber: '예시-중개등록번호',
  representativeName: '가상 대표',
};

export function renderFictionalNewsletterHtmls(): RenderedFictionalNewsletter[] {
  const { baseGoldIssues, pcMonthlyStandard } = NEWSLETTER_COPY_CONTROL_FIXTURES;

  const cleanIssues = baseGoldIssues.map((it) => ({
    title: it.title.replace(/강남·서초|성수·한남/g, '핵심 상권'),
    source: it.source,
    brief: it.brief.replace(/강남권/g, '주요 권역'),
  }));

  const specs: Array<{
    edition: NewsletterEdition;
    title: string;
    briefing: string;
    marketTemp: '선별 매수' | '관망';
    deals: Array<{ title: string; address: string; price: number }>;
    taxClinic: { title: string; scenario: string; conclusion: string } | null;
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
          price: 8_500_000_000,
        },
      ],
      taxClinic: null,
      chartsSummary: pcMonthlyStandard.monthlyCharts
        .map((c) => `${c.title} ${c.brokerNote}`.replace(/강남권|서울 핵심지/g, '주요 권역'))
        .join(' '),
    },
    {
      edition: 'daily',
      title: '오늘의 상업용 부동산 일간 핵심 브리핑',
      briefing:
        '• 기준금리 동결 이후 역세권 우량 상가·오피스 빌딩 중심으로 선별 매수 상담이 이어집니다.\n• 무리한 차입보다 임대중 호실 점유율과 공실 리스크를 우선 확인하는 흐름입니다.',
      marketTemp: '관망',
      deals: [],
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
      taxClinic: {
        title: '상업용 빌딩 승계 세무 체크',
        scenario: '시가 80억 원 규모 근생빌딩 승계 시 일반 증여 대 부담부증여 비교',
        conclusion:
          '담보대출 승계분에 대한 양도소득세율과 증여세 누진 구간을 함께 계산해야 하며, 본 안내는 일반 참고용으로 최종 신고 전 담당 세무사 검토가 필요합니다.',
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
        topNews: cleanIssues.map((n) => ({ title: n.title, source: n.source })),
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
        excerpt: cleanIssues.map((i) => `${i.title} (${i.source})`).join(' '),
      },
      {
        section: 'footer',
        knownAnchors: ['footer', 'nl-legal-footer'],
        excerpt: `(광고) ${FICTIONAL_BROKER.officeName} ${FICTIONAL_BROKER.senderAddress} 수신거부`,
      },
    ];

    if (sp.deals.length > 0) {
      sections.push({
        section: 'deals',
        knownAnchors: ['deals', 'nl-featured-deals'],
        excerpt: sp.deals.map((d) => `${d.title} ${d.address} 매매가 85억 원`).join(' '),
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
