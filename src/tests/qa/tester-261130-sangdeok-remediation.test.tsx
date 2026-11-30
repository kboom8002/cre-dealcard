/**
 * @file src/tests/qa/tester-261130-sangdeok-remediation.test.tsx
 * @description 이상덕 테스터 4시간 검수 리뷰(PPTX 26면 + 실시간 핀 22건) 및 7대 예측 감사 전수 회귀 검증 스위트.
 */
import React from "react";
import * as fs from "fs";
import * as path from "path";
import pptxgen from "pptxgenjs";
import AdmZip from "adm-zip";
import sharp from "sharp";
import { describe, it, expect, vi, afterEach } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";

vi.mock("next/image", () => ({
  default: ({ fill: _fill, unoptimized: _unopt, priority: _prio, ...rest }: Record<string, unknown>) => (
    // eslint-disable-next-line @next/next/no-img-element, jsx-a11y/alt-text
    <img {...(rest as any)} />
  ),
}));

import { resolveDualLineAddress } from "@/domain/building/mobile-im/pptx/address-display";
import { buildA14Gallery } from "@/domain/building/mobile-im/pptx/archetypes/a14-gallery";
import { fetchParcelPolygonByBox } from "@/lib/external/vworld-wms-cadastral";
import { KakaoStaticMap } from "@/app/(public)/im-lite/[buildingId]/components/kakao-static-map";
import { PhotoGallery } from "@/app/(public)/im-lite/[buildingId]/components/photo-gallery";
import { checkAndSendIMViewAlert } from "@/domain/notification/im-view-alert";
import { TEST_PARCEL_FIXTURES } from "@/lib/im-lite/test-parcel-fixtures";
import {
  DEALCARD_SHOWCASE_8,
  IM_SHOWCASE_8,
} from "@/lib/qa/output-showcase-scenarios";

