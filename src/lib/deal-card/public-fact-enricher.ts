/**
 * @file src/lib/deal-card/public-fact-enricher.ts
 * @description 딜카드(DealCard) 전용 지번·도로명 기반 공공데이터(건축물대장·토지이용계획·개별공시지가·역세권 POI) 실시간 보강기.
 *
 * 핵심 불변식:
 * 1. 원문 지번·도로명·PNU·건물 고유명은 절대 공개 Card4 필드로 반환하지 않는다 (블라인드 원칙).
 * 2. V-World 토지특성(`limitsSource !== 'official'`)인 경우 법정 용적률 상한 대비 잔여 `%p`를 단정하지 않는다 (Rule 77).
 * 3. 주차 0대·승강기 0대·미확인 설비를 양호한 것처럼 포장하지 않으며, 실제 확인된 객관적 강점만 도출한다.
 * 4. 외부 API 장애·키 미설정·타임아웃 시 예외를 던지지 않고 graceful degradation(`matched: false`)으로 즉시 복귀한다.
 */
import { resolveAddress } from '@/lib/external/address-resolver';
import {
  fetchBuildingRecap,
  fetchBuildingRegister,
} from '@/lib/external/building-register-api';
import { fetchLandUsePlan } from '@/lib/external/land-use-api';
import { fetchLandPrice } from '@/lib/external/land-price-api';
import { fetchLocationPoi } from '@/lib/external/kakao-map-api';
import { m2ToPyeong } from '@/domain/building/im-core/facts/area';
import type { DealCardPointAxis } from './card4-schema';
import { repairDealCardLine } from './copy-limits';
import { extractAddressQueryFromMemo } from './memo-pairing';

export { extractAddressQueryFromMemo };

export interface DealCardEnrichedPublicFacts {
  /** 블라인드 안전 행정동/구 라벨 (예: "강남구 역삼동", 번지 제외) */
  regionDongLabel?: string;
  /** 주용도 요약 (예: "근린생활시설", "업무시설") */
  mainUseLabel?: string;
  /** 용도지역 (예: "제3종일반주거지역", "일반상업지역") */
  zoning?: string;
  /** Rule 77: 공식 토지이용계획원 확인 시에만 'official' */
  limitsSource?: 'official' | 'inferred_zoning';
  /** 대지면적(평, 소수점 1자리 반올림) */
  landPyeong?: number;
  /** 연면적(평, 소수점 1자리 반올림) */
  gfaPyeong?: number;
  /** 사용승인연도 (YYYY) */
  completionYear?: number;
  /** 승강기 총 대수 (1 이상일 때만 설정) */
  elevatorCount?: number;
  hasElevator?: boolean;
  /** 주차 총 대수 (1 이상일 때만 설정) */
  parkingCount?: number;
  parkingType?: '자주식' | '기계식';
  /** 최근접 지하철역 도보 시간(분) */
  subwayWalkMinutes?: number;
  /** 도보권(12분 이내) 이용 가능 지하철역/노선 수 */
  stationCountNearby?: number;
  /** 도로 접면 특성 (예: "대로변 코너", "양면 도로 접면", "광대로 접면") */
  roadContact?: string;
  /** 토지 형상 (예: "정방형", "장방형") */
  landShape?: string;
  /** 공시지가 합산액 / 매매희망가 비율 (%) */
  officialLandCoveragePct?: number;
  /** 토지 평당 공시지가 힌트 */
  officialLandPyeongManwon?: number;
  /** 위반건축물 여부 (내부 주의용 — 장점에는 절대 미사용) */
  hasViolation?: boolean;
}

export interface DealCardVerifiedStrengthCandidate {
  text: string;
  axis: DealCardPointAxis;
  source: '건축물대장' | '토지이용계획' | '개별공시지가' | '역세권POI';
}

export interface DealCardPublicEnrichmentResult {
  matched: boolean;
  /** 대장 면적이 메모와 일치하고 다필지/도로명 단독이 아닐 때만 true */
  ledgerTrusted: boolean;
  facts: DealCardEnrichedPublicFacts;
  verifiedCandidates: DealCardVerifiedStrengthCandidate[];
  sourceBadges: string[];
}

/**
 * 메모의 객관적 장점 단서가 부족하여 지번 입력을 통한 공공데이터 보강이 필요한지 판정한다.
 */
export function shouldPromptAddressEnrichment(params: {
  memoText?: string | null;
  privateAddressQuery?: string | null;
  verifiedFactCount: number;
}): boolean {
  if (params.privateAddressQuery?.trim()) return false;
  if (extractAddressQueryFromMemo(params.memoText)) return false;
  return params.verifiedFactCount < 2;
}

