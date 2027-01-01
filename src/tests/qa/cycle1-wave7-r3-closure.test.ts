import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  ensureMemoLeaseConstraintsInPoints,
  parseMemoIntoCard4,
  sumMemoDepositAndJeonseManwon,
} from '@/lib/deal-card/memo-pairing';
import { evaluateDealCardPublishContent } from '@/lib/deal-card/publish-content-gate';
import { resolveCanonicalAssetUse } from '@/lib/deal-card/canonical-summary';
import { getFieldStrengthTagsForPosture } from '@/lib/deal-card/field-strength-tags';
import { validateBlindPoints } from '@/lib/deal-card/blind-guard';
import { parseFloorLeasesFromMemo } from '@/lib/rent-roll/memo-rent-roll-parser';
import { extractPureBuildingFacts } from '@/domain/building/im-core/facts';
import { subjectLandPricePerPyeongManwon } from '@/domain/building/mobile-im/pptx/broker-extras-slides';
import { projectImDisplaySnapshot } from '@/domain/building/mobile-im/im-snapshot-projector';
import {
  maskBlindHighlightSpecProse,
  maskImTenantCellPair,
  stripLotNumberForPublicCopy,
} from '@/domain/building/mobile-im/disclosure-policy';
import { applyImDisclosurePolicyToDeck } from '@/domain/building/mobile-im/pptx/apply-disclosure-policy';
import { buildVacancyCompact } from '@/domain/building/mobile-im/pptx/binder/archetype-builders';
import { renderLandSlide } from '@/domain/building/mobile-im/pdf/slides/land-slide';
import { renderYieldSlide } from '@/domain/building/mobile-im/pdf/slides/yield-slide';
import { buildImQuickGenerateRequestPayload } from '@/app/(broker)/broker/w/im/_lib/im-request-payload-builders';

const ROOT = process.cwd();
const readSrc = (rel: string) => fs.readFileSync(path.join(ROOT, rel), 'utf8');

