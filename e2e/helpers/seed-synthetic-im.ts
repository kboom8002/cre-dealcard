import type { BrowserContext } from '@playwright/test';
import type { SupabaseClient } from '@supabase/supabase-js';
import * as crypto from 'crypto';

export interface SyntheticRentRollRow {
  floor: string;
  tenantName: string;
  use: string;
  areaSqm: number;
  depositManwon: number;
  monthlyRentManwon: number;
  status: 'occupied' | 'vacant' | 'owner';
}

export interface SyntheticImSeedInput {
  prefix: string;
  title: string;
  buildingName: string;
  address: string;
  roadAddress?: string;
  jibunAddress?: string;
  region: string;
  use: string;
  priceBand: string;
  askingPriceManwon: number;
  noiManwon?: number;
  gfaSqm: number;
  landAreaSqm: number;
  zoning: string;
  floorsAbove: number;
  floorsBelow: number;
  completionDate: string;
  pnu?: string;
  pnus?: string[];
  parcels?: Array<Record<string, unknown>>;
  coordinates?: { lat: number; lng: number };
  photos?: Array<Record<string, unknown>>;
  rentRoll: SyntheticRentRollRow[];
  card4Headline: string;
  card4AreaLabel: string;
  card4Points: [string, string, string];
  approvedAtIso?: string;
  asOfDate?: string;
  docno?: string;
}

