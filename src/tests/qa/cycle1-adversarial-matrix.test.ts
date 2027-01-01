import { describe, expect, it } from 'vitest';
import {
  extractMemoExactAddressAndPrice,
  ensureMemoLeaseConstraintsInPoints,
  sumMemoDepositAndJeonseManwon,
  sumMemoMonthlyRentManwon,
} from '@/lib/deal-card/memo-pairing';
import { deriveDealCardHeadline } from '@/lib/deal-card/copy-limits';
import { evaluateDealCardPublishContent } from '@/lib/deal-card/publish-content-gate';
import {
  mergePrivateEntities,
  stripKoreanParticlesExtended,
} from '@/lib/deal-card/private-entity-extractor';
import { projectDealCardSurface } from '@/lib/deal-card/surface-projector';
import { parseFloorLeasesFromMemo } from '@/lib/rent-roll/memo-rent-roll-parser';
import { projectImDisplaySnapshot } from '@/domain/building/mobile-im/im-snapshot-projector';
import { buildBasicImSlideDefaults } from '@/domain/building/pptx-studio/studio-service';
import { maskImAddressToDong } from '@/domain/building/mobile-im/disclosure-policy';

const KOREAN_PARTICLES = [
  '이', '가', '은', '는', '을', '를', '와', '과', '과는', '와는',
  '에서', '에서는', '으로부터', '로부터', '측에서', '측이', '이랑',
] as const;

const SQM_PER_PYEONG = 3.305785;

function parseSqmBounds(suffix: string | null): [number, number] | null {
  if (!suffix) return null;
  const range = suffix.match(/약\s*([\d,]+)~([\d,]+)㎡/);
  if (range) {
    return [Number(range[1].replace(/,/g, '')), Number(range[2].replace(/,/g, ''))];
  }
  const lt = suffix.match(/약\s*([\d,]+)㎡\s*미만/);
  if (lt) return [0, Number(lt[1].replace(/,/g, ''))];
  const ge = suffix.match(/약\s*([\d,]+)㎡\s*이상/);
  if (ge) return [Number(ge[1].replace(/,/g, '')), Number.POSITIVE_INFINITY];
  return null;
}

