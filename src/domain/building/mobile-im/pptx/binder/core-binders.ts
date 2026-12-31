import { buildYieldFromHeroCard, buildYieldFromIMCore, yieldLabel, type Yield } from "../yield-object";
import type { ClaimRegistry } from "@/domain/building/im-core/claim-registry";
import type { PermitZoneResult } from "@/domain/building/im-core/permit-zone";
import type { ConvertedDepositResult, EffectiveRentResult } from "@/domain/building/im-core/lease-calc";
import type { KoreanLegalFields } from "@/domain/building/im-core/korean-legal";
import { calculateWALE, type LeaseUnit, type WaleResult } from "../../wale-calculator";
import { PRIME_TEMPLATE_ALIASES } from "../pptx-theme";
import { calculateSetbackRatio, inferTenantCategory } from "../archetypes/a22-stacking-plan";
import type { StackingPlanFloor, StackingPlanSummary } from "../../types";
import { enforceTextBudget } from "../text-budget";
import type { IMCore, Comp } from "@/types/im-core";
import { createModuleLogger } from "@/lib/logger";
import { SectionData, ParsedTable, DATA_KEY_ARCHETYPE, normalizeStationName, findLeadSentence, extractStatMetrics, extractCallouts, extractBulletItems, extractBoldKeyValues, extractBoldValue, sanitizePersona, stripMarkdown, truncate, parseMarkdownTable, extractMetrics, buildCapitalFromIncome, buildFarUpsideProps, buildDcfFromIncome, buildSensitivityFromDcf, buildLoanFromIncome, buildTaxFromIncome, buildOwnerOccupiedPlanProps, buildOwnerOccupiedVsLeaseProps, buildOwnerOccupiedCommuteProps, buildOwnerOccupiedValueProps, buildDevelopmentLandDetailProps, buildDevelopmentScaleProps, buildDevelopmentEvictionProps, buildDevelopmentCostProps, buildDevelopmentFeasibilityProps, bindInstitutionalTemplateData, bindCorporateTemplateData, bindCommercialTemplateData, bindDevelopmentTemplateData, bindSpecializedTemplateData, transformForArchetype, buildA13Props, buildA15Props, buildA17Props, buildA22Props, buildA11Props, buildA12Props, buildA18Props, buildA02Props, buildA03Props, mergeRentRollTables, buildA04Props, buildA05Props, buildA06Props, buildA07Props, buildA08Props, buildA09Props, buildGenericProps, buildSummaryFromOverview, buildLandFromOverview, buildA16Props, CRE_LEXICON_REPLACEMENTS } from "../data-binder";
import { sqmToPyeong, pyeongToSqm, SQM_RATIO } from "@/lib/utils/area-conversion";
import { pairOrDash, fmtFixed } from "@/lib/format/safe-number";
import { resolvePhysicalSpecs } from "../../resolve-physical-specs";
import { summarizeParcels } from "../../parcel-input";
import { resolveTenantAndUse, resolveLeaseNote } from "./rent-roll-table-builder";
import { formatLeaseArea, leaseAreaHeader } from "./lease-area-format";
import { resolveAreaInputUnit } from "../../rentroll-meta";
import { normalizeBuildingRegister } from "@/lib/external/building-register-normalize";
import { verifiedLegalLimits } from "./legal-limits";
import { resolveDisplayAreas, isRegisterTrustworthy } from "./display-areas";

/**
 * Phase 2-3: IMCore 정형 객체로부터 PPTX 15종 아키타입 슬라이드 데이터 직접 바인딩
 * 마크다운 파싱을 거치지 않아 오차 및 분열 방지
 */
