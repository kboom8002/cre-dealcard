import { buildYieldFromHeroCard, buildYieldFromIMCore, yieldLabel, yieldSummaryMetric, type Yield } from "../yield-object";
import type { ClaimRegistry } from "@/domain/building/im-core/claim-registry";
import type { PermitZoneResult } from "@/domain/building/im-core/permit-zone";
import type { ConvertedDepositResult, EffectiveRentResult } from "@/domain/building/im-core/lease-calc";
import type { KoreanLegalFields } from "@/domain/building/im-core/korean-legal";
import { calculateWALE, type LeaseUnit, type WaleResult } from "../../wale-calculator";
import { PRIME_TEMPLATE_ALIASES } from "../pptx-theme";
import { calculateSetbackRatio, inferTenantCategory } from "../archetypes/a22-stacking-plan";
import type { StackingPlanFloor, StackingPlanSummary } from "../../types";
import { enforceTextBudget, shortenWithoutEllipsis } from "../text-budget";
import type { IMCore, Comp } from "@/types/im-core";
import { createModuleLogger } from "@/lib/logger";
import { SectionData, ParsedTable, DATA_KEY_ARCHETYPE, normalizeStationName, findLeadSentence, extractStatMetrics, extractCallouts, extractBulletItems, extractBoldKeyValues, extractBoldValue, sanitizePersona, stripMarkdown, truncate, parseMarkdownTable, extractMetrics, buildCapitalFromIncome, buildFarUpsideProps, buildDcfFromIncome, buildSensitivityFromDcf, buildLoanFromIncome, buildTaxFromIncome, buildOwnerOccupiedPlanProps, buildOwnerOccupiedVsLeaseProps, buildOwnerOccupiedCommuteProps, buildOwnerOccupiedValueProps, buildDevelopmentLandDetailProps, buildDevelopmentScaleProps, buildDevelopmentEvictionProps, buildDevelopmentCostProps, buildDevelopmentFeasibilityProps, bindInstitutionalTemplateData, bindCorporateTemplateData, bindCommercialTemplateData, bindDevelopmentTemplateData, bindSpecializedTemplateData, bindFromIMCore, bindFromExternalData, bindFromClaimRegistry, CRE_LEXICON_REPLACEMENTS } from "../data-binder";
import { sqmToPyeong, pyeongToSqm, extractAreaPyeong } from "@/lib/utils/area-conversion";
import { isVacantLeaseRow, isOwnerUseLeaseRow, isNonLeasableLeaseRow, sumLeasedRentRoll } from "../../lease-vacancy";
import { resolveBrokerMemoFacts, resolveHotelOperating, BROKER_STATED_TAG } from "./broker-memo-facts";
import { resolveBasicImLayoutProfile } from "../basic-im-layout-profile";
import { resolveDisplayAreas } from "./display-areas";
import { verifiedLegalLimits } from "./legal-limits";
import { formatLeaseAreaCompact, areaUnitFromHeader } from "./lease-area-format";
import { resolveAreaInputUnit, PYEONG_TO_SQM_V15, type AreaInputUnit } from "../../rentroll-meta";
import { buildYieldSetFromBody, computeRentFreeEffectiveYield, YIELD_LABELS, summaryCapRateSub } from "../../yield-set";
import { summarizeRentRollContracts } from "@/lib/rent-roll/summarize-contracts";
import { splitFloorAndUnit } from "../../floor-unit-resolver";
import { formatDateYmdKst } from "../../disclosure-policy";
import {
  computeCompsStats,
  formatGapPct,
  readBrokerExtras,
  subjectLandPricePerPyeongManwon,
} from "../broker-extras-slides";

/**
 * 아키타입별 props 변환기
 */
export function transformForArchetype(markdown: string, tables: ParsedTable[], archetype?: string, body?: Record<string, any>): Record<string, any> {
    const lines = markdown.split('\n').map(l => l.trim()).filter(l => l.length > 0);
    const plainLines = lines.filter(l => !l.startsWith('|') && !/^[-:]+$/.test(l));
    switch (archetype) {
    case 'A02': return buildA02Props(markdown, tables, plainLines);
    case 'A03': return buildA03Props(tables, plainLines);
    case 'A04': return buildA04Props(tables, lines);
    case 'A05': return buildA05Props(markdown, tables, plainLines);
    case 'A06': return buildA06Props(markdown, tables, plainLines);
    case 'A07': return buildA07Props(tables, lines);
    case 'A08': return buildA08Props(tables, plainLines);
    case 'A09': return buildA09Props(plainLines);
    case 'A11': return buildA11Props(markdown, tables, plainLines);
    case 'A12': return buildA12Props(markdown, tables, plainLines);
    case 'A13': return buildA13Props(markdown, tables, lines);
    case 'A15': return buildA15Props(markdown, tables, plainLines);
    case 'A16': return buildCapitalFromIncome(markdown, tables, body);
    case 'A17': return buildA17Props(markdown, tables, lines, body);
    case 'A18': return buildA18Props(markdown, tables, plainLines);
    case 'A22': return buildA22Props(markdown, tables, lines, body);
    default:    return buildGenericProps(markdown, tables, plainLines);
    }
}

/** A13 Operating/KPI: subtitle, kpiRows[], statCards[], highlight */
export function buildA13Props(markdown: string, tables: ParsedTable[], lines: string[]): Record<string, any> {
    const headerLine = lines.find(l => l.startsWith('#'));
    const subtitle = headerLine ? stripMarkdown(headerLine.replace(/^#+\s*/, '')) : '';
    const bulletItems = extractBulletItems(lines);
    const rows: [string, string][] = [];
    const statCards: Array<{ label: string; value: string; unit?: string }> = [];
    for (const b of bulletItems) {
    const combined = b.title ? `${b.title}: ${b.body}` : b.body;
    const parts = combined.split(/[：:]/);
    if (parts.length >= 2) {
      const k = stripMarkdown(parts[0] || '').trim();
      const v = stripMarkdown(parts.slice(1).join(':')).trim();
      if (k && v) {
        rows.push([k, v]);
        if (statCards.length < 3) {
          statCards.push({ label: k, value: v });
        }
      }
    }
    }

    if (rows.length === 0 && tables.length > 0) {
    for (const t of tables) {
      for (const r of t.rows) {
        if (r.length >= 2) {
          const k = stripMarkdown(r[0]);
          const v = stripMarkdown(r[1]);
          rows.push([k, v]);
          if (statCards.length < 3) {
            statCards.push({ label: k, value: v });
          }
        }
      }
    }
    }

    const highlight = lines.find(l => l.startsWith('>'))?.replace(/^>\s*/, '') ||
            '해당 권역 핵심 입지 및 자산 특성에 기반한 전략적 투자 가치 보유 자산입니다.';
    return {
    subtitle,
    kpiRows: rows,
    statCards,
    highlight: stripMarkdown(highlight),
    };
}

/** A15 Thesis: pillars[], subtitle, takeaway */
export function buildA15Props(markdown: string, tables: ParsedTable[], lines: string[]): Record<string, any> {
    const subtitle = lines.find(l => l.startsWith('#'))?.replace(/^#+\s*/, '') || '';
    const SPEC_KEYWORDS = /(?:대지면적|연면적|건축면적|건폐율|용적률|준공|규모|층수|주차|엘리베이터|지상|지하|세대|호실|총\s*면적|전용면적|공용면적)/;
    const listLines = lines
            .filter(l => l.match(/^\d+[.、)]\s*/) || l.startsWith('-') || l.startsWith('•'))
            .filter(l => !SPEC_KEYWORDS.test(l));
    const narrativeLines = lines.filter(l => {
            const trimmed = l.trim();
            if (!trimmed) return false;
            if (trimmed.startsWith('#') || trimmed.startsWith('|')) return false;
            if (trimmed.match(/^\d+[.、)]\s*/) || trimmed.startsWith('-') || trimmed.startsWith('•')) return false;
            if (trimmed.includes('인근 실거래 비교 사례') || trimmed.includes('최근 인근 실거래 기준')) return false;
            if (trimmed.includes('예상 매수자 유형 분석') || trimmed.includes('핵심 투자 포인트와 예상')) return false;
            return true;
          });
    const pillars = listLines.map((l, idx) => {
            const stripped = l.replace(/^\d+[.、)]\s*/, '').replace(/^[-•·]\s*/, '').trim();
            const parts = stripped.split(/[：:]/);
            let title = stripMarkdown(parts[0] || `투자 포인트 ${idx + 1}`).trim();
            let body = parts.length >= 2 ? stripMarkdown(parts.slice(1).join(':')).trim() : '';
            if (!body && title.length > 20) {
              const words = title.split(/\s+/);
              if (words.length >= 3) {
                body = title;
                title = words.slice(0, 2).join(' ');
              }
            }
            return {
              number: String(idx + 1).padStart(2, '0'),
              title,
              body: body && body !== title ? body : '',
            };
          });
    const valuePropLine = lines.find(l => l.includes('종합 가치 제안') || l.includes('종합 가치제안'));
    const brokerQuoteLine = lines.find(l => l.includes('전문가 한줄 의견') || l.includes('전문가 의견'));
    let takeaway = '';
    if (valuePropLine) {
    takeaway = stripMarkdown(valuePropLine.replace(/^>\s*/, '').replace(/.*종합\s*가치\s*제안\s*[：:]\s*/, '')).trim();
    } else if (brokerQuoteLine) {
    takeaway = stripMarkdown(brokerQuoteLine.replace(/^>\s*/, '').replace(/.*전문가\s*(?:한줄\s*)?의견\s*[：:]\s*/, '')).trim();
    } else if (narrativeLines.length > 0) {
    const candidate = narrativeLines.map(l => stripMarkdown(l)).filter(Boolean).find(l => 
      !l.includes('분석입니다') && !l.includes('지침입니다') && l.length >= 20
    );
    if (candidate) takeaway = candidate;
    }

    if (!takeaway || takeaway.length < 15 || takeaway.includes('분석입니다')) {
    takeaway = '';
    }

    let benchmarkTable: { headers: string[]; rows: string[][] } | undefined;
    if (tables.length > 0) {
    const bt = tables[0];
    const headerText = bt?.headers?.join(' ') ?? '';
    const isSpecTable = SPEC_KEYWORDS.test(headerText);
    if (bt && bt.headers.length >= 2 && bt.rows.length >= 1 && !isSpecTable) {
      benchmarkTable = {
        headers: bt.headers.map(h => stripMarkdown(h).replace(/⭐/g, '★').replace(/☆/g, '☆')),
        rows: bt.rows.map(r => r.map(c => stripMarkdown(c).replace(/⭐/g, '★').replace(/☆/g, '☆'))),
      };
    }
    }

    return {
    subtitle: stripMarkdown(subtitle),
    pillars,
    takeaway,
    benchmarkTable,
    };
}

/** A17 PreCompletionMarketing: stackingPlan[], devMetrics, regulationExpiry, regulationDaysLeft */
export function buildA17Props(markdown: string, tables: ParsedTable[], lines: string[], body?: Record<string, any>): Record<string, any> {
    const stackingPlan: Array<{ floor: string; usage: string; area: string; tenant?: string }> = [];
    if (tables.length > 0) {
    for (const row of tables[0].rows) {
      if (row.length >= 2) {
        const floor = stripMarkdown(row[0] || '').trim();
        const usage = stripMarkdown(row[1] || '').trim();
        const area = row.length >= 3 ? stripMarkdown(row[2] || '').trim() : '';
        const tenant = row.length >= 4 ? stripMarkdown(row[3] || '').trim() : (usage.split(/[\/,]/)[0]?.trim() || '-');
        if (floor && usage && !floor.includes('층수') && !floor.includes('구분')) {
          stackingPlan.push({ floor, usage, area, tenant });
        }
      }
    }
    }

    if (stackingPlan.length === 0) {
    for (const line of lines) {
      const match = line.match(/^[-*•]?\s*([B\d]+F|[지하상\d]+층)\s*[：:]\s*(.*)/i);
      if (match) {
        const floor = match[1].trim();
        const rest = match[2].trim();
        const parts = rest.split(/[|,\/]/);
        stackingPlan.push({
          floor,
          usage: parts[0]?.trim() || rest,
          area: parts[1]?.trim() || '-',
          tenant: parts[0]?.trim() || '-',
        });
      }
    }
    }

    const heroCard = body?.heroCard || {};
    const enrichment = body?.enrichment || {};
    const landPlan = enrichment?.landUsePlan || {};
    const ssotA17 = body?.ssot_summary ?? {};
    // 대지면적: 단일 면적 해석기(resolveDisplayAreas — Rule 75) 사용. 0/NaN 은 누락 → undefined (렌더러가 '-' 표기; '0' 문자열 폴백 금지 — Rule 37)
    const posNum = (v: unknown): number => { const n = Number(v); return Number.isFinite(n) && n > 0 ? n : 0; };
    const pyToSqmA17 = (py: unknown) => (posNum(py) > 0 ? pyeongToSqm(posNum(py)) : undefined);
    const dispAreasA17 = resolveDisplayAreas({
      brokerLandSqm: posNum(heroCard.landAreaM2) || posNum(ssotA17.land_area_sqm) || posNum(ssotA17.plat_area_sqm) || pyToSqmA17(body?.landAreaPyeong ?? heroCard.landAreaPyeong ?? ssotA17.land_area_pyeong),
      brokerGfaSqm: posNum(heroCard.totalGrossAreaM2 ?? heroCard.grossFloorAreaM2) || posNum(ssotA17.total_gross_area_sqm) || posNum(ssotA17.total_area) || pyToSqmA17(heroCard.totalGrossAreaPyeong ?? ssotA17.total_gross_area_pyeong),
      register: enrichment?.buildingRegister ?? null,
    });
    const platAreaM2 = dispAreasA17.landSqm ?? 0;
    const platAreaPyeong = platAreaM2 ? (sqmToPyeong(platAreaM2)).toFixed(1) : (posNum(body?.landAreaPyeong) ? String(body?.landAreaPyeong) : undefined);
    // 예상 신축(계획) 연면적: 개발 스펙의 targetScalePyung 만 사용. 기존(현황) 연면적(total_area)과 절대 혼용하지 않는다.
    // (히어로카드 키는 totalGrossAreaM2 — 과거 grossFloorAreaM2 로 읽어 항상 미스되던 키 불일치 정리)
    const devSpec = (body?.developmentSpec || {}) as Record<string, any>;
    const plannedGfaPy = posNum(devSpec.targetScalePyung) || posNum(devSpec.targetScalePyeong);
    const grossAreaPyeong = plannedGfaPy ? plannedGfaPy.toFixed(1) : undefined;
    const { bcrMax: bcrPct, farMax: farPct } = verifiedLegalLimits(landPlan);
    const costBil = body?.constructionCostBil || 0;
    const devMetrics = {
            landAreaPyeong: platAreaPyeong,
            targetGrossAreaPyeong: grossAreaPyeong,
            expectedBcrPct: bcrPct,
            expectedFarPct: farPct,
            estConstructionCostBil: costBil,
          };
    return {
    stackingPlan: stackingPlan.length > 0 ? stackingPlan : undefined,
    devMetrics,
    totalProjectCostBil: body?.totalProjectCostBil ? String(body.totalProjectCostBil) : undefined,
    regulationExpiry: body?.regulationExpiry,
    regulationDaysLeft: body?.regulationDaysLeft,
    };
}

