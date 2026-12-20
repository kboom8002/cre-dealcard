// @vitest-environment jsdom
import React from "react";
import { describe, expect, it, vi } from "vitest";
import { render, screen } from "@testing-library/react";
import { mergeWorkspaceIm } from "@/lib/workspace/summary/get-summary-mergers";
import type { ImSummaryItem } from "@/lib/workspace/summary/types-and-helpers";
import type { WorkspaceItemRecord } from "@/lib/workspace/workspace-repository";
import {
  buildDisclosureDenyTokens,
  isGenericAssetOrRegionBuildingLabel,
  sanitizeTextWithDisclosurePolicy,
} from "@/domain/building/mobile-im/export-leak-scanner";
import {
  isRawUploadFilenameCaption,
  sanitizePhotoCaption,
} from "@/lib/im-lite/photo-caption-sanitize";
import { normalizeUserSubmittedPhotos } from "@/lib/im-lite/quick-generate/photo-storage-offload";
import { planGallerySlides } from "@/domain/building/mobile-im/pptx/gallery-planner";
import { ImSlideVisualCard } from "@/app/(broker)/broker/w/im/_components/ImSlideVisualCard";
import {
  formatBasicCoverTitle,
  sanitizeCoverTitleText,
} from "@/domain/building/mobile-im/pptx/builders/cover-title-builder";

