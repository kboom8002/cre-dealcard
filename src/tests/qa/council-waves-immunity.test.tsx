// @vitest-environment jsdom
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { InAppBrowserBanner } from '@/components/public/InAppBrowserBanner';
import { PhoneActionButton, isValidKrPhone } from '@/components/common/PhoneActionButton';
import { KakaoStaticMap } from '@/app/(public)/im-lite/[buildingId]/components/kakao-static-map';
import { buildDeal3TierSpecs } from '@/lib/deal-card/field-strength-tags';
import {
  isSampleBrokerName,
  sanitizeStatutoryField,
} from '@/lib/legal/broker-statutory-disclosure';
import {
  DEMO_SYNTHETIC_UUIDS,
  auditEgressText,
  scrubCouncilTextPreservingDates,
} from '@/lib/qa/frontier-council';
import { scrubTelemetryString } from '@/lib/qa/telemetry-scrubber';
import { buildBasicImDocument } from '@/domain/building/im-core/basic-im-document';
import { extractPureBuildingFacts } from '@/domain/building/im-core/facts';
import { formatBasicCoverTitle } from '@/domain/building/mobile-im/pptx/pptx-renderer';
import { buildSummaryFromOverview } from '@/domain/building/mobile-im/pptx/binder/archetype-builders';
import {
  computeCompsStats,
  readBrokerExtras,
  subjectLandPricePerPyeongManwon,
} from '@/domain/building/mobile-im/pptx/broker-extras-slides';
import { calculateFinancials } from '@/domain/building/mobile-im/financials';
import {
  buildSummaryHighlights,
  extractSummaryFacts,
  pointUpside,
} from '@/domain/building/mobile-im/pptx/summary-highlights';
import { bindRentRollTable } from '@/domain/building/mobile-im/pptx/binder/rent-roll-table-builder';
import { computeLocationFourGrades } from '@/domain/building/mobile-im/pptx/location-facts-builder';
import { splitHighlightHierarchy } from '@/domain/building/mobile-im/pptx/archetypes/a02-stat-grid';
import { toPublicDealCard } from '@/domain/public-projection/deal-card';
import { AdvisorSignatureCard } from '@/components/legal/AdvisorSignatureCard';
import { DealCardEditorColumn } from '@/app/(broker)/broker/w/dealcards/_components/DealCardEditorColumn';
import { ImBottomActionBar } from '@/app/(broker)/broker/w/im/_components/ImBottomActionBar';
import { InboxListColumn } from '@/app/(broker)/broker/w/inbox/_components/InboxListColumn';
import {
  computePriorityContactSignal,
  type InboxThreadItem,
} from '@/app/(broker)/broker/w/inbox/_components/inbox-types';
import {
  parseMemoIntoCard4,
  reconcileCard4WithLinkedIm,
  stripInternalQaMemoTag,
  summarizeMemoOneLine,
} from '@/lib/deal-card/memo-pairing';
import { computeBrokerInboxPendingCount } from '@/lib/inbox/inbox-pending-count';
import { TERMS } from '@/lib/ux/lexicon';
import { generateMacroTransitDiagram } from '@/services/macro-transit-engine';
import { renderMagazineEmail } from '@/domain/magazine/email-template';
import { NewsletterTitleStepPanel } from '@/app/(broker)/broker/magazine-editor/_components/NewsletterTitleStepPanel';
import { renderFictionalNewsletterHtmls } from '../../../scripts/qa/council-fixtures/newsletter-fictional';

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

