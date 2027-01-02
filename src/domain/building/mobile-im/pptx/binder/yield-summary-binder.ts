/**
 * 수익률(yieldFormula)·요약(summary) 섹션 데이터 바인더
 * W4: prepareDeck 에서 원문 그대로 이동(로직 변경 없음). 호출 순서는 pptx-renderer.ts 의 prepareDeck 이 보장한다.
 */
import { buildYieldSetFromBody, computeRentFreeEffectiveYield } from '../../yield-set';
import { summarizeLeaseOccupancy } from '../../lease-vacancy';
import { summarizeParcels } from '../../parcel-input';
import { resolveDisplayAreas } from './display-areas';
import { getRegionalLandPriceRateSeries } from '@/lib/external/rone-api';
import { resolveDataProvenance } from './data-provenance';
import { buildSummaryHighlights, extractSummaryFacts, isBoilerplateHighlight } from '../summary-highlights';
import { buildSummaryComplementaryLedgerRows } from '../builders/summary-ledger-builder';
import { buildSummaryAutoMetrics } from '../builders/summary-metrics-builder';
import { summarizeRentRollContracts } from '@/lib/rent-roll/summarize-contracts';
import type { DeckBuildContext } from './deck-build-context';
import type { QuickGenerateRentRollRow } from '@/lib/im-lite/quick-generate/card4-and-markdown-builder';