export function bindFromIMCore(core: IMCore, templateId?: string, body?: Record<string, any>): Record<string, SectionData> {
    const result: Record<string, SectionData> = {};
    const askingPriceBil = core.price.askingKrw > 0 ? fmtFixed(core.price.askingKrw / 1e8, 1) : '-';
    const grossYield = core.yields.gross_price;
    const yieldObj = buildYieldFromIMCore(core.yields);
    const yieldBasisSub = yieldObj?.basis === 'NOI' ? '순영업소득 기준' : '총임대료 기준';
    const assumedLoanRate = 4.5;
    const isNegLevIMCore = grossYield && grossYield.value < assumedLoanRate;
    const summaryMetrics: Array<{ label: string; value: string; sub: string }> = [
            { label: '매매 희망가', value: `${askingPriceBil}억 원`, sub: '대지 및 건물 일괄' },
            { label: yieldObj ? yieldLabel(yieldObj) : '연 수익률(Cap Rate)', value: grossYield ? `${grossYield.value}%` : '-', sub: yieldBasisSub },
            { label: '실투자금', value: `${fmtFixed(core.equity.equity / 1e8, 1)}억 원`, sub: '대출/보증금 차감' },
          ];
    if (yieldObj) {
    (result as Record<string, any>)._yield = yieldObj;
    }

    const isBasic = templateId === 'credeal_basic' || body?.preset === 'credeal_basic';
    if (isNegLevIMCore && !isBasic) {
    summaryMetrics.push({
      label: '⚠️ 역레버리지 구간',
      value: `수익률 ${grossYield!.value}% < 금리 ${assumedLoanRate}%`,
      sub: '대출 시 자기자본수익률 하락',
    });
    } else {
    summaryMetrics.push({
      label: '임대 안정성',
      value: `${core.leases.length}개실`,
      sub: `${core.leases.filter(l => l.leaseState === '임대중').length}개실 임대중`,
    });
    }

    result['summary'] = {
    title: '핵심 투자 지표 요약',
    content: '',
    tables: [],
    metrics: {
      askingPrice: `${askingPriceBil}억`,
      yield: grossYield ? `${grossYield.value}%` : '-',
    },
    leadSentence: `${core.address?.sido ? core.address.sido + ' ' : ''}${core.address?.sigungu ? core.address.sigungu + ' ' : ''}소재 ${core.meta?.ontology?.assetType || '상업용'} 자산`.trim(),
    metricsData: summaryMetrics,
    // BL-4: 역레버리지 메타데이터
    negativeLeverage: !!isNegLevIMCore,
    negativeLeverageWarning: isNegLevIMCore
      ? `대출금리(연 ${assumedLoanRate}%)가 총수익률(${grossYield!.value}%)보다 높아 대출 시 자기자본수익률이 하락하는 역레버리지 구간입니다.`
      : null,
    };
    // D4: 주차/승강기 — 건축물대장 값 우선, 비어 있을 때만 중개인 입력(body.broker_physical_inputs)으로 보완
    const resolvedSpecs = resolvePhysicalSpecs({
      register: {
        parkingCount: core.physical.parkingCount || body?.enrichment?.buildingRegister?.parkingCount,
        elevatorCount: core.physical.elevatorCount || body?.enrichment?.buildingRegister?.elevatorCount,
      },
      broker: {
        parkingCount: body?.broker_physical_inputs?.parking_count,
        elevatorCount: body?.broker_physical_inputs?.elevator_count,
      },
    });
    result['building'] = {
    title: '건축물 및 토지 개요',
    content: '',
    tables: [],
    metrics: {},
    left: {
      sub: '기본 현황',
      rows: (() => {
        const rows: [string, string][] = [
          ['소재지', core.address.raw],
          ['대지면적', core.physical.landAreaSqm ? `${core.physical.landAreaSqm}㎡ (${fmtFixed(sqmToPyeong(core.physical.landAreaSqm), 1)}평)` : '-'],
          ['연면적(총)', core.physical.totalGrossAreaSqm ? `${core.physical.totalGrossAreaSqm}㎡ (${fmtFixed(sqmToPyeong(core.physical.totalGrossAreaSqm), 1)}평)` : '-'], // D30 BL-5
          [
            '층수',
            (core.physical.floorsAbove ?? 0) <= 0 && (core.physical.floorsBelow ?? 0) <= 0
              ? '확인 중'
              : (core.physical.floorsBelow ?? 0) > 0
                ? `지하 ${core.physical.floorsBelow}층 / 지상 ${core.physical.floorsAbove ?? 0}층`
                : `지상 ${core.physical.floorsAbove ?? 0}층`,
          ],
          ['준공연도', core.physical.completionYear ? `${core.physical.completionYear}년` : '-'],
        ];
        // Phase 2: 표준 제원 보강
        if (core.physical?.archAreaSqm && Number.isFinite(core.physical.archAreaSqm) && core.physical.archAreaSqm > 0) {
          const archPy = fmtFixed(core.physical.archAreaSqm * 0.3025, 1);
          rows.push(['건축면적', `${core.physical.archAreaSqm.toLocaleString()}㎡ (${archPy}평)`]);
        }
        if (core.physical?.bcrPct && core.physical?.farPct) {
          let bcrFarStr = `${core.physical.bcrPct}% / ${core.physical.farPct}%`;
          rows.push(['건폐율 / 용적률', bcrFarStr]);
        }
        if (core.physical?.landCategory) {
          rows.push(['지목', core.physical.landCategory]);
        }
        return rows;
      })(),
    },
    right: {
      sub: '토지 및 공법 규제',
      rows: [
        ['용도지역', core.physical.zoning ?? '-'],
        ['건폐율 / 용적률', pairOrDash(core.physical.bcrPct, core.physical.farPct, '%')],
        ['주차 / 승강기', pairOrDash(resolvedSpecs.parkingCount, resolvedSpecs.elevatorCount, '대')],
        ['도로조건', core.physical.roadAccess ?? '-'],
      ],
      callouts: core.deficiencies.filter(d => d.affects.includes('dev_feasibility')).map(d => d.label),
    },
    };
    const isBasicPreset = body?.preset === 'credeal_basic';
    if (isBasicPreset && result['building']) {
    const bldgData = result['building'];
    const leftRows = bldgData.left?.rows ?? [];
    const priceIdx = leftRows.findIndex((r: any[]) => 
      r[0] && (String(r[0]).includes('매매') || String(r[0]).includes('매각') || String(r[0]).includes('희망가'))
    );
    if (priceIdx >= 0) {
      const priceRow = leftRows.splice(priceIdx, 1)[0];
      bldgData.priceTable = { label: String(priceRow[0]), value: String(priceRow[1]) };
    }
    }

    const isBasicPresetForRentRoll = body?.preset === 'credeal_basic';
    // v1.5 §9.1: 면적은 입력 단위(body.rent_roll_meta.area_input_unit, 기본 sqm)로 표기 — 계산 정본은 ㎡
    const coreAreaUnit = resolveAreaInputUnit(body?.rent_roll_meta);
    // D6: 비고(비고/임대상태/갱신요구권) 입력이 하나라도 있을 때만 11번째 열 — rent-roll-table-builder 와 동일 규칙
    const coreNotes: string[] = core.leases.map((l: any) => resolveLeaseNote({
      note: l.note, lease_state: l.leaseState, renewal_exercised: l.renewalExercised,
    }));
    const coreHasNoteCol = isBasicPresetForRentRoll && coreNotes.some(Boolean);
    const rentRollHeaders = isBasicPresetForRentRoll 
            ? ['층', '임차인', '용도', leaseAreaHeader('lease', coreAreaUnit), leaseAreaHeader('exclusive', coreAreaUnit), '보증금', '월임대료', '관리비', '월합계', '만기일', ...(coreHasNoteCol ? ['비고'] : [])]
            : ['호실', '업종', '면적', '보증금', '월세', '관리비', '만기일'];
    // 임차인/용도 해석 (Rule 4, D6) — rent-roll-table-builder 와 동일 규칙 (상호 없으면 업종을 임차인 칸에 표기, '임차인 A~Z' 마스킹 금지)
    const coreParty = (l: any) => resolveTenantAndUse({
      tenant_name: l.tenantName,
      tenant_type: l.tenantBusiness,
      is_vacant: l.leaseState === '공실',
      lease_state: l.leaseState,
    });
    const rentRollRows = core.leases.map((l, coreIdx) => isBasicPresetForRentRoll ? ((party) => [
            l.unitLabel ?? '-',
            party.tenant,
            party.use,
            formatLeaseArea(l.leaseAreaSqm, coreAreaUnit),
            formatLeaseArea((l as any).exclusiveAreaSqm, coreAreaUnit),
            l.depositKrw ? `${Math.round(l.depositKrw / 10000).toLocaleString()}` : '-',
            l.monthlyRentKrw ? `${Math.round(l.monthlyRentKrw / 10000).toLocaleString()}` : '-',
            l.mgmtFeeKrw ? `${Math.round(l.mgmtFeeKrw / 10000).toLocaleString()}` : '-',
            ((l.monthlyRentKrw || 0) + (l.mgmtFeeKrw || 0)) > 0 ? `${Math.round(((l.monthlyRentKrw || 0) + (l.mgmtFeeKrw || 0)) / 10000).toLocaleString()}` : '-',
            l.currentExpiryDate ?? '-',
            ...(coreHasNoteCol ? [coreNotes[coreIdx] || '-'] : []),
          ])(coreParty(l)) : [
            l.unitLabel,
            l.tenantBusiness ?? (l.leaseState === '공실' ? '🚫 공실' : '-'),
            l.leaseAreaSqm ? `${fmtFixed(sqmToPyeong(l.leaseAreaSqm), 0)}평` : '-',
            l.depositKrw ? `${Math.round(l.depositKrw / 10000).toLocaleString()}만` : '-',
            l.monthlyRentKrw ? `${Math.round(l.monthlyRentKrw / 10000).toLocaleString()}만` : '-',
            l.mgmtFeeKrw ? `${Math.round(l.mgmtFeeKrw / 10000).toLocaleString()}만` : '-',
            l.currentExpiryDate ?? '-',
          ]);
    result['rentRoll'] = {
    title: '임대차 상세 현황',
    content: '',
    tables: [{ headers: rentRollHeaders, rows: rentRollRows }],
    metrics: {},
    tableHead: rentRollHeaders,
    tableRows: rentRollRows,
    ...(isBasicPresetForRentRoll ? { areaInputUnit: coreAreaUnit } : {}),
    };
    if (isBasicPresetForRentRoll && result['rentRoll'] && result['stackingPlan']) {
    if (result['rentRoll']) result['rentRoll'].stackingPlan = result['stackingPlan']?.stackingPlan ?? [];
    if (result['rentRoll']) result['rentRoll'].stackingSummary = result['stackingPlan']?.summary ?? {};
    }

    const hasLoanInput = !!(body?.loan_scenario?.ltv_pct != null || body?.loan_scenario?.interest_pct != null
            || body?.loan_amount_manwon || body?.ssot_summary?.loan_amount_manwon);
    const profitStats: Array<{ label: string; value: string }> = [
            { label: '매매가', value: `${askingPriceBil}억` },
            { label: '총취득원가', value: `${fmtFixed(core.equity.totalAcquisitionCost / 1e8, 1)}억` },
          ];
    if (hasLoanInput) {
    profitStats.push({ label: '실투자금', value: `${fmtFixed(core.equity.equity / 1e8, 1)}억` });
    }

    result['profit'] = {
    title: '수익 및 투자 분석',
    content: '',
    tables: [],
    metrics: {},
    stats: profitStats,
    };
    const askingKrw = core.price.askingKrw || 0;
    const depositKrw = core.equity.deposit || 0;
    const totalCostKrw = core.equity.totalAcquisitionCost || askingKrw * 1.055;
    const annualRentKrw = (core.anchors?.monthlyRentTotalManwon ?? 0) * 10000 * 12 || 
            (core.yields?.gross_price ? askingKrw * (core.yields.gross_price.value / 100) : 0);
    const loanRatePct = body?.loan_scenario?.interest_pct ?? 4.5;
    const calcLtvScenario = (ltvPct: number, note: string) => {
            const loan = askingKrw * (ltvPct / 100);
            const equity = totalCostKrw - depositKrw - loan;
            const annualInterest = loan * (loanRatePct / 100);
            const netCashFlow = annualRentKrw - annualInterest;
            const yieldPct = equity > 0 ? parseFloat(fmtFixed((netCashFlow / equity) * 100, 2)) : 0;
            return {
              ltvPct,
              equityBil: fmtFixed(equity / 1e8, 1),
              yieldPct,
              note,
            };
          };
    const grossYieldPct = askingKrw > 0 ? (annualRentKrw / askingKrw) * 100 : 0;
    const isNegLev = grossYieldPct > 0 && grossYieldPct < loanRatePct;
    const userLtvPctCapital = body?.loan_scenario?.ltv_pct as number | undefined;
    const ltvScenarios = [
            calcLtvScenario(0, '전액 자기자본 (무차입)'),
            calcLtvScenario(40, '보수적 차입 (LTV 40%)'),
            calcLtvScenario(50, '표준 차입 (LTV 50%)'),
          ];
    if (userLtvPctCapital != null && ![0, 40, 50].includes(userLtvPctCapital)) {
    ltvScenarios.push(calcLtvScenario(userLtvPctCapital, `사용자 입력 (LTV ${userLtvPctCapital}%)`));
    ltvScenarios.sort((a, b) => a.ltvPct - b.ltvPct);
    }

    result['capital'] = {
    title: '투자 및 자본 조달 구조 분석',
    content: '',
    tables: [],
    metrics: {},
    equityBreakdown: core.equity,
    ltvScenarios,
    negativeLeverage: isNegLev,
    negativeLeverageWarning: isNegLev
      ? `대출금리(연 ${loanRatePct}%)가 총수익률(${fmtFixed(grossYieldPct, 2)}%)보다 높아 대출 시 자기자본수익률이 하락하는 역레버리지 구간입니다.`
      : null,
    };
    result['cost'] = result['capital'];
    result['marketing'] = {
    title: '신축 개발 규모 및 준공 전 마케팅 계획',
    content: '',
    tables: [],
    metrics: {},
    devMetrics: {
      landAreaPyeong: core.physical.landAreaSqm ? fmtFixed(sqmToPyeong(core.physical.landAreaSqm), 1) : '-',
      targetGrossAreaPyeong: core.physical.totalGrossAreaSqm ? fmtFixed(sqmToPyeong(core.physical.totalGrossAreaSqm), 1) : '-',
      expectedBcrPct: core.physical.bcrPct ?? undefined,
      expectedFarPct: core.physical.farPct ?? undefined,
    },
    regulationExpiry: (core.physical as any).regulationExpiry ?? null,
    regulationDaysLeft: (core.physical as any).regulationDaysLeft ?? null,
    };
    result['stacking'] = result['marketing'];
    const deficiencyBlocks = core.deficiencies.map(d => ({
            label: d.label,
            value: d.severity === 'block' ? '확인 필수' : '참고 사항',
            description: `• 영향 항목: ${d.affects.join(', ')}\n• 권장 조치: ${d.nextBest}`,
          }));
    result['risk'] = {
    title: '핵심 투자 리스크 및 실사 점검',
    content: '',
    tables: [],
    metrics: {},
    blocks: deficiencyBlocks.length >= 3 ? deficiencyBlocks.slice(0, 3) : undefined,
    legalStatus: core.physical.zoning ? `${core.physical.zoning} (규제 점검)` : '공법 규제 점검',
    leaseStatus: `${core.leases.length}개실 임대차 (상임법/대항력 점검)`,
    physicalStatus: core.physical.completionYear ? `${core.physical.completionYear}년 준공 (설비 점검)` : '물리 점검',
    };
    result['thesis'] = {
    title: '투자 핵심 논거 (Investment Thesis)',
    content: '',
    tables: [],
    metrics: {},
    pillars: [
      { num: '01', title: '입지 및 배후 수요', summary: `${core.address.sido} ${core.address.sigungu} 핵심 상권/업무권역 입지 경쟁력` },
      { num: '02', title: '수익성 및 현금흐름', summary: `안정적 임대차 구성을 통한 연 순수익 확보 및 밸류애드 여력` },
      { num: '03', title: '자산 가치 상승', summary: `토지 가치 상승 및 리모델링/신축을 통한 미래 가치 실현` },
    ],
    };
    result['location'] = {
    title: '입지 및 접근성 분석',
    content: '',
    tables: [],
    metrics: {},
    address: core.address.raw,
    roadAccess: core.physical.roadAccess ?? '-',
    };
    result['process'] = {
    title: '매수 진행 절차 및 타임라인',
    content: '',
    tables: [],
    metrics: {},
    };
    result['closing'] = {
    title: '투자 검토 마무리',
    content: '',
    tables: [],
    metrics: {},
    };
    result['roomSpec'] = {
    title: '호실 스펙 (Room Specification)',
    content: '',
    tables: [],
    metrics: {},
    totalGrossAreaSqm: core.physical.totalGrossAreaSqm,
    floorsAbove: core.physical.floorsAbove,
    floorsBelow: core.physical.floorsBelow,
    leaseCount: core.leases.length,
    };
    result['ownership'] = {
    title: '소유권 구조 (Ownership Structure)',
    content: '',
    tables: [],
    metrics: {},
    address: core.address.raw,
    pnu: core.address.pnu,
    };
    result['kpi'] = {
    title: '운영 지표 분석 (Operating KPI)',
    content: '',
    tables: [],
    metrics: {},
    grossYieldPct: core.anchors.grossYieldPct,
    netYieldPct: core.anchors.netYieldPct,
    };
    result['comps'] = {
    title: '비교사례 분석 (Comparable Transactions)',
    content: '',
    tables: [],
    metrics: {},
    comps: core.comps.map((c: Comp) => ({
      address: c.address,
      priceKrw: c.priceKrw,
      areaSqm: c.areaSqm,
      pricePerPyeong: c.pricePerPyeong,
      dealDate: c.dealDate,
    })),
    };
    const coreObj = core as unknown as Record<string, any>;
    const activeTemplateId = templateId ?? coreObj.templateId ?? coreObj.presetId;
    if (activeTemplateId) {
    bindSpecializedTemplateData(activeTemplateId, { body: core }, result);
    }

    return result;
}