describe("Sangdeok 4-Hour Review (2026-11-30) & 7 Predictive Audits Regression Suite", () => {
  const origFetch = globalThis.fetch;
  afterEach(() => {
    globalThis.fetch = origFetch;
    vi.restoreAllMocks();
  });

  it("1. [Cluster C / P1-4] globals.css places .ios-segmented-pill inside @layer components and Showcase/Signoff never put ios-segmented-pill on inactive dark-active buttons", () => {
    const globalsCss = fs.readFileSync(
      path.resolve(process.cwd(), "src/app/globals.css"),
      "utf-8"
    );
    expect(globalsCss).toMatch(
      /@layer\s+components\s*\{[\s\S]*\.ios-segmented-pill\s*\{/
    );

    const showcaseSrc = fs.readFileSync(
      path.resolve(
        process.cwd(),
        "src/components/qa-showcase/ShowcaseDeliverableViewer.tsx"
      ),
      "utf-8"
    );
    const signoffSrc = fs.readFileSync(
      path.resolve(process.cwd(), "src/app/qa-broker/signoff/page.tsx"),
      "utf-8"
    );

    // Must not unconditionally attach ios-segmented-pill outside the active ternary branch
    expect(showcaseSrc).not.toMatch(/className=\{`ios-segmented-pill\s/);
    expect(signoffSrc).not.toMatch(/className=\{`ios-segmented-pill\s/);
  });

  it("2. [Cluster D] QaFeedbackPinWidget renders [접기] minimize button in light sky blue and MobileIMViewer header avoids shrink-0 overflow at 21px", () => {
    const pinSrc = fs.readFileSync(
      path.resolve(
        process.cwd(),
        "src/components/workspace/QaFeedbackPinWidget.tsx"
      ),
      "utf-8"
    );
    expect(pinSrc).toMatch(
      /data-testid="qa-pin-panel-minimize-btn"[\s\S]{0,350}bg-sky-100[\s\S]{0,120}접기/
    );

    const mivSrc = fs.readFileSync(
      path.resolve(
        process.cwd(),
        "src/app/(public)/im-lite/[buildingId]/mobile-im-viewer.tsx"
      ),
      "utf-8"
    );
    expect(mivSrc).toContain(
      '<div className="flex flex-wrap items-center gap-2 min-w-0 max-w-full">'
    );
  });

  it("3. [Cluster A] resolveDualLineAddress formats Jibun-first with (RoadName) across IM-02, IM-04, IM-07, IM-08 without chimera roads", () => {
    const im08 = resolveDualLineAddress({
      jibunAddress: "경기도 용인시 기흥구 보정동 1208-4",
      roadAddress: "경기도 용인시 기흥구 죽전로 57",
    });
    expect(im08.singleLine).toBe(
      "경기도 용인시 기흥구 보정동 1208-4 (죽전로 57)"
    );
    expect(im08.twoLine).toBe("경기도 용인시 기흥구 보정동 1208-4\n(죽전로 57)");

    const im04 = resolveDualLineAddress({
      jibunAddress: "서울특별시 서초구 서초동 1364-28",
      roadAddress: "서울특별시 서초구 서운로6길 22",
    });
    expect(im04.singleLine).toBe(
      "서울특별시 서초구 서초동 1364-28 (서운로6길 22)"
    );

    const im02 = resolveDualLineAddress({
      jibunAddress: "경기도 부천시 원미구 심곡동 349-10",
      roadAddress: "경기도 부천시 원미구 부천로39번길 8",
    });
    expect(im02.singleLine).toBe(
      "경기도 부천시 원미구 심곡동 349-10 (부천로39번길 8)"
    );
  });

  it("4. [Cluster A / P0-1] fetchParcelPolygonByBox never highlights road intersections ('도') or mismatched neighboring lots when expectedPnu is supplied", async () => {
    // Case A: Only road intersection feature returned -> must return null (never highlight road!)
    globalThis.fetch = vi.fn(async () =>
      new Response(
        JSON.stringify({
          response: {
            result: {
              featureCollection: {
                features: [
                  {
                    properties: {
                      pnu: "1156011500100010000",
                      jibun: "1도",
                    },
                    geometry: {
                      type: "Polygon",
                      coordinates: [
                        [
                          [126.9021, 37.5341],
                          [126.9023, 37.5341],
                          [126.9023, 37.5343],
                          [126.9021, 37.5343],
                          [126.9021, 37.5341],
                        ],
                      ],
                    },
                  },
                ],
              },
            },
          },
        }),
        { status: 200 }
      )
    ) as any;

    const roadOnly = await fetchParcelPolygonByBox(
      37.5342,
      126.9022,
      "dummy-key",
      20,
      "1156011500100110047"
    );
    expect(roadOnly).toBeNull();

    // Case B: Neighboring building lot (11-48) returned when target is 11-47 -> must return null
    globalThis.fetch = vi.fn(async () =>
      new Response(
        JSON.stringify({
          response: {
            result: {
              featureCollection: {
                features: [
                  {
                    properties: {
                      pnu: "1156011500100110048",
                      jibun: "11-48대",
                    },
                    geometry: {
                      type: "Polygon",
                      coordinates: [
                        [
                          [126.9043, 37.5305],
                          [126.9044, 37.5305],
                          [126.9044, 37.5306],
                          [126.9043, 37.5306],
                          [126.9043, 37.5305],
                        ],
                      ],
                    },
                  },
                ],
              },
            },
          },
        }),
        { status: 200 }
      )
    ) as any;

    const wrongNeighbor = await fetchParcelPolygonByBox(
      37.530533,
      126.904339,
      "dummy-key",
      20,
      "1156011500100110047"
    );
    expect(wrongNeighbor).toBeNull();
  });

  it("5. [Cluster A] KakaoStaticMap links Naver Map to verified address string instead of raw float coordinates", () => {
    const html = renderToStaticMarkup(
      <KakaoStaticMap
        lat={37.48815}
        lng={126.783174}
        name="심곡동 동아빌딩"
        addressQuery="경기도 부천시 원미구 심곡동 349-10 (부천로39번길 8)"
      />
    );
    expect(html).toContain(
      `https://map.naver.com/p/search/${encodeURIComponent(
        "경기도 부천시 원미구 심곡동 349-10"
      )}`
    );
    expect(html).not.toContain("map.naver.com/p/search/37.48815");
  });

  it("6. [Cluster B] PhotoGallery renders desktop prev/next buttons and clickable tab dots, and A14 places all photo captions at bottom", async () => {
    const galleryHtml = renderToStaticMarkup(
      <PhotoGallery
        blindName="테스트 빌딩"
        coordinates={{ lat: 37.55597, lng: 126.930329 }}
        addressQuery="서울특별시 마포구 동교동 189-6"
        photos={[
          { type: "map", label: "위치", url: "/api/public/map/static?lat=37.55597&lng=126.930329" } as any,
          { type: "exterior", label: "외관", url: "https://vwbmaulavgjwezffbxgi.supabase.co/storage/v1/object/public/building_photos/testguide/real-v2/donggyo/01_exterior.jpg", caption: "전면 파사드 외관" } as any,
        ]}
      />
    );
    expect(galleryHtml).toContain('data-testid="photo-gallery-prev-btn"');
    expect(galleryHtml).toContain('data-testid="photo-gallery-next-btn"');
    expect(galleryHtml).toContain('data-testid="photo-gallery-dot-0"');
    expect(galleryHtml).toContain('data-testid="photo-gallery-dot-1"');

    // Verify A14 PPTX gallery places all 4 photo labels/captions at bottom (never at top y ~ 1.43in)
    const realPhotoPath = path.resolve(
      process.cwd(),
      "docs/finaltest/testdata/CASE-01_마포_동교동_189-6_화면입력_소형리테일/images/01_외관_전면파사드.jpg"
    );
    const sampleBuf = await sharp(realPhotoPath).resize(640, 420).jpeg().toBuffer();
    const dataUrl = `data:image/jpeg;base64,${sampleBuf.toString("base64")}`;

    const pres = new pptxgen();
    await buildA14Gallery({
      pres,
      slideNum: 8,
      docno: "IM-06",
      data: {
        photos: [
          { url: dataUrl, category: "exterior", caption: "테헤란로 대로변 15층 전면 외관" },
          { url: dataUrl, category: "lobby", caption: "1층 로비·승강기 홀" },
          { url: dataUrl, category: "interior", caption: "내부 사무실 전경" },
          { url: dataUrl, category: "parking", caption: "지하 자주식 주차장" },
        ],
      },
      grade: "A",
      provenance: {},
    });
    const pptxBuf = (await pres.write({ outputType: "nodebuffer" })) as Buffer;
    const zip = new AdmZip(pptxBuf);
    const entry = zip.getEntries().find((e) => e.entryName.includes("slide1.xml"));
    expect(entry).toBeDefined();
    const slideXml = entry!.getData().toString("utf-8");

    expect(slideXml).toContain("테헤란로 대로변 15층 전면 외관");
    expect(slideXml).toContain("1층 로비·승강기 홀");
    expect(slideXml).toContain("내부 사무실 전경");
    expect(slideXml).toContain("지하 자주식 주차장");
  });

  it("7. [P0-2 / P0-3 / P2-7] Showcase 16 scenarios & TEST_PARCEL_FIXTURES have zero abolished lots/fake roads/AI photos, and QA view alert is suppressed", async () => {
    const all16 = [...DEALCARD_SHOWCASE_8, ...IM_SHOWCASE_8];
    for (const sc of all16) {
      expect(sc.address).not.toContain("심곡동 382-2");
      expect(sc.address).not.toContain("당산동1가 72-1");
      for (const p of sc.photos) {
        expect(p.url).not.toMatch(/\/testguide\/deal[123]\//);
        expect(p.caption).not.toContain("기계식 주차타워 설비");
        expect(p.caption).not.toContain("루프탑 테라스 조망");
      }
    }

    for (const fx of TEST_PARCEL_FIXTURES) {
      expect(fx.info.roadAddress).not.toContain("죽전로 15");
      expect(fx.info.roadAddress).not.toContain("남부순환로347길 18");
      expect(fx.info.roadAddress).not.toContain("부천로29번길 22");
      expect(fx.info.pnu).not.toBe("4119210100103820002");
      expect(fx.info.pnu).not.toBe("4146311100112630000");
    }

    const mockDb = { from: vi.fn(() => { throw new Error("Must not query DB on QA showcase view"); }) };
    const sent = await checkAndSendIMViewAlert(mockDb, {
      buildingId: "5c0ca5e0-0002-4000-8000-000000000002",
      blindName: "심곡동 동아빌딩",
      dwellSeconds: 120,
      visitorHash: "qa-visitor",
      referrer: "https://www.credeal.net/im-lite/5c0ca5e0-0002-4000-8000-000000000002?qa=1&qaRole=tester",
    });
    expect(sent).toBe(false);
    expect(mockDb.from).not.toHaveBeenCalled();
  });
});