/** B13 수익률 산식 슬라이드 데이터 (Basic 전용) */
export function bindYieldFormulaSection(
  ctx: DeckBuildContext,
): void {
  const { input, theme, layoutCtx, enrichment, dualAddrForDeck, dataMap } = ctx;
  // Basic IM 전용: 투자수익률 산식 슬라이드 데이터 바인딩 (basic-im-guide.md §3.3)
  if (theme.presetId === 'credeal_basic') {
    // --- SSoT 우선 참조 (Phase 2-c) ---
    const fin = input.doc.body?.financials as Record<string, any> | undefined;
    const hasSsotYield = fin?.grossYieldOnEquity != null && Number.isFinite(fin.grossYieldOnEquity);

    // D10: 단일 YieldSet — 요약 슬라이드(heroCard.capRateBase)와 같은 body.financials / ssot / floor_leases 원천에서 읽는다.
    const yieldSet = buildYieldSetFromBody(input.doc.body as Record<string, any>);
    const ssot = input.doc.body?.ssot_summary ?? {};
    const askManwon = Number(ssot.asking_price_manwon ?? input.doc.body?.asking_price_manwon ?? 0);
    const rawDepositKrw =
      yieldSet.assumptions.depositKrw > 0
        ? yieldSet.assumptions.depositKrw
        : Number(ssot.total_deposit_manwon ?? ssot.deposit_total_manwon ?? 0) * 10_000;
    const rawMonthlyRentKrw = Number(
      ssot.monthly_rent_total_krw ??
        (ssot.monthly_rent_total_manwon != null ? Number(ssot.monthly_rent_total_manwon) * 10_000 : 0),
    );
    const effectiveAnnualRentKrw =
      yieldSet.annualRentKrw > 0
        ? yieldSet.annualRentKrw
        : (hasSsotYield && fin?.annualRentBil)
          ? fin.annualRentBil * 1_0000_0000
          : rawMonthlyRentKrw * 12;
    const leasesForYield = ((input.doc.body?.floor_leases || []) as QuickGenerateRentRollRow[]).filter(Boolean);
    const rentSummaryForYield = leasesForYield.length > 0 ? summarizeRentRollContracts(leasesForYield) : null;
    const hasUnconfirmedRent = Boolean(rentSummaryForYield && rentSummaryForYield.missingRentContractCount > 0);
    const missingRentCount = rentSummaryForYield?.missingRentContractCount ?? 0;
    const confirmedRentCount = rentSummaryForYield?.confirmedRentContractCount ?? 0;
    const confirmedAnnualRentKrw =
      rentSummaryForYield && rentSummaryForYield.confirmedRentContractCount > 0
        ? rentSummaryForYield.totalMonthlyRentManwon * 10_000 * 12
        : 0;
    const occForYield = leasesForYield.length > 0 ? summarizeLeaseOccupancy(leasesForYield) : null;
    let vacPct = Number(ssot.vacancy_pct ?? 0);
    if (vacPct === 0 && occForYield && occForYield.vacant > 0 && occForYield.vacancyPct != null) {
      vacPct = occForYield.vacancyPct;
    }
    const askKrw = askManwon * 10000;
    const denominator = askKrw - rawDepositKrw;
    const rawCapRateAsIs = (denominator > 0 && Number.isFinite(denominator) && Number.isFinite(effectiveAnnualRentKrw))
      ? (effectiveAnnualRentKrw / denominator * 100)
      : 0;
    const fallbackCapRateAsIs = Number.isFinite(rawCapRateAsIs) && rawCapRateAsIs > 0 ? rawCapRateAsIs : 0;

    const capRateAsIs = yieldSet.grossYieldNetOfDeposit ?? (hasSsotYield ? fin!.grossYieldOnEquity : fallbackCapRateAsIs);
    const capRateStabilized = yieldSet.stabilized?.value;
    const rfSummaryForYield = computeRentFreeEffectiveYield({
      floorLeases: leasesForYield,
      askingPriceKrw: askKrw,
      depositKrw: rawDepositKrw,
      nominalAnnualRentKrw: effectiveAnnualRentKrw,
    });
    const rentFreeEffectiveYieldPct =
      rfSummaryForYield.hasRentFree &&
      rfSummaryForYield.effectiveYieldNetOfDeposit !== null &&
      capRateAsIs > 0 &&
      Math.abs(rfSummaryForYield.effectiveYieldNetOfDeposit - capRateAsIs) >= 0.01
        ? rfSummaryForYield.effectiveYieldNetOfDeposit
        : undefined;

    const todayKst = new Date(Date.now() + 9 * 3600_000).toISOString().slice(0, 10);
    const expiredLeaseCount = leasesForYield.filter((fl: any) => {
      if (!fl || fl.is_vacant) return false;
      const st = String(fl.status ?? fl.lease_state ?? '').trim().toLowerCase();
      if (st === 'merged_contract' || st === '통합계약' || fl.parent_contract_id || fl.parentContractId) return false;
      const expRaw = String(fl.expiryDate ?? fl.expiry_date ?? fl.contract_end ?? fl.lease_end ?? '').trim();
      const m = expRaw.match(/^(\d{4})[./-](\d{2})[./-](\d{2})/);
      if (!m) return false;
      return `${m[1]}-${m[2]}-${m[3]}` < todayKst;
    }).length;

    dataMap['yieldFormula'] = {
      title: '투자수익률 분석',
      kicker: 'Yield',
      content: '',
      tables: [],
      metrics: {},
      annualRent: effectiveAnnualRentKrw,
      totalDeposit: rawDepositKrw,
      askingPrice: askKrw,
      vacancyPct: vacPct,
      leasedUnitCount: occForYield?.leased ?? (effectiveAnnualRentKrw > 0 ? 1 : 0),
      vacantUnitCount: occForYield?.vacant ?? 0,
      hasUnconfirmedRent,
      missingRentCount,
      confirmedRentCount,
      confirmedAnnualRentKrw,
      expiredLeaseCount,
      capRateAsIs,
      capRateStabilized,
      ...(rentFreeEffectiveYieldPct !== undefined
        ? {
            rentFreeEffectiveYieldPct,
            rentFreeYieldLabel: rfSummaryForYield.yieldRowLabel,
            rentFreeIsOneTime: rfSummaryForYield.isOneTimeOrFirstYear,
            ...(rfSummaryForYield.hasMixedRecurrence &&
            rfSummaryForYield.steadyStateYieldNetOfDeposit != null
              ? {
                  rentFreeSteadyStateYieldPct: rfSummaryForYield.steadyStateYieldNetOfDeposit,
                  rentFreeHasMixedRecurrence: true,
                }
              : {}),
            ...(rfSummaryForYield.endDateLabel ? { rentFreeEndDateLabel: rfSummaryForYield.endDateLabel } : {}),
          }
        : {}),
      ...(rentSummaryForYield && (rentSummaryForYield.unconfirmedUnitCount > 0 || (occForYield?.vacant ?? 0) > 0)
        ? {
            yieldDenominatorNote: (() => {
              const parts: string[] = [];
              if (rentSummaryForYield.unconfirmedUnitCount > 0) {
                parts.push(
                  `확인 ${rentSummaryForYield.confirmedUnitCount}/${rentSummaryForYield.totalUnitCount}호실 기준(미확인 ${rentSummaryForYield.unconfirmedUnitCount}호실 제외)`,
                );
              }
              if ((occForYield?.vacant ?? 0) > 0) {
                parts.push(`공실 ${occForYield!.vacant}호실 예상 임대료 제외`);
              }
              return parts.join(' · ');
            })(),
          }
        : {}),
      isV25: layoutCtx.isV25,
      isSyntheticSample: resolveDataProvenance(enrichment, input.doc.body).isSyntheticLandPrice,
      // D10: 목표임대료 계산이 실제로 뒷받침할 때만 캡션 존재 (공실충당 기준(참고)에는 캡션 없음)
      stabilizedAssumption: yieldSet.stabilized?.caption ?? undefined,
      yieldSet,
      // Phase C가 추가하는 중개인 입력(없을 수 있음) — 토지 평당가 서술에만 사용, 수익률 비교 근거로는 쓰지 않는다
      marketComps: Array.isArray((input.doc.body as any)?.broker_extras?.market_comps)
        ? (input.doc.body as any).broker_extras.market_comps
        : undefined,
      // Phase 2: 공시지가 10년 추이 (수익률 슬라이드 고도화)
      ...(() => {
        // 다필지: 대표 필지 단가 × 전체 면적 은 토지 비중을 왜곡하므로 기준을 명시/보정한다.
        const baseLph = enrichment?.landPriceHistory ?? input.doc.body?.enrichment?.landPriceHistory ?? null;
        const ps = summarizeParcels(input.doc.body?.parcels);
        const totalLand = Number(ssot.land_area_sqm ?? 0);
        if (!ps.isMulti || !baseLph) return { landPriceHistory: baseLph, landAreaSqm: totalLand };
        if (ps.weightedOfficialPricePerM2) {
          return {
            landPriceHistory: { ...baseLph, latestPricePerSqm: ps.weightedOfficialPricePerM2 },
            landAreaSqm: totalLand,
            landPriceBasis: 'weighted',
          };
        }
        // 전 필지 단가 미입력: 단가는 대표 필지 기준으로 표기하고, 전체 면적과 곱하는 토지 비중은 산출하지 않는다.
        return { landPriceHistory: baseLph, landAreaSqm: 0, landPriceBasis: 'representative' };
      })(),
      officialLandPricePerSqm:
        Number(
          enrichment?.landPrice?.officialPricePerM2 ||
            enrichment?.landUsePlan?.pblntfPclnd ||
            ssot.official_land_price_per_sqm ||
            (input.doc.body as any)?.official_land_price_per_sqm ||
            0,
        ) || undefined,
      grossFloorAreaSqm: resolveDisplayAreas({
        brokerLandSqm: Number(ssot.land_area_sqm) || null,
        brokerGfaSqm: Number(ssot.total_gross_area_sqm || input.building?.total_area_sqm) || null,
        register: enrichment?.buildingRegister ?? null,
      }).gfaSqm,
      areaSignal: input.building?.area_signal ?? ssot.area_signal ?? '',
      pnu: String(ssot.pnu ?? input.doc.body?.pnu ?? input.building?.pnu ?? ''),
      address: String(dualAddrForDeck.singleLine || ssot.address || input.building?.address || ''),
      regionalLandPriceRates: enrichment?.regionalLandPriceRates
        ?? input.doc.body?.enrichment?.regionalLandPriceRates
        ?? getRegionalLandPriceRateSeries({
          pnu: String(ssot.pnu ?? input.doc.body?.pnu ?? input.building?.pnu ?? ''),
          address: String(dualAddrForDeck.singleLine || ssot.address || input.building?.address || ''),
        }),
    };
  }
}