function extractSafeRegionDong(jibunAddress?: string | null): string | undefined {
  const raw = String(jibunAddress ?? '').trim();
  if (!raw) return undefined;
  const tokens = raw
    .replace(/^서울특별시\s+/, '')
    .replace(/^(?:부산|대구|인천|광주|대전|울산)광역시\s+/, '')
    .replace(/^경기도\s+/, '')
    .split(/\s+/)
    .filter(Boolean);

  const guIdx = tokens.findIndex((t) => /(?:구|군|시)$/.test(t));
  const dongIdx = tokens.findIndex((t) => /(?:동(?:\d+가)?|읍|면|\d+가)$/.test(t));
  if (guIdx >= 0 && dongIdx > guIdx) {
    return `${tokens[guIdx]} ${tokens[dongIdx]}`;
  }
  if (dongIdx >= 0) {
    return tokens[dongIdx];
  }
  if (guIdx >= 0) {
    return tokens[guIdx];
  }
  return undefined;
}

function mapRoadAccessToBrokerPhrase(roadAccess?: string | null): string | undefined {
  const r = String(roadAccess ?? '').trim();
  if (!r) return undefined;
  if (/광대(?:한면|소각|세각)/.test(r)) {
    return /각/.test(r) ? '대로변 코너 입지' : '대로변 접면';
  }
  if (/중로각지/.test(r)) return '중로 코너 가시성 우수';
  if (/중로한면/.test(r)) return '전면 중로 접면';
  if (/세로각지|소로각지/.test(r)) return '양면 도로 코너 입지';
  return undefined;
}

function normalizeMainUseForCard(rawPurpose?: string | null): string | undefined {
  const p = String(rawPurpose ?? '').trim();
  if (!p) return undefined;
  if (/근린생활/.test(p)) return '근린생활시설';
  if (/업무시설|오피스/.test(p)) return '업무시설';
  if (/판매시설/.test(p)) return '판매·상업시설';
  if (/숙박/.test(p)) return '숙박시설';
  if (/의료|병원/.test(p)) return '의료시설';
  if (/교육연구/.test(p)) return '교육연구시설';
  if (/창고|물류/.test(p)) return '창고·물류시설';
  return undefined;
}

function shortZoningName(zoning?: string | null): string | undefined {
  const z = String(zoning ?? '').trim();
  if (!z) return undefined;
  if (z.includes('중심상업')) return '중심상업지역';
  if (z.includes('일반상업')) return '일반상업지역';
  if (z.includes('근린상업')) return '근린상업지역';
  if (z.includes('준주거')) return '준주거지역';
  if (z.includes('제3종일반주거') || z.includes('3종일반주거')) return '3종일반주거';
  if (z.includes('제2종일반주거') || z.includes('2종일반주거')) return '2종일반주거';
  if (z.includes('준공업')) return '준공업지역';
  return z.replace(/지역$/, '');
}

async function withTimeout<T>(promise: Promise<T>, ms: number, fallback: T): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    return await Promise.race([
      promise,
      new Promise<T>((resolve) => {
        timer = setTimeout(() => resolve(fallback), ms);
      }),
    ]);
  } catch {
    return fallback;
  } finally {
    if (timer) clearTimeout(timer);
  }
}

/**
 * 지번 또는 도로명 문자열로 공공데이터 4종(건축물대장·토지특성·공시지가·역세권 POI)을 병렬 조회하여
 * 블라인드 안전 팩트 및 현장 중개 문체 강점 후보를 반환한다.
 */
