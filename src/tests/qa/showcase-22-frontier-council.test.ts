import { describe, expect, it } from 'vitest';
import {
  auditEgressPack,
  buildFixtureShowcase22RawReplies,
  buildGen2Showcase22GroundingCatalog,
  buildShowcase22AppPrompt,
  buildShowcase22EvidenceMarkdown,
  buildShowcase22GroundingCatalog,
  compileShowcase22CouncilReport,
  fictionalizeShowcaseTextForEgress,
  FRONTIER_PROVIDERS,
  renderShowcase22CouncilMarkdown,
  reverseFictionalShowcaseText,
  runGen2ColdHoldoutPipeline,
  verifyCouncilGovernanceInvariants,
} from '@/lib/qa/frontier-council';
import { countDealCardChars, isCompleteDealCardLine } from '@/lib/deal-card/copy-limits';
import { cleanBlindPoints, validateBlindPoints } from '@/lib/deal-card/blind-guard';
import { DEALCARD_SHOWCASE_8, IM_SHOWCASE_8, NEWSLETTER_SHOWCASE_6 } from '@/lib/qa/output-showcase-scenarios';
import {
  CANONICAL_V3_SHOWCASE_DEALCARD_COPY,
  hasUnbandedExactRentInBlindBriefing,
  hasUnverifiedFullOccupancyClaim,
} from '@/lib/qa/frontier-council/showcase-22-council';
import { renderPreparedDeckToVectorHtml } from '@/domain/building/mobile-im/pdf/basic-im-vector-html';
import { collectSourceGoldenNeedles } from '../../../scripts/qa/council-fixtures/fictionalize-golden';

const PUBLIC_SUBWAY_STATION_RE = /^[가-힣0-9]{2,8}역$/;

