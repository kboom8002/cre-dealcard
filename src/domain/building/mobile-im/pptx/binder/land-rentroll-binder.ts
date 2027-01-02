/**
 * 건물 사진·토지 콜아웃·지적도(B9) 및 중개인 제공 정보·토지·렌트롤(B10) 바인더
 * W4: prepareDeck 에서 원문 그대로 이동(로직 변경 없음). 호출 순서는 pptx-renderer.ts 의 prepareDeck 이 보장한다.
 */
import { resolveDataProvenance, SYNTHETIC_PHOTO_CAPTION, SYNTHETIC_LAND_SOURCE_LABEL } from './data-provenance';
import { applyBrokerLocation, applyBrokerRentRollPlan, buildBrokerExtrasDataMap, extractBrokerImages, readBrokerExtras } from '../broker-extras-slides';
import { buildYieldSetFromBody } from '../../yield-set';
import { resolveAreaInputUnit } from '../../rentroll-meta';
import { buildRentrollFactsNote } from './rentroll-check-facts';
import { resolveCanonicalImMgmtFeeManwon } from '../../canonical-im-render-model';
import { summarizeLeaseOccupancy, isNonLeasableLeaseRow, resolveLeaseOccupancy } from '../../lease-vacancy';
import type { QuickGenerateRentRollRow } from '@/lib/im-lite/quick-generate/card4-and-markdown-builder';
type RentRollTableRow = ReadonlyArray<string | number | boolean | null | undefined>;
import { sqmToPyeong } from '@/lib/utils/area-conversion';
import { normalizeAreaRowsPrecision } from './area-precision';
import { resolveDisplayAreas, isRegisterTrustworthy } from './display-areas';
import { buildBasicLandSlideData } from '../archetypes/a27-land-use-plan';
import { sortRentRollTopDown } from '../archetypes/a24-rentroll-stacking';
import type { DeckSequenceInput } from '../deck-sequencer';
import type { DeckBuildContext } from './deck-build-context';