export async function enrichDealCardPublicFacts(params: {
  addressQuery: string;
  askingPriceKrw?: number;
  hintUse?: string;
  timeoutMs?: number;
  /** 메모 대지면적(평) — 대장 면적과 ±35% 초과 괴리 시 대장 불신 처리 */
  memoLandPyeong?: number;
  /** 메모 연면적(평) — 대장 면적과 ±35% 초과 괴리 시 대장 불신 처리 */
  memoGfaPyeong?: number;
  /** 다필지("외 1필지" 등) 여부 — 단일 필지 대장으로 전체 건물을 단정하지 않음 */
  isMultiParcel?: boolean;
  /** 도로명 단독/번지 미확인 여부 */
  isRoadOnly?: boolean;
}): Promise<DealCardPublicEnrichmentResult> {
  const query = String(params.addressQuery ?? '').trim();
  if (!query || query.length < 4) {
    return { matched: false, ledgerTrusted: false, facts: {}, verifiedCandidates: [], sourceBadges: [] };
  }

  const totalBudgetMs = params.timeoutMs ?? 4500;
  const resolved = await withTimeout(resolveAddress(query), Math.min(2200, totalBudgetMs), null);
  if (!resolved) {
    return { matched: false, ledgerTrusted: false, facts: {}, verifiedCandidates: [], sourceBadges: [] };
  }

  const perApiTimeout = Math.max(1800, totalBudgetMs - 1200);
  const hasValidRegisterKeys =
    Boolean(resolved.sigunguCd && resolved.sigunguCd.length === 5) &&
    Boolean(resolved.bjdongCd && resolved.bjdongCd.length === 5) &&
    Boolean(resolved.bun);
  const hasValidPnu = Boolean(resolved.pnu && resolved.pnu.length === 19);
  const hasValidCoords =
    typeof resolved.lat === 'number' &&
    typeof resolved.lng === 'number' &&
    Number.isFinite(resolved.lat) &&
    Number.isFinite(resolved.lng);

  const [bldgReg, bldgRecap, landUse, landPrice, poiData] = await Promise.all([
    hasValidRegisterKeys
      ? withTimeout(
          fetchBuildingRegister(
            resolved.sigunguCd,
            resolved.bjdongCd,
            resolved.bun,
            resolved.ji,
            params.hintUse,
            resolved.platGbCd,
          ),
          perApiTimeout,
          null,
        )
      : Promise.resolve(null),
    hasValidRegisterKeys
      ? withTimeout(
          fetchBuildingRecap(resolved.sigunguCd, resolved.bjdongCd, resolved.bun, resolved.ji),
          perApiTimeout,
          null,
        )
      : Promise.resolve(null),
    hasValidPnu ? withTimeout(fetchLandUsePlan(resolved.pnu), perApiTimeout, null) : Promise.resolve(null),
    hasValidPnu ? withTimeout(fetchLandPrice(resolved.pnu), perApiTimeout, null) : Promise.resolve(null),
    hasValidCoords
      ? withTimeout(fetchLocationPoi(resolved.lat!, resolved.lng!), perApiTimeout, null)
      : Promise.resolve(null),
  ]);

  const facts: DealCardEnrichedPublicFacts = {};
  const verifiedCandidates: DealCardVerifiedStrengthCandidate[] = [];
  const badgeSet = new Set<string>();

  const safeDong = extractSafeRegionDong(resolved.jibunAddress || landUse?.jibunAddress);
  if (safeDong) {
    facts.regionDongLabel = safeDong;
  }

  // 1. 건축물대장 팩트 및 강점 도출
  if (bldgReg && !bldgReg._isFallback) {
    badgeSet.add('건축물대장');
    if (bldgReg.hasViolation) {
      facts.hasViolation = true;
    }
    const useLabel = normalizeMainUseForCard(bldgReg.mainPurpose);
    if (useLabel) facts.mainUseLabel = useLabel;

    const platSqm = bldgReg.platArea > 0 ? bldgReg.platArea : landUse?.landArea ?? 0;
    if (platSqm > 0) {
      facts.landPyeong = Math.round(m2ToPyeong(platSqm) * 10) / 10;
    }
    if (bldgReg.totalArea > 0) {
      facts.gfaPyeong = Math.round(m2ToPyeong(bldgReg.totalArea) * 10) / 10;
    }

    if (bldgReg.useAprDay && /^\d{4}/.test(bldgReg.useAprDay)) {
      const yr = parseInt(bldgReg.useAprDay.slice(0, 4), 10);
      const currentYear = new Date().getFullYear();
      if (yr >= 1960 && yr <= currentYear + 1) {
        facts.completionYear = yr;
        const age = currentYear - yr;
        const decadeLabel = `${Math.floor(yr / 10) * 10}년대`;
        if (age <= 5) {
          verifiedCandidates.push({
            text: `${decadeLabel} 준공 신축급 컨디션`,
            axis: 'building',
            source: '건축물대장',
          });
        } else if (age <= 10) {
          verifiedCandidates.push({
            text: `${decadeLabel} 준공 내외관 깔끔`,
            axis: 'building',
            source: '건축물대장',
          });
        }
      }
    }

    const totalElev =
      (bldgReg.elevatorCount ?? 0) ||
      (bldgRecap ? (bldgRecap.rideUseElvtCnt || 0) + (bldgRecap.emgenUseElvtCnt || 0) : 0);
    if (totalElev >= 1) {
      facts.elevatorCount = totalElev;
      facts.hasElevator = true;
      verifiedCandidates.push({
        text: totalElev >= 2 ? `승강기 ${totalElev}대·전 층 이동 편리` : '승강기 운행·전 층 이동 편리',
        axis: 'building',
        source: '건축물대장',
      });
    }

    const selfParking =
      (bldgReg.selfParkingCount ?? 0) ||
      (bldgRecap ? (bldgRecap.oudrAutoUtcnt || 0) + (bldgRecap.indrAutoUtcnt || 0) : 0);
    const mechParking =
      (bldgReg.mechanicalParkingCount ?? 0) ||
      (bldgRecap ? bldgRecap.indrMechUtcnt || 0 : 0);
    const totalParking = (bldgReg.parkingCount ?? 0) || selfParking + mechParking;
    if (totalParking >= 2) {
      facts.parkingCount = totalParking;
      if (selfParking > 0 && mechParking === 0) {
        facts.parkingType = '자주식';
      } else if (mechParking > 0 && selfParking === 0) {
        facts.parkingType = '기계식';
      }
      const parkingBandLabel =
        totalParking >= 20
          ? `${Math.floor(totalParking / 10) * 10}대 이상`
          : totalParking >= 10
            ? '10대 이상'
            : totalParking >= 5
              ? '5대 이상'
              : `${totalParking}대`;
      if (facts.parkingType === '자주식' && totalParking >= 3) {
        verifiedCandidates.push({
          text: `자주식 주차 ${parkingBandLabel} 확보`,
          axis: 'building',
          source: '건축물대장',
        });
      } else if (totalParking >= 4) {
        verifiedCandidates.push({
          text: `전용 주차 ${parkingBandLabel} 확보`,
          axis: 'building',
          source: '건축물대장',
        });
      }
    }
  }

  // 2. 토지이용계획·토지특성 (Rule 77 준수: 비공식 상한 %p 단정 금지)
  if (landUse && !landUse._isFallback) {
    badgeSet.add('토지이용계획');
    if (landUse.zoningDistrict) {
      facts.zoning = landUse.zoningDistrict;
      facts.limitsSource = landUse.limitsSource ?? 'inferred_zoning';
      const zShort = shortZoningName(landUse.zoningDistrict);
      if (
        zShort &&
        /(?:중심상업|일반상업|근린상업|준주거|준공업|3종일반주거)/.test(zShort)
      ) {
        verifiedCandidates.push({
          text: `${zShort} 토지 활용성 우수`,
          axis: 'value',
          source: '토지이용계획',
        });
      }
    }
    if (!facts.landPyeong && landUse.landArea && landUse.landArea > 0) {
      facts.landPyeong = Math.round(m2ToPyeong(landUse.landArea) * 10) / 10;
    }
    const roadPhrase = mapRoadAccessToBrokerPhrase(landUse.roadAccess);
    if (roadPhrase) {
      facts.roadContact = roadPhrase;
      verifiedCandidates.push({
        text: roadPhrase,
        axis: 'scarcity',
        source: '토지이용계획',
      });
    }
    if (landUse.landShape && /(?:정방형|가로장방|세로장방)/.test(landUse.landShape)) {
      facts.landShape = landUse.landShape;
      if (landUse.landShape.includes('정방형')) {
        verifiedCandidates.push({
          text: '정방형 반듯한 대지 형상',
          axis: 'scarcity',
          source: '토지이용계획',
        });
      }
    }
  }

  // 3. 개별공시지가 하방 지지력 검증
  const pricePerSqm =
    (landPrice && !landPrice._isFallback ? landPrice.pricePerSqm : 0) ||
    (landUse?.pblntfPclnd ?? 0);
  if (pricePerSqm > 0) {
    badgeSet.add('개별공시지가');
    facts.officialLandPyeongManwon = Math.round((pricePerSqm * 3.305785) / 10_000);
    const landSqm =
      (bldgReg && bldgReg.platArea > 0 ? bldgReg.platArea : 0) ||
      (landUse?.landArea ?? 0) ||
      (landPrice?.landArea ?? 0);
    if (landSqm > 0 && params.askingPriceKrw && params.askingPriceKrw > 0) {
      const totalOfficialKrw = pricePerSqm * landSqm;
      const coveragePct = Math.round((totalOfficialKrw / params.askingPriceKrw) * 100);
      if (coveragePct > 0 && coveragePct <= 200) {
        facts.officialLandCoveragePct = coveragePct;
        if (coveragePct >= 70) {
          verifiedCandidates.push({
            text: `공시지가 매매가 대비 ${coveragePct}% 탄탄`,
            axis: 'value',
            source: '개별공시지가',
          });
        } else if (coveragePct >= 55) {
          verifiedCandidates.push({
            text: '공시지가 기반 토지가치 탄탄',
            axis: 'value',
            source: '개별공시지가',
          });
        }
      }
    }
  }

  // 4. 역세권·상권 POI (블라인드 원칙: 역 고유명 대신 도보 분수/더블 역세권 표현 사용)
  if (poiData && !poiData._isFallback) {
    const walkMin = poiData.nearestStation?.walkMinutes ?? null;
    const subwaySpots = (poiData.candidateSpots ?? poiData.keySpots ?? []).filter(
      (s) => s.category === 'subway' && typeof s.distanceM === 'number' && s.distanceM <= 900,
    );
    const uniqueStationNames = new Set(
      subwaySpots.map((s) => s.name.replace(/\s*\d+호선.*$/, '').trim()).filter(Boolean),
    );
    if (uniqueStationNames.size > 0) {
      facts.stationCountNearby = uniqueStationNames.size;
    }
    if (typeof walkMin === 'number' && walkMin > 0 && walkMin <= 15) {
      badgeSet.add('역세권POI');
      facts.subwayWalkMinutes = walkMin;
      // POI 직선거리 보정 기반이므로 확정 도보분 단정 대신 보수적 '도보 약 N분권'으로 표기
      if (uniqueStationNames.size >= 2 && walkMin <= 8) {
        verifiedCandidates.push({
          text: `복수 역 도보 약 ${walkMin}분권 입지`,
          axis: 'location',
          source: '역세권POI',
        });
      } else if (walkMin <= 4) {
        verifiedCandidates.push({
          text: `지하철 도보 약 ${walkMin}분권 입지`,
          axis: 'location',
          source: '역세권POI',
        });
      } else if (walkMin <= 8) {
        verifiedCandidates.push({
          text: `지하철 도보 약 ${walkMin}분권 역세권`,
          axis: 'location',
          source: '역세권POI',
        });
      } else {
        verifiedCandidates.push({
          text: `지하철 도보 약 ${walkMin}분권 접근`,
          axis: 'location',
          source: '역세권POI',
        });
      }
    }
    if ((poiData.poiCounts?.cafe ?? 0) + (poiData.poiCounts?.restaurant ?? 0) >= 25) {
      badgeSet.add('역세권POI');
      verifiedCandidates.push({
        text: '유동인구 풍부한 핵심 상권',
        axis: 'location',
        source: '역세권POI',
      });
    }
  }

  // 메모 면적 대조 및 다필지/도로명 단독 가드: 불일치 시 건축물대장 물리 스펙·후보 격리
  const gfaMismatch =
    typeof params.memoGfaPyeong === 'number' &&
    params.memoGfaPyeong > 0 &&
    typeof facts.gfaPyeong === 'number' &&
    facts.gfaPyeong > 0 &&
    Math.abs(facts.gfaPyeong - params.memoGfaPyeong) / params.memoGfaPyeong > 0.35;
  const landMismatch =
    typeof params.memoLandPyeong === 'number' &&
    params.memoLandPyeong > 0 &&
    typeof facts.landPyeong === 'number' &&
    facts.landPyeong > 0 &&
    Math.abs(facts.landPyeong - params.memoLandPyeong) / params.memoLandPyeong > 0.35;
  const ledgerTrusted =
    !params.isMultiParcel && !params.isRoadOnly && !gfaMismatch && !landMismatch;

  if (!ledgerTrusted) {
    delete facts.mainUseLabel;
    delete facts.hasElevator;
    delete facts.elevatorCount;
    delete facts.parkingCount;
    delete facts.parkingType;
    delete facts.completionYear;
    badgeSet.delete('건축물대장');
  }

  // 모든 강점 후보를 22자 완결 체언형으로 정규화
  const normalizedCandidates: DealCardVerifiedStrengthCandidate[] = [];
  const seen = new Set<string>();
  for (const cand of verifiedCandidates) {
    if (!ledgerTrusted && cand.source === '건축물대장') continue;
    const cleaned = repairDealCardLine(cand.text);
    if (!cleaned) continue;
    const key = cleaned.replace(/\s+/g, '');
    if (seen.has(key)) continue;
    seen.add(key);
    normalizedCandidates.push({ ...cand, text: cleaned });
  }

  return {
    matched: badgeSet.size > 0 || Boolean(facts.regionDongLabel),
    ledgerTrusted,
    facts,
    verifiedCandidates: normalizedCandidates,
    sourceBadges: Array.from(badgeSet),
  };
}