describe("Gyoseok IM completeness & output quality regression guards", () => {
  it("hydrates lat, lng, and pnu from nested draftPayload.coordinates/ssot_summary in mergeWorkspaceIm", () => {
    const imList: ImSummaryItem[] = [];
    const wsItem: WorkspaceItemRecord = {
      id: "a6455cf0-fe16-4c04-88f9-67a166763b45",
      ownerId: "18c8ba7d-1650-418a-832d-e3711767e274",
      kind: "im",
      buildingId: "220f0fcb-a6b5-4702-ac2b-9d0aabd43e54",
      legacyId: null,
      status: "draft",
      title: "마포구 동교동 근생빌딩",
      address: "서울특별시 마포구 와우산로37길 9 (동교동)",
      priceBand: "70억~80억",
      draftPayload: {
        title: "마포구 동교동 근생빌딩",
        address: "서울특별시 마포구 와우산로37길 9 (동교동)",
        askingPriceManwon: 770000,
        coordinates: { lat: 37.5559703705935, lng: 126.930328752852 },
        ssot_summary: {
          pnu: "1144012100101890006",
          coordinates: { lat: 37.5559703705935, lng: 126.930328752852 },
        },
      },
      publishedSnapshot: null,
      correctionNotice: null,
      version: 3,
      docHash: null,
      publishedAt: null,
      revokedAt: null,
      deletedAt: null,
      createdAt: "2026-12-14T05:25:12.432Z",
      updatedAt: "2026-12-14T05:25:12.432Z",
    };

    mergeWorkspaceIm(wsItem, imList, null);
    expect(imList).toHaveLength(1);
    expect(imList[0].pnu).toBe("1144012100101890006");
    expect(imList[0].lat).toBeCloseTo(37.55597, 4);
    expect(imList[0].lng).toBeCloseTo(126.93033, 4);
  });

  it("preserves generic region+asset cover titles (마포구 동교동 근생빌딩) under hideAddressDetail while still strictly masking proper building names (웰빙프라자)", () => {
    expect(isGenericAssetOrRegionBuildingLabel("마포구 동교동 근생빌딩")).toBe(true);
    expect(isGenericAssetOrRegionBuildingLabel("마포구 서교동 꼬마빌딩")).toBe(true);
    expect(isGenericAssetOrRegionBuildingLabel("강남구 신사동 상가주택")).toBe(true);
    expect(isGenericAssetOrRegionBuildingLabel("웰빙프라자")).toBe(false);
    expect(isGenericAssetOrRegionBuildingLabel("THE.PARK빌딩")).toBe(false);
    expect(isGenericAssetOrRegionBuildingLabel("마포구 동교동 가상 강변빌딩")).toBe(false);

    const policy = { hideAddressDetail: true, hideTenantNames: true };
    const genericDeny = buildDisclosureDenyTokens({
      docBody: {
        ssot_summary: {
          address: "서울특별시 마포구 와우산로37길 9 (동교동)",
          building_name: "마포구 동교동 근생빌딩",
        },
      },
      title: "마포구 동교동 근생빌딩",
      policy,
    });
    expect(genericDeny.buildingNameTokens).not.toContain("마포구 동교동 근생빌딩");
    expect(genericDeny.buildingNameTokens).not.toContain("근생빌딩");
    const sanitizedGenericTitle = sanitizeTextWithDisclosurePolicy(
      "마포구 동교동 근생빌딩 (근생, 77억)",
      "title",
      policy,
      genericDeny
    );
    expect(sanitizedGenericTitle).toBe("마포구 동교동 근생빌딩 (근생, 77억)");

    const properDeny = buildDisclosureDenyTokens({
      docBody: {
        ssot_summary: {
          address: "경기도 용인시 기흥구 신촌로47번길 6",
          building_name: "웰빙프라자",
        },
      },
      title: "용인시 보정동 근생빌딩 매각(웰빙프라자)",
      policy,
    });
    expect(properDeny.buildingNameTokens).toContain("웰빙프라자");
    const sanitizedProperTitle = sanitizeTextWithDisclosurePolicy(
      "용인시 보정동 웰빙프라자",
      "title",
      policy,
      properDeny
    );
    expect(sanitizedProperTitle).not.toContain("웰빙프라자");
  });

  it("strips raw upload filenames (다운로드, IMG_9115, KakaoTalk, ㅁㅁ) from captions in quick-generate and PPTX gallery", () => {
    expect(isRawUploadFilenameCaption("다운로드")).toBe(true);
    expect(isRawUploadFilenameCaption("다운로드 (1).jfif")).toBe(true);
    expect(isRawUploadFilenameCaption("IMG_9115.jpeg")).toBe(true);
    expect(isRawUploadFilenameCaption("KakaoTalk_20261220_123456.jpg")).toBe(true);
    expect(isRawUploadFilenameCaption("ㅁㅁ.jpg")).toBe(true);
    expect(sanitizePhotoCaption("1층 로비 및 승강기 홀")).toBe("1층 로비 및 승강기 홀");
    expect(sanitizePhotoCaption("전면 외관(대표)")).toBe("전면 외관(대표)");

    const normalized = normalizeUserSubmittedPhotos(
      [
        { url: "https://example.com/a.jpg", name: "ㅁㅁ.jpg", category: "exterior" },
        { url: "https://example.com/b.jpg", name: "다운로드.jfif", category: "interior" },
        { url: "https://example.com/c.jpg", caption: "1층 로비", category: "interior" },
      ],
      { checkRealUploadedUrl: () => true }
    );
    expect(normalized[0].caption).toBe("");
    expect(normalized[1].caption).toBe("");
    expect(normalized[2].caption).toBe("1층 로비");

    const specs = planGallerySlides(
      [
        { url: "https://example.com/a.jpg", caption: "전면 외관(대표)", category: "exterior", isHero: true },
        { url: "https://example.com/b.jpg", caption: "코너·측면 외관", category: "exterior" },
        { url: "https://example.com/c.jpg", caption: "다운로드", category: "interior" },
      ],
      "income",
      "credeal_basic"
    );
    expect(specs).toHaveLength(1);
    const captions = specs[0].photos.map((p) => p.caption);
    expect(captions).toEqual(["전면 외관(대표)", "코너·측면 외관", "내부 1"]);
    expect(captions).not.toContain("다운로드");
  });

  it("ImSlideVisualCard uses explicit isCover photo on Slide 01 and renders map/cadastral thumbnails on Slides 04 & 05", () => {
    const onFocus = vi.fn();
    const { rerender } = render(
      <ImSlideVisualCard
        slide={{ id: "01", no: "표지", title: "표지", summary: "마포구 동교동 근생빌딩", metric: "77억" }}
        onFocusUnit={onFocus}
        postureKoreanLabel="수익형"
        axiosHighlights={[]}
        rentRoll={[]}
        photoEntries={[
          { id: "p0", name: "first.jpg", category: "exterior", url: "https://example.com/first.jpg", isCover: false, syncStatus: "saved" },
          { id: "p1", name: "hero.jpg", category: "exterior", url: "https://example.com/hero.jpg", isCover: true, syncStatus: "saved" },
        ]}
        zoning="제2종일반주거지역"
        gfaSqm="426.11"
        totalRentManwon={1817}
        brokerageName="JS부동산중개법인"
      />
    );
    const coverImg = screen.getByAltText("표지 슬라이드 사진") as HTMLImageElement;
    expect(coverImg.getAttribute("src")).toBe("https://example.com/hero.jpg");

    rerender(
      <ImSlideVisualCard
        slide={{ id: "04", no: "03", title: "입지 및 교통", summary: "마포구 동교동", metric: "홍대입구역 도보 4분" }}
        onFocusUnit={onFocus}
        postureKoreanLabel="수익형"
        axiosHighlights={[]}
        rentRoll={[]}
        photoEntries={[]}
        zoning="제2종일반주거지역"
        gfaSqm="426.11"
        totalRentManwon={1817}
        brokerageName="JS부동산중개법인"
        address="서울특별시 마포구 동교동"
        lat={37.55597}
        lng={126.93033}
      />
    );
    const mapImg = screen.getByTestId("im-slide-04-map-img") as HTMLImageElement;
    expect(mapImg.getAttribute("src")).toContain("/api/public/map/static?lat=37.55597&lng=126.93033");

    rerender(
      <ImSlideVisualCard
        slide={{ id: "05", no: "04", title: "토지 및 도시계획", summary: "대지 137.2㎡", metric: "제2종일반주거지역" }}
        onFocusUnit={onFocus}
        postureKoreanLabel="수익형"
        axiosHighlights={[]}
        rentRoll={[]}
        photoEntries={[]}
        zoning="제2종일반주거지역"
        gfaSqm="426.11"
        totalRentManwon={1817}
        brokerageName="JS부동산중개법인"
        cadastralImageUrl="/api/public/map/cadastral?pnu=1144012100101890006"
      />
    );
    const cadImg = screen.getByTestId("im-slide-05-cadastral-img") as HTMLImageElement;
    expect(cadImg.getAttribute("src")).toBe("/api/public/map/cadastral?pnu=1144012100101890006");
  });

  it("formatBasicCoverTitle & sanitizeCoverTitleText preserve 시→구→동 order (e.g. 용인시 기흥구 보정동) without trailing city token", () => {
    const formatted = formatBasicCoverTitle({
      address: "경기도 용인시 기흥구 신촌로47번길 6 (보정동)",
      buildingName: "용인시 보정동 근생빌딩 매각(웰빙프라자)",
      mainPurpose: "제1·2종 근린생활시설",
      askingPriceManwon: 280000,
    });
    expect(formatted).toBe("용인시 기흥구 보정동 근생빌딩 매각(웰빙프라자) (28억)");

    const bundang = formatBasicCoverTitle({
      address: "경기도 성남시 분당구 정자동 178-1",
      buildingName: "성남시 정자동 프라자빌딩",
      mainPurpose: "근린생활시설",
      askingPriceManwon: 1500000,
    });
    expect(bundang).toBe("성남시 분당구 정자동 프라자빌딩 (근생, 150억)");

    expect(sanitizeCoverTitleText("기흥구 보정동 용인시 근생빌딩 매각(웰빙프라자)")).toBe(
      "용인시 기흥구 보정동 근생빌딩 매각 (웰빙프라자)"
    );
  });
});