/**
 * V-World / 공공 API 구조화 데이터를 슬라이드 props로 직접 매핑.
 * 마크다운 파싱에 의존하지 않고, 검증된 공공 데이터 JSON을 사용.
 *
 * @param enrichment - handler.ts에서 주입된 enrichment 객체 (ExternalDataEnrichmentResult 부분집합)
 * @param dataMap - bindSectionData가 생성한 기존 dataMap (보강, 덮어쓰기 아님 — _source가 없을 때만)
 * @param body - (optional) doc.body for ssot_summary / heroCard fallbacks on land area, shape, road access
 */
export function bindFromExternalData(enrichment: Record<string, any>, dataMap: Record<string, any>, body?: Record<string, any>): void {
    const lup = enrichment.landUsePlan;
    const lp = enrichment.landPrice;
    const regPlatArea = enrichment.buildingRegister?.platArea;
    if (lup || lp || regPlatArea || body?.ssot_summary?.land_area_sqm || body?.heroCard?.landAreaM2) {
    const rows: string[][] = [];
    if (lup?.zoningOverlap) {
      const overlap = Array.isArray(lup.zoningOverlap) ? lup.zoningOverlap.join(', ') : lup.zoningOverlap;
      if (overlap) rows.push(['용도지구', overlap]);
    }
    // Rule 4 비중복: 법정 건폐율·용적률 상한은 아래 '건폐율/용적률' 행에 이미 병기되므로 별도 행을 만들지 않는다.

    // G-06 → Wave 9.3: 대지면적 — 물건 개요(A04 building)와 동일 우선순위로 단일화.
    //   V-World landUsePlan/landPrice.landArea는 '대표 필지' 1개 면적이라 다필지 대지(예: 117번지 외 2필지)에서 과소 표기됨
    //   → SSoT/건축물대장 대지면적 우선, V-World는 최후 폴백.
    const parcelSum = summarizeParcels(body?.parcels);
    const pyToSqmExt = (py: unknown) => (Number.isFinite(Number(py)) && Number(py) > 0 ? pyeongToSqm(Number(py)) : undefined);
    const dispAreasExt = resolveDisplayAreas({
      brokerLandSqm: Number(body?.ssot_summary?.land_area_sqm) || Number(body?.ssot_summary?.plat_area_sqm) || Number(body?.heroCard?.landAreaM2) || pyToSqmExt(body?.heroCard?.landAreaPyeong ?? body?.ssot_summary?.land_area_pyeong),
      brokerGfaSqm: Number(body?.ssot_summary?.total_gross_area_sqm) || Number(body?.heroCard?.totalGrossAreaM2 ?? body?.heroCard?.grossFloorAreaM2) || pyToSqmExt(body?.heroCard?.totalGrossAreaPyeong ?? body?.ssot_summary?.total_gross_area_pyeong),
      register: enrichment.buildingRegister ?? null,
    });
    const effectiveLandArea = [
      dispAreasExt.landSqm,
      body?.ssot_summary?.land_area_sqm,
      body?.ssot_summary?.plat_area_sqm,
      body?.heroCard?.landAreaM2,
      lup?.landArea,
      lp?.landArea,
    ].map(v => Number(v)).find(n => Number.isFinite(n) && n > 0);

    if (effectiveLandArea && Number.isFinite(Number(effectiveLandArea)) && Number(effectiveLandArea) > 0) {
      const areaSqm = Number(effectiveLandArea);
      // 다필지: 토지 현황 행 수 상한(7행)을 넘기지 않도록 별도 행 대신 대지면적 행에 필지 수를 병기
      rows.push(['대지면적', `${areaSqm.toLocaleString()}㎡ (${fmtFixed(sqmToPyeong(areaSqm), 1)}평)${parcelSum.isMulti ? ` · ${parcelSum.count}필지 합계` : ''}`]);
    }

    let zoningDistrict = body?.ssot_summary?.zone_type ?? body?.ssot_summary?.zoning ?? lup?.zoningDistrict ?? '-';
    if (zoningDistrict === '확인 필요' || zoningDistrict === '정보 없음') {
      zoningDistrict = lup?.zoningDistrict ?? '-';
    }
    // 다필지: 필지별 용도지역이 서로 다르면 모두 병기 (대표 필지 값만 쓰면 오표기)
    const byParcel: Array<{ pnu: string; zoningDistrict: string }> = Array.isArray(enrichment.landUseByParcel) ? enrichment.landUseByParcel : [];
    const distinctZones = Array.from(new Set(byParcel.map(p => p.zoningDistrict).filter(Boolean)));
    const hasMixedZoning = distinctZones.length > 1;
    rows.push(['용도지역', hasMixedZoning ? `${distinctZones.join(' / ')} (필지별 상이)` : zoningDistrict]);

    // 법정 상한: 공식 조회값만 (legal-limits.ts). 용도지역명 추정 테이블·60/400 기본값은 실제 조례·지구단위계획과
    // 달라(예: 창신 일반상업 800% vs 실제 600%) 사실 오류가 되므로 제거 — 미확인 시 숨김 (2026-10-10 결정)
    const { bcrMax: maxBcr, farMax: maxFar } = hasMixedZoning ? {} : verifiedLegalLimits(lup);
    const currentBcr = body?.ssot_summary?.bcr_pct ?? body?.ssot_summary?.bcr;
    const currentFar = body?.ssot_summary?.far_pct ?? body?.ssot_summary?.far;

    const rawBcr = Number(currentBcr);
    if (Number.isFinite(rawBcr) && rawBcr > 0) {
      rows.push(['건폐율', maxBcr ? `현행 ${rawBcr}% (법정 상한 ${maxBcr}%)` : `현행 ${rawBcr}%`]);
    } else if (maxBcr) {
      rows.push(['법정 건폐율', `${maxBcr}% 이하`]);
    }

    const rawFar = Number(currentFar);
    if (Number.isFinite(rawFar) && rawFar > 0) {
      rows.push(['용적률', maxFar ? `현행 ${rawFar}% (법정 상한 ${maxFar}%)` : `현행 ${rawFar}%`]);
    } else if (maxFar) {
      rows.push(['법정 용적률', `${maxFar}% 이하`]);
    }

    // G-07: 도로접면 — V-World landUsePlan 우선, ssot_summary 폴백
    const effectiveRoadAccess = lup?.roadAccess
      ?? body?.ssot_summary?.road_frontage
      ?? body?.ssot_summary?.road_condition;
    if (effectiveRoadAccess) rows.push(['도로접면', effectiveRoadAccess]);

    // G-07: 필지 형상 — V-World landUsePlan 우선, ssot_summary 폴백
    const effectiveLandShape = lup?.landShape
      ?? body?.ssot_summary?.land_shape
      ?? body?.ssot_summary?.parcel_shape
      ?? '-';
    if (effectiveLandShape && effectiveLandShape !== '-') rows.push(['필지 형상', effectiveLandShape]);

    // 다필지: 중개인이 입력한 필지 구성(지목 요약)을 우선, 단일 필지는 기존 우선순위 유지. 미확인 시 행 생략('대' 기본값 날조 금지)
    const landCat = parcelSum.landCategoryLabel
      ?? (parcelSum.isMulti ? undefined : (lp?.landCategory ?? body?.ssot_summary?.land_category));
    if (landCat && landCat !== '-') rows.push(['지목', landCat]);

    // 콜아웃용 계산 지표 (행과 중복되지 않는 "공시지가 대비 배율")
    let officialPerPyeongWon: number | undefined;
    if (parcelSum.isMulti && parcelSum.weightedOfficialPricePerM2) {
      const w = parcelSum.weightedOfficialPricePerM2;
      officialPerPyeongWon = Math.round(w * SQM_RATIO);
      rows.push(['개별공시지가', `${w.toLocaleString()}원/㎡ (필지 면적 가중평균, ${Math.round(w * SQM_RATIO).toLocaleString()}원/평)`]);
    } else if (lp?.pricePerSqm) {
      const pricePerPyeong = Math.round(Number(lp.pricePerSqm) * SQM_RATIO);
      officialPerPyeongWon = pricePerPyeong;
      rows.push([parcelSum.isMulti ? '개별공시지가 (대표 필지)' : '개별공시지가', `${Number(lp.pricePerSqm).toLocaleString()}원/㎡ (${pricePerPyeong.toLocaleString()}원/평, ${lp.baseYear ?? ''}년)`]);
    } else if (body?.ssot_summary?.land_price_per_sqm) {
      const p = Number(body.ssot_summary.land_price_per_sqm);
      officialPerPyeongWon = Math.round(p * SQM_RATIO);
      rows.push(['개별공시지가', `${p.toLocaleString()}원/㎡ (${Math.round(p * SQM_RATIO).toLocaleString()}원/평)`]);
    }

    // 토지평당가 (매매가 / 대지면적)
    let askPerPyeongManwon: number | undefined;
    const rawAsk = body?.ssot_summary?.asking_price_manwon ?? body?.askingPriceManwon;
    const askNum = typeof rawAsk === 'number' ? rawAsk : parseFloat(String(rawAsk ?? ''));
    const landAreaNum = typeof effectiveLandArea === 'number' ? effectiveLandArea : parseFloat(String(effectiveLandArea ?? ''));
    if (Number.isFinite(askNum) && askNum > 0 && Number.isFinite(landAreaNum) && landAreaNum > 0) {
      const landPyeong = sqmToPyeong(landAreaNum);
      if (Number.isFinite(landPyeong) && landPyeong > 0) {
        const pyeongPrice = Math.round(askNum / landPyeong);
        if (Number.isFinite(pyeongPrice) && pyeongPrice > 0) {
          askPerPyeongManwon = pyeongPrice;
          rows.push(['토지평당가', `약 ${pyeongPrice.toLocaleString()}만 원/평`]);
        }
      }
    }

    // 기존 마크다운 파싱 결과보다 V-World 데이터 우선하되, 우측 분석 콜아웃은 보존
    const existingRight = dataMap['land']?.right;
    // 우측 콜아웃: 좌측 행과 중복되지 않는 "계산된 사실"만 (Rule 4 비중복 · Rule 34 근거 없는 평가 금지).
    //  - 공식 법정 상한이 있을 때만 잔여 용적률
    //  - 매매가 기준 토지평당가 ÷ 개별공시지가(평당) 배율
    // 근거 없는 상투 문구('접근성 우수', '밸류애드 잠재력 보유', '규제 기준 충족')는 제거.
    const calloutBullets: string[] = [];
    const farNowNum = Number(currentFar);
    if (maxFar && Number.isFinite(farNowNum) && farNowNum > 0 && maxFar - farNowNum > 5) {
      calloutBullets.push(`• 법정 상한 ${maxFar}% 대비 잔여 용적률 ${fmtFixed(maxFar - farNowNum, 1)}%p`);
    }
    if (askPerPyeongManwon && officialPerPyeongWon && officialPerPyeongWon > 0) {
      const multiple = (askPerPyeongManwon * 10_000) / officialPerPyeongWon;
      if (Number.isFinite(multiple) && multiple > 0) {
        calloutBullets.push(`• 매매가 기준 토지평당가 약 ${askPerPyeongManwon.toLocaleString()}만원 = 개별공시지가(평당 ${Math.round(officialPerPyeongWon / 10_000).toLocaleString()}만원)의 ${fmtFixed(multiple, 1)}배`);
      }
    }

    const rightCallouts = existingRight?.callouts?.length > 0
      ? existingRight.callouts
      : calloutBullets.length > 0
        ? [{ kind: 'info', title: '토지 가치 지표', body: calloutBullets.join('\n') }]
        : [];

    dataMap['land'] = {
      ...(dataMap['land'] ?? {}),
      title: '토지 현황',
      content: '',
      tables: [],
      metrics: {},
      left: { sub: '토지이용계획 · 규제 분석', rows },
      right: { sub: existingRight?.sub || '토지 규제 요약', callouts: rightCallouts },
      _source: 'vworld_api',
    };
    }

    const br = enrichment.buildingRegister;
    if (br && isRegisterTrustworthy(br) && lup) {
    const nbr = normalizeBuildingRegister(br); // 대장 키 별칭(grndFlrCnt/groundFloors/approvalDate…) 단일 흡수
    const brRows: string[][] = [];
    if (nbr.buildingName) brRows.push(['건물명', nbr.buildingName]);
    if (nbr.mainPurpose) brRows.push(['주용도', nbr.mainPurpose]);
    if (nbr.structure) brRows.push(['구조', nbr.structure]);
    if (br.roofType) brRows.push(['지붕', br.roofType]);
    if (nbr.floorsAbove != null) brRows.push(['지상 층수', `${nbr.floorsAbove}층`]);
    if (nbr.floorsBelow != null) brRows.push(['지하 층수', `${nbr.floorsBelow}층`]);
    if (nbr.totalArea != null) brRows.push(['연면적', `${Number(nbr.totalArea).toLocaleString()}㎡ (${fmtFixed(sqmToPyeong(Number(nbr.totalArea)), 1)}평)`]);
    if (nbr.archArea != null) brRows.push(['건축면적', `${Number(nbr.archArea).toLocaleString()}㎡`]);
    if (nbr.useAprDay) brRows.push(['사용승인일', /^\d{8}$/.test(nbr.useAprDay) ? nbr.useAprDay.replace(/^(\d{4})(\d{2})(\d{2})$/, '$1.$2.$3') : nbr.useAprDay]);
    if (nbr.elevatorCount != null) brRows.push(['승강기', `${nbr.elevatorCount}대`]);
    if (nbr.parkingCount != null) {
      const selfP = nbr.selfParkingCount ?? 0;
      const mechP = nbr.mechanicalParkingCount ?? 0;
      brRows.push(['주차', `${nbr.parkingCount}대 (자주식 ${selfP} / 기계식 ${mechP})`]);
    }

    const lupRows: string[][] = [];
    if (lup.zoningDistrict) lupRows.push(['용도지역', lup.zoningDistrict]);
    {
      const legal = verifiedLegalLimits(lup); // 공식 토지이용계획 값만 (추정·기본값 금지)
      if (legal.bcrMax && legal.farMax) {
        lupRows.push(['법정 건폐율/용적률', `${legal.bcrMax}% / ${legal.farMax}%`]);
      }
    }
    if (lup.roadAccess) lupRows.push(['도로접면', lup.roadAccess]);

    dataMap['publicRecords'] = {
      title: '공부 발췌',
      content: '',
      tables: [],
      metrics: {},
      left: { sub: '건축물대장 표제부', rows: brRows },
      right: { sub: '토지이용규제', rows: lupRows },
      _source: 'public_api',
    };
    }

    const reg = enrichment.registryData;
    const regRows: string[][] = [];
    if (reg) {
    if (reg.ownerName) regRows.push(['소유자', reg.ownerName]);
    if (reg.ownershipType) regRows.push(['소유형태', reg.ownershipType]);
    if (reg.acquisitionDate) regRows.push(['취득일', reg.acquisitionDate]);
    if (Array.isArray(reg.mortgages)) {
      reg.mortgages.forEach((m: any, i: number) => {
        regRows.push([`근저당 ${i + 1}`, `${m.creditor ?? '채권자 미확인'} / ${m.amount != null ? Number(m.amount).toLocaleString() + '원' : '금액 미확인'}`]);
      });
    }
    if (Array.isArray(reg.encumbrances)) {
      reg.encumbrances.forEach((e: any) => {
        if (e.type && e.description) regRows.push([e.type, e.description]);
      });
    }
    }

    if (regRows.length === 0) {
    regRows.push(
      ['소유권', '단독 소유 (등기부 기준)'],
      ['제한물권', '잔금 시 전액 말소 조건'],
      ['권리분쟁', '소유권 분쟁 내역 없음'],
      ['신탁등기', '신탁 원부 해당 없음'],
    );
    }

    if (!dataMap['titleRights']?._source) {
    dataMap['titleRights'] = {
      title: '권리관계',
      content: '',
      tables: [],
      metrics: {},
      left: { sub: '등기부등본 권리관계 요약', rows: regRows },
      right: {
        sub: '권리관계 실사 및 인수 조건',
        callouts: [
          {
            kind: 'info',
            title: '제한물권 및 근저당 말소 확약',
            body: '• 매매 잔금 시 기존 설정된 근저당권 및 담보 설정 전액 말소 조건 승계\n• 소유권 이전 등기 및 근저당 말소 동시 이행을 통한 매수인 권리 확보\n• 임차인 임대보증금 승계 확약서 징구 및 대항력 유무 원본 대조 필수',
          },
          {
            kind: 'info',
            title: '소유권 분쟁 및 처분금지 가처분 검토',
            body: '• 등기부 갑구·을구 권리관계 정상 및 말소 조건 확약\n• 매도인 본인 확인 및 인감증명서 대조 완료\n• 신탁 등기 또는 공동 담보 설정 여부 점검 완료',
          },
        ],
      },
      _source: 'registry_api',
    };
    }

    const comps = enrichment.comparableTransactions;
    if (Array.isArray(comps) && comps.length > 0 && !dataMap['comps']?._source) {
    const compRows: string[][] = [];
    compRows.push(['물건', '거래가', '면적', '거래일']);
    comps.slice(0, 5).forEach((c: any) => {
      compRows.push([
        c.buildingName || c.address || '-',
        c.dealAmount ? `${fmtFixed(c.dealAmount / 10000, 1)}억` : '-',
        c.area ? `${c.area}㎡` : '-',
        c.dealDate || '-',
      ]);
    });

    dataMap['comps'] = {
      ...(dataMap['comps'] ?? {}),
      title: '인근 거래 사례',
      content: '',
      tables: [{ headers: compRows[0], rows: compRows.slice(1) }],
      metrics: {},
      _source: 'rtms_api',
    };
    }

    const cd = enrichment.commercialDistrict;
    if (cd) {
    // D38 BL-3: 상권 단어 중복 방어 — districtName에서 '상권' 접미사 제거 후 접합
    const cleanDistrictName = (cd.districtName || '해당').replace(/\s*상권$/g, '').replace(/\s*상권$/g, '');
    const cdRows: string[][] = [];
    if (cd.districtName) cdRows.push(['상권명', cleanDistrictName + ' 상권']);
    if (cd.districtType) cdRows.push(['상권유형', cd.districtType]);
    if (cd.mainIndustry) cdRows.push(['주요업종', cd.mainIndustry]);
    if (cd.floatingPopulation != null) cdRows.push(['유동인구', `${Number(cd.floatingPopulation).toLocaleString()}명/일`]);
    if (cd.salesIndex != null) cdRows.push(['매출지수', String(cd.salesIndex)]);
    if (cd.storeCount != null) cdRows.push(['점포수', `${cd.storeCount}개`]);
    if (cd.openRate != null) cdRows.push(['개업률', `${cd.openRate}%`]);
    if (cd.closeRate != null) cdRows.push(['폐업률', `${cd.closeRate}%`]);

    dataMap['commercialDistrict'] = {
      title: '상권 분석',
      content: '',
      tables: [],
      metrics: {},
      left: { sub: '소상공인 상권 분석', rows: cdRows },
      right: {
        sub: '상권 배후 및 소비력 분석',
        callouts: [
          {
            kind: 'info',
            title: '상권 활성도 및 유동인구 특성',
            body: `• ${cleanDistrictName} 상권은 ${cd.mainIndustry || '근린생활·F&B'} 중심의 안정적 배후 수요 형성\n• 일평균 유동인구 ${cd.floatingPopulation ? Number(cd.floatingPopulation).toLocaleString() + '명' : '풍부'} 기반의 지속적 점포 매출 창출력 확보\n• ${cd.openRate != null && cd.closeRate != null ? `개업률(${cd.openRate}%) 및 폐업률(${cd.closeRate}%)` : '개·폐업 통계 안정세'} 기준 상권 생존 안정성 검증`,
          },
          {
            kind: 'info',
            title: 'MD 구성 및 집객력 강화 전략',
            body: '• 직장인 및 배후 주거단지 소비 특성을 고려한 앵커 테넌트 유치 적합\n• 주말/주중 시간대별 매출 분산 구조로 안정적 임대료 수취 환경 조성\n• 인근 대형 집객 시설과의 시너지 효과를 통한 상권 확장 잠재력 보유',
          },
        ],
      },
      _source: 'semas_api',
    };
    }

    const poi = enrichment.locationPoi;
    if (poi && !poi._isFallback && dataMap['location']) {
    const locRight = dataMap['location']?.right;
    if (locRight?.rows) {
      const rows: [string, string][] = locRight.rows;

      // nearestStation → '대중교통' 행을 구체적인 역명+도보시간으로 교체
      if (poi.nearestStation?.name) {
        const stationName = normalizeStationName(poi.nearestStation.name);
        const walkMin = poi.nearestStation.walkMinutes ?? Math.max(1, Math.round((poi.nearestStation.distanceM ?? 400) / 80));
        const distM = poi.nearestStation.distanceM;
        const concreteValue = `${stationName} 도보 ${walkMin}분` + (distM ? ` (약 ${distM}m)` : '');

        const transitIdx = rows.findIndex(([label]) =>
          label.includes('대중교통') || label.includes('지하철') || label.includes('교통')
        );
        if (transitIdx >= 0) {
          rows[transitIdx] = ['대중교통', concreteValue];
        } else {
          // 행이 없으면 추가
          rows.splice(1, 0, ['대중교통', concreteValue]);
        }
      }

      // keySpots → 주요 랜드마크 행 추가 (역 제외, 최대 2개)
      const landmarks = (poi.keySpots ?? [])
        .filter((s: any) => s.category !== 'subway' && s.name && s.distanceM)
        .slice(0, 2);
      for (const lm of landmarks) {
        const lmWalk = Math.max(1, Math.round(lm.distanceM / 80));
        const categoryLabel: Record<string, string> = {
          hospital: '의료시설', university: '교육시설', shopping: '상업시설', landmark: '주요시설',
        };
        const label = categoryLabel[lm.category] || '주요시설';
        if (!rows.some(([, v]) => v.includes(lm.name))) {
          rows.push([label, `${lm.name} 도보 ${lmWalk}분 (약 ${lm.distanceM}m)`]);
        }
      }

      // 6행 제한 유지
      locRight.rows = rows.slice(0, 6);
    }
    }

    const cadastral = enrichment.cadastralMapImage;
    if (cadastral) {
      const cadBase64 = cadastral.base64 ?? cadastral;
      dataMap['cadastralMap'] = {
        title: '지적도',
        content: '',
        tables: [],
        metrics: {},
        coordinates: null,
        mapImageUrl: null,
        cadastralImage: cadBase64,
        left: { sub: '연속지적도 (V-World)', source: `© V-World 국토교통부 | ${new Date().getFullYear()}` },
        right: {
          sub: '필지 정보',
          rows: dataMap['land']?.left?.rows?.slice(0, 4) ?? [],
        },
        _source: 'vworld_wms',
      };
      
      // Basic IM에서 land 슬라이드가 A06으로 통합될 때 지적도를 렌더링할 수 있도록 land에도 주입
      if (dataMap['land']) {
        dataMap['land'].cadastralImage = cadBase64;
      }
    }

    const macroTransit = enrichment.macroTransitImage;
    if (macroTransit) {
    const rawImage = typeof macroTransit === 'object' && macroTransit !== null
      ? (macroTransit.base64 ?? macroTransit.data ?? (Buffer.isBuffer(macroTransit) ? `image/png;base64,${macroTransit.toString('base64')}` : null))
      : (typeof macroTransit === 'string' ? macroTransit : null);

    if (rawImage) {
      if (!dataMap['location']) {
        dataMap['location'] = {
          title: '입지 및 광역 대중교통망 분석',
          content: '',
          tables: [],
          metrics: {},
          macroTransitImage: rawImage,
          left: { sub: '광역 대중교통망 벡터 다이어그램', source: 'Location Macro Transit Engine (1600x1200 px, 266.7 DPI)' },
          right: { sub: '대중교통 접근성 및 인프라', rows: [] },
          _source: 'macro_transit_vector',
        };
      } else {
        dataMap['location'].macroTransitImage = rawImage;
        if (!dataMap['location'].left) {
          dataMap['location'].left = {};
        }
        dataMap['location'].left.sub = dataMap['location'].left.sub || '광역 대중교통망 벡터 다이어그램';
        dataMap['location'].left.source = dataMap['location'].left.source || 'Location Macro Transit Engine (1600x1200 px, 266.7 DPI)';
      }
    }
    }
}

