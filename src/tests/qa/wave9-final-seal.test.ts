// @vitest-environment jsdom
import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { deepScrubBlindImPayloadForPublic } from '@/lib/im-lite/deep-blind-ssr-scrubber';
import {
  bandExactAreaTokensInPublicPoint,
  projectPublicDealCardDisplay,
} from '@/lib/deal-card/readiness';
import {
  buildBasicImSlides,
  resolveImCadastralImageUrl,
} from '@/app/(broker)/broker/w/im/_components/im-workspace-types';

const readSrc = (rel: string) => fs.readFileSync(path.join(process.cwd(), rel), 'utf8');

describe('Wave 9 Final Seal Patch Regressions (Graduation Gate)', () => {
  it('P08-F01: deepScrubBlindImPayloadForPublic recursively removes heroCard.address, raw_address, photos[].url pnu=, markdown lot numbers, and 13-decimal coords', () => {
    const bldId = '7106f36d-0bdd-433c-b5f2-78e51295c83c';
    const rawDoc = {
      title: '강남구 신사동 사옥형 빌딩 제안서',
      address: '서울특별시 강남구 신사동 541-12',
      raw_address: '강남구 신사동 541-12',
      pnu: '1168010700105410012',
      coordinates: { lat: 37.5189609688673, lng: 127.023586395223 },
      heroCard: {
        address: '강남구 신사동 541-12',
        keyPoints: ['강남구 신사동 541-12 가로수길 인근 사옥형 빌딩'],
      },
      photos: [
        {
          url: '/api/public/map/cadastral?pnu=1168010700105410012&lat=37.5189609688673&lng=127.023586395223',
          type: 'cadastral',
          label: '지적도',
        },
        {
          url: 'https://cdn.example.com/exterior-1.jpg',
          type: 'exterior',
          label: '외관',
        },
      ],
      sections: [
        {
          id: '04_location',
          content: '소재지: 서울 강남구 신사동 541-12 / 지적 /api/public/map/cadastral?pnu=1168010700105410012&lat=37.51896',
        },
      ],
      parcels: [
        { jibun: '신사동 541-12', pnu: '1168010700105410012', areaM2: 216.86 },
      ],
    };

    const scrubbed = deepScrubBlindImPayloadForPublic(rawDoc, bldId, {
      hideAddressDetail: true,
      hideTenantNames: true,
      hideExactPrice: false,
      hideExactRent: false,
      hideExactYield: false,
    } as any);
    const json = JSON.stringify(scrubbed);

    expect(json).not.toContain('541-12');
    expect(json).not.toContain('1168010700105410012');
    expect(json).not.toContain('pnu=');
    expect(json).not.toContain('raw_address');
    expect(json).not.toContain('37.5189609688673');
    expect(scrubbed.coordinates.lat).toBe(37.519);
    expect(scrubbed.coordinates.lng).toBe(127.024);
    expect(scrubbed.photos[0].url).toBe(`/api/public/map/cadastral?buildingId=${bldId}`);
    expect(scrubbed.photos[1].url).toBe('https://cdn.example.com/exterior-1.jpg');
    expect(scrubbed.parcels[0].jibun).toBe('필지 1');

    // Preview cadastral helper also uses buildingId proxy in blind mode
    const previewUrl = resolveImCadastralImageUrl({
      id: 'im-1',
      buildingId: bldId,
      pnu: '1168010700105410012',
      lat: 37.51896,
      lng: 127.02358,
      disclosurePolicy: { hideAddressDetail: true },
    } as any);
    expect(previewUrl).toBe(`/api/public/map/cadastral?buildingId=${bldId}`);
  });

  it('P02-F01: bandExactAreaTokensInPublicPoint and projectPublicDealCardDisplay band exact pyeong/sqm in bullet points', () => {
    expect(bandExactAreaTokensInPublicPoint('대지 158평 확보, 리모델링 활용', '토지')).toBe(
      '대지 약 150평대 확보, 리모델링 활용',
    );
    expect(bandExactAreaTokensInPublicPoint('연면적 410평 확보', '연면적')).toBe(
      '연면적 약 410평대 확보',
    );
    expect(bandExactAreaTokensInPublicPoint('평당 7,200만원 수준', '토지')).toBe(
      '평당 7,200만원 수준',
    );

    const projected = projectPublicDealCardDisplay({
      region: '영등포구 양평동4가',
      use: '근생빌딩',
      area: '토지 100평 이상 200평 미만',
      priceBand: '110억대',
      posture: 'value_add',
      points: ['선유도역 도보 5분', '대지 158평 확보, 리모델링 활용', '4~5층 전세'],
      disclosurePolicy: { areaMode: 'band' },
    } as any);
    expect(projected.points[1]).toBe('대지 약 150평대 확보, 리모델링 활용');
    expect(projected.points[1]).not.toContain('158평');
  });

  it('P08-F06 / P08-F05: Slide 1 deduplicates region, Slide 9 deduplicates brokerage name, empty GFA reads 확인 중', () => {
    const slides = buildBasicImSlides({
      cleanCoverTitle: '강남구 신사동 사옥형 빌딩 제안서',
      address: '서울특별시 강남구 신사동 541-12',
      askingPriceManwon: 1350000,
      calculatedYield: 0,
      postureKoreanLabel: '사옥용',
      gfaSqm: '',
      landAreaSqm: '216.86',
      zoning: '',
      completionDate: '',
      axiosHighlights: [],
      rentRollLength: 0,
      totalRentManwon: 0,
      totalDepositManwon: 0,
      photoEntries: [],
      handoverNote: '',
      brokerageName: '동현강남빌딩중개법인',
      brokerName: '동현강남빌딩중개법인',
      brokerPhone: '02-555-9108',
    });
    const cover = slides.find((s) => s.id === '01');
    const overview = slides.find((s) => s.id === '03');
    const contact = slides.find((s) => s.id === '10');
    expect(cover?.summary).toBe('강남구 신사동 사옥형 빌딩 제안서');
    expect(overview?.summary).toContain('확인 중');
    expect(overview?.summary).not.toContain('—㎡');
    expect(contact?.metric).toBe('동현강남빌딩중개법인 · 02-555-9108');
  });

  it('P08-F04 / P02-F08 / P02-F15 / P04-F13 / P02-F02: Wave 9 source contracts hold', () => {
    const sendSrc = readSrc(
      'src/app/(broker)/broker/magazine-editor/_components/NewsletterSendStepPanel.tsx',
    );
    expect(sendSrc).not.toContain('웹 발행만 완료');
    expect(sendSrc).not.toContain('② 구독자 이메일 발송 · 웹 링크 발행');
    expect(sendSrc).toContain('② 고객 이메일 보내기 · 공개 링크 만들기');

    const nlCardSrc = readSrc(
      'src/app/(broker)/broker/magazine-editor/_components/NewsletterPreviewCard.tsx',
    );
    expect(nlCardSrc).not.toContain('블라인드 요약 안내');
    expect(nlCardSrc).toContain('주소 보호 요약 안내');

    const axiosSrc = readSrc('src/components/magazine-editor/AxiosIssuesEditorPanel.tsx');
    expect(axiosSrc).toContain('EDITOR_BRIEF_MAX_CHARS = 360');

    const inboxSrc = readSrc('src/app/(broker)/broker/w/inbox/_components/InboxListColumn.tsx');
    expect(inboxSrc).toContain('inline-flex max-w-full min-w-0 flex-wrap items-center rounded px-2 py-0.5 text-sm font-semibold break-keep ${statusBadge.cls}');

    const fromDcSrc = readSrc('src/app/api/broker/workspace/im/from-dealcard/route.ts');
    expect(fromDcSrc).toContain('memoWalkGrade');
    expect(fromDcSrc).toContain('location_note: memoTransportNote');
  });
});
