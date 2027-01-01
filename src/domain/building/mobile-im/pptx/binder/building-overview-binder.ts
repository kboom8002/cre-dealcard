/**
 * 물건 개요(building) Basic 11대 제원 구성·병합 바인더
 * W4: prepareDeck 에서 원문 그대로 이동(로직 변경 없음). 호출 순서는 pptx-renderer.ts 의 prepareDeck 이 보장한다.
 */
import { formatPyeong } from '@/lib/utils/area-conversion';
import { resolvePhysicalSpecs } from '../../resolve-physical-specs';
import { withParcelCountSuffix } from '../../parcel-input';
import { resolveOverviewSpecs, buildOverviewSpecRows, isMissingSpecValue } from '../spec-resolver';
import { brokerMemoTextOf, parseBuildingSpecMemoFacts } from './broker-memo-facts';
import { normalizeBuildingRegister } from '@/lib/external/building-register-normalize';
import { resolveDataProvenance, SYNTHETIC_BUILDING_SUB_LABEL } from './data-provenance';
import { extractCommonSiteRiskFlags } from '../../viewmodel/posture-v25/fact-guards';
import type { DeckBuildContext } from './deck-build-context';

/** B7-a Basic 물건 개요 11대 제원 구성·병합 */
export function bindBuildingOverviewBasicSpecs(
  ctx: DeckBuildContext,
): void {
  const { input, posture, layoutCtx, isBasicPreset, enrichment, dualAddrForDeck, dataMap } = ctx;
  // ── Basic IM 물건 개요 (building) 슬라이드 데이터 보강 ──
  // D07: LLM이 building 섹션을 생성하더라도 스펙이 불완전할 수 있으므로
  // enrichment/SSoT/건축물대장에서 11대 제원을 항상 구성하고 누락분을 병합
  if (isBasicPreset) {
    const ssot = input.doc.body?.ssot_summary ?? {};
    const bldg = input.building ?? {};
    const br = enrichment?.buildingRegister ?? {};
    const heroCard = input.doc.body?.heroCard ?? {};

    // 면적 포맷 헬퍼 (비정수 소수 둘째 자리 고정: 137.20㎡, 426.11㎡)
    const fmtArea = (sqm: number | string | undefined) => {
      const v = Number(sqm);
      if (!v || isNaN(v) || !Number.isFinite(v) || v <= 0) return '-';
      const sqmStr = Number.isInteger(v)
        ? v.toLocaleString('ko-KR')
        : v.toLocaleString('ko-KR', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
      return `${sqmStr}㎡ (${formatPyeong(v, 1)}평)`;
    };

    // D5: 대장(bcRat/vlRat/useAprDay/floorsAbove…) > 토지이용계획(용도지역·법정 상한) > ssot 폴백을 단일 리졸버로 처리
    const overviewSpecs = resolveOverviewSpecs(
      enrichment, ssot, heroCard, input.doc.body?.parcels,
      // 대장/SSoT 가 비어 있을 때만 중개인 메모 명시 층수·준공연도로 폴백 (● 중개인입력 라벨 병기)
      { building: bldg, core: input.core?.physical, memo: parseBuildingSpecMemoFacts(brokerMemoTextOf(input.doc.body, bldg)) },
    );
    const overviewSpecRows = buildOverviewSpecRows(overviewSpecs);
    const rawZoningShares =
      enrichment?.landUsePlan?.zoningShares ??
      input.doc.body?.landUseConfirm?.zoningShares ??
      input.doc.body?.enrichment?.landUsePlan?.zoningShares;
    const hasMixedZoningParcel = Array.isArray(rawZoningShares) && rawZoningShares.length >= 2;
    const specHeadRows = overviewSpecRows
      .filter(([k]) => k !== '주용도' && k !== '주구조')
      .map(([k, v]) => {
        const nextVal =
          hasMixedZoningParcel && /^건폐율\s*\/\s*용적률/.test(k) && !/혼재|04면/.test(v)
            ? `${v}  ※ 혼재 필지 (04면 참조)`
            : v;
        return posture === 'development' && /^건폐율\s*\/\s*용적률/.test(k)
          ? ([`기존 건물 ${k}`, nextVal] as [string, string])
          : ([k, nextVal] as [string, string]);
      });
    const specTailRows = overviewSpecRows.filter(([k]) => k === '주용도' || k === '주구조');

    const rawExplicitBldgName = String(
      ssot.proper_building_name ||
        ssot.building_name ||
        input.doc.body?.properBuildingName ||
        input.doc.body?.building_name ||
        bldg.building_name ||
        br.bldNm ||
        '',
    ).trim();
    const docTitleTrimmed = String(input.doc.title || '').trim();
    const isGenericBldgName =
      !rawExplicitBldgName ||
      rawExplicitBldgName === docTitleTrimmed ||
      /(?:제안서|투자설명서|매각\s*제안서|요약서|브리핑|\bIM)$/i.test(rawExplicitBldgName) ||
      /^(?:빌딩|근린생활시설|업무시설|단독주택|다가구주택|신축부지|나대지|미상|미확인|건물명 비공개|-)$/.test(
        rawExplicitBldgName,
      );

    const enrichedRows: [string, string][] = [
      ['소재지', (() => {
        if (dualAddrForDeck.twoLine) return dualAddrForDeck.twoLine;
        const addr = ssot.address || bldg.address || heroCard.address || '-';
        const cnt = Number(ssot.parcel_count ?? (Array.isArray(input.doc.body?.parcels) ? input.doc.body.parcels.length : 0));
        return addr === '-' ? addr : withParcelCountSuffix(String(addr), cnt);
      })()],
      ...(!isGenericBldgName ? ([['건물명', rawExplicitBldgName]] as [string, string][]) : []),
      ['대지면적', fmtArea(ssot.land_area_sqm || br.platArea || heroCard.landAreaM2 || bldg.land_area_sqm)],
      ['지목', ssot.land_category || br.jimok || '-'],
      ['건축면적', fmtArea(overviewSpecs.archArea)],
      [posture === 'development' ? '기존 연면적' : '연면적', fmtArea(ssot.total_gross_area_sqm || heroCard.totalGrossAreaSqm || bldg.total_area_sqm)],
      ...specHeadRows, // 용도지역 / 건폐율·용적률(현황+법정) / 사용승인일 / 층수 (알 수 없으면 행 생략)
      (() => {
        // D4: 건축물대장(br) 값 우선 → 기존 SSoT/hero/bldg 체인 → 중개인 입력(fallback). 전부 없으면 undefined → '-'
        const brokerSpecs = input.doc.body?.broker_physical_inputs;
        const explicitElevRaw =
          ssot.elevator_count ?? ssot.elevators ?? heroCard.elevatorCount ?? bldg.elevator_count ?? bldg.elevators ?? brokerSpecs?.elevator_count;
        const hasVerifiedBuildingRegister = Boolean(
          enrichment?.buildingRegister &&
            (Number(br.totalArea ?? br.totArea ?? 0) > 0 ||
              String(br.useAprDay ?? br.approvalDate ?? '').trim().length >= 6 ||
              Number(br.bcRat ?? br.bcrPct ?? 0) > 0),
        );
        const hasExplicitZeroElev =
          br.elevatorCount === 0 ||
          br.rideUseElvtCnt === 0 ||
          br.rideUseLiftCnt === 0 ||
          brokerSpecs?.elevator_count === 0 ||
          ((Boolean(input.doc.body?.ledgerApplied) ||
            (hasVerifiedBuildingRegister && (overviewSpecs.floorsAbove ?? 0) < 6)) &&
            (explicitElevRaw === undefined ||
              explicitElevRaw === null ||
              explicitElevRaw === '' ||
              Number(explicitElevRaw) === 0));
        const resolvedSpecs = resolvePhysicalSpecs({
          register: {
            parkingCount: br.parkingCount || ssot.parking_count || ssot.parking_spaces || ssot.parking_total || heroCard.parkingCount || bldg.parking_count || bldg.parking_spaces || br.parkingCnt,
            elevatorCount: br.elevatorCount || ssot.elevator_count || ssot.elevators || heroCard.elevatorCount || bldg.elevator_count || bldg.elevators || br.rideUseLiftCnt,
          },
          broker: { parkingCount: brokerSpecs?.parking_count, elevatorCount: brokerSpecs?.elevator_count },
        });
        const park = resolvedSpecs.parkingCount;
        const elev = resolvedSpecs.elevatorCount;
        const normRegPark = normalizeBuildingRegister(enrichment?.buildingRegister);
        const selfP = normRegPark.selfParkingCount ?? 0;
        const mechP = normRegPark.mechanicalParkingCount ?? 0;
        let parkSuffix = '';
        if (park && (selfP > 0 || mechP > 0) && selfP + mechP <= park) {
          if (selfP > 0 && mechP > 0) {
            parkSuffix = ` (자주식 ${selfP} · 기계식 ${mechP})`;
          } else if (selfP > 0) {
            parkSuffix = ' (자주식)';
          } else if (mechP > 0) {
            parkSuffix = ' (기계식)';
          }
        }
        if (!park && !elev) {
          return hasExplicitZeroElev ? (['승강기', '없음'] as [string, string]) : (['주차 / 승강기', '-'] as [string, string]);
        }
        if (park && elev) return ['주차 / 승강기', `${park}대 / ${elev}대${parkSuffix}`] as [string, string];
        if (park && hasExplicitZeroElev) return ['주차 / 승강기', `${park}대${parkSuffix} / 승강기 없음`] as [string, string];
        if (park) return ['주차', `총 ${park}대${parkSuffix}`] as [string, string];
        return ['승강기', `${elev}대`] as [string, string];
      })(),
      ...specTailRows, // 주용도 / 주구조 (알 수 없으면 행 생략)
      ...extractCommonSiteRiskFlags({
        buildingRegister: {
          ...(enrichment?.buildingRegister ?? {}),
          hasViolation: Boolean(input.hasViolation || enrichment?.buildingRegister?.hasViolation),
          mainPurpose: enrichment?.buildingRegister?.mainPurpose || overviewSpecs.mainPurpose,
        },
        floorLeases: input.doc.body?.floor_leases ?? input.doc.body?.rent_roll,
      })
        .filter((f) => f.key === 'violation' || f.key === 'mixed_residential')
        .map((f): [string, string] => [
          f.key === 'violation' ? '위반건축물' : '주택 포함',
          f.key === 'violation' ? '대장 등재 (실사 확인 필요)' : '취득세·부가세 세무 확인 필요',
        ]),
    ].filter(([, v]) => !isMissingSpecValue(v)) as [string, string][]; // 값이 없는 행 제거 ('-' / '확인 필요' 행은 출력하지 않음)

    const isV25Bldg = layoutCtx.isV25;
    const isSyntheticBldg = resolveDataProvenance(enrichment, input.doc.body).isSyntheticBuildingOverview;
    const bldgLeftSubDefault =
      isV25Bldg && isSyntheticBldg
        ? SYNTHETIC_BUILDING_SUB_LABEL
        : /미조회/.test(String(input.doc.body?.landUseConfirm?.otherLaws ?? ''))
          ? '건축물대장 기준 · 용도지역은 토지이용계획확인서 기준'
          : '건축물대장·토지이용계획확인서 기준';
    if (!dataMap['building']) {
      // LLM이 building 섹션을 생성하지 않은 경우: 전체 신규 생성
      dataMap['building'] = {
        title: '물건 개요',
        content: '',
        tables: [],
        metrics: {},
        left: {
          sub: bldgLeftSubDefault,
          rows: enrichedRows,
        },
      };
    } else if (dataMap['building'].left?.rows) {
      // LLM이 building 섹션을 생성한 경우: 누락 스펙 병합
      const specGroup = (k: string): string => {
        const c = String(k).replace(/\s+/g, '');
        // 제원 라벨이 아닌 서술형/정크 키(길거나 문장부호·마크다운 포함)는 제원 그룹으로 묶지 않는다
        // (예: '…사용승인 이후 리모델링…' 키가 '#준공' 그룹을 선점해 공부 사용승인일 행을 막던 문제)
        if (c.length > 20 || /[.,*•]/.test(c)) return c;
        if (/준공|사용승인|건축연도/.test(c)) return '#준공';
        if (/용도지역|지역\/지구|지역지구/.test(c)) return '#용도지역';
        if (/건폐율|용적률/.test(c)) return '#건폐용적';
        if (/층수|건축규모/.test(c)) return '#층수';
        if (/주차|승강기|엘리베이터/.test(c)) return '#주차승강기';
        if (/^(?:기존\s*)?연면적$/.test(c)) return '#연면적';
        if (/^(?:총\s*)?대지면적$/.test(c)) return '#대지면적';
        if (/^주용도|^주요용도|^용도$/.test(c)) return '#주용도';
        if (/^주구조|^건물구조|^구조$/.test(c)) return '#주구조';
        return c;
      };
      // D5: LLM 표의 '-' / 공란 / '확인 필요' 행은 값이 없는 행이므로 제거 (실값 병합을 막거나 '-' 행으로 남지 않도록)
      const isManualUnverifiedRegister =
        ssot.building_register_source === 'manual' || !enrichment?.buildingRegister;
      dataMap['building'].left.rows = dataMap['building'].left.rows
        .filter((r: string[]) => {
          const rawVal = String(r?.[1] ?? '').trim();
          if (isMissingSpecValue(rawVal)) return false;
          if (/확인\s*중|확인\s*필요|공적장부\s*확인\s*필요|^—$|^-$/.test(rawVal)) return false;
          const grp = specGroup(String(r?.[0] ?? ''));
          // P-04: 6층 이상 건축물 또는 건축물대장 미매칭 상태에서 '승용 0대'가 포함된 구형 행은 제거하여 '주차: 총 N대'로 대체
          if (
            grp === '#주차승강기' &&
            /승용\s*0대/.test(String(r?.[1] ?? '')) &&
            ((overviewSpecs.floorsAbove ?? 0) >= 6 || isManualUnverifiedRegister)
          ) {
            return false;
          }
          return true;
        })
        .map((r: string[]) => {
          const grp = specGroup(String(r?.[0] ?? ''));
          const valStr = String(r?.[1] ?? '').trim();
          if (grp === '#준공' && /^\d{4}-01-01$/.test(valStr) && isManualUnverifiedRegister) {
            return [r[0], `${valStr.slice(0, 4)}년`];
          }
          if (grp === '#건폐용적' && hasMixedZoningParcel && valStr && !valStr.includes('혼재 필지')) {
            return [r[0], `${valStr}  ※ 혼재 필지 (04면 참조)`];
          }
          if (
            (grp === '#대지면적' || grp === '#연면적' || /건축면적/.test(grp)) &&
            valStr &&
            !/~|미만|이상/.test(valStr)
          ) {
            return [r[0], valStr.replace(/(\d[\d,]*\.\d)(?=\s*㎡)/g, '$10')];
          }
          return r;
        });
      // Rule 4: 제원 표에는 제원만 — LLM 이 '**자산 하이라이트**: • …' 같은 서술형 항목을 key-value 로 써서
      // 좌측 표에 하이라이트가 한 번 더(말줄임 포함) 렌더되던 문제 제거. 하이라이트는 우측 박스가 정본.
      // 그룹 병합 '이전'에 실행해야 서술형 행이 제원 그룹(예: #준공)을 선점해 공부 값을 막는 일이 없다.
      {
        const isNarrativeSpecRow = ([k, v]: string[]) => {
          const key = String(k ?? '').replace(/\s+/g, '');
          if (/하이라이트|투자포인트|핵심포인트|요약|특장점|강점|투자매력/.test(key)) return true;
          const val = String(v ?? '').trim();
          return val.startsWith('•') || (val.match(/•/g) ?? []).length >= 2;
        };
        dataMap['building'].left.rows = dataMap['building'].left.rows.filter((r: string[]) => !isNarrativeSpecRow(r));
      }
      // Rule 4: 같은 제원이 다른 라벨(예: 건축연도(사용승인일) vs 준공시점)로 이중 렌더되지 않도록 그룹 단위로 중복 제거
      // D5: 기존 값이 유효하면 LLM 값 유지, 없으면 공부(리졸버) 값 추가. 건폐율/용적률은 현황치 2개가 모두 있는 경우에만 LLM 행을 유지.
      const existingGroupRows = (g: string) =>
        ((dataMap['building'].left?.rows ?? []) as [string, string][]).filter(([k]) => specGroup(k) === g);
      for (const [key, val] of enrichedRows) {
        const g = specGroup(key);
        const existing = existingGroupRows(g);
        if (g === '#건폐용적' && existing.length > 0) {
          const joined = existing.map(([k, v]) => `${k}:${v}`).join('|').replace(/\s+/g, '');
          const llmComplete = (/건폐율/.test(joined) && /용적률/.test(joined)) || (existing.length === 1 && /\d\s*%?\s*\/\s*\d/.test(String(existing[0][1])));
          if (llmComplete) continue;
          // 불완전한 LLM 행(한쪽만 있는 경우)은 공부 값으로 교체
          dataMap['building'].left.rows = (dataMap['building'].left.rows as [string, string][]).filter(([k]) => specGroup(k) !== g);
        }
        // 주차/승강기: LLM 이 '승강기'·'주차 대수' 를 따로 쓰는 변형이 있어(실행마다 달라짐) 리졸버 행이 있으면 표준 라벨 1행으로 통일
        // 단, 이미 표준 라벨('주차 / 승강기') 1행에 명시적 '0대'가 기재된 경우('3대 / -' 축약 방지)는 기존 행을 보존한다.
        if (
          g === '#주차승강기' &&
          key === '주차 / 승강기' &&
          existing.length > 0 &&
          !(existing.length === 1 && existing[0][0] === '주차 / 승강기' && /0대/.test(String(existing[0][1])) && val.endsWith('/ -'))
        ) {
          dataMap['building'].left.rows = (dataMap['building'].left.rows as [string, string][]).filter(([k]) => specGroup(k) !== g);
        }
        if (existingGroupRows(g).length === 0) {
          dataMap['building'].left.rows.push([key, val]);
        }
      }
      // P2-2: 기존 left.rows 내부에 잔존하는 동일 그룹 중복(예: '주차'+'주차 / 승강기', '연면적'+'기존 연면적') 최종 정규화
      {
        const rawRows = dataMap['building'].left.rows as [string, string][];
        const groupedIndices = new Map<string, number[]>();
        rawRows.forEach(([k], idx) => {
          const g = specGroup(k);
          if (!g.startsWith('#')) return;
          const list = groupedIndices.get(g) ?? [];
          list.push(idx);
          groupedIndices.set(g, list);
        });
        const dropIdx = new Set<number>();
        const parkingIdxs = groupedIndices.get('#주차승강기') ?? [];
        if (parkingIdxs.length > 1) {
          const explicitZeroCombined = parkingIdxs.find((i) => {
            const [k, v] = rawRows[i];
            return String(k).trim() === '주차 / 승강기' && /0대/.test(String(v ?? ''));
          });
          const stdCombined = parkingIdxs.find((i) => String(rawRows[i][0]).trim() === '주차 / 승강기');
          const keepIdx = explicitZeroCombined ?? stdCombined ?? parkingIdxs[0];
          for (const i of parkingIdxs) {
            if (i !== keepIdx) dropIdx.add(i);
          }
        }
        const grossIdxs = groupedIndices.get('#연면적') ?? [];
        if (grossIdxs.length > 1) {
          const preferExistingLabel = posture === 'development';
          const preferredIdx = grossIdxs.find((i) =>
            preferExistingLabel
              ? String(rawRows[i][0]).replace(/\s+/g, '') === '기존연면적'
              : String(rawRows[i][0]).replace(/\s+/g, '') === '연면적'
          );
          const keepIdx = preferredIdx ?? grossIdxs[0];
          for (const i of grossIdxs) {
            if (i !== keepIdx) dropIdx.add(i);
          }
        }
        const landIdxs = groupedIndices.get('#대지면적') ?? [];
        if (landIdxs.length > 1) {
          const preferredIdx = landIdxs.find((i) => String(rawRows[i][0]).replace(/\s+/g, '') === '대지면적');
          const keepIdx = preferredIdx ?? landIdxs[0];
          for (const i of landIdxs) {
            if (i !== keepIdx) dropIdx.add(i);
          }
        }
        if (dropIdx.size > 0) {
          dataMap['building'].left.rows = rawRows.filter((_, idx) => !dropIdx.has(idx));
        }
      }
      // a04 가 right.rows 를 left 와 통합 렌더하므로, 값 없는 행/이미 left 에 있는 제원 그룹은 right 에서도 제거
      if (Array.isArray(dataMap['building'].right?.rows)) {
        const leftGroups = new Set((dataMap['building'].left.rows as [string, string][]).map(([k]) => specGroup(k)));
        dataMap['building'].right.rows = dataMap['building'].right.rows.filter((r: any) => {
          if (!Array.isArray(r) || r.length < 2) return true;
          if (isMissingSpecValue(r[1])) return false;
          const g = specGroup(String(r[0] ?? ''));
          return !(g.startsWith('#') && leftGroups.has(g));
        });
      }
      // (서술형 행 필터는 그룹 병합 이전으로 이동됨 — 위 참조)

      // 소재지는 SSoT 주소(다필지 표기 포함)를 정본으로 하고 항상 첫 행에 둔다 (LLM 이 도로명 주소 등으로 바꿔 쓰는 것 방지)
      {
        const rows: any[] = dataMap['building'].left.rows;
        const ssotAddr = enrichedRows.find(([k]) => k === '소재지')?.[1];
        const addrIdx = rows.findIndex((r: any[]) => String(r?.[0] ?? '').replace(/\s+/g, '') === '소재지');
        if (addrIdx >= 0) {
          if (ssotAddr && ssotAddr !== '-') rows[addrIdx] = [rows[addrIdx][0], ssotAddr];
          if (addrIdx > 0) rows.unshift(rows.splice(addrIdx, 1)[0]);
        }
      }
    } else {
      // left.rows가 없는 경우: enrichment rows로 대체
      dataMap['building'].left = {
        sub: bldgLeftSubDefault,
        rows: enrichedRows,
      };
    }
    if (isV25Bldg && isSyntheticBldg && dataMap['building']?.left) {
      dataMap['building'].left.sub = bldgLeftSubDefault;
    }
  }
}