/** B9 건물 외관 사진·토지 콜아웃·지적도 이미지 (cadastralImg 반환) */
export function bindBuildingPhotoLandCalloutCadastral(
  ctx: DeckBuildContext,
  exteriorPhoto: { url: string } | null | undefined,
  realPhotos: Array<{ url: string }>,
): any {
  const { input, layoutCtx, isBasicPreset, enrichment, dataMap } = ctx;
  // 건물 개요 슬라이드에 외관 사진 우선 사용 (비사진 그래픽 제외 폴백용 후보 목록 포함)
  // 사진 0장일 때는 위성/지적 위치도를 자동 대체 이미지로 삽입
  if (dataMap['building']) {
    const isV25BldgPhoto = layoutCtx.isV25;
    const isSyntheticBldgPhoto = resolveDataProvenance(enrichment, input.doc.body).isSyntheticBuildingOverview;
    (dataMap['building'] as any).isV25 = isV25BldgPhoto;
    if (exteriorPhoto) {
      dataMap['building'].photoUrl = exteriorPhoto.url;
      dataMap['building'].candidatePhotoUrls = realPhotos.map(p => p.url);
      if (
        isV25BldgPhoto &&
        isSyntheticBldgPhoto &&
        String(exteriorPhoto.url || '').startsWith('data:image/png;base64,') &&
        !dataMap['building'].photoCaption
      ) {
        dataMap['building'].photoCaption = SYNTHETIC_PHOTO_CAPTION;
      }
    } else if (isBasicPreset) {
      // 0-사진 매물(개발형 등): 표지·04면 지적도와의 3회 동일 도면 반복을 피하기 위해 위치도를 1순위로 사용하고 내부 시스템 문구를 제거한다.
      const locMapUrl =
        input.doc.body?.mapImageUrl
        || dataMap['location']?.left?.mapImageUrl
        || dataMap['location']?.mapImageUrl
        || null;
      const cadFallbackRaw =
        enrichment?.cadastralMapImage
        || input.doc.body?.cadastralImage
        || dataMap['land']?.cadastralImage
        || null;
      const cadFallbackUrl =
        typeof cadFallbackRaw === 'object' && cadFallbackRaw !== null
          ? (cadFallbackRaw as any).base64 ?? null
          : cadFallbackRaw;
      const bldgCoords =
        dataMap['location']?.coordinates
        || enrichment?.coordinates
        || input.doc.body?.coordinates
        || (Number.isFinite(Number(input.building?.lat)) && Number.isFinite(Number(input.building?.lng)) && Number(input.building?.lat) > 0
          ? { lat: Number(input.building?.lat), lng: Number(input.building?.lng) }
          : null);
      if (locMapUrl) {
        dataMap['building'].photoUrl = locMapUrl;
        dataMap['building'].allowMapFallbackPhoto = true;
        dataMap['building'].photoCaption = '대상지 위치 및 주변 도로 현황';
      } else if (bldgCoords) {
        (dataMap['building'] as any).fallbackLocationCoords = bldgCoords;
        (dataMap['building'] as any).fallbackLocationAddress =
          dataMap['location']?.address || input.doc.body?.ssot_summary?.address || input.building?.address || '서울';
        (dataMap['building'] as any).fallbackCadastralUrl = cadFallbackUrl;
        dataMap['building'].allowMapFallbackPhoto = true;
        dataMap['building'].photoCaption = '대상지 위치 및 주변 도로 현황';
      } else if (cadFallbackUrl) {
        dataMap['building'].photoUrl = cadFallbackUrl;
        dataMap['building'].allowMapFallbackPhoto = true;
        dataMap['building'].photoCaption = '대상 필지 지적 및 주변 도로 현황';
      }
    }
  }

  // Phase 4: SSoT 기반 토지 콜아웃 보강 — V-World 데이터 없이도 실데이터 표시
  if (dataMap['land'] && !dataMap['land'].right?.callouts?.length) {
    const ssot = input.doc.body?.ssot_summary ?? {};
    const bldg = input.building ?? {};
    dataMap['land'].ssot_summary = ssot;
    dataMap['land'].building = bldg;
  }

  // D45 M-6: 객체(CadastralMapResult) 유입 시 .base64 추출 방어
  const cadastralImgRaw = enrichment?.cadastralMapImage
    ?? input.doc.body?.cadastralMapImage
    ?? input.doc.body?.cadastralImage
    ?? input.doc.body?.enrichment?.cadastralMapImage;
  const cadastralImg = typeof cadastralImgRaw === 'object' && cadastralImgRaw !== null
    ? (cadastralImgRaw as any).base64 ?? null
    : cadastralImgRaw;
  
  if (cadastralImg) {
    if (dataMap['cadastralMap']) {
      dataMap['cadastralMap'].cadastralImage = cadastralImg;
      dataMap['cadastralMap'].mapImageUrl = cadastralImg;
    }
  }
  return cadastralImg;
}

