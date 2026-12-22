import {
  areaUnitLabel,
  resolveAreaInputUnit,
  sqmToInputUnit,
} from '@/domain/building/mobile-im/rentroll-meta';
import { computeDisplayedLandPriceMetrics } from '@/domain/building/mobile-im/land-price-metrics';
import { LOCATION_SIGNAL_META } from '@/domain/building/mobile-im/broker-extras';
import { planGallerySlides } from '@/domain/building/mobile-im/pptx/gallery-planner';
import { computeLocationFourGrades } from '@/domain/building/mobile-im/pptx/location-facts-builder';
import { mergeSubwayLinesFromSpots } from '@/domain/building/mobile-im/pptx/location-poi-selector';
import { triageLandUseRegulations } from '@/lib/external/land-use-api';
import { resolveCanonicalAxiosHighlights } from '@/lib/im-lite/axios-highlights-normalizer';
import {
  extractImDisclosurePolicyFromBody,
  maskImAddressInProse,
  maskImAddressToDong,
  maskImTenantDisplay,
} from '@/domain/building/mobile-im/disclosure-policy';
import { normalizeLeaseExpiryDisplay } from '@/domain/building/mobile-im/pptx/binder/rent-roll-table-builder';
import {
  buildDisclosureDenyTokens,
  sanitizeTextWithDisclosurePolicy,
} from '@/domain/building/mobile-im/export-leak-scanner';
import type { InvestmentPosture } from '@/domain/ontology';

type GalleryPhotoInput = Parameters<typeof planGallerySlides>[0][number];