/** B14 요약 슬라이드 데이터 (heroCard·하이라이트·자동 지표·보완 원장) */
export function bindSummarySection(
  ctx: DeckBuildContext,
): void {
  const { input, theme, posture, isBasicPreset, enrichment, dataMap, warnings } = ctx;
  // heroCard 데이터를 summary에 매핑
  const heroCard = input.doc.body?.heroCard ?? {};
  if (!dataMap['summary']) {
    dataMap['summary'] = {
      title: '핵심 투자 지표',
      content: '',
      tables: [],
      metrics: [],
      leadSentence: heroCard.hookText ?? '',
      callouts: [],
    };
  }
  dataMap['summary'].heroCard = heroCard;
  dataMap['summary'].ssot_summary = input.doc.body?.ssot_summary;
  dataMap['summary'].enrichment = enrichment;
  dataMap['summary'].station_name = input.doc.body?.ssot_summary?.station_name ?? (enrichment?.locationPoi?.nearestStation?.name);
  dataMap['summary'].station_walk_min = input.doc.body?.ssot_summary?.station_walk_min ?? (enrichment?.locationPoi?.nearestStation?.walkMinutes);
  dataMap['summary'].asking_price_manwon = input.doc.body?.ssot_summary?.asking_price_manwon ?? input.doc.body?.asking_price_manwon;
  dataMap['summary'].askingPrice = dataMap['cover']?.askingPrice ?? dataMap['building']?.priceTable?.value;
  if ((dataMap['yieldFormula'] as any)?.rentFreeEffectiveYieldPct != null) {
    (dataMap['summary'] as any).rentFreeEffectiveYieldPct = (dataMap['yieldFormula'] as any).rentFreeEffectiveYieldPct;
    (dataMap['summary'] as any).rentFreeYieldLabel = (dataMap['yieldFormula'] as any).rentFreeYieldLabel;
    if ((dataMap['yieldFormula'] as any).rentFreeSteadyStateYieldPct != null) {
      (dataMap['summary'] as any).rentFreeSteadyStateYieldPct = (dataMap['yieldFormula'] as any).rentFreeSteadyStateYieldPct;
    }
  }
  const summaryZoningShares =
    enrichment?.landUsePlan?.zoningShares ??
    input.doc.body?.landUseConfirm?.zoningShares ??
    input.doc.body?.enrichment?.landUsePlan?.zoningShares;
  if (Array.isArray(summaryZoningShares) && summaryZoningShares.length >= 2) {
    (dataMap['summary'] as any).zoningShares = summaryZoningShares;
  }

  // 2026-10-05: Basic IM 요약 — 실데이터 기반 리드 문장 / 3대 투자 포인트 / 물건 개요 하이라이트
  //   - 템플릿 상투 문구(premium-template-engine 폴백) 대체, 리드 == 포인트01 중복 제거 (Rule 4)
  //   - 데이터가 없는 항목은 만들지 않음 (Rule 34) — 부족분만 템플릿이 아닌 기존 포인트로 보충
  if (theme.presetId === 'credeal_basic') {
    const summaryFacts = extractSummaryFacts({
      posture,
      body: input.doc.body ?? {},
      building: input.building ?? {},
      enrichment: enrichment ?? {}, core: (input as any).core ?? null, specRows: (dataMap['building']?.left?.rows ?? []) as Array<[string, string]>,
    });
    const priorPoints: string[] = [
      ...(Array.isArray(dataMap['summary'].keyPoints) ? dataMap['summary'].keyPoints : []),
      ...(Array.isArray(heroCard.keyPoints) ? heroCard.keyPoints : []),
    ].map((p: unknown) => String(p ?? ''));
    const hl = buildSummaryHighlights(summaryFacts, priorPoints);
    if (summaryFacts.lease?.reconcileWarning) warnings.push(`[LEASE-RECONCILE] ${summaryFacts.lease.reconcileWarning}`);
    if (Array.isArray(hl.warnings)) warnings.push(...hl.warnings);
    if (hl.points.length > 0) dataMap['summary'].keyPoints = hl.points;
    const rawCustomAxios = Array.isArray(input.doc.body?.axios_highlights) && input.doc.body.axios_highlights.length > 0
      ? input.doc.body.axios_highlights
      : Array.isArray(input.doc.body?.axiosHighlights)
        ? input.doc.body.axiosHighlights
        : [];
    const customAxiosPoints = rawCustomAxios
      .map((h: any) => {
        if (typeof h === 'string') return h.trim();
        const head = String(h?.headline || '').trim();
        const brief = String(h?.brief || '').trim();
        if (!head && !brief) return '';
        if (!head) return brief;
        return brief && !head.includes(brief) ? `${head} — ${brief}` : head;
      })
      .filter(Boolean);
    if (customAxiosPoints.length > 0) {
      dataMap['summary'].keyPoints = customAxiosPoints.slice(0, 3);
      (dataMap['summary'] as any).hasExplicitBrokerAxiosPoints = true;
    }
    if (hl.lead) dataMap['summary'].leadSentence = hl.lead;
    else if (isBoilerplateHighlight(String(dataMap['summary'].leadSentence ?? ''))) dataMap['summary'].leadSentence = '';
    if (hl.hasBrokerInput) dataMap['summary'].hasBrokerInput = true;
    if (!isBasicPreset && dataMap['building'] && hl.shortHighlights.length > 0) {
      dataMap['building'].assetHighlights = hl.shortHighlights;
    }
    if (isBasicPreset && dataMap['building']) {
      dataMap['building'].suppressAssetHighlight = true;
    }
  }

  if (posture === 'owner_occupied' && (!dataMap['summary'].keyPoints || dataMap['summary'].keyPoints.length === 0)) {
    const areaSig = input.building?.area_signal ?? input.doc.body?.ssot_summary?.area_signal ?? '도심 업무권역';
    dataMap['summary'].keyPoints = [
      `사옥 가치: ${areaSig} 내 독립 사옥 확보를 통한 중장기 자산 가치 확보`,
      '비용 절감: 임차료 지출을 법인 자산 축적으로 전환하는 재무 타당성 분석',
      '기업 브랜딩: 사옥 단독 명칭 표기(간판 설치권) 및 기업 대외 신인도 제고',
    ];
  }

  // I-03 fix + FIX-RC5: dataMap['summary'].metrics나 heroCard.stats가 비어 있을 때만 SSoT/body/building에서 자동 구성
  const existingMetrics = dataMap['summary']?.metrics;
  if ((!existingMetrics || existingMetrics.length === 0) && (!heroCard.stats || heroCard.stats.length === 0)) {
    const autoRes = buildSummaryAutoMetrics({
      posture,
      body: input.doc.body as Record<string, any> | undefined,
      building: input.building as Record<string, any> | undefined,
      enrichment,
      brokerCompsSummaryCards: (dataMap['brokerComps'] as any)?.summaryCards,
    });
    if (autoRes.metrics.length > 0) {
      dataMap['summary'].metrics = autoRes.metrics;
    }
    if (autoRes.hasBrokerInput && dataMap['summary']) {
      dataMap['summary'].hasBrokerInput = true;
    }
    if (autoRes.brokerProvenanceNote && dataMap['summary']) {
      dataMap['summary'].brokerProvenanceNote = autoRes.brokerProvenanceNote;
    }
  }

  // Claude T2-01 (R10 P0): Whenever confirmed monthly rent produces a positive net yield
  // (even on owner_occupied buildings that omit the standalone Yield slide), guarantee PPTX & PDF Slide 2
  // surface all 3 yield figures (contract / 1st-year RF / Year 2+ steady-state) in parity with Web IM.
  const yfCapAsIs = Number((dataMap['yieldFormula'] as any)?.capRateAsIs ?? 0);
  const yfAnnualRent = Number((dataMap['yieldFormula'] as any)?.annualRent ?? 0);
  if (yfCapAsIs > 0 && yfAnnualRent > 0 && dataMap['summary']) {
    const rawMetricsSource =
      Array.isArray(dataMap['summary'].metrics) && dataMap['summary'].metrics.length > 0
        ? dataMap['summary'].metrics
        : Array.isArray(heroCard.stats)
          ? [...heroCard.stats]
          : [];
    const curMetrics: Array<{ label: string; value: string; sub?: string }> = rawMetricsSource
      .filter((m): m is { label: string; value: string; sub?: string } => Boolean(m && typeof m === 'object'));
    const hasYieldCard = curMetrics.some((m) => /수익률|Cap/i.test(String(m?.label ?? '')));
    if (!hasYieldCard) {
      const rfEff = Number((dataMap['yieldFormula'] as any)?.rentFreeEffectiveYieldPct ?? 0);
      const rfLbl = String((dataMap['yieldFormula'] as any)?.rentFreeYieldLabel || '렌트프리 반영 시');
      const rfSteady = Number((dataMap['yieldFormula'] as any)?.rentFreeSteadyStateYieldPct ?? 0);
      const rfSub =
        rfEff > 0 && Math.abs(rfEff - yfCapAsIs) >= 0.01
          ? rfSteady > 0 && Math.abs(rfSteady - rfEff) >= 0.01
            ? `${rfLbl} ${rfEff.toFixed(2)}% · 2년차부터 ${rfSteady.toFixed(2)}%`
            : `${rfLbl} ${rfEff.toFixed(2)}% · 보증금 승계`
          : '운영비 차감 전 · 보증금 승계';
      const yieldCard = {
        label: '실투자 수익률',
        value: `${yfCapAsIs.toFixed(2)}%`,
        sub: rfSub,
      };
      // Place yield right after asking price so it is always visible in top KPI strip
      const nextMetrics = [...curMetrics];
      nextMetrics.splice(Math.min(1, nextMetrics.length), 0, yieldCard);
      dataMap['summary'].metrics = nextMetrics;
    }
  }

  // Deal Sheet Compact용 보완 검토 원장(상단 6대 KPI와 비중복 지표 구성)
  if (dataMap['summary']) {
    const compRows = buildSummaryComplementaryLedgerRows({
      posture,
      body: input.doc.body as Record<string, any> | undefined,
      building: input.building as Record<string, any> | undefined,
      brokerCompsSummaryCards: (dataMap['brokerComps'] as any)?.summaryCards,
    });
    if (compRows.length > 0) {
      dataMap['summary'].complementaryLedgerRows = compRows;
    }
  }
}