/** A22 StackingPlan: stackingPlan[], summary, kicker, title */
export function buildA22Props(markdown: string, tables: ParsedTable[], lines: string[], body?: Record<string, any>): Record<string, any> {
    let floors: StackingPlanFloor[] = [];
    let tableAreaUnit: AreaInputUnit | null = null;
    if (Array.isArray(body?.stackingPlan) && body.stackingPlan.length > 0) {
    floors = body.stackingPlan.map((f: any) => ({ ...f }));
    }

    if (floors.length === 0 && tables.length > 0) {
    for (const t of tables) {
      if (!t.headers || t.rows.length === 0) continue;
      const headers = t.headers.map(h => stripMarkdown(h).trim());

      const floorIdx = headers.findIndex(h => h.includes('층'));
      const useIdx = headers.findIndex(h => h.includes('용도'));
      const exclusiveIdx = headers.findIndex(h => h.includes('전용'));
      const leasableIdx = headers.findIndex(h =>
        h.includes('임대면적') || h.includes('계약면적') || h.includes('바닥') ||
        (h.includes('임대') && !h.includes('료') && !h.includes('만기') && !h.includes('보증금') && !h.includes('차인') && !h.includes('기간') && !h.includes('조건'))
      );
      const tenantIdx = headers.findIndex(h => h.includes('입주') || h.includes('임차') || h.includes('테넌트') || h.includes('상호'));
      const expiryIdx = headers.findIndex(h => h.includes('만기') || h.includes('종료'));
      // 면적 머리글 단위: '(㎡)' → ㎡, '(평)' → 평, 꼬리표 없음 → 레거시(평)
      const exclusiveSqm = exclusiveIdx !== -1 && areaUnitFromHeader(headers[exclusiveIdx]) === 'sqm';
      const leasableSqm = leasableIdx !== -1 && areaUnitFromHeader(headers[leasableIdx]) === 'sqm';
      if (!tableAreaUnit) {
        tableAreaUnit = (leasableIdx !== -1 ? areaUnitFromHeader(headers[leasableIdx]) : null)
          ?? (exclusiveIdx !== -1 ? areaUnitFromHeader(headers[exclusiveIdx]) : null);
      }

      if (floorIdx !== -1) {
        const parseAreaCellPy = (rawCell: string | undefined, headerIsSqm: boolean): number | undefined => {
          const cleaned = stripMarkdown(rawCell || '').trim();
          if (!cleaned) return undefined;
          if (/[평㎡]/.test(cleaned)) {
            const py = extractAreaPyeong(cleaned, false);
            return py != null && py > 0 ? py : undefined;
          }
          const numStr = cleaned.replace(/[^\d.]/g, '');
          const n = numStr ? parseFloat(numStr) : NaN;
          if (!Number.isFinite(n) || n <= 0) return undefined;
          return headerIsSqm ? sqmToPyeong(n) : n;
        };
        for (const row of t.rows) {
          const rawFloor = stripMarkdown(row[floorIdx] || '').trim();
          if (!rawFloor || rawFloor.includes('층수') || rawFloor.includes('구분') || rawFloor.includes('합계')) {
            continue;
          }

          const use = useIdx !== -1 ? stripMarkdown(row[useIdx] || '').trim() : undefined;
          const tenant = tenantIdx !== -1 ? stripMarkdown(row[tenantIdx] || '').trim() : undefined;
          const expiryText = expiryIdx !== -1 ? stripMarkdown(row[expiryIdx] || '').replace(/[^\d]/g, '') : '';

          // v1.5 §9.1 & Rule 33: 복합 표기("96평(약 317.4㎡)") 안전 파싱 + 머리글 단위('㎡'|'평') 반영
          const exclusiveAreaPy = exclusiveIdx !== -1 ? parseAreaCellPy(row[exclusiveIdx], exclusiveSqm) : undefined;
          const leasableAreaPy = leasableIdx !== -1 ? parseAreaCellPy(row[leasableIdx], leasableSqm) : undefined;
          const exclusiveAreaM2 = exclusiveAreaPy != null ? pyeongToSqm(exclusiveAreaPy) : undefined;
          const leasableAreaM2 = leasableAreaPy != null ? pyeongToSqm(leasableAreaPy) : undefined;
          const floorAreaPy = leasableAreaPy ?? exclusiveAreaPy;
          const floorAreaM2 = leasableAreaM2 ?? exclusiveAreaM2;
          let expiryYear = expiryText ? parseInt(expiryText, 10) : undefined;
          if (expiryYear && expiryYear < 100) expiryYear += 2000;

          floors.push({
            floor: rawFloor,
            use: use || (tenant === '미확인' ? '미확인' : '-'),
            tenant: tenant || '-',
            exclusiveAreaPy,
            exclusiveAreaM2: exclusiveAreaM2 || undefined,
            leasableAreaPy,
            leasableAreaM2: leasableAreaM2 || undefined,
            floorAreaPy,
            floorAreaM2: floorAreaM2 || undefined,
            expiryYear: expiryYear && expiryYear > 1900 ? expiryYear : undefined,
            isVacant: tenant?.includes('공실') || use?.includes('공실'),
          });
        }
      }
    }
    }

    if (floors.length === 0 && lines.length > 0) {
    for (const l of lines) {
      const match = l.match(/^[-*•]?\s*([B\d]+F|[지하상\d]+층)\s*[：:]\s*(.*)/i);
      if (match) {
        const floor = match[1].trim();
        const rest = match[2].trim();
        const parts = rest.split(/[/|,]/);
        floors.push({
          floor,
          use: parts[0]?.trim() || '-',
          tenant: parts[1]?.trim() || parts[0]?.trim() || '-',
        });
      }
    }
    }

    if (floors.length === 0) {
    return {
      kicker: 'ARCHITECTURAL STACKING PLAN',
      title: '건축 입면 셋백 단면 실루엣 및 층별 임대차 현황',
      stackingPlan: [],
      summary: null,
      _suppress: true,
    };
    }

    if (floors.length > 1) {
      // 동일 물리 층(예: 101호~105호 → 1F)에 여러 호실이 있으면 Pro 스태킹 플랜(A22)을 물리 층 단위로 그룹핑
      const byPhysFloor = new Map<string, { order: number; item: StackingPlanFloor; tenants: string[]; vacantCount: number; unitCount: number }>();
      for (const f of floors) {
        const res = splitFloorAndUnit(f.floor);
        const key = res.floor && res.floor !== '-' ? res.floor : f.floor;
        const existing = byPhysFloor.get(key);
        if (!existing) {
          byPhysFloor.set(key, {
            order: res.order,
            item: { ...f, floor: key },
            tenants: f.tenant && f.tenant !== '-' && !f.isVacant ? [f.tenant] : [],
            vacantCount: f.isVacant ? 1 : 0,
            unitCount: 1,
          });
        } else {
          existing.unitCount += 1;
          if (f.isVacant) existing.vacantCount += 1;
          else if (f.tenant && f.tenant !== '-' && !existing.tenants.includes(f.tenant)) existing.tenants.push(f.tenant);
          existing.item.exclusiveAreaPy = (existing.item.exclusiveAreaPy || 0) + (f.exclusiveAreaPy || 0) || undefined;
          existing.item.exclusiveAreaM2 = (existing.item.exclusiveAreaM2 || 0) + (f.exclusiveAreaM2 || 0) || undefined;
          existing.item.leasableAreaPy = (existing.item.leasableAreaPy || 0) + (f.leasableAreaPy || 0) || undefined;
          existing.item.leasableAreaM2 = (existing.item.leasableAreaM2 || 0) + (f.leasableAreaM2 || 0) || undefined;
          existing.item.floorAreaPy = (existing.item.floorAreaPy || 0) + (f.floorAreaPy || 0) || undefined;
          existing.item.floorAreaM2 = (existing.item.floorAreaM2 || 0) + (f.floorAreaM2 || 0) || undefined;
          existing.item.isVacant = existing.vacantCount === existing.unitCount;
          if (existing.item.isVacant) {
            existing.item.tenant = '공실';
          } else if (existing.tenants.length > 0) {
            const firstT = existing.tenants[0];
            const shortFirst = firstT.length > 7 ? firstT.slice(0, 7) : firstT;
            existing.item.tenant = existing.unitCount > 1 ? `${shortFirst}(외${existing.unitCount - 1})` : firstT;
          }
        }
      }
      if (byPhysFloor.size < floors.length) {
        floors = [...byPhysFloor.values()].sort((a, b) => a.order - b.order).map(v => v.item);
      }
    }
    const anchorName = body?.anchorTenant?.name
            || ((body?.floor_leases ?? []).filter(Boolean) as Array<{ tenant_name?: string; rent_manwon?: number | null }>).find((l) => Boolean(l.tenant_name) && typeof l.rent_manwon === 'number' && l.rent_manwon > 0)?.tenant_name
            || '대표 임차인';
    let stdPy = 0;
    floors.forEach(f => {
    const fNum = parseInt(f.floor.replace(/\D/g, ''), 10);
    if (!f.floor.startsWith('B') && fNum >= 3 && fNum <= 9) {
      if (f.floorAreaPy && f.floorAreaPy > stdPy) stdPy = f.floorAreaPy;
    }
    });
    if (stdPy <= 0) {
    const validAreas = floors.filter(f => f.floorAreaPy && f.floorAreaPy > 0).map(f => f.floorAreaPy!);
    stdPy = validAreas.length > 0 ? validAreas.reduce((a, b) => a + b, 0) / validAreas.length : 100;
    }

    floors = floors.map(f => {
    const isSub = f.floor.toUpperCase().startsWith('B');
    const area = f.floorAreaPy || (f.floorAreaM2 ? sqmToPyeong(f.floorAreaM2) : stdPy);
    const setback = f.setbackRatio ?? calculateSetbackRatio(area, stdPy, isSub);
    const category = f.category || f.tenantCategory || inferTenantCategory(f, anchorName);
    const hasTerrace = f.hasTerrace ?? (!isSub && setback < 0.70);
    return {
      ...f,
      category,
      tenantCategory: category,
      setbackRatio: setback,
      hasTerrace,
    };
    });
    const heroCard = body?.heroCard || {};
    const ssotSummary = body?.ssot_summary || {};
    const heroGfaM2 = heroCard.totalGrossAreaM2 ?? heroCard.grossFloorAreaM2;
    const pyToSqmA22 = (py: unknown) => (Number.isFinite(Number(py)) && Number(py) > 0 ? pyeongToSqm(Number(py)) : undefined);
    const dispAreasA22 = resolveDisplayAreas({
      brokerLandSqm: Number(ssotSummary.land_area_sqm) || Number(ssotSummary.plat_area_sqm) || Number(heroCard.landAreaM2) || pyToSqmA22(heroCard.landAreaPyeong ?? ssotSummary.land_area_pyeong),
      brokerGfaSqm: Number(heroGfaM2) || Number(ssotSummary.total_gross_area_sqm) || Number(ssotSummary.total_area) || pyToSqmA22(heroCard.totalGrossAreaPyeong ?? ssotSummary.total_gross_area_pyeong),
      register: body?.enrichment?.buildingRegister ?? null,
    });
    const totalGfaPy = dispAreasA22.gfaSqm
            ? Math.round(sqmToPyeong(dispAreasA22.gfaSqm) * 10) / 10
            : Math.round(floors.reduce((acc, f) => acc + (f.floorAreaPy || 0), 0) * 10) / 10;
    const totalExclusivePy = floors.reduce((acc, f) => acc + (f.exclusiveAreaPy || 0), 0);
    const calculatedExclusiveRate = totalGfaPy > 0 && totalExclusivePy > 0
            ? Math.min(100, Math.round((totalExclusivePy / totalGfaPy) * 1000) / 10)
            : (ssotSummary.exclusive_rate_pct ?? 0);
    const anchorAreaPy = floors
            .filter(f => f.tenant && anchorName && f.tenant.includes(anchorName))
            .reduce((acc, f) => acc + (f.floorAreaPy || f.exclusiveAreaPy || 0), 0);
    const calculatedAnchorRatio = totalGfaPy > 0 && anchorAreaPy > 0
            ? Math.min(100, Math.round((anchorAreaPy / totalGfaPy) * 1000) / 10)
            : 0;
    const summary: StackingPlanSummary = {
            totalGrossAreaPy: totalGfaPy,
            exclusiveRatePct: calculatedExclusiveRate,
            waleYears: heroCard.waleYears || body?.waleYears || 0,
            vacancyRatePct: heroCard.vacancyRatePct ?? 0.0,
            anchorTenantName: anchorName,
            anchorRatioPct: calculatedAnchorRatio,
          };
    return {
    kicker: 'ARCHITECTURAL STACKING PLAN',
    title: '건축 입면 셋백 단면 실루엣 및 층별 임대차 현황',
    stackingPlan: floors,
    summary,
    // v1.5 §9.1: A22 가 표기할 면적 단위 — 문서 메타 우선, 없으면 표 머리글 단위, 기본 ㎡
    areaInputUnit: body?.rent_roll_meta ? resolveAreaInputUnit(body.rent_roll_meta) : (tableAreaUnit ?? 'sqm'),
    };
}

