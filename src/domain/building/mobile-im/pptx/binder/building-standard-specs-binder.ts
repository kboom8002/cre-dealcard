/**
 * 물건 개요(building) 포스처별 표준 제원 보강·매각가 표 바인더
 * W4: prepareDeck 에서 원문 그대로 이동(로직 변경 없음). 호출 순서는 pptx-renderer.ts 의 prepareDeck 이 보장한다.
 */
import { subjectLandPricePerPyeongManwon } from '../broker-extras-slides';
import { sqmToPyeong } from '@/lib/utils/area-conversion';
import { resolveBrokerMemoFacts, resolveHotelOperating } from './broker-memo-facts';
import { resolveDisplayAreas } from './display-areas';
import { verifiedLegalLimitsFromSsot } from './legal-limits';
import type { DeckBuildContext } from './deck-build-context';

/** B7-b 포스처별 표준 제원 보강 + 매각가 표 */
export function bindBuildingStandardSpecsAndPrice(
  ctx: DeckBuildContext,
): void {
  const { input, posture, enrichment, dataMap } = ctx;
  if (dataMap['building']) {
    const ssotBldg = input.doc.body?.ssot_summary ?? {};
    
    // Phase 2: 포스처별 표준 제원 보강 — 누락 필드 자동 추가
    if (dataMap['building'].left && Array.isArray(dataMap['building'].left.rows)) {
      const bldgRows = dataMap['building'].left.rows;
      const existingLabels = new Set(bldgRows.map((r: string[]) => r[0]));
      const ssotEx = input.doc.body?.ssot_summary ?? {};
      const bldg = input.building ?? {};

      // 건축면적
      if (!existingLabels.has('건축면적') && (ssotEx.arch_area_sqm || bldg.arch_area_sqm)) {
        const archM2 = Number(ssotEx.arch_area_sqm || bldg.arch_area_sqm);
        if (Number.isFinite(archM2) && archM2 > 0) {
          const archPy = (archM2 * 0.3025).toFixed(1);
          bldgRows.push(['건축면적', `${archM2.toLocaleString()}㎡ (${archPy}평)`]);
        }
      }

      // 건폐율/용적률 ('기존 건물 건폐율 / 용적률' 등 이미 존재하면 중복 삽입 방지)
      const hasBcrFarRow = Array.from(existingLabels).some((lbl) => /건폐율|용적률/.test(String(lbl)));
      if (!hasBcrFarRow) {
        const bcr = Number(ssotEx.bcr_pct ?? bldg.bcr_pct);
        const far = Number(ssotEx.far_pct ?? bldg.far_pct);
        if (Number.isFinite(bcr) && Number.isFinite(far) && bcr > 0 && far > 0) {
          let bcrFarStr = `${bcr}% / ${far}%`;
          // 법정 상한은 공식 출처일 때만 (legal-limits.ts — 용도지역명 추정치 숨김)
          const { bcrMax: maxBcr, farMax: maxFar } = verifiedLegalLimitsFromSsot(ssotEx);
          if (maxBcr && maxFar) {
            bcrFarStr += ` (법정 ${maxBcr}% / ${maxFar}%)`;
          }
          bldgRows.push(['건폐율 / 용적률', bcrFarStr]);
        }
      }

      // 지목
      if (!existingLabels.has('지목') && ssotEx.land_category) {
        bldgRows.push(['지목', String(ssotEx.land_category)]);
      }

      // 주차 상세
      if (!existingLabels.has('주차') && !existingLabels.has('주차대수') && ssotEx.parking_detail) {
        bldgRows.push(['주차', String(ssotEx.parking_detail)]);
      }

      // 도로조건
      if (!existingLabels.has('도로조건') && !existingLabels.has('접면도로') && (ssotEx.road_condition || bldg.road_condition)) {
        bldgRows.push(['도로조건', String(ssotEx.road_condition || bldg.road_condition)]);
      }

      // 신축·개발 포스처 중개인 개발 검토 제원은 공적장부 표(bldgRows)와 분리하여 devPlanRows로 적재
      const devSpec = input.doc.body?.developmentSpec;
      const devFeas = (input.doc.body?.dev_feasibility ?? devSpec ?? {}) as Record<string, any>;
      if (posture === 'development' && (devSpec || input.doc.body?.dev_feasibility)) {
        const devPlanRows: Array<[string, string]> = [];
        const devMaxFar = Number(devFeas.target_far_pct ?? devFeas.max_far_pct ?? devSpec?.maxFAR ?? devSpec?.maxFarPct);
        if (Number.isFinite(devMaxFar) && devMaxFar > 0) {
          devPlanRows.push(['검토 용적률 (미확정)', `약 ${devMaxFar.toLocaleString()}% (가정 · 인허가 미확정)`]);
        }
        const farBasis = String(devFeas.far_basis ?? '').trim();
        if (farBasis) {
          devPlanRows.push(['용적률 산정 근거', farBasis]);
        }
        const rawDevUse = String(devSpec?.use ?? devSpec?.targetUse ?? devFeas.target_use ?? '').trim();
        const DEV_USE_KO: Record<string, string> = {
          office: '업무시설(오피스)',
          officetel: '오피스텔',
          retail: '근린생활시설',
          mixed: '복합개발',
          residential: '주거시설',
          hotel: '숙박시설',
        };
        const devUseLabel = rawDevUse ? (DEV_USE_KO[rawDevUse.toLowerCase()] ?? rawDevUse) : '';
        if (devUseLabel) {
          devPlanRows.push(['계획 주용도', `${devUseLabel} (중개인 제공 · 미확정)`]);
        }
        const devTargetPy = Number(devFeas.target_gfa_pyeong ?? devSpec?.targetScalePyeong ?? devSpec?.targetScalePyung ?? bldg.layers?.planned_floor_area_pyung);
        if (Number.isFinite(devTargetPy) && devTargetPy > 0) {
          devPlanRows.push(['계획 신축규모', `지하 포함 약 ${devTargetPy.toLocaleString()}평 (중개인 제공 · 미확정)`]);
        }
        const existingOcc = String(devFeas.existing_occupancy ?? '').trim();
        if (existingOcc) {
          devPlanRows.push(['기존 건물 명도·점유', existingOcc]);
        }
        if (devPlanRows.length > 0) {
          dataMap['building'].devPlanRows = devPlanRows;
        }
      }

      if (posture === 'operating') {
        const op = resolveHotelOperating(input.doc.body, input.building);
        const opName = String(op.operator_name ?? '').trim();
        if (opName && !existingLabels.has('운영사')) {
          const modelSuffix =
            op.operating_model === 'management_contract'
              ? ' (위탁운영)'
              : op.operating_model === 'direct'
              ? ' (직영)'
              : op.operating_model === 'master_lease'
              ? ' (마스터리스)'
              : '';
          bldgRows.push(['운영사', `${opName}${modelSuffix}`]);
          existingLabels.add('운영사');
        }
      }
    }

    const rawAskManwon = Number(ssotBldg.asking_price_manwon ?? input.doc.body?.asking_price_manwon ?? 0);
    const askManwon = Number.isFinite(rawAskManwon) && rawAskManwon > 0 ? rawAskManwon : 0;
    const askFmt = (v: number) => {
      if (!Number.isFinite(v) || v <= 0) return '';
      if (v >= 10000) {
        const eok = Math.floor(v / 10000);
        const rem = Math.round(v % 10000);
        return rem > 0
          ? `${eok.toLocaleString()}억 ${rem.toLocaleString()}만 원`
          : `${eok.toLocaleString()}억 원`;
      }
      return `${Math.round(v).toLocaleString()}만 원`;
    };
    const rawHeroAsk = input.doc.body?.heroCard?.askingPriceDisplay ?? input.doc.body?.askingPrice ?? '';
    const safeHeroAsk = typeof rawHeroAsk === 'string' && !rawHeroAsk.includes('Infinity') && !rawHeroAsk.includes('NaN') ? rawHeroAsk : '';
    const askStr = askFmt(askManwon) || safeHeroAsk;

    // 매각가 테이블 (하단 별도 표) — VAT 조건은 명시된 경우에만 표기 (ChatGPT P03 Audit F-20)
    if (askStr) {
      const explicitVat = String(ssotBldg.vat_note ?? input.doc.body?.vatNote ?? '').trim();
      dataMap['building'].priceTable = {
        label: '매매 희망가',
        value: explicitVat ? `${askStr} (${explicitVat})` : askStr,
      };

      // 토지평당가 + 연면적평당가 병기 (VIM-M04 한국 중개인 1순위 검토 지표 · Rule 74 단일 면적 해석기 준수)
      const resolvedUnitAreas = resolveDisplayAreas({
        brokerLandSqm: Number(ssotBldg.land_area_sqm || input.building?.land_area_sqm) || null,
        brokerGfaSqm: Number(
          ssotBldg.total_gross_area_sqm
          || input.doc.body?.heroCard?.totalGrossAreaSqm
          || input.building?.total_area_sqm,
        ) || null,
        register: enrichment?.buildingRegister ?? null,
      });
      const rawLandPy = Number(ssotBldg.land_area_pyeong || 0);
      const landPy = resolvedUnitAreas.landSqm
        ? Math.round(sqmToPyeong(resolvedUnitAreas.landSqm) * 100) / 100
        : (Number.isFinite(rawLandPy) && rawLandPy > 0 ? Math.round(rawLandPy * 100) / 100 : 0);
      const rawGfaPy = Number(ssotBldg.total_gross_area_pyeong || input.building?.total_area_pyeong || 0);
      const gfaPy = resolvedUnitAreas.gfaSqm
        ? Math.round(sqmToPyeong(resolvedUnitAreas.gfaSqm) * 100) / 100
        : (Number.isFinite(rawGfaPy) && rawGfaPy > 0 ? Math.round(rawGfaPy * 100) / 100 : 0);

      const fmtPerPy = (manwonPerPy: number): string => {
        if (!Number.isFinite(manwonPerPy) || manwonPerPy <= 0) return '';
        const roundedMan = Math.round(manwonPerPy);
        if (roundedMan >= 10_000) {
          const eok = Math.floor(roundedMan / 10_000);
          const rem = roundedMan % 10_000;
          return rem > 0
            ? `${eok.toLocaleString('ko-KR')}억 ${rem.toLocaleString('ko-KR')}만 원/평`
            : `${eok.toLocaleString('ko-KR')}억 원/평`;
        }
        return `${roundedMan.toLocaleString('ko-KR')}만 원/평`;
      };

      if (Number.isFinite(askManwon) && askManwon > 0) {
        const ssotLandPerPy = subjectLandPricePerPyeongManwon(ssotBldg, input.doc.body);
        const unitPrice = ssotLandPerPy ?? (landPy > 0 ? Math.round(Math.round((askManwon * 10_000) / landPy) / 10_000) : 0);
        const gfaUnitPrice = gfaPy > 0 ? Math.round(Math.round((askManwon * 10_000) / gfaPy) / 10_000) : 0;
        // Rule 34 & Rule 75: 개발형(development)이거나 면적 결측으로 계산 불가할 때만 중개인 메모 토지평당가 오버라이드 허용.
        // 매각차익형(trading)·수익형·사옥형은 매매가÷대지면적(㎡ 정본) 단일 산식으로 A02·A04·A26·A27 전 구간 1원 단위까지 일치시킨다.
        const bldgPosture = String(
          input.posture || input.doc.body?.heroCard?.posture || input.doc.body?.posture || '',
        );
        const devFeasP2 = (input.doc.body?.dev_feasibility ?? input.doc.body?.developmentSpec ?? {}) as Record<string, any>;
        const devFarP2 = Number(devFeasP2.target_far_pct ?? devFeasP2.max_far_pct ?? devFeasP2.maxFAR ?? devFeasP2.maxFarPct ?? 0);
        const farPlanPy = bldgPosture === 'development' && landPy > 0 && devFarP2 > 0 ? landPy * (devFarP2 / 100) : 0;
        const farUnitPrice = farPlanPy > 0 ? Math.round(askManwon / farPlanPy) : 0;
        const rawMemoLandPrice = resolveBrokerMemoFacts(input.doc.body, input.building).development
          .landPricePerPyeongManwon;
        const statedLandPrice =
          bldgPosture === 'development' || unitPrice <= 0 ? rawMemoLandPrice : undefined;
        if (bldgPosture === 'development') {
          const devBaseLandText = statedLandPrice
            ? `토지 약 ${statedLandPrice.toLocaleString()}만 원/평 (중개인 제시)`
            : unitPrice > 0
              ? `토지 ${fmtPerPy(unitPrice)}`
              : '';
          const farUnitRounded = Math.round(farUnitPrice / 10) * 10;
          const farTail = farUnitRounded > 0 && farPlanPy > 0
            ? ` · 용적률 산정 연면적(약 ${Math.round(farPlanPy).toLocaleString('ko-KR')}평) 기준 약 ${farUnitRounded.toLocaleString('ko-KR')}만 원/평 (가정)`
            : '';
          if (devBaseLandText) {
            dataMap['building'].priceTable2 = {
              label: farUnitPrice > 0 ? '평당 매매단가' : '토지평당가',
              value: `${devBaseLandText}${farTail}`,
            };
          }
        } else if (statedLandPrice) {
          const gfaTail = gfaUnitPrice > 0 ? ` · 연면적 ${gfaUnitPrice.toLocaleString()}만 원/평` : '';
          dataMap['building'].priceTable2 = {
            label: gfaUnitPrice > 0 ? '평당 매매단가' : '토지평당가',
            value: `토지 약 ${statedLandPrice.toLocaleString()}만 원/평 (중개인 제시)${gfaTail}`,
          };
        } else if (unitPrice > 0 && gfaUnitPrice > 0) {
          dataMap['building'].priceTable2 = {
            label: '평당 매매단가',
            value: `토지 ${fmtPerPy(unitPrice)} · 연면적 ${gfaUnitPrice.toLocaleString()}만 원/평`,
          };
        } else if (unitPrice > 0) {
          dataMap['building'].priceTable2 = {
            label: '토지평당가',
            value: `약 ${fmtPerPy(unitPrice)}`,
          };
        } else if (gfaUnitPrice > 0) {
          dataMap['building'].priceTable2 = {
            label: '연면적평당가',
            value: `약 ${gfaUnitPrice.toLocaleString()}만 원/평`,
          };
        }
      }
    }
  }
}