describe('Cycle 1 Wave 7 (IMP-039..042) — R3 Audit Closure', () => {
  it('IMP-039: prioritizes explicit deposit totals ("총보증금" / "보증금 총") and rejects mismatched public bands', () => {
    const memo1 =
      '성동구 성수동 사옥 총보증금 3억 4,500만원(2층 전세 1억 5천만원 포함), 매매가 90억';
    expect(sumMemoDepositAndJeonseManwon(memo1)).toBe(34_500);
    const pts1 = ensureMemoLeaseConstraintsInPoints(
      memo1,
      ['지하1~지상5층', '주차 확보', '보증금 1억대·전세 포함·일부 렌트프리'],
      { posture: 'owner_occupied' },
    );
    expect(pts1[2]).toContain('보증금 3억대');
    const badGate1 = evaluateDealCardPublishContent(
      {
        region: '성동구 성수동',
        use: '사옥형 빌딩',
        area: '200~300평',
        priceBand: '90억대',
        headline: '성수동 사옥형 빌딩 매매',
        points: ['입지 우수', '주차 확보', '보증금 1억대·전세 포함·일부 렌트프리'],
      },
      { memoText: memo1 },
    );
    expect(badGate1.ok).toBe(false);

    const memo2 =
      '강남구 역삼동 임대수익형 보증금 총 8억 3,500만(전세 포함), 1층 보증금 2억, 7층 전세 4억, 매매가 180억';
    expect(sumMemoDepositAndJeonseManwon(memo2)).toBe(83_500);
    const pts2 = ensureMemoLeaseConstraintsInPoints(
      memo2,
      ['월세 4천만원대', '근생 임차 운영', '보증금 6억대·전세 포함·일부 렌트프리 3개월'],
      { posture: 'income' },
    );
    expect(pts2[2]).toContain('보증금 8억대');
    const badGate2 = evaluateDealCardPublishContent(
      {
        region: '강남구 역삼동',
        use: '근린생활시설',
        area: '500~600평',
        priceBand: '180억대',
        headline: '역삼동 임대수익형 빌딩',
        points: ['월세 4천만원대', '근생 임차 운영', '보증금 6억대·전세 포함'],
      },
      { memoText: memo2 },
    );
    expect(badGate2.ok).toBe(false);
  });

  it('IMP-039: blocks owner names, corporate holding stems, and bare memo road names while sparing currency particles', () => {
    const ownerMemo =
      '마포구 망원동 개발부지 토지주 최다온 여사 소유, 세르빈홀딩스 보유 세르빈빌딩, 연무장길 913, 월 880만으로 2028년까지 승계';

    for (const leakyPoint of [
      '최다온 소유·명도 매수인 협의',
      '세르빈홀딩스 보유 매물',
      '세르빈 인근 신축 검토',
      '연무장길 인근 업무 중심 입지',
    ]) {
      const res = evaluateDealCardPublishContent(
        {
          region: '마포구 망원동',
          use: '신축부지',
          area: '100~200평',
          priceBand: '120억대',
          headline: '망원동 신축 검토 부지',
          points: [leakyPoint, '용적률 200% 이하', '명도 조건 협의'],
        },
        { memoText: ownerMemo },
      );
      expect(res.ok, `expected leak blocked for "${leakyPoint}"`).toBe(false);
    }

    const currencyCheck = validateBlindPoints(['월 880만으로 2028년까지 승계']);
    expect(
      currencyCheck.violations.some((v) => /도로명|지번|address_number/.test(v.reason)),
    ).toBe(false);

    expect(
      resolveCanonicalAssetUse({ posture: 'owner_occupied', existingUse: '근린생활시설' }),
    ).toBe('근린생활시설');
    expect(resolveCanonicalAssetUse({ posture: 'owner_occupied' })).toBe('사옥형 빌딩');
  });

  it('IMP-040: guards dev posture, mixed-use medical false positive, partial vacancy qualifiers, grounded tags, and preview/robots parity', () => {
    const devCard = parseMemoIntoCard4(
      '마포구 망원동 두 필지 대지 163.8평 용적률 200% 스포츠센터나 브랜드사옥 신축 적합 매매가 95억',
    );
    expect(devCard.posture).toBe('value_add');

    const mixedClinicCard = parseMemoIntoCard4(
      '강남구 역삼동 지상 7층 1층 카페 2~3층 의원 4층 사무실 5층 공실 매매가 180억',
    );
    expect(mixedClinicCard.use).not.toBe('메디컬빌딩');

    const partialPts = ensureMemoLeaseConstraintsInPoints(
      '강남구 역삼동 3층 일부 12평 공실, 2층 절반 공실, 매매 100억',
      ['월세 3천만원대', '3층 공실, 신규 임대 여력', '주차 5대 이상'],
      { posture: 'income' },
    );
    expect(partialPts.some((p) => p.includes('일부 공실'))).toBe(true);

    const tags = getFieldStrengthTagsForPosture('income', '강남구 역삼동 월세 5,000만 보증금 5억');
    expect(tags.some((t) => t.id === 'inc_subway')).toBe(false);
    expect(tags.some((t) => t.id === 'cond_elev')).toBe(false);
    expect(tags.some((t) => t.id === 'cond_parking')).toBe(false);

    const kakaoSrc = readSrc('src/components/broker/deal-card/KakaoBubblePreview.tsx');
    expect(kakaoSrc).toContain("brokerSpecialty = ''");
    expect(kakaoSrc.indexOf('dealcard-preview-customer-title')).toBeLessThan(
      kakaoSrc.indexOf('dealcard-detail-region-chip'),
    );

    const dcPageSrc = readSrc('src/app/(public)/dc/[id]/page.tsx');
    expect(dcPageSrc).toContain('robots: { index: false, follow: false }');
    expect(dcPageSrc).toContain('credeal-commit');
  });

  it('IMP-041: unifies 2-decimal canonical pyeong SSOT unit prices (18,554 / 18,024) across facts, PPTX, snapshot, PDF yield slide, and editor', () => {
    const pureUnit = Math.round(
      extractPureBuildingFacts({
        asking_price_manwon: 770_000,
        land_area_sqm: 137.2,
      }).transaction.pricePerPyeongLandWon / 10_000,
    );
    const pptxUnit = subjectLandPricePerPyeongManwon({
      asking_price_manwon: 770_000,
      land_area_sqm: 137.2,
    });
    const snap = projectImDisplaySnapshot(
      {
        asking_price_manwon: 770_000,
        ssot_summary: {
          asking_price_manwon: 770_000,
          land_area_sqm: 137.2,
          total_deposit_manwon: 22_000,
        },
      },
      'detailed',
    );
    expect(pureUnit).toBe(18_554);
    expect(pptxUnit).toBe(18_554);
    expect(snap.unitPrice.landPerPyeongManwon).toBe(18_554);
    expect(snap.unitPrice.netLandPerPyeongManwon).toBe(18_024);

    const yieldHtml = renderYieldSlide(
      7,
      'YIELD',
      '투자 수익률 분석',
      {
        askingPrice: 7_700_000_000,
        totalDeposit: 220_000_000,
        annualRent: 218_040_000,
        landAreaSqm: 137.2,
        gfaSqm: 320,
        regionalLandPriceRates: {
          regionLabel: '서울',
          points: [
            { year: 2022, ratePct: 1.5 },
            { year: 2023, ratePct: 2.1 },
          ],
        },
      },
      'DOC-1',
    );
    expect(yieldHtml).toContain('1억 8,554만');
    expect(yieldHtml).toContain('1억 8,024만');

    const editorPanelsSrc = readSrc('src/app/(broker)/broker/w/im/_components/ImEditorPanels.tsx');
    expect(editorPanelsSrc).toContain('Math.round(m2ToPyeong(sqm) * 100) / 100');
    expect(editorPanelsSrc).not.toContain('(askingPriceManwon * 3.305785)');

    const coverSrc = readSrc('src/domain/building/mobile-im/pptx/archetypes/a01-cover.ts');
    expect(coverSrc).toContain('Math.round((landM2Cov / 3.305785) * 100) / 100');
  });

  it('IMP-041: parses multi-floor comma RF, spares "전세" from tenantName, keeps "렌트프리 2~3개월", and respects unconfirmed rows & multi-parcel PDF', () => {
    const parsed = parseFloorLeasesFromMemo(
      '1층 보증금 1억 월세 1,000만, 2층 전세 5억, 3층 보증금 1.2억 월세 817만\n1층 월세 1,000만원에 첫해 2개월, 3층 월세 817만원에 첫해 1개월 렌트프리',
    );
    const f1 = parsed.rows.find((r) => r.floor === '1F');
    const f2 = parsed.rows.find((r) => r.floor === '2F');
    const f3 = parsed.rows.find((r) => r.floor === '3F');
    expect(f1?.rentFreeMonths).toBe(2);
    expect(f3?.rentFreeMonths).toBe(1);
    expect(f2?.tenantName).not.toBe('전세');

    expect(stripLotNumberForPublicCopy('렌트프리 2~3개월')).toBe('렌트프리 2~3개월');
    expect(
      maskImTenantCellPair(
        { tenant: '미확인', use: '', status: 'unconfirmed' },
        { hideTenantNames: true },
      ),
    ).toEqual({ tenant: '임대 현황 미확인', use: '-' });

    const deck: Record<string, unknown> = {
      rentRoll: {
        tableHead: ['층', '임차인', '업종', '면적(㎡)', '보증금', '월세', '비고'],
        tableRows: [
          ['1F', '달솜키친', '식당', '50', '5,000', '300', '-'],
          ['2F', '서연치과', '치과', '60', '5,000', '320', '-'],
          ['3F', '루멘스튜디오', '사무실', '60', '5,000', '300', '-'],
          ['4F', '미확인', '-', '-', '-', '-', '임대 현황 미확인'],
        ],
      },
    };
    applyImDisclosurePolicyToDeck(deck, {
      mode: 'blind',
      hideAddressDetail: true,
      hideBuildingName: true,
      hideTenantNames: true,
    });
    const rr = deck.rentRoll as { tableRows: string[][]; summaryUnitCountLabel?: string };
    expect(rr.tableRows[3][1]).toBe('임대 현황 미확인');
    expect(rr.summaryUnitCountLabel).toContain('확인 3/4호실');

    const vacCompact = buildVacancyCompact([
      { floor: '1F', status: 'occupied', deposit_manwon: 5000, monthly_rent_manwon: 300 },
      { floor: '4F', status: 'unconfirmed' },
    ]);
    expect(vacCompact).not.toContain('공실률 0%');
    expect(vacCompact).toContain('미확인 1호실');

    const maskedProse = maskBlindHighlightSpecProse('2019년 준공 · 주차 3대 · 연면적 661.16㎡');
    expect(maskedProse).not.toContain('2019년 준공');
    expect(maskedProse).toContain('2010년대 후반 사용승인');
    expect(maskedProse).toContain('5대 미만');
    expect(maskedProse).not.toContain('661.16');

    const landDetailed = renderLandSlide(
      5,
      'LAND',
      '토지 정보',
      {
        isBlind: false,
        overviewRows: [['소재지', '동교동 987-81 외 1필지']],
        parcelRows: [
          { jibun: '동교동 987-81', landCategory: '대', areaSqm: 150.31 },
          { jibun: '동교동 987-82', landCategory: '대', areaSqm: 97.62 },
        ],
      },
      'DOC-1',
    );
    expect(landDetailed).toContain('구성 필지');
    expect(landDetailed).toContain('150.31㎡');
    expect(landDetailed).toContain('97.62㎡');

    const landBlind = renderLandSlide(
      5,
      'LAND',
      '토지 정보',
      {
        isBlind: true,
        overviewRows: [['소재지', '마포구 동교동']],
        parcelRows: [
          { jibun: '필지 1', landCategory: '대', areaSqm: 150.31 },
          { jibun: '필지 2', landCategory: '대', areaSqm: 97.62 },
        ],
      },
      'DOC-1',
    );
    expect(landBlind).not.toContain('구성 필지');
    expect(landBlind).not.toContain('150.31');
  });

  it('IMP-042: forwards properBuildingName & rent_free_months, masks blind Studio unit prices, and locks dark headers', () => {
    const payload = buildImQuickGenerateRequestPayload({
      address: '서울특별시 강남구 논현동 123-4',
      askingPriceManwon: 800_000,
      axiosHighlights: [],
      rentRoll: [
        {
          id: 'r1',
          floor: '1F',
          unit: '',
          use: '카페',
          depositManwon: 10000,
          monthlyRentManwon: 800,
          maintenanceManwon: 0,
          leaseExpiry: '',
          rentFreeMonths: 2,
          status: 'occupied',
        },
      ],
      expectedRentRoll: [],
      investmentPosture: 'income',
      gfaSqm: '500',
      completionDate: '2019-05-30',
      landAreaSqm: '200',
      zoning: '제2종일반주거지역',
      handoverNote: '',
      originItem: {
        id: 'im-1',
        buildingId: 'bld-1',
        properBuildingName: '누리채빌딩',
      } as never,
      closingLine: '',
      disclosurePolicy: {
        mode: 'detailed',
        hideAddressDetail: false,
        hideBuildingName: false,
        hideTenantNames: false,
      } as never,
      brokerName: '홍길동',
      brokerageName: '테스트중개',
      brokerPhone: '02-555-0000',
    });
    expect((payload as Record<string, unknown>).properBuildingName).toBe('누리채빌딩');
    expect((payload.rentRoll[0] as Record<string, unknown>).rent_free_months).toBe(2);

    const studioSvcSrc = readSrc('src/domain/building/pptx-studio/studio-service.ts');
    expect(studioSvcSrc).toContain('imSnapshot.unitPrice.landDisplay');
    expect(studioSvcSrc).toContain('maskBlindHighlightSpecProse');

    const slidePreviewSrc = readSrc(
      'src/app/(broker)/broker/basic-im-studio/[buildingId]/components/SlidePreview.tsx',
    );
    expect(slidePreviewSrc).toContain('data-theme-lock="dark"');
    expect(slidePreviewSrc).not.toContain('PPTX/PDF 다운로드 시 자동 연동됩니다');

    const imPreviewSrc = readSrc(
      'src/app/(broker)/broker/w/im/_components/ImPreviewPane.tsx',
    );
    expect(imPreviewSrc).not.toContain('외관 사진 및 지적도 자동 배치');
    expect(imPreviewSrc).toContain('.slice(0, 15)');
  });
});