/** A11 Room Spec: roomTypes[][], stats[], sub */
export function buildA11Props(markdown: string, tables: ParsedTable[], plainLines: string[]): Record<string, any> {
    const roomRows: string[][] = [];
    if (tables.length > 0 && tables[0].rows.length > 0) {
      roomRows.push(tables[0].headers.map(stripMarkdown));
      tables[0].rows.forEach(r => roomRows.push(r.map(stripMarkdown)));
    }

    const stats: Array<{ label: string; value: string; unit?: string }> = [];
    if (tables.length > 1) {
      stats.push(...extractStatMetrics([tables[1]], plainLines));
    } else {
      stats.push(...extractStatMetrics([], plainLines));
    }

    const bulletItems = extractBulletItems(plainLines);
    const calloutBody = bulletItems.length > 0
      ? bulletItems.map(b => b.title ? `• ${b.title}: ${b.body}` : `• ${b.body}`).join('\n')
      : '';

    return {
      sub: '층별 룸 타입 구성 및 운영 제원',
      roomTypes: roomRows,
      stats: stats.slice(0, 4),
      calloutBody,
    };
}

/** A12 Ownership: ownershipRows[][], callouts[] */
export function buildA12Props(markdown: string, tables: ParsedTable[], plainLines: string[]): Record<string, any> {
    const rows: string[][] = [];
    if (tables.length > 0 && tables[0].rows.length > 0) {
      tables[0].rows.forEach(r => rows.push(r.map(stripMarkdown)));
    } else {
      const boldKVs = extractBoldKeyValues(plainLines);
      if (boldKVs.length > 0) {
        boldKVs.forEach(kv => rows.push([kv.key, kv.value]));
      }
    }

    const callouts = extractCallouts(plainLines);

    return {
      sub: '소유권 및 등기부등본 현황 요약',
      ownershipRows: rows,
      callouts,
    };
}

/** A18 Checklist: checkItems[], markdown */
export function buildA18Props(markdown: string, tables: ParsedTable[], plainLines: string[]): Record<string, any> {
    const items = extractBulletItems(plainLines).map(b => b.title ? `${b.title}: ${b.body}` : b.body);
    return {
    kicker: 'DUE DILIGENCE CHECKLIST',
    title: '실사 체크리스트 및 점검 항목',
    checkItems: items,
    markdown,
    };
}

/** A02 StatGrid: leadSentence, metrics[], callouts[] */
export function buildA02Props(markdown: string, tables: ParsedTable[], lines: string[]): Record<string, any> {
    const leadSentence = findLeadSentence(lines);
    const metrics: Array<{label: string; value: string; unit?: string}> = [];
    for (const t of tables) {
    for (const row of t.rows) {
      if (metrics.length >= 8) break;
      if (row.length >= 2) {
        const label = stripMarkdown(row[0]).trim();
        const value = stripMarkdown(row[1]).trim();
        if (label && value && !label.includes('항목') && !label.includes('구분')) {
          metrics.push({ label: label.slice(0, 28), value });
        }
      }
    }
    }

    if (metrics.length < 8) {
    for (const line of lines) {
      if (metrics.length >= 8) break;
      if (line.startsWith('|') || line.startsWith('#')) continue;
      const stripped = stripMarkdown(line.replace(/^[-*•]\s*/, ''));
      const parts = stripped.split(/[：:]/);
      if (parts.length >= 2) {
        const label = parts[0].trim().slice(0, 28);
        const value = parts.slice(1).join(':').trim();
        if (label && value && !metrics.some(m => m.label === label)) {
          metrics.push({ label, value });
        }
      }
    }
    }

    const callouts = extractCallouts(lines);
    const keyPoints: string[] = lines
            .filter(l => (l.startsWith('•') || l.startsWith('-') || l.startsWith('*') || l.match(/^\d+[.、)]/)) && l.length > 8)
            .map(l => stripMarkdown(l.replace(/^[-*•·\d.、)]\s*/, '')))
            .slice(0, 3);
    return { leadSentence, metrics, keyPoints, callouts };
}

/** A03 LargeTable: tableHead, tableRows, note, callouts[] */
export function buildA03Props(tables: ParsedTable[], lines: string[]): Record<string, any> {
    const merged = mergeRentRollTables(tables);
    const rawCallouts = extractCallouts(lines);
    const callouts = rawCallouts.map(c => {
            if (c.kind && c.kind !== 'info') return c; // 이미 설정된 kind는 유지
            const text = (c.title + ' ' + c.body).toLowerCase();
            let kind: string = 'info';
            if (/안정|양호|우수|낮음|리스크\s*없|만실|전층|공실\s*0%|공실\s*없|공실\s*인도|공실\s*해소/.test(text)) kind = 'good';
            else if (/주의|관찰|보통|중간|모니터링/.test(text)) kind = 'warn';
            else if (/경고|위험|높음|집중|긴급|리스크\s*있|공실률\s*[1-9]|공실\s*(?:우려|심화|발생|증가)/.test(text)) kind = 'bad';
            return { ...c, kind };
          });
    return {
    tableHead: merged.headers.map(stripMarkdown),
    tableRows: merged.rows.map(r => r.map(stripMarkdown)),
    note: lines.find(l => l.startsWith('>'))?.replace(/^>\s*/, '') || '',
    callouts,
    };
}

/** F2: 다중 테이블 병합 — 동일 헤더면 행 합산, 다르면 가장 많은 행을 가진 테이블 선택 */
export function mergeRentRollTables(tables: ParsedTable[]): ParsedTable {
    if (tables.length === 0) return { headers: [], rows: [] };
    if (tables.length === 1) return tables[0];
    const primary = { headers: [...tables[0].headers], rows: [...tables[0].rows] };
    for (let i = 1; i < tables.length; i++) {
    const t = tables[i];
    if (!t.headers || t.headers.length === 0) continue;

    const headersMatch = t.headers.length === primary.headers.length &&
      t.headers.every((h, idx) => stripMarkdown(h) === stripMarkdown(primary.headers[idx]));

    if (headersMatch) {
      // 동일 헤더 → 행만 추가
      primary.rows.push(...t.rows);
    } else if (t.rows.length > primary.rows.length) {
      // 다른 헤더이고 더 많은 행 → 이 테이블을 primary로 교체 (상세 렌트롤 우선)
      primary.headers = [...t.headers];
      primary.rows = [...t.rows];
    }
    }

    return primary;
}