function escapeHtml(s: string): string {
  if (!s) return '';
  return s
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

export function sanitizeSlidePhotoCaption(rawCaption?: string | null, fallback = ''): string {
  const raw = String(rawCaption ?? '').trim();
  if (!raw) return fallback;
  const cleaned = raw
    .replace(/\.[^.]+$/, '')
    .replace(
      /^(?:(?:v\d+|ver\d+|case\d+|deal\d+|img|dsc|pic|photo|shot)[_-\s]*\d*[_-\s]*|\d+[_-\s]*)+/i,
      ''
    )
    .replace(/[_-]+/g, ' ')
    .replace(/\s*(세로형|가로형)\s*/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  if (!cleaned || /^(카톡|카카오톡|스크린샷|캡처|화면)/i.test(cleaned)) {
    return fallback;
  }
  return cleaned;
}

function normalizeMultiLotAddressDisplay(rawAddress: string, parcelCount: number): string {
  const trimmed = String(rawAddress || '').replace(/\s+/g, ' ').trim();
  if (!trimmed || trimmed === '-') return '-';
  const hasExplicitMultiLots = /\d+(?:-\d+)?\s*[,/·]\s*(?:산\s*)?\d+/.test(trimmed);
  if (hasExplicitMultiLots) {
    // Strip redundant trailing "외 N필지" when individual lot numbers are already listed
    return trimmed.replace(/\s*외\s*\d+\s*필지\s*$/, '').trim();
  }
  if (parcelCount > 1 && !/필지/.test(trimmed)) {
    return `${trimmed} 외 ${parcelCount - 1}필지`;
  }
  return trimmed;
}

function formatCleanCompletionDate(rawDate: unknown, registerUseAprDay?: unknown): string {
  const s = String(rawDate ?? '').trim();
  if (!s || s === '-') return '';
  const regDigits = String(registerUseAprDay ?? '').replace(/\D/g, '');
  if (/^\d{4}-01-01$/.test(s) && regDigits !== s.replace(/-/g, '')) {
    return `${s.slice(0, 4)}년`;
  }
  if (/^\d{4}$/.test(s)) {
    return `${s}년`;
  }
  if (/^\d{8}$/.test(s)) {
    return `${s.slice(0, 4)}-${s.slice(4, 6)}-${s.slice(6, 8)}`;
  }
  return s;
}

function normalizeSlidePosture(raw: unknown): InvestmentPosture {
  const s = String(raw || 'income').toLowerCase();
  if (s === 'owner_occupied' || s === 'owner_occupier' || s === 'owner') return 'owner_occupied';
  if (s === 'development' || s === 'value_add') return 'development';
  if (s === 'operating') return 'operating';
  if (s === 'trading') return 'trading';
  return 'income';
}

function deduplicateCoverTitleRegions(rawTitle: string): string {
  const collapsed = String(rawTitle || '').replace(/\s+/g, ' ').trim();
  if (!collapsed) return '';
  const parenMatch = collapsed.match(/^(.+?)(\s*\([^)]+\))$/);
  const head = parenMatch ? parenMatch[1].trim() : collapsed;
  const tail = parenMatch ? parenMatch[2] : '';
  const tokens = head.split(' ').filter(Boolean);
  const deduped: string[] = [];
  for (const tok of tokens) {
    const stem = tok.replace(/\d+가$/, '');
    const alreadyHasSameRegion = deduped.some((prev) => {
      if (prev === tok) return true;
      const prevStem = prev.replace(/\d+가$/, '');
      return (
        (/(?:구|군|시|동|읍|면)$/.test(stem) || /(?:구|군|시|동|읍|면)$/.test(prevStem)) &&
        stem.length >= 2 &&
        stem === prevStem
      );
    });
    if (!alreadyHasSameRegion) {
      deduped.push(tok);
    }
  }
  return `${deduped.join(' ')}${tail}`.trim();
}

export function buildSlidesHtmlExport(params: {
  buildingId: string;
  title: string;
  content: any;
  building: any;
  brokerInfo: {
    displayName: string;
    company?: string;
    phone?: string;
    officeAddress?: string;
    licenseNumber?: string;
    representativeName?: string;
  };
  generatedAt?: string;
  qrDataUri?: string;
}): string {
  const { title, content, building, brokerInfo, generatedAt, qrDataUri } = params;
  const ssot = content?.ssot_summary ?? {};
  const hero = content?.heroCard ?? {};
  const enrichment = content?.enrichment ?? {};
  const br = enrichment?.buildingRegister ?? {};
  const lup = enrichment?.landUsePlan ?? {};
  const parcels: any[] = Array.isArray(content?.parcels)
    ? content.parcels
    : Array.isArray(ssot?.parcels)
      ? ssot.parcels
      : [];
  const parcelCount = Number(ssot.parcel_count ?? (parcels.length > 0 ? parcels.length : 1)) || 1;

  const disclosurePolicy = extractImDisclosurePolicyFromBody(content);
  const denyTokens = buildDisclosureDenyTokens({
    docBody: content,
    building,
    title,
    broker: {
      office_address: brokerInfo.officeAddress,
      phone: brokerInfo.phone,
      company_name: brokerInfo.company,
      display_name: brokerInfo.displayName,
      representative_name: brokerInfo.representativeName,
      registration_no: brokerInfo.licenseNumber,
    },
    policy: disclosurePolicy,
  });
  const maskAddrStr = (raw: string): string => {
    if (!raw) return raw;
    if (!disclosurePolicy.hideAddressDetail) {
      return sanitizeTextWithDisclosurePolicy(raw, 'prose', disclosurePolicy, denyTokens);
    }
    return sanitizeTextWithDisclosurePolicy(
      maskImAddressToDong(raw, disclosurePolicy),
      'address',
      disclosurePolicy,
      denyTokens,
    );
  };
  const maskProseStr = (raw: string): string =>
    sanitizeTextWithDisclosurePolicy(
      maskImAddressInProse(raw, disclosurePolicy),
      'prose',
      disclosurePolicy,
      denyTokens,
    );
  const maskTitleStr = (raw: string): string =>
    sanitizeTextWithDisclosurePolicy(raw, 'title', disclosurePolicy, denyTokens);
  const maskCaptionStr = (raw: unknown, fallback = ''): string => {
    const rawStr = typeof raw === 'string' ? raw : raw == null ? '' : String(raw);
    const preMasked = maskProseStr(rawStr.replace(/_+/g, ' '));
    const base = sanitizeSlidePhotoCaption(preMasked, fallback);
    const cleaned = sanitizeTextWithDisclosurePolicy(
      maskImAddressInProse(base, disclosurePolicy),
      'caption',
      disclosurePolicy,
      denyTokens,
    );
    return cleaned || fallback;
  };

  const rawAddr = ssot.address || content?.resolved_address || building?.address || '-';
  const addr = maskAddrStr(
    disclosurePolicy.hideAddressDetail
      ? String(rawAddr)
      : normalizeMultiLotAddressDisplay(String(rawAddr), parcelCount),
  );
  const rawRoadAddr = String(ssot.road_address || br.newPlatPlc || '').trim();
  const roadAddr = disclosurePolicy.hideAddressDetail
    ? maskAddrStr(rawRoadAddr)
    : rawRoadAddr;
  const displayAddrLine =
    roadAddr &&
    roadAddr !== addr &&
    roadAddr !== '상세 위치 비공개' &&
    !addr.startsWith(roadAddr)
      ? `${addr} (${roadAddr})`
      : addr;
  const jibunAddr = maskAddrStr(
    disclosurePolicy.hideAddressDetail
      ? String(ssot.jibun_address || lup.ldCodeNm || rawAddr || '-')
      : normalizeMultiLotAddressDisplay(
          String(ssot.jibun_address || lup.ldCodeNm || rawAddr || '-'),
          parcelCount
        ),
  );

  const askManwon = Number(ssot.asking_price_manwon ?? content?.askingPriceManwon ?? 0);
  const askPrice =
    hero.askingPriceDisplay ||
    (askManwon > 0
      ? `${Number((askManwon / 10000).toFixed(2)).toLocaleString('ko-KR', { maximumFractionDigits: 2 })}억 원`
      : ssot.price_band || '가격 협의');

  const grossYieldNum = Number(hero.grossYieldPct ?? ssot.gross_yield_pct ?? 0);
  const capRateNum = Number(hero.capRateBase ?? ssot.cap_rate_pct ?? 0);
  const capRateDisplay = capRateNum > 0 ? `${capRateNum.toFixed(2)}%` : '-';

  const gfaSqm = Number(ssot.total_gross_area_sqm ?? hero.totalGrossAreaSqm ?? building?.total_area_sqm ?? 0);
  const landSqm = Number(ssot.land_area_sqm ?? hero.landAreaM2 ?? building?.land_area_sqm ?? 0);
  const zoning = String(ssot.zoning || lup.prposAreaDstrcNm || building?.zoning || '-').trim();
  const jimok = String(ssot.jimok || ssot.land_category || lup.lndcgrCodeNm || '대').trim();
  const floorsAbove = Number(ssot.floors_above ?? br.grndFlrCnt ?? 0);
  const floorsBelow = Number(ssot.floors_below ?? br.ugrndFlrCnt ?? 0);
  const scaleStr =
    floorsAbove > 0 || floorsBelow > 0
      ? `${floorsBelow > 0 ? `지하 ${floorsBelow}층 / ` : ''}지상 ${floorsAbove}층`
      : '-';

  const bcrNum = Number(ssot.bcr_pct ?? br.bcRat ?? 0);
  const farNum = Number(ssot.far_pct ?? br.vlRat ?? 0);
  const parkingNum = Number(ssot.parking_count ?? ssot.parking_total ?? hero.parkingCount ?? br.parkingCount ?? 0);
  const elevNum = Number(ssot.elevator_count ?? hero.elevatorCount ?? br.elevatorCount ?? br.rideUseLiftCnt ?? 0);
  const completionDisplay = formatCleanCompletionDate(
    ssot.completion_date ?? br.useAprDay,
    br.useAprDay
  );
  const mainUsage = String(
    br.mainPurpose || ssot.asset_type || hero.assetType || ssot.main_usage || building?.asset_type || ''
  ).trim();
  const structureName = String(br.strctCdNm || ssot.structure || '').trim();

  const posture = normalizeSlidePosture(
    ssot.investment_posture ?? content?.investment_posture ?? content?.posture ?? hero.posture
  );
  const leases = Array.isArray(content?.floor_leases) ? content.floor_leases : [];
  const expectedLeases = Array.isArray(content?.expected_rent_roll) ? content.expected_rent_roll : [];
  const rentRollMeta = content?.rent_roll_meta ?? content?.rentRollMeta;
  const expectedRentRollMeta = content?.expected_rent_roll_meta ?? content?.expectedRentRollMeta;

  const canonicalPoints = resolveCanonicalAxiosHighlights(
    content?.axios_highlights,
    content?.axiosHighlights,
    hero?.keyPoints
  );
  const pointsBase = (
    canonicalPoints && canonicalPoints.length > 0
      ? canonicalPoints
      : [
          { headline: `${zoning !== '-' ? zoning : '핵심 권역'} 입지 여건`, brief: '', tone: 'amber' as const },
          { headline: grossYieldNum > 0 ? `현행 임대수익률 ${grossYieldNum.toFixed(2)}%` : '임차 구성 현황', brief: '', tone: 'sky' as const },
          { headline: landSqm > 0 ? `대지 ${(landSqm * 0.3025).toFixed(1)}평 규모 자산` : '토지·건물 일괄 매각', brief: '', tone: 'mint' as const },
        ]
  ).map((pt) => ({
    ...pt,
    headline: maskProseStr(String(pt.headline || '')),
    brief: pt.brief ? maskProseStr(String(pt.brief)) : '',
  }));

  const rawPhotos: any[] =
    Array.isArray(content?.photos_v2) && content.photos_v2.length > 0
      ? content.photos_v2
      : Array.isArray(content?.photos)
        ? content.photos
        : [];
  const normalizedPhotosForPlanner: GalleryPhotoInput[] = rawPhotos
    .filter((p) => p && typeof p.url === 'string' && p.url.trim().length > 0)
    .map((p, idx) => ({
      url: String(p.url).trim(),
      category: (p.category || (idx === 0 ? 'exterior' : 'interior')) as any,
      caption: maskCaptionStr(p.caption || p.name, ''),
      isHero: Boolean(p.isHero ?? idx === 0),
      ...(p.role ? { role: p.role } : {}),
    }));

  // Compute lease totals & area/unit vacancy with explicit basis
  let totalDepManwon = Number(ssot.total_deposit_manwon ?? 0);
  let totalRentManwon = Number(
    ssot.monthly_rent_total_manwon ??
      ssot.monthly_rent_manwon ??
      (ssot.monthly_rent_total_krw ? Math.round(Number(ssot.monthly_rent_total_krw) / 10000) : 0),
  );
  let totalLeasableSqm = 0;
  let vacantSqm = 0;
  let leasableUnitCount = 0;
  let vacantUnitCount = 0;
  if (leases.length > 0) {
    let calcDep = 0;
    let calcRent = 0;
    for (const r of leases) {
      const stateStr = String(r?.lease_state ?? r?.status ?? '').trim();
      const isOwner = stateStr === '자가사용' || stateStr === 'owner';
      if (isOwner) continue;
      const isVac =
        Boolean(r?.is_vacant) ||
        stateStr === '공실' ||
        stateStr === 'vacant' ||
        String(r?.tenant_name ?? '').trim() === '공실';
      const aSqm = Number(r?.leasable_area_sqm ?? r?.area_sqm ?? r?.areaSqm ?? 0);
      leasableUnitCount += 1;
      if (aSqm > 0) totalLeasableSqm += aSqm;
      if (isVac) {
        vacantUnitCount += 1;
        if (aSqm > 0) vacantSqm += aSqm;
      } else {
        calcDep += Number(r?.deposit_manwon ?? r?.depositManwon ?? 0);
        calcRent += Number(r?.rent_manwon ?? r?.monthly_rent_manwon ?? r?.monthlyRentManwon ?? 0);
      }
    }
    if (calcDep > 0 || totalDepManwon === 0) totalDepManwon = Math.round(calcDep * 10) / 10;
    if (calcRent > 0 || totalRentManwon === 0) totalRentManwon = Math.round(calcRent * 10) / 10;
  }
  const computedGrossYieldNum =
    grossYieldNum > 0
      ? grossYieldNum
      : totalRentManwon > 0 && askManwon > totalDepManwon
        ? ((totalRentManwon * 12) / (askManwon - totalDepManwon)) * 100
        : 0;
  const grossYield = computedGrossYieldNum > 0 ? `${computedGrossYieldNum.toFixed(2)}%` : '-';
  const hasRentFreeLease = leases.some((r: any) => Number(r?.rent_free_months ?? r?.rentFreeMonths ?? 0) > 0);
  const points =
    canonicalPoints && canonicalPoints.length > 0
      ? pointsBase
      : pointsBase.map((pt, idx) =>
          idx === 1 && computedGrossYieldNum > 0 && grossYieldNum <= 0
            ? {
                ...pt,
                headline: `계약 월세 연환산 수익률 ${grossYield} (실투자금 기준${hasRentFreeLease ? ' · 렌트프리 미반영' : ''})`,
              }
            : pt,
        );
  const areaVacancyPct =
    totalLeasableSqm > 0
      ? Number(((vacantSqm / totalLeasableSqm) * 100).toFixed(1))
      : leasableUnitCount > 0
        ? Number(((vacantUnitCount / leasableUnitCount) * 100).toFixed(1))
        : Number(ssot.vacancy_pct ?? 0);
  const hasAreaVacancyBasis = totalLeasableSqm > 0;
  const vacancySummaryText =
    hasAreaVacancyBasis && leasableUnitCount > 0 && vacantUnitCount === 0
      ? '만실 운영 중'
      : leasableUnitCount > 0 && vacantUnitCount === 0
        ? '표시된 계약 기준 공실 없음'
        : leasableUnitCount > 0
          ? `${areaVacancyPct}% (${vacantUnitCount}/${leasableUnitCount}호실)`
          : areaVacancyPct > 0
            ? `${areaVacancyPct}%`
            : '미확인';

  // Expected yield when expectedLeases exist
  let expectedYieldDisplay = '';
  if (expectedLeases.length > 0 && askManwon > 0) {
    let expDep = 0;
    let expRent = 0;
    for (const r of expectedLeases) {
      expDep += Number(r?.deposit_manwon ?? r?.depositManwon ?? 0);
      expRent += Number(r?.rent_manwon ?? r?.monthlyRentManwon ?? 0);
    }
    const expNetInv = Math.max(1, askManwon - expDep);
    if (expRent > 0) {
      expectedYieldDisplay = `${(((expRent * 12) / expNetInv) * 100).toFixed(2)}%`;
    }
  }

  const parseFloorRank = (rawFloor: unknown): number => {
    const s = String(rawFloor ?? '').trim().toUpperCase();
    if (!s || /합계|총계|소계/.test(s)) return -9999;
    const baseMatch = s.match(/^(?:B|지하\s*)(\d+)/);
    if (baseMatch) return -Number(baseMatch[1]);
    const negMatch = s.match(/^-(\d+)$/);
    if (negMatch) return -Number(negMatch[1]);
    const roofMatch = s.match(/^(?:RF|옥상|루프탑)/);
    if (roofMatch) return 900;
    const aboveMatch = s.match(/^(\d+)\s*(?:F|층)?$/);
    if (aboveMatch) return Number(aboveMatch[1]);
    return -500;
  };

  const bodySlidesHtml: Array<(slideNo: string) => string> = [];
  const docDate = (generatedAt || new Date().toISOString()).slice(0, 10).replace(/-/g, '.');
  const rawTitleCandidate = title || ssot.building_name || '투자설명서';
  const maskedTitleBase = disclosurePolicy.hideAddressDetail
    ? maskTitleStr(rawTitleCandidate) || `${addr !== '-' ? `${addr} ` : ''}상업용 빌딩`.trim()
    : rawTitleCandidate;
  const cleanTitle = deduplicateCoverTitleRegions(maskedTitleBase || '투자설명서');
  const titleWithMeta =
    /\([^)]*(?:억|만|협의)[^)]*\)/.test(cleanTitle) || askPrice === '가격 협의'
      ? cleanTitle
      : `${cleanTitle} (${[mainUsage || '빌딩', askPrice.replace(/\s*원$/, '')].filter(Boolean).join(', ')})`;

  // ── 01 요약 (Executive Summary: 6 KPIs + 3 Investment Points) ──
  bodySlidesHtml.push((slideNo) => `
    <section class="im-slide-page" data-slide-key="summary">
      <div class="slide-head"><span class="kicker">${slideNo} · EXECUTIVE SUMMARY</span><h2>핵심 투자 요약</h2></div>
      <div class="slide-body">
        <div class="kpi-grid-6">
          <div class="kpi-box"><div class="lbl">매매 희망가</div><div class="val accent">${escapeHtml(String(askPrice))}</div></div>
          <div class="kpi-box"><div class="lbl">대지면적</div><div class="val">${landSqm > 0 ? `${landSqm.toLocaleString()}㎡ (${(landSqm * 0.3025).toFixed(1)}평)` : '-'}</div></div>
          <div class="kpi-box"><div class="lbl">연면적</div><div class="val">${gfaSqm > 0 ? `${gfaSqm.toLocaleString()}㎡ (${(gfaSqm * 0.3025).toFixed(1)}평)` : '-'}</div></div>
          <div class="kpi-box"><div class="lbl">건축규모</div><div class="val">${escapeHtml(scaleStr)}</div></div>
          <div class="kpi-box"><div class="lbl">현행 임대수익률</div><div class="val">${escapeHtml(grossYield)}</div>${expectedYieldDisplay ? `<div class="sub-note" style="margin-top:4px;color:#B45309;font-weight:700;">갱신·정상화 가정 ${escapeHtml(expectedYieldDisplay)} (추정치·증빙 필요)</div>` : ''}</div>
          <div class="kpi-box"><div class="lbl">공실 현황 (면적 기준)</div><div class="val">${escapeHtml(vacancySummaryText)}</div></div>
        </div>
        <div style="display:grid;gap:10px;">
          ${points
            .slice(0, 3)
            .map(
              (pt, idx) => `
            <div class="point-card">
              <h3><span style="color:#1D4ED8;margin-right:8px;">0${idx + 1}</span>${escapeHtml(String(pt.headline || ''))}</h3>
              ${pt.brief ? `<p>${escapeHtml(String(pt.brief))}</p>` : ''}
            </div>
          `
            )
            .join('')}
        </div>
      </div>
      <div class="slide-foot"><span>용도지역: ${escapeHtml(zoning)}</span><span>${escapeHtml(addr)} · ${slideNo}</span></div>
    </section>
  `);

  // ── 02 물건 개요 (Property Overview) ──
  const rawOverviewRows: Array<[string, string]> = [
    ['소재지', displayAddrLine],
    ['대지면적', landSqm > 0 ? `${landSqm.toLocaleString()}㎡ (${(landSqm * 0.3025).toFixed(1)}평)` : ''],
    ['연면적', gfaSqm > 0 ? `${gfaSqm.toLocaleString()}㎡ (${(gfaSqm * 0.3025).toFixed(1)}평)` : ''],
    ['용도지역 / 지목', [zoning !== '-' ? zoning : '', jimok].filter(Boolean).join(' · ')],
    ['건축규모', scaleStr !== '-' ? scaleStr : ''],
    [
      '건폐율 / 용적률',
      bcrNum > 0 || farNum > 0
        ? `${bcrNum > 0 ? `${bcrNum}%` : '-'} / ${farNum > 0 ? `${farNum}%` : '-'}`
        : '',
    ],
    ['사용승인일', completionDisplay],
    [
      parkingNum > 0 && elevNum > 0 ? '주차 / 승강기' : parkingNum > 0 ? '주차대수' : '승강기',
      parkingNum > 0 && elevNum > 0
        ? `총 ${parkingNum}대 / 승용 ${elevNum}대`
        : parkingNum > 0
          ? `총 ${parkingNum}대`
          : elevNum > 0
            ? `승용 ${elevNum}대`
            : '',
    ],
    ['주용도 / 주구조', [mainUsage, structureName].filter(Boolean).join(' · ')],
  ];
  const overviewRows = rawOverviewRows.filter(([, val]) => Boolean(val && val.trim() && val.trim() !== '-'));
  const heroExteriorPhoto =
    normalizedPhotosForPlanner.find((p) => p.category === 'exterior' || p.isHero) ||
    normalizedPhotosForPlanner[0];

  bodySlidesHtml.push((slideNo) => `
    <section class="im-slide-page" data-slide-key="building">
      <div class="slide-head"><span class="kicker">${slideNo} · PROPERTY OVERVIEW</span><h2>물건 개요</h2></div>
      <div class="slide-body">
        <div class="${heroExteriorPhoto ? 'split-2col' : ''}" style="flex:1;align-items:stretch;">
          <div>
            <table class="slide-table kv-table">
              <tbody>
                ${overviewRows
                  .map(
                    ([k, v]) =>
                      `<tr><th>${escapeHtml(k)}</th><td style="text-align:left;font-weight:600;">${escapeHtml(v)}</td></tr>`
                  )
                  .join('')}
              </tbody>
            </table>
          </div>
          ${
            heroExteriorPhoto
              ? `<div class="media-frame">
                  <img src="${escapeHtml(heroExteriorPhoto.url)}" alt="${escapeHtml(heroExteriorPhoto.caption || '대표 외관')}" crossorigin="anonymous" />
                  <p class="sub-note" style="margin-top:6px;">${escapeHtml(heroExteriorPhoto.caption || '건물 외관 전경')}</p>
                </div>`
              : ''
          }
        </div>
      </div>
      <div class="slide-foot"><span>건축물대장 및 토지이용계획확인원 기준</span><span>${escapeHtml(addr)} · ${slideNo}</span></div>
    </section>
  `);

  // ── 03 입지 및 교통 여건 (Location & Access — Open Table + 4-Stage Signal Stepper, Zero Duplicate Bullets) ──
  const coords = content?.coordinates ?? ssot?.coordinates;
  const hasValidCoords =
    coords &&
    Number.isFinite(Number(coords.lat)) &&
    Number.isFinite(Number(coords.lng)) &&
    Number(coords.lat) > 33 &&
    Number(coords.lng) > 124;
  const locationMapSrc =
    (typeof enrichment?.locationMapImage === 'string' && enrichment.locationMapImage.trim()) ||
    (hasValidCoords ? `/api/public/map/static?lat=${Number(coords.lat)}&lng=${Number(coords.lng)}&level=4` : '');
  const nearestSt = enrichment?.locationPoi?.nearestStation;
  const stLine = nearestSt?.name
    ? `${nearestSt.name}${nearestSt.walkMinutes ? ` 도보 약 ${nearestSt.walkMinutes}분` : ''}${nearestSt.distanceM ? ` (직선 약 ${Number(nearestSt.distanceM).toLocaleString()}m)` : ''}`
    : '';
  const poiCounts = enrichment?.locationPoi?.poiCounts;
  const foodCnt = Number(poiCounts?.restaurant ?? poiCounts?.food ?? 0);
  const cafeCnt = Number(poiCounts?.cafe ?? 0);
  const convCnt = Number(poiCounts?.convenience ?? 0);
  const aptHouseholdsCnt = Number(
    typeof enrichment?.locationPoi?.apartmentHouseholds === 'number'
      ? enrichment.locationPoi.apartmentHouseholds
      : enrichment?.locationPoi?.apartmentHouseholds?.totalHouseholds ?? 0,
  );
  const poiLine =
    foodCnt + cafeCnt > 0
      ? `반경 500m 내 음식점·카페 ${(foodCnt + cafeCnt).toLocaleString()}개소${
          Number(poiCounts?.busStop || 0) > 0 ? ` · 버스정류장 ${Number(poiCounts.busStop)}개소` : ''
        } 분포`
      : '주변 업무·근린상업 시설 및 생활 편의 인프라 인접 권역';
  const locNote = maskProseStr(String(content?.broker_extras?.location_note || '').trim());

  const mergedStationsForHtml = mergeSubwayLinesFromSpots(
    nearestSt,
    Array.isArray(enrichment?.locationPoi?.keySpots) ? enrichment.locationPoi.keySpots : [],
    Array.isArray(enrichment?.locationPoi?.candidateSpots) ? enrichment.locationPoi.candidateSpots : [],
    [],
  );
  const rawPnuForSignal = String(content?.pnu ?? ssot?.pnu ?? parcels[0]?.pnu ?? '').replace(/\D/g, '');
  const prebuiltGrades = Array.isArray(content?.pptx_sections?.location?.right?.locationGrades)
    ? content.pptx_sections.location.right.locationGrades
    : null;
  const resolvedHtmlSignals =
    prebuiltGrades && prebuiltGrades.length === 4
      ? prebuiltGrades
      : computeLocationFourGrades({
          mergedStations: mergedStationsForHtml,
          roadSummaryShort: roadAddr || lup?.roadAccess || undefined,
          foodCount: foodCnt,
          cafeCount: cafeCnt,
          convCount: convCnt,
          aptHouseholds: aptHouseholdsCnt,
          address: roadAddr || addr,
          pnu: /^\d{19}$/.test(rawPnuForSignal) ? rawPnuForSignal : undefined,
          manualOverrides: content?.broker_extras?.location_grades ?? null,
        });

  const locSpecRows: Array<[string, string]> = [
    ['소재지', displayAddrLine],
    ['대중교통', stLine || '인근 주요 간선도로 및 대중교통 정류장 이용이 편리한 입지'],
    ['배후·상권', poiLine],
    ...(locNote ? [['중개사 입지 메모', locNote] as [string, string]] : []),
  ];

  bodySlidesHtml.push((slideNo) => `
    <section class="im-slide-page" data-slide-key="location">
      <div class="slide-head"><span class="kicker">${slideNo} · LOCATION &amp; ACCESS</span><h2>입지 정보</h2></div>
      <div class="slide-body">
        <div class="${locationMapSrc ? 'split-2col' : ''}" style="flex:1;align-items:stretch;">
          ${
            locationMapSrc
              ? `<div class="media-frame">
                  <img src="${escapeHtml(locationMapSrc)}" alt="본건 위치도" crossorigin="anonymous" />
                  <p class="sub-note" style="margin-top:6px;">대상지 위치도 (${escapeHtml(addr)})</p>
                </div>`
              : ''
          }
          <div style="display:flex;flex-direction:column;gap:14px;justify-content:space-between;">
            <table class="slide-table kv-table open-rule-table">
              <thead><tr><th colspan="2" style="text-align:left;">입지 및 접근성 제원</th></tr></thead>
              <tbody>
                ${locSpecRows
                  .map(
                    ([k, v]) =>
                      `<tr><th>${escapeHtml(k)}</th><td style="text-align:left;font-weight:${k === '소재지' || k === '대중교통' ? '700' : '500'};">${escapeHtml(v)}</td></tr>`,
                  )
                  .join('')}
              </tbody>
            </table>
            <div data-location-signals="true" style="display:flex;flex-direction:column;gap:8px;">
              <div style="border-top:2px solid #0F172A;padding-top:6px;font-size:14px;font-weight:800;color:#0F172A;">입지 · 시장 4단계 시그널</div>
              <div style="display:grid;grid-template-columns:repeat(2,1fr);gap:10px;">
                ${resolvedHtmlSignals
                  .map((sig: any) => {
                    const gKey = (sig.grade || '양호') as keyof typeof LOCATION_SIGNAL_META;
                    const meta = LOCATION_SIGNAL_META[gKey] || LOCATION_SIGNAL_META['양호'];
                    return `<div style="background:${meta.cardBg};border:1px solid ${meta.cardBorder};border-radius:10px;padding:10px 12px;display:flex;flex-direction:column;gap:5px;">
                      <div style="display:flex;align-items:center;justify-content:space-between;gap:6px;">
                        <span style="font-size:13.5px;font-weight:800;color:#0F172A;">${escapeHtml(String(sig.label || ''))}</span>
                        <span style="background:${meta.pillBg};color:${meta.pillText};font-size:12px;font-weight:800;padding:2px 8px;border-radius:999px;white-space:nowrap;">${escapeHtml(String(sig.grade || '양호'))} ${meta.dots}</span>
                      </div>
                      <div style="font-size:12.5px;color:#334155;font-weight:600;">${escapeHtml(maskProseStr(String(sig.basis || '')))}${sig.isManual ? ' · 중개사 지정' : ''}</div>
                    </div>`;
                  })
                  .join('')}
              </div>
            </div>
          </div>
        </div>
      </div>
      <div class="slide-foot"><span>© 카카오맵 · 한국부동산원 R-ONE 지가변동률 기준</span><span>${escapeHtml(addr)} · ${slideNo}</span></div>
    </section>
  `);

  // ── 04 토지이용계획 및 지적도 (Land & Cadastral — 2-Tier Legal Triage) ──
  const rawPnu = rawPnuForSignal;
  const pnuList: string[] = [];
  if (/^\d{19}$/.test(rawPnu)) pnuList.push(rawPnu);
  if (Array.isArray(content?.pnus)) {
    for (const p of content.pnus) {
      const d = String(p || '').replace(/\D/g, '');
      if (/^\d{19}$/.test(d) && !pnuList.includes(d)) pnuList.push(d);
    }
  }
  const cadastralSrc =
    (typeof enrichment?.cadastralMapImage === 'string' && enrichment.cadastralMapImage.trim()) ||
    (pnuList.length > 0
      ? `/api/public/map/cadastral?pnu=${pnuList[0]}${pnuList.length > 1 ? `&pnus=${pnuList.slice(0, 10).join(',')}` : ''}${
          hasValidCoords ? `&lat=${Number(coords.lat)}&lng=${Number(coords.lng)}` : ''
        }`
      : '');
  const officialPriceSqm = Number(
    enrichment?.landPriceHistory?.latestPricePerSqm ??
      lup?.pblntfPclnd ??
      ssot?.official_land_price_per_sqm ??
      0
  );
  const officialPriceDisplay =
    officialPriceSqm > 0
      ? `${officialPriceSqm.toLocaleString()}원/㎡ (평당 약 ${Math.round((officialPriceSqm * 3.305785) / 10000).toLocaleString()}만원)`
      : '국토교통부 개별공시지가 고시 기준';
  const rawOtherLaws = maskProseStr(String(lup?.etcLawAreaDstrcNm || content?.broker_extras?.regulation_note || '').trim());
  const triagedLaws = triageLandUseRegulations(rawOtherLaws);
  const otherLawsHtml =
    triagedLaws.primaryText || triagedLaws.secondaryText
      ? [
          triagedLaws.primaryText
            ? `<div style="font-weight:700;color:#0F172A;">${escapeHtml(triagedLaws.primaryText)}</div>`
            : '',
          triagedLaws.secondaryText
            ? `<div style="font-size:12px;color:#52606D;margin-top:3px;">${escapeHtml(triagedLaws.secondaryText)}</div>`
            : '',
        ]
          .filter(Boolean)
          .join('')
      : escapeHtml(rawOtherLaws || '토지이음 공적장부 기준 확인');

  bodySlidesHtml.push((slideNo) => `
    <section class="im-slide-page" data-slide-key="land">
      <div class="slide-head"><span class="kicker">${slideNo} · LAND USE &amp; CADASTRAL</span><h2>토지 정보</h2></div>
      <div class="slide-body">
        <div class="${cadastralSrc ? 'split-2col' : ''}" style="flex:1;align-items:stretch;">
          <div style="display:flex;flex-direction:column;gap:14px;">
            <table class="slide-table kv-table open-rule-table">
              <thead><tr><th colspan="2" style="text-align:left;">토지 개요 및 공적 규제</th></tr></thead>
              <tbody>
                <tr><th>지번 소재지</th><td style="text-align:left;font-weight:600;">${escapeHtml(jibunAddr)}</td></tr>
                <tr><th>지목</th><td style="text-align:left;">${escapeHtml(jimok)}</td></tr>
                <tr><th>대지면적</th><td style="text-align:left;font-weight:700;">${landSqm > 0 ? `${landSqm.toLocaleString()}㎡ (${(landSqm * 0.3025).toFixed(1)}평)${parcelCount > 1 ? ` · ${parcelCount}필지 합계` : ''}` : '-'}</td></tr>
                <tr><th>개별공시지가</th><td style="text-align:left;">${escapeHtml(officialPriceDisplay)}</td></tr>
                <tr><th>국토계획법 지역·지구</th><td style="text-align:left;font-weight:700;">${escapeHtml(zoning)}</td></tr>
                <tr><th>타 법령 지역·지구등</th><td style="text-align:left;">${otherLawsHtml}</td></tr>
              </tbody>
            </table>
          </div>
          ${
            cadastralSrc
              ? `<div class="media-frame">
                  <img src="${escapeHtml(cadastralSrc)}" alt="지적도 및 용도지역도" crossorigin="anonymous" />
                  <p class="sub-note" style="margin-top:6px;">토지이음 지적도 현황 (${escapeHtml(jibunAddr)})</p>
                </div>`
              : ''
          }
        </div>
      </div>
      <div class="slide-foot"><span>토지이음 토지이용계획확인원 기준</span><span>${escapeHtml(addr)} · ${slideNo}</span></div>
    </section>
  `);

  // ── 05 층별 임대차 현황 (Rent Roll — DeckPlan parity with Basic IM) ──
  const includeRentRoll =
    posture === 'income' ||
    expectedLeases.length > 0 ||
    (posture === 'owner_occupied' && leases.length > 0);

  const pushLeaseTableSlides = (
    rows: any[],
    heading: string,
    note: string,
    metaInput: { area_input_unit?: unknown } | null | undefined = rentRollMeta
  ) => {
    const unitPref = resolveAreaInputUnit(metaInput);
    const unitSym = areaUnitLabel(unitPref);
    const hasExclusive = rows.some(
      (r: any) => Number(r?.exclusive_area_sqm ?? r?.exclusiveAreaSqm ?? 0) > 0
    );
    const hasExpiry = rows.some((r: any) => {
      const e = String(r?.lease_end ?? r?.contract_end ?? r?.leaseExpiry ?? '').trim();
      return Boolean(e && e !== '-');
    });
    const sorted = [...rows].sort((a, b) => parseFloorRank(b?.floor) - parseFloorRank(a?.floor));
    const pageSize = 15;
    const chunks: any[][] = [];
    if (sorted.length === 0) {
      chunks.push([]);
    } else {
      for (let i = 0; i < sorted.length; i += pageSize) {
        chunks.push(sorted.slice(i, i + pageSize));
      }
    }

    chunks.forEach((chunk, pageIdx) => {
      const pageSuffix = chunks.length > 1 ? ` (${pageIdx + 1}/${chunks.length})` : '';
      const bodyRows = chunk
        .map((r: any) => {
          const floor = escapeHtml(String(r.floor ?? '-'));
          const baseTenantRaw = maskProseStr(maskImTenantDisplay(r, disclosurePolicy, '-'));
          const stateStr = String(r?.lease_state ?? r?.status ?? '').trim();
          const isJeonse = stateStr === '전세' || stateStr === 'jeonse';
          const isUnconfirmed = stateStr === '미확인' || stateStr === 'unconfirmed';
          const rfMonths = Number(r?.rent_free_months ?? r?.rentFreeMonths ?? 0);
          const conditionTags: string[] = [];
          if (isJeonse && !baseTenantRaw.includes('전세')) conditionTags.push('전세');
          if (isUnconfirmed && !baseTenantRaw.includes('미확인')) conditionTags.push('미확인');
          if (Number.isFinite(rfMonths) && rfMonths > 0 && !baseTenantRaw.includes('렌트프리')) {
            conditionTags.push(`렌트프리 ${rfMonths}개월`);
          }
          const tenantWithTags =
            conditionTags.length > 0
              ? `${baseTenantRaw} · ${conditionTags.join(' · ')}`
              : baseTenantRaw;
          const tenant = escapeHtml(tenantWithTags);
          const dep = Number(r.deposit_manwon ?? r.depositManwon ?? 0);
          const rent = Number(r.rent_manwon ?? r.monthly_rent_manwon ?? r.monthlyRentManwon ?? 0);
          const mgmt = Number(
            r.mgmt_fee_manwon ??
              r.maintenance_fee_manwon ??
              r.managementFeeManwon ??
              r.maintenanceManwon ??
              0,
          );
          const isProxy = Boolean(r.area_sqm_is_proxy ?? r.areaSqmIsProxy);
          const area = Number(
            r.leasable_area_sqm ?? r.area_sqm ?? r.areaSqm ?? r.leasableAreaSqm ?? 0
          );
          const exclArea = Number(r.exclusive_area_sqm ?? r.exclusiveAreaSqm ?? 0);
          const areaUnitVal = !isProxy && area > 0 ? sqmToInputUnit(area, unitPref) : null;
          const exclUnitVal = exclArea > 0 ? sqmToInputUnit(exclArea, unitPref) : null;
          const areaCell = areaUnitVal !== null ? `${areaUnitVal.toFixed(1)}${unitSym}` : '-';
          const exclCell = exclUnitVal !== null ? `${exclUnitVal.toFixed(1)}${unitSym}` : '-';
          const rentCell = isJeonse
            ? '0원 (전세)'
            : isUnconfirmed
              ? '미확인'
              : rent > 0
                ? `${rent.toLocaleString()}만`
                : '-';
          const depCell = isUnconfirmed && dep <= 0 ? '미확인' : dep > 0 ? `${dep.toLocaleString()}만` : '-';
          const expiryCell = escapeHtml(normalizeLeaseExpiryDisplay(r?.lease_end ?? r?.contract_end ?? r?.leaseExpiry ?? ''));
          return `<tr>
        <td>${floor}</td>
        <td style="text-align:left;font-weight:700;">${tenant}</td>
        <td>${areaCell}</td>${hasExclusive ? `\n        <td>${exclCell}</td>` : ''}
        <td>${depCell}</td>
        <td>${rentCell}</td>
        <td>${mgmt > 0 ? `${mgmt.toLocaleString()}만` : '-'}</td>${hasExpiry ? `\n        <td>${expiryCell}</td>` : ''}
      </tr>`;
        })
        .join('');
      const colSpan = 6 + (hasExclusive ? 1 : 0) + (hasExpiry ? 1 : 0);
      const rowsDepTotal = rows.reduce(
        (s: number, r: any) => s + Number(r?.deposit_manwon ?? r?.depositManwon ?? 0),
        0,
      );
      const rowsRentTotal = rows.reduce(
        (s: number, r: any) => s + Number(r?.rent_manwon ?? r?.monthly_rent_manwon ?? r?.monthlyRentManwon ?? 0),
        0,
      );
      const displayDepTotal = rows.length > 0 ? Math.round(rowsDepTotal * 10) / 10 : totalDepManwon;
      const displayRentTotal = rows.length > 0 ? Math.round(rowsRentTotal * 10) / 10 : totalRentManwon;
      const tenantHeader = disclosurePolicy.hideTenantNames ? '업종 (상호 비공개)' : '임차인';
      bodySlidesHtml.push((slideNo) => `
        <section class="im-slide-page" data-slide-key="rentRoll">
          <div class="slide-head"><span class="kicker">${slideNo} · RENT ROLL</span><h2>${escapeHtml(heading + pageSuffix)}</h2></div>
          <div class="slide-body">
            <div style="display:flex;justify-content:space-between;align-items:center;">
              <p class="sub-note">${escapeHtml(note)}</p>
              <p class="sub-note" style="font-weight:800;color:#0F172A;">보증금 합계 ${displayDepTotal.toLocaleString()}만원 · 월임대료 합계 ${displayRentTotal.toLocaleString()}만원 · 공실 ${escapeHtml(vacancySummaryText)}</p>
            </div>
            <table class="slide-table compact-table">
              <thead><tr><th>층</th><th>${tenantHeader}</th><th>임대면적(${unitSym})</th>${hasExclusive ? `<th>전용면적(${unitSym})</th>` : ''}<th>보증금</th><th>월임대료</th><th>관리비</th>${hasExpiry ? '<th>만기일</th>' : ''}</tr></thead>
              <tbody>${bodyRows || `<tr><td colspan="${colSpan}">임대차 세부 내역은 현장 실사 단계에서 확인됩니다.</td></tr>`}</tbody>
            </table>
          </div>
          <div class="slide-foot"><span>${escapeHtml(brokerInfo.company || 'CREDEAL')}</span><span>${escapeHtml(addr)} · ${slideNo}</span></div>
        </section>
      `);
    });
  };

  if (includeRentRoll) {
    pushLeaseTableSlides(
      leases,
      '층별 임대차 현황',
      hasAreaVacancyBasis
        ? '※ 현행 임대차 계약 현황 기준 (면적공실률 및 공실 호실수 병기)'
        : '※ 현행 임대차 계약 현황 기준 (입력된 계약 호실 기준)',
      rentRollMeta,
    );
  }
  if (expectedLeases.length > 0) {
    pushLeaseTableSlides(
      expectedLeases,
      '기대수익률 임대차 현황',
      '※ 임차인 재계약·수선비·보증금 확정 전 참고용 추정치 (증빙 필요)',
      expectedRentRollMeta || rentRollMeta
    );
  }

  // ── 06 수익률 및 공시지가 분석 (Yield & Land Price History — income or expectedRentRoll) ──
  const includeYieldSlide = posture === 'income' || expectedLeases.length > 0;
  if (includeYieldSlide) {
    const netInvManwon = Math.max(0, askManwon - totalDepManwon);
    const netInvEok =
      netInvManwon > 0
        ? `${Number((netInvManwon / 10000).toFixed(2)).toLocaleString('ko-KR', { maximumFractionDigits: 2 })}억 원`
        : '-';
    const landPerPyeongManwon =
      askManwon > 0 && landSqm > 0 ? Math.round(askManwon / (landSqm * 0.3025)) : 0;
    const gfaPerPyeongManwon =
      askManwon > 0 && gfaSqm > 0 ? Math.round(askManwon / (gfaSqm * 0.3025)) : 0;
    const lphMetrics = computeDisplayedLandPriceMetrics(enrichment?.landPriceHistory, { maxYears: 10 });
    const landHistory = lphMetrics.displayedPoints;
    const maxHistPrice =
      landHistory.length > 0 ? Math.max(...landHistory.map((h) => h.pricePerSqm), 1) : 1;
    const isDenseHtmlBars = landHistory.length > 6;

    bodySlidesHtml.push((slideNo) => `
      <section class="im-slide-page" data-slide-key="yieldFormula">
        <div class="slide-head"><span class="kicker">${slideNo} · YIELD &amp; VALUATION</span><h2>투자수익률 분석</h2></div>
        <div class="slide-body">
          <div class="split-2col" style="flex:1;align-items:stretch;">
            <div>
              <table class="slide-table kv-table">
                <thead><tr><th colspan="2" style="text-align:left;">현금흐름 및 수익률 산출 내역</th></tr></thead>
                <tbody>
                  <tr><th>매매 희망가</th><td style="text-align:right;font-weight:800;">${escapeHtml(String(askPrice))}</td></tr>
                  <tr><th>인수 보증금 합계</th><td style="text-align:right;">${totalDepManwon > 0 ? `${totalDepManwon.toLocaleString()}만원` : '-'}</td></tr>
                  <tr><th>보증금 차감 실투자금</th><td style="text-align:right;font-weight:700;">${escapeHtml(netInvEok)}</td></tr>
                  <tr><th>${leases.some((r: any) => Number(r?.rent_free_months ?? r?.rentFreeMonths ?? 0) > 0) ? '월 임대수익 / 연 환산 (계약 월세 기준 · 렌트프리 미반영)' : '월 임대수익 / 연 환산 (계약 월세 기준)'}</th><td style="text-align:right;font-weight:700;">${totalRentManwon > 0 ? `월 ${totalRentManwon.toLocaleString()}만원 / 연 ${(totalRentManwon * 12).toLocaleString()}만원` : '-'}</td></tr>
                  <tr><th>계약 월세 연환산 수익률 (보증금 차감 실투자금 기준)</th><td style="text-align:right;font-weight:900;color:#1D4ED8;">${escapeHtml(grossYield)}</td></tr>
                  <tr><th>순영업수익률 (Cap Rate · NOI 기준)</th><td style="text-align:right;font-weight:700;">${escapeHtml(capRateNum > 0 && (Number(ssot.noi_krw ?? ssot.noi_manwon ?? 0) > 0 || Number(ssot.opex_ratio_pct ?? 0) > 0) ? `${capRateDisplay} (NOI 입력 기준)` : '산정 보류 (공실·운영경비 실사 후 확정)')}</td></tr>
                  ${expectedYieldDisplay ? `<tr><th>기대수익률 (안정화 시)</th><td style="text-align:right;font-weight:900;color:#B45309;">${escapeHtml(expectedYieldDisplay)}</td></tr>` : ''}
                  ${landPerPyeongManwon > 0 ? `<tr><th>토지 / 연면적 평당 단가</th><td style="text-align:right;">토지 ${landPerPyeongManwon.toLocaleString()}만원/평${gfaPerPyeongManwon > 0 ? ` · 건물 ${gfaPerPyeongManwon.toLocaleString()}만원/평` : ''}</td></tr>` : ''}
                </tbody>
              </table>
            </div>
            <div class="kpi-box" style="display:flex;flex-direction:column;justify-content:space-between;">
              <div>
                <div style="display:flex;align-items:baseline;justify-content:space-between;gap:8px;flex-wrap:wrap;">
                  <div class="lbl" style="font-size:14px;color:#0F172A;">${escapeHtml(lphMetrics.firstYear && lphMetrics.lastYear ? `개별공시지가 변동 추이 (${lphMetrics.firstYear}~${lphMetrics.lastYear}, 원/㎡)` : '개별공시지가 변동 추이 (원/㎡)')}</div>
                  ${landHistory.length >= 2 && lphMetrics.kpiValue !== '-' ? `<div style="font-size:13px;font-weight:800;color:#B45309;">연평균 ${escapeHtml(lphMetrics.kpiValue)}</div>` : ''}
                </div>
                <p class="sub-note" style="margin-bottom:12px;">국토교통부 공시 기준 연도별 토지 공시가격 흐름</p>
              </div>
              ${
                landHistory.length > 0
                  ? `<div style="display:flex;align-items:flex-end;gap:${isDenseHtmlBars ? '6px' : '10px'};height:230px;padding:12px 6px 4px;border-bottom:1px solid #CBD5E1;">
                      ${landHistory
                        .map((h) => {
                          const barH = Math.max(24, Math.round((h.pricePerSqm / maxHistPrice) * 175));
                          const manSqm = Math.round(h.pricePerSqm / 10000);
                          return `<div style="flex:1;display:flex;flex-direction:column;align-items:center;gap:4px;">
                            <span style="font-size:${isDenseHtmlBars ? '10px' : '11px'};font-weight:700;color:#334155;">${isDenseHtmlBars ? manSqm.toLocaleString() : `${manSqm.toLocaleString()}만`}</span>
                            <div style="width:100%;max-width:${isDenseHtmlBars ? '28px' : '38px'};height:${barH}px;background:#1D4ED8;border-radius:6px 6px 0 0;"></div>
                            <span style="font-size:${isDenseHtmlBars ? '11px' : '12px'};font-weight:700;color:#475569;">${String(h.year).slice(-2)}년</span>
                          </div>`;
                        })
                        .join('')}
                    </div>`
                  : `<div style="flex:1;display:flex;flex-direction:column;justify-content:center;gap:8px;">
                      <p class="sub-note">기준 개별공시지가: ${escapeHtml(officialPriceDisplay)}</p>
                      <p class="sub-note">토지 용도지역: ${escapeHtml(zoning)}</p>
                    </div>`
              }
              <p class="sub-note" style="margin-top:8px;">※ 임대수익률과 토지 공시지가는 각 항목별 독립 지표로 참고하시기 바랍니다.</p>
            </div>
          </div>
        </div>
        <div class="slide-foot"><span>국토교통부·한국부동산원 공적 지표 및 임대차 현황 기준</span><span>${escapeHtml(addr)} · ${slideNo}</span></div>
      </section>
    `);
  }

  // ── Optional 인근 실거래 비교 (Market Comps) ──
  const brokerComps: any[] = Array.isArray(content?.broker_extras?.comps)
    ? content.broker_extras.comps.filter((c: any) => c && (c.address || c.price_manwon || c.deal_date))
    : [];
  if (brokerComps.length > 0) {
    bodySlidesHtml.push((slideNo) => `
      <section class="im-slide-page" data-slide-key="brokerComps">
        <div class="slide-head"><span class="kicker">${slideNo} · MARKET COMPARABLES</span><h2>인근 실거래 비교</h2></div>
        <div class="slide-body">
          <table class="slide-table">
            <thead><tr><th>소재지 / 건물명</th><th>거래시기</th><th>용도지역</th><th>대지면적</th><th>거래금액</th></tr></thead>
            <tbody>
              ${brokerComps
                .slice(0, 8)
                .map(
                  (c: any) => `<tr>
                <td style="text-align:left;font-weight:700;">${escapeHtml(c.address ? maskAddrStr(String(c.address)) : maskProseStr(String(c.name || '-')))}</td>
                <td>${escapeHtml(String(c.deal_date || c.dealDate || '-'))}</td>
                <td>${escapeHtml(String(c.zoning || '-'))}</td>
                <td>${Number(c.land_area_sqm || 0) > 0 ? `${Number(c.land_area_sqm).toLocaleString()}㎡` : '-'}</td>
                <td style="font-weight:700;">${Number(c.price_manwon || 0) > 0 ? `${(Number(c.price_manwon) / 10000).toFixed(1)}억` : escapeHtml(String(c.price || '-'))}</td>
              </tr>`
                )
                .join('')}
            </tbody>
          </table>
        </div>
        <div class="slide-foot"><span>국토교통부 실거래가 공개시스템 및 인근 사례 기준</span><span>${escapeHtml(addr)} · ${slideNo}</span></div>
      </section>
    `);
  }

  // ── 07~08 현장 사진 (Gallery — exact 1:1 split with planGallerySlides) ──
  const gallerySpecs = planGallerySlides(normalizedPhotosForPlanner, posture, 'credeal_basic').slice(0, 2);
  if (gallerySpecs.length > 0) {
    for (const gSpec of gallerySpecs) {
      const cols = gSpec.photos.length >= 5 ? 3 : gSpec.photos.length >= 2 ? 2 : 1;
      const imgHeight = gSpec.photos.length >= 4 ? 195 : 340;
      bodySlidesHtml.push((slideNo) => `
        <section class="im-slide-page" data-slide-key="${escapeHtml(gSpec.dataKey)}">
          <div class="slide-head"><span class="kicker">${slideNo} · ${escapeHtml(gSpec.kicker.toUpperCase())}</span><h2>${escapeHtml(gSpec.title)}</h2></div>
          <div class="slide-body">
            <div class="photo-grid" style="grid-template-columns: repeat(${cols}, 1fr);">
              ${gSpec.photos
                .slice(0, 6)
                .map((p, idx) => {
                  const cleanCap = maskCaptionStr(p.caption, `${gSpec.title} ${idx + 1}`);
                  return `
                <div>
                  <img src="${escapeHtml(String(p.url || ''))}" alt="${escapeHtml(cleanCap)}" style="height:${imgHeight}px;" crossorigin="anonymous" />
                  <p class="sub-note" style="margin-top:6px;">${escapeHtml(cleanCap)}</p>
                </div>
              `;
                })
                .join('')}
            </div>
          </div>
          <div class="slide-foot"><span>${escapeHtml(brokerInfo.company || 'CREDEAL')}</span><span>${gSpec.photos.length}컷 수록 · ${slideNo}</span></div>
        </section>
      `);
    }
  } else {
    bodySlidesHtml.push((slideNo) => `
      <section class="im-slide-page" data-slide-key="gallery">
        <div class="slide-head"><span class="kicker">${slideNo} · GALLERY</span><h2>현장 사진</h2></div>
        <div class="slide-body" style="justify-content:center;align-items:center;">
          <div class="kpi-box" style="text-align:center;max-width:640px;">
            <div class="val" style="font-size:20px;margin-bottom:8px;">현장 실사 및 내·외관 사진 안내</div>
            <p class="sub-note">세부 층별 내·외관 사진은 전담 공인중개사 문의 및 현장 방문 실사 시 상세 안내해 드립니다.</p>
          </div>
        </div>
        <div class="slide-foot"><span>${escapeHtml(brokerInfo.company || 'CREDEAL')}</span><span>${escapeHtml(addr)} · ${slideNo}</span></div>
      </section>
    `);
  }

  // ── 09 문의 및 유의사항 (Advisor & Statutory Disclosure — deduplicated 등록번호!) ──
  const cleanLicenseValue = String(brokerInfo.licenseNumber || '')
    .replace(/^\s*등록번호\s*[:：]?\s*/i, '')
    .trim();
  const handoverLine = maskProseStr(String(content?.handover_note ?? ssot?.handover_note ?? '').trim());
  const closingLine = maskProseStr(String(content?.closingLine ?? content?.closing_line ?? ssot?.closing_line ?? '').trim());

  bodySlidesHtml.push((slideNo) => `
    <section class="im-slide-page" data-slide-key="closing">
      <div class="slide-head"><span class="kicker">${slideNo} · ADVISOR &amp; STATUTORY DISCLOSURE</span><h2>문의 및 유의사항</h2></div>
      <div class="slide-body" style="justify-content:center;gap:20px;">
        ${
          closingLine || handoverLine
            ? `<div class="point-card">
                <h3>거래 조건 및 안내 말씀</h3>
                <p>${escapeHtml([closingLine, handoverLine ? `명도·인도 조건: ${handoverLine}` : ''].filter(Boolean).join(' · '))}</p>
              </div>`
            : ''
        }
        <div class="kpi-box" style="display:flex;justify-content:space-between;align-items:center;border-top:4px solid #0F172A;">
          <div style="display:flex;flex-direction:column;gap:6px;">
            <div class="lbl">전담 매각자문 · 중개사무소 법정 표시사항</div>
            <div class="val" style="font-size:26px;margin-bottom:4px;">${escapeHtml(brokerInfo.displayName)}</div>
            <p class="sub-note" style="font-size:15px;color:#0F172A;">${escapeHtml(
              [
                brokerInfo.company ? `상호: ${brokerInfo.company}` : '',
                brokerInfo.representativeName ? `대표자: ${brokerInfo.representativeName}` : '',
                cleanLicenseValue ? `등록번호: ${cleanLicenseValue}` : '',
                brokerInfo.phone ? `연락처: ${brokerInfo.phone}` : '',
              ]
                .filter(Boolean)
                .join(' · ')
            )}</p>
            ${brokerInfo.officeAddress ? `<p class="sub-note" style="font-size:14px;">소재지: ${escapeHtml(brokerInfo.officeAddress)}</p>` : ''}
          </div>
          ${qrDataUri ? `<img src="${qrDataUri}" alt="모바일 IM QR" style="width:110px;height:110px;border-radius:8px;" />` : ''}
        </div>
        <p class="sub-note">본 자료는 공공데이터 및 중개인 입력 정보를 바탕으로 작성된 투자 참고용 자료이며, 최종 매매계약 체결 전 등기사항전부증명서·건축물대장·임대차계약서 원본 등 공적장부와 현장 실사를 반드시 확인하시기 바랍니다.</p>
      </div>
      <div class="slide-foot"><span>CREDEAL Investment Memorandum</span><span>${escapeHtml(addr)} · ${slideNo}</span></div>
    </section>
  `);

  const renderedBodySlides = bodySlidesHtml
    .map((renderFn, idx) => renderFn(String(idx + 1).padStart(2, '0')))
    .join('\n');

  return `<!DOCTYPE html>
<html lang="ko">
<head>
<meta charset="UTF-8" />
<title>${escapeHtml(titleWithMeta)} - 16:9 PDF Slides</title>
<style>
  @page { size: 13.333in 7.5in landscape; margin: 0; }
  * { box-sizing: border-box; margin: 0; padding: 0; }
  body { background: #E2E8F0; font-family: 'Malgun Gothic', 'Apple SD Gothic Neo', sans-serif; color: #0F172A; font-variant-numeric: tabular-nums; word-break: keep-all; overflow-wrap: anywhere; }
  .im-slide-page {
    width: 1280px;
    height: 720px;
    background: #FAF9F5;
    margin: 16px auto;
    padding: 40px 52px 32px;
    display: flex;
    flex-direction: column;
    justify-content: space-between;
    position: relative;
    overflow: hidden;
    page-break-after: always;
    break-after: page;
    border: 1px solid #CBD5E1;
    font-variant-numeric: tabular-nums;
  }
  .im-slide-page.cover {
    background: #0F172A;
    color: #FFFFFF;
    border: none;
  }
  .slide-head { border-bottom: 2px solid #D97706; padding-bottom: 10px; margin-bottom: 16px; }
  .slide-head .kicker { display: block; font-size: 13px; font-weight: 800; letter-spacing: 0.12em; color: #B45309; margin-bottom: 4px; }
  .slide-head h2 { font-size: 26px; font-weight: 900; color: #0F172A; }
  .slide-body { flex: 1; min-height: 0; display: flex; flex-direction: column; justify-content: flex-start; gap: 14px; }
  .slide-foot { border-top: 1px solid #CBD5E1; padding-top: 10px; display: flex; justify-content: space-between; font-size: 13px; color: #475569; font-weight: 600; }
  .kpi-grid-6 { display: grid; grid-template-columns: repeat(3, 1fr); gap: 12px; }
  .kpi-box { background: #FFFFFF; border: 1px solid #CBD5E1; border-radius: 10px; padding: 14px 18px; }
  .kpi-box .lbl { font-size: 12px; font-weight: 700; color: #64748B; margin-bottom: 6px; }
  .kpi-box .val { font-size: 20px; font-weight: 900; color: #0F172A; }
  .kpi-box .val.accent { color: #1D4ED8; }
  .split-2col { display: grid; grid-template-columns: 1.08fr 0.92fr; gap: 20px; }
  .media-frame { background: #FFFFFF; border: 1px solid #CBD5E1; border-radius: 10px; padding: 12px; display: flex; flex-direction: column; justify-content: center; }
  .media-frame img { width: 100%; height: 420px; object-fit: cover; border-radius: 8px; background: #F1F5F9; }
  .point-card { background: #FFFFFF; border-left: 5px solid #1D4ED8; border-radius: 10px; padding: 12px 16px; border-top: 1px solid #E2E8F0; border-right: 1px solid #E2E8F0; border-bottom: 1px solid #E2E8F0; }
  .point-card h3 { font-size: 16px; font-weight: 800; color: #0F172A; margin-bottom: 4px; }
  .point-card p { font-size: 13.5px; color: #334155; line-height: 1.48; }
  .slide-table { width: 100%; border-collapse: collapse; background: #FFFFFF; font-size: 13.5px; }
  .slide-table th { background: #0F172A; color: #FFFFFF; padding: 9px 12px; font-weight: 800; border: 1px solid #CBD5E1; }
  .slide-table td { padding: 8px 12px; border: 1px solid #CBD5E1; text-align: center; color: #1E293B; }
  .slide-table.kv-table tbody th { width: 165px; background: #F8FAFC; color: #334155; text-align: left; font-weight: 800; }
  .slide-table.open-rule-table { border-top: 2px solid #0F172A; border-bottom: 1.5px solid #0F172A; }
  .slide-table.open-rule-table thead th { background: transparent; color: #0F172A; border: none; border-bottom: 1.5px solid #0F172A; padding: 8px 10px; font-size: 15px; }
  .slide-table.open-rule-table tbody th, .slide-table.open-rule-table tbody td { border-left: none; border-right: none; border-top: none; border-bottom: 1px solid #E2E8F0; }
  .slide-table.open-rule-table tbody tr:last-child th, .slide-table.open-rule-table tbody tr:last-child td { border-bottom: none; }
  .slide-table.compact-table th, .slide-table.compact-table td { padding: 6px 10px; font-size: 12.5px; }
  .sub-note { font-size: 13px; color: #475569; font-weight: 600; }
  .photo-grid { display: grid; grid-template-columns: repeat(2, 1fr); gap: 16px; }
  .photo-grid img { width: 100%; height: 340px; object-fit: cover; border-radius: 10px; border: 1px solid #CBD5E1; background: #F1F5F9; }
  @media print { body { background: #FAF9F5; } .im-slide-page { margin: 0; border: none; } }
</style>
</head>
<body>
  <section class="im-slide-page cover" data-slide-key="cover">
    <div style="font-size:15px;font-weight:800;letter-spacing:0.16em;color:#F59E0B;">INVESTMENT MEMORANDUM</div>
    <div>
      <h1 style="font-size:40px;font-weight:900;line-height:1.28;margin-bottom:16px;">${escapeHtml(titleWithMeta)}</h1>
      <p style="font-size:19px;color:#CBD5E1;">${escapeHtml(displayAddrLine)}</p>
      <p style="font-size:22px;font-weight:800;color:#FDE68A;margin-top:16px;">매매 희망가 ${escapeHtml(String(askPrice))}</p>
    </div>
    <div style="display:flex;justify-content:space-between;align-items:flex-end;border-top:1px solid #334155;padding-top:18px;font-size:15px;color:#E2E8F0;">
      <span>${escapeHtml([brokerInfo.company, brokerInfo.displayName, brokerInfo.phone].filter(Boolean).join(' · ') || 'CREDEAL')}</span>
      <span>${escapeHtml(docDate)}</span>
    </div>
  </section>
${renderedBodySlides}
</body>
</html>`;
}