/** B10 중개인 제공 정보·토지·렌트롤 바인딩 (Basic 전용) */
export function bindBrokerExtrasLandAndRentRoll(
  ctx: DeckBuildContext,
  cadastralImg: any,
  sequenceInput: DeckSequenceInput,
): void {
  const { input, posture, layoutCtx, isBasicPreset, enrichment, dataMap, warnings } = ctx;
  // ── D4/D8/R6: 중개인 제공 정보 + 토지이용계획확인원 양식 바인딩 (Basic IM 전용) ──
  if (isBasicPreset) {
    const brokerExtras = readBrokerExtras(input.doc.body);
    const brokerImages = extractBrokerImages(input.doc.body);
    const brokerMap = buildBrokerExtrasDataMap(input.doc.body, { ssot: input.doc.body?.ssot_summary ?? null, body: input.doc.body ?? null });
    for (const [k, v] of Object.entries(brokerMap)) dataMap[k] = v as any;
    const autoLocCallout = (dataMap['location']?.right as any)?._hasAutoLocationSummary
      ? dataMap['location']?.right?.callout
      : undefined;
    applyBrokerLocation(dataMap['location'], brokerExtras, brokerImages);
    if (autoLocCallout && dataMap['location']?.right) {
      dataMap['location'].right.callout = autoLocCallout;
    }
    applyBrokerRentRollPlan(dataMap['rentRoll'], brokerExtras);
    if (dataMap['rentRoll'] && Array.isArray((dataMap['rentRoll'] as any).brokerPostAcquisitionPlan) && (dataMap['rentRoll'] as any).brokerPostAcquisitionPlan.length > 0) {
      const rrYieldSet = buildYieldSetFromBody(input.doc.body as Record<string, any>);
      if (rrYieldSet.stabilized && rrYieldSet.stabilized.value > 0 && rrYieldSet.stabilized.kind !== 'reserve_excluded') {
        const asIsVal = rrYieldSet.grossYieldNetOfDeposit ?? 0;
        const stabVal = rrYieldSet.stabilized.value;
        const delta = stabVal - asIsVal;
        const deltaTag = asIsVal > 0 && delta > 0 ? ` (현행 ${asIsVal.toFixed(2)}% 대비 +${delta.toFixed(2)}%p)` : '';
        (dataMap['rentRoll'] as any).brokerPostAcquisitionTitle =
          `매입 후 전략 — 전환 시 안정화 기대수익률 ${stabVal.toFixed(2)}%${deltaTag} · 중개인입력`;
      }
    }
  if (isBasicPreset) {
      dataMap['land'] = buildBasicLandSlideData({
        existingLandData: dataMap['land'],
        enrichment,
        ssot: input.doc.body?.ssot_summary ?? {},
        building: input.building ?? {},
        body: input.doc.body ?? {},
        cadastralImg,
      }) as any;
      const isV25Land = layoutCtx.isV25;
      (dataMap['land'] as any).isV25 = isV25Land;
      const isSyntheticLand = resolveDataProvenance(enrichment, input.doc.body).isSyntheticLandSource;
      const hasVerifiedLandLedger = Boolean(
        (enrichment?.landUsePlan && !enrichment.landUsePlan._isFallback) ||
          enrichment?.hasCadastralMap ||
          input.doc.body?.ssot_summary?.building_register_source === 'public_api',
      );
      (dataMap['land'] as any).hasVerifiedLandLedger = hasVerifiedLandLedger;
      if (isV25Land && isSyntheticLand && !enrichment?.hasCadastralMap) {
        (dataMap['land'] as any).source = SYNTHETIC_LAND_SOURCE_LABEL;
      } else if (!hasVerifiedLandLedger) {
        (dataMap['land'] as any).source = '출처: 중개사 제공 · 공적장부 확인 전';
      }
    }
    // 면적 행 표기 정밀도 통일: 평→㎡ 환산 잔여 소수(3,842.644㎡)는 소수 1자리로 (표시 전용, 값 불변)
    normalizeAreaRowsPrecision(dataMap, {
      totArea: Number(enrichment?.buildingRegister?.totalArea ?? enrichment?.buildingRegister?.totArea) || null,
      platArea: Number(enrichment?.buildingRegister?.platArea) || null,
      archArea: Number(enrichment?.buildingRegister?.archArea) || null,
      gfaAuthoritative: isRegisterTrustworthy(enrichment?.buildingRegister),
    });
    // 면적 단일 해석기 경고(중개인 연면적 ≠ 대장) — 중개인 검토용
    {
      const ssotA = input.doc.body?.ssot_summary ?? {};
      const areaRes = resolveDisplayAreas({
        brokerLandSqm: Number(ssotA.land_area_sqm) || null,
        brokerGfaSqm: Number(ssotA.total_gross_area_sqm) || null,
        register: enrichment?.buildingRegister ?? null,
      });
      for (const w of areaRes.warnings) warnings.push(`[AREA-RECONCILE] ${w}`);
    }
    // 렌트롤 자동 합계 행 정밀도 정합(A24): 반올림된 행 합(1,441.2)이 대장 연면적(1,441.15)과 반올림 오차 이내면 대장값 표기
    const regTotArea = Number(enrichment?.buildingRegister?.totalArea ?? enrichment?.buildingRegister?.totArea);
    if (dataMap['rentRoll'] && Number.isFinite(regTotArea) && regTotArea > 0) {
      (dataMap['rentRoll'] as any).registerTotalAreaSqm = regTotArea;
    }
    // R8: 건축물대장 층별개요 용도 카테고리 전달
    if (dataMap['rentRoll']) {
      if (Array.isArray(enrichment?.buildingRegister?.floors)) {
        (dataMap['rentRoll'] as any).buildingRegisterFloors = enrichment.buildingRegister.floors;
      }
      if (enrichment?.buildingRegister?.mainPurpose) {
        (dataMap['rentRoll'] as any).mainPurpose = enrichment.buildingRegister.mainPurpose;
      }
    }
    // 합계 행 'N개 호실' — 비임대 공용·설비 행(기계실·주차장 등)은 호실 수에서 제외 (점유 SSOT 와 동일 모집단)
    if (dataMap['rentRoll'] && Array.isArray(input.doc.body?.floor_leases)) {
      const nonLeasable = (input.doc.body.floor_leases as QuickGenerateRentRollRow[]).filter(r => r && isNonLeasableLeaseRow(r)).length;
      if (nonLeasable > 0) (dataMap['rentRoll'] as any).nonLeasableRowCount = nonLeasable;
    }
    // v1.5 §9.1 — 면적 표기 단위(G9)와 계산된 사실 각주(V06·V07~V09). 값이 없으면 키 자체를 달지 않는다
    if (dataMap['rentRoll']) {
      const rrData = dataMap['rentRoll'] as any;
      const isV25Rr = layoutCtx.isV25;
      rrData.isV25 = isV25Rr;
      const gfaForRr = Number(
        input.doc.body?.ssot_summary?.total_gross_area_sqm ||
          regTotArea ||
          input.doc.body?.heroCard?.totalGrossAreaSqm ||
          input.building?.total_area_sqm ||
          0,
      );
      if (isV25Rr && Number.isFinite(gfaForRr) && gfaForRr > 0) rrData.grossFloorAreaSqm = gfaForRr;
      if (!rrData.areaInputUnit) rrData.areaInputUnit = resolveAreaInputUnit(input.doc.body?.rent_roll_meta);
      const factsNote = buildRentrollFactsNote(input.doc.body?.rentroll_checks);
      if (factsNote) rrData.rentrollFactsNote = factsNote;
      if (Array.isArray(input.doc.body?.floor_leases)) {
        const expCounts = new Map<string, number>();
        const kstNowMs = Date.now() + 9 * 3600_000;
        const kstTodayStr = new Date(kstNowMs).toISOString().slice(0, 10);
        const kstPlus30Str = new Date(kstNowMs + 30 * 86_400_000).toISOString().slice(0, 10);
        let expiredCnt = 0;
        let soonCnt = 0;
        let mergedChildCnt = 0;
        let totalActiveLeasableCnt = 0;
        let hasParkLevelRemark = false;
        for (const fl of input.doc.body.floor_leases as QuickGenerateRentRollRow[]) {
          if (!fl) continue;
          const stExplicit = String(fl.status ?? '').trim().toLowerCase();
          if (stExplicit === 'unconfirmed' || stExplicit === 'vacant' || (!stExplicit && fl.is_vacant) || isNonLeasableLeaseRow(fl)) continue;
          totalActiveLeasableCnt += 1;
          const stRaw = String(fl.status ?? fl.lease_state ?? '').trim().toLowerCase();
          const joinedMeta = `${fl.tenant_name ?? fl.tenant ?? ''} ${fl.lease_state ?? ''} ${fl.note ?? fl.remark ?? ''}`;
          if (/공원\s*기준/.test(joinedMeta)) hasParkLevelRemark = true;
          const isMergedChild =
            stRaw === 'merged_contract' ||
            stRaw === '통합계약' ||
            Boolean(fl.parent_contract_id || fl.parentContractId) ||
            /통합\s*포함|금액\s*합산|에\s*합산|〃/.test(joinedMeta);
          if (isMergedChild) {
            mergedChildCnt += 1;
            continue;
          }
          const rawExp = String(fl.expiryDate ?? fl.expiry_date ?? fl.contract_end ?? fl.lease_end ?? '').trim();
          const mFull = rawExp.match(/^(20\d{2})[.\-/](\d{2})[.\-/](\d{2})/);
          if (mFull) {
            const ymd = `${mFull[1]}-${mFull[2]}-${mFull[3]}`;
            if (ymd < kstTodayStr) {
              expiredCnt += 1;
            } else if (ymd <= kstPlus30Str) {
              soonCnt += 1;
            } else {
              const bucket = `${mFull[1]}.${mFull[2]}`;
              expCounts.set(bucket, (expCounts.get(bucket) ?? 0) + 1);
            }
          } else {
            const mYr = rawExp.match(/^(20\d{2})/);
            if (mYr) expCounts.set(`${mYr[1]}년`, (expCounts.get(`${mYr[1]}년`) ?? 0) + 1);
          }
        }
        const distParts: string[] = [];
        if (expiredCnt > 0) distParts.push(`만기 경과 ${expiredCnt}건`);
        if (soonCnt > 0) distParts.push(`30일 내 만기 ${soonCnt}건`);
        for (const [label, cnt] of Array.from(expCounts.entries()).sort((a, b) => a[0].localeCompare(b[0]))) {
          distParts.push(label.endsWith('년') ? `${label} ${cnt}건` : `${label} 만기 ${cnt}건`);
        }
        if (distParts.length > 0) {
          const distSummary = distParts.join(' · ');
          const contractCnt = Math.max(1, totalActiveLeasableCnt - mergedChildCnt);
          const mergedSuffix =
            mergedChildCnt > 0 ? ` (${totalActiveLeasableCnt}개 호실 · ${contractCnt}계약)` : '';
          rrData.expiryDistributionNote = `만기 분포: ${distSummary}${mergedSuffix}`;
          rrData.rentrollFactsNote = rrData.rentrollFactsNote
            ? `${rrData.rentrollFactsNote} · 만기 분포: ${distSummary}${mergedSuffix}`
            : `만기 분포: ${distSummary}${mergedSuffix}`;
        }
        if (hasParkLevelRemark) {
          const parkNote = '※ 공원기준: 경사지 단차에 따른 공원 출입 레벨 기준 층수(공부상 층수와 상이)';
          rrData.rentrollFactsNote = rrData.rentrollFactsNote
            ? `${rrData.rentrollFactsNote} · ${parkNote}`
            : parkNote;
        }
      }
      // Claude T2-04 (R9): Surface building-level management fee on PPTX & PDF Slide 6 when per-floor mgmt is unsplit
      const canonicalMgmtManwon = resolveCanonicalImMgmtFeeManwon(input.doc as Record<string, any>);
      const hasPerFloorMgmt = Array.isArray(input.doc.body?.floor_leases) &&
        (input.doc.body.floor_leases as Array<Record<string, unknown>>).some((r) => {
          const m = Number(r?.mgmt_fee_manwon ?? r?.mgmtFeeManwon ?? r?.maintenance_fee_manwon ?? r?.maintenanceManwon ?? 0);
          return Number.isFinite(m) && m > 0;
        });
      if (canonicalMgmtManwon > 0 && !hasPerFloorMgmt) {
        const mgmtNote = `관리비 월 ${Number(canonicalMgmtManwon.toFixed(1)).toLocaleString('ko-KR')}만 원 별도 (월세·수익률 미포함)`;
        rrData.rentrollFactsNote = rrData.rentrollFactsNote
          ? `${rrData.rentrollFactsNote} · ${mgmtNote}`
          : mgmtNote;
      }
      if (isV25Rr && !rrData.summaryUnitCountLabel && Array.isArray(input.doc.body?.floor_leases)) {
        const leasableRowsForLabel = (input.doc.body.floor_leases as QuickGenerateRentRollRow[]).filter(
          (r) => r && !isNonLeasableLeaseRow(r),
        );
        const leasedCountLabel = leasableRowsForLabel.filter(
          (r) => resolveLeaseOccupancy(r) === '임대중',
        ).length;
        const vacantRowsForLabel = leasableRowsForLabel.filter(
          (r) => resolveLeaseOccupancy(r) === '공실',
        );
        const ownerCountLabel = leasableRowsForLabel.filter(
          (r) => resolveLeaseOccupancy(r) === '자가사용',
        ).length;
        const hasGroupedVacantLabel = vacantRowsForLabel.some((r) =>
          /\d+\s*~\s*\d+\s*층/.test(String(r?.floor ?? '')),
        );
        if (hasGroupedVacantLabel && vacantRowsForLabel.length > 0) {
          if (leasedCountLabel > 0) {
            rrData.summaryUnitCountLabel = `계약 ${leasedCountLabel}개 호실 · 공실 ${vacantRowsForLabel.length}구간`;
          } else if (ownerCountLabel === 0) {
            rrData.summaryUnitCountLabel = `전 층 공실 (${vacantRowsForLabel.length}개 구간)`;
          }
        }
      }
      if (isBasicPreset && input.doc.body?.show_stacking_plan !== true) {
        rrData.hideStackingPlan = true;
      }
      if (Array.isArray(input.doc.body?.floor_leases) && input.doc.body.floor_leases.length > 0) {
        const leaseHighlights: Array<{ title: string; body: string }> = [];
        const rfItems = (input.doc.body.floor_leases as QuickGenerateRentRollRow[]).filter(
          (fl) => fl && Number(fl.rent_free_months ?? fl.rentFreeMonths ?? 0) > 0,
        );
        if (rfItems.length > 0) {
          const rfSummary = rfItems
            .slice(0, 4)
            .map((fl) => {
              const flLbl = String(fl.unit_label || fl.floor || '').replace(/^(\d+)F$/i, '$1층').trim() || '해당 층';
              const mos = Math.round(Number(fl.rent_free_months ?? fl.rentFreeMonths ?? 1));
              const rentMan = Number(fl.rent_manwon ?? fl.monthly_rent_manwon ?? fl.monthlyRentManwon ?? 0);
              const noteStr = String(fl.note ?? fl.memo ?? '');
              const explicitRec = String((fl as { rentFreeRecurrence?: string; rent_free_recurrence?: string }).rentFreeRecurrence ?? (fl as { rent_free_recurrence?: string }).rent_free_recurrence ?? '').trim();
              const endM = noteStr.match(
                /(?:\(\s*)?(?:올해\s*)?((?:(?:20)?\d{2}\s*[년.]\s*)?\d{1,2}월\s*(?:말|초|중순|\d{1,2}일)?\s*까지|(?:20)?\d{2}[-.]\d{1,2}[-.]\d{1,2}\s*(?:까지|종료)?)(?:\s*·\s*[^)]*)?(?:\s*\))?/,
              );
              const isOneTime =
                explicitRec === 'first_year' ||
                explicitRec === 'one_time' ||
                Boolean(endM) ||
                /최초|첫해|입주\s*첫해|일회성|1회성|1회/.test(noteStr);
              const isAnnual =
                !isOneTime &&
                (explicitRec === 'annual' || /매년|(?:^|[\s(·,/])연\s*\d/.test(noteStr));
              const endTxt = endM?.[1] ? `(${endM[1].replace(/\s+/g, ' ').trim()})` : '';
              const periodLabel = isAnnual
                ? `${flLbl} 연 ${mos}개월 렌트프리`
                : isOneTime
                  ? `${flLbl} ${endTxt ? `1회 ${mos}개월${endTxt}` : `첫해 ${mos}개월`} 렌트프리`
                  : `${flLbl} ${mos}개월 렌트프리`;
              return rentMan > 0
                ? `${periodLabel} (${isOneTime ? '첫해 일회성 ' : isAnnual ? '연 ' : ''}${(rentMan * mos).toLocaleString('ko-KR')}만 원 차감 반영)`
                : `${periodLabel} 약정 반영`;
            })
            .join(' · ');
          leaseHighlights.push({
            title: '무상임대(렌트프리) 조건 확인',
            body: `${rfSummary} — 실수령 현금흐름 산정 시 약정 기간을 함께 대조합니다.`,
          });
        }
        const jeonseItems = (input.doc.body.floor_leases as QuickGenerateRentRollRow[]).filter(
          (fl) => fl && (fl.status === 'jeonse' || fl.lease_state === '전세'),
        );
        if (jeonseItems.length > 0) {
          const jSummary = jeonseItems
            .slice(0, 2)
            .map((fl) => {
              const flLbl = String(fl.unit_label || fl.floor || '').replace(/^(\d+)F$/i, '$1층').trim() || '전세 호실';
              const depMan = Number(fl.deposit_manwon ?? fl.depositManwon ?? 0);
              const depTxt =
                depMan >= 10_000
                  ? `${Math.floor(depMan / 10_000).toLocaleString('ko-KR')}억${depMan % 10_000 > 0 ? ` ${(depMan % 10_000).toLocaleString('ko-KR')}만` : ''} 원`
                  : depMan > 0
                    ? `${depMan.toLocaleString('ko-KR')}만 원`
                    : '';
              return `${flLbl}${depTxt ? ` 전세보증금 ${depTxt}` : ' 전세 계약'}`;
            })
            .join(' · ');
          leaseHighlights.push({
            title: '전세 호실 만기 및 전환 검토',
            body: `${jSummary} — 만기 재계약 시 보증금 반환 규모와 월세 전환 조건을 협의할 수 있습니다.`,
          });
        }
        if (leaseHighlights.length > 0) {
          rrData.leaseConditionCards = leaseHighlights;
        }
      }
      if (posture === 'owner_occupied' && Array.isArray(input.doc.body?.floor_leases)) {
        const ownerOcc = summarizeLeaseOccupancy((input.doc.body.floor_leases as QuickGenerateRentRollRow[]).filter(Boolean));
        if (ownerOcc.leased === 0 && ownerOcc.vacant === 0) {
          rrData.kicker = 'OCCUPANCY & HANDOVER';
          rrData.title = '층별 점유 및 인도 현황';
          rrData.overrideHeaderTitle = true;
          rrData.isOwnerOccupiedOnly = true;
          rrData.summaryUnitCountLabel = '전 층 매도인 자가사용 (인도 협의)';
          const ooPark = Number(input.building?.parking_spaces ?? input.doc.body?.ssot_summary?.parking_spaces ?? input.doc.body?.ssot_summary?.parking_total ?? input.doc.body?.ssot_summary?.parking_count ?? 0);
          const ooElev = Number(input.building?.elevators ?? input.doc.body?.ssot_summary?.elevators ?? input.building?.elevator_count ?? input.doc.body?.ssot_summary?.elevator_count ?? 0);
          const ooParts = [
            ooPark > 0 ? `총 ${ooPark}대 주차` : '',
            ooElev > 0 ? `승강기 ${ooElev}대` : '승강기 대수 및 자주식·기계식 입출고 동선 현장 확인',
          ].filter(Boolean);
          if (ooParts.length > 0) rrData.ownerSpecSummary = ooParts.join(' · ');
        }
      }
    }

    // 기대수익률 임대차 현황 별도 슬라이드(6-2p) 바인딩 (단일 면적 단위 변환 준수, Rule 74)
    if (sequenceInput.hasExpectedRentRoll && Array.isArray(input.doc.body?.expected_rent_roll)) {
      const expRaw = input.doc.body.expected_rent_roll as QuickGenerateRentRollRow[];
      const rawExpMeta = (input.doc.body?.expected_rent_roll_meta ?? input.doc.body?.rent_roll_meta) as any;
      const expAreaUnit: 'sqm' | 'pyeong' =
        (dataMap['rentRoll'] as any)?.areaInputUnit === 'pyeong' ||
        resolveAreaInputUnit(rawExpMeta) === 'pyeong' ||
        rawExpMeta?.areaInputUnit === 'pyeong'
          ? 'pyeong'
          : 'sqm';
      const baselineRows = Array.isArray((dataMap['rentRoll'] as any)?.fullTableRowsForStacking)
        ? ((dataMap['rentRoll'] as any).fullTableRowsForStacking as RentRollTableRow[])
        : Array.isArray((dataMap['rentRoll'] as any)?.tableRows)
          ? ((dataMap['rentRoll'] as any).tableRows as RentRollTableRow[])
          : [];
      const hasPositiveArea = (v: unknown) => {
        const n = Number(String(v ?? '').replace(/,/g, ''));
        return Number.isFinite(n) && n > 0;
      };
      const formatSqmInTargetUnit = (rawSqm: unknown, alreadyConvertedFallback: unknown): string => {
        if (hasPositiveArea(rawSqm)) {
          const sqmVal = Number(String(rawSqm).replace(/,/g, ''));
          const valInUnit = expAreaUnit === 'pyeong' ? sqmToPyeong(sqmVal) : sqmVal;
          return valInUnit.toLocaleString('en-US', {
            minimumFractionDigits: 2,
            maximumFractionDigits: 2,
          });
        }
        if (hasPositiveArea(alreadyConvertedFallback)) {
          const n = Number(String(alreadyConvertedFallback).replace(/,/g, ''));
          return n.toLocaleString('en-US', {
            minimumFractionDigits: 2,
            maximumFractionDigits: 2,
          });
        }
        return '-';
      };
      const expRows = sortRentRollTopDown(
        expRaw.map((r: any, idx: number) => {
          if (Array.isArray(r)) return r;
          const rawFloor = String(r.floor ?? '-').trim();
          const rowUnitLabel = String(r.unitLabel ?? r.unit_label ?? r.unit ?? '').trim();
          const rowTenant = String(r.tenantName ?? r.tenant_name ?? r.tenant ?? '').trim();
          const floorHeadToken = rawFloor.split(/\s+/)[0] || rawFloor;
          const matchedBase =
            baselineRows.find((br) => {
              if (!Array.isArray(br)) return false;
              const bFloor = String(br[0] ?? '').trim();
              return (
                (bFloor === rawFloor || bFloor.startsWith(`${floorHeadToken} `)) &&
                (!rowTenant || String(br[1] ?? '').trim() === rowTenant)
              );
            }) ||
            baselineRows.find((br) => {
              if (!Array.isArray(br)) return false;
              const bFloor = String(br[0] ?? '').trim();
              return bFloor === rawFloor || bFloor.startsWith(`${floorHeadToken} `);
            }) ||
            (expRaw.length === baselineRows.length ? baselineRows[idx] : undefined);
          const displayFloor =
            rowUnitLabel && !rawFloor.includes(rowUnitLabel)
              ? `${rawFloor} ${rowUnitLabel}`.trim()
              : matchedBase?.[0] &&
                  String(matchedBase[0]).startsWith(`${rawFloor} `) &&
                  !rawFloor.includes('호')
                ? String(matchedBase[0])
                : rawFloor;
          const rawLeaseSqm = r.leasableAreaSqm ?? r.areaSqm ?? r.area_sqm ?? r.area_m2 ?? '';
          const rawExclSqm = r.exclusiveAreaSqm ?? r.exclusive_area_sqm ?? '';
          const dep = Number(r.depositManwon ?? r.deposit_manwon ?? 0) || 0;
          const rent = Number(r.monthlyRentManwon ?? r.rent_manwon ?? r.monthlyRent ?? 0) || 0;
          const mgmt = Number(r.managementFeeManwon ?? r.mgmt_fee_manwon ?? 0) || 0;
          const totalM = mgmt > 0 ? rent + mgmt : rent;
          const tenantStr = String(r.tenantName ?? r.tenant_name ?? r.tenant ?? '공실 임대 예정').trim();
          let sectorStr = String(r.sector ?? r.use ?? r.purpose ?? '-').trim();
          if (tenantStr && sectorStr.startsWith(`${tenantStr} / `)) {
            sectorStr = sectorStr.slice(tenantStr.length + 3).trim() || '-';
          }
          return [
            displayFloor,
            tenantStr,
            sectorStr,
            formatSqmInTargetUnit(rawLeaseSqm, matchedBase?.[3]),
            formatSqmInTargetUnit(rawExclSqm, matchedBase?.[4]),
            dep > 0 ? dep.toLocaleString('en-US') : '-',
            rent > 0 ? rent.toLocaleString('en-US') : '-',
            mgmt > 0 ? mgmt.toLocaleString('en-US') : '-',
            totalM > 0 ? totalM.toLocaleString('en-US') : '-',
            String(r.expiryDate ?? r.expiry_date ?? '-'),
          ];
        }),
      );
      const unitColSuffix = expAreaUnit === 'pyeong' ? '평' : '㎡';
      const defaultHead = [
        '층',
        '임차인',
        '용도',
        `임대면적(${unitColSuffix})`,
        `전용면적(${unitColSuffix})`,
        '보증금(만원)',
        '월임대료(만원)',
        '관리비(만원)',
        '월합계(만원)',
        '만기일',
      ];
      const resolvedExpHead = (dataMap['rentRoll'] as any)?.tableHead ?? defaultHead;
      dataMap['expectedRentRoll'] = {
        kicker: 'Expected Rent Roll',
        title: '기대수익률 임대차 현황',
        content: '',
        metrics: {},
        tableHead: resolvedExpHead,
        tableRows: expRows,
        baselineRows,
        tables: [{ headers: resolvedExpHead, rows: expRows }],
        hideStackingPlan: true,
        areaInputUnit: expAreaUnit,
        commonNote: '현행 대비 전환·개선 가정에 따라 변경된 셀은 이탤릭·음영으로 표시됩니다. (공실 해소·리모델링 등)',
      };
    }
  }
}
