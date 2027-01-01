/**
 * 입지(location)·통근(commute) 섹션 데이터 바인더 (V-World/공공 API 직접 바인딩 포함)
 * W4: prepareDeck 에서 원문 그대로 이동(로직 변경 없음). 호출 순서는 pptx-renderer.ts 의 prepareDeck 이 보장한다.
 */
import { readBrokerExtras } from '../broker-extras-slides';
import { collectBrokerMentionTexts } from '../utils/broker-mention-texts';
import { buildBasicLocationRightData } from '../location-facts-builder';
import { parseStationName, formatStationLabel } from './station-name';
import type { DeckBuildContext } from './deck-build-context';
import { createModuleLogger } from '@/lib/logger';

const log = createModuleLogger('pptx-renderer');

/** B8 입지·통근 슬라이드 데이터 (외부 데이터 직접 바인딩 → location → commute) */
export async function bindLocationSections(
  ctx: DeckBuildContext,
): Promise<void> {
  const { input, posture, enrichment, dualAddrForDeck, dataMap, warnings } = ctx;
  // ── 2-1. V-World / 공공 API 구조화 데이터 직접 바인딩 ──
  if (Object.keys(enrichment).length > 0) {
    const { bindFromExternalData } = await import('../data-binder');
    bindFromExternalData(enrichment, dataMap, input.doc.body);
  }

  if (!dataMap['location']) {
    const locAddress = input.doc.body?.ssot_summary?.address ?? input.doc.body?.resolved_address ?? input.doc.body?.address ?? '';
    const locRoad = input.doc.body?.ssot_summary?.road_condition ?? '';
    const locArea = input.building?.area_signal ?? input.doc.body?.ssot_summary?.area_signal ?? '';

    // G-04: locationPoi가 있으면 구체적 역명+도보시간 사용, 없으면 ssot/일반 폴백
    const poiData = enrichment?.locationPoi;
    let locTransit: string;
    if (poiData?.nearestStation?.name && !poiData._isFallback) {
      const parsedSt = parseStationName(poiData.nearestStation.name); const sName = formatStationLabel(parsedSt.name, parsedSt.lines);
      const wMin = poiData.nearestStation.walkMinutes ?? Math.max(1, Math.round((poiData.nearestStation.distanceM ?? 400) / 80));
      const dM = poiData.nearestStation.distanceM;
      locTransit = `${sName} 도보 ${wMin}분` + (dM ? ` (약 ${dM}m)` : '');
    } else {
      const locWalk = input.doc.body?.ssot_summary?.station_walk_min;
      locTransit = locWalk ? `지하철역 도보 ${locWalk}분 역세권` : '확인 전 · 현장 실사 시 확인';
    }

    const locRows: [string, string][] = [
      ['소재지', locAddress || '본건 소재지'],
      ['접면도로', locRoad],
      ['대중교통', locTransit],
      ['권역특성', `${locArea ? locArea + ' 주요 상업·업무 권역' : '본건 소재지 주변'}`],
    ];

    // G-04: 주요 랜드마크(역 제외) 행 추가
    if (poiData?.keySpots && !poiData._isFallback) {
      const landmarks = poiData.keySpots
        .filter((s: any) => s.category !== 'subway' && s.name && s.distanceM)
        .slice(0, 2);
      for (const lm of landmarks) {
        const lmWalk = Math.max(1, Math.round(lm.distanceM / 80));
        const catLabels: Record<string, string> = { hospital: '의료시설', university: '교육시설', shopping: '상업시설', landmark: '주요시설' };
        locRows.push([catLabels[lm.category] || '주요시설', `${lm.name} 도보 ${lmWalk}분 (약 ${lm.distanceM}m)`]);
      }
    }

    dataMap['location'] = {
      title: '입지 분석',
      kicker: 'Location',
      content: '',
      tables: [],
      metrics: {},
      left: {
        sub: locArea,
        source: '© 카카오맵 · 국토교통부 공간정보',
      },
      right: {
        sub: '광역 교통망 및 접근성',
        rows: locRows.slice(0, 6),
      },
    };
  }

  if (dataMap['location']) {
    const resolvedLocCoords =
      input.doc.body?.coordinates ??
      input.doc.body?.ssot_summary?.coordinates ??
      (input.building?.lat && input.building?.lng
        ? { lat: Number(input.building.lat), lng: Number(input.building.lng) }
        : null);
    dataMap['location'].coordinates = resolvedLocCoords;
    dataMap['location'].mapImageUrl = input.doc.body?.mapImageUrl ?? null;
    dataMap['location'].address = input.doc.body?.ssot_summary?.address ?? input.doc.body?.resolved_address ?? input.doc.body?.address;
    dataMap['location'].areaSignal = input.building?.area_signal ?? input.doc.body?.ssot_summary?.area_signal ?? input.doc.body?.areaSignal;
    // POI 주요 스폿 (역, 상권 랜드마크) — 지도 마커 오버레이용
    const externalPoi = enrichment?.locationPoi ?? input.doc.body?.external_data?.locationPoi ?? input.doc.body?.enrichment?.locationPoi;
    dataMap['location'].poiSpots = externalPoi?.keySpots ?? input.doc.body?.poiSpots ?? [];
    // 입지 POI 정밀 선별(location-poi-selector)용: 실조회 후보 풀 + 포스처/자산유형
    dataMap['location'].poiCandidates = externalPoi?.candidateSpots ?? null;
    // 랜드마크 풀(렌더 경로 전용): enrichment 가 이미 풀을 갖고 있으면 재사용, 없으면 해석(캐시/픽스처/라이브). 실패 시 레거시 후보로 폴백.
    try {
      const locCoords = input.doc.body?.coordinates ?? input.doc.body?.ssot_summary?.coordinates;
      let lmPool = (enrichment as any)?.landmarkPool ?? null;
      if (!lmPool && locCoords?.lat && locCoords?.lng) {
        const { resolveLandmarkPool } = await import('@/lib/external/landmark-pool');
        lmPool = await resolveLandmarkPool(
          { lat: Number(locCoords.lat), lng: Number(locCoords.lng) },
          {
            posture,
            assetType: input.building?.asset_type ?? input.doc.body?.ssot_summary?.asset_type ?? null,
            fixture: input.landmarkPoolFixture ?? null,
          },
        );
      }
      if (lmPool?.candidates?.length) {
        dataMap['location'].poiCandidates = lmPool.candidates;
      }
    } catch (err) {
      log.warn('[pptx-renderer] landmark pool skipped (graceful)', err);
    }
    dataMap['location'].posture = posture;
    dataMap['location'].assetType = input.building?.asset_type ?? input.doc.body?.ssot_summary?.asset_type ?? null;
    // 중개인 실입력 원문(메모·입지 설명·소재지)에 언급된 대형 기관은 지도에서 누락하지 않는다 (렌더 전용 — LLM 프롬프트 무관)
    dataMap['location'].mentionTexts = collectBrokerMentionTexts(input.building, input.doc.body);

    // R5: 우측 입지 조건 구조화 행 및 입지 요약 콜아웃 자동 합성 (상투문 '주요 상업·업무 권역' 금지, 다중 호선 병합)
    const ssot = input.doc.body?.ssot_summary ?? {};
    const locAddress = dualAddrForDeck.singleLine || (input.doc.body?.ssot_summary?.address ?? input.doc.body?.resolved_address ?? input.doc.body?.address ?? '');
    const locationSectionMarkdown = Array.isArray(input.doc.sections)
      ? input.doc.sections
          .filter((s: any) => s?.section_type === 'location' || /입지/.test(String(s?.title ?? '')))
          .map((s: any) => String(s?.markdown ?? ''))
          .join('\n')
      : '';
    const heroPointsText = Array.isArray((input.doc.body as any)?.heroCard?.investmentPoints)
      ? ((input.doc.body as any).heroCard.investmentPoints as unknown[]).map((p) => String(p ?? '')).join(' ')
      : '';
    const fallbackTransportHint = [
      String(dataMap['location']?.content ?? ''),
      locationSectionMarkdown,
      heroPointsText,
    ]
      .filter(Boolean)
      .join('\n');

    const locRight = buildBasicLocationRightData({
      ssot,
      building: input.building ?? {},
      externalPoi,
      landmarkPool: enrichment?.landmarkPool ?? (dataMap['location'].poiCandidates ? { candidates: dataMap['location'].poiCandidates } : null),
      landUsePlan: enrichment?.landUsePlan,
      buildingRegister: enrichment?.buildingRegister,
      locationFacts: enrichment?.locationFacts,
      landPriceHistory:
        (enrichment as any)?.landPriceHistory ??
        (input.doc.body as any)?.enrichment?.landPriceHistory ??
        null,
      apartmentHouseholds:
        (enrichment as any)?.apartmentHouseholds ??
        (input.doc.body as any)?.enrichment?.apartmentHouseholds ??
        null,
      brokerExtras: readBrokerExtras(input.doc.body),
      twoLineAddress: dualAddrForDeck.singleLine || locAddress,
      ...(fallbackTransportHint ? { fallbackTransportText: fallbackTransportHint } : {}),
    });
    for (const w of locRight.warnings) warnings.push(w);

    if (!dataMap['location'].right) dataMap['location'].right = { sub: locRight.sub };
    dataMap['location'].right.locationGrades = locRight.locationGrades;
    if (locRight.rows.length >= 2) {
      dataMap['location'].right.sub = locRight.sub;
      dataMap['location'].right.rows = locRight.rows.slice(0, 6);
      if (dataMap['location'].left && /중개인\s*입력/.test(String(dataMap['location'].left.sub ?? ''))) {
        dataMap['location'].left.sub = locRight.sub;
      }
    } else {
      const locRows: Array<[string, string]> = [];
      if (locAddress) locRows.push(['소재지', locAddress]);
      const nearestSt = externalPoi?.nearestStation;
      if (nearestSt?.name) {
        locRows.push(['대중교통', `${nearestSt.name} 도보 ${nearestSt.walkMinutes ?? Math.round((nearestSt.distanceM ?? 400) / 80)}분 (약 ${nearestSt.distanceM ?? ''}m)`]);
      } else if (ssot.station_walk_min) {
        locRows.push(['대중교통', `지하철역 도보 ${ssot.station_walk_min}분 역세권`]);
      } else {
        locRows.push(['대중교통', '확인 전 · 현장 실사 시 확인']);
      }
      const road = ssot.road_condition ?? input.building?.road_condition;
      if (road) locRows.push(['도로·접근성', String(road)]);
      dataMap['location'].right.rows = locRows.slice(0, 6);
    }

    if (locRight.callout) {
      dataMap['location'].right.callout = locRight.callout;
      (dataMap['location'].right as any)._hasAutoLocationSummary = true;
    }
  }

  if (dataMap['commute']) {
    dataMap['commute'].coordinates = dataMap['location']?.coordinates ?? input.doc.body?.coordinates ?? null;
    dataMap['commute'].mapImageUrl = dataMap['location']?.mapImageUrl ?? input.doc.body?.mapImageUrl ?? null;
    dataMap['commute'].address = dataMap['location']?.address ?? input.doc.body?.resolved_address ?? input.doc.body?.address;
    dataMap['commute'].areaSignal = dataMap['location']?.areaSignal;
  }
}