export async function seedSyntheticDealAndPublishedIm(params: {
  brokerCtx: BrowserContext;
  admin: SupabaseClient | null;
  baseUrl: string;
  brokerUserId: string;
  spec: SyntheticImSeedInput;
}): Promise<{
  buildingId: string;
  docId: string;
  dcCanonicalId: string;
}> {
  const { brokerCtx, admin, baseUrl, brokerUserId, spec } = params;
  const approvedAtIso = spec.approvedAtIso || '2026-12-04T02:00:00.000Z';
  const asOfDate = spec.asOfDate || approvedAtIso.slice(0, 10);
  const buildingId = crypto.randomUUID();
  const docId = crypto.randomUUID();

  const occupiedRows = spec.rentRoll.filter((r) => r.status === 'occupied');
  const vacantRows = spec.rentRoll.filter((r) => r.status === 'vacant');
  const totalDepositManwon = occupiedRows.reduce((s, r) => s + (Number(r.depositManwon) || 0), 0);
  const monthlyRentManwon = occupiedRows.reduce((s, r) => s + (Number(r.monthlyRentManwon) || 0), 0);
  const annualRentKrw = monthlyRentManwon * 10_000 * 12;
  const askingPriceKrw = spec.askingPriceManwon * 10_000;
  const netInvestManwon = Math.max(1, spec.askingPriceManwon - totalDepositManwon);
  const grossYieldPct = Math.round(((monthlyRentManwon * 12) / netInvestManwon) * 100 * 100) / 100;
  const explicitNoiKrw =
    spec.noiManwon !== undefined ? Math.round(spec.noiManwon * 10_000) : Math.round(annualRentKrw * 0.95);
  const capRatePct = Math.round(((explicitNoiKrw / askingPriceKrw) * 100) * 100) / 100;
  const vacancyPct =
    spec.rentRoll.length > 0
      ? Number(((vacantRows.length / spec.rentRoll.length) * 100).toFixed(1))
      : 0;

  const floorLeases = spec.rentRoll.map((r) => ({
    floor: r.floor,
    tenant_name: r.tenantName,
    tenantName: r.tenantName,
    usage: r.use,
    use: r.use,
    area_sqm: r.areaSqm,
    areaSqm: r.areaSqm,
    deposit_manwon: r.depositManwon,
    depositManwon: r.depositManwon,
    monthly_rent_manwon: r.monthlyRentManwon,
    monthlyRentManwon: r.monthlyRentManwon,
    status: r.status === 'vacant' ? '공실' : '임대중',
    is_vacant: r.status === 'vacant',
  }));

  const docno = spec.docno || `IM-${buildingId.slice(0, 6).toUpperCase()}`;
  const fullDocBody: Record<string, unknown> = {
    buildingName: spec.buildingName,
    title: spec.title,
    address: spec.address,
    docno,
    approval_version: 'v1.0-approved',
    approved_at: approvedAtIso,
    generated_at: approvedAtIso,
    as_of_date: asOfDate,
    preset: 'credeal_basic',
    tier: 'basic',
    releaseTier: 'fact_om',
    investment_posture: 'income',
    dataGrade: 'B',
    ...(spec.pnu ? { pnu: spec.pnu } : {}),
    ...(spec.pnus && spec.pnus.length > 0 ? { pnus: spec.pnus } : {}),
    ...(spec.parcels && spec.parcels.length > 0 ? { parcels: spec.parcels } : {}),
    ...(spec.coordinates ? { coordinates: spec.coordinates } : {}),
    ...(spec.photos && spec.photos.length > 0
      ? {
          photos: spec.photos,
          photos_v2: spec.photos,
          photo_urls: spec.photos.map((p) => String(p.url || '')),
        }
      : {}),
    heroCard: {
      headline: spec.title,
      posture: 'income',
      capRateBase: capRatePct,
      ...(spec.noiManwon !== undefined ? { opexSource: 'user' } : {}),
      keyPoints: spec.card4Points,
    },
    ...(spec.noiManwon !== undefined
      ? {
          financials: {
            noiBaseKrw: explicitNoiKrw,
            capRate: { base: capRatePct },
            opexSource: 'user',
          },
        }
      : {}),
    ssot_summary: {
      building_name: spec.buildingName,
      address: spec.address,
      road_address: spec.roadAddress || spec.address,
      jibun_address: spec.jibunAddress || spec.address,
      area_signal: spec.region,
      asset_type: spec.use,
      main_purpose: spec.use,
      main_use: spec.use,
      zoning: spec.zoning,
      asking_price_krw: askingPriceKrw,
      asking_price_manwon: spec.askingPriceManwon,
      price_band: spec.priceBand,
      total_deposit_manwon: totalDepositManwon,
      total_deposit_krw: totalDepositManwon * 10_000,
      monthly_rent_total_manwon: monthlyRentManwon,
      monthly_rent_total_krw: monthlyRentManwon * 10_000,
      annual_rent_krw: annualRentKrw,
      noi_krw: explicitNoiKrw,
      noi_manwon: Math.round(explicitNoiKrw / 10_000),
      gross_yield_pct: grossYieldPct,
      cap_rate_pct: capRatePct,
      net_yield_pct: capRatePct,
      total_gross_area_sqm: spec.gfaSqm,
      land_area_sqm: spec.landAreaSqm,
      floors_above: spec.floorsAbove,
      floors_below: spec.floorsBelow,
      floors: `지하${spec.floorsBelow}층 / 지상${spec.floorsAbove}층`,
      completion_date: spec.completionDate,
      vacancy_pct: vacancyPct,
      vacancy_rate_pct: vacancyPct,
      vacancy_signal: vacancyPct === 0 ? '만실' : `공실률 ${vacancyPct}%`,
      investment_posture: 'income',
      as_of_date: asOfDate,
      ...(spec.pnu ? { pnu: spec.pnu } : {}),
      ...(spec.pnus && spec.pnus.length > 0 ? { pnus: spec.pnus } : {}),
      ...(spec.coordinates ? { coordinates: spec.coordinates } : {}),
    },
    floor_leases: floorLeases,
    rent_roll: floorLeases,
    sections: [
      {
        section_type: 'summary',
        title: '투자 핵심 요약',
        content: spec.card4Points.join(' · '),
      },
      {
        section_type: 'overview',
        title: '물건 개요',
        content: `${spec.address} 소재 ${spec.use} 빌딩 (대지 ${spec.landAreaSqm}㎡ / 연면적 ${spec.gfaSqm}㎡)`,
      },
      {
        section_type: 'location',
        title: '입지 및 접근성',
        content: `${spec.region} 역세권 및 주요 상권 인접`,
      },
      {
        section_type: 'land_plan',
        title: '토지이용계획',
        content: `${spec.zoning} · 대지면적 ${spec.landAreaSqm}㎡`,
      },
      {
        section_type: 'lease_status',
        title: '층별 임대차 현황',
        content: `보증금 합계 ${totalDepositManwon}만 원 · 월 임대료 ${monthlyRentManwon}만 원`,
      },
      {
        section_type: 'valuation',
        title: '수익률 분석',
        content: `총임대료 비율 ${grossYieldPct.toFixed(1)}% · 순영업소득 환원율 ${capRatePct.toFixed(1)}%`,
      },
    ],
  };

  if (admin) {
    if (spec.pnu) {
      await admin
        .from('building_ssot_lite')
        .delete()
        .eq('owner_id', brokerUserId)
        .eq('pnu', spec.pnu);
    }

    const bldInsertPayload: Record<string, unknown> = {
      id: buildingId,
      owner_id: brokerUserId,
      input_type: 'manual_form',
      raw_input: spec.address,
      area_signal: spec.region,
      asset_type: spec.use,
      price_band: spec.priceBand,
      size_signal: spec.card4AreaLabel,
      status: 'public_signal_ready',
      layers: {
        location: {
          address: spec.address,
          road_address: spec.roadAddress || spec.address,
          ...(spec.pnu ? { pnu: spec.pnu } : {}),
          ...(spec.coordinates ? { lat: spec.coordinates.lat, lng: spec.coordinates.lng } : {}),
        },
        physical: {
          land_area_m2: spec.landAreaSqm,
          gross_floor_area_m2: spec.gfaSqm,
          zoning: spec.zoning,
        },
        building: {
          main_purpose: spec.use,
          investment_posture: 'income',
        },
      },
    };
    const { error: bldErr } = await admin.from('building_ssot_lite').insert(bldInsertPayload);
    if (bldErr) {
      throw new Error(`building_ssot_lite insert failed (${spec.prefix}): ${bldErr.message}`);
    }

    const { error: insErr } = await admin.from('document_objects').insert({
      id: docId,
      owner_id: brokerUserId,
      source_type: 'building_ssot_lite',
      source_id: buildingId,
      building_id: buildingId,
      document_type: 'mobile_im',
      visibility: 'public_blind',
      status: 'published',
      title: spec.title,
      body: fullDocBody,
      updated_at: approvedAtIso,
    });
    if (insErr) {
      throw new Error(`document_objects insert failed (${spec.prefix}): ${insErr.message}`);
    }
  }

  // 1. Upsert DealCard linked to canonical buildingId
  const upDcRes = await brokerCtx.request.patch(`${baseUrl}/api/broker/workspace/summary`, {
    data: {
      action: 'upsert',
      buildingId,
      card4: {
        posture: 'income',
        region: spec.region,
        use: spec.use,
        area: spec.card4AreaLabel,
        priceBand: spec.priceBand,
        headline: spec.card4Headline,
        points: spec.card4Points,
      },
      memoText: `[PAIR-GOLDEN-SYNTHETIC] ${spec.card4Headline}`,
      generationSource: 'manual',
    },
  });
  if (!upDcRes.ok()) {
    throw new Error(`seed upsert failed (${spec.prefix}): ${upDcRes.status()} ${await upDcRes.text()}`);
  }

  // 2. Seal official IM via canonical workspace summary publish_im action
  const pubImRes = await brokerCtx.request.patch(`${baseUrl}/api/broker/workspace/summary`, {
    data: {
      action: 'publish_im',
      buildingId,
      imId: `im-${buildingId}`,
      imItem: {
        id: `im-${buildingId}`,
        buildingId,
        title: spec.title,
        address: spec.address,
        askingPriceManwon: spec.askingPriceManwon,
        ...(spec.noiManwon !== undefined ? { noiManwon: spec.noiManwon } : {}),
        approvedAt: approvedAtIso,
        gfaSqm: spec.gfaSqm,
        landAreaSqm: spec.landAreaSqm,
        zoning: spec.zoning,
        mainUse: spec.use,
        mainPurpose: spec.use,
        usage: spec.use,
        floors: `지하${spec.floorsBelow}층 / 지상${spec.floorsAbove}층`,
        floorsAbove: spec.floorsAbove,
        floorsBelow: spec.floorsBelow,
        completionDate: spec.completionDate,
        status: 'published',
        hasUnpublishedEdits: false,
        ...(spec.pnu ? { pnu: spec.pnu } : {}),
        ...(spec.pnus && spec.pnus.length > 0 ? { pnus: spec.pnus } : {}),
        ...(spec.parcels && spec.parcels.length > 0 ? { parcels: spec.parcels } : {}),
        ...(spec.photos && spec.photos.length > 0 ? { photos: spec.photos } : {}),
        rentRoll: spec.rentRoll,
      },
    },
  });
  if (!pubImRes.ok()) {
    throw new Error(`publish_im failed (${spec.prefix}): ${pubImRes.status()} ${await pubImRes.text()}`);
  }

  // 3. Seal DealCard as sent via canonical mark_sent action
  const sentDcRes = await brokerCtx.request.patch(`${baseUrl}/api/broker/workspace/summary`, {
    data: { action: 'mark_sent', buildingId },
  });
  if (!sentDcRes.ok()) {
    throw new Error(`mark_sent failed (${spec.prefix}): ${sentDcRes.status()} ${await sentDcRes.text()}`);
  }
  const sentDcJson = await sentDcRes.json();
  const dcCanonicalId = String(sentDcJson?.id || buildingId).trim();

  return { buildingId, docId, dcCanonicalId };
}
