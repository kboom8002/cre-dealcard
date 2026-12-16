import { describe, expect, it } from 'vitest';
import {
  EMPTY_BROKER_EXTRAS_FORM,
  brokerExtrasFormToInput,
  brokerExtrasToForm,
  buildBrokerExtrasBlocks,
  mapBrokerExtrasStrings,
  parseBrokerExtras,
  stripPrivateBrokerMemo,
  stripPrivateBrokerMemoFromBody,
  type BrokerExtrasFormState,
} from '@/domain/building/mobile-im/broker-extras';
import {
  V25_POSTURE_DEFAULT_EDITION,
  resolveBasicImLayoutProfile,
  resolveDefaultLayoutProfileForNewDoc,
  resolveEffectiveEditorialEdition,
  resolveV25DefaultEditorialEdition,
} from '@/domain/building/mobile-im/pptx/basic-im-layout-profile';
import {
  buildDisclosureDenyTokens,
  scanHtmlForLeaks,
  scanPptxBufferForLeaks,
} from '@/domain/building/mobile-im/export-leak-scanner';
import { buildSanitizedImPublicSnapshot } from '@/lib/workspace/summary/patch-upsert-im';
import { MobileImPptxRenderer, resolveDeckVisualAssetsForPdf } from '@/domain/building/mobile-im/pptx/pptx-renderer';
import { renderPreparedDeckToVectorHtml } from '@/domain/building/mobile-im/pdf/basic-im-vector-html';
import { setOfflineEnrichment } from '@/domain/building/mobile-im/pptx/basic-im-enrichment';
import {
  buildSyntheticMobileImInput,
  IM_V2_COLD_HOLDOUT_SEEDS,
} from '@/lib/qa/im-v2-cold-holdout-seeds';
import { lintImV2Case } from '@/lib/qa/im-coevolution-l0-linter';

