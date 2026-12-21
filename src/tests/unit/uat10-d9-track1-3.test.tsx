import { describe, expect, it } from "vitest";
import {
  buildFactPackFromRows,
  normalizeV11RegionKey,
  resolveDistrictRegionKey,
  resolveNewsFactRegion,
  resolveNewsFactRegions,
} from "@/domain/magazine/v11/fact-pack-builder";
import {
  buildMonthlyChartsFromRows,
  buildTopicCandidatesFromPack,
} from "@/domain/magazine/v11/v11-live-batch";
import {
  filterNonFallbackIssues,
  shouldAutoHydrateFallbackIssues,
} from "@/domain/magazine/day0-fallback-hydration";
import {
  formatBasicCoverTitle,
  sanitizeCoverTitleText,
} from "@/domain/building/mobile-im/pptx/builders/cover-title-builder";
import {
  sanitizeCoverPhotoBadgeCaption,
  sanitizePhotoCaption,
} from "@/lib/im-lite/photo-caption-sanitize";

describe("D-9 Track 3: v11.5 region key normalization & multi-region array support", () => {
  it("normalizes compound DB keys and sub-region aliases to canonical 7 keys", () => {
    expect(normalizeV11RegionKey("mapo_yongsan")).toBe("mapo");
    expect(normalizeV11RegionKey("songpa_gangdong")).toBe("songpa");
    expect(normalizeV11RegionKey("bundang_pangyo")).toBe("bundang");
    expect(normalizeV11RegionKey("yeouido")).toBe("ybd");
    expect(normalizeV11RegionKey("seongdong")).toBe("seongsu");
    expect(normalizeV11RegionKey("seoul_other")).toBe("other");
    expect(normalizeV11RegionKey("seoul_all")).toBe("all");
  });

  it("reads EVERY entry of row.regions array and infers text region on all/seoul_other", () => {
    const multiRow = {
      id: "n1",
      title: "강남·마포 상업용 빌딩 매매 동향",
      regions: ["gbd", "mapo_yongsan"],
    };
    expect(resolveNewsFactRegions(multiRow)).toEqual(["gbd", "mapo"]);
    expect(resolveNewsFactRegion(multiRow, "mapo")).toBe("mapo");
    expect(resolveNewsFactRegion(multiRow, "gbd")).toBe("gbd");

    const otherRow = {
      id: "n2",
      title: "판교 테크노밸리 오피스 공실률 하락",
      regions: ["seoul_other"],
    };
    expect(resolveNewsFactRegions(otherRow)).toEqual(["bundang"]);
    expect(resolveNewsFactRegion(otherRow, "bundang")).toBe("bundang");
  });

  it("resolves compound transaction district names without sigungu_code", () => {
    expect(resolveDistrictRegionKey("성남시 분당구", "")).toBe("bundang");
    expect(resolveDistrictRegionKey("경기도 성남시 분당구", null)).toBe("bundang");
    expect(resolveDistrictRegionKey("서울특별시 마포구", undefined)).toBe("mapo");
    expect(resolveDistrictRegionKey("송파구", "11710")).toBe("songpa");
  });

  it("scores regionAudienceFit = 1.0 for multi-region news matches in buildTopicCandidatesFromPack", () => {
    const pack = buildFactPackFromRows({
      id: "pack-test-mapo",
      mode: "live",
      cutoffIso: "2026-12-21T00:00:00.000Z",
      region: "mapo",
      newsRows: [
        {
          id: "n-multi",
          title: "강남·마포 오피스 빌딩 거래 활발",
          url: "https://example.com/1",
          source: "매일경제",
          published_at: "2026-12-20T00:00:00.000Z",
          regions: ["gbd", "mapo_yongsan"],
          channel: "real_estate",
        },
      ],
      txRows: [],
      macroRows: [],
    });
    const cands = buildTopicCandidatesFromPack(pack, "mapo");
    expect(cands).toHaveLength(1);
    expect(cands[0].regionAudienceFit).toBe(1.0);
  });

  it("scopes monthly tx charts accurately for non-GBD regions when >= 6 tx rows exist", () => {
    const txRows = Array.from({ length: 8 }, (_, i) => ({
      id: `tx-${i}`,
      district: "성남시 분당구",
      dong: "정자동",
      transaction_date: i < 4 ? "2026-10-12" : "2026-11-12",
      transaction_price: 5_000_000_000,
      land_area: 300,
      sigungu_code: "",
    }));
    const [txChart] = buildMonthlyChartsFromRows(txRows, [], "bundang");
    expect(txChart.title.text).toContain("분당·판교");
  });
});

