import { createHash } from 'crypto';
import { NextRequest } from 'next/server';
import { describe, expect, it, vi } from 'vitest';
import JSZip from 'jszip';
import { MobileImPptxRenderer } from '@/domain/building/mobile-im/pptx/pptx-renderer';
import { bindRentRollTable } from '@/domain/building/mobile-im/pptx/binder/rent-roll-table-builder';
import { buildYieldSetFromBody } from '@/domain/building/mobile-im/yield-set';
import { extractSlideXmlText } from '@/domain/building/mobile-im/quality/output-invariants';
import { handlePatchWorkspaceImUpsert } from '@/lib/workspace/summary/patch-upsert-im';

function sha256Hex(buf: Buffer | Uint8Array | string): string {
  return createHash('sha256').update(buf).digest('hex');
}

async function extractAllPptxText(buffer: Buffer): Promise<string> {
  const zip = await JSZip.loadAsync(buffer);
  const slideNames = Object.keys(zip.files)
    .filter((n) => /^ppt\/slides\/slide\d+\.xml$/.test(n))
    .sort((a, b) => parseInt(a.match(/(\d+)/)![1], 10) - parseInt(b.match(/(\d+)/)![1], 10));
  const texts: string[] = [];
  for (const name of slideNames) {
    const xml = await zip.files[name].async('string');
    texts.push(extractSlideXmlText(xml));
  }
  return texts.join('\n---\n');
}

function buildCre02ApprovedDocBody() {
  return {
    preset: 'credeal_basic',
    tier: 'basic',
    approved_at: '2026-12-04T00:00:00.000Z',
    as_of_date: '2026-12-04',
    docno: 'IM-CRE02A-V1',
    approval_version: 'v1.0-approved',
    buildingName: '동교동 합성기준빌딩',
    address: '서울특별시 마포구 동교동 189-6',
    investment_posture: 'income',
    ssot_summary: {
      building_name: '동교동 합성기준빌딩',
      address: '서울특별시 마포구 동교동 189-6',
      road_address: '서울특별시 마포구 양화로18안길 12',
      jibun_address: '서울특별시 마포구 동교동 189-6',
      pnu: '1144012000101890006',
      investment_posture: 'income',
      asking_price_manwon: 1_000_000, // 100억 원
      asking_price_krw: 10_000_000_000,
      total_deposit_manwon: 0, // 확정 0원
      total_deposit_krw: 0,
      monthly_rent_total_manwon: 5_000, // 월 5,000만 원
      monthly_rent_total_krw: 50_000_000,
      annual_rent_krw: 600_000_000, // 연 6억 원 (6.0%)
      noi_manwon: 48_000, // 연 순영업소득 4.8억 원 (4.8%)
      noi_krw: 480_000_000,
      gross_yield_pct: 6.0,
      cap_rate_pct: 4.8,
      vacancy_pct: 0,
      vacancy_signal: '만실',
      total_gross_area_sqm: 520,
      land_area_sqm: 240,
      zoning: '제2종일반주거지역',
      main_purpose: '업무시설',
      floors_above: 5,
      floors_below: 1,
      as_of_date: '2026-12-04',
    },
    floor_leases: [
      {
        floor: '1F',
        tenant_name: '합성 리테일 A',
        tenant_type: '근린생활시설',
        use: '근린생활시설',
        area_sqm: 260,
        deposit_manwon: 0,
        rent_manwon: 2_500,
        lease_state: '임대중',
        is_vacant: false,
        lease_end: '2028-06',
      },
      {
        floor: '2F',
        tenant_name: '합성 오피스 B',
        tenant_type: '업무시설',
        use: '업무시설',
        area_sqm: 260,
        deposit_manwon: 0,
        rent_manwon: 2_500,
        lease_state: '임대중',
        is_vacant: false,
        lease_end: '2028-12',
      },
    ],
    sections: [
      { section_type: 'summary', title: '핵심 투자 지표', markdown: '동교동 합성기준빌딩 만실 임대 수익형 자산' },
      { section_type: 'property_overview', title: '물건 개요', markdown: '연면적 520㎡ / 대지면적 240㎡' },
      { section_type: 'lease_status', title: '층별 임대차 현황', markdown: '1F~2F 전실 임대 중 (보증금 0원 / 월세 5,000만 원)' },
      { section_type: 'income_analysis', title: '투자수익률 분석', markdown: '호가 100억 원 기준 총임대수익률 6.0%, 순영업소득 환원율 4.8%' },
    ],
  };
}