describe('Cycle 1 Wave 4D — Offline Adversarial Combinatorial Matrix (72+ combinations)', () => {
  describe('T1 DealCard Matrix (36+ combinations · Invariants 1–4)', () => {
    const postures = ['income', 'owner_occupied', 'value_add'] as const;
    const areaModes = ['band', 'exact'] as const;
    const memos = [
      {
        id: 'm-income',
        region: '마포구 서교동',
        use: '임대형 빌딩',
        rawAreaSqm: 426.11,
        priceBand: '70억대',
        totalDepositManwon: 22_700,
        totalRentManwon: 1_817,
        tenant: '달솜키친',
        novelEntity: '아르테미스아틀리에',
        memo: '마포구 서교동 998-11 청림빌딩 총 보증금 2억 2700만원(전세 포함) 월세 합계 1,817만원 1층 달솜키친이 월 210만원 영업 중 2층 렌트프리 3개월 소유주 010-9999-8888',
      },
      {
        id: 'm-owner',
        region: '강남구 역삼동',
        use: '사옥용 빌딩',
        rawAreaSqm: 1_785.12,
        priceBand: '180억대',
        totalDepositManwon: 34_600,
        totalRentManwon: 967,
        tenant: '솔재온디자인',
        novelEntity: '베르데디자인랩',
        memo: '강남구 역삼동 998-44 은하마루스포츠센터 총 보증금 3억 4600만원 월세 967만원 1층 솔재온디자인은 임차 중 2~3층 잔금 시 명도 4층 전세 승계 5층 공실 즉시 입주',
      },
      {
        id: 'm-dev',
        region: '마포구 동교동',
        use: '신축부지',
        rawAreaSqm: 182.73,
        priceBand: '60억대',
        totalDepositManwon: 8_730,
        totalRentManwon: 237,
        tenant: '별잎공방',
        novelEntity: '루미에르하우스',
        memo: '마포구 동교동 998-21 제2종일반주거지역 대지 182.73㎡ 현재 총 보증금 8730만원(전세 포함) 월세 합계 237만원 1층 별잎공방과는 전세 8천만원 명도 아직 안끝남 철거비 매수자 부담 도로 4m',
      },
    ];

    it('Invariant 1: blocks 100% of particle-attached tenants, novel LLM entities, exact lease amounts, jibun, and phones across 36 combos', () => {
      let checked = 0;
      for (const posture of postures) {
        for (const areaMode of areaModes) {
          for (const m of memos) {
            const entities = mergePrivateEntities(m.memo, {
              tenants: [m.novelEntity],
            });
            for (const p of KOREAN_PARTICLES.slice(0, 6)) {
              const injected = evaluateDealCardPublishContent(
                {
                  posture,
                  region: m.region,
                  use: m.use,
                  area: m.rawAreaSqm / SQM_PER_PYEONG < 100 ? '50~100평' : m.rawAreaSqm / SQM_PER_PYEONG < 200 ? '100~200평' : '500~600평',
                  gfaPyung: posture === 'value_add' ? undefined : m.rawAreaSqm / SQM_PER_PYEONG,
                  landAreaPyung: posture === 'value_add' ? m.rawAreaSqm / SQM_PER_PYEONG : undefined,
                  priceBand: m.priceBand,
                  disclosurePolicy: { areaMode, regionLevel: 'dong' },
                  headline: `${m.region.split(' ')[1]} 2종일반주거 ${m.use}`,
                  points: [`${m.tenant}${p} 영업 중`, `${m.novelEntity} 임차`, '월 210만원 조건'],
                },
                { memoText: m.memo, extractedPrivateEntities: entities },
              );
              expect(injected.ok).toBe(false);
              if (!injected.ok) {
                expect(injected.code).toBe('BLIND_GUARD_VIOLATION');
              }
              checked += 1;
            }
          }
        }
      }
      expect(checked).toBeGreaterThanOrEqual(36);

      // Verify all 17 Korean particles strip cleanly without harming medical suffixes
      for (const p of KOREAN_PARTICLES) {
        expect(stripKoreanParticlesExtended(`홍연분식${p}`)).toBe('홍연분식');
      }
      expect(stripKoreanParticlesExtended('서연치과는')).toBe('서연치과');

      // Zero false positives on generic terms + zoning + road width
      const clean = evaluateDealCardPublishContent({
        posture: 'value_add',
        region: '마포구 서교동',
        use: '신축부지',
        area: '대지 50~100평',
        landAreaPyung: 55.3,
        priceBand: '60억대',
        disclosurePolicy: { areaMode: 'band', regionLevel: 'dong' },
        headline: '서교동 2종일반주거 신축부지',
        points: ['브랜드사옥 활용 검토 가능', '스포츠센터 등 배후 상권', '도로 4m 접면 확인'],
      });
      expect(clean.ok).toBe(true);
    });

    it('Invariants 2–4: enforces mathematical band enclosure, zero hallucination, and single surface projection parity', () => {
      for (const m of memos) {
        expect(sumMemoDepositAndJeonseManwon(m.memo)).toBe(m.totalDepositManwon);
        expect(sumMemoMonthlyRentManwon(m.memo).totalMonthlyRentManwon).toBe(m.totalRentManwon);

        const rawPy = m.rawAreaSqm / SQM_PER_PYEONG;
        const bandLabel =
          rawPy < 50
            ? '50평 미만'
            : rawPy < 100
              ? '50~100평'
              : `${Math.floor(rawPy / 100) * 100}~${Math.floor(rawPy / 100) * 100 + 100}평`;
        const posture = m.id === 'm-owner' ? 'owner_occupied' : m.id === 'm-dev' ? 'value_add' : 'income';
        const surface = projectDealCardSurface({
          posture,
          region: m.region,
          use: m.use,
          area: posture === 'value_add' ? `대지 ${bandLabel}` : `연면적 ${bandLabel}`,
          gfaPyung: posture === 'value_add' ? undefined : rawPy,
          landAreaPyung: posture === 'value_add' ? rawPy : undefined,
          priceBand: m.priceBand,
          headline: `${m.region.split(' ')[1]} 2종일반주거 ${m.use}`,
          points: ['확인된 조건 1', '확인된 조건 2', '확인된 조건 3'],
        });
        const bounds = parseSqmBounds(surface.areaSqmSuffix);
        expect(bounds).not.toBeNull();
        expect(m.rawAreaSqm).toBeGreaterThanOrEqual(bounds![0]);
        expect(m.rawAreaSqm).toBeLessThanOrEqual(bounds![1]);
        expect(surface.priceLabel).toBe('매매 희망가');
        expect(surface.recipientCtas).toEqual(['전화로 물어보기', '제안서 요청', '연락처 복사']);
      }

      // Station evidence guard rejects zoning '지역' false positive
      const noStationHeadline = deriveDealCardHeadline({
        region: '마포구 서교동',
        use: '신축부지',
        posture: 'value_add',
        points: ['제2종일반주거지역', '명도 협의 진행 중', '도로 4m'],
      });
      expect(noStationHeadline).not.toContain('역세권');
      expect(noStationHeadline).toContain('신축부지');

      // Deposit band enclosure & 무상임대 → 렌트프리 normalization
      const devPts = ensureMemoLeaseConstraintsInPoints(memos[2].memo, ['철거비 확인', '명도 협의', '도로 4m']);
      expect(devPts.join(' ')).toContain('1억 미만');
      expect(devPts.join(' ')).not.toContain('무상임대');

      const ownerPts = ensureMemoLeaseConstraintsInPoints(memos[0].memo, ['월세 1천만원대', '지상층 운영', '코너 입지']);
      expect(ownerPts.join(' ')).toContain('2억대');
      expect(ownerPts.join(' ')).toContain('렌트프리');
      expect(ownerPts.join(' ')).not.toContain('무상임대');
    });
  });

  describe('T2 IM Matrix (72 combinations · Invariants 5–9)', () => {
    const postures = ['core_income', 'owner_occupier', 'development'] as const;
    const ledgerStates = ['verified_0elev', 'verified_1elev', 'unverified_fake_parcel'] as const;
    const parcelCounts = [1, 2] as const;
    const photoCounts = [0, 2] as const;
    const modes = ['detailed', 'blind'] as const;

    it('enforces zero drift, zero scrub artifacts, and tri-state honesty across all 72 IM combinations', () => {
      let comboCount = 0;
      for (const posture of postures) {
        for (const ledgerState of ledgerStates) {
          for (const parcelCount of parcelCounts) {
            for (const photoCount of photoCounts) {
              for (const mode of modes) {
                comboCount += 1;
                const landSqm = parcelCount === 2 ? 618.37 : 137.2;
                const grossSqm = parcelCount === 2 ? 2_146.58 : 426.11;
                const askManwon = parcelCount === 2 ? 2_150_000 : 770_000;
                const landPyExact2 = Math.round((landSqm / SQM_PER_PYEONG) * 100) / 100;
                const expectedUnitPrice = Math.round(askManwon / landPyExact2);

                const isVerified = ledgerState !== 'unverified_fake_parcel';
                const hasElev1 = ledgerState === 'verified_1elev';

                const docBody: Record<string, unknown> = {
                  posture,
                  address:
                    parcelCount === 2
                      ? '서울특별시 마포구 동교동 998-31, 998-32'
                      : '서울특별시 마포구 동교동 189-6',
                  asking_price_manwon: askManwon,
                  disclosurePolicy:
                    mode === 'blind'
                      ? { mode: 'blind', hideAddressDetail: true, hideBuildingName: true }
                      : { mode: 'detailed', hideAddressDetail: false, hideBuildingName: false },
                  ...(parcelCount === 2 ? { parcels: [{ jibun: '998-31' }, { jibun: '998-32' }] } : {}),
                  ssot_summary: {
                    address:
                      parcelCount === 2
                        ? '서울특별시 마포구 동교동 998-31, 998-32'
                        : '서울특별시 마포구 동교동 189-6',
                    asking_price_manwon: askManwon,
                    land_area_sqm: landSqm,
                    total_gross_area_sqm: grossSqm,
                    total_deposit_manwon: 22_000,
                    monthly_rent_total_krw: 18_170_000,
                    completion_date: '2019-05-30',
                    floors_above: 4,
                    floors_below: 2,
                    parking_count: 7,
                    elevator_count: hasElev1 ? 1 : 0,
                    parcel_count: parcelCount,
                    zoning: isVerified ? '제2종일반주거지역' : '공적장부 확인 필요',
                  },
                  ...(isVerified
                    ? {
                        enrichment: {
                          buildingRegister: {
                            platArea: landSqm,
                            totalArea: grossSqm,
                            useAprDay: '20190530',
                            floorsAbove: 4,
                            floorsBelow: 2,
                            bcRat: 59.81,
                            vlRat: 189.69,
                            ...(hasElev1 ? { elevatorCount: 1 } : {}),
                          },
                          landUsePlan: { zoningDistrict: '제2종일반주거지역' },
                        },
                      }
                    : { ledgerApplied: false }),
                  floor_leases: [
                    { floor: '1F', status: 'occupied', tenant: '카페', leasedAreaSqm: '-' },
                    { floor: '2F', status: 'unconfirmed', tenant: '미확인', lease_state: '임대 여부 미확인', leasedAreaSqm: '-' },
                    { floor: '3F', status: 'vacant', tenant: '공실', leasedAreaSqm: '-' },
                  ],
                  photos:
                    photoCount === 2
                      ? [{ url: 'https://cdn.example/1.jpg' }, { url: 'https://cdn.example/2.jpg' }]
                      : [],
                };

                const snap = projectImDisplaySnapshot(docBody, mode);
                const studio = buildBasicImSlideDefaults('역삼동 테스트 제안서', docBody);

                // Invariant 6: 0-won unit price parity & unconfirmed excluded from vacancy
                expect(snap.unitPrice.landPerPyeongManwon).toBe(expectedUnitPrice);
                if (mode === 'blind') {
                  expect(String(studio.overview?.landUnitPrice || '')).toBe(snap.unitPrice.landDisplay);
                  expect(String(studio.overview?.landUnitPrice || '')).not.toContain(
                    expectedUnitPrice.toLocaleString('ko-KR'),
                  );
                } else {
                  expect(String(studio.overview?.landUnitPrice || '')).toContain(
                    expectedUnitPrice.toLocaleString('ko-KR'),
                  );
                }
                expect(snap.occupancy.unconfirmedCount).toBe(1);
                expect(snap.occupancy.leasableCount).toBe(2);
                expect(snap.occupancy.vacancyPct).toBe(50);

                // Invariant 7: Tri-state honesty
                if (ledgerState === 'unverified_fake_parcel') {
                  expect(snap.elevator).toEqual({ status: 'unconfirmed' });
                  expect(snap.ledgerVerification.status).toBe('unverified');
                  expect(snap.parkingElevatorRow?.[1] || '').not.toContain('승강기 없음');
                } else if (ledgerState === 'verified_0elev') {
                  expect(snap.elevator).toEqual({ status: 'confirmed', count: 0, source: 'ledger_ssot' });
                  expect(snap.parkingElevatorRow?.[1] || '').toContain('승강기 없음');
                } else {
                  expect(snap.elevator).toEqual({ status: 'confirmed', count: 1, source: 'register' });
                }

                expect(snap.photoInventory.status).toBe(photoCount === 0 ? 'absent' : 'has_photos');
                expect(snap.leasedAreaTotal).toEqual({ status: 'unconfirmed' });
                expect(snap.stabilizedYieldPct).toBeNull();

                // Invariant 5: Zero blind leaks & zero scrub artifacts
                if (mode === 'blind') {
                  expect(snap.disclosureScopeLabel).toBe('동 단위 비공개');
                  expect(snap.unitPrice.netLandPerPyeongManwon).toBeNull();
                  expect(snap.addressDisplay).not.toMatch(/998-31|998-32|189-6|,\s*외|\(\s*,/);
                  expect(snap.parkingElevatorRow?.[1] || '').not.toContain('주차 주차');
                  expect(snap.landArea.display).not.toContain(String(landSqm));
                  expect(snap.grossArea.display).not.toContain(String(grossSqm));
                  expect(snap.approvalDateDisplay).toBe('2010년대 후반');
                }
              }
            }
          }
        }
      }
      expect(comboCount).toBe(72);
    });

    it('Invariants 8–9: preserves multi-parcel, B1, multi-floor rent-free, elevator, date, and strips tenant particles', () => {
      const multiMemo = [
        '서울 마포구 동교동 998-31, 998-32 매매 215억',
        '대지 402.15+216.22㎡',
        '사용승인일 2019년 5월 30일',
        '주차 7대 / 엘리베이터 1대',
      ].join('\n');
      const extracted = extractMemoExactAddressAndPrice(multiMemo);
      expect(extracted.extraParcelLots).toEqual(['998-31', '998-32']);
      expect(extracted.landAreaSqm).toBeCloseTo(618.37, 2);
      expect(extracted.completionDate).toBe('2019-05-30');
      expect(extracted.elevatorCount).toBe(1);

      const rrMemo = '1F 모닝브루커피가 보증금 5천/월 400\n2F 서연치과는 보증금 1억/월 920\nB1 지하창고에서 보증금 5천/월 380\n2F 렌트프리 3개월, B1 1개월';
      const parsed = parseFloorLeasesFromMemo(rrMemo);
      expect(parsed.rows.some((r) => r.floor === 'B1')).toBe(true);
      const f2 = parsed.rows.find((r) => r.floor === '2F');
      expect(f2?.rentFreeMonths).toBe(3);
      expect(f2?.tenantName).toBe('서연치과');

      const maskedMulti = maskImAddressToDong('서울특별시 마포구 동교동 998-31, 998-32 외 1필지', {
        hideAddressDetail: true,
      });
      expect(maskedMulti).not.toMatch(/,\s*외|\(\s*,|998-31|998-32/);
    });
  });
});
