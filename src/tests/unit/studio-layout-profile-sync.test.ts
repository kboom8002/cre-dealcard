import { describe, expect, it } from 'vitest';
import { studioService } from '@/domain/building/pptx-studio/studio-service';
import { MobileImPptxRenderer } from '@/domain/building/mobile-im/pptx/pptx-renderer';
import { setOfflineEnrichment } from '@/domain/building/mobile-im/pptx/basic-im-enrichment';
import { withLayoutProfile } from '@/domain/building/mobile-im/pptx/basic-im-layout-profile';
import { buildSyntheticMobileImInput, IM_V2_COLD_HOLDOUT_SEEDS } from '@/lib/qa/im-v2-cold-holdout-seeds';

describe('Studio layoutProfile 동기화 및 블라인드 단독 정책 보호', () => {
  it('createBasicImProject가 docBody.broker_extras.layout_profile=v2.5를 초기화한다', async () => {
    const dealId = `studio-lp-create-${Date.now()}`;
    const docBody = withLayoutProfile(
      {
        ssot_summary: {
          address: '서울특별시 한빛구 미래로 10',
          asking_price_manwon: 1_500_000,
          land_area_sqm: 500,
          total_gross_area_sqm: 1_500,
        },
      },
      'v2.5',
    );
    const created = await studioService.createBasicImProject(dealId, '테스트 빌딩', docBody);
    expect(created.layoutProfile).toBe('v2.5');
    expect(created.buildingContext?.broker_extras?.layout_profile).toBe('v2.5');
  });

  it('enrichProjectFromDocBody가 미설정 시 docBody 프로파일을 채우고, Studio 토글 후 재진입 시 기존 v2.5와 enrichment를 보존한다', async () => {
    const dealId = `studio-lp-enrich-${Date.now()}`;
    const initial = await studioService.createBasicImProject(dealId, '동기화 빌딩', {
      ssot_summary: {
        address: '서울특별시 한빛구 미래로 20',
        asking_price_manwon: 2_000_000,
      },
    });
    expect(initial.layoutProfile).toBeUndefined();

    // (a) 미설정 상태에서 docBody 에 v2.5 가 들어오면 project.layoutProfile 로 동기화
    const synced = await studioService.enrichProjectFromDocBody(
      initial,
      withLayoutProfile(
        {
          ssot_summary: { address: '서울특별시 한빛구 미래로 20' },
          enrichment: {
            landUseRegulations: { nationalLaw: '도시지역', otherLaws: '가로구역별 최고높이 제한지역' },
            landmarkPool: { candidates: [{ name: '테스트역', category: 'subway', distanceM: 300 }] },
          },
        },
        'v2.5',
      ),
      '동기화 빌딩',
    );
    expect(synced.layoutProfile).toBe('v2.5');
    expect(synced.buildingContext?.broker_extras?.layout_profile).toBe('v2.5');
    expect(synced.buildingContext?.enrichment?.landUseRegulations?.otherLaws).toBe('가로구역별 최고높이 제한지역');
    expect(synced.buildingContext?.enrichment?.landmarkPool?.candidates).toHaveLength(1);

    // (b) 이후 docBody 가 구버전 v2.0 으로 들어와 재진입해도 Studio 의 v2.5 및 enrichment 가 유실되지 않음
    const reentered = await studioService.enrichProjectFromDocBody(
      synced,
      withLayoutProfile({ ssot_summary: { address: '서울특별시 한빛구 미래로 20' } }, 'v2.0'),
      '동기화 빌딩',
    );
    expect(reentered.layoutProfile).toBe('v2.5');
    expect(reentered.buildingContext?.broker_extras?.layout_profile).toBe('v2.5');
    expect(reentered.buildingContext?.enrichment?.landUseRegulations?.otherLaws).toBe('가로구역별 최고높이 제한지역');
    expect(reentered.buildingContext?.enrichment?.landmarkPool?.candidates).toHaveLength(1);
  });

  it('블라인드 매물에서 doc.body.is_blind 없이 input.disclosurePolicy.isBlind 만 전달돼도 반트리안귤레이션이 적용된다', async () => {
    const prevOffline = process.env.OFFLINE_RENDER;
    process.env.OFFLINE_RENDER = '1';
    try {
      const seed = IM_V2_COLD_HOLDOUT_SEEDS.find((x) => x.caseId === 'IM-LIVE-01')!;
      setOfflineEnrichment(seed.offlineEnrichment ?? null);
      const base = buildSyntheticMobileImInput(seed, { layoutProfile: 'v2.5' });
      const body = withLayoutProfile({ ...(base.doc.body ?? {}) }, 'v2.5');
      delete body.is_blind;
      delete body.blind;
      const blindOnlyViaInput = {
        ...base,
        doc: { ...base.doc, body },
        disclosurePolicy: {
          isBlind: true,
          maskExactAddress: true,
          hideAddressDetail: true,
          hideBuildingName: true,
          hideTenantNames: true,
          hideBrokerContact: false,
        } as any,
      };
      const deck = await new MobileImPptxRenderer().prepareDeck(blindOnlyViaInput);
      const leftRows = (deck.dataMap['building']?.left?.rows ?? []) as Array<[string, string]>;
      const landRow = leftRows.find(([k]) => /대지면적/.test(k));
      expect(landRow?.[1]).toMatch(/~|평대/);
      expect(landRow?.[1]).not.toMatch(/480/);
    } finally {
      if (prevOffline === undefined) delete process.env.OFFLINE_RENDER;
      else process.env.OFFLINE_RENDER = prevOffline;
    }
  });
});