describe('Wave 4 — 3-Frontier Council Consensus & Critical Remediation Immunity', () => {
  it('W4-01: lot/egress scrubber preserves "상가 40곳" and "월세가 0" while masking real lot numbers ("서초동 1364-28", "당산동4가 12-3")', () => {
    const poiCopy = '주변 상가 40곳 · 병의원 12개소 · 보증금·월세가 0으로 표기되지 않음';
    expect(scrubTelemetryString(poiCopy)).toBe(poiCopy);
    expect(auditEgressText(poiCopy, 'w4-poi')).toEqual([]);

    const realJibun = '서울특별시 서초구 서초동 1364-28 및 영등포구 당산동4가 12-3';
    expect(scrubTelemetryString(realJibun)).not.toContain('1364-28');
    expect(scrubTelemetryString(realJibun)).not.toContain('12-3');
    expect(auditEgressText(realJibun, 'w4-jibun').length).toBeGreaterThan(0);
  });

  it('W4-02: buildBasicImDocument eliminates null-to-zero corruption ("0㎡", "0만원/평", "0% / 0%") when land_area_sqm is unverified', () => {
    const facts = extractPureBuildingFacts({
      title: '강남구 역삼동 *** 호텔',
      address: '서울특별시 강남구 역삼동 (상세 주소 비공개)',
      posture: 'repositioning',
      asking_price_manwon: 4_500_000,
      total_gross_area_sqm: 8500,
      land_area_sqm: 0,
      building_coverage_ratio_pct: 0,
      floor_area_ratio_pct: 0,
      monthly_rent_total_manwon: 0,
      deposit_total_manwon: 0,
    });
    const doc = buildBasicImDocument(facts);
    const serialized = JSON.stringify(doc.sections);

    expect(serialized).not.toMatch(/(?:^|[^0-9,])0㎡/);
    expect(serialized).not.toContain('0㎡ (0평)');
    expect(serialized).not.toMatch(/(?:^|[^0-9,])0만원\/평/);
    expect(serialized).not.toContain('0% / 0%');
    expect(serialized).not.toContain('대지 0㎡(0평) 기반 물리적 토지 가치 확보');
    expect(serialized).not.toContain('자가 사용 또는 임대 전환 시 이중 가치');
    expect(serialized).toContain('8,500㎡ (2,571.25평)');
  });

  it('W4-03: generateMacroTransitDiagram renders generic station-centric diagram without Yeouido injection on non-YBD/GBD/CBD addresses', async () => {
    const generic = await generateMacroTransitDiagram({
      address: '경기도 용인시 기흥구 보정동',
      propertyName: '보정동 상업빌딩',
    });
    expect(generic.district).toBe('generic');
    expect(generic.svg).toContain('[ ASSET ] 보정동 상업빌딩');
    expect(generic.svg).toContain('인접 역세권 거점');
    expect(generic.svg).not.toContain('여의도역');
    expect(generic.svg).not.toContain('샛강역');
    expect(generic.svg).not.toContain('서강대교');

    const ybd = await generateMacroTransitDiagram({
      address: '서울특별시 영등포구 여의도동',
      propertyName: '여의도 오피스',
    });
    expect(ybd.district).toBe('YBD');
    expect(ybd.svg).toContain('여의도역');
  });

  it('W4-04: buildSummaryHighlights never injects owner-occupied HQ copy ("단독 사옥 사용") into operating/hotel posture', () => {
    const operatingFacts = extractSummaryFacts({
      posture: 'operating',
      body: {
        ssot_summary: {
          asset_type: '숙박시설(관광호텔)',
          zoning: '일반상업지역',
          floors_above: 15,
          floors_below: 3,
          total_gross_area_sqm: 8500,
          land_area_sqm: 820,
          asking_price_manwon: 4_500_000,
        },
      },
      enrichment: {
        locationPoi: {
          nearestStation: { name: '선릉역 2호선', walkMinutes: 5, distanceM: 380 },
        },
      },
    });
    const operatingHighlights = buildSummaryHighlights(operatingFacts).points.join(' ');
    expect(operatingHighlights).not.toContain('단독 사옥 사용');
    expect(operatingHighlights).not.toContain('사옥 공간');

    const ownerFacts = extractSummaryFacts({
      posture: 'owner_occupied',
      body: {
        ssot_summary: {
          asset_type: '업무시설',
          zoning: '제3종일반주거지역',
          floors_above: 6,
          floors_below: 1,
          total_gross_area_sqm: 1320,
          land_area_sqm: 390,
          asking_price_manwon: 1_200_000,
        },
      },
    });
    const ownerHighlights = buildSummaryHighlights(ownerFacts).points.join(' ');
    expect(ownerHighlights).toContain('사옥 공간');
  });

  it('W4-05: KakaoStaticMap masks exact coordinates on blind listings and PhoneActionButton blocks redacted/all-zero phone strings', () => {
    const blindMapHtml = renderToStaticMarkup(
      React.createElement(KakaoStaticMap, {
        lat: 37.5006,
        lng: 127.0365,
        name: '강남구 역삼동 *** 프라임급 호텔',
        addressQuery: '서울특별시 강남구 역삼동 (상세 주소 비공개)',
        isBlind: true,
      }),
    );
    expect(blindMapHtml).toContain('https://map.kakao.com/link/search/');
    expect(blindMapHtml).not.toContain('37.5006,127.0365');
    expect(blindMapHtml).toContain('카카오맵 권역 보기');

    expect(isValidKrPhone('연락처 비공개')).toBe(false);
    expect(isValidKrPhone('010-0000-0000')).toBe(false);
    expect(isValidKrPhone('02-555-2026')).toBe(true);
    const hiddenPhoneHtml = renderToStaticMarkup(
      React.createElement(PhoneActionButton, { phone: '연락처 비공개(예시)', variant: 'inline' }),
    );
    expect(hiddenPhoneHtml).toBe('');
  });

  it('W4-06: DEMO_SYNTHETIC_UUIDS assign distinct 8-hex prefixes across all 5 postures and InAppBrowserBanner stacks full-width buttons below 400px', () => {
    const prefixes = DEMO_SYNTHETIC_UUIDS.slice(0, 5).map((u) => u.slice(0, 6).toUpperCase());
    expect(new Set(prefixes).size).toBe(5);

    const bannerHtml = renderToStaticMarkup(
      React.createElement(InAppBrowserBanner, { forceShowForTest: true }),
    );
    expect(bannerHtml).toContain('flex-col');
    expect(bannerHtml).toContain('min-[400px]:flex-row');
  });

  it('W4-07: renderFictionalNewsletterHtmls produces distinct news per cadence, explicit chart authority/asOf, and 0 CC-05 egress hits', () => {
    const editions = renderFictionalNewsletterHtmls();
    expect(editions).toHaveLength(3);

    const byEdition = Object.fromEntries(editions.map((e) => [e.edition, e]));
    const monthlyNews = byEdition.monthly.sections.find((s) => s.section === 'top_news')?.excerpt ?? '';
    const dailyNews = byEdition.daily.sections.find((s) => s.section === 'top_news')?.excerpt ?? '';
    const specialNews = byEdition.special.sections.find((s) => s.section === 'top_news')?.excerpt ?? '';

    expect(monthlyNews).not.toBe(dailyNews);
    expect(dailyNews).not.toBe(specialNews);
    expect(specialNews).toContain('증여');
    expect(monthlyNews).toContain('2026.12.');

    const monthlyCharts = byEdition.monthly.sections.find((s) => s.section === 'charts')?.excerpt ?? '';
    expect(monthlyCharts).toContain('한국부동산원');
    expect(monthlyCharts).toContain('국토교통부 실거래가 공개시스템');
    expect(monthlyCharts).toContain('기준');

    for (const ed of editions) {
      expect(auditEgressText(ed.html, `nl-${ed.edition}-html`)).toEqual([]);
      expect(auditEgressText(ed.text, `nl-${ed.edition}-text`)).toEqual([]);
      for (const sec of ed.sections) {
        expect(auditEgressText(sec.excerpt, `nl-${ed.edition}-${sec.section}`)).toEqual([]);
      }
    }
  });

  it('W4-08: owner_occupied applies Korean SME corporate HQ facility loan (LTV 60% · 4.5%) + 5.5% acquisition costs and suppresses duplicate unleveraged equity', () => {
    const fin = calculateFinancials({
      posture: 'owner_occupied',
      purchasePriceKrw: 23_000_000_000,
      totalAreaSqm: 2104.88,
      platAreaSqm: 596,
    });
    expect(fin.assumedLtvPct).toBe(60);
    expect(fin.loanAmountBil).toBe(138);
    expect(fin.totalAcquisitionCostBil).toBeCloseTo(242.65, 2);
    expect(fin.initialCashWithCostsBil).toBeCloseTo(104.7, 1);
    expect(fin.disclaimer).toContain('9.4%');

    const summary = buildSummaryFromOverview(
      '| 항목 | 값 |\n|---|---|\n| 필요 실투자금 | 약 230억 원 |',
      [{ headers: ['항목', '값'], rows: [['필요 실투자금', '약 230억 원']] }],
      {
        heroCard: {
          posture: 'owner_occupied',
          askingPriceDisplay: '230억 원',
          pricePerPyeong: 36_122_061,
          ownVsLeaseSavingsBil: 7.5,
          breakevenYears: 4.2,
        },
        ssot_summary: {
          asking_price_manwon: 2_300_000,
          land_area_sqm: 596,
          total_gross_area_sqm: 2104.88,
        },
      },
      { raw_input: '연 임대료 절감액 약 7.5억원, 자가전환 손익분기 약 4.2년' },
    );
    const metrics = summary.metrics as Array<{ label: string; value: string; sub?: string }>;
    expect(metrics.find((m) => m.label === '대지 평당 매매가')?.value).toBe('12,757\u00A0만원/평');
    expect(metrics.find((m) => m.label === '예상 초기 자기자본')?.value).toBe('약 104.7억 원');
    expect(metrics.find((m) => m.label === '예상 초기 자기자본')?.sub).toContain('LTV 60%');
    expect(metrics.filter((m) => m.value.includes('230억'))).toHaveLength(1);
  });

  it('W4-09: trading A02 reconciles 1:1 with A26 land-per-pyeong comps gap and suppresses stale 13% / 20% HPR placeholders', () => {
    const tradingBody = {
      heroCard: {
        posture: 'trading',
        askingPriceDisplay: '760억 원',
        pricePerPyeong: 75_181_277,
        marketDiscountPct: 13,
        targetHprPct: 20,
      },
      ssot_summary: {
        asking_price_manwon: 7_600_000,
        land_area_sqm: 1061.9,
        land_area_pyeong: 321.2,
        total_gross_area_sqm: 3341.8,
      },
      broker_extras: {
        market_comps: [
          { kind: 'transaction', location: '샘플동', price_eok: 173, land_price_per_pyeong_manwon: 23000 },
          { kind: 'transaction', location: '샘플동', price_eok: 210, land_price_per_pyeong_manwon: 28000 },
          { kind: 'transaction', location: '샘플동', price_eok: 240, land_price_per_pyeong_manwon: 30000 },
          { kind: 'transaction', location: '샘플동', price_eok: 256, land_price_per_pyeong_manwon: 32000 },
        ],
      },
    };

    const subjectLand = subjectLandPricePerPyeongManwon(tradingBody.ssot_summary, tradingBody);
    const extras = readBrokerExtras(tradingBody)!;
    const a26Stats = computeCompsStats(extras.market_comps!, subjectLand);

    const summary = buildSummaryFromOverview(
      '| 항목 | 값 |\n|---|---|\n| 필요 실투자금 | 약 760억 원 |',
      [{ headers: ['항목', '값'], rows: [['필요 실투자금', '약 760억 원']] }],
      tradingBody,
    );
    const metrics = summary.metrics as Array<{ label: string; value: string; sub?: string }>;
    const serialized = JSON.stringify(metrics);

    expect(metrics.find((m) => m.label === '대지 평당 매매가')?.value).toBe(
      `${subjectLand!.toLocaleString('ko-KR')}\u00A0만원/평`,
    );
    expect(metrics.find((m) => m.label === '인근 실거래 평균 대비')?.value).toContain(
      `${Math.abs(a26Stats.gapPct!).toFixed(1)}% 할인`,
    );
    expect(metrics.find((m) => m.label === '총 취득원가 (부대비 포함)')?.value).toBe('약 801.8억 원');
    expect(serialized).not.toContain('13% 저평가');
    expect(serialized).not.toContain('20%');
    expect(metrics.filter((m) => m.value.includes('760억'))).toHaveLength(1);
  });

  it('W4-10: formatBasicCoverTitle eliminates "(빌딩, 242억)" duplication and development A02 labels land+building sale as "매매 희망가"', () => {
    const cover = formatBasicCoverTitle({
      address: '서울특별시 서초구 잠원동',
      buildingName: '',
      mainPurpose: '',
      askingPriceManwon: 2_420_000,
    });
    expect(cover).toBe('서초구 잠원동 상업용 빌딩 (242억)');
    expect(cover).not.toContain('(빌딩,');

    const devSummary = buildSummaryFromOverview(
      '| 항목 | 값 |\n|---|---|\n| 매매 희망가 | 242억 원 |',
      [{ headers: ['항목', '값'], rows: [['매매 희망가', '242억 원']] }],
      {
        heroCard: { posture: 'development', askingPriceDisplay: '242억 원', totalGrossAreaM2: 1882.7 },
        ssot_summary: { asking_price_manwon: 2_420_000, total_gross_area_sqm: 1882.7 },
      },
    );
    const devMetrics = devSummary.metrics as Array<{ label: string; value: string; sub?: string }>;
    expect(devMetrics.find((m) => m.label === '매매 희망가')?.sub).toBe('토지·기축 건물 일괄');
    expect(devMetrics.find((m) => m.label === '토지 매입가')).toBeUndefined();
  });

  it('W4-11: income summary-highlights separates deposit from monthly rental income and distinguishes owner-use/vacant upside targets', () => {
    const facts = extractSummaryFacts({
      posture: 'income',
      body: {
        ssot_summary: {
          asking_price_manwon: 900_000,
          land_area_sqm: 400,
          total_gross_area_sqm: 1200,
        },
        floor_leases: [
          { floor: '1F', tenant_type: '카페', deposit_manwon: 10000, rent_manwon: 600 },
          { floor: '2F', tenant_type: '디자인스튜디오', deposit_manwon: 14950, rent_manwon: 1593 },
          { floor: '5F', tenant_type: '자가(사무실)', lease_state: '자가사용', deposit_manwon: 0, rent_manwon: 0 },
        ],
      },
    });
    const hl = buildSummaryHighlights(facts);
    const leasePoint = hl.points.find((p) => p.startsWith('임대 현황')) ?? '';
    expect(leasePoint).toContain('보증금 2억 4,950만 원 예치 조건으로 월 임대료 2,193만 원의 임대 수익');
    expect(leasePoint).not.toContain('보증금 2억 4,950만 원의 임대 수익');

    const mixedUpside = pointUpside({
      posture: 'income',
      upside: {
        currentYieldPct: 2.8,
        stabilizedYieldPct: 3.4,
        diffPctP: 0.6,
        targetFloorsLabel: '2F·5F',
        hasOwnerUse: true,
        hasVacant: true,
        kind: 'market_rent',
        hasBrokerInput: false,
      },
    });
    expect(mixedUpside).toContain('공실·자가사용 호실(2F·5F)');
    expect(mixedUpside).not.toContain('미임대 호실');
  });

  it('W4-12: bindRentRollTable renders unconfirmed 0/0 occupied lease terms as "-" while preserving genuine 0 rent on Jeonse', () => {
    const result: Record<string, any> = { rentRoll: { title: '임대차 현황', content: '', tables: [] } };
    bindRentRollTable(
      {
        body: {
          preset: 'credeal_basic',
          floor_leases: [
            { floor: '1F', lease_state: '임대중', is_vacant: false, tenant_type: '상가', deposit_manwon: 0, rent_manwon: 0 },
            { floor: '2F', lease_state: '임대중', is_vacant: false, tenant_type: '전세사무실', deposit_manwon: 30000, rent_manwon: 0 },
          ],
        },
      },
      '',
      result,
    );
    const rows: string[][] = result.rentRoll.tableRows;
    // 1F unconfirmed 0/0 -> '-', '-'
    expect(rows[0].slice(5, 9)).toEqual(['-', '-', '-', '-']);
    // 2F Jeonse (deposit 30,000 > 0, rent 0) -> '30,000', '0'
    expect(rows[1][5]).toBe('30,000');
    expect(rows[1][6]).toBe('0');
  });

  it('W4-13: DealCardEditorColumn renders published_dirty headline comparison and "손님 화면에 반영됨" clean status copy', () => {
    const baseCard4 = {
      posture: 'income' as const,
      region: '강남구 역삼동',
      use: '근린생활시설',
      area: '연면적 300평',
      priceBand: '120억대',
      headline: '역삼역 도보 3분 급매 빌딩',
      points: ['코너 가시성 우수', '', ''] as [string, string, string],
      provenance: { points: ['broker', 'broker', 'broker'] as ['broker', 'broker', 'broker'] },
      card4_version: 1,
    };
    const dirtyHtml = renderToStaticMarkup(
      <DealCardEditorColumn
        selectedMemoOnly={null}
        activeItem={{
          id: 'dc-1',
          title: '강남 코너 빌딩',
          region: '강남구 역삼동',
          use: '근린생활시설',
          priceBand: '120억대',
          status: 'sent',
          updatedAt: '2026-12-06T00:00:00.000Z',
          card4: baseCard4,
        }}
        isSampleCard={false}
        isBlankCard={false}
        isAwaitingMemoGeneration={false}
        activeMemoText=""
        isGeneratingFromMemo={false}
        memoSaveStatus="idle"
        activeGenerationSource="manual"
        memoTextareaRef={{ current: null }}
        editorTargetId="dc-1"
        effectiveCard4={baseCard4}
        publishedHeadline="역삼동 코너 수익형 빌딩"
        previewLifecycle="published_dirty"
        liveUrl="/dc/f1111111-1111-1111-1111-111111111111"
        onCreateNew={() => {}}
        onFillSample={() => {}}
        onMemoTextChange={() => {}}
        onGenerateFromMemo={() => {}}
        onSaveMemoOnly={() => {}}
        onSkipMemoManual={() => {}}
        onOpenMemoImportModal={() => {}}
        onCardChange={() => {}}
        onFocusEditorUnit={() => {}}
        onOpenImForBuilding={() => {}}
      />,
    );
    expect(dirtyHtml).toContain('현재 손님 화면 제목:');
    expect(dirtyHtml).toContain('역삼동 코너 수익형 빌딩');
    expect(dirtyHtml).toContain('내 초안 제목:');
    expect(dirtyHtml).toContain('역삼역 도보 3분 급매 빌딩');

    const syncedCard4 = { ...baseCard4, headline: '역삼동 코너 수익형 빌딩' };
    const cleanHtml = renderToStaticMarkup(
      <DealCardEditorColumn
        selectedMemoOnly={null}
        activeItem={{
          id: 'dc-1',
          title: '강남 코너 빌딩',
          region: '강남구 역삼동',
          use: '근린생활시설',
          priceBand: '120억대',
          status: 'sent',
          updatedAt: '2026-12-06T00:00:00.000Z',
          card4: syncedCard4,
        }}
        isSampleCard={false}
        isBlankCard={false}
        isAwaitingMemoGeneration={false}
        activeMemoText=""
        isGeneratingFromMemo={false}
        memoSaveStatus="idle"
        activeGenerationSource="manual"
        memoTextareaRef={{ current: null }}
        editorTargetId="dc-1"
        effectiveCard4={syncedCard4}
        publishedHeadline="역삼동 코너 수익형 빌딩"
        previewLifecycle="published_clean"
        liveUrl="/dc/f1111111-1111-1111-1111-111111111111"
        onCreateNew={() => {}}
        onFillSample={() => {}}
        onMemoTextChange={() => {}}
        onGenerateFromMemo={() => {}}
        onSaveMemoOnly={() => {}}
        onSkipMemoManual={() => {}}
        onOpenMemoImportModal={() => {}}
        onCardChange={() => {}}
        onFocusEditorUnit={() => {}}
        onOpenImForBuilding={() => {}}
      />,
    );
    expect(cleanHtml).toContain(TERMS.statusReflectedOnCustomer);
  });

  it('W4-14: scrubTelemetryString preserves YY-MM-DD timestamps ("26-12-06 10:43:22") while still scrubbing real lot numbers', () => {
    const inboxLine = '미등록 열람자 · 1회 열람 26-12-06 10:43:22';
    expect(scrubTelemetryString(inboxLine)).toBe(inboxLine);
    expect(scrubTelemetryString('당산동5가 11-47 매물')).toContain('[지번비공개]');
    expect(scrubTelemetryString('번지 395-12 확인')).toContain('[번지비공개]');
  });

  it('W4-15: computeLocationFourGrades differentiates commercial POI counts (40 vs 390) and binds landPriceHistory CAGR instead of convenience-store "우수"', () => {
    const modest = computeLocationFourGrades({
      mergedStations: [],
      foodCount: 25,
      cafeCount: 10,
      convCount: 5,
      facilityLabels: ['샘플주민센터', '샘플우체국'],
      landPriceHistory: { cagrPct: 2.6, history: [{ year: '2022' }, { year: '2026' }] },
    });
    expect(modest.find((g) => g.key === 'commercial')?.grade).toBe('양호');
    expect(modest.find((g) => g.key === 'amenity')?.grade).toBe('양호');
    expect(modest.find((g) => g.key === 'amenity')?.basis).toContain('개별공시지가');

    const dense = computeLocationFourGrades({
      mergedStations: [],
      foodCount: 260,
      cafeCount: 110,
      convCount: 20,
      landPriceHistory: { cagrPct: 5.4, history: [{ year: '2021' }, { year: '2026' }] },
    });
    expect(dense.find((g) => g.key === 'commercial')?.grade).toBe('우수');
    expect(dense.find((g) => g.key === 'amenity')?.grade).toBe('우수');
  });

  it('W4-16: toPublicDealCard renders dual ㎡/평 area, uses honest unverified fallback, and AdvisorSignatureCard shows withheld phone notice', () => {
    const pub = toPublicDealCard({
      id: DEMO_SYNTHETIC_UUIDS[0],
      building: {
        id: DEMO_SYNTHETIC_UUIDS[0],
        area_signal: '강남구 GBD',
        asset_type: '오피스 빌딩',
        price_band: '450억대',
        total_area_sqm: 8500,
        is_verified: false,
      },
      signalCard: null,
      teaserDoc: null,
      brokerProfile: {
        display_name: '김도윤',
        representative_name: '김도윤',
        company: '한국상업부동산중개',
        office_address: '서울특별시 강남구 테헤란로 일대',
        office_reg_number: '11680-2024-00101',
        phone: '010-0000-0000', // sample phone -> sanitized out
        is_licensed: true,
      },
      hasImDoc: true,
      isPptxApproved: false,
      pptxDownloadUrl: '',
    });

    // Tier 2 True-Blind Spec 계약: 공개 /dc/[id]에서는 정밀 ㎡·3단 기초 제원을 숨기고 상단 평대 밴딩만 노출
    expect(pub.hero.bandedArea).toBe('연면적 약 2,500평대');
    expect(pub.threeTierSpecs.commonSpecs).toEqual([]);
    expect(pub.threeTierSpecs.buildingSpecs).toEqual([]);
    expect(pub.threeTierSpecs.purposeSpecs).toEqual([]);

    const sigHtml = renderToStaticMarkup(
      <AdvisorSignatureCard
        brokerName={pub.broker.displayName}
        brokerPhone={pub.broker.phone}
        officeName={pub.broker.officeName}
        officeAddress={pub.broker.officeAddress}
        officeRegNumber={pub.broker.officeRegNumber}
        representativeName={pub.broker.representativeName}
        isLicensed={pub.broker.isLicensed}
      />,
    );
    expect(sigHtml).toContain('연락처');
    expect(sigHtml).toContain('비공개 (상담 요청 시 안내)');
    expect(sigHtml).toContain('김도윤');
  });

  it('W4-17: splitHighlightHierarchy preserves middle-dots inside "(3호선·신분당선)" and development A02 includes +5.5% acquisition cost TCO', () => {
    const split = splitHighlightHierarchy(
      '역세권 입지 — 샘플명칭역(3호선·신분당선) 도보 4분(약 340m) 거리에 위치합니다.',
    );
    expect(split.head).toBe('역세권 입지');
    expect(split.tail).toContain('(3호선·신분당선)');
    expect(split.tail).not.toContain('3호선 — 신분당선');

    const devSummary = buildSummaryFromOverview(
      '| 항목 | 값 |\n|---|---|\n| 매매 희망가 | 242억 원 |',
      [{ headers: ['항목', '값'], rows: [['매매 희망가', '242억 원']] }],
      {
        heroCard: { posture: 'development', askingPriceDisplay: '242억 원', totalGrossAreaM2: 1882.7 },
        ssot_summary: { asking_price_manwon: 2_420_000, total_gross_area_sqm: 1882.7 },
      },
    );
    const devMetrics = devSummary.metrics as Array<{ label: string; value: string; sub?: string }>;
    expect(devMetrics.find((m) => m.label === '총 취득원가 (부대비 포함)')?.value).toBe('약 255.3억 원');
  });

  it('W4-18: computeBrokerInboxPendingCount counts pending requests across >50 owned buildings (no 20-row truncation) and deduplicates dual gate+inquiry leads', async () => {
    const brokerId = '11111111-1111-4111-8111-111111111111';
    const ownedBuildings = Array.from({ length: 65 }, (_, idx) => ({
      id: `00000000-0000-4000-8000-${String(idx + 1).padStart(12, '0')}`,
      status: 'published',
    }));
    const oldBuildingId = ownedBuildings[60].id; // outside top-20!
    const recentBuildingId = ownedBuildings[0].id;

    const mockSupabase = {
      from: (table: string) => {
        const eqMap = new Map<string, unknown>();
        const inMap = new Map<string, unknown[]>();
        const chain: Record<string, any> = {
          select: () => chain,
          eq: (c: string, v: unknown) => {
            eqMap.set(c, v);
            return chain;
          },
          in: (c: string, v: unknown[]) => {
            inMap.set(c, v);
            return chain;
          },
          or: () => chain,
          order: () => chain,
          limit: () => chain,
          then: (resolve: (val: unknown) => unknown) => {
            if (table === 'building_ssot_lite') {
              return Promise.resolve(resolve({ data: ownedBuildings, error: null }));
            }
            if (table === 'gate_requests') {
              const chunk = (inMap.get('building_id') || []) as string[];
              const allGr = [
                {
                  id: 'gr-recent-1',
                  building_id: recentBuildingId,
                  status: 'submitted',
                  reason: JSON.stringify({ name: '정수빈', phone: '010-2222-3333' }),
                },
                {
                  id: 'gr-old-61',
                  building_id: oldBuildingId,
                  status: 'broker_review',
                  reason: JSON.stringify({ name: '박원장', phone: '010-4444-5555' }),
                },
              ];
              return Promise.resolve(
                resolve({
                  data: allGr.filter((r) => chunk.includes(r.building_id)),
                  error: null,
                }),
              );
            }
            if (table === 'im_inquiry_requests') {
              return Promise.resolve(
                resolve({
                  data: [
                    // Duplicate lead on recentBuildingId + same phone 01022223333 -> deduplicated!
                    {
                      id: 'inq-dup-1',
                      building_id: recentBuildingId,
                      status: 'pending',
                      requester_phone: '01022223333',
                    },
                    // Distinct inquiry on oldBuildingId (#61)
                    {
                      id: 'inq-old-61b',
                      building_id: oldBuildingId,
                      status: 'submitted',
                      requester_phone: '01077778888',
                    },
                  ],
                  error: null,
                }),
              );
            }
            return Promise.resolve(resolve({ data: [], error: null }));
          },
        };
        return chain;
      },
    };

    const count = await computeBrokerInboxPendingCount(mockSupabase, brokerId, { wsItems: [] });
    // gr-recent-1 + gr-old-61 + inq-old-61b = 3 (inq-dup-1 deduplicated; building #61 NOT dropped!)
    expect(count).toBe(3);
  });

  it('W4-19: reconcileCard4WithLinkedIm detects Dangsan 145평 land-for-GFA & 80~90억 vs 115억 mismatch, and strips [PAIR-GOLDEN-SYNTHETIC] from display', () => {
    const mismatchedCard4 = {
      headline: '당산 역세권 임대수익 빌딩',
      posture: 'income' as const,
      region: '영등포구 당산동1가',
      use: '근린생활시설',
      area: '연면적 145평',
      gfaPyung: 145,
      priceBand: '80~90억',
      points: ['1층 근생 성업', '2층 오피스 임대', '역세권 가시성 우수'] as [string, string, string],
      provenance: { points: ['broker', 'broker', 'broker'] as ['broker', 'broker', 'broker'] },
      card4_version: 2,
    };
    const linkedIm = {
      buildingId: 'bld-dangsan-hosan',
      title: '당산동 빌딩',
      gfaSqm: 1650, // 499평
      landAreaSqm: 480, // 145평
      askingPriceManwon: 1_150_000, // 115억
    };

    const res = reconcileCard4WithLinkedIm(mismatchedCard4, linkedIm);
    expect(res.hasMismatch).toBe(true);
    expect(res.reasons.join(' ')).toContain('대지면적(145평)이 연면적으로');
    expect(res.reconciledCard4.area).toBe('연면적 499평');
    expect(res.reconciledCard4.gfaPyung).toBe(499);
    expect(res.reconciledCard4.landAreaPyung).toBe(145);
    expect(res.reconciledCard4.priceBand).toBe('110억대');

    // Also verify memo parser does not carry stale gfaPyung === landAreaPyung when only land area is given
    const reparsed = parseMemoIntoCard4(
      '영등포구 당산동1가 근린생활시설, 대지 145평, 매매가 115억, 만실 임대중',
      { gfaPyung: 145, posture: 'income' },
    );
    expect(reparsed.area).toBe('토지 100평대');

    expect(stripInternalQaMemoTag('[PAIR-GOLDEN-SYNTHETIC] 가람 업무시설 소개')).toBe('가람 업무시설 소개');
    expect(summarizeMemoOneLine('[PAIR-GOLDEN-SYNTHETIC] 가람 업무시설 소개')).not.toContain(
      'PAIR-GOLDEN-SYNTHETIC',
    );
  });

  it('W4-20: ImBottomActionBar collapses mobile secondary rows on Steps 1~3, and NewsletterTitleStepPanel starts <= 28 chars ("적정") on weekly issue label', () => {
    const noop = () => {};
    const step1BarHtml = renderToStaticMarkup(
      <ImBottomActionBar
        activeEditorTab="specs"
        isGenerating={false}
        isProvisioningSheet={false}
        isDownloadingPptx={false}
        previewLifecycle="published_clean"
        generateButtonLabel="IM 만들기"
        onChangeEdition={noop}
        onQuickGenerate={noop}
        onDownloadPptx={noop}
        onDownloadPdf={noop}
        onOpenStudio={noop}
      />,
    );
    expect(step1BarHtml).toContain('hidden xl:flex');
    expect(step1BarHtml).toContain('hidden xl:grid grid-cols-3');

    const step4BarHtml = renderToStaticMarkup(
      <ImBottomActionBar
        activeEditorTab="media_publish"
        isGenerating={false}
        isProvisioningSheet={false}
        isDownloadingPptx={false}
        previewLifecycle="published_clean"
        generateButtonLabel="IM 만들기"
        onChangeEdition={noop}
        onQuickGenerate={noop}
        onDownloadPptx={noop}
        onDownloadPdf={noop}
        onOpenStudio={noop}
      />,
    );
    expect(step4BarHtml).not.toContain('hidden xl:grid');

    const nlHtml = renderToStaticMarkup(
      <NewsletterTitleStepPanel
        yearMonthLabel="2026년 11월 5주차 주간호"
        cadence="weekly"
        regionFocus=""
        onChangeRegionFocus={noop}
        toneStance="positive"
        onChangeToneStance={noop}
        onReclusterWithTone={noop}
        preferredRegions={[]}
        preferredChannels={[]}
        selectedDealTitles={[]}
        unitIssueTitles={[]}
        isPrefsOpen={false}
        onTogglePrefsOpen={noop}
        canUndoRecluster={false}
        onUndoRecluster={noop}
        savingPrefs={false}
        isAiClustering={false}
        onSavePreferencesAndCluster={noop}
        onTogglePreferredRegion={noop}
        onTogglePreferredChannel={noop}
        onChangeCadence={noop}
        onChangeIssueDate={noop}
        onChangeYearMonth={noop}
        onChangeHeadline={noop}
        onChangeMarketTemp={noop}
        onApplyDraft={noop}
        onNotifyEditorFocus={noop}
        onNextToContent={noop}
        issueYear={2026}
        issueMonth={11}
        issueDateStr="2026-12-06"
        brokerName="E2E 테스트 브로커"
        headline=""
        summary=""
        briefingTitle=""
        briefingBody=""
        marketTemp={null}
      />,
    );
    expect(nlHtml).toContain('적정 (22/28자)');
    expect(nlHtml).not.toContain('주의 · 줄바꿈');
  });

  it('W4-21: InboxListColumn replaces unactionable "🔥 먼저 연락" with "🔥 반복 열람" on anonymous rows and eliminates duplicate "1회 열람" text', () => {
    const anonOnce: InboxThreadItem = {
      id: 'view_bld1_anon_fp1',
      clientName: '익명 열람객',
      clientPhone: '',
      clientEmail: '',
      clientGrade: '일반',
      buildingTitle: '영등포구 당산동1가 근린생활시설',
      buildingId: 'bld-1',
      latestEvent: '딜카드를 열람했습니다',
      updatedAt: '2026-12-06T10:43:22.000Z',
      lastActivityAt: '2026-12-06T10:43:22.000Z',
      openCount: 1,
      isRead: true,
      status: 'active',
      shareToken: '',
      events: [],
      budget: '',
      preferredRegion: '',
    };
    const anonRepeat: InboxThreadItem = {
      ...anonOnce,
      id: 'view_bld2_anon_fp2',
      buildingTitle: '부동산뉴스',
      openCount: 6,
      status: 'high_interest',
    };
    const contactableHot: InboxThreadItem = {
      ...anonOnce,
      id: 'custom_vip_1',
      clientName: '박상훈 대표',
      clientPhone: '010-2345-6789',
      openCount: 3,
      status: 'high_interest',
    };

    expect(computePriorityContactSignal(anonRepeat)?.badgeLabel).toBe('🔥 반복 열람 신호');
    expect(computePriorityContactSignal(contactableHot)?.badgeLabel).toContain('먼저 연락');

    const noop = () => {};
    const html = renderToStaticMarkup(
      <InboxListColumn
        threads={[anonOnce, anonRepeat, contactableHot]}
        filteredThreads={[anonOnce, anonRepeat, contactableHot]}
        pendingCount={0}
        activeThread={anonOnce}
        activeFilter="all"
        searchQuery=""
        viewMode="simple"
        busyAction={null}
        onFilterChange={noop}
        onSearchChange={noop}
        onViewModeChange={noop}
        onSelectThread={noop}
        onOpenNewClientModal={noop}
        onOpenBulkImportModal={noop}
      />,
    );

    // Extract text of anonOnce row -> '익명 열람 합계 1회 · 고객 미확인' must appear cleanly without promoting to contactable hot lead
    const anonOnceMatch = html.match(
      /data-testid="inbox-thread-row-view_bld1_anon_fp1"[\s\S]*?<\/div>\s*<\/div>/,
    );
    const anonOncePlain = (anonOnceMatch?.[0] || html).replace(/<[^>]+>/g, ' ');
    expect(anonOncePlain).toContain('익명 열람 합계 1회');

    // Anonymous repeat row shows honest unconfirmed anonymous aggregate, while contactable row keeps '🔥 먼저 연락'
    expect(html).toContain('익명 열람 합계 6회 · 고객 미확인');
    expect(html).toContain('🔥 먼저 연락');
    expect(html).not.toContain('미등록 열람자 · 6회 열람 · 🔥 먼저 연락');
  });
});
