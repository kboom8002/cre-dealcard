// @vitest-environment jsdom
import React from 'react';
import { describe, expect, it } from 'vitest';
import {
  DEFAULT_IM_DISCLOSURE_POLICY,
  IM_DISCLOSURE_POLICY_IMPL_VERSION,
  STRICT_BLIND_IM_DISCLOSURE_POLICY,
  extractImDisclosurePolicyFromBody,
  formatImDisclosureScopeLabel,
  formatImPublicTitle,
  maskImAddressToDong,
  maskImTenantDisplay,
  resolveImDisclosurePolicy,
} from '@/domain/building/mobile-im/disclosure-policy';
import { deepScrubBlindImPayloadForPublic } from '@/lib/im-lite/deep-blind-ssr-scrubber';
import { scrubBodyForBlindPptxExport } from '@/lib/im-lite/blind-pptx-scrubber';
import {
  buildDisclosureDenyTokens,
  scanHtmlForLeaks,
} from '@/domain/building/mobile-im/export-leak-scanner';
import { buildBasicImSlideDefaults } from '@/domain/building/pptx-studio/studio-service';
import { validateBlindPoints } from '@/lib/deal-card/blind-guard';

describe('Wave E8 — Option A-2: Full Property Disclosure Default for IM (DealCard Remains 100% Blind)', () => {
  it('1. DEFAULT_IM_DISCLOSURE_POLICY opens address, building name, and tenant names while hiding seller contact by default (and STRICT_BLIND seals all four)', () => {
    expect(IM_DISCLOSURE_POLICY_IMPL_VERSION).toBe('2026-12-27-full-im-v5-seller-contact-hidden-default');
    expect(DEFAULT_IM_DISCLOSURE_POLICY).toEqual({
      hideAddressDetail: false,
      hideTenantNames: false,
      hideBuildingName: false,
      hideOwnerContact: true,
    });
    expect(STRICT_BLIND_IM_DISCLOSURE_POLICY).toEqual({
      hideAddressDetail: true,
      hideTenantNames: true,
      hideBuildingName: true,
      hideOwnerContact: true,
    });
    expect(resolveImDisclosurePolicy(undefined)).toEqual(DEFAULT_IM_DISCLOSURE_POLICY);
    expect(extractImDisclosurePolicyFromBody({})).toEqual(DEFAULT_IM_DISCLOSURE_POLICY);
    expect(formatImDisclosureScopeLabel(DEFAULT_IM_DISCLOSURE_POLICY)).toBe('상세 공개');
    expect(formatImDisclosureScopeLabel({ ...DEFAULT_IM_DISCLOSURE_POLICY, hideOwnerContact: false })).toBe(
      '상세 공개 · 소유주 연락처 포함',
    );
    expect(formatImDisclosureScopeLabel(STRICT_BLIND_IM_DISCLOSURE_POLICY)).toBe('동까지만 비공개');
    expect(formatImDisclosureScopeLabel({ hideAddressDetail: false, hideTenantNames: true, hideBuildingName: false })).toBe(
      '상세 번지 · 임차상호 비공개',
    );
    expect(formatImDisclosureScopeLabel({ hideAddressDetail: true, hideTenantNames: false, hideBuildingName: false })).toBe(
      '번지만 비공개',
    );

    // Explicit hide conflict still fails safe to true (and omitted hideBuildingName/hideOwnerContact inherit hideAddressDetail)
    expect(
      resolveImDisclosurePolicy({ hideAddressDetail: false, hide_address_detail: true } as Record<string, unknown>),
    ).toEqual({
      hideAddressDetail: true,
      hideTenantNames: false,
      hideBuildingName: true,
      hideOwnerContact: true,
    });
  });

  it('2. formatImPublicTitle, maskImAddressToDong, and maskImTenantDisplay preserve details by default and mask under opt-in blind mode', () => {
    expect(formatImPublicTitle('서울특별시 강남구 역삼동 823-24 청송빌딩')).toBe(
      '서울특별시 강남구 역삼동 823-24 청송빌딩',
    );
    expect(maskImAddressToDong('서울특별시 강남구 역삼동 823-24')).toBe(
      '서울특별시 강남구 역삼동 823-24',
    );
    expect(maskImTenantDisplay({ tenantName: '스타벅스', use: '카페' })).toBe('스타벅스 (카페)');

    // Opt-in strict blind mode still masks everything
    expect(
      formatImPublicTitle('서울특별시 강남구 역삼동 823-24 청송빌딩', STRICT_BLIND_IM_DISCLOSURE_POLICY),
    ).toBe('서울특별시 강남구 역삼동 빌딩');
    expect(
      maskImAddressToDong('서울특별시 강남구 역삼동 823-24', STRICT_BLIND_IM_DISCLOSURE_POLICY),
    ).toBe('서울특별시 강남구 역삼동');
    expect(
      maskImTenantDisplay({ tenantName: '스타벅스', use: '카페' }, STRICT_BLIND_IM_DISCLOSURE_POLICY),
    ).toBe('카페');
  });

  it('3. deepScrubBlindImPayloadForPublic preserves property details & tenant names under default policy while ALWAYS scrubbing permanent secrets', () => {
    const raw = {
      title: '서울특별시 강남구 역삼동 823-24 청송빌딩',
      address: '서울특별시 강남구 역삼동 823-24',
      buildingName: '청송빌딩',
      pnu: '1168010100108230024',
      cadastralMapImage: '/api/public/map/cadastral?pnu=1168010100108230024',
      parcels: [{ jibun: '역삼동 823-24', areaM2: 505.8 }],
      floor_leases: [{ floor: '1F', tenant_name: '스타벅스', use: '카페' }],
      ownerPhone: '010-0000-0101',
      owner_phone: '010-0000-0101',
      privateMemo: '소유주 박사장 010-0000-0101 급매 · TEST-PRIVATE-CANARY-99',
      internal_memo: '내부 메모 010-0000-0102',
      sections: [
        {
          sectionId: '04_location',
          content: '역삼동 823-24 청송빌딩 (1층 스타벅스) · 문의 TEST-PRIVATE-CANARY-99 · 소유주 010-0000-0101',
        },
      ],
      brokerProfile: {
        company: '종수빌딩공인중개사사무소',
        officeAddress: '서울특별시 강남구 테헤란로 152',
        phone: '02-555-9101',
      },
    };

    const fullOut = deepScrubBlindImPayloadForPublic(
      structuredClone(raw),
      '11111111-1111-4111-8111-111111111111',
      DEFAULT_IM_DISCLOSURE_POLICY,
    );
    const fullJson = JSON.stringify(fullOut);

    // Property details & tenant name preserved
    expect(fullJson).toContain('823-24');
    expect(fullJson).toContain('청송빌딩');
    expect(fullJson).toContain('1168010100108230024');
    expect(fullJson).toContain('/api/public/map/cadastral?pnu=1168010100108230024');
    expect(fullJson).toContain('스타벅스');
    expect(fullJson).toContain('02-555-9101');
    expect(fullJson).toContain('서울특별시 강남구 테헤란로 152');

    // Permanent secrets ALWAYS scrubbed
    expect(fullJson).not.toContain('010-0000-0101');
    expect(fullJson).not.toContain('010-0000-0102');
    expect(fullJson).not.toContain('privateMemo');
    expect(fullJson).not.toContain('internal_memo');
    expect(fullJson).not.toContain('TEST-PRIVATE-CANARY-99');

    // Strict blind opt-in still scrubs lot, building name, PNU, cadastral map, tenant, AND secrets
    const blindOut = deepScrubBlindImPayloadForPublic(
      structuredClone(raw),
      '11111111-1111-4111-8111-111111111111',
      STRICT_BLIND_IM_DISCLOSURE_POLICY,
    );
    const blindJson = JSON.stringify(blindOut);
    expect(blindJson).not.toContain('823-24');
    expect(blindJson).not.toContain('청송빌딩');
    expect(blindJson).not.toContain('1168010100108230024');
    expect(blindJson).not.toContain('/api/public/map/cadastral');
    expect(blindJson).not.toContain('스타벅스');
    expect(blindJson).not.toContain('010-0000-0101');
    expect(blindJson).not.toContain('TEST-PRIVATE-CANARY-99');
    expect(blindJson).toContain('02-555-9101');
  });

  it('4. export-leak-scanner allows address, building name, and tenant name in default full IM while ALWAYS blocking owner phone and private memo', () => {
    const docBody = {
      address: '서울특별시 영등포구 양평동4가 117-3',
      building_name: '가상타워',
      owner_phone: '010-0000-0102',
      private_memo: '비밀 메모 TEST-PRIVATE-MEMO-88',
      parcels: [{ jibun: '양평동4가 117-3' }],
      floor_leases: [{ floor: '1F', tenant_name: '스타벅스', use: '카페' }],
    };

    const fullDeny = buildDisclosureDenyTokens({
      docBody,
      broker: { office_address: '서울특별시 영등포구 당산로 41길 11', phone: '02-555-9102' },
      policy: DEFAULT_IM_DISCLOSURE_POLICY,
    });
    expect(fullDeny.addressDetailTokens).toEqual([]);
    expect(fullDeny.buildingNameTokens).toEqual([]);
    expect(fullDeny.tenantNameTokens).toEqual([]);
    expect(fullDeny.ownerPhoneTokens).toContain('010-0000-0102');

    const fullOkHtml = '<html><body><h1>양평동4가 117-3 가상타워</h1><p>1층 스타벅스</p></body></html>';
    expect(scanHtmlForLeaks(fullOkHtml, fullDeny, DEFAULT_IM_DISCLOSURE_POLICY).ok).toBe(true);

    const secretLeakHtml = '<html><body><p>소유주 010-0000-0102</p></body></html>';
    const secretScan = scanHtmlForLeaks(secretLeakHtml, fullDeny, DEFAULT_IM_DISCLOSURE_POLICY);
    expect(secretScan.ok).toBe(false);
    expect(secretScan.hits.some((h) => h.category === 'ownerPhone')).toBe(true);

    // Building-name-only hide mode scrubs building name without removing address
    const bldgOnlyPolicy = { hideAddressDetail: false, hideBuildingName: true, hideTenantNames: false };
    const bldgOnlyDeny = buildDisclosureDenyTokens({ docBody, policy: bldgOnlyPolicy });
    expect(bldgOnlyDeny.buildingNameTokens).toContain('가상타워');
    expect(bldgOnlyDeny.addressDetailTokens).toEqual([]);
    const scrubbedBldgOnly = scrubBodyForBlindPptxExport(
      { title: '양평동4가 가상타워 제안서', address: '서울특별시 영등포구 양평동4가 117-3', building_name: '가상타워' },
      bldgOnlyPolicy,
      bldgOnlyDeny,
    );
    expect(scrubbedBldgOnly.address).toContain('117-3');
    expect(scrubbedBldgOnly.title).not.toContain('가상타워');

    // 헌법 §1 (2026-12-27 개정): sellerContact is hidden by default (hideOwnerContact=true), and preserved only when hideOwnerContact=false
    const withSeller = {
      title: '역삼동 823-24 청송빌딩',
      sellerContact: { label: '박사장', phone: '010-0000-0101' },
      ownerPhone: '010-0000-0101',
    };
    const defaultHiddenSellerOut = deepScrubBlindImPayloadForPublic(
      structuredClone(withSeller),
      '11111111-1111-4111-8111-111111111111',
      DEFAULT_IM_DISCLOSURE_POLICY,
    );
    expect(defaultHiddenSellerOut.sellerContact).toBeUndefined();
    expect(JSON.stringify(defaultHiddenSellerOut)).not.toContain('010-0000-0101');

    const explicitDisclosedSellerOut = deepScrubBlindImPayloadForPublic(
      structuredClone(withSeller),
      '11111111-1111-4111-8111-111111111111',
      { ...DEFAULT_IM_DISCLOSURE_POLICY, hideOwnerContact: false },
    );
    expect(explicitDisclosedSellerOut.sellerContact).toEqual({ label: '박사장', phone: '010-0000-0101' });
    expect((explicitDisclosedSellerOut as Record<string, unknown>).ownerPhone).toBeUndefined();
  });

  it('5. buildBasicImSlideDefaults shows exact address, building name, cadastral map, and exact areas by default', () => {
    const defaults = buildBasicImSlideDefaults(
      '역삼동 823-24 남도빌딩',
      {
        ssot_summary: {
          building_name: '남도빌딩',
          road_address: '서울특별시 강남구 테헤란로14길 6 (역삼동)',
          jibun_address: '서울특별시 강남구 역삼동 823-24',
          land_area_sqm: 505.8,
          total_gross_area_sqm: 4593.1,
          asking_price_manwon: 780_000,
          total_deposit_manwon: 35_000,
          monthly_rent_total_krw: 21_400_000,
        },
        enrichment: {
          cadastralMapImage: '/api/public/map/cadastral?pnu=1168010100108230024',
        },
      },
      {
        company_name: '종수빌딩공인중개사사무소',
        registration_no: '11680-2026-90101',
        office_address: '서울특별시 강남구 테헤란로 152',
        phone: '02-555-9101',
      },
    );
    const json = JSON.stringify(defaults);
    expect(json).toContain('823-24');
    expect(json).toContain('남도빌딩');
    expect(json).toContain('505.8');
    expect(json).toContain('4,593.1');
    expect(defaults.land.cadastralMapImage).toBe('/api/public/map/cadastral?pnu=1168010100108230024');
  });

  it('6. DealCard blind guard remains 100% strict (rejects lot number, building name, owner phone, tenant brand)', () => {
    const res = validateBlindPoints([
      '역삼동 823-24 청송빌딩',
      '1층 스타벅스 입점',
      '소유주 010-0000-0101',
    ]);
    expect(res.isValid).toBe(false);
    expect(res.violations.length).toBeGreaterThanOrEqual(3);
  });
});
