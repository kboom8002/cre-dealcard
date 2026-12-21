// @vitest-environment jsdom
import React from 'react';
import { describe, it, expect } from 'vitest';
import { render, screen, fireEvent } from '@testing-library/react';
import fs from 'node:fs';
import path from 'node:path';
import { renderToStaticMarkup } from 'react-dom/server';
import { evaluateUnifiedPublishGate } from '@/domain/magazine/publish-rights-gate';
import { OgImage, makeTranslate } from '@/lib/magazine/og-image-render';
import { KakaoBubblePreview } from '@/components/broker/deal-card/KakaoBubblePreview';
import { EditionListSidebar } from '@/app/(broker)/broker/magazine-editor/_components/EditionListSidebar';

describe('261221_v1 Sangdeok Audit Wave 0 ~ Wave 2 Regressions', () => {
  it('P.3: BrokerSeniorLayout applies data-pastel-pill="true" on pastel active nav pills', () => {
    const src = fs.readFileSync(
      path.join(process.cwd(), 'src/components/layout/BrokerSeniorLayout.tsx'),
      'utf8',
    );
    expect(src).toContain('data-pastel-pill={item.id !== "home" ? "true" : undefined}');
  });

  it('P.8~9: publish-rights-gate removes developer jargon and 422 never forces saveState="error"', () => {
    const gate = evaluateUnifiedPublishGate({
      cadence: 'daily',
      content: {
        kind: 'daily',
        headline: '일간 동향',
        briefing: '강남권 근생 매물 10월 거래 12건입니다.',
        unitIssues: [
          {
            id: 'curated-eco-1',
            title: '예시 기사',
            brief: '기본 예시 문장입니다.',
            licenseKind: 'curated_static_fallback',
          },
        ],
      },
    });
    expect(gate.passed).toBe(false);
    expect(gate.httpStatus).toBe(422);
    const joined = gate.hardBlocks.join(' ');
    expect(joined).not.toContain('큐레이션 폴백');
    expect(joined).not.toContain('오프라인 정적 예시');
    expect(joined).toContain('기본 예시 기사');

    const hookSrc = fs.readFileSync(
      path.join(
        process.cwd(),
        'src/app/(broker)/broker/magazine-editor/_hooks/useNewsletterPublishAndDispatch.ts',
      ),
      'utf8',
    );
    expect(hookSrc).toContain('if (errorStatus !== 422)');

    const pageSrc = fs.readFileSync(
      path.join(process.cwd(), 'src/app/(broker)/broker/magazine-editor/page.tsx'),
      'utf8',
    );
    expect(pageSrc).toContain('newsletter-strip-fallback-publish-btn');
    expect(pageSrc).toContain('s.autosave.status !== "conflict" && !s.autosave.conflictInfo');
  });

  it('P.10: WorkspaceShell resets mobile window scroll to top on list-to-editor transition', () => {
    const wsSrc = fs.readFileSync(
      path.join(process.cwd(), 'src/components/workspace/WorkspaceShell.tsx'),
      'utf8',
    );
    expect(wsSrc).toContain('window.scrollTo({ top: 0, left: 0, behavior: "instant" as ScrollBehavior })');
  });

  it('P.2: broker/page.tsx uses Suspense instant shell and home-aggregated excludes published_snapshot', () => {
    const homePageSrc = fs.readFileSync(
      path.join(process.cwd(), 'src/app/(broker)/broker/page.tsx'),
      'utf8',
    );
    expect(homePageSrc).toContain('<Suspense fallback={<BrokerHome4Doors data={shellData} isLoading />}>');

    const aggSrc = fs.readFileSync(
      path.join(process.cwd(), 'src/domain/broker/home-aggregated.ts'),
      'utf8',
    );
    expect(aggSrc).toContain('excludePublishedSnapshot: true');

    const repoSrc = fs.readFileSync(
      path.join(process.cwd(), 'src/lib/workspace/workspace-repository.ts'),
      'utf8',
    );
    expect(repoSrc).toContain('excludePublishedSnapshot?: boolean');
    expect(repoSrc).toContain('version, doc_hash');
    expect(repoSrc).not.toContain('published_version');
  });

  it('P.5: EditionListSidebar renders high-contrast navy active cadence pill and 1-tap all/cadence toggle', () => {
    const toggled: string[] = [];
    render(
      <EditionListSidebar
        editions={[
          {
            id: 'ed-d1',
            cadence: 'daily',
            slug: '2026-12-21',
            title: '일간 브리핑',
            status: 'draft',
            issueDate: '2026-12-21',
            updatedAt: '2026-12-21T00:00:00Z',
          } as any,
          {
            id: 'ed-w1',
            cadence: 'weekly',
            slug: 'W51-2026',
            title: '주간 브리핑',
            status: 'draft',
            issueDate: '2026-12-19',
            updatedAt: '2026-12-19T00:00:00Z',
          } as any,
        ]}
        editionId="ed-d1"
        cadence="daily"
        yearMonthLabel="2026년 12월 21일(월) 일간호"
        editionCadenceFilter="daily"
        onChangeEditionCadenceFilter={(next) => toggled.push(String(next))}
        editionStatusFilter="all"
        onChangeEditionStatusFilter={() => {}}
        editionSearchQuery=""
        onChangeEditionSearchQuery={() => {}}
        listViewMode="simple"
        onChangeListViewMode={() => {}}
        onStartNewThisMonth={() => {}}
        onChangeCadence={() => {}}
        onSelectExistingEdition={() => {}}
        onDuplicateEdition={() => {}}
        onRequestDeleteEdition={() => {}}
      />,
    );

    const dailyTab = screen.getByTestId('quickstart-cadence-daily');
    expect(dailyTab.className).toContain('bg-[#0F172A]');
    expect(dailyTab.className).toContain('text-white');

    // Filtered to daily only (weekly hidden)
    expect(screen.getByText('일간 브리핑')).toBeTruthy();
    expect(screen.queryByText('주간 브리핑')).toBeNull();

    const toggleBtn = screen.getByTestId('edition-cadence-filter-toggle-btn');
    expect(toggleBtn.textContent).toContain('전체 2건 보기');
    fireEvent.click(toggleBtn);
    expect(toggled).toEqual(['all']);
  });

  it('P.6 & P.7: OgImage upgrades readability sizes and embeds https broker avatar photo when present', () => {
    const html = renderToStaticMarkup(
      <OgImage
        m={{
          date: '2026-12-21',
          dateLabel: '2026.12.21',
          dateKorean: '2026년 12월 21일 (월)',
          cadence: 'daily',
          headline: '강남권 상업용 빌딩 매수세 회복',
          marketTemp: null,
          keywords: [],
          themeTitle: null,
          briefing: null,
          brokerName: '홍길동',
          company: '제이에스부동산중개(주)',
          phone: '010-0000-0000',
          photoUrl: 'https://example.com/avatar.jpg',
          regions: [],
          stats: [],
          deals: [],
        }}
        t={makeTranslate(true)}
        width={1200}
        height={630}
      />,
    );
    expect(html).toContain('font-size:44px');
    expect(html).toContain('font-size:38px');
    expect(html).toContain('font-size:46px');
    expect(html).toContain('https://example.com/avatar.jpg');

    const viewerSrc = fs.readFileSync(
      path.join(process.cwd(), 'src/app/(magazine)/magazine/[brokerId]/[date]/magazine-view.tsx'),
      'utf8',
    );
    expect(viewerSrc).toContain('viewer-broker-avatar-img');
  });

  it('P.7 #1: Stale-date confirmation modal is strictly scoped to daily cadence', () => {
    const pageSrc = fs.readFileSync(
      path.join(process.cwd(), 'src/app/(broker)/broker/magazine-editor/page.tsx'),
      'utf8',
    );
    expect(pageSrc).toContain('s.cadence === "daily"');
    expect(pageSrc).toContain('w04-publish-confirm-today-btn');
    expect(pageSrc).toContain('오늘 날짜(${todayDate})로 맞춰 공유 (권장)');
  });

  it('P.11: Mobile 보내기 hides duplicate sticky mirror and uses semantic amber/emerald buttons', () => {
    const pageSrc = fs.readFileSync(
      path.join(process.cwd(), 'src/app/(broker)/broker/magazine-editor/page.tsx'),
      'utf8',
    );
    expect(pageSrc).toContain('s.activeStep === "send"');
    expect(pageSrc).toContain('dispatch.originState !== "conflict_or_error"');

    const slotSrc = fs.readFileSync(
      path.join(process.cwd(), 'src/app/(broker)/broker/magazine-editor/_components/NewsletterPreviewSlot.tsx'),
      'utf8',
    );
    expect(slotSrc).toContain('bg-amber-600 hover:bg-amber-700 text-white');
    expect(slotSrc).toContain('bg-[#047857] hover:bg-[#065F46] text-white');
  });

  it('P.16: DealCard OG bumps label to 50px/v=sz3 and KakaoBubblePreview renders dark #0F172A 2x2 card', () => {
    const ogSrc = fs.readFileSync(
      path.join(process.cwd(), 'src/app/api/og/deal/[id]/kakao-v2/route.tsx'),
      'utf8',
    );
    expect(ogSrc).toContain("fontSize: '50px'");
    expect(ogSrc).toContain('>매매 희망가<');

    const dcSrc = fs.readFileSync(
      path.join(process.cwd(), 'src/app/(public)/dc/[id]/page.tsx'),
      'utf8',
    );
    expect(dcSrc).toContain('?v=sz3');

    render(
      <KakaoBubblePreview
        card4={{
          posture: 'income',
          region: '마포구 동교동',
          use: '근생·임대 빌딩',
          priceBand: '70억대',
          points: ['1층 카페 입점', '역세권 코너', '안정적 임대 구조'],
          gfaPyung: 436,
          headline: '동교동 생활밀착 임차형 근생',
        } as any}
      />,
    );
    const darkCard = screen.getByTestId('dealcard-detail-dark-card');
    expect(darkCard.getAttribute('data-theme-lock')).toBe('dark');
    expect(darkCard.textContent).toContain('매매 희망가');
    expect(darkCard.textContent).toContain('70억대');
  });

  it('P.4 & P.12~13: IM photo card uses min-h-[44px] + ml-auto delete group and profile logout uses mt-5', () => {
    const imPanels = fs.readFileSync(
      path.join(process.cwd(), 'src/app/(broker)/broker/w/im/_components/ImEditorPanels.tsx'),
      'utf8',
    );
    expect(imPanels).toContain('ml-auto flex items-center gap-1.5 shrink-0');

    const profileSrc = fs.readFileSync(
      path.join(process.cwd(), 'src/app/(broker)/broker/profile/page.tsx'),
      'utf8',
    );
    expect(profileSrc).toContain('<form action={logout} className="mt-5">');
  });
});
