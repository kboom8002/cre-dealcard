// @vitest-environment jsdom
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { InAppBrowserBanner } from '@/components/public/InAppBrowserBanner';
import { buildDeal3TierSpecs } from '@/lib/deal-card/field-strength-tags';
import {
  isSampleBrokerName,
  sanitizeStatutoryField,
} from '@/lib/legal/broker-statutory-disclosure';
import { auditEgressText, scrubCouncilTextPreservingDates } from '@/lib/qa/frontier-council';
import { scrubTelemetryString } from '@/lib/qa/telemetry-scrubber';
import { formatBasicCoverTitle } from '@/domain/building/mobile-im/pptx/pptx-renderer';
import { generateMacroTransitDiagram } from '@/services/macro-transit-engine';
import { renderMagazineEmail } from '@/domain/magazine/email-template';
import { NewsletterTitleStepPanel } from '@/app/(broker)/broker/magazine-editor/_components/NewsletterTitleStepPanel';

describe('Wave 1 — 4-Door UX, DealCard, Inbox & Scrubber Immunity', () => {
  it('W1-01: preserves Korean instrumental particle "메모로 30초" without false-positive road-number scrubbing while masking real road/lot numbers', () => {
    const cleanUi = '매물 메모로 30초 만에 만들기 · 무료로 3건 체험';
    expect(scrubTelemetryString(cleanUi)).toBe(cleanUi);
    expect(auditEgressText(cleanUi, 'w1-ui')).toEqual([]);

    const realLeak = '서교동 395-12 및 테헤란로 152 빌딩';
    expect(scrubTelemetryString(realLeak)).not.toContain('395-12');
    expect(scrubTelemetryString(realLeak)).not.toContain('테헤란로 152');
    expect(auditEgressText(realLeak, 'w1-leak').length).toBeGreaterThan(0);
  });

  it('W1-03a: renders compact 2-row InAppBrowserBanner preserving Safari/Chrome label and 44px touch targets', () => {
    const html = renderToStaticMarkup(React.createElement(InAppBrowserBanner, { forceShowForTest: true }));
    expect(html).toContain('data-testid="inapp-webview-banner"');
    expect(html).toContain('외부 브라우저(Safari/Chrome)로 열기');
    expect(html).toContain('링크 복사');
    expect(html).toContain('min-h-[44px]');
  });

  it('W1-03b: collapses duplicate undisclosed deposit/rent ("상세 확인 / 상세 확인") into a single clean label while preserving real numbers', () => {
    const undisclosed = buildDeal3TierSpecs({
      posture: 'income',
      depositDisplay: '상세 확인',
      monthlyRentDisplay: '상세 확인',
    });
    expect(undisclosed.purposeSpecs[0]).toEqual({
      label: '보증금 / 월세',
      value: '상세 제안서 확인',
    });

    const real = buildDeal3TierSpecs({
      posture: 'income',
      depositDisplay: '5억',
      monthlyRentDisplay: '3,200만',
    });
    expect(real.purposeSpecs[0]).toEqual({
      label: '보증금 / 월세',
      value: '5억 / 3,200만',
    });
  });

  it('W1-03c: filters raw test/account handles ("testuser", "e2e-playwright") from public statutory broker names', () => {
    expect(isSampleBrokerName('testuser')).toBe(true);
    expect(isSampleBrokerName('공인중개사 testuser')).toBe(true);
    expect(sanitizeStatutoryField('testuser', 'name')).toBeNull();
    expect(sanitizeStatutoryField('김도윤 대표중개사', 'name')).toBe('김도윤 대표중개사');
  });
});