describe('CRE-02 Invariant-Build Regression Suite: Approved Binary SHA-256, Valuation & Draft Isolation', () => {
  it('[CRE-02-F01] produces bit-for-bit identical .pptx SHA-256 across separate renders separated by wall-clock time', async () => {
    const renderer = new MobileImPptxRenderer();
    const renderInput = {
      buildingId: '11111111-2222-4333-8444-555555555502',
      preset: 'credeal_basic' as const,
      posture: 'income' as const,
      grade: 'A' as const,
      releaseTier: 'fact_om' as const,
      docno: 'IM-CRE02A-V1',
      doc: {
        title: '[합성시험-CRE02] 동교동 기준빌딩 투자설명서',
        body: buildCre02ApprovedDocBody(),
        sections: buildCre02ApprovedDocBody().sections,
      },
      broker: {
        display_name: '김테스트',
        representative_name: '김테스트',
        company_name: '크리딜 테스트 공인중개사사무소',
        phone: '010-2548-2548',
        registration_no: '11560-2024-00088',
        office_address: '서울특별시 영등포구 국제금융로 10',
      },
    };

    const first = await renderer.render(renderInput);
    // Wait > 2,050ms to cross DOS ZIP 2-second timestamp granularity and ISO second boundary
    await new Promise((resolve) => setTimeout(resolve, 2100));
    const second = await renderer.render(renderInput);

    expect(sha256Hex(first.buffer)).toBe(sha256Hex(second.buffer));
  }, 30_000);

  it('[CRE-02-F03] preserves explicit NOI 4.8억 -> 6.0% & 4.8% on 100억 approved IM, 5.0% & 4.0% on 120억 unapproved draft, and exposes both ratios + 기준일 + 승인 판본 inside .pptx', async () => {
    const body100 = buildCre02ApprovedDocBody();
    const ys100 = buildYieldSetFromBody(body100);
    expect(ys100.grossYieldNetOfDeposit).toBe(6.0);
    expect(ys100.noiCapRate).toBe(4.8);
    expect(ys100.noiBaseKrw).toBe(480_000_000);

    // Render PPTX and directly inspect actual slide XML text
    const renderer = new MobileImPptxRenderer();
    const rendered = await renderer.render({
      buildingId: '11111111-2222-4333-8444-555555555502',
      preset: 'credeal_basic',
      posture: 'income',
      grade: 'A',
      releaseTier: 'fact_om',
      docno: 'IM-CRE02A-V1',
      doc: {
        title: '[합성시험-CRE02] 동교동 기준빌딩 투자설명서',
        body: body100,
        sections: body100.sections,
      },
    });
    const pptxText = await extractAllPptxText(rendered.buffer);
    expect(pptxText).toContain('동교동');
    expect(pptxText).toContain('IM-CRE02A-V1');
    expect(pptxText).toContain('2026.12.04');
    expect(pptxText).toMatch(/100(?:\.0)?억/);
    expect(pptxText).toMatch(/6\.00?%/);
    expect(pptxText).toMatch(/4\.80?%/);

    // Verify patch-upsert-im.ts preserves 6.0% / 4.8% on 100억 publish_im AND computes 5.0% / 4.0% on 120억 unapproved draft without leaking to published_snapshot or building_ssot_lite
    const buildingId = '11111111-2222-4333-8444-555555555502';
    const brokerId = '22222222-3333-4444-8555-666666666602';
    let storedWsRow = null as Record<string, any> | null;
    let storedDocRow: Record<string, any> = {
      id: '33333333-4444-4555-8666-777777777702',
      building_id: buildingId,
      status: 'broker_reviewed',
      body: body100,
    };
    let storedBldRow: Record<string, any> = {
      id: buildingId,
      owner_id: brokerId,
      price_band: '100~120억',
      layers: { deal_terms: { asking_price_manwon: 1_000_000 } },
    };

    const fakeSupabase: Record<string, any> = {
      rpc: async () => ({ data: null, error: { code: '42883', message: 'no rpc' } }),
      from: (table: string) => {
        const filters: Array<[string, any]> = [];
        let pendingUpdate: Record<string, any> | null = null;
        const chain: Record<string, any> = {
          select: () => chain,
          eq: (col: string, val: any) => {
            filters.push([col, val]);
            return chain;
          },
          in: () => chain,
          is: () => chain,
          or: () => chain,
          order: () => chain,
          limit: () => chain,
          single: async () => {
            if (table === 'profiles') {
              return {
                data: { id: brokerId, display_name: '김테스트', company: '테스트중개법인', phone: '010-2548-2548' },
                error: null,
              };
            }
            if (table === 'broker_profiles') {
              return {
                data: {
                  user_id: brokerId,
                  representative_name: '김테스트',
                  office_reg_number: '11560-2024-00088',
                  office_address: '서울특별시 영등포구 국제금융로 10',
                },
                error: null,
              };
            }
            return { data: null, error: null };
          },
          maybeSingle: async () => {
            if (table === 'workspace_items') {
              return { data: storedWsRow, error: null };
            }
            if (table === 'document_objects') {
              return { data: storedDocRow, error: null };
            }
            if (table === 'building_ssot_lite') {
              return { data: storedBldRow, error: null };
            }
            if (table === 'profiles') {
              return {
                data: { id: brokerId, display_name: '김테스트', company: '테스트중개법인', phone: '010-2548-2548' },
                error: null,
              };
            }
            if (table === 'broker_profiles') {
              return {
                data: {
                  user_id: brokerId,
                  representative_name: '김테스트',
                  office_reg_number: '11560-2024-00088',
                  office_address: '서울특별시 영등포구 국제금융로 10',
                },
                error: null,
              };
            }
            return { data: null, error: null };
          },
          insert: (payload: any) => {
            const row = Array.isArray(payload) ? payload[0] : payload;
            if (table === 'workspace_items') {
              storedWsRow = {
                id: row.id || '44444444-5555-4666-8777-888888888802',
                ...row,
                version: 1,
                created_at: '2026-12-04T00:00:00.000Z',
                updated_at: '2026-12-04T00:00:00.000Z',
              };
              return {
                select: () => ({
                  single: async () => ({ data: storedWsRow, error: null }),
                  maybeSingle: async () => ({ data: storedWsRow, error: null }),
                }),
                then: (resolve: any) => resolve({ data: storedWsRow, error: null }),
              };
            }
            return Promise.resolve({ data: row, error: null });
          },
          update: (payload: Record<string, any>) => {
            pendingUpdate = payload;
            if (table === 'workspace_items' && storedWsRow) {
              storedWsRow = {
                ...storedWsRow,
                ...payload,
                version: (storedWsRow.version || 1) + 1,
              };
            } else if (table === 'document_objects') {
              storedDocRow = { ...storedDocRow, ...payload };
            } else if (table === 'building_ssot_lite') {
              storedBldRow = { ...storedBldRow, ...payload };
            }
            return chain;
          },
          then: (resolve: any) => {
            if (pendingUpdate) {
              pendingUpdate = null;
              if (table === 'workspace_items' && storedWsRow) {
                return resolve({ data: [storedWsRow], error: null });
              }
              if (table === 'document_objects') {
                return resolve({ data: [storedDocRow], error: null });
              }
              if (table === 'building_ssot_lite') {
                return resolve({ data: [storedBldRow], error: null });
              }
            }
            if (table === 'document_objects') {
              return resolve({ data: [storedDocRow], error: null });
            }
            if (table === 'workspace_items') {
              return resolve({ data: storedWsRow ? [storedWsRow] : [], error: null });
            }
            return resolve({ data: [], error: null });
          },
        };
        return chain;
      },
    };

    // 1. Official Publish at 100억 with NOI = 4.8억 (48,000 만원)
    const pubRes = await handlePatchWorkspaceImUpsert({
      supabase: fakeSupabase as any,
      userId: brokerId,
      role: 'broker',
      action: 'publish_im',
      buildingId,
      uuidOwnerVerified: true,
      buildingExistsInSsot: true,
      brokerProfileMeta: {
        displayName: '김테스트',
        representativeName: '김테스트',
        company: '테스트중개법인',
        phone: '010-2548-2548',
        registrationNo: '11560-2024-00088',
        officeAddress: '서울특별시 영등포구 국제금융로 10',
      },
      body: {
        action: 'publish_im',
        buildingId,
        imId: `im-${buildingId}`,
        imItem: {
          id: `im-${buildingId}`,
          buildingId,
          title: '[합성시험-CRE02] 동교동 기준빌딩 투자설명서',
          address: '서울특별시 마포구 동교동 189-6',
          askingPriceManwon: 1_000_000,
          noiManwon: 48_000,
          gfaSqm: '520',
          landAreaSqm: '240',
          zoning: '제2종일반주거지역',
          mainUse: '업무시설',
          usage: '업무시설',
          floors: '지하1층 / 지상5층',
          floorsAbove: 5,
          floorsBelow: 1,
          completionDate: '2018-06-15',
          status: 'published',
          hasUnpublishedEdits: false,
          rentRoll: [
            { floor: '1F', tenantName: '합성 리테일 A', use: '근린생활시설', areaSqm: 260, depositManwon: 0, monthlyRentManwon: 2500, status: 'occupied' },
            { floor: '2F', tenantName: '합성 오피스 B', use: '업무시설', areaSqm: 260, depositManwon: 0, monthlyRentManwon: 2500, status: 'occupied' },
          ],
        },
      },
    });
    expect(pubRes.status).toBe(200);
    expect(storedWsRow?.published_snapshot?.grossYieldPct).toBe(6.0);
    expect(storedWsRow?.published_snapshot?.capRatePct).toBe(4.8);
    expect(storedDocRow.body.ssot_summary.gross_yield_pct).toBe(6.0);
    expect(storedDocRow.body.ssot_summary.cap_rate_pct).toBe(4.8);
    expect(storedBldRow.price_band).toBe('100~120억');

    // 2. Post-approval Unapproved Draft Edit at 120억 (askingPriceManwon = 1_200_000 ONLY)
    // Simulate broker_reviewed status on storedDocRow to also test [CRE-02-F04] building_ssot_lite leak guard!
    storedDocRow.status = 'broker_reviewed';
    const draftRes = await handlePatchWorkspaceImUpsert({
      supabase: fakeSupabase as any,
      userId: brokerId,
      role: 'broker',
      action: 'upsert_im',
      buildingId,
      uuidOwnerVerified: true,
      buildingExistsInSsot: true,
      brokerProfileMeta: undefined,
      body: {
        action: 'upsert_im',
        buildingId,
        imId: `im-${buildingId}`,
        imItem: {
          id: `im-${buildingId}`,
          buildingId,
          title: '[합성시험-CRE02] 동교동 기준빌딩 투자설명서',
          address: '서울특별시 마포구 동교동 189-6',
          askingPriceManwon: 1_200_000, // 120억 미승인 초안
          gfaSqm: '520',
          landAreaSqm: '240',
          zoning: '제2종일반주거지역',
          status: 'draft',
          hasUnpublishedEdits: true,
          rentRoll: [
            { floor: '1F', tenantName: '합성 리테일 A', use: '근린생활시설', areaSqm: 260, depositManwon: 0, monthlyRentManwon: 2500, status: 'occupied' },
            { floor: '2F', tenantName: '합성 오피스 B', use: '업무시설', areaSqm: 260, depositManwon: 0, monthlyRentManwon: 2500, status: 'occupied' },
          ],
        },
      },
    });
    expect(draftRes.status).toBe(200);
    // Draft payload must have 5.0% gross and 4.0% NOI cap rate
    expect(storedWsRow?.draft_payload?.askingPriceManwon).toBe(1_200_000);
    expect(storedWsRow?.draft_payload?.grossYieldPct).toBe(5.0);
    expect(storedWsRow?.draft_payload?.capRatePct).toBe(4.0);
    // Official published_snapshot AND building_ssot_lite MUST remain 100억 (6.0% / 4.8% / 100~120억, NOT 120~140억)!
    expect(storedWsRow?.published_snapshot?.askingPriceManwon).toBe(1_000_000);
    expect(storedWsRow?.published_snapshot?.grossYieldPct).toBe(6.0);
    expect(storedWsRow?.published_snapshot?.capRatePct).toBe(4.8);
    expect(storedBldRow.price_band).toBe('100~120억');
    expect(storedDocRow.body.ssot_summary.asking_price_manwon).toBe(1_000_000);
  });

  it('[CRE-02-F02] approve-file computes artifactFileHash from real .pptx bytes (not JSON.stringify) and exposes buyer-accessible publicUrl', async () => {
    vi.resetModules();
    const targetBody = buildCre02ApprovedDocBody();
    vi.doMock('@/lib/supabase/service', () => ({
      createServiceClient: () => ({
        from: (table: string) => {
          const chain: Record<string, any> = {
            select: () => chain,
            eq: () => chain,
            in: () => chain,
            or: () => chain,
            order: () => chain,
            limit: () => chain,
            update: () => chain,
            insert: async () => ({ data: null, error: null }),
            maybeSingle: async () => ({
              data:
                table === 'document_objects'
                  ? {
                      id: 'doc-cre02-s70',
                      building_id: '11111111-2222-4333-8444-555555555502',
                      owner_id: 'test-broker',
                      document_type: 'im_lite',
                      status: 'draft',
                      body: targetBody,
                    }
                  : {
                      id: '11111111-2222-4333-8444-555555555502',
                      owner_id: 'test-broker',
                    },
              error: null,
            }),
            then: (resolve: any) =>
              resolve({
                data: [
                  {
                    id: 'doc-cre02-s70',
                    building_id: '11111111-2222-4333-8444-555555555502',
                    owner_id: 'test-broker',
                    document_type: 'im_lite',
                    status: 'draft',
                    body: targetBody,
                  },
                ],
                error: null,
              }),
          };
          return chain;
        },
      }),
    }));

    vi.doMock('@/domain/building/pptx-studio/approval/resolve-approval-target', () => ({
      resolveApprovalTargetDoc: async (_svc: unknown, dealId: string) => ({
        ok: true,
        via: 'latest_building_doc',
        doc: {
          id: 'doc-cre02-s70',
          building_id: dealId,
          owner_id: 'test-broker',
          document_type: 'im_lite',
          status: 'draft',
          body: targetBody,
        },
      }),
    }));

    const { studioService } = await import('@/domain/building/pptx-studio/studio-service');
    const project = await studioService.createProject(
      '11111111-2222-4333-8444-555555555502',
      'pkg-cre02-01',
      '[합성시험-CRE02] 동교동 기준빌딩 투자설명서'
    );
    project.stage = 'S60_EDITORIAL_APPROVAL';
    project.editorialApprovedBy = 'test-broker';
    studioService.saveProject(project);

    const jsonSlideHash = `sha256:${sha256Hex(
      Buffer.from(
        JSON.stringify({
          projectId: project.id,
          dealId: project.dealId,
          title: project.title,
          themeId: project.themeId,
          slides: project.slides,
          editorialApprovedBy: project.editorialApprovedBy,
        })
      )
    )}`;

    const { POST } = await import('@/app/api/broker/pptx-studio/projects/[id]/approve-file/route');
    const res = await POST(
      new NextRequest(`http://localhost:3000/api/broker/pptx-studio/projects/${project.id}/approve-file`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'x-broker-id': 'test-broker', 'x-test-bypass': 'true' },
        body: JSON.stringify({}),
      }),
      { params: Promise.resolve({ id: project.id }) }
    );
    expect(res.status).toBe(200);
    const json = await res.json();
    expect(json.ok).toBe(true);
    // Must NOT hash JSON.stringify of slides — must hash actual .pptx binary bytes!
    expect(json.artifactFileHash).toMatch(/^sha256:[0-9a-f]{64}$/);
    expect(json.artifactFileHash).not.toBe(jsonSlideHash);
    // publicUrl must point to public buyer endpoint, NOT broker-only 401 studio download route!
    expect(json.publicUrl).toContain(`/api/public/im-lite/${project.dealId}/pptx`);
    vi.doUnmock('@/lib/supabase/service');
    vi.doUnmock('@/domain/building/pptx-studio/approval/resolve-approval-target');
  }, 30_000);

  it('[CRE-02-F05] strictly distinguishes confirmed 0원 deposit from 미확인 (missing/null)', () => {
    const confirmedZeroResult: Record<string, any> = {
      rentRoll: { title: '층별 임대차 현황', content: '', tables: [], metrics: {} },
    };
    bindRentRollTable(
      {
        body: {
          ssot_summary: {
            monthly_rent_total_krw: 50_000_000,
            total_deposit_manwon: 0, // 확정 0원
            asking_price_manwon: 1_000_000,
            vacancy_signal: '만실',
          },
        },
      },
      '',
      confirmedZeroResult
    );
    const zeroDepRow = confirmedZeroResult.rentRoll.tableRows.find((r: string[]) => r[0] === '보증금 합계');
    expect(zeroDepRow?.[1]).toBe('0원');

    const unconfirmedResult: Record<string, any> = {
      rentRoll: { title: '층별 임대차 현황', content: '', tables: [], metrics: {} },
    };
    bindRentRollTable(
      {
        body: {
          ssot_summary: {
            monthly_rent_total_krw: 50_000_000,
            total_deposit_manwon: undefined, // 미확인
            asking_price_manwon: 1_000_000,
            vacancy_signal: '만실',
          },
        },
      },
      '',
      unconfirmedResult
    );
    const missingDepRow = unconfirmedResult.rentRoll.tableRows.find((r: string[]) => r[0] === '보증금 합계');
    expect(missingDepRow?.[1]).toBe('미확인');
  });

  it('[CRE-02-F06] freezes approved PPTX binary across RAM memRec vs DB jsonb-dieted enrichment (zero slide4 K-apt drift)', async () => {
    vi.resetModules();
    vi.doMock('@/domain/building/mobile-im/pptx/basic-im-enrichment', () => ({
      enrichForBasicIm: async () => ({
        cadastralMapImage: Buffer.from(
          'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==',
          'base64'
        ),
        landPriceHistory: {
          latestYear: 2025,
          latestPricePerSqm: 12_500_000,
          cagrPct: 4.2,
          history: [{ year: 2025, pricePerSqm: 12_500_000 }],
        },
        apartmentHouseholds: {
          totalHouseholds: 39,
          complexCount: 1,
          topComplexes: [{ name: '더라움', households: 39 }],
        },
        locationPoi: {
          apartmentHouseholds: 39,
          apartmentComplexCount: 1,
          apartmentTopComplexes: [{ name: '더라움', households: 39 }],
          poiCounts: { restaurant: 644, cafe: 262 },
        },
      }),
    }));

    const { MobileImPptxRenderer: FreshRenderer } = await import(
      '@/domain/building/mobile-im/pptx/pptx-renderer'
    );
    const png1x1 = Buffer.from(
      'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==',
      'base64'
    );
    const baseApproved = buildCre02ApprovedDocBody();
    const ramBody = {
      ...baseApproved,
      approved_at: '2026-12-04T01:30:00.000Z',
      coordinates: { lat: 37.5568, lng: 126.9241 },
      pnu: '1144012100101890006',
      enrichment: {
        cadastralMapImage: png1x1,
        landPriceHistory: {
          latestYear: 2025,
          latestPricePerSqm: 12_500_000,
          cagrPct: 4.2,
          history: [{ year: 2025, pricePerSqm: 12_500_000 }],
        },
        locationPoi: {
          keySpots: [{ name: '서교동대아아파트', category: 'APARTMENT', distance: 380 }],
          poiCounts: { restaurant: 644, cafe: 262 },
        },
      },
    };
    const dbDietedBody = {
      ...ramBody,
      enrichment: {
        // jsonb-diet strips cadastralMapImage when persisting to PostgreSQL document_objects!
        landPriceHistory: ramBody.enrichment.landPriceHistory,
        locationPoi: ramBody.enrichment.locationPoi,
      },
    };

    const renderer = new FreshRenderer();
    const brokerArchive = await renderer.render({
      buildingId: 'bld-cre02-f06-ram-vs-db',
      preset: 'credeal_basic',
      posture: 'income',
      grade: 'B',
      releaseTier: 'fact_om',
      docno: 'IM-CRE02-F06',
      doc: {
        title: ramBody.buildingName,
        body: ramBody,
        sections: ramBody.sections,
        created_at: ramBody.approved_at,
        updated_at: ramBody.approved_at,
      } as any,
    });

    const buyerDownload = await renderer.render({
      buildingId: 'bld-cre02-f06-ram-vs-db',
      preset: 'credeal_basic',
      posture: 'income',
      grade: 'B',
      releaseTier: 'fact_om',
      docno: 'IM-CRE02-F06',
      doc: {
        title: dbDietedBody.buildingName,
        body: dbDietedBody,
        sections: dbDietedBody.sections,
        created_at: dbDietedBody.approved_at,
        updated_at: dbDietedBody.approved_at,
      } as any,
    });

    expect(sha256Hex(buyerDownload.buffer)).toBe(sha256Hex(brokerArchive.buffer));
    vi.doUnmock('@/domain/building/mobile-im/pptx/basic-im-enrichment');
  }, 30_000);
});