describe('Phase C Wave C3 — Studio 프로파일·선택 입력·인쇄 제외 메모·에디션 기본값', () => {
  it('C3-1 broker-extras schema & form roundtrip supports layout_profile, v2.5 fields, and private_broker_memo without breaking v2.0 compat', () => {
    expect(brokerExtrasToForm(undefined)).toEqual(EMPTY_BROKER_EXTRAS_FORM);
    expect(parseBrokerExtras(brokerExtrasFormToInput(EMPTY_BROKER_EXTRAS_FORM))).toEqual({
      ok: true,
      value: undefined,
    });

    const form: BrokerExtrasFormState = {
      ...EMPTY_BROKER_EXTRAS_FORM,
      layoutProfile: 'v2.5',
      targetRent: '12.5',
      v25Fields: {
        vacancy_reason: '임차인 만기 퇴실',
        monthly_mgmt_fee_krw: '1500000',
        hq_benchmark_rent_per_py_manwon: '11.2',
        planned_far_pct: '320',
        prelim_design_attached: true,
        seismic_confirmed: true,
        lodging_license_type: '관광숙박업',
        operating_structure: '위탁',
        gop_definition_confirmed: true,
      },
      privateBrokerMemo: {
        sell_reason: '대표이사 자사주 매입 자금 확보',
        price_flexibility: '155억까지 협의 가능',
        internal_note: '오전 10시 이후 전화 선호',
      },
    };

    const parsed = parseBrokerExtras(brokerExtrasFormToInput(form));
    expect(parsed.ok).toBe(true);
    if (!parsed.ok || !parsed.value) throw new Error('expected ok');

    expect(parsed.value.layout_profile).toBe('v2.5');
    expect(parsed.value.planned_far_pct).toBe(320);
    expect(parsed.value.monthly_mgmt_fee_krw).toBe(1500000);
    expect(parsed.value.prelim_design_attached).toBe(true);
    expect(parsed.value.private_broker_memo).toEqual({
      sell_reason: '대표이사 자사주 매입 자금 확보',
      price_flexibility: '155억까지 협의 가능',
      internal_note: '오전 10시 이후 전화 선호',
    });

    const roundtripped = brokerExtrasToForm(parsed.value);
    expect(roundtripped.layoutProfile).toBe('v2.5');
    expect(roundtripped.targetRent).toBe('12.5');
    expect(roundtripped.v25Fields?.planned_far_pct).toBe('320');
    expect(roundtripped.v25Fields?.prelim_design_attached).toBe(true);
    expect(roundtripped.privateBrokerMemo?.sell_reason).toBe('대표이사 자사주 매입 자금 확보');

    const mapped = mapBrokerExtrasStrings(parsed.value, (s) => s.trim());
    expect(mapped.layout_profile).toBe('v2.5');
    expect(mapped.private_broker_memo?.price_flexibility).toBe('155억까지 협의 가능');
  });

  it('C3-2 layout profile defaults & v2.5 posture-to-edition default mapping honor user overrides and v2.0 freeze', async () => {
    expect(resolveDefaultLayoutProfileForNewDoc('income')).toBe('v2.0');
    expect(resolveDefaultLayoutProfileForNewDoc('core_income')).toBe('v2.0');
    expect(resolveDefaultLayoutProfileForNewDoc('owner_occupied')).toBe('v2.5');
    expect(resolveDefaultLayoutProfileForNewDoc('owner_occupier')).toBe('v2.5');
    expect(resolveDefaultLayoutProfileForNewDoc('development')).toBe('v2.5');
    expect(resolveDefaultLayoutProfileForNewDoc('trading')).toBe('v2.5');
    expect(resolveDefaultLayoutProfileForNewDoc('operating')).toBe('v2.5');

    expect(resolveBasicImLayoutProfile(undefined)).toBe('v2.0');
    expect(resolveBasicImLayoutProfile({ broker_extras: {} })).toBe('v2.0');

    expect(V25_POSTURE_DEFAULT_EDITION).toEqual({
      income: 'institutional_standard',
      owner_occupied: 'heritage_comfort',
      development: 'swiss_minimal_modern',
      trading: 'deal_sheet_compact',
      operating: 'editorial_monograph',
    });

    expect(resolveV25DefaultEditorialEdition('owner_occupied')).toBe('heritage_comfort');
    expect(
      resolveEffectiveEditorialEdition({
        layoutProfile: 'v2.0',
        posture: 'owner_occupied',
      }),
    ).toBeUndefined();
    expect(
      resolveEffectiveEditorialEdition({
        layoutProfile: 'v2.5',
        posture: 'owner_occupied',
        explicitEdition: 'sovereign_dark_prestige',
      }),
    ).toBe('sovereign_dark_prestige');

    const seed = IM_V2_COLD_HOLDOUT_SEEDS.find((s) => s.caseId === 'IM-LIVE-02')!;
    const prevOffline = process.env.OFFLINE_RENDER;
    process.env.OFFLINE_RENDER = '1';
    setOfflineEnrichment(seed.offlineEnrichment ?? null);
    try {
      const renderer = new MobileImPptxRenderer();
      const baseInput = buildSyntheticMobileImInput(seed);
      delete (baseInput as any).editorialEdition;
      delete (baseInput as any).visualPreset;
      delete baseInput.doc.body._studioThemeOverrides;
      delete baseInput.doc.body.editorialEdition;

      const postures: Array<['income' | 'owner_occupied' | 'development' | 'trading' | 'operating', string]> = [
        ['income', 'institutional_standard'],
        ['owner_occupied', 'heritage_comfort'],
        ['development', 'swiss_minimal_modern'],
        ['trading', 'deal_sheet_compact'],
        ['operating', 'editorial_monograph'],
      ];

      for (const [posture, expectedEdition] of postures) {
        const deck = await renderer.prepareDeck({
          ...baseInput,
          posture,
          doc: {
            ...baseInput.doc,
            body: {
              ...baseInput.doc.body,
              posture,
              investment_posture: posture,
              broker_extras: {
                ...(baseInput.doc.body?.broker_extras ?? {}),
                layout_profile: 'v2.5',
              },
            },
          },
        });
        expect(deck.theme.editorialEdition).toBe(expectedEdition);
      }

      // v2.0 leaves existing theme untouched (no auto-switch to heritage_comfort)
      const v20Deck = await renderer.prepareDeck({
        ...baseInput,
        posture: 'owner_occupied',
        doc: {
          ...baseInput.doc,
          body: {
            ...baseInput.doc.body,
            posture: 'owner_occupied',
            investment_posture: 'owner_occupied',
            broker_extras: {
              ...(baseInput.doc.body?.broker_extras ?? {}),
              layout_profile: 'v2.0',
            },
          },
        },
      });
      expect(v20Deck.theme.editorialEdition).toBeUndefined();
    } finally {
      setOfflineEnrichment(null);
      if (prevOffline === undefined) delete process.env.OFFLINE_RENDER;
      else process.env.OFFLINE_RENDER = prevOffline;
    }
  });

  it('C3-3 no-print private_broker_memo never leaks into public snapshot, PPTX XML, Vector HTML, or L0 checks', async () => {
    const privateMemo = {
      sell_reason: 'CANARY-SELL-REASON-991 긴급 채무상환 필요',
      price_flexibility: 'CANARY-FLEX-PRICE-882 급매 시 5억 추가 절충 가능',
      internal_note: 'CANARY-INTERNAL-NOTE-773 소유주 직통 오후 통화',
    };

    expect(
      JSON.stringify(
        buildBrokerExtrasBlocks({
          closing_line: '문의 환영',
          private_broker_memo: privateMemo,
        }),
      ),
    ).not.toContain('CANARY-');

    const strippedExtras = stripPrivateBrokerMemo({
      layout_profile: 'v2.5',
      closing_line: '문의 환영',
      private_broker_memo: privateMemo,
    });
    expect((strippedExtras as any).private_broker_memo).toBeUndefined();

    const sanitizedSnapshot = buildSanitizedImPublicSnapshot({
      title: '공개 매물',
      broker_extras: {
        layout_profile: 'v2.5',
        private_broker_memo: privateMemo,
      },
      private_broker_memo: privateMemo,
    });
    expect(JSON.stringify(sanitizedSnapshot)).not.toContain('CANARY-');

    const seed = IM_V2_COLD_HOLDOUT_SEEDS.find((s) => s.caseId === 'IM-LIVE-02')!;
    const prevOffline = process.env.OFFLINE_RENDER;
    process.env.OFFLINE_RENDER = '1';
    setOfflineEnrichment(seed.offlineEnrichment ?? null);
    try {
      const input = buildSyntheticMobileImInput(seed);
      input.doc.body = {
        ...input.doc.body,
        broker_extras: {
          ...(input.doc.body?.broker_extras ?? {}),
          layout_profile: 'v2.5',
          private_broker_memo: privateMemo,
        },
      };

      const deny = buildDisclosureDenyTokens({
        docBody: input.doc.body,
        building: input.building,
        title: input.doc.title,
        broker: input.broker,
        policy: input.disclosurePolicy,
      });
      expect(deny.privateMemoTokens).toContain(privateMemo.sell_reason);
      expect(deny.privateMemoTokens).toContain(privateMemo.price_flexibility);
      expect(deny.privateMemoTokens).toContain(privateMemo.internal_note);

      const cleanInput = {
        ...input,
        doc: {
          ...input.doc,
          body: stripPrivateBrokerMemoFromBody(input.doc.body),
        },
      };

      const renderer = new MobileImPptxRenderer();
      const pptxOut = await renderer.render(cleanInput);
      const deck = await renderer.prepareDeck(cleanInput);
      await resolveDeckVisualAssetsForPdf(deck);
      const htmlText = await renderPreparedDeckToVectorHtml(deck, { embedFonts: true });

      const scanPolicy = {
        ...cleanInput.disclosurePolicy,
        hideAddressDetail: Boolean(seed.expectedFacts.isBlind),
        hideTenantNames: Boolean(seed.expectedFacts.isBlind),
      };
      const pptxScan = await scanPptxBufferForLeaks(pptxOut.buffer, deny, scanPolicy);
      const htmlScan = scanHtmlForLeaks(htmlText, deny, scanPolicy);
      expect(pptxScan.hits, JSON.stringify(pptxScan.hits)).toEqual([]);
      expect(htmlScan.hits, JSON.stringify(htmlScan.hits)).toEqual([]);
      expect(pptxScan.ok).toBe(true);
      expect(htmlScan.ok).toBe(true);
      expect(htmlText).not.toContain('CANARY-SELL-REASON-991');

      const l0Clean = await lintImV2Case({
        caseId: seed.caseId,
        variantKey: `${seed.caseId}__c3_clean`,
        posture: seed.posture,
        editorialEdition: deck.theme.editorialEdition ?? 'heritage_comfort',
        pptxBuffer: pptxOut.buffer,
        htmlText,
        expectedFacts: seed.expectedFacts,
        blindRawBuildingName: seed.blindRawBuildingName,
        privateBrokerMemo: privateMemo,
      });
      expect(l0Clean.findings.filter((f) => f.ruleId === 'L0-IM-07')).toHaveLength(0);

      // Negative proof: if a canary were somehow injected into HTML, L0 catches it as P0
      const leakedHtml = htmlText.replace(
        '</section>',
        `<div>${privateMemo.price_flexibility}</div></section>`,
      );
      const l0Leaked = await lintImV2Case({
        caseId: seed.caseId,
        variantKey: `${seed.caseId}__c3_leaked`,
        posture: seed.posture,
        editorialEdition: deck.theme.editorialEdition ?? 'heritage_comfort',
        pptxBuffer: pptxOut.buffer,
        htmlText: leakedHtml,
        expectedFacts: seed.expectedFacts,
        blindRawBuildingName: seed.blindRawBuildingName,
        privateBrokerMemo: privateMemo,
      });
      const memoLeaks = l0Leaked.findings.filter(
        (f) => f.ruleId === 'L0-IM-07' && f.severity === 'P0' && f.message.includes('비공개 메모'),
      );
      expect(memoLeaks.length).toBeGreaterThan(0);
    } finally {
      setOfflineEnrichment(null);
      if (prevOffline === undefined) delete process.env.OFFLINE_RENDER;
      else process.env.OFFLINE_RENDER = prevOffline;
    }
  }, 30_000);
});