describe('22-Showcase × 3-Frontier App Co-Evolution Pipeline (CC-01 ~ CC-05)', () => {
  it('CC-05: produces 0 egress leaks across all 22 scenarios + 3 app prompts while preserving exact Korean char budgets & reversible aliases', () => {
    const catalog = buildShowcase22GroundingCatalog();
    expect(catalog).toHaveLength(22);

    // Equal-syllable & reversible place alias check
    const samples = [
      '강남·양재역 인접 즉시입주 법인 사옥',
      '이대역 일반상업지역 정방형 코너 신축부지',
      '보정역 도보권 장기 우량임차 근생빌딩',
    ];
    for (const s of samples) {
      const fict = fictionalizeShowcaseTextForEgress(s);
      expect(countDealCardChars(fict)).toBe(countDealCardChars(s));
      expect(reverseFictionalShowcaseText(fict)).toBe(s);
    }

    const packId = 'pack-20261208-t195000';
    const buildStamp = 'cre-showcase-v3.1-c146a4e3';
    const evidenceMd = buildShowcase22EvidenceMarkdown({
      packId,
      buildStamp,
      generatedAtIso: '2026-12-08T10:50:00.000Z',
      catalog,
    });

    const files = [
      { where: 'showcase-22-evidence-bundle.md', text: evidenceMd },
      ...FRONTIER_PROVIDERS.map((p) => ({
        where: `prompt-${p}.md`,
        text: buildShowcase22AppPrompt(p, { packId, buildStamp, catalog }),
      })),
    ];

    const needles = collectSourceGoldenNeedles(process.cwd()).filter(
      (n) => !PUBLIC_SUBWAY_STATION_RE.test(n),
    );
    // Round 1 Co-Evolution Immunity: non-administrative '*면' nouns + floor numbers NEVER corrupt `1층` -> `일대층` or `1·3층 임대 중, 2층`
    expect(fictionalizeShowcaseTextForEgress('대로·공원 접면 1층에 검증된 브랜드')).toBe(
      '대로·공원 접면 1층에 검증된 브랜드',
    );
    expect(fictionalizeShowcaseTextForEgress('1·3층 임대 중, 2층 공실 부담 완화')).toBe(
      '1·3층 임대 중, 2층 공실 부담 완화',
    );
    expect(fictionalizeShowcaseTextForEgress('서울특별시 마포구 동교동 189-6')).toBe(
      '서울특별시 마포구 동교동 일대',
    );
    expect(fictionalizeShowcaseTextForEgress('지번(1263) 비노출')).toBe('지번(비공개) 비노출');
    expect(evidenceMd).not.toMatch(/일대층|일대호|지번\(\d+\)/);

    // Round 1 Co-Evolution Immunity: IM customer-facing postureLabel & handoverNote have ZERO QA test tags
    for (const im of IM_SHOWCASE_8) {
      expect(im.postureLabel).not.toMatch(/TSV|무사진|21호실|\(표준\)/);
      expect(im.handoverNote).not.toMatch(/TSV|자동 보간/);
    }

    // Round 1 Co-Evolution Immunity: Blind-guard blocks & cleans unconfirmed franchise lease negotiations
    const unconfirmedCheck = validateBlindPoints(['1층 대형 프랜차이즈 카페 입점 협의 중']);
    expect(unconfirmedCheck.isValid).toBe(false);
    expect(cleanBlindPoints(['1층 스타벅스 입점 협의 중'])[0]).not.toContain('협의 중');

    const audit = auditEgressPack(files, {
      needles,
      allowDemoSeedUuids: true,
    });

    expect(audit.hits).toEqual([]);
    expect(audit.passed).toBe(true);
  });

  it('CC-01 ~ CC-04: compiles 3-app Triad consensus, reverse-maps Red-Pen quotes, excludes builder/sycophant, and rejects hallucinated spans', () => {
    const catalog = buildShowcase22GroundingCatalog();
    const rawReplies = buildFixtureShowcase22RawReplies(catalog);

    // Inject 1 hallucinated ungrounded pin into Gemini and 1 fictionalized DC-05 pin into Claude
    const geminiParsed = JSON.parse(
      rawReplies.gemini.match(/```json\s*([\s\S]*?)```/)![1],
    );
    geminiParsed.redPenPins.push({
      caseId: 'DC-01',
      targetLabel: 'DC-01:point1',
      reasonCode: 'ai_translation_tone',
      severity: 'major',
      governanceScope: 'auto_patchable',
      originalText: '번들에 전혀 존재하지 않는 완전히 지어낸 환각 문장입니다',
      suggestedText: '대체 문장',
      note: '환각 테스트',
    });
    rawReplies.gemini = `\`\`\`json\n${JSON.stringify(geminiParsed, null, 2)}\n\`\`\``;

    const claudeParsed = JSON.parse(
      rawReplies.claude.match(/```json\s*([\s\S]*?)```/)![1],
    );
    claudeParsed.redPenPins.push({
      caseId: 'DC-05',
      targetLabel: 'DC-05:headline',
      reasonCode: 'hook_persuasion_weak',
      severity: 'major',
      governanceScope: 'auto_patchable',
      originalText: '서원역 상업지역 정방형 코너 신축부지',
      suggestedText: '서원역 상업지역 정방형 코너 개발부지',
      note: '서원역(이대역) 개발부지 성격 선명화',
    });
    rawReplies.claude = `\`\`\`json\n${JSON.stringify(claudeParsed, null, 2)}\n\`\`\``;

    const report = compileShowcase22CouncilReport({
      rawReplies,
      catalog,
      builderProvider: 'none',
      packId: 'pack-test',
      buildStamp: 'v3.1',
      nowIso: '2026-12-08T10:55:00.000Z',
    });

    expect(report.providers.claude.roleMode).toBe('voting_critic');
    expect(report.providers.chatgpt.roleMode).toBe('voting_critic');
    expect(report.providers.gemini.roleMode).toBe('voting_critic');

    // Gemini's hallucinated quote is rejected by CC-02
    expect(report.rejectedPins).toHaveLength(1);
    expect(report.rejectedPins[0]?.provider).toBe('gemini');
    expect(report.rejectedPins[0]?.reasonKo).toContain('CC-02');

    // Claude's fictionalized quote "서원역..." is accepted AND reverse-mapped back to canonical "이대역..."!
    const dc05Pin = report.autoPatchableQueue.find((p) => p.caseId === 'DC-05');
    expect(dc05Pin).toBeDefined();
    expect(dc05Pin?.originalText).toBe('이대역 상업지역 정방형 코너 신축부지');
    expect(dc05Pin?.suggestedText).toBe('이대역 상업지역 정방형 코너 개발부지');

    // ChatGPT's human_tier1_2_decision pin stays in humanDecisionQueue (CC-04)
    expect(report.humanDecisionQueue.some((p) => p.caseId === 'NL-M2')).toBe(true);
    expect(report.autoPatchableQueue.some((p) => p.caseId === 'NL-M2')).toBe(false);

    // DC-02 flagged NEEDS_POLISH by 2 reviewers (Claude + ChatGPT) -> P1_DISAGREEMENT_OR_LOW
    const dc02Row = report.triadReport.rows.find((r) => r.caseId === 'DC-02');
    expect(dc02Row?.priorityTier).toBe('P1_DISAGREEMENT_OR_LOW');
    expect(dc02Row?.overallAverage).toBeLessThan(5);

    const md = renderShowcase22CouncilMarkdown(report);
    expect(md).toContain('AUTO_PATCHABLE');
    expect(md).toContain('이대역 상업지역 정방형 코너 개발부지');

    // CC-01 Builder Exclusion + CC-03 Anti-Sycophancy Disqualification check
    const sycophantChatgpt = JSON.parse(
      rawReplies.chatgpt.match(/```json\s*([\s\S]*?)```/)![1],
    );
    sycophantChatgpt.controlScores['Sample-K'] = 4.5; // fails ncMaxScore (2.9)
    const reportExcluded = compileShowcase22CouncilReport({
      rawReplies: {
        ...rawReplies,
        chatgpt: `\`\`\`json\n${JSON.stringify(sycophantChatgpt, null, 2)}\n\`\`\``,
      },
      catalog,
      builderProvider: 'claude',
    });
    expect(reportExcluded.providers.claude.roleMode).toBe('builder_advisory');
    expect(reportExcluded.providers.chatgpt.roleMode).toBe('disqualified_sycophancy');
    expect(reportExcluded.recordsByReviewer.broker).toBeUndefined();
    expect(reportExcluded.recordsByReviewer.planner1).toBeUndefined();

    // Rule 84: core council governance invariants remain 100% green
    const gov = verifyCouncilGovernanceInvariants();
    expect(gov.passed).toBe(true);
  });

  it('Round 2 Co-Evolution Immunity: non-Seoul R-ONE missing data renders cashflow fallback (zero fake +0.00%), 1-line DealCard budgets, and distinct/clean cover photos', async () => {
    // 1) All 8 canonical DealCards pass 1-line char limits (headline <= 20, points <= 22), completeness, and blind-guard
    for (const [caseId, spec] of Object.entries(CANONICAL_V3_SHOWCASE_DEALCARD_COPY)) {
      expect(countDealCardChars(spec.headline), `${caseId}:headline length`).toBeLessThanOrEqual(20);
      expect(isCompleteDealCardLine(spec.headline, 20), `${caseId}:headline complete`).toBe(true);
      for (const pt of spec.points) {
        expect(countDealCardChars(pt), `${caseId} point "${pt}" length`).toBeLessThanOrEqual(22);
        expect(isCompleteDealCardLine(pt, 22), `${caseId} point "${pt}" complete`).toBe(true);
      }
      expect(validateBlindPoints([...spec.points]).isValid, `${caseId} blind-guard`).toBe(true);
    }

    // 2) DC-05 development land band matches IM-05 (대지 약 110평대) & DC-08 area matches IM-08 (1088.6㎡ = 329평)
    const catalog = buildShowcase22GroundingCatalog();
    const dc05Quad = catalog.find((c) => c.caseId === 'DC-05')?.copySlots.find((s) => s.slotId === 'DC-05:quad')?.canonicalText;
    expect(dc05Quad).toContain('대지 약 110평대');
    const dc08 = DEALCARD_SHOWCASE_8.find((d) => d.id === 'DC-08')!;
    const im08 = IM_SHOWCASE_8.find((d) => d.id === 'IM-08')!;
    expect(dc08.gfaSqm).toBe(im08.gfaSqm);

    // 3) IM-02 and IM-03 do not share identical cover photo URL; IM-05 avoids competitor signboard street_front
    const im02 = IM_SHOWCASE_8.find((d) => d.id === 'IM-02')!;
    const im03 = IM_SHOWCASE_8.find((d) => d.id === 'IM-03')!;
    const im05 = IM_SHOWCASE_8.find((d) => d.id === 'IM-05')!;
    expect(im02.photos[0]?.url).not.toBe(im03.photos[0]?.url);
    expect(im05.photos[0]?.url).not.toContain('01_street_front.png');

    // 4) Non-Seoul A23 vector HTML never outputs fake `+0.00%` or empty chart when regionalLandPriceRates is undefined
    const nonSeoulHtml = await renderPreparedDeckToVectorHtml(
      {
        editorialEdition: 'institutional_standard',
        isBasicPreset: true,
        docno: 'IM-02',
        theme: {
          bg: 'FFFFFF',
          tint: 'F8FAFC',
          ink: '0F172A',
          ink2: '1E293B',
          body: '334155',
          mute: '64748B',
          line: 'CBD5E1',
          accent: 'B8860B',
          accentT: 'F9EED2',
        },
        input: { buildingId: 'f1111111-1111-4111-8111-111111111101', doc: { title: '부천 수선 검증' } },
        sequence: [
          { dataKey: 'cover', archetype: 'A01', kicker: 'COVER', title: '표지' },
          { dataKey: 'yieldFormula', archetype: 'A23', kicker: 'YIELD & VALUATION', title: '수익률 및 권역 지가' },
        ],
        dataMap: {
          cover: {
            title: '심곡동 근생 빌딩 (근생, 52억)',
            coverImageUrl: 'https://example.com/interior.jpg',
            coverPhotoCaption: '2층 공실 호실 내부 현황',
          },
          yieldFormula: {
            askingPrice: 3_080_000_000,
            totalDeposit: 270_000_000,
            annualRent: 152_160_000,
            capRateAsIs: 5.45,
            capRateStabilized: 6.16,
            yieldSet: {
              grossYieldNetOfDeposit: 5.45,
              stabilized: { value: 6.16, annualRentKrw: 186_960_000, depositKrw: 320_000_000 },
            },
            landAreaSqm: 396.7,
            grossFloorAreaSqm: 1190.1,
            regionalLandPriceRates: undefined,
          },
        },
      } as any,
      { embedFonts: false },
    );
    expect(nonSeoulHtml).not.toContain('+0.00%');
    expect(nonSeoulHtml).toContain('통계 미연동');
    expect(nonSeoulHtml).toContain('연간 임대수입 및 월 현금흐름 구조');
    // Round 3 & 4 Co-Evolution Immunity: dynamic title, non-duplicative 2-card right stack, unified unit & PROPERTY INTERIOR tag
    expect(nonSeoulHtml).toContain('수익률 및 현금흐름 구조');
    expect(nonSeoulHtml).not.toContain('수익률 및 권역 지가');
    expect(nonSeoulHtml).toContain('임대 운영 · 자본 구성 요약');
    expect(nonSeoulHtml).not.toContain('토지(대지) 매입 단가');
    expect(nonSeoulHtml).toContain('PROPERTY INTERIOR');

    // Round 3 Co-Evolution Immunity: blind newsletter briefing never leaks unbanded exact rent, and NL-W1 covers all 5 channels
    expect(hasUnbandedExactRentInBlindBriefing('1·3층 현행 월세 1,070만 원 수취', true)).toBe(true);
    expect(hasUnbandedExactRentInBlindBriefing('현행 임대분 월세 1,000만 원대 수취', true)).toBe(false);
    for (const nl of NEWSLETTER_SHOWCASE_6) {
      expect(
        hasUnbandedExactRentInBlindBriefing(nl.plainBriefingFallback, nl.dealRefs.length > 0),
        `${nl.id} blind rent banding`,
      ).toBe(false);
    }
    const nlw1 = NEWSLETTER_SHOWCASE_6.find((n) => n.id === 'NL-W1')!;
    expect(new Set(nlw1.unitIssues.map((u) => u.channel)).size).toBe(5);

    // Round 5 Co-Evolution Immunity: full-occupancy claim guard & IM-02 leasable-unit vs parking-row accounting
    expect(hasUnverifiedFullOccupancyClaim(['의원·오피스 등 전층 임대차 운영 중'], false)).toBe(true);
    expect(
      hasUnverifiedFullOccupancyClaim([...CANONICAL_V3_SHOWCASE_DEALCARD_COPY['DC-07'].points], false),
    ).toBe(false);
    expect(im02.handoverNote).toContain('임대 대상 16실 중 15실');
    expect(im02.handoverNote).not.toContain('17실 중 16실');

    // Round 6 Co-Evolution Immunity: statutory gift-tax valuation window (상증세법 시행령 §49①), R-ONE Q3 vacancy 9.9%, and bundle-render blindNotice parity
    const nld1 = NEWSLETTER_SHOWCASE_6.find((n) => n.id === 'NL-D1')!;
    const giftIssue = nld1.unitIssues.find((u) => u.id === 'nl-d1-issue-3')!;
    expect(giftIssue.title).toContain('전 6개월·후 3개월');
    expect(giftIssue.brief).toContain('증여일 전 6개월부터 증여일 후 3개월까지');
    expect(`${giftIssue.title} ${giftIssue.brief}`).not.toContain('전후 6개월');

    const nld2 = NEWSLETTER_SHOWCASE_6.find((n) => n.id === 'NL-D2')!;
    expect(nld2.plainBriefingFallback).toContain('9.9%');
    expect(nld2.plainBriefingFallback).not.toContain('8.6%');

    for (const entry of catalog.filter((c) => c.category === 'dealcard')) {
      const blindSlot = entry.copySlots.find((s) => s.slotId === `${entry.caseId}:blindNotice`)!;
      expect(blindSlot.canonicalText).toContain('호실별 계약 조건');
      expect(blindSlot.canonicalText).not.toContain('층별 임대 현황');
    }
    expect(CANONICAL_V3_SHOWCASE_DEALCARD_COPY['DC-08'].points[0]).not.toContain('배후에 인접');

    // Round 7 Co-Evolution Immunity: BOK ECOS corporate loan rate (4.55%, not large-corp 4.45%), IM-01 2026.12 baseline sync, IM-05/DC-05 handover strength parity, and 2-decimal 억 reconciliation (4.55억 + 53.45억 = 58억)
    const nlm1 = NEWSLETTER_SHOWCASE_6.find((n) => n.id === 'NL-M1')!;
    expect(nlm1.plainBriefingFallback).toContain('연 4.55%');
    expect(nlm1.plainBriefingFallback).toContain('0.90%p');
    expect(nlm1.plainBriefingFallback).not.toContain('4.45%');

    const im01 = IM_SHOWCASE_8.find((d) => d.id === 'IM-01')!;
    expect(im01.brokerExtras?.post_acquisition_plan).toContain('2026.12 기준');
    expect(im05.handoverNote).toContain('명도 조건 협의 완료');
    expect(CANONICAL_V3_SHOWCASE_DEALCARD_COPY['DC-05'].points[2]).toContain('명도 조건 협의 완료');
    expect(CANONICAL_V3_SHOWCASE_DEALCARD_COPY['DC-06'].points[1]).not.toContain('소유사');

    // Check 2-decimal 억 formatting in A23 vector HTML (4.55억원 + 53.45억원 = 58억원 exact, zero 0.1억 rounding drift)
    const im02ExactHtml = await renderPreparedDeckToVectorHtml(
      {
        editorialEdition: 'institutional_standard',
        isBasicPreset: true,
        docno: 'IM-02',
        theme: {
          bg: 'FFFFFF',
          tint: 'F8FAFC',
          ink: '0F172A',
          ink2: '1E293B',
          body: '334155',
          mute: '64748B',
          line: 'CBD5E1',
          accent: 'B8860B',
          accentT: 'F9EED2',
        },
        input: { buildingId: 'f1111111-1111-4111-8111-111111111101', doc: { title: '부천 합산 검증' } },
        sequence: [
          { dataKey: 'yieldFormula', archetype: 'A23', kicker: 'YIELD & CASHFLOW', title: '수익률 및 현금흐름 구조' },
        ],
        dataMap: {
          yieldFormula: {
            askingPrice: 5_800_000_000,
            totalDeposit: 455_000_000,
            annualRent: 291_360_000,
            capRateAsIs: 5.45,
            capRateStabilized: 6.16,
            yieldSet: {
              grossYieldNetOfDeposit: 5.45,
              stabilized: { value: 6.16, annualRentKrw: 326_160_000, depositKrw: 505_000_000 },
            },
            landAreaSqm: 535.6,
            grossFloorAreaSqm: 2758.21,
          },
        },
      } as any,
      { embedFonts: false },
    );
    expect(im02ExactHtml).toContain('4.55억원 → 5.05억원');
    expect(im02ExactHtml).toContain('53.45억원 → 52.95억원');
  });

  it('Gen-2 Cold-Start Holdout (Zero Manual Overrides): upstream generators auto-repair all planted R1~R7 traps across 22 unseen deliverables & pass CC-05 egress', () => {
    const bundle = runGen2ColdHoldoutPipeline();
    const gen2Catalog = buildGen2Showcase22GroundingCatalog(bundle);
    expect(gen2Catalog).toHaveLength(22);

    // 1) CC-05 Egress Gate across all 22 Gen-2 deliverables + 3 app prompts
    const packId = 'pack-20261209-gen2';
    const buildStamp = 'cre-showcase-gen2-test';
    const evidenceMd = buildShowcase22EvidenceMarkdown({
      packId,
      buildStamp,
      generatedAtIso: '2026-12-09T04:00:00.000Z',
      catalog: gen2Catalog,
    });
    const files = [
      { where: 'showcase-22-evidence-bundle.md', text: evidenceMd },
      ...FRONTIER_PROVIDERS.map((p) => ({
        where: `prompt-${p}.md`,
        text: buildShowcase22AppPrompt(p, { packId, buildStamp, catalog: gen2Catalog }),
      })),
    ];
    const needles = collectSourceGoldenNeedles(process.cwd()).filter(
      (n) => !PUBLIC_SUBWAY_STATION_RE.test(n),
    );
    const audit = auditEgressPack(files, {
      needles,
      allowDemoSeedUuids: true,
    });
    expect(audit.hits).toEqual([]);
    expect(audit.passed).toBe(true);
    expect(evidenceMd).not.toMatch(/일대층|일대호|일대\.\d|지번\(\d+/);

    // 2) Cold-generated DealCards (DC-01..08): 1-line budgets, blind-guard, and upstream trap auto-repairs
    for (const [dcId, dc] of Object.entries(bundle.dealCards)) {
      expect(countDealCardChars(dc.headline), `${dcId}:headline "${dc.headline}" len`).toBeLessThanOrEqual(20);
      expect(isCompleteDealCardLine(dc.headline, 20), `${dcId}:headline "${dc.headline}" complete`).toBe(true);
      for (const pt of dc.points) {
        expect(countDealCardChars(pt), `${dcId} point "${pt}" len`).toBeLessThanOrEqual(22);
        expect(isCompleteDealCardLine(pt, 22), `${dcId} point "${pt}" complete`).toBe(true);
      }
      expect(validateBlindPoints([...dc.points]).isValid, `${dcId} blind-guard`).toBe(true);
    }

    const dc01Blob = [bundle.dealCards['DC-01'].headline, ...bundle.dealCards['DC-01'].points].join(' ');
    expect(bundle.dealCards['DC-01'].use).toBe('근린생활시설');
    expect(bundle.dealCards['DC-01'].areaBand).toBe('연면적 100평대');
    expect(bundle.dealCards['DC-01'].headline).toBe('성수역 도보권 임대차 승계 코너 근생');
    expect(dc01Blob).not.toMatch(/316-44|블루보틀|010-3344|2,140|2,100만원대|수취|1층 카페·의원|메인 거리 전면/);
    expect(dc01Blob).toContain('월세 2천만원대·실투자 연 3%대');

    const dc02Blob = [bundle.dealCards['DC-02'].headline, ...bundle.dealCards['DC-02'].points].join(' ');
    expect(dc02Blob).not.toMatch(/1121-8|밸류애드|수익 개선형|상승 여력|경기도 수원시|중심상업지역|수원시 수원시청역/);
    expect(dc02Blob).toContain('일반상업지역');
    expect(dc02Blob).toContain('11실 임대 운영 중, 3층 1실만 공실');
    expect(dc02Blob).toContain('월세 2천만원대·현 수익률 연 4%대');
    expect(bundle.dealCards['DC-02'].areaBand).toBe('연면적 700평대');
    expect(bundle.dealCards['DC-02'].points[0]).not.toBe(bundle.dealCards['DC-02'].headline);

    expect(bundle.dealCards['DC-03'].region).toBe('분당구');
    expect(bundle.dealCards['DC-03'].areaBand).toBe('연면적 300평대');
    expect(bundle.dealCards['DC-03'].headline).toBe('분당 역세권 전층 명도 완료 근생');
    expect(bundle.dealCards['DC-03'].headline).not.toMatch(/코너$|사옥$|서현역/);
    expect(bundle.dealCards['DC-03'].points[0]).not.toContain('서현역');
    expect(bundle.dealCards['DC-03'].points[2]).toBe('사옥 직접 사용·통임대 모두 검토 가능');

    const dc04Blob = [bundle.dealCards['DC-04'].headline, ...bundle.dealCards['DC-04'].points].join(' ');
    expect(bundle.dealCards['DC-04'].headline).toBe('학동·언주역 잔금일 전층 인도 사옥');
    expect(bundle.dealCards['DC-04'].headline).not.toContain('언주역 더블역세권');
    expect(dc04Blob).not.toContain('16대');
    expect(dc04Blob).not.toContain('2010년대 후반');
    expect(dc04Blob).not.toContain('확보한 업무공간');
    expect(dc04Blob).toContain('2010년대 준공, 승강기 완비');
    expect(dc04Blob).toContain('10대 이상');
    expect(bundle.dealCards['DC-04'].areaBand).toBe('연면적 500평대');

    expect(bundle.dealCards['DC-05'].use).toBe('일반상업지역');
    expect(bundle.dealCards['DC-05'].areaBand).toBe('대지 100평대');
    expect(bundle.dealCards['DC-05'].headline).toBe('신설동역 도보권 정방형 코너 신축부지');
    expect(bundle.dealCards['DC-05'].points.join(' ')).toContain('잔금 후 6개월 내 매도인 명도 조건');
    expect(bundle.ims['IM-05'].handoverLead).toContain('잔금 후 6개월 내 매도인 명도 조건');
    expect(bundle.ims['IM-05'].thesisPoints[0]?.brief).not.toMatch(/코너.*코너|트리플 환승권/);

    const dc06Blob = [bundle.dealCards['DC-06'].headline, ...bundle.dealCards['DC-06'].points].join(' ');
    expect(bundle.dealCards['DC-06'].region).toBe('종로구');
    expect(bundle.dealCards['DC-06'].use).toBe('업무시설');
    expect(bundle.dealCards['DC-06'].areaBand).toBe('연면적 4,000평대');
    expect(bundle.dealCards['DC-06'].priceBand).toBe('1,800~1,900억');
    expect(bundle.dealCards['DC-06'].headline).toBe('도심권역 역세권 대로변 오피스');
    expect(dc06Blob).not.toMatch(/종각역|코너|안정적 월 임대료|소유사|관철동|금융기관|비밀유지확약|만기·승계 조건 확인/);
    expect(dc06Blob).toContain('90대 이상');
    expect(dc06Blob).toContain('일부 자가사용');
    expect(dc06Blob).toContain('도심 업무지구 대로변·승강기 4대 완비');

    const dc07Blob = [bundle.dealCards['DC-07'].headline, ...bundle.dealCards['DC-07'].points].join(' ');
    expect(bundle.dealCards['DC-07'].region).toBe('영등포구');
    expect(bundle.dealCards['DC-07'].areaBand).toBe('연면적 300평대');
    expect(bundle.dealCards['DC-07'].priceBand).toBe('90~100억');
    expect(bundle.dealCards['DC-07'].headline).toBe('여의도 인접 역세권 대로변 근생');
    expect(bundle.dealCards['DC-07'].headline).not.toMatch(/선유도역|3필지|다필지|코너|자주식주차|영등포권/);
    expect(dc07Blob).not.toMatch(/32-9|32-10|3필지|접면|스타벅스|협의 중|010-8899|급매|92억|증축·신축|신축 활용|9호선|실사 확인/);
    expect(dc07Blob).toContain('여의도·영등포 업무지구 접근 양호');
    expect(dc07Blob).toContain('의원·사무실 임대, 일부 층 계약 미확인');
    expect(dc07Blob).toContain('2010년대 준공, 승강기·자주식 주차');
    expect(hasUnverifiedFullOccupancyClaim([...bundle.dealCards['DC-07'].points], false)).toBe(false);

    const dc08Blob = [bundle.dealCards['DC-08'].headline, ...bundle.dealCards['DC-08'].points].join(' ');
    expect(bundle.dealCards['DC-08'].areaBand).toBe('연면적 300평대');
    expect(bundle.dealCards['DC-08'].priceBand).toBe('가격 별도 문의');
    expect(bundle.dealCards['DC-08'].headline).not.toMatch(/분당구|정자역/);
    expect(bundle.dealCards['DC-08'].headline).not.toMatch(/\s임대$/);
    expect(dc08Blob).not.toMatch(/배후에 인접|클리닉|162-3|2021년 준공/);
    expect(dc08Blob).toContain('주거지를 배후로 둔');
    expect(dc08Blob).toContain('2020년대 준공');
    expect(dc08Blob).toContain('병의원');

    // Posture-specific blindNotice + 5 statutory brokerage disclosure items
    const dc05Blind = gen2Catalog
      .find((c) => c.caseId === 'DC-05')
      ?.copySlots.find((s) => s.slotId === 'DC-05:blindNotice')?.canonicalText;
    expect(dc05Blind).toContain('1:1 비공개');
    expect(dc05Blind).toContain('토지·명도 상세');
    expect(dc05Blind).toContain('등록번호');
    expect(dc05Blind).toContain('대표전화');
    expect(dc05Blind).not.toContain('호실별');

    // 3) Cold-generated Newsletters (NL-D1..M2): statutory/lexicon auto-repairs, rent banding, CA/regional deal filters, and DB chart hydration
    for (const [nlId, nl] of Object.entries(bundle.newsletters)) {
      expect(
        hasUnbandedExactRentInBlindBriefing(nl.briefing, nl.linkedDeals.length > 0),
        `${nlId} blind rent banding`,
      ).toBe(false);
    }
    const g2D1 = bundle.newsletters['NL-D1'];
    expect(g2D1.issues[0]?.brief).toContain('대출금리에 차이가 납니다');
    expect(g2D1.issues[0]?.brief).not.toContain('금리가 차이 납니다');
    expect(g2D1.issues[2]?.title).toContain('전 6개월·후 3개월');
    expect(g2D1.issues[2]?.title).not.toContain('증여 전, 증여일 전');
    expect(g2D1.issues[2]?.brief).toContain('확인 기간은 증여일 전 6개월부터 증여일 후 3개월까지입니다');
    expect(g2D1.issues[2]?.brief).not.toContain('기준이 적용됩니다');
    expect(g2D1.issues[2]?.brief).toContain('국세청 감정평가');
    expect(`${g2D1.issues[2]?.title} ${g2D1.issues[2]?.brief}`).not.toContain('전후 6개월');
    expect(g2D1.dealSectionHeader).toBe('비공개 추천 매물 · 성동·강남');

    const g2D2 = bundle.newsletters['NL-D2'];
    expect(`${g2D2.issues[0]?.title} ${g2D2.issues[0]?.brief}`).not.toContain('수선충당금');
    expect(g2D2.issues[0]?.brief).not.toContain('실비을');
    expect(g2D2.issues[0]?.title).not.toMatch(/나눠$/);
    expect(g2D2.issues[1]?.title).not.toMatch(/먼저$/);
    expect(g2D2.issues[0]?.title).toContain('승강기 유지비');
    expect(g2D2.issues[1]?.title).toContain('상가를 살 때는 임차인의 계약 만기와 월세 입금 내역부터 보세요');
    expect(g2D2.linkedDeals).toHaveLength(0);

    const g2W1 = bundle.newsletters['NL-W1'];
    expect(g2W1.headline).toBe('서울 중소형 거래 48%가 50~100억');
    expect(g2W1.issues).toHaveLength(5);
    expect(g2W1.issues[0]?.title).toContain('거래 101건');
    expect(g2W1.issues[0]?.title).not.toContain('사옥 겸 임대');
    expect(g2W1.briefing).toContain('자체 집계');
    expect(g2W1.briefing).toContain('실투자금(매매가-보증금) 대비 수익률');
    expect(g2W1.dealSectionHeader).toBe('비공개 추천 매물 · 서울·수도권');

    const g2W2 = bundle.newsletters['NL-W2'];
    expect(g2W2.headline).toContain('김도윤 대표');
    expect(g2W2.headline).toContain('60억대');
    expect(g2W2.briefing).not.toContain('경기 남부');
    expect(g2W2.briefing).toContain('2천만 원대');
    expect(g2W2.briefing).not.toContain('2,330만');
    expect(g2W2.dealSectionHeader).toBe('비공개 추천 매물 · 수원');

    const g2M1 = bundle.newsletters['NL-M1'];
    expect(g2M1.hydratedMonthlyCharts[0]?.title).not.toContain('평당가 중앙값');
    expect(g2M1.hydratedMonthlyCharts[0]?.series.reduce((s, p) => s + p.primaryValue, 0)).toBe(69);
    expect(g2M1.hydratedMonthlyCharts[1]?.title).toBe('전국 기업 신규 대출금리 vs 도심 오피스 소득수익률');
    expect(g2M1.hydratedMonthlyCharts[1]?.authorityLabel).toContain('예금은행 기업대출금리(신규취급액, 2026.10)');
    expect(g2M1.hydratedMonthlyCharts[1]?.authorityLabel).toContain('한국부동산원');
    expect(g2M1.issues[0]?.brief).toContain('4.55%');
    expect(g2M1.issues[0]?.brief).not.toMatch(/보다\.$/);
    expect(g2M1.issues[1]?.title).toContain('승계 조건 확인');
    expect(g2M1.issues[1]?.brief).toContain('퇴거·인도일');
    expect(g2M1.issues[1]?.brief).toContain('임차 층은');
    expect(g2M1.issues[2]?.brief).toContain('법령상 휴면법인을 인수');
    // CC-04 Policy 2A: CA-gated 1,800억 DC-06 excluded from public newsletter -> only DC-04 remains
    expect(g2M1.linkedDeals.map((d) => d.dcId)).toEqual(['DC-04']);
    expect(g2M1.dealSectionHeader).toBe('비공개 추천 매물 · 강남');

    const g2M2 = bundle.newsletters['NL-M2'];
    expect(g2M2.hydratedMonthlyCharts[0]?.title).not.toContain('평당가 중앙값');
    expect(g2M2.headline).toBe('영등포 50~100억 미만 22건');
    expect(`${g2M2.issues[0]?.title} ${g2M2.issues[0]?.brief}`).not.toMatch(/선유도역|9호선/);
    const bandSeries = g2M2.hydratedMonthlyCharts[1]?.series ?? [];
    expect(bandSeries.map((s) => `${s.label}:${s.displayPrimary}(${s.displaySecondary})`)).toEqual([
      '50억 미만:20%(8건)',
      '50~100억 미만:55%(22건)',
      '100억 이상:25%(10건)',
    ]);
    // CC-04 Policy 2A: out-of-corridor 성수 DC-01 excluded from 영등포·여의도 monthly report -> only DC-07 remains
    expect(g2M2.linkedDeals.map((d) => d.dcId)).toEqual(['DC-07']);
    expect(g2M2.dealSectionHeader).toBe('비공개 추천 매물 · 영등포');

    // 4) Cold-generated IMs (IM-01..08): TSV auxiliary separation, 2026-12-09 expiry baseline, exact math, and above-ground FAR clarity
    expect(bundle.ims['IM-01'].analysis.occupiedLeasableRows).toHaveLength(5);
    expect(bundle.ims['IM-01'].analysis.expiredLeasableRows.map((r) => r.unit)).toEqual(['301호']);
    expect(bundle.ims['IM-01'].handoverLead).toContain('301호는');
    expect(bundle.ims['IM-01'].handoverLead).not.toContain('301호은');
    expect(bundle.ims['IM-01'].thesisPoints[0]?.headline).toContain('지상 용적률 산정 약 95평');
    expect(bundle.ims['IM-01'].thesisPoints[0]?.brief).not.toContain('가시성과 임차 접근성이 안정적');
    expect(bundle.ims['IM-01'].thesisPoints[1]?.headline).toContain('갱신 여부 확인 필요');
    expect(bundle.ims['IM-01'].thesisPoints[1]?.brief).not.toContain('구조입니다');
    expect(bundle.ims['IM-01'].capRateAsIs).toBe(3.16);

    expect(bundle.ims['IM-02'].analysis.leasableRows).toHaveLength(12);
    expect(bundle.ims['IM-02'].analysis.occupiedLeasableRows).toHaveLength(11);
    expect(bundle.ims['IM-02'].analysis.auxiliaryRows).toHaveLength(1);
    expect(bundle.ims['IM-02'].analysis.auxiliaryMonthlyIncomeManwon).toBe(150);
    expect(bundle.ims['IM-02'].totalDepositWon).toBe(385_000_000);
    expect(bundle.ims['IM-02'].capRateAsIs).toBe(4.95);
    expect(bundle.ims['IM-02'].capRateStabilized).toBe(5.5);
    expect(bundle.ims['IM-02'].postureLabel).toBe('수익형 (부분 공실)');
    expect(bundle.ims['IM-02'].thesisPoints[0]?.headline).toContain('실투자금 기준 연 4.95%');
    expect(bundle.ims['IM-02'].thesisPoints[0]?.brief).toContain('호실 월세만 반영 시 연 4.65%');

    expect(bundle.ims['IM-03'].capRateAsIs).toBe(0);
    expect(bundle.ims['IM-03'].usePostureSummarySlide).toBe(true);
    expect(bundle.ims['IM-03'].handoverLead).toContain('현행 임대수익률 0.00%');
    expect(bundle.ims['IM-03'].thesisPoints[0]?.headline).toContain('용도·인허가 검토 후 사옥·리모델링 활용');
    expect(bundle.ims['IM-03'].thesisPoints[0]?.headline).not.toContain('즉시 사옥 사용');
    expect(bundle.ims['IM-03'].thesisPoints[1]?.headline).toContain('연면적 평당 약 1,750만원');
    expect(bundle.ims['IM-04'].analysis.ownerOccupiedRows).toHaveLength(5);
    expect(bundle.ims['IM-04'].usePostureSummarySlide).toBe(true);
    expect(bundle.ims['IM-04'].thesisPoints[1]?.headline).toContain('지상 용적률 산정 약 365평');

    expect(bundle.ims['IM-06'].postureLabel).toBe('수익형 (도심 오피스)');
    expect(bundle.ims['IM-06'].analysis.ownerOccupiedRows.map((r) => r.unit)).toEqual(['301호']);
    expect(bundle.ims['IM-06'].analysis.occupiedLeasableRows).toHaveLength(16);
    expect(bundle.ims['IM-06'].analysis.expiredLeasableRows.map((r) => r.unit)).toEqual(['202호', '1301호']);
    expect(bundle.ims['IM-06'].thesisPoints[0]?.headline).toContain('연면적 4,000평');
    expect(bundle.ims['IM-06'].thesisPoints[1]?.brief).toContain('매매가 1,800억원 대비 연 2.55%');
    expect(bundle.ims['IM-06'].thesisPoints[1]?.brief).toContain('가중평균 잔여 임대기간(WALE)');
    expect(bundle.ims['IM-06'].capRateAsIs).toBe(2.61);

    expect(bundle.ims['IM-07'].parsedTsv.hasUnitMistakes).toBe(true);
    expect(bundle.ims['IM-07'].analysis.unconfirmedSynthesizedRows.map((r) => r.floor)).toEqual(['3F', '4F']);
    expect(bundle.ims['IM-07'].capRateAsIs).toBe(1.59);
    const im07CustomerText = [
      bundle.ims['IM-07'].handoverLead,
      ...bundle.ims['IM-07'].thesisPoints.map((t) => `${t.headline} ${t.brief}`),
      bundle.ims['IM-07'].postAcquisitionPlan,
    ].join(' ');
    expect(im07CustomerText).not.toMatch(/오입력|자동 보정|분리 고지했습니다|보수적 수치/);
    expect(im07CustomerText).toContain('임대차 확인 후 확정');
    expect(im07CustomerText).toContain('잠정 연 1.59%');
    expect(im07CustomerText).toContain('지상 용적률 산정 약 315평');

    expect(bundle.ims['IM-08'].rawInput.photos).toHaveLength(0);
    expect(bundle.ims['IM-08'].capRateAsIs).toBe(1.65);
    expect(bundle.ims['IM-08'].postAcquisitionPlan).toContain('연 임대료 1억 2,120만원 ÷ 실투자금 73억 6,000만원');

    // 5) Consensus compiler smoke test on Gen-2 grounding catalog
    const gen2FixtureReplies = buildFixtureShowcase22RawReplies(gen2Catalog);
    const gen2Report = compileShowcase22CouncilReport({
      rawReplies: gen2FixtureReplies,
      catalog: gen2Catalog,
      builderProvider: 'none',
      packId,
      buildStamp,
      nowIso: '2026-12-09T04:05:00.000Z',
    });
    expect(gen2Report.rejectedPins).toHaveLength(0);
  });
});
