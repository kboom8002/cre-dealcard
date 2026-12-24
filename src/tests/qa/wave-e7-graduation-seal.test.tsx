// @vitest-environment jsdom
import React from "react";
import fs from "node:fs";
import path from "node:path";
import { describe, expect, it, beforeEach, vi } from "vitest";
import { render, fireEvent, act } from "@testing-library/react";
import { deepScrubBlindImPayloadForPublic } from "@/lib/im-lite/deep-blind-ssr-scrubber";
import { scrubBodyForBlindPptxExport } from "@/lib/im-lite/blind-pptx-scrubber";
import {
  buildDisclosureDenyTokens,
  buildExportLeakBlockedPayload,
  sanitizeTextWithDisclosurePolicy,
} from "@/domain/building/mobile-im/export-leak-scanner";
import {
  formatBlindAreaBand,
  formatBlindOfficialLandPriceBand,
} from "@/domain/building/mobile-im/disclosure-policy";
import { computeRentFreeEffectiveYieldSummary } from "@/lib/rent-roll/summarize-contracts";
import { ensureMemoLeaseConstraintsInPoints } from "@/lib/deal-card/memo-pairing";
import { buildLiveTrendAnalyses } from "@/domain/trends/analysis-engine";
import { KakaoStaticMap } from "@/app/(public)/im-lite/[buildingId]/components/kakao-static-map";
import {
  FontScaleToggle,
  FONT_SCALE_STORAGE_KEY,
} from "@/components/workspace/FontScaleToggle";
import {
  ReaderFontScaleToggle,
  READER_FONT_SCALE_STORAGE_KEY,
} from "@/components/ui/ReaderFontScaleToggle";
import { BrokerHome4Doors } from "@/app/(broker)/broker/_components/BrokerHome4Doors";
import type { AggregatedBrokerHomeData } from "@/domain/broker/home-aggregated";

vi.mock("next/navigation", () => ({
  useRouter: () => ({ push: vi.fn(), replace: vi.fn(), refresh: vi.fn() }),
  usePathname: () => "/broker",
  useSearchParams: () => new URLSearchParams(),
}));

const ROOT = process.cwd();
const readFile = (rel: string) => fs.readFileSync(path.join(ROOT, rel), "utf-8");