describe('Wave 2 — IM PPTX Duplicate Sentence, Cover Title & Coordinate Scrubbing Immunity', () => {
  it('W2-01: formatBasicCoverTitle prevents doubled "사무용빌딩 빌딩" when purpose already ends in 빌딩', () => {
    const title = formatBasicCoverTitle({
      address: '서울특별시 서초구 서초동',
      buildingName: '',
      mainPurpose: '업무시설(사무용빌딩)',
      askingPriceManwon: 2300000,
    });
    expect(title).not.toContain('빌딩 빌딩');
  });

  it('W2-02: YBD macro transit SVG differentiates map callout vs legend label so PPTX-H1 sees zero DUPLICATE_SENTENCE', async () => {
    const ybd = await generateMacroTransitDiagram({
      address: '서울특별시 영등포구 여의도동',
      propertyName: '샘플빌딩',
    });
    expect(ybd.svg).toContain('신안산선 (2025/2026 예정)');
    const textMatches = Array.from(ybd.svg.matchAll(/<text[^>]*>([^<]+)<\/text>/g)).map((m) =>
      m[1].trim(),
    );
    const sinansanExactCount = textMatches.filter((t) => t === '신안산선 (2025/2026 예정)').length;
    expect(sinansanExactCount).toBe(1);
  });

  it('W2-03: scrubCouncilTextPreservingDates scrubs raw Korea GPS coordinates while preserving ISO dates', () => {
    const out = scrubCouncilTextPreservingDates(
      '2026-12-06 기준 https://map.kakao.com/link/map/GBD오피스,37.5074,127.0592',
    );
    expect(out).toContain('2026-12-06');
    expect(out).not.toContain('37.5074');
    expect(out).not.toContain('127.0592');
  });
});

describe('Wave 3 — Newsletter Studio Subject Parity & Fictional Edition Copy Immunity', () => {
  it('W3-02: NewsletterTitleStepPanel mobile subject preview matches renderMagazineEmail 1:1', () => {
    const email = renderMagazineEmail({
      brokerName: '김도윤 대표중개사',
      brokerContact: '02-555-2026',
      edition: {
        title: '기준금리 동결 속 역세권 근생 점검',
        headline: '• 핵심 요약입니다.',
        marketTemp: '선별 매수',
        date: '2026-12-06',
        url: 'https://credeal.net/magazine/kim/2026-12-06',
        issueSerialNumber: 12,
      },
      unsubscribeUrl: 'https://credeal.net/unsubscribe?t=tok',
      isAd: true,
    });
    expect(email.subject).toBe('(광고) 기준금리 동결 속 역세권 근생 점검 | [자문 제12호] · 김도윤 대표중개사');

    const noop = () => {};
    const panelHtml = renderToStaticMarkup(
      React.createElement(NewsletterTitleStepPanel, {
        yearMonthLabel: '2026년 12월호',
        cadence: 'weekly',
        regionFocus: '',
        onChangeRegionFocus: noop,
        toneStance: 'neutral',
        onChangeToneStance: noop,
        onReclusterWithTone: noop,
        preferredRegions: [],
        preferredChannels: [],
        selectedDealTitles: [],
        unitIssueTitles: [],
        selectedDealSummaries: [],
        unitIssueEvidence: [],
        monthlyStatsSummary: '',
        headline: '기준금리 동결 속 역세권 근생 점검',
        summary: '',
        briefingTitle: '',
        briefingBody: '',
        issueYear: 2026,
        issueMonth: 12,
        issueDateStr: '2026-12-06',
        brokerName: '김도윤 대표중개사',
        marketTemp: '선별 매수',
        showMarketTempBadge: false,
        onChangeShowMarketTempBadge: noop,
        isPrefsOpen: false,
        onTogglePrefsOpen: noop,
        canUndoRecluster: false,
        onUndoRecluster: noop,
        savingPrefs: false,
        isAiClustering: false,
        onSavePreferencesAndCluster: noop,
        onTogglePreferredRegion: noop,
        onTogglePreferredChannel: noop,
        onChangeCadence: noop,
        onChangeIssueDate: noop,
        onChangeYearMonth: noop,
        onChangeHeadline: noop,
        onChangeMarketTemp: noop,
        onApplyDraft: noop,
        onNotifyEditorFocus: noop,
        onNextToContent: noop,
        issueSerialNumber: 12,
      }),
    );

    // First 24 chars of email.subject ("(광고) 기준금리 동결 속 역세권 근생 점검") appear at the start of the mobile gauge preview!
    expect(panelHtml).toContain('(광고) 기준금리 동결 속 역세권 근생 점검');
    expect(panelHtml).not.toContain('(광고) [김도윤 대표중개사]');
  });
});