describe("D-9 Track 2: Day-0 newsletter static-fallback auto-hydration guard", () => {
  const fallbackIssue = { id: "pool-1", title: "예시 기사", isCuratedFallback: true };
  const liveIssue = {
    id: "ext-123",
    title: "역삼동 근생 빌딩 매각",
    licenseKind: "publisher_link_only",
  };

  it("auto-hydrates ONLY when unedited and all current issues are fallback (or empty)", () => {
    expect(
      shouldAutoHydrateFallbackIssues({
        currentIssues: [fallbackIssue],
        incomingLiveCandidates: [liveIssue],
        userEditedIssues: false,
      }),
    ).toBe(true);

    expect(
      shouldAutoHydrateFallbackIssues({
        currentIssues: [],
        incomingLiveCandidates: [liveIssue],
        userEditedIssues: false,
      }),
    ).toBe(true);
  });

  it("refuses to overwrite user-edited or non-fallback real issues", () => {
    expect(
      shouldAutoHydrateFallbackIssues({
        currentIssues: [fallbackIssue],
        incomingLiveCandidates: [liveIssue],
        userEditedIssues: true,
      }),
    ).toBe(false);

    expect(
      shouldAutoHydrateFallbackIssues({
        currentIssues: [liveIssue],
        incomingLiveCandidates: [liveIssue],
        userEditedIssues: false,
      }),
    ).toBe(false);

    expect(
      shouldAutoHydrateFallbackIssues({
        currentIssues: [fallbackIssue],
        incomingLiveCandidates: [fallbackIssue],
        userEditedIssues: false,
      }),
    ).toBe(false);

    expect(filterNonFallbackIssues([fallbackIssue, liveIssue])).toEqual([liveIssue]);
  });
});

describe("D-9 Track 1: Dirty BYOD cover word-order & raw photo caption sanitization", () => {
  it("keeps metropolitan city-gu-dong word order cleanly (never gu-dong-si)", () => {
    const inverted = sanitizeCoverTitleText("기흥구 보정동 용인시 근생빌딩 매각");
    expect(inverted).toBe("용인시 기흥구 보정동 근생빌딩 매각");

    const bundang = formatBasicCoverTitle({
      address: "경기도 성남시 분당구 정자동 178-1",
      buildingName: "",
      mainPurpose: "근린생활시설·업무시설",
      askingPriceKrw: 24_000_000_000,
    });
    expect(sanitizeCoverTitleText(bundang)).toMatch(/성남시\s+분당구\s+정자동/);
  });

  it("strips raw upload filenames and retains clean broker captions", () => {
    expect(sanitizePhotoCaption("IMG_4821.HEIC")).toBe("");
    expect(sanitizePhotoCaption("다운로드.jfif")).toBe("");
    expect(sanitizePhotoCaption("ㅁㅁ")).toBe("");
    expect(sanitizePhotoCaption("KakaoTalk_20261220_184122.jpg")).toBe("");
    expect(sanitizePhotoCaption("image (2).png")).toBe("");
    expect(sanitizePhotoCaption("외관 정면")).toBe("외관 정면");
    expect(sanitizeCoverPhotoBadgeCaption("4층 쇼룸입니다.")).toBe("4층 쇼룸");
  });
});