describe("Wave E7 Final Graduation Seal", () => {
  beforeEach(() => {
    window.localStorage.clear();
    delete document.documentElement.dataset.fontScale;
  });

  it("P01-F01: deepScrubBlindImPayloadForPublic strips government 건축물대장 bldNm (남도빌딩) while preserving broker office info", () => {
    const raw = {
      title: "서울특별시 강남구 역삼동 남도빌딩 근린생활시설",
      address: "서울특별시 강남구 역삼동 823-24 남도빌딩",
      enrichment: {
        buildingRegister: {
          bldNm: "남도빌딩",
          platPlc: "서울특별시 강남구 역삼동 823-24",
        },
      },
      sections: [
        {
          sectionId: "04_location",
          content: "역삼동 남도빌딩(823-24) 인근 역세권입니다.",
        },
      ],
      brokerProfile: {
        company: "태영빌딩중개법인",
        officeAddress: "서울특별시 영등포구 당산로 41길 11",
        phone: "02-1234-5678",
      },
    };
    const scrubbed = deepScrubBlindImPayloadForPublic(
      structuredClone(raw),
      "11111111-1111-4111-8111-111111111111",
      { hideAddressDetail: true, hideBuildingName: true, hideTenantNames: true },
    );
    const serialized = JSON.stringify(scrubbed);
    expect(serialized).not.toContain("남도빌딩");
    expect(serialized).not.toContain("823-24");
    expect(serialized).toContain("태영빌딩중개법인");
    expect(serialized).toContain("서울특별시 영등포구 당산로 41길 11");
  });

  it("P01-F01: KakaoStaticMap blind links strip building names and lot numbers", () => {
    const { container } = render(
      <KakaoStaticMap
        lat={37.499}
        lng={127.036}
        name="역삼동 남도빌딩"
        addressQuery="서울특별시 강남구 역삼동 823-24 남도빌딩"
        isBlind
      />,
    );
    const anchors = Array.from(container.querySelectorAll("a"));
    expect(anchors.length).toBe(2);
    for (const a of anchors) {
      const href = decodeURIComponent(a.getAttribute("href") || "");
      expect(href).not.toContain("남도빌딩");
      expect(href).not.toContain("823-24");
      expect(href).toContain("역삼동");
    }
    expect(container.innerHTML).not.toContain("text-[13px]");
  });

  it("P01-F03: blind area and official land price formatters return rounded bands with zero decimal leakage", () => {
    expect(formatBlindAreaBand(4593.1)).toBe("약 4,500㎡대 (약 1,300평대)");
    expect(formatBlindAreaBand(504.7)).toBe("약 500㎡대 (약 150평대)");
    expect(formatBlindOfficialLandPriceBand(26_880_000)).toBe(
      "㎡당 약 2,600만 원대 (평당 약 8,800만 원대)",
    );
  });

  it("P02-F01: export-leak-scanner whitelists spaced broker office road address and blocks property lot numbers", () => {
    const deny = buildDisclosureDenyTokens({
      docBody: {
        address: "서울특별시 영등포구 양평동4가 117-3",
        parcels: [{ jibun: "양평동4가 117-3" }, { jibun: "양평동4가 117-4" }],
        enrichment: { buildingRegister: { bldNm: "가상타워" } },
      },
      broker: {
        office_address: "서울특별시 영등포구 당산로 41길 11",
        company_name: "정태영중개사무소",
        phone: "02-555-1234",
      },
      policy: { hideAddressDetail: true, hideBuildingName: true, hideTenantNames: true },
    });
    expect(deny.allowedBrokerTokens.some((t) => t.includes("당산로41길 11"))).toBe(true);
    expect(deny.addressDetailTokens.some((t) => t.includes("117-3"))).toBe(true);

    const scrubbed = scrubBodyForBlindPptxExport(
      {
        title: "양평동4가 가상타워 제안서",
        address: "서울특별시 영등포구 양평동4가 117-3",
        handoverNote: "117-4 필지 포함 가상타워 명도 협의",
        enrichment: { buildingRegister: { bldNm: "가상타워" } },
        sections: [{ title: "입지", markdown: "양평동4가 117-3 가상타워 인근" }],
        pptx_sections: { location: { note: "가상타워 117-4" } },
      },
      { hideAddressDetail: true, hideBuildingName: true, hideTenantNames: true },
      deny,
    );
    const json = JSON.stringify(scrubbed);
    expect(json).not.toContain("117-3");
    expect(json).not.toContain("117-4");
    expect(json).not.toContain("가상타워");

    const blockedPayload = buildExportLeakBlockedPayload({
      ok: false,
      format: "pptx",
      errorCode: "EXPORT_LEAK_DETECTED",
      reason: "PPTX 산출물에서 비공개 정보 2건이 감지되어 반출을 중단했습니다.",
      scannedUnits: 9,
      hits: [
        { category: "addressDetail", token: "117-3", location: "ppt/slides/slide1.xml" },
        { category: "buildingName", token: "가상타워", location: "ppt/slides/slide9.xml" },
      ],
    });
    expect(blockedPayload.reason).toContain("1면 상세 지번·도로명");
    expect(blockedPayload.reason).toContain("9면 건물명");
    expect(blockedPayload.reason).not.toContain("117-3");
    expect(blockedPayload.reason).not.toContain("가상타워");

    expect(
      sanitizeTextWithDisclosurePolicy(
        "양평동4가 117-3",
        "prose",
        { hideAddressDetail: true, hideBuildingName: true, hideTenantNames: true },
        deny,
      ),
    ).not.toContain("117-3");
  });

  it("P02-F02: computeRentFreeEffectiveYieldSummary calculates rent-free effective yield accurately", () => {
    const res = computeRentFreeEffectiveYieldSummary(
      [
        { floor: "1F", status: "occupied", monthlyRentManwon: 850, note: "연 1개월 렌트프리" },
      ],
      110_000,
      9_000,
    );
    expect(res.hasRentFree).toBe(true);
    expect(res.maxRentFreeMonths).toBe(1);
    expect(res.nominalYieldPct).toBeCloseTo(10.1, 1);
    expect(res.effectiveYieldPct).toBeCloseTo(9.26, 1);
  });

  it("P02-F05: ensureMemoLeaseConstraintsInPoints preserves jeonse and rent-free notes", () => {
    const pts = ensureMemoLeaseConstraintsInPoints(
      "양평동4가 110억, 2층 전세 9억, 1층 렌트프리 1개월",
      ["역세권 코너", "지상 5층", "명도 협의"],
    );
    expect(pts.join(" ")).toContain("전세");
    expect(pts.join(" ")).toContain("무상임대");
  });

  it("P01-F08: analysis-engine withholds misleading percentage drop on provisional incomplete window", () => {
    const details = buildLiveTrendAnalyses({
      regionKey: "gbd",
      population: "whole_30_500",
      excludeLargest: false,
      asOfIso: "2026-12-24T00:00:00+09:00",
      completenessOverride: "provisional",
      syntheticFallbackAllowed: false,
      transactionsOverride: [
        {
          id: "tx-prev-1",
          sigungu_code: "11680",
          transaction_date: "2026-11-10",
          transaction_price: 20_000_000_000,
          building_area: 1200,
          building_type: "일반",
          cdeal_type: "",
        },
        {
          id: "tx-prev-2",
          sigungu_code: "11680",
          transaction_date: "2026-11-20",
          transaction_price: 18_000_000_000,
          building_area: 1000,
          building_type: "일반",
          cdeal_type: "",
        },
        {
          id: "tx-cur-1",
          sigungu_code: "11680",
          transaction_date: "2026-12-05",
          transaction_price: 4_000_000_000,
          building_area: 400,
          building_type: "일반",
          cdeal_type: "",
        },
      ],
    });
    const tx = details.find((d) => d.topicKey === "tx_concentration");
    expect(tx).toBeDefined();
    expect(tx!.state).toBe("withheld");
    expect(tx!.headline).toContain("신고 집계 진행 중");
    expect(tx!.kpis[0].deltaText).not.toMatch(/-\d+\.\d+%/);
  });

  it("P08-F04 / P02-F11: FontScaleToggle aligns '표준' to 17px and ReaderFontScaleToggle uses isolated storage", async () => {
    const ws = render(<FontScaleToggle />);
    expect(ws.getByTestId("workspace-font-scale-compact").textContent).toBe("작게");
    expect(ws.getByTestId("workspace-font-scale-normal").textContent).toBe("표준");
    expect(ws.getByTestId("workspace-font-scale-large").textContent).toBe("크게");
    expect(ws.getByTestId("workspace-font-scale-xlarge").textContent).toBe("아주 크게");
    ws.unmount();

    window.localStorage.setItem(FONT_SCALE_STORAGE_KEY, "normal");
    const reader = render(<ReaderFontScaleToggle variant="light" />);
    await act(async () => {
      fireEvent.click(reader.getByTestId("reader-font-scale-toggle"));
    });
    expect(window.localStorage.getItem(READER_FONT_SCALE_STORAGE_KEY)).toBe("large");
    expect(window.localStorage.getItem(FONT_SCALE_STORAGE_KEY)).toBe("normal");
    reader.unmount();
  });

  it("Option 1 (묶음 E): BrokerHome4Doors shows subtle neutral count pill ONLY when count >= 1", () => {
    const homeData: AggregatedBrokerHomeData = {
      userId: "u1",
      profile: { displayName: "서동현", photoUrl: null, role: "broker" },
      resumeItem: null,
      health: { dealsOk: true, imOk: true, magazineOk: true, inboxOk: true, fetchedAt: "" },
      doors: {
        magazine: {
          id: "magazine",
          title: "부동산뉴스",
          subtitle: "",
          href: "/broker/w/newsletter",
          icon: "",
          badge: { count: 0, label: "", href: "/broker/w/newsletter" },
          shortcutNumber: 1,
        },
        dealcards: {
          id: "dealcards",
          title: "딜카드",
          subtitle: "",
          href: "/broker/w/dealcards",
          icon: "",
          badge: { count: 2, label: "2건", href: "/broker/w/dealcards" },
          shortcutNumber: 2,
        },
        im: {
          id: "im",
          title: "제안서(IM)",
          subtitle: "",
          href: "/broker/w/im",
          icon: "",
          badge: { count: 1, label: "1건", href: "/broker/w/im" },
          shortcutNumber: 3,
        },
        inbox: {
          id: "inbox",
          title: "고객 소통",
          subtitle: "",
          href: "/broker/w/inbox",
          icon: "",
          badge: { count: 0, label: "", href: "/broker/w/inbox" },
          shortcutNumber: 4,
        },
      },
    };
    const { queryByTestId, getByTestId } = render(<BrokerHome4Doors data={homeData} />);
    expect(queryByTestId("home-door-count-magazine")).toBeNull();
    expect(getByTestId("home-door-count-dealcards").textContent).toBe("2");
    expect(getByTestId("home-door-count-im").textContent).toBe("1");
    expect(queryByTestId("home-door-badge-inbox")).toBeNull();
  });

  it("Static jargon & Studio/BottomActionBar hygiene", () => {
    const privacy = readFile("src/app/(public)/privacy/page.tsx");
    expect(privacy).not.toContain("블라인드");
    expect(privacy).not.toContain("발행");

    const studioSvc = readFile("src/domain/building/pptx-studio/studio-service.ts");
    expect(studioSvc).not.toContain("렌트롤 및 스태킹 플랜");

    const bottomBar = readFile("src/app/(broker)/broker/w/im/_components/ImBottomActionBar.tsx");
    expect(bottomBar).not.toContain("PPTX 지면 에디션");

    const slidePreview = readFile(
      "src/app/(broker)/broker/basic-im-studio/[buildingId]/components/SlidePreview.tsx",
    );
    expect(slidePreview).not.toContain("placeholder = '클릭하여 입력'");
  });
});
