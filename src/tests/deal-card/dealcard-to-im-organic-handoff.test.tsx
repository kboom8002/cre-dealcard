// @vitest-environment node
import { beforeEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";

const mockRequireBroker = vi.fn();
const mockGetWorkspaceItemByAnyId = vi.fn();
const mockUpsertWorkspaceItem = vi.fn();
const mockResolveAddress = vi.fn();
const mockFetchBuildingRegister = vi.fn();
const mockFetchLandUsePlan = vi.fn();

vi.mock("@/lib/auth-guard", () => ({
  requireBroker: (...args: unknown[]) => mockRequireBroker(...args),
}));

vi.mock("@/lib/supabase/service", () => ({
  createServiceClient: () => ({}),
}));

vi.mock("@/lib/workspace/workspace-repository", () => ({
  getWorkspaceItemByAnyId: (...args: unknown[]) => mockGetWorkspaceItemByAnyId(...args),
  upsertWorkspaceItem: (...args: unknown[]) => mockUpsertWorkspaceItem(...args),
  WorkspaceRepositoryError: class WorkspaceRepositoryError extends Error {},
}));

vi.mock("@/lib/external/address-resolver", () => ({
  resolveAddress: (...args: unknown[]) => mockResolveAddress(...args),
}));

vi.mock("@/lib/external/building-register-api", () => ({
  fetchBuildingRegister: (...args: unknown[]) => mockFetchBuildingRegister(...args),
}));

vi.mock("@/lib/external/land-use-api", () => ({
  fetchLandUsePlan: (...args: unknown[]) => mockFetchLandUsePlan(...args),
}));

import { buildSanitizedDealCardPublicSnapshot } from "@/lib/deal-card/public-snapshot";
import { toPublicDealCard } from "@/domain/public-projection/deal-card";
import { generateImPointsWithSsotFallback } from "@/domain/building/mobile-im/im-points-generator";
import { POST as createImFromDealCardPost } from "@/app/api/broker/workspace/im/from-dealcard/route";

describe("DealCard -> IM Organic Handoff & Private Asset Envelope", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    process.env.ALLOW_DETERMINISTIC_LLM_FALLBACK = "1";
    mockRequireBroker.mockResolvedValue({
      user: { id: "broker-user-1" },
      role: "broker",
      error: null,
    });
    mockResolveAddress.mockResolvedValue({
      ok: true,
      jibunAddress: "서울특별시 강남구 역삼동 123-45",
      roadAddress: "서울특별시 강남구 테헤란로 123",
      pnu: "1168010100101230045",
      sigunguCd: "11680",
      bjdongCd: "10100",
      bun: "0123",
      ji: "0045",
      lat: 37.5001,
      lng: 127.0365,
    });
    mockFetchBuildingRegister.mockResolvedValue({
      grossFloorAreaSqm: 980,
      landAreaSqm: 320,
      mainPurpose: "근린생활시설",
      useAprDay: "20190510",
      floorsAbove: 4,
      floorsBelow: 1,
      floors: [
        { flrGbCdNm: "지상", flrNo: 2, mainPurpsCdNm: "업무시설", areaSqm: 220 },
        { flrGbCdNm: "지상", flrNo: 1, mainPurpsCdNm: "근린생활시설", areaSqm: 220 },
        { flrGbCdNm: "지하", flrNo: 1, mainPurpsCdNm: "기계실", areaSqm: 120 },
      ],
    });
    mockFetchLandUsePlan.mockResolvedValue({
      zoning: "제2종일반주거지역",
    });
  });

  it("1. strips exactAddress and pnu completely from DealCard public snapshot & projection", () => {
    const rawDraft = {
      card4: {
        headline: "강남 역세권 코너 근생",
        posture: "income",
        region: "강남구 역삼동",
        use: "근린생활시설",
        area: "연면적 약 296평",
        priceBand: "80~90억",
        points: ["역세권 도보 3분 코너", "전층 만실 운영", "신축급 내외관"],
      },
      exactAddress: "서울 강남구 역삼동 123-45",
      pnu: "1168010100101230045",
      managementName: "강남비밀건물A",
    };

    const snap = buildSanitizedDealCardPublicSnapshot(rawDraft);
    expect(snap).not.toBeNull();
    const snapJson = JSON.stringify(snap);
    expect(snapJson).not.toContain("exactAddress");
    expect(snapJson).not.toContain("123-45");
    expect(snapJson).not.toContain("1168010100101230045");
    expect(snapJson).not.toContain("강남비밀건물A");

    const publicDto = toPublicDealCard({
      id: "11111111-1111-4111-8111-111111111111",
      hasImDoc: false,
      isPptxApproved: false,
      pptxDownloadUrl: "",
      building: {
        id: "11111111-1111-4111-8111-111111111111",
        area_signal: "강남구 역삼동",
        asset_type: "근린생활시설",
        price_band: "80~90억",
        layers: {
          card4: rawDraft.card4,
          exactAddress: "서울 강남구 역삼동 123-45",
          pnu: "1168010100101230045",
        },
      },
      signalCard: null,
      teaserDoc: null,
      brokerProfile: { display_name: "이상은", brokerage_name: "에이스중개", phone: "010-1111-2222" },
    });
    const dtoJson = JSON.stringify(publicDto);
    expect(dtoJson).not.toContain("123-45");
    expect(dtoJson).not.toContain("1168010100101230045");
  });

  it("2. anchors DealCard points as IM highlight headlines while writing grounded briefs", async () => {
    const result = await generateImPointsWithSsotFallback({
      address: "서울특별시 강남구 역삼동 123-45",
      title: "역삼 코너 빌딩",
      posture: "core_income",
      askingPriceManwon: 850000,
      gfaSqm: 980,
      landAreaSqm: 320,
      zoning: "제2종일반주거지역",
      totalDepositManwon: 30000,
      totalRentManwon: 2400,
      calculatedYieldPct: 3.51,
      seedHeadlines: [
        "역세권 도보 3분 코너 입지",
        "전층 근생 만실 임대 안정성",
        "2019년 준공 신축급 관리 상태",
      ],
    });

    expect(result.points).toHaveLength(3);
    expect(result.points[0]?.title).toContain("역세권 도보 3분 코너");
    expect(result.points[1]?.title).toContain("전층 근생 만실");
    expect(result.points[2]?.title).toContain("2019년 준공");
    result.points.forEach((pt) => {
      expect(pt.body.trim().length).toBeGreaterThan(10);
    });
  });

  it("3. from-dealcard route enforces 404 on unknown ID, deduplicates existing IM, and provisions new IM with ledger floors & seeded points", async () => {
    // 3-1: Unknown ID -> 404 DEALCARD_NOT_FOUND (UX-01)
    mockGetWorkspaceItemByAnyId.mockResolvedValueOnce(null);
    const req404 = new NextRequest("http://localhost:3000/api/broker/workspace/im/from-dealcard", {
      method: "POST",
      body: JSON.stringify({ dealcardId: "non-existent-id" }),
    });
    const res404 = await createImFromDealCardPost(req404);
    expect(res404.status).toBe(404);
    const body404 = await res404.json();
    expect(body404.code).toBe("DEALCARD_NOT_FOUND");

    // 3-2: Existing linked IM -> deduplicated: true
    const bid = "22222222-2222-4222-8222-222222222222";
    mockGetWorkspaceItemByAnyId
      .mockResolvedValueOnce({
        id: "dc-1",
        buildingId: bid,
        draftPayload: { card4: { headline: "기존 빌딩" } },
      })
      .mockResolvedValueOnce({
        id: "im-existing-1",
        buildingId: bid,
        draftPayload: {
          imItem: { id: "im-existing-1", buildingId: bid, title: "기존 IM" },
        },
      });
    const reqDedup = new NextRequest("http://localhost:3000/api/broker/workspace/im/from-dealcard", {
      method: "POST",
      body: JSON.stringify({ buildingId: bid }),
    });
    const resDedup = await createImFromDealCardPost(reqDedup);
    expect(resDedup.status).toBe(200);
    const bodyDedup = await resDedup.json();
    expect(bodyDedup.deduplicated).toBe(true);
    expect(bodyDedup.imId).toBe("im-existing-1");
    expect(mockUpsertWorkspaceItem).not.toHaveBeenCalled();

    // 3-3: Fresh DealCard -> IM creation carries exactAddress, pnu, consolidated floors, and DealCard points
    mockGetWorkspaceItemByAnyId
      .mockResolvedValueOnce({
        id: "dc-new-1",
        buildingId: bid,
        draftPayload: {
          exactAddress: "서울 강남구 역삼동 123-45",
          memoText: "강남 역삼 85억 급매",
          card4: {
            headline: "역삼 코너 빌딩",
            posture: "income",
            region: "강남구 역삼동",
            points: ["역세권 도보 3분 코너", "전층 만실 운영", "신축급 외관"],
          },
        },
      })
      .mockResolvedValueOnce(null);
    mockUpsertWorkspaceItem.mockResolvedValue({
      id: "im-created-1",
      buildingId: bid,
    });

    const reqCreate = new NextRequest("http://localhost:3000/api/broker/workspace/im/from-dealcard", {
      method: "POST",
      body: JSON.stringify({ dealcardId: "dc-new-1", buildingId: bid }),
    });
    const resCreate = await createImFromDealCardPost(reqCreate);
    expect(resCreate.status).toBe(200);
    const bodyCreate = await resCreate.json();
    expect(bodyCreate.ok).toBe(true);
    expect(bodyCreate.deduplicated).toBe(false);
    expect(bodyCreate.imItem.pnu).toBe("1168010100101230045");
    expect(bodyCreate.imItem.address).toContain("역삼동 123-45");
    expect(bodyCreate.imItem.rentRoll.map((r: { floor: string }) => r.floor)).toEqual(["2F", "1F"]);
    expect(bodyCreate.imItem.axiosHighlights[0]?.headline).toContain("역세권 도보 3분 코너");
  });
});
