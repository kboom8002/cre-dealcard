// @vitest-environment jsdom
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import {
  clusterArticlesIntoFiveIssues,
  formatAxiosCardTitle,
  formatAxiosIssueSubtitle,
  formatAxiosTwoLineBrief,
  preserveOrFormatAxiosBrief,
  resolveUnitIssuesFromData,
} from '@/domain/magazine/issue-clustering';
import { isCreRelevantArticle, type NewsPoolItem } from '@/domain/magazine/news-channels';
import {
  buildTf8AxiosClusterPrompt,
  repairAxiosClusterOutputBlock,
} from '@/ai/prompts/magazine-taskflow';
import { NewsletterPreviewCard } from '@/app/(broker)/broker/magazine-editor/_components/NewsletterPreviewCard';
import { NewsSection } from '@/components/magazine/viewer-sections';

describe('Live Newsletter Naver Snippet & Preview Immunization (2026-12-11 Production RCA)', () => {
  const LIVE_NAVER_AI_BUBBLE_ITEM: NewsPoolItem = {
    id: 'live-naver-ai-bubble',
    title: '“AI 거품” 경고하며 첨단대출 확대, 생산적 금융의 역설',
    summary:
      '국내 증시에서도 한국은행의 잇따른 기준금리 인상에 미국 빅테크의 투자속도 조절론과 실적 고점 통과... 신한금융은 보고서에서 담보·부동산·가계대출 중심의 사업구조를... 혁신기업이다.',
    source: '경제·업계 보도',
    channel: 'economy_finance',
    topic: 'finance',
  };

  const LIVE_NAVER_BOK_MPC_ITEM: NewsPoolItem = {
    id: 'live-naver-bok-mpc',
    title: '김진일 한은 금통위원 “서브프라임 모기지 실수 반복 안 돼…고금리 장기화 대비해야”',
    summary:
      '반도체 투톱인 삼성전자·SK하이닉스의 선방으로 한국은행이 독자적인 기준금리 결정을 할 수 있는 게... 서브프라임 모기지 사태는 저신용 차주를 대상으로 부동산 담보대출...',
    source: '경제·업계 보도',
    channel: 'economy_finance',
    topic: 'finance',
  };

  const LIVE_CRE_GANGNAM_LAND_ITEM: NewsPoolItem = {
    id: 'live-chosun-gangnam-860',
    title: '강남 트리플 역세권 860평 부지 매물로…최고 20층 규모 복합업무시설 개발 가능',
    summary:
      '서울 강남 역세권 860평 규모 상업용 부지가 매물로 나왔습니다. 용적률 상향 시 최고 20층 복합업무시설 신축이 가능해 법인 사옥과 시행사 문의가 이어지고 있습니다.',
    source: '조선비즈',
    channel: 'real_estate',
    topic: 'transaction',
  };

  it('1) blocks Frankenstein ellipsis-stitching and ungrammatical object+copula endings in formatAxiosTwoLineBrief & preserveOrFormatAxiosBrief', () => {
    const brief1 = formatAxiosTwoLineBrief(LIVE_NAVER_AI_BUBBLE_ITEM.summary, {
      title: LIVE_NAVER_AI_BUBBLE_ITEM.title,
      channel: 'economy_finance',
    });
    expect(brief1).not.toContain('사업구조를 혁신기업');
    expect(brief1).not.toMatch(/이다\.$/);
    expect(brief1).not.toContain('고점 통과 신한금융은');

    const brief2 = formatAxiosTwoLineBrief(LIVE_NAVER_BOK_MPC_ITEM.summary, {
      title: LIVE_NAVER_BOK_MPC_ITEM.title,
      channel: 'economy_finance',
    });
    expect(brief2).not.toContain('있는 게 서브프라임');
    expect(brief2).not.toContain('대상으로 부동산 담보대출입니다');

    // Already-saved corrupted DB strings (from editionId=6e3d5d3c-...) must self-heal instead of being preserved!
    const savedCorrupted1 =
      '국내 증시에서도 한국은행의 잇따른 기준금리 인상에 미국 빅테크의 투자속도 조절론과 실적 고점 통과 신한금융은 보고서에서 담보·부동산·가계대출 중심의 사업구조를 혁신기업이다.';
    const savedCorrupted2 =
      '반도체 투톱인 삼성전자·SK하이닉스의 선방으로 한국은행이 독자적인 기준금리 결정을 할 수 있는 게 서브프라임 모기지 사태는 저신용 차주를 대상으로 부동산 담보대출입니다.';

    const healed1 = preserveOrFormatAxiosBrief(savedCorrupted1, {
      title: LIVE_NAVER_AI_BUBBLE_ITEM.title,
      channel: 'economy_finance',
    });
    const healed2 = preserveOrFormatAxiosBrief(savedCorrupted2, {
      title: '김진일 한은 금통위원 서브프라임 모기지 실수 반복 안 돼',
      channel: 'economy_finance',
    });

    expect(healed1).not.toContain('사업구조를 혁신기업');
    expect(healed1).not.toMatch(/이다\.$/);
    expect(healed2).not.toContain('있는 게 서브프라임');
    expect(healed2).not.toContain('대상으로 부동산 담보대출입니다');
  });

  it('2) prevents mid-sentence truncated & brief-duplicating subtitles ("...인상에 미국", "...선방으로 한국은행")', () => {
    const sub1 = formatAxiosIssueSubtitle(
      '국내 증시에서도 한국은행 잇따른 기준금리 인상에 미국',
      LIVE_NAVER_AI_BUBBLE_ITEM.title,
      32,
      '국내 증시에서도 한국은행의 잇따른 기준금리 인상에 미국 빅테크의 투자속도 조절론이 부각됐습니다.',
    );
    expect(sub1).toBe('');

    const sub2 = formatAxiosIssueSubtitle(
      '반도체 투톱인 삼성전자·SK하이닉스 선방으로 한국은행',
      '김진일 한은 금통위원 서브프라임 모기지 실수 반복 안 돼',
      32,
      '반도체 투톱인 삼성전자·SK하이닉스의 선방으로 한국은행 통화정책 여력이 논의됐습니다.',
    );
    expect(sub2).toBe('');
  });

  it('3) cleans trailing orphaned comma stubs (", 고금리") in formatAxiosCardTitle', () => {
    const tFromRaw = formatAxiosCardTitle(LIVE_NAVER_BOK_MPC_ITEM.title);
    expect(tFromRaw).not.toMatch(/,\s*고금리$/);

    const tFromSaved = formatAxiosCardTitle(
      '김진일 한은 금통위원 서브프라임 모기지 실수 반복 안 돼, 고금리',
    );
    expect(tFromSaved).toBe('김진일 한은 금통위원 서브프라임 모기지 실수 반복 안 돼');
  });

  it('4) filters non-CRE AI-bubble/stock-market noise and keeps CRE building news at #1 in daily clustering', () => {
    expect(
      isCreRelevantArticle({
        title: LIVE_NAVER_AI_BUBBLE_ITEM.title,
        summary: LIVE_NAVER_AI_BUBBLE_ITEM.summary,
      }),
    ).toBe(false);

    const dailyIssues = clusterArticlesIntoFiveIssues(
      [LIVE_NAVER_AI_BUBBLE_ITEM, LIVE_NAVER_BOK_MPC_ITEM, LIVE_CRE_GANGNAM_LAND_ITEM],
      {
        cadence: 'daily',
        preferredRegions: ['강남·서초'],
        preferredChannels: ['real_estate', 'economy_finance'],
        toneStance: 'positive',
      },
    );

    expect(dailyIssues.some((u) => u.title.includes('AI 거품'))).toBe(false);
    expect(dailyIssues[0]?.channel).toBe('real_estate');
    for (const iss of dailyIssues) {
      expect(iss.subtitle ?? '').toBe('');
      expect(iss.brief).not.toContain('대상으로 부동산 담보대출입니다');
    }
  });

  it('5) respects daily cadence card count (3, not hardcoded 5) in repairAxiosClusterOutputBlock', () => {
    const fallback3 = clusterArticlesIntoFiveIssues([LIVE_CRE_GANGNAM_LAND_ITEM, LIVE_NAVER_BOK_MPC_ITEM], {
      cadence: 'daily',
      allowCuratedFill: true,
    });
    expect(fallback3).toHaveLength(3);

    const llm3 = fallback3.map((f, i) => ({
      id: f.id,
      title: i === 0 ? '강남 역세권 860평 상업부지 매물 출회, 20층 업무시설 검토' : f.title,
      brief:
        i === 0
          ? '강남 트리플 역세권 860평 부지가 매물로 나와 최고 20층 업무시설 신축이 검토됩니다. 대형 사옥 수요가 몰리며 역세권 토지 희소성이 부각됩니다.'
          : f.brief,
      channel: f.channel,
      sentiment: f.sentiment,
    }));

    const repaired = repairAxiosClusterOutputBlock(llm3, fallback3, '강남 860평 20층');
    expect(repaired.unitIssues).toHaveLength(3);
  });

  it('6) self-heals already-saved corrupted draft issues in resolveUnitIssuesFromData, NewsletterPreviewCard, and NewsSection', () => {
    const savedCorruptedIssues = [
      {
        id: 'corrupt-2',
        title: '김진일 한은 금통위원 서브프라임 모기지 실수 반복 안 돼, 고금리',
        subtitle: '반도체 투톱인 삼성전자·SK하이닉스 선방으로 한국은행',
        brief:
          '반도체 투톱인 삼성전자·SK하이닉스의 선방으로 한국은행이 독자적인 기준금리 결정을 할 수 있는 게 서브프라임 모기지 사태는 저신용 차주를 대상으로 부동산 담보대출입니다.',
        channel: 'economy_finance' as const,
        memoTone: 'sky' as const,
        sources: ['경제·업계 보도'],
      },
    ];

    const hydrated = resolveUnitIssuesFromData({ unitIssues: savedCorruptedIssues });
    expect(hydrated[0]?.title).toBe('김진일 한은 금통위원 서브프라임 모기지 실수 반복 안 돼');
    expect(hydrated[0]?.subtitle).toBeUndefined();
    expect(hydrated[0]?.brief).not.toContain('있는 게 서브프라임');
    expect(hydrated[0]?.brief).not.toContain('대상으로 부동산 담보대출입니다');

    const previewHtml = renderToStaticMarkup(
      <NewsletterPreviewCard
        previewLifecycle="live_draft"
        activeUnitId={null}
        onFocusEditorUnit={() => {}}
        yearMonthLabel="2026년 12월 11일(금) 일간호"
        issueDate="2026-12-11"
        marketTemp={null}
        headline="서초·송파·중구 역세권 빌딩 매수 활기"
        brokerName="이상은"
        brokerOffice="크리딜 공인중개사사무소"
        brokerPhone="02-555-0100"
        cadence="daily"
        monthlyRegion="gbd"
        monthlyCharts={[]}
        formattedPreviewBriefing=""
        unitIssues={savedCorruptedIssues}
        selectedDeals={[]}
        dealComments={{}}
        isSectionEnabled={() => true}
      />,
    );
    expect(previewHtml).not.toContain('반도체 투톱인 삼성전자·SK하이닉스 선방으로 한국은행');
    expect(previewHtml).not.toContain('대상으로 부동산 담보대출입니다');
    expect(previewHtml).not.toContain('반복 안 돼, 고금리');

    const viewerHtml = renderToStaticMarkup(
      <NewsSection items={[]} unitIssues={savedCorruptedIssues} cadence="daily" />,
    );
    expect(viewerHtml).not.toContain('반도체 투톱인 삼성전자·SK하이닉스 선방으로 한국은행');
    expect(viewerHtml).not.toContain('대상으로 부동산 담보대출입니다');
  });

  it('7) preserves valid Korean nouns ("대비", "통과", "중과", "실거래가", "법인 명의", "토지 분할", "종로") at the end of <=44-char titles instead of amputating them', () => {
    expect(formatAxiosCardTitle('보험사 자산관리, 증여세 낮추고 상속세 재원 대비')).toBe(
      '보험사 자산관리, 증여세 낮추고 상속세 재원 대비',
    );
    expect(formatAxiosCardTitle('상가임대차 개정안 국회 본회의 통과')).toBe(
      '상가임대차 개정안 국회 본회의 통과',
    );
    expect(formatAxiosCardTitle('과밀억제권역 신설법인 사옥 취득세 중과')).toBe(
      '과밀억제권역 신설법인 사옥 취득세 중과',
    );
    expect(formatAxiosCardTitle('강남 역세권 꼬마빌딩 역대 최고 실거래가')).toBe(
      '강남 역세권 꼬마빌딩 역대 최고 실거래가',
    );
    expect(formatAxiosCardTitle('가족법인 빌딩 매입, 개인 vs 법인 명의')).toBe(
      '가족법인 빌딩 매입, 개인 vs 법인 명의',
    );
    expect(formatAxiosCardTitle('맹지 탈출 노린 인접 필지 토지 분할')).toBe(
      '맹지 탈출 노린 인접 필지 토지 분할',
    );
    expect(formatAxiosCardTitle('대형 사옥 매수세 몰리는 강남·종로')).toBe(
      '대형 사옥 매수세 몰리는 강남·종로',
    );
    // Dangling comparison postposition '전년 대비' with no metric still cleans properly
    expect(formatAxiosCardTitle('서울 상업용 빌딩 거래량 전년 대비')).toBe(
      '서울 상업용 빌딩 거래량',
    );
  });

  it('8) drops hollow zero-digit abstract noun-phrase subtitles ("예금 금리 매력과 대출 한계", "증여와 상속 재원 점검") while keeping concrete data subtitles', () => {
    expect(
      formatAxiosIssueSubtitle(
        '예금 금리 매력과 대출 한계',
        '연 3% 이상 예금 비중 확대, 은행권 금리 변곡점',
        32,
      ),
    ).toBe('');
    expect(
      formatAxiosIssueSubtitle(
        '증여와 상속 재원 점검',
        '보험사 자산관리, 증여세 낮추고 상속세 재원 대비',
        32,
      ),
    ).toBe('');
    // Concrete broker-authored subtitle with verified data still survives
    expect(
      formatAxiosIssueSubtitle(
        '기준금리 3.25%, 올해 세 번째 인상',
        '물가 부담 감안해 한은 통화정책 결정',
        32,
      ),
    ).toBe('기준금리 3.25%, 올해 세 번째 인상');
  });

  it('9) filters non-CRE retail savings-deposit and whole-life insurance product promos from CRE newsletter pool', () => {
    expect(
      isCreRelevantArticle({
        title: '보험사 자산관리, 증여세 낮추고 상속세 재원 마련',
        summary:
          '보험사 자산관리는 증여세 부담을 낮추고 종신보험금으로 상속세 재원을 마련하는 방식을 제시했습니다.',
      }),
    ).toBe(false);

    expect(
      isCreRelevantArticle({
        title: '신규 정기예금 중 연 3% 이상 특판 예금 비중 확대',
        summary: '시중은행 파킹통장과 정기예금 금리 매력이 높아지며 수신 자금이 이동하고 있습니다.',
      }),
    ).toBe(false);
  });

  it('10) enforces 2-tier unified Title+Brief AI cluster contract (subtitle omitted by default, zero "점검" spam)', () => {
    const prompt = buildTf8AxiosClusterPrompt({
      cadence: 'daily',
      preferredRegions: ['강남·서초'],
      preferredChannels: ['real_estate', 'economy_finance'],
      candidateIssues: [
        {
          id: 'cre-1',
          title: '강남 역세권 860평 상업부지 매물 출회',
          brief: '강남 트리플 역세권 860평 부지가 매물로 나왔습니다.',
          memoTone: 'amber',
          channel: 'real_estate',
          topic: 'transaction',
          sentiment: 'bullish',
          sources: ['조선비즈'],
          articleCount: 1,
        },
      ],
    });

    // AI output contract should NOT force a mandatory "subtitle" field
    expect(prompt.spec.outputContract).not.toContain('"subtitle":');
    expect(prompt.systemPrompt).toContain('[Single-Thesis-Harmony]');

    // Even if an older LLM call emits a hollow subtitle, repairAxiosClusterOutputBlock omits subtitle by default
    const repaired = repairAxiosClusterOutputBlock(
      [
        {
          id: 'cre-1',
          title: '강남 역세권 860평 상업부지 매물 출회, 20층 업무시설 개발 가능',
          subtitle: '예금 금리 매력과 대출 한계',
          brief:
            '강남 트리플 역세권 860평 상업부지가 매물로 나와 최고 20층 업무시설 개발이 가능합니다. 대형 사옥 부지 희소성이 부각되며 매수 문의가 이어집니다.',
          channel: 'real_estate',
          sentiment: 'bullish',
        },
      ],
      [
        {
          id: 'cre-1',
          title: '강남 역세권 860평 상업부지 매물 출회',
          brief: '강남 트리플 역세권 860평 부지가 매물로 나왔습니다.',
          memoTone: 'amber',
          channel: 'real_estate',
          topic: 'transaction',
          sentiment: 'bullish',
          sources: ['조선비즈'],
          articleCount: 1,
        },
      ],
      '강남 860평 20층',
    );
    expect(repaired.unitIssues[0]?.subtitle).toBeUndefined();
  });
});