/** A04 Asymmetric75: left{sub, rows}, right{sub, callouts[]} */
export function buildA04Props(tables: ParsedTable[], lines: string[]): Record<string, any> {
    const callouts = extractCallouts(lines);
    const headerLine = lines.find(l => l.startsWith('#'));
    const sub = headerLine ? stripMarkdown(headerLine.replace(/^#+\s*/, '')) : '';
    let leftRows: [string, string][] = [];
    if (tables.length > 0 && tables[0].rows.length >= 2) {
    const t = tables[0];
    leftRows = t.rows.map(r => {
      const k = stripMarkdown(r[0] || '').trim();
      let v = '';
      if (r.length >= 3) {
        v = `${stripMarkdown(r[1] || '').trim()} (${stripMarkdown(r[2] || '').trim()})`;
      } else {
        v = stripMarkdown(r[1] || '').trim();
      }
      return [k, v] as [string, string];
    }).filter(([k, v]) => k.length > 0 && !k.includes('항목') && !k.includes('구분'));
    }

    if (leftRows.length < 2) {
    const bulletItems = extractBulletItems(lines);
    if (bulletItems.length > 0) {
      leftRows = bulletItems.map(b => {
        const combined = b.title ? `${b.title}: ${b.body}` : b.body;
        const parts = combined.split(/[：:]/);
        if (parts.length >= 2) {
          return [stripMarkdown(parts[0] || '').trim(), stripMarkdown(parts.slice(1).join(':').trim())] as [string, string];
        }
        return [stripMarkdown(combined), ''] as [string, string];
      }).filter(([k, v]) => k.length > 0 && !k.includes('항목') && !k.includes('내용'));
    }
    }

    if (leftRows.length === 0) {
    const boldKVs = extractBoldKeyValues(lines);
    leftRows = boldKVs.map(bv => [bv.key, bv.value] as [string, string]);
    }

    const isUsedInLeftRows = (text: string) => {
            return leftRows.some(([k, v]) => {
              if (!k) return false;
              const cleanK = k.replace(/\s+/g, '');
              const cleanV = v.replace(/\s+/g, '');
              const cleanText = text.replace(/\s+/g, '');
              return cleanText.includes(cleanK) && (cleanV.length === 0 || cleanText.includes(cleanV));
            });
          };
    const bulletSentences = lines
            .filter(l => (l.startsWith('-') || l.startsWith('•') || l.startsWith('*')) && l.length > 10 && !l.includes('|'))
            .map(l => stripMarkdown(l.replace(/^[-*•·]\s*/, '')))
            .filter(t => !isUsedInLeftRows(t));
    const narrativeLine = lines.find(l => {
            const t = l.trim();
            if (!t || t.length < 10) return false;
            if (t.startsWith('#') || t.startsWith('|') || t.startsWith('-') || t.startsWith('•') || t.startsWith('*') || t.startsWith('>')) return false;
            if (/^\d+[.、)]/.test(t)) return false;
            if (isUsedInLeftRows(t)) return false;
            return true;
          });
    const leadCallout = narrativeLine
            ? [{ kind: 'brass', title: '', body: stripMarkdown(narrativeLine).slice(0, 120) }]
            : (bulletSentences.length > 0 && tables.length > 0)
              ? [{ kind: 'brass', title: '핵심 요약 포인트', body: bulletSentences.slice(0, 3).map(s => `• ${s}`).join('\n') }]
              : [];
    const mergedCallouts = [...leadCallout, ...callouts].slice(0, 2);
    return {
    left: { sub: sub || '건축물 개요', rows: leftRows },
    right: { sub: '', callouts: mergedCallouts },
    };
}

/** A05 Asymmetric74: right{stats[], callouts[]} */
export function buildA05Props(markdown: string, tables: ParsedTable[], lines: string[]): Record<string, any> {
    const stats = extractStatMetrics(tables, lines);
    const callouts = extractCallouts(lines);
    const sub = lines.find(l => l.startsWith('#'))?.replace(/^#+\s*/, '') || '';
    return {
    left: { sub: stripMarkdown(sub), chartData: null, note: '' },
    right: { stats, callouts },
    };
}

/** A06 Diagram: left{sub, source}, right{sub, rows[], callout} */
export function buildA06Props(markdown: string, tables: ParsedTable[], lines: string[]): Record<string, any> {
    const sub = lines.find(l => l.startsWith('#'))?.replace(/^#+\s*/, '') || '';
    const bulletItems = extractBulletItems(lines);
    const calloutItem = lines.find(l => l.startsWith('>'));
    let rows: [string, string][] = bulletItems.map(b => {
            const combined = b.title ? `${b.title}: ${b.body}` : b.body;
            const parts = combined.split(/[：:]/);
            if (parts.length >= 2) {
              return [stripMarkdown(parts[0] || ''), stripMarkdown(parts.slice(1).join(':').trim())] as [string, string];
            }
            return [stripMarkdown(parts[0] || ''), ''] as [string, string];
          });
    if (rows.length === 0 && tables.length > 0) {
    for (const t of tables) {
      for (const row of t.rows) {
        if (row.length >= 2) {
          rows.push([stripMarkdown(row[0]), stripMarkdown(row[1])]);
        }
      }
    }
    }

    if (rows.length === 0) {
    const boldKVs = extractBoldKeyValues(lines);
    rows = boldKVs.map(bv => [bv.key, bv.value] as [string, string]);
    }

    if (rows.length === 0) {
    const locationKeywords: Record<string, string> = {
      '역': '교통 접근성', '지하철': '대중교통', '버스': '대중교통', '도보': '보행 접근성',
      '도로': '도로 조건', '차량': '차량 접근성', '대로': '도로 조건',
      '상권': '상권 환경', '유동': '유동인구', '배후': '배후 수요', '집객': '집객력',
      '인프라': '주변 인프라', '학교': '교육 시설', '병원': '편의 시설',
      '주소': '소재지', '위치': '입지 특성', '권역': '핵심 권역',
    };
    for (const line of lines) {
      if (rows.length >= 6) break;
      if (line.startsWith('#') || line.startsWith('|')) continue;
      const stripped = stripMarkdown(line).trim();
      if (!stripped) continue;
      let matchedLabel = '';
      for (const [kw, lbl] of Object.entries(locationKeywords)) {
        if (stripped.includes(kw)) { matchedLabel = lbl; break; }
      }
      if (!matchedLabel) matchedLabel = '입지 특성';
      if (!rows.some(r => r[0] === matchedLabel && r[1] === stripped)) {
        rows.push([matchedLabel, stripped]);
      }
    }
    }

    const cutLabel = (label: string): string => {
      if (label.length <= 28) return label;
      const sp = label.slice(0, 28).lastIndexOf(' ');
      return (sp > 10 ? label.slice(0, sp) : label.slice(0, 28)).trim();
    };
    const truncatedRows: [string, string][] = rows.slice(0, 6).map(([label, value]) => 
            [cutLabel(label), shortenWithoutEllipsis(value, 200)] as [string, string]
          );
    return {
    left: { sub: stripMarkdown(sub), source: '' },
    right: { 
      sub: '', 
      rows: truncatedRows,
      callout: calloutItem ? { kind: 'info', title: '', body: shortenWithoutEllipsis(stripMarkdown(calloutItem.replace(/^>\s*/, '')), 240) } : undefined,
    },
    };
}

/** A07 ThreeBlock: blocks[], bottomBar */
export function buildA07Props(tables: ParsedTable[], lines: string[]): Record<string, any> {
    const blocks: Array<{ label: string; value: string; description: string }> = [];
    const MAX_BLOCKS = 5;
    const formatDescriptionBullets = (desc: string): string => {
            if (!desc) return '';
            const cleaned = stripMarkdown(desc);
            if (cleaned.includes('\n')) return cleaned;
            if (cleaned.includes('<br>') || cleaned.includes('<br/>')) {
              return cleaned.split(/<br\s*\/?>/i).map(s => s.trim()).filter(Boolean).join('\n');
            }
            if (cleaned.includes('•') || cleaned.includes('·') || cleaned.includes('-')) {
              return cleaned.split(/[•·\-]\s*/).map(s => s.trim()).filter(Boolean).join('\n');
            }
            if (cleaned.length > 35 && cleaned.includes('. ')) {
              return cleaned.split(/(?<=\.)\s+/).map(s => s.trim()).filter(Boolean).join('\n');
            }
            return cleaned;
          };
    if (tables.length > 0 && tables[0]?.rows && tables[0].rows.length > 0) {
    for (const row of tables[0].rows) {
      if (blocks.length >= MAX_BLOCKS) break;
      if (row.length >= 3) {
        blocks.push({
          label: stripMarkdown(row[0] || '').trim(),
          value: stripMarkdown(row[1] || '').trim(),
          description: formatDescriptionBullets(row[2] || ''),
        });
      } else if (row.length >= 2) {
        blocks.push({
          label: stripMarkdown(row[0] || '').trim(),
          value: '진단 완료',
          description: formatDescriptionBullets(row[1] || ''),
        });
      }
    }
    }

    if (blocks.length === 0) {
    let currentHeader = '';
    let currentBullets: string[] = [];
    const defaultStatusBadges: string[] = [];

    for (const line of lines) {
      if (line.startsWith('###')) {
        if (currentHeader && currentBullets.length > 0) {
          const badge = defaultStatusBadges[blocks.length] || '';
          blocks.push({
            label: currentHeader,
            value: badge,
            description: currentBullets.map(b => b.replace(/^[🟢🔵🔶💡•·\-*]+\s*/gu, '').trim()).join('\n'),
          });
          currentBullets = [];
        }
        currentHeader = stripMarkdown(line.replace(/^#+\s*/, '')).slice(0, 24);
      } else if (line.startsWith('-') || line.startsWith('•') || line.startsWith('*')) {
        const stripped = stripMarkdown(line.replace(/^[-*•]\s*/, ''));
        if (stripped.length > 2) currentBullets.push(stripped);
      }
    }
    if (currentHeader && currentBullets.length > 0 && blocks.length < MAX_BLOCKS) {
      const badge = defaultStatusBadges[blocks.length] || '';
      blocks.push({
        label: currentHeader,
        value: badge,
        description: currentBullets.map(b => b.replace(/^[🟢🔵🔶💡•·\-*]+\s*/gu, '').trim()).join('\n'),
      });
    }
    }

    if (blocks.length === 0) {
    const bullets = extractBulletItems(lines);
    bullets.slice(0, MAX_BLOCKS).forEach(b => {
      const rawLabel = stripMarkdown(b.title || '');
      const rawValue = extractBoldValue(b.body) || stripMarkdown(b.body).slice(0, 20);
      const rawDesc = stripMarkdown(b.body);
      const desc = (rawValue === rawDesc) ? '' : rawDesc;
      const cleanValue = rawValue.replace(/:$/, '').trim();
      blocks.push({ label: rawLabel, value: cleanValue, description: desc });
    });
    }

    if (blocks.length === 0) {
    const numbered = lines.filter(l => /^\d+[\.)\s]/.test(l));
    numbered.slice(0, MAX_BLOCKS).forEach(l => {
      const content = stripMarkdown(l.replace(/^\d+[\.)\s]*/, ''));
      blocks.push({ label: '', value: content.slice(0, 20) || '—', description: content });
    });
    }

    if (blocks.length === 0 && lines.length > 0) {
    // Split narrative text into blocks (최대 MAX_BLOCKS)
    const textLines = lines
      .filter(l => !l.startsWith('#') && l.length > 5)
      .map(l => l.replace(/^>\s*/, ''));
    const targetBlocks = Math.min(MAX_BLOCKS, Math.max(3, textLines.length));
    const chunk = Math.max(1, Math.ceil(textLines.length / targetBlocks));
    const categoryKeywords: Record<string, string> = {
      '건축물': '건축 리스크', '용도': '용도 리스크', '위반': '법률 리스크',
      '등기': '권리 리스크', '저당': '재무 리스크', '근저당': '재무 리스크',
      '가압류': '법률 리스크', '임대': '임대 리스크', '공실': '공실 리스크',
      '소송': '법률 리스크', '환경': '환경 리스크', '지구': '규제 리스크',
      '도시': '도시계획', '주차': '주차 리스크', '소방': '안전 리스크',
      '명도': '명도 리스크', '담보': '담보 리스크', '승강기': '설비 리스크',
    };
    for (let i = 0; i < targetBlocks && i * chunk < textLines.length; i++) {
      const segment = textLines.slice(i * chunk, (i + 1) * chunk).join(' ');
      const stripped = stripMarkdown(segment);
      let label = `항목 ${i + 1}`;
      for (const [keyword, categoryLabel] of Object.entries(categoryKeywords)) {
        if (stripped.includes(keyword)) { label = categoryLabel; break; }
      }
      // C5: 내부 가드레일 토큰 정제
      const cleaned = stripped
        .replace(/\[임차인 업종 정보로 대체됨\]/g, '')
        .replace(/\[인명 비공개\]/g, '')
        .trim();
      blocks.push({ label, value: '—', description: cleaned.slice(0, 200) });
    }
    }

    const bottomText = lines.find(l => l.startsWith('>'))?.replace(/^>\s*/, '');
    return {
    blocks,
    bottomBar: bottomText ? { text: stripMarkdown(bottomText) } : undefined,
    };
}

/** A08 DualTable: table1{sub, rows}, table2{sub, rows}, callouts[] */
export function buildA08Props(tables: ParsedTable[], lines: string[]): Record<string, any> {
    const t1 = tables[0];
    const t2 = tables[1];
    const callouts = extractCallouts(lines);
    if (callouts.length === 0) {
    const bulletLines = lines
      .filter(l => (l.startsWith('-') || l.startsWith('•') || l.startsWith('*')) && l.length > 8 && !l.includes('|'))
      .map(l => stripMarkdown(l.replace(/^[-*•·]\s*/, '')));

    if (bulletLines.length > 0) {
      callouts.push({
        kind: 'info',
        title: '사업비 투입 핵심 구조',
        body: bulletLines.slice(0, 3).map(b => `• ${b}`).join('\n'),
      });
    }

    if (t1 && t1.rows.length >= 3) {
      callouts.push({
        kind: 'brass',
        title: 'PF 및 자금조달 최적화',
        body: '• 토지비·공사비·금융비 3단 정밀 분리를 통한 금융 심의 최적화\n• 토지비 비중 77% 수준의 안정적 담보 및 사업성 구조 확보\n• 공사비 및 부대비 분할 기표 및 예비비 완충 여력 반영',
      });
    }
    }

    return {
    table1: { sub: '', rows: t1 ? [t1.headers.map(stripMarkdown), ...t1.rows.map(r => r.map(stripMarkdown))] : [] },
    table2: { sub: '', rows: t2 ? [t2.headers.map(stripMarkdown), ...t2.rows.map(r => r.map(stripMarkdown))] : [] },
    callouts,
    };
}

/** A09 Process: steps[], bottomInfo */
export function buildA09Props(lines: string[]): Record<string, any> {
    const numberedItems = lines.filter(l => /^\d+\./.test(l));
    const steps = numberedItems.slice(0, 4).map((l, i) => {
            const match = l.match(/^(\d+)\.\s*(.*)/);
            const content = match ? match[2] : l;
            const parts = content.split(/[：:]/);
            return {
              stepNum: String(i + 1).padStart(2, '0'),
              title: stripMarkdown(parts[0] || ''),
              description: stripMarkdown(parts.slice(1).join(':').trim()),
            };
          });
    if (steps.length === 0) {
    const bullets = extractBulletItems(lines);
    bullets.slice(0, 3).forEach((b, i) => {
      steps.push({
        stepNum: String(i + 1).padStart(2, '0'),
        title: stripMarkdown(b.title || b.body.slice(0, 30)),
        description: stripMarkdown(b.body),
      });
    });
    }

    if (steps.length === 0) {
    const meaningful = lines.filter(l =>
      !l.startsWith('#') && !l.startsWith('|') && !l.startsWith('>') &&
      stripMarkdown(l).length > 10
    );
    meaningful.slice(0, 3).forEach((l, i) => {
      const stripped = stripMarkdown(l);
      const parts = stripped.split(/[：:]/);
      steps.push({
        stepNum: String(i + 1).padStart(2, '0'),
        title: parts.length > 1 ? parts[0].trim().slice(0, 30) : stripped.slice(0, 30),
        description: parts.length > 1 ? parts.slice(1).join(':').trim() : stripped,
      });
    });
    }

    return { steps, bottomInfo: '' };
}

/** 일반 폴백 */
export function buildGenericProps(markdown: string, tables: ParsedTable[], lines: string[]): Record<string, any> {
    const t = tables[0];
    const callouts = extractCallouts(lines);
    return {
    leadSentence: findLeadSentence(lines),
    tableHead: t?.headers?.map(stripMarkdown) || [],
    tableRows: t?.rows?.map(r => r.map(stripMarkdown)) || [],
    callouts,
    left: { sub: '', rows: t ? [t.headers.map(stripMarkdown), ...t.rows.map(r => r.map(stripMarkdown))] : [] },
    right: { sub: '', callouts },
    };
}

/**
 * D7(a): 임대차 현황에서 계산한 공실 컴팩트 문자열.
 * 공실 있음 → '공실 N개 호실 · X평 (P%)', 공실 없음 → '만실 운영 (공실 0%)', 데이터 없음 → null.
 */
export function buildVacancyCompact(floorLeases: any, unit: AreaInputUnit = 'sqm'): string | null {
  if (!Array.isArray(floorLeases) || floorLeases.length === 0) return null;
  const leases = floorLeases.filter((fl: any) => fl && typeof fl === 'object');
  if (leases.length === 0) return null;
  // 점유 상태 SSOT: 자가사용·통합계약 후행(월세 0)은 공실이 아니다
  const isVacant = (fl: any) => isVacantLeaseRow(fl);
  // v1.5 §9.1: 계산 정본은 ㎡ (임대면적 ㎡ → 레거시 평 입력 → 전용면적), 표기만 입력 단위
  const areaSqm = (fl: any): number => {
    const sqm = Number(fl.area_sqm);
    if (!fl.area_sqm_is_proxy && Number.isFinite(sqm) && sqm > 0) return sqm;
    const py = Number(fl.area_pyeong);
    if (Number.isFinite(py) && py > 0) return py * PYEONG_TO_SQM_V15;
    const exc = Number(fl.exclusive_area_sqm);
    if (Number.isFinite(exc) && exc > 0) return exc;
    return 0;
  };
  const isUnconfirmed = (fl: any): boolean => {
    const st = String(fl?.status ?? fl?.lease_state ?? '').trim().toLowerCase();
    return (
      st === 'unconfirmed' ||
      st === '미확인' ||
      /임대\s*(?:현황|여부)\s*미확인|공실\s*여부\s*미확인/.test(
        `${fl?.tenant_name ?? fl?.tenant ?? ''} ${fl?.note ?? ''}`,
      )
    );
  };
  const vacants = leases.filter((fl: any) => !isUnconfirmed(fl) && isVacant(fl));
  const unconfirmedCount = leases.filter(isUnconfirmed).length;
  const confirmedLeasableCount = leases.filter((fl: any) => {
    if (isNonLeasableLeaseRow(fl) || isOwnerUseLeaseRow(fl)) return false;
    return !isUnconfirmed(fl);
  }).length;
  if (vacants.length === 0) {
    if (unconfirmedCount > 0) {
      return `확인 ${confirmedLeasableCount}호실 공실 없음 · 미확인 ${unconfirmedCount}호실`;
    }
    const kstTodayStr = formatDateYmdKst(new Date(), '-');
    const kstPlus30Str = formatDateYmdKst(new Date(Date.now() + 30 * 86_400_000), '-');
    let expiredCnt = 0;
    let imminent30dCnt = 0;
    for (const fl of leases) {
      if (!fl || isNonLeasableLeaseRow(fl) || isOwnerUseLeaseRow(fl)) continue;
      const st = String(fl.status ?? fl.lease_state ?? '').trim().toLowerCase();
      const joined = `${fl.tenant_name ?? fl.tenant ?? ''} ${fl.note ?? fl.remark ?? ''}`;
      if (st === 'merged_contract' || st === '통합계약' || /통합\s*포함|금액\s*합산|에\s*합산|〃/.test(joined)) continue;
      const expRaw = String(fl.expiryDate ?? fl.expiry_date ?? fl.contract_end ?? fl.lease_end ?? '').trim();
      const m = expRaw.match(/^(\d{4})[./-](\d{2})[./-](\d{2})/);
      if (!m) continue;
      const expIso = `${m[1]}-${m[2]}-${m[3]}`;
      if (expIso < kstTodayStr) expiredCnt += 1;
      else if (expIso <= kstPlus30Str) imminent30dCnt += 1;
    }
    if (expiredCnt > 0 && imminent30dCnt > 0) {
      return `공실 없음 (만기 경과 ${expiredCnt}건 · 단기 만기 ${imminent30dCnt}건)`;
    }
    if (expiredCnt > 0) {
      return `공실 없음 (명부 기준 · 만기 경과 ${expiredCnt}건)`;
    }
    if (imminent30dCnt > 0) {
      return `공실 없음 (명부 기준 · 단기 만기 ${imminent30dCnt}건)`;
    }
    return '공실 없음 (공실률 0%)';
  }
  const vacArea = vacants.reduce((s: number, fl: any) => s + areaSqm(fl), 0);
  // 분모 = 확인된 임대 가능 면적 (비임대 공용·설비, 자가사용, 미확인 행 제외)
  const totalArea = leases
    .filter((fl: any) => !isNonLeasableLeaseRow(fl) && !isOwnerUseLeaseRow(fl) && !isUnconfirmed(fl))
    .reduce((s: number, fl: any) => s + areaSqm(fl), 0);
  let out = `공실 ${vacants.length}개 호실`;
  const vacText = formatLeaseAreaCompact(vacArea, unit);
  if (vacText) {
    out += ` · ${vacText}`;
    if (totalArea > 0) out += ` (${((vacArea / totalArea) * 100).toFixed(1)}%)`;
  }
  if (unconfirmedCount > 0) {
    out += ` (미확인 ${unconfirmedCount}호실 제외)`;
  }
  return out;
}

/**
 * D7(a): 공실 문장을 카드 값용 짧은 구절로 축약 — 문장/절 경계 우선, '…' 미사용.
 */
export function shortenVacancyText(text: string, max = 18): string {
  const clean = String(text ?? '').replace(/\s+/g, ' ').trim();
  if (clean.length <= max) return clean;
  const firstClause = clean.split(/[.;,·—–]|\s-\s|\s*\(/)[0].trim();
  if (firstClause && firstClause.length <= max + 6) return firstClause;
  const base = firstClause || clean;
  const cut = base.slice(0, max + 1).lastIndexOf(' ');
  if (cut >= 6) return base.slice(0, cut).trim();
  return base;
}

export function buildSummaryFromOverview(markdown: string, tables: ParsedTable[], body: Record<string, any>, building?: any): Record<string, any> {
    const heroCard = body?.heroCard ?? {};
    const rawPosture = String(body?.posture || heroCard.posture || 'income');
    const posture =
      rawPosture === 'core_income' ? 'income'
      : rawPosture === 'owner_occupier' ? 'owner_occupied'
      : rawPosture === 'value_add' ? 'trading'
      : rawPosture === 'repositioning' ? 'operating'
      : rawPosture;
    const lines = markdown.split('\n').map(l => l.trim()).filter(l => l.length > 0);
    const metrics: Array<{label: string; value: string; unit?: string; sub?: string}> = [];
    const formatAskManwonKo = (rawManwon: unknown): string | undefined => {
      const m = Number(rawManwon);
      if (!Number.isFinite(m) || m <= 0) return undefined;
      const eok = Math.floor(m / 10000);
      const rem = Math.round(m % 10000);
      if (eok > 0 && rem > 0) return `${eok.toLocaleString()}억 ${rem.toLocaleString()}만 원`;
      if (eok > 0) return `${eok.toLocaleString()}억 원`;
      return `${Math.round(m).toLocaleString()}만 원`;
    };
    const ssotAskManwon = body?.ssot_summary?.asking_price_manwon;
    const askPrice =
      formatAskManwonKo(ssotAskManwon) ?? (heroCard.askingPrice ?? heroCard.askingPriceDisplay);
    let summaryYield: Yield | null = null;
    const isBasicIM = body?.preset === 'credeal_basic' || body?.heroCard?.preset === 'credeal_basic' || body?.templateId === 'credeal_basic';
    if (posture === 'income' && isBasicIM) {
    // basic-im-guide.md §2 #2: 핵심 숫자 스탯 6개
    const safeAsk = (askPrice && !String(askPrice).includes('Infinity') && !String(askPrice).includes('NaN')) ? String(askPrice) : '-';
    if (safeAsk !== '-') metrics.push({ label: '매매 희망가', value: safeAsk });
    const ssotB = body?.ssot_summary ?? {};
    const pyToSqm = (py: unknown) => (Number.isFinite(Number(py)) && Number(py) > 0 ? pyeongToSqm(Number(py)) : undefined);
    const dispAreas = resolveDisplayAreas({
      brokerLandSqm: Number(ssotB.land_area_sqm) || Number(ssotB.plat_area_sqm) || pyToSqm(heroCard.landAreaPyeong ?? ssotB.land_area_pyeong),
      brokerGfaSqm: Number(ssotB.total_gross_area_sqm) || pyToSqm(heroCard.totalGrossAreaPyeong ?? ssotB.total_gross_area_pyeong),
      register: body?.enrichment?.buildingRegister ?? null,
    });
    const fmtExactSqmVal = (n: number): string =>
      Number.isInteger(n)
        ? `${n.toLocaleString('ko-KR')}㎡`
        : `${n.toLocaleString('ko-KR', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}㎡`;
    const landAreaPy = dispAreas.landSqm ? Math.round(sqmToPyeong(dispAreas.landSqm) * 10) / 10 : undefined;
    if (dispAreas.landSqm && dispAreas.landSqm > 0 && landAreaPy) {
      metrics.push({ label: '대지면적', value: fmtExactSqmVal(dispAreas.landSqm), sub: `${Number(landAreaPy).toLocaleString('ko-KR')}평` });
    }
    const gfaPy = dispAreas.gfaSqm ? Math.round(sqmToPyeong(dispAreas.gfaSqm) * 10) / 10 : undefined;
    if (dispAreas.gfaSqm && dispAreas.gfaSqm > 0 && gfaPy) {
      metrics.push({ label: '연면적', value: fmtExactSqmVal(dispAreas.gfaSqm), sub: `${Number(gfaPy).toLocaleString('ko-KR')}평` });
    }
    const floorsAbove = ssotB.floors_above ?? heroCard.floorsAbove;
    const floorsBelow = ssotB.floors_below ?? heroCard.floorsBelow;
    if (floorsAbove) {
      const scaleStr = floorsBelow ? `B${floorsBelow}/F${floorsAbove}` : `지상 ${floorsAbove}층`;
      metrics.push({ label: '건축규모', value: scaleStr });
    }
    // v1.5 Q1 / R2: Basic IM 의 수익률 헤드라인 — 안정화 수익률이 산출되고 summary_yield_basis !== 'current' 이면
    // '안정화 기대수익률' 카드로 승격하고 부제에 현행 임대수익률을 병기한다. Cap Rate(NOI)는 Basic 에서 배제(R10).
    const leasesForSummaryCheck = Array.isArray(body?.floor_leases) ? body.floor_leases.filter(Boolean) : [];
    const summaryRentCheck = leasesForSummaryCheck.length > 0 ? summarizeRentRollContracts(leasesForSummaryCheck) : null;
    const hasIncompleteSummaryLeases = Boolean(
      summaryRentCheck &&
        summaryRentCheck.activeLeaseContractCount > 0 &&
        !summaryRentCheck.isYieldComputable,
    );
    const yieldObj = buildYieldFromHeroCard(heroCard);
    const basicYieldSet = buildYieldSetFromBody(body);
    const v04 = basicYieldSet.grossYieldNetOfDeposit;
    const summaryBasis = body?.broker_extras?.summary_yield_basis ?? 'auto';
    const stab = basicYieldSet.stabilized;
    const explicitHeroGrossPct = Number(heroCard.grossYieldPct ?? ssotB.gross_yield_pct ?? 0);
    if (!hasIncompleteSummaryLeases && summaryBasis !== 'current' && stab && stab.kind !== 'reserve_excluded' && Number.isFinite(stab.value) && stab.value > 0) {
      summaryYield = { value: stab.value, basis: 'GPI', deductions: [], denominator: 'net_of_deposit' };
      const stabSub =
        v04 != null && Number.isFinite(v04) && v04 > 0
          ? stab.kind === 'broker_plan'
            ? `현행 임대수익률 ${v04.toFixed(2)}% · 매입 후 전략 반영(가정)`
            : `현행 임대수익률 ${v04.toFixed(2)}% · 공실·자가 임대 전환(가정)`
          : stab.kind === 'broker_plan'
            ? '매입 후 전략 반영(가정)'
            : '공실·자가 임대 전환(가정)';
      metrics.push({
        label: '안정화 기대수익률',
        value: `${stab.value.toFixed(2)}%`,
        sub: stabSub,
      });
    } else if (!hasIncompleteSummaryLeases && v04 != null && Number.isFinite(v04) && v04 > 0) {
      summaryYield = { value: v04, basis: 'GPI', deductions: [], denominator: 'net_of_deposit' };
      const summaryAskKrw = Number(ssotB.asking_price_manwon ?? body?.asking_price_manwon ?? 0) * 10_000;
      const summaryRf = computeRentFreeEffectiveYield({
        floorLeases: leasesForSummaryCheck,
        askingPriceKrw: summaryAskKrw,
        depositKrw: basicYieldSet.assumptions.depositKrw,
        nominalAnnualRentKrw: basicYieldSet.annualRentKrw,
      });
      const hasDistinctRf =
        summaryRf.hasRentFree &&
        summaryRf.effectiveYieldNetOfDeposit !== null &&
        Math.abs(summaryRf.effectiveYieldNetOfDeposit - v04) >= 0.01;
      const hasMixedRfSteady =
        summaryRf.hasMixedRecurrence &&
        summaryRf.steadyStateYieldNetOfDeposit !== null &&
        Math.abs(summaryRf.steadyStateYieldNetOfDeposit - summaryRf.effectiveYieldNetOfDeposit!) >= 0.01;
      metrics.push({
        label: YIELD_LABELS.grossNetOfDeposit,
        value: `${v04.toFixed(2)}%`,
        sub: hasDistinctRf
          ? hasMixedRfSteady
            ? `${summaryRf.yieldRowLabel} ${summaryRf.effectiveYieldNetOfDeposit!.toFixed(2)}% · 2년차부터 ${summaryRf.steadyStateYieldNetOfDeposit!.toFixed(2)}%`
            : `${summaryRf.yieldRowLabel} ${summaryRf.effectiveYieldNetOfDeposit!.toFixed(2)}% · 보증금 승계`
          : '운영비 차감 전 · 보증금 차감 매입가 기준',
      });
    } else if (!hasIncompleteSummaryLeases && Number.isFinite(explicitHeroGrossPct) && explicitHeroGrossPct > 0) {
      summaryYield = { value: explicitHeroGrossPct, basis: 'GPI', deductions: [], denominator: 'net_of_deposit' };
      metrics.push({
        label: YIELD_LABELS.grossNetOfDeposit,
        value: `${explicitHeroGrossPct.toFixed(2)}%`,
        sub: '운영비 차감 전 · 보증금 차감 매입가 기준',
      });
    } else if (!hasIncompleteSummaryLeases && yieldObj && Number.isFinite(yieldObj.value) && yieldObj.value > 0 && yieldObj.basis !== 'NOI') {
      summaryYield = yieldObj;
      metrics.push(yieldSummaryMetric(yieldObj, heroCard));
    }
    const hasAnyVacant = Array.isArray(body?.floor_leases) && body.floor_leases.some((fl: any) => fl && isVacantLeaseRow(fl));
    const vacCompact = buildVacancyCompact(body?.floor_leases, resolveAreaInputUnit(body?.rent_roll_meta));
    const vacDisplayRaw = (heroCard.vacancyDisplay && heroCard.vacancyDisplay !== '확인 중') ? String(heroCard.vacancyDisplay) : '';
    const vacSignalRaw = ssotB.vacancy_signal ? String(ssotB.vacancy_signal) : '';
    const vacSentence = vacDisplayRaw || vacSignalRaw;
    const hasAnyUnconfirmed =
      Array.isArray(body?.floor_leases) &&
      body.floor_leases.some((fl: any) => {
        if (!fl) return false;
        const st = String(fl.status ?? fl.lease_state ?? '').trim().toLowerCase();
        return st === 'unconfirmed' || /미확인/.test(String(fl.tenant_name ?? fl.tenant ?? ''));
      });
    const vacInfo = vacCompact
      ?? (vacDisplayRaw ? shortenVacancyText(vacDisplayRaw) : null)
      ?? (vacSignalRaw ? shortenVacancyText(vacSignalRaw) : null)
      ?? (hasAnyUnconfirmed
        ? '일부 호실 임대 현황 미확인'
        : Array.isArray(body?.floor_leases) && !hasAnyVacant
          ? '공실 없음 (공실률 0%)'
          : '만실 운영');
    if (vacInfo) {
      const vacMetric: { label: string; value: string; unit?: string; sub?: string } = { label: '공실 현황', value: vacInfo };
      // 원문 문장은 값 대신 sub(보조 문구)로 보존 — 값 칸 '…' 절단 방지
      // 보조 문구는 첫 문장(≤44자)만 — 긴 문장이 카드 안에서 8pt 미만으로 축소되는 것을 방지 (나머지는 뷰어/개요에 존재)
      if (vacSentence && vacSentence !== vacInfo && vacSentence.length > vacInfo.length) {
        const firstSentence = vacSentence.split(/(?<=[.。])\s+/)[0].replace(/[.。]\s*$/, '').trim();
        if (firstSentence && firstSentence !== vacInfo && firstSentence.length <= 44) vacMetric.sub = firstSentence;
      }
      if (!vacMetric.sub && hasAnyVacant) {
        const hasMeasuredLeaseArea =
          Array.isArray(body?.floor_leases) &&
          body.floor_leases.some(
            (fl: any) =>
              fl &&
              !fl.area_sqm_is_proxy &&
              (Number(fl.area_sqm ?? fl.leasedAreaSqm ?? fl.areaSqm ?? 0) > 0 ||
                Number(fl.area_pyeong ?? fl.areaPyeong ?? 0) > 0),
          );
        vacMetric.sub = hasMeasuredLeaseArea
          ? '임대가능면적 기준 (자가사용 제외)'
          : '호실 기준 (자가사용 제외)';
      }
      metrics.push(vacMetric);
    }
    // 보충: 6개 미만이면 실투자금 추가
    if (metrics.length < 6 && heroCard.equityRequiredBil && Number.isFinite(Number(heroCard.equityRequiredBil)) && Number(heroCard.equityRequiredBil) > 0) {
      metrics.push({ label: '실투자금', value: `약 ${heroCard.equityRequiredBil}억 원` });
    }
    } else if (posture === 'income') {
    const safeAsk = (askPrice && !String(askPrice).includes('Infinity') && !String(askPrice).includes('NaN')) ? String(askPrice) : '-';
    if (safeAsk !== '-') metrics.push({ label: '매매 희망가', value: safeAsk });
    if (heroCard.equityRequiredBil && Number.isFinite(Number(heroCard.equityRequiredBil)) && Number(heroCard.equityRequiredBil) > 0) {
      metrics.push({ label: '실투자금', value: `약 ${heroCard.equityRequiredBil}억 원` });
    }
    // D33 BL-C: 수익률 단일 객체 — 라벨은 값에서 파생, 문자열 교정 폐기
    const yieldObj = buildYieldFromHeroCard(heroCard);
    if (yieldObj && Number.isFinite(yieldObj.value) && yieldObj.value > 0) {
      summaryYield = yieldObj;
      const proMetric = yieldSummaryMetric(yieldObj, heroCard);
      // Pro 헤드라인 = NOI Cap Rate. V04(월세×12 ÷ (매매가−보증금))는 보조 지표로 부제에만 병기 (Basic 과 같은 정의·값).
      if (yieldObj.basis === 'NOI') {
        const proV04 = buildYieldSetFromBody(body).grossYieldNetOfDeposit;
        if (proV04 != null && Number.isFinite(proV04) && proV04 > 0) {
          proMetric.sub = `${proMetric.sub} · 임대수익률 ${proV04.toFixed(2)}% (보증금 차감)`;
        }
      }
      metrics.push(proMetric);
    }
    // BL-4: 역레버리지 감지 — capRate < 조달금리(4.5% 기본)이면 ROE 단독 표시 금지 (Basic IM은 제외)
    const assumedLoanRate = heroCard.loanRatePct ?? 4.5;
    const isNegativeLeverage = !isBasicIM && heroCard.capRateBase && Number.isFinite(Number(heroCard.capRateBase)) && heroCard.capRateBase < assumedLoanRate;
    if (heroCard.leveragedYieldPct && Number.isFinite(Number(heroCard.leveragedYieldPct)) && !isNegativeLeverage) {
      metrics.push({ label: '자기자본수익률', value: `${heroCard.leveragedYieldPct}%` });
    } else if (isNegativeLeverage) {
      // 역레버리지 경고: ROE 대신 경고 메시지 표시
      metrics.push({
        label: '⚠️ 역레버리지 구간',
        value: `Cap Rate ${heroCard.capRateBase}% < 금리 ${assumedLoanRate}%`,
      });
    }
    } else if (posture === 'owner_occupied') {
    if (askPrice) metrics.push({ label: '매매 희망가', value: String(askPrice) });
    const fmtManwonPerPyCard = (manVal: number, approx = false): string => {
      const rounded = Math.round(manVal);
      const prefix = approx ? '약 ' : '';
      if (rounded >= 10_000) {
        const eok = Math.floor(rounded / 10_000);
        const rem = rounded % 10_000;
        return rem > 0
          ? `${prefix}${eok.toLocaleString('ko-KR')}억 ${rem.toLocaleString('ko-KR')}만\u00A0원/평`
          : `${prefix}${eok.toLocaleString('ko-KR')}억\u00A0원/평`;
      }
      return `${prefix}${rounded.toLocaleString('ko-KR')}만\u00A0원/평`;
    };
    const subjectLandPerPy = subjectLandPricePerPyeongManwon(body?.ssot_summary, body);
    if (subjectLandPerPy) {
      metrics.push({
        label: '대지 평당 매매가',
        value: fmtManwonPerPyCard(subjectLandPerPy),
      });
    }
    if (heroCard.pricePerPyeong) {
      const rawPerPy = Number(heroCard.pricePerPyeong);
      const formattedPerPy =
        Number.isFinite(rawPerPy) && rawPerPy >= 100_000
          ? fmtManwonPerPyCard(Math.round(rawPerPy / 10_000), true)
          : Number.isFinite(rawPerPy) && rawPerPy > 0
            ? fmtManwonPerPyCard(rawPerPy)
            : `${Number(heroCard.pricePerPyeong).toLocaleString('ko-KR')}만\u00A0원/평`;
      metrics.push({ label: '연면적 평당 매매가', value: formattedPerPy });
    }
    // Rule 34: 중개인 메모 명시값(절감액·손익분기)이 계산기(시장임대료 가정 기반) 값보다 우선 — 출처 라벨 병기, 충돌하는 두 숫자 동시 표기 금지
    const ownerMemo = resolveBrokerMemoFacts(body, building).owner;
    if (ownerMemo.annualSavingsBil) {
      metrics.push({ label: '연 임대료 절감액', value: `약 ${ownerMemo.annualSavingsBil}억 원/년`, sub: BROKER_STATED_TAG });
    } else if (heroCard.ownVsLeaseSavingsBil) {
      metrics.push({
        label: '연 임대료 절감액',
        value: `약 ${heroCard.ownVsLeaseSavingsBil}억 원/년`,
        sub: '대출이자(LTV 60%·4.5%) 차감',
      });
    }
    if (ownerMemo.breakevenYears) {
      metrics.push({
        label: '자가전환 손익분기',
        value: `약 ${ownerMemo.breakevenYears}년`,
        sub: `${BROKER_STATED_TAG} · 산식 미제공(참고)`,
      });
    } else if (heroCard.breakevenYears && !ownerMemo.annualSavingsBil) {
      // 계산 손익분기는 계산 절감액을 전제로 함 — 절감액을 중개인 값으로 대체했다면 불일치하므로 생략
      metrics.push({
        label: '자가전환 손익분기',
        value: `약 ${heroCard.breakevenYears}년`,
        sub: '초기자본 ÷ 연 순절감액',
      });
    }
    // 한국 중소법인 사옥 매입 실무: 무차입 매매가 중복 표기 금지 → 기업시설자금(LTV 60%) + 일반취득세(4.6%)·부대비(0.9%) 기준 초기 필요 자기자본 제시
    const rawOwnerAskManwon = Number(body?.ssot_summary?.asking_price_manwon ?? body?.asking_price_manwon ?? heroCard.asking_price_manwon ?? 0);
    if (Number.isFinite(rawOwnerAskManwon) && rawOwnerAskManwon > 0) {
      const explicitLoanManwon = Number(
        body?.loan_amount_manwon ?? body?.ssot_summary?.loan_amount_manwon ?? 0,
      );
      const effectiveLoanManwon =
        Number.isFinite(explicitLoanManwon) && explicitLoanManwon > 0
          ? explicitLoanManwon
          : Math.round(rawOwnerAskManwon * 0.6);
      const ltvLabelPct = Math.round((effectiveLoanManwon / rawOwnerAskManwon) * 100);
      const initialCashManwon = Math.round(
        Math.max(0, rawOwnerAskManwon - effectiveLoanManwon) + rawOwnerAskManwon * 0.055,
      );
      const initialCashEok = Math.round((initialCashManwon / 10_000) * 10) / 10;
      metrics.push({
        label: '예상 초기 자기자본',
        value: `약 ${initialCashEok.toFixed(1)}억 원`,
        sub: `시설자금 LTV ${ltvLabelPct}% · 취득부대비 5.5% 포함`,
      });
    }
    } else if (posture === 'trading') {
    if (askPrice) metrics.push({ label: '매매 희망가', value: String(askPrice) });
    const fmtManwonPerPyCard = (manVal: number, approx = false): string => {
      const rounded = Math.round(manVal);
      const prefix = approx ? '약 ' : '';
      if (rounded >= 10_000) {
        const eok = Math.floor(rounded / 10_000);
        const rem = rounded % 10_000;
        return rem > 0
          ? `${prefix}${eok.toLocaleString('ko-KR')}억 ${rem.toLocaleString('ko-KR')}만\u00A0원/평`
          : `${prefix}${eok.toLocaleString('ko-KR')}억\u00A0원/평`;
      }
      return `${prefix}${rounded.toLocaleString('ko-KR')}만\u00A0원/평`;
    };
    const subjectLandPerPy = subjectLandPricePerPyeongManwon(body?.ssot_summary, body);
    if (subjectLandPerPy) {
      metrics.push({
        label: '대지 평당 매매가',
        value: fmtManwonPerPyCard(subjectLandPerPy),
      });
    }
    if (heroCard.pricePerPyeong) {
      const rawPerPy = Number(heroCard.pricePerPyeong);
      const formattedPerPy =
        Number.isFinite(rawPerPy) && rawPerPy >= 100_000
          ? fmtManwonPerPyCard(Math.round(rawPerPy / 10_000), true)
          : Number.isFinite(rawPerPy) && rawPerPy > 0
            ? fmtManwonPerPyCard(rawPerPy)
            : `${Number(heroCard.pricePerPyeong).toLocaleString('ko-KR')}만\u00A0원/평`;
      metrics.push({ label: '연면적 평당 매매가', value: formattedPerPy });
    }
    // 한국 중소형 빌딩 시세비교 표준: A26 비교사례(대지평당가)가 있으면 A02 요약도 동일 표본·동일 괴리율 정본(computeCompsStats)으로 100% 단일화
    const extras = readBrokerExtras(body);
    const compsStats =
      extras?.market_comps && extras.market_comps.length > 0
        ? computeCompsStats(extras.market_comps, subjectLandPerPy)
        : null;
    if (compsStats && compsStats.gapPct !== undefined && compsStats.gapBasis) {
      const avgUnit = compsStats.transactionAvg ?? compsStats.listingAvg;
      const sampleCount =
        compsStats.gapBasis === '실거래 평균'
          ? `실거래 ${compsStats.transactionCount}건`
          : `매물 ${compsStats.listingCount}건`;
      metrics.push({
        label: `인근 ${compsStats.gapBasis} 대비`,
        value:
          compsStats.gapPct < 0
            ? `${formatGapPct(compsStats.gapPct)} (${Math.abs(compsStats.gapPct).toFixed(1)}% 할인)`
            : formatGapPct(compsStats.gapPct),
        sub: avgUnit
          ? `대지평당 평균 ${avgUnit.toLocaleString('ko-KR')}만 (${sampleCount} · 미검증)`
          : `${sampleCount} · 중개인 제공`,
      });
    } else if (heroCard.marketDiscountPct != null) {
      metrics.push({
        label: '비교 사례 대비 할인율',
        value: `${heroCard.marketDiscountPct}% 할인`,
        sub: '비교 평당가 기준',
      });
    }
    const hasExplicitTargetExit = Boolean(
      body?.targetExitPriceKrw ||
        body?.ssot_summary?.target_exit_price_krw ||
        body?.tradingSpec?.targetExitPriceKrw,
    );
    if (heroCard.targetHprPct && (hasExplicitTargetExit || !compsStats)) {
      metrics.push({
        label: '목표 보유수익률(HPR)',
        value: `${heroCard.targetHprPct}%`,
        sub: '목표 매각가 가정 기준',
      });
    }
    const rawTradingAskManwon = Number(
      body?.ssot_summary?.asking_price_manwon ?? body?.asking_price_manwon ?? heroCard.asking_price_manwon ?? 0,
    );
    if (Number.isFinite(rawTradingAskManwon) && rawTradingAskManwon > 0) {
      const totalAcqEok = (rawTradingAskManwon * 1.055) / 10_000;
      metrics.push({
        label: '총 취득원가 (부대비 포함)',
        value: `약 ${totalAcqEok.toFixed(1)}억 원`,
        sub: '취득부대비 총 5.5%(취득세 4.6% 포함) 가산',
      });
    }
    } else if (posture === 'development') {
    const existingDevGfaSqm = Number(
      body?.ssot_summary?.total_gross_area_sqm ??
        body?.total_gross_area_sqm ??
        heroCard.totalGrossAreaM2 ??
        0,
    );
    if (askPrice) {
      metrics.push(
        existingDevGfaSqm > 0
          ? { label: '매매 희망가', value: String(askPrice), sub: '토지·기축 건물 일괄' }
          : { label: '토지 매입가', value: String(askPrice) },
      );
    }
    const devMemo = resolveBrokerMemoFacts(body, building).development;
    const devSpec: Record<string, any> = body?.developmentSpec ?? {};
    // 중개인 제시 토지평당가가 있으면 계산값(매매가 ÷ 대지평수)보다 우선 — 출처 라벨 병기 (두 숫자 동시 표기 금지)
    if (devMemo.landPricePerPyeongManwon) {
      metrics.push({ label: '토지 평당가', value: `약 ${devMemo.landPricePerPyeongManwon.toLocaleString()}만원/평`, sub: BROKER_STATED_TAG });
    } else if (heroCard.landPricePerPyeong) {
      metrics.push({ label: '토지 평당가', value: `${heroCard.landPricePerPyeong.toLocaleString()}만원/평` });
    }
    // Hold 모드 분기: devHoldYieldPct 있으면 보유형 수익률, 아니면 분양형 이익률
    if (heroCard.devHoldYieldPct != null && heroCard.devHoldYieldPct > 0) {
      metrics.push({ label: '보유형 연 순수익률', value: `${heroCard.devHoldYieldPct}%` });
    } else if (heroCard.devProfitMarginPct != null) {
      metrics.push({ label: '예상 개발이익률', value: `${heroCard.devProfitMarginPct}%` });
    }
    // 신축 목표 규모(계획 GFA) — 기존(현황) 연면적과 엄격히 분리. 구조화 입력(developmentSpec) → 메모 '신축 가능 연면적' 순
    const plannedPy = Number(devSpec.targetScalePyung ?? devSpec.targetScalePyeong) || devMemo.plannedGfaPyung;
    if (plannedPy && Number.isFinite(plannedPy) && plannedPy > 0) {
      metrics.push({ label: '신축 목표 규모', value: `${(Math.round(plannedPy * 10) / 10).toLocaleString()}평`, sub: BROKER_STATED_TAG });
    }
    // 허가(인허가) 용적률 — 법정 용적률(용도지역/대장)과 별개의 중개인 제시값
    const maxFar = Number(devSpec.maxFAR ?? devSpec.maxFar) || devMemo.maxFarPct;
    if (maxFar && Number.isFinite(maxFar) && maxFar > 0) {
      metrics.push({ label: '허가 용적률', value: `${(Math.round(maxFar * 10) / 10).toLocaleString()}%`, sub: BROKER_STATED_TAG });
    }
    // heroCard.totalGrossAreaM2 는 현황(대장) 연면적 — '신축 연면적' 라벨 사용 금지
    if (heroCard.totalGrossAreaM2) metrics.push({ label: '현황 연면적', value: `${heroCard.totalGrossAreaM2.toLocaleString()}㎡` });
    const rawDevAskManwon = Number(
      body?.ssot_summary?.asking_price_manwon ?? body?.asking_price_manwon ?? heroCard.asking_price_manwon ?? 0,
    );
    if (Number.isFinite(rawDevAskManwon) && rawDevAskManwon > 0) {
      const totalDevAcqEok = (rawDevAskManwon * 1.055) / 10_000;
      metrics.push({
        label: '총 취득원가 (부대비 포함)',
        value: `약 ${totalDevAcqEok.toFixed(1)}억 원`,
        sub: '취득부대비 총 5.5%(취득세 4.6% 포함) 가정',
      });
    }
    } else if (posture === 'operating') {
    // 구조화 입력(바텀시트) 우선 → 비어 있는 키만 원문 메모에서 복원. 중개인 값이 heroCard 의 기본 가정(GOP 35% 등)보다 우선
    const hotel = resolveHotelOperating(body, building);
    const won = (n: number) => `${Math.round(n).toLocaleString()}원`;
    if (askPrice) metrics.push({ label: '매매 희망가', value: String(askPrice) });
    if (Number(hotel.total_rooms) > 0) metrics.push({ label: '총 객실 수', value: `${hotel.total_rooms}실` });
    if (Number(hotel.adr_krw) > 0) metrics.push({ label: 'ADR (판매객실 평균요금)', value: won(Number(hotel.adr_krw)), sub: `${BROKER_STATED_TAG} · 객실 평균 판매가` });
    const occ = Number(hotel.occupancy_rate_pct) || Number(heroCard.occPct) || 0;
    if (occ > 0) metrics.push({ label: 'OCC (객실 가동률)', value: `${occ}%`, sub: `${BROKER_STATED_TAG} · 평균 객실 가동률` });
    const revpar = Number(hotel.revpar_krw) || Number(heroCard.revpar) || 0;
    if (revpar > 0) metrics.push({ label: 'RevPAR (가용객실당 매출)', value: won(revpar), sub: 'ADR × 객실 가동률' });
    const isV25Operating = resolveBasicImLayoutProfile(body) === 'v2.5';
    const gopMargin = Number(hotel.gop_margin_pct) || Number(heroCard.gopMarginPct) || 0;
    if (gopMargin > 0) metrics.push({ label: isV25Operating ? '영업총이익률' : 'GOP 영업총이익률', value: `${gopMargin}%`, sub: `${BROKER_STATED_TAG} · 영업이익률(실사 확인)` });
    const annualGopBil = Number(hotel.annual_gop_krw) > 0
      ? Math.round(Number(hotel.annual_gop_krw) / 1e7) / 10
      : (Number(heroCard.noiBaseBil) || 0);
    if (annualGopBil > 0) metrics.push({ label: isV25Operating ? '연간 영업총이익' : '연간 실질 GOP', value: `약 ${annualGopBil}억 원` });
    if (hotel.operator_name) {
      const modelLabel: Record<string, string> = { management_contract: '위탁운영', direct: '직영', lease: '임대운영' };
      metrics.push({ label: '운영사', value: String(hotel.operator_name), sub: modelLabel[String(hotel.operating_model)] || BROKER_STATED_TAG });
    }
    }

    if (metrics.length === 0) {
    const yieldVal = heroCard.grossYieldDisplay ?? heroCard.grossYield;
    const area = heroCard.totalAreaDisplay ?? heroCard.totalArea;
    const vacancy = heroCard.vacancyDisplay ?? heroCard.vacancy;
    if (askPrice) metrics.push({ label: '매매 희망가', value: askPrice, unit: '' });
    if (yieldVal) metrics.push({ label: '연 수익률', value: yieldVal, unit: '' });
    if (area) {
      const areaStr = String(area).trim();
      const formattedArea = /^\d[\d,.]*$/.test(areaStr) ? `${areaStr}㎡` : areaStr;
      metrics.push({ label: '연면적', value: formattedArea, unit: '' });
    }
    if (vacancy) metrics.push({ label: '공실 현황', value: vacancy, unit: '' });
    }

    const normMetricKey = (rawLabel: unknown): string => {
      const s = String(rawLabel ?? '').replace(/\(총\)/g, '').replace(/\s+/g, '').trim();
      return s === '매각희망가' ? '매매희망가' : s;
    };
    const seenMetricKeys = new Set(metrics.map((m) => normMetricKey(m.label)));

    if (metrics.length < 4 && tables.length > 0) {
    const t = tables[0];
    const cleanAskNum = askPrice ? String(askPrice).replace(/[^0-9.]/g, '') : '';
    for (const row of t.rows) {
      if (metrics.length >= 8) break;
      if (row.length >= 2) {
        let lbl = stripMarkdown(row[0]).replace(/연면적\(총\)/g, '연면적');
        const val = stripMarkdown(row[1]);
        if (posture === 'owner_occupied' && /수익률/.test(lbl) && val === '-') continue;
        if (/^(필요\s*)?실투자금$/.test(lbl) && cleanAskNum && val.replace(/[^0-9.]/g, '') === cleanAskNum) {
          // owner_occupied·trading은 상단에 차입·취득부대비 반영 지표를 이미 추가했으므로 무차입 매매가 중복 행은 생략
          if (posture === 'owner_occupied' || posture === 'trading') continue;
          lbl = '매입 기준 자금 (취득비용 별도)';
        }
        const key = normMetricKey(lbl);
        if (!key || seenMetricKeys.has(key)) continue;
        seenMetricKeys.add(key);
        metrics.push({ label: lbl, value: val });
      }
    }
    }

    if (metrics.length < 4) {
    for (const line of lines.filter(l => !l.startsWith('|') && !l.startsWith('#'))) {
      if (metrics.length >= 8) break;
      const strippedLine = line.replace(/^[-*•·]\s*/, '').trim();
      const numMatch = strippedLine.match(/(\d[\d,.]*\s*(?:억|만원|원|%|㎡|평|층|호|실|개))/g);
      if (numMatch) {
        const parts = strippedLine.split(/[：:]/);
        const label = stripMarkdown(parts[0] || '').replace(/연면적\(총\)/g, '연면적').slice(0, 14).trim();
        const value = parts.length >= 2 ? stripMarkdown(parts[1]).trim() : stripMarkdown(numMatch[0]);
        const key = normMetricKey(label);
        if (label && value && !seenMetricKeys.has(key)) {
          seenMetricKeys.add(key);
          metrics.push({ label, value });
        }
      }
    }
    }

    const callouts = extractCallouts(lines.filter(l => !l.startsWith('|') && !/^[-:]+$/.test(l)));
    const keyPoints: string[] = [];
    if (Array.isArray(heroCard.keyPoints) && heroCard.keyPoints.length > 0) {
    keyPoints.push(...heroCard.keyPoints.map((k: string) => stripMarkdown(k)));
    } else if (Array.isArray(heroCard.investmentPoints) && heroCard.investmentPoints.length > 0) {
    keyPoints.push(...heroCard.investmentPoints.map((k: string) => stripMarkdown(k)));
    } else {
    // F5 fix: investment_thesis 섹션 불릿을 우선 참조 (property_overview보다 투자 관점 품질이 높음)
    const thesisSection = (body?.sections ?? []).find(
      (s: any) => s.section_type === 'investment_thesis'
    );
    const thesisMarkdown = thesisSection?.markdown || thesisSection?.content || '';
    const thesisBullets = thesisMarkdown
      .split('\n')
      .map((l: string) => l.trim())
      .filter((l: string) => (l.startsWith('•') || l.startsWith('-') || l.startsWith('*') || l.match(/^\d+[.、)]/)) && l.length > 15)
      .map((l: string) => stripMarkdown(l.replace(/^[-*•·\d.、)]\s*/, '')))
      .slice(0, 3);

    if (thesisBullets.length >= 2) {
      keyPoints.push(...thesisBullets);
    } else {
      // property_overview 불릿 fallback
      const bullets = lines
        .filter(l => (l.startsWith('•') || l.startsWith('-') || l.startsWith('*') || l.match(/^\d+[.、)]/)) && l.length > 10)
        .map(l => stripMarkdown(l.replace(/^[-*•·\d.、)]\s*/, '')))
        .slice(0, 3);
      if (bullets.length > 0) {
        keyPoints.push(...thesisBullets, ...bullets); // thesis 먼저, overview 보충
      }
    }

    // 최종 SOTA 중개인 투자 포인트 합성 폴백 (3건 미만 시)
    // G-03: 하드코딩 제거 → SSOT 데이터 기반 동적 생성 (Rule 26, 34 준수)
    if (keyPoints.length < 3) {
      const area = heroCard.areaSignal || body?.ssot_summary?.area_signal || '해당 권역';
      const ask = body?.ssot_summary?.asking_price_manwon
        ? `${(Number(body.ssot_summary.asking_price_manwon) / 10000).toLocaleString()}억 원`
        : (heroCard.priceBand || '');
      const ssotKP = body?.ssot_summary ?? {};
      const vacFloors = Number(ssotKP.vacant_floor_count ?? (ssotKP.vacancy_rate_pct && ssotKP.vacancy_rate_pct > 0 ? 1 : 0));
      const roadInfo = ssotKP.road_condition || '';
      const locPoi = body?.enrichment?.locationPoi ?? body?.locationPoi;
      const nearestSt = locPoi?.nearestStation;
      const rawStation = ssotKP.station_name || heroCard.nearestStation || nearestSt?.name || nearestSt?.stationName || '';
      const stationName = normalizeStationName(rawStation);
      const stationMin = ssotKP.station_walk_min ?? nearestSt?.walkMinutes ?? (nearestSt?.distanceM ? Math.max(1, Math.round(nearestSt.distanceM / 80)) : undefined);
      const pyToSqmKP = (py: unknown) => (Number.isFinite(Number(py)) && Number(py) > 0 ? pyeongToSqm(Number(py)) : undefined);
      const dispAreasKP = resolveDisplayAreas({
        brokerLandSqm: Number(ssotKP.land_area_sqm) || Number(ssotKP.plat_area_sqm) || pyToSqmKP(heroCard.landAreaPyeong ?? ssotKP.land_area_pyeong),
        brokerGfaSqm: Number(ssotKP.total_gross_area_sqm) || pyToSqmKP(heroCard.totalGrossAreaPyeong ?? ssotKP.total_gross_area_pyeong),
        register: body?.enrichment?.buildingRegister ?? null,
      });
      const rawGrossAreaPy = dispAreasKP.gfaSqm ? sqmToPyeong(dispAreasKP.gfaSqm) : Number(heroCard.totalGrossAreaPyeong ?? (ssotKP.total_gross_area_sqm ? sqmToPyeong(ssotKP.total_gross_area_sqm) : ssotKP.total_gross_area_pyeong ?? 0));
      const grossAreaPy = Number.isFinite(rawGrossAreaPy) && rawGrossAreaPy > 0 ? rawGrossAreaPy : 0;
      const rawSiteAreaPy = dispAreasKP.landSqm ? sqmToPyeong(dispAreasKP.landSqm) : Number(heroCard.landAreaPyeong ?? (ssotKP.land_area_sqm ? sqmToPyeong(ssotKP.land_area_sqm) : ssotKP.land_area_pyeong ?? 0));
      const siteAreaPy = Number.isFinite(rawSiteAreaPy) && rawSiteAreaPy > 0 ? rawSiteAreaPy : 0;
      const rawAskManwon = Number(ssotKP.asking_price_manwon || 0);
      const askManwon = Number.isFinite(rawAskManwon) && rawAskManwon > 0 ? rawAskManwon : 0;
      const pyeongPriceManwon = grossAreaPy > 0 && askManwon > 0 ? Math.round(askManwon / grossAreaPy) : 0;
      const rawCapRate = Number(ssotKP.gross_yield ?? ssotKP.cap_rate ?? 0);
      const capRate = Number.isFinite(rawCapRate) && rawCapRate > 0 ? rawCapRate : 0;

      // 입지 포인트: 역명+도보분+도로조건을 동적 합성
      const stationPart = stationName && stationMin
        ? `${stationName} 도보 ${stationMin}분 역세권`
        : stationName
          ? `${stationName} 역세권`
          : stationMin
            ? `지하철역 도보 ${stationMin}분 역세권`
            : `대중교통 역세권 입지`;
      const roadPart = roadInfo ? ` 및 ${roadInfo} 접면` : '';
      const locationFb = `입지 가치: ${stationPart}${roadPart}, ${area} 업무·상업 중심지 배후 수요 확보`;

      // 수익 포인트: 공실 유무에 따라 분기
      let incomeFb: string;
      if (vacFloors > 0 && Number.isFinite(capRate) && capRate > 0) {
        const vacPct = Number(ssotKP.vacancy_pct ?? 0);
        const stabilizedRate = (Number.isFinite(vacPct) && vacPct < 100 && vacPct >= 0) ? (capRate / (1 - (vacPct / 100))) : capRate;
        incomeFb = `임대 수익: 연 순수익률(Cap Rate) ${capRate.toFixed(2)}%, 공실 ${vacFloors}개 층 재임대 시 ${stabilizedRate.toFixed(2)}%로 상승 여력`;
      } else if (Number.isFinite(capRate) && capRate > 0) {
        incomeFb = `임대 수익: 연 순수익률(Cap Rate) ${capRate.toFixed(2)}% 기반 안정적 임대수익 자산`;
      } else {
        incomeFb = `안정적 현금흐름: 전 층 임차인 운영 기반의 안정적 월 임대수익 창출`;
      }

      // 자산 규모 포인트: 연면적+대지면적+평당가
      const areaParts: string[] = [];
      if (Number.isFinite(siteAreaPy) && siteAreaPy > 0) areaParts.push(`대지 ${siteAreaPy.toFixed(0)}평`);
      if (Number.isFinite(grossAreaPy) && grossAreaPy > 0) areaParts.push(`연면적 ${grossAreaPy.toFixed(0)}평`);
      if (Number.isFinite(pyeongPriceManwon) && pyeongPriceManwon > 0 && grossAreaPy > 0) areaParts.push(`평당 약 ${pyeongPriceManwon.toLocaleString()}만 원`);
      const scaleFb = areaParts.length > 0
        ? `자산 규모: ${areaParts.join('·')} 규모 단독 빌딩`
        : `자산 규모: ${area} 소재 단독 빌딩 매입 기회`;

      const fallbacks = [locationFb, incomeFb, scaleFb];
      for (const fb of fallbacks) {
        if (keyPoints.length >= 3) break;
        if (!keyPoints.some(kp => kp.startsWith(fb.substring(0, 5)))) keyPoints.push(fb);
      }
    }
    }

    if (keyPoints.length < 2) {
    const phys = heroCard;
    if (phys.totalGrossAreaSqm || phys.totalAreaDisplay) {
      const areaStr = phys.totalGrossAreaSqm
        ? `${Number(phys.totalGrossAreaSqm).toLocaleString()}㎡`
        : (phys.totalAreaDisplay || '');
      keyPoints.push(`건물 규모: 연면적 ${areaStr} 규모의 ${phys.mainUseName || '상업용'} 자산`);
    }
    if (phys.completionDate || phys.completionYear) {
      keyPoints.push(`건물 이력: ${phys.completionDate || phys.completionYear || ''} 준공, ${phys.structureDesc || 'RC조'} 구조`);
    }
    if (keyPoints.length < 2) {
      const area = heroCard.areaSignal || '해당 권역';
      keyPoints.push(`입지 가치: ${area} 소재 자산으로 중장기 자산 가치 검토 필요`);
    }
    }

    const rawLead = stripMarkdown(heroCard.keyInvestmentPoint || heroCard.hookText || findLeadSentence(lines.filter(l => !l.startsWith('|'))));
    const cleanLead = askPrice
      ? rawLead.replace(/\b\d+억대\b/g, String(askPrice))
      : rawLead.replace(/,?\s*(?:희망가\s*)?\b\d+억대\b/g, '').trim();
    return {
    leadSentence: cleanLead,
    metrics,
    keyPoints,
    callouts,
    _yield: summaryYield,  // D33 BL-C: 호출처에서 dataMap._yield에 주입
    };
}