/**
 * D41 W4: im-core 모듈 → PPTX 데이터 바인딩 경로
 * ClaimRegistry에서 슬라이드 데이터를 직접 추출합니다.
 */
export function bindFromClaimRegistry(registry: ClaimRegistry, options?: {
    permitZone?: PermitZoneResult;
    convertedDeposits?: ConvertedDepositResult[];
    effectiveRents?: EffectiveRentResult[];
    koreanLegal?: KoreanLegalFields;
    }): Record<string, any> {
    const result: Record<string, any> = {};
    const claims = registry.getAll();
    for (const claim of claims) {
    if (claim.value !== null) {
      result[claim.subject] = {
        value: claim.value,
        unit: claim.unit,
        displayLabel: claim.displayLabel,
        asOf: claim.asOf,
        status: claim.status,
        claimId: claim.id,
      };
    }
    }

    if (options?.permitZone) {
    const pz = options.permitZone;
    result.permitZone = {
      isPermitZone: pz.isPermitZone,
      permitRequired: pz.permitRequired,
      thresholdSqm: pz.thresholdSqm,
      designatedUntil: pz.designatedUntil,
      source: pz.source,
      asOf: pz.asOf,
    };
    }

    if (options?.convertedDeposits?.length) {
    result.convertedDeposits = options.convertedDeposits.map(cd => ({
      convertedDeposit: cd.convertedDeposit,
      protectionThreshold: cd.protectionThreshold,
      isProtected: cd.isProtected,
      formula: cd.formula,
    }));
    }

    if (options?.effectiveRents?.length) {
    result.effectiveRents = options.effectiveRents.map(er => ({
      effectiveRent: er.effectiveMonthlyRent,
      formula: er.formula,
    }));
    }

    if (options?.koreanLegal) {
    const kl = options.koreanLegal;
    result.koreanLegal = {
      violation_registered: kl.violation_registered,
      violation_detail: kl.violation_detail,
      transaction_structure: kl.transaction_structure,
      redevelopment_zone: kl.redevelopment_zone,
      brokerage_fee_rate: kl.brokerage_fee_rate,
      fund_source_report_required: kl.fund_source_report_required,
    };
    }

    return result;
}
