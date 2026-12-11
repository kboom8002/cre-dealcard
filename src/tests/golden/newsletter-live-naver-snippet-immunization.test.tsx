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
import { repairAxiosClusterOutputBlock } from '@/ai/prompts/magazine-taskflow';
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
});