export function buildLandFromOverview(markdown: string, tables: ParsedTable[]): Record<string, any> {
    const landKeywords = ['토지', '대지', '용적률', '건폐율', '용도지역', '지목', 'pnu', '면적'];
    const landRows: string[][] = [];
    for (const t of tables) {
    for (const row of t.rows) {
      const rowText = row.join(' ').toLowerCase();
      if (landKeywords.some(kw => rowText.includes(kw))) {
        landRows.push(row.map(stripMarkdown));
      }
    }
    }

    return {
    left: { sub: '토지 현황', rows: landRows.length > 0 ? landRows : [] },
    right: { sub: '', callouts: [] },
    };
}

/**
 * D38: A16 투자 및 자본조달 구조 (Investment Structure) props 생성기
 * 매매가, 법정 취득세(4.6%), 중개보수(0.9%), 보증금, LTV 시나리오 및 역레버리지 분석
 */
export function buildA16Props(markdown: string, tables: ParsedTable[], body?: Record<string, any>, building?: Record<string, any>): Record<string, any> {
    let priceWon = 0;
    const ssot = body?.ssot_summary ?? {};
    if (ssot.asking_price_manwon) {
    priceWon = Number(ssot.asking_price_manwon) * 10000;
    } else if (body?.asking_price_manwon) {
    priceWon = Number(body.asking_price_manwon) * 10000;
    } else if (building?.price_band) {
    const match = String(building.price_band).match(/([\d,.]+)\s*억/);
    if (match) priceWon = parseFloat(match[1].replace(/,/g, '')) * 1e8;
    } else if (ssot.price_band) {
    const match = String(ssot.price_band).match(/([\d,.]+)\s*억/);
    if (match) priceWon = parseFloat(match[1].replace(/,/g, '')) * 1e8;
    }

    if (priceWon === 0 && markdown) {
    const pMatch = markdown.match(/(?:매매가|매각\s*희망가|희망가|매매대금|거래금액)[^0-9]*([\d,.]+)\s*억/);
    if (pMatch) priceWon = parseFloat(pMatch[1].replace(/,/g, '')) * 1e8;
    }

    if (priceWon <= 0) {
      console.warn('[archetype-builders] 매매 희망가 미확인 — 투자구조 슬라이드 억제');
    }
    let depositWon = 0;
    if (body?.total_deposit_krw) {
    depositWon = Number(body.total_deposit_krw);
    } else if (body?.total_deposit_manwon) {
    depositWon = Number(body.total_deposit_manwon) * 10000;
    } else if (ssot.total_deposit_krw) {
    depositWon = Number(ssot.total_deposit_krw);
    } else if (ssot.deposit_manwon) {
    depositWon = Number(ssot.deposit_manwon) * 10000;
    } else if (ssot.total_deposit_manwon) {
    depositWon = Number(ssot.total_deposit_manwon) * 10000;
    } else if (sumLeasedRentRoll(body?.floor_leases).depositManwon > 0) {
    // 렌트롤(floor_leases) 임대중 행 보증금 합 (만원 → 원)
    depositWon = sumLeasedRentRoll(body?.floor_leases).depositManwon * 10000;
    } else {
    // 렌트롤 테이블 또는 마크다운에서 보증금 탐색
    const depMatch = markdown.match(/(?:보증금|임대보증금)[^0-9]*([\d,.]+)\s*(?:억|만\s*원)/);
    if (depMatch) {
      const val = parseFloat(depMatch[1].replace(/,/g, ''));
      depositWon = depMatch[0].includes('억') ? val * 1e8 : val * 10000;
    } else {
      // 일반적인 근생 보증금 (매매가의 약 5%)
      depositWon = 0; // 보증금 정보 미확인
    }
    }

    let monthlyRentWon = 0;
    if (body?.monthly_rent_total_krw) {
    monthlyRentWon = Number(body.monthly_rent_total_krw);
    } else if (body?.monthly_rent_manwon) {
    monthlyRentWon = Number(body.monthly_rent_manwon) * 10000;
    } else if (ssot.monthly_rent_total_krw) {
    monthlyRentWon = Number(ssot.monthly_rent_total_krw);
    } else if (ssot.monthly_rent_manwon) {
    monthlyRentWon = Number(ssot.monthly_rent_manwon) * 10000;
    } else if (sumLeasedRentRoll(body?.floor_leases).rentManwon > 0) {
    // 렌트롤(floor_leases) 임대중 행 월세 합 (만원 → 원) — 공실 희망 임대료 제외
    monthlyRentWon = sumLeasedRentRoll(body?.floor_leases).rentManwon * 10000;
    } else {
    const rentMatch = markdown.match(/(?:월\s*임대료|월세)[^0-9]*([\d,.]+)\s*(?:만\s*원|억)/);
    if (rentMatch) {
      const val = parseFloat(rentMatch[1].replace(/,/g, ''));
      monthlyRentWon = rentMatch[0].includes('억') ? val * 1e8 : val * 10000;
    } else {
      monthlyRentWon = 0; // 임대료 정보 미확인
    }
    }

    const annualRentWon = monthlyRentWon * 12;
    const grossYieldPct = priceWon > 0 ? (annualRentWon / priceWon) * 100 : 0;
    const acqCost = body?.acquisition_cost as { tax_pct?: number; brokerage_manwon?: number; legal_manwon?: number; other_manwon?: number } | undefined;
    const loanScenario = body?.loan_scenario as { ltv_pct?: number; interest_pct?: number; term_years?: number; target_irr_pct?: number } | undefined;
    const taxPct = (acqCost?.tax_pct ?? 4.6) / 100;
    const acquisitionTax = Math.round(priceWon * taxPct);
    const brokerFeeWon = acqCost?.brokerage_manwon != null
            ? Math.round(acqCost.brokerage_manwon * 10000)
            : Math.round(priceWon * 0.009);
    const legalFeeWon = acqCost?.legal_manwon != null ? Math.round(acqCost.legal_manwon * 10000) : 0;
    const otherCostWon = acqCost?.other_manwon != null ? Math.round(acqCost.other_manwon * 10000) : 0;
    const totalAcquisitionCost = priceWon + acquisitionTax + brokerFeeWon + legalFeeWon + otherCostWon;
    const userLtvPct = loanScenario?.ltv_pct;
    const standardLoanRate = userLtvPct != null ? userLtvPct / 100 : 0.50;
    const loan = Math.round(priceWon * standardLoanRate);
    const equity = Math.max(0, totalAcquisitionCost - depositWon - loan);
    const loanInterestRate = (loanScenario?.interest_pct ?? 4.8) / 100;
    const isAssumedRate = !loanScenario?.interest_pct;
    const ltvPctList = [0, 40, 50, 60];
    const ltvScenarios = ltvPctList.map(ltv => {
            const scLoan = Math.round(priceWon * (ltv / 100));
            const scEquity = Math.max(0, totalAcquisitionCost - depositWon - scLoan);
            const scInterest = Math.round(scLoan * loanInterestRate);
            const netIncome = Math.max(0, annualRentWon - scInterest);
            const leveredYield = scEquity > 0 ? (netIncome / scEquity) * 100 : 0;
            const notes: Record<number, string> = {
              0: '전액 자기자본 (무차입)',
              40: '보수적 차입 (안정형)',
              50: '표준 차입 (기본형)',
              60: '적극적 차입 (레버리지)',
            };
            return {
              ltvPct: ltv,
              equityBil: (scEquity / 1e8).toFixed(1),
              yieldPct: leveredYield.toFixed(2),
              note: notes[ltv] || `LTV ${ltv}%`,
            };
          });
    const isNegativeLeverage = grossYieldPct < (loanInterestRate * 100);
    const actualTaxPctLabel = ((acqCost?.tax_pct ?? 4.6)).toFixed(1);
    const actualLtvPctLabel = userLtvPct != null ? `${userLtvPct}` : '50';
    const pctOfPrice = (amt: number, digits = 1) => priceWon > 0 ? `${((amt / priceWon) * 100).toFixed(digits)}%` : '-';
    const totalCostPctOfPrice = priceWon > 0 ? `${((totalAcquisitionCost / priceWon) * 100).toFixed(1)}%` : '-';
    const table1Rows: string[][] = [
            ['구분', '금액 (억 원)', '비율'],
            ['매매 희망가', `${(priceWon / 1e8).toFixed(1)}억`, priceWon > 0 ? '100.0%' : '-'],
            ['취득세 (' + actualTaxPctLabel + '%)', `${(acquisitionTax / 1e8).toFixed(2)}억`, actualTaxPctLabel + '%'],
            ['중개보수', `${(brokerFeeWon / 1e8).toFixed(2)}억`, `${priceWon > 0 ? ((brokerFeeWon / priceWon) * 100).toFixed(1) : '0.9'}%`],
          ];
    if (legalFeeWon > 0) table1Rows.push(['법무사비', `${(legalFeeWon / 1e8).toFixed(2)}억`, pctOfPrice(legalFeeWon, 2)]);
    if (otherCostWon > 0) table1Rows.push(['기타 취득비용', `${(otherCostWon / 1e8).toFixed(2)}억`, pctOfPrice(otherCostWon, 2)]);
    table1Rows.push(
    ['총취득원가', `${(totalAcquisitionCost / 1e8).toFixed(1)}억`, totalCostPctOfPrice],
    ['(-) 임대보증금', `${(depositWon / 1e8).toFixed(1)}억`, pctOfPrice(depositWon, 1)],
    [`(-) 담보대출 (${actualLtvPctLabel}%)`, `${(loan / 1e8).toFixed(1)}억`, `${actualLtvPctLabel}%`],
    ['실투자금 (Net Equity)', `${(equity / 1e8).toFixed(1)}억`, pctOfPrice(equity, 1)],
    );
    return {
    ...(priceWon <= 0 ? { _suppress: true } : {}),
    kicker: 'CAPITAL STRUCTURE',
    title: '투자 및 자본 조달 구조 분석',
    equityBreakdown: {
      price: priceWon,
      acquisitionTax,
      brokerFee: brokerFeeWon,
      legalFee: legalFeeWon,
      otherCost: otherCostWon,
      totalAcquisitionCost,
      deposit: depositWon,
      loan,
      equity,
    },
    askingPriceBil: (priceWon / 1e8).toFixed(1),
    totalDepositBil: (depositWon / 1e8).toFixed(1),
    loanAmountBil: (loan / 1e8).toFixed(1),
    equityRequiredBil: (equity / 1e8).toFixed(1),
    grossYieldPct: grossYieldPct.toFixed(2),
    ltvScenarios,
    negativeLeverage: isNegativeLeverage,
    // D41: 사용자 입력 대출 시나리오 참조 데이터
    loanScenarioInput: loanScenario ?? null,
    table1: { sub: '총취득원가 및 실투자금 내역', rows: table1Rows },
    table2: { sub: 'LTV별 레버리지 효과', rows: [] },
    callouts: [],
    };
}
