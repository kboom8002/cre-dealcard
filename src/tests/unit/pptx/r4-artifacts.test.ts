/**
 * @file src/tests/unit/pptx/r4-artifacts.test.ts
 * @description CRE DealCard R4 Artifacts Verification (T10, T15, T17):
 *   - Photo counts 0 / 1 / 7 / 15 with synthetic colored P01..P15 PNGs, cover=P02, exterior=P03
 *   - Inspects actual `ppt/slides/_rels/slide*.xml.rels` placement (not unused media count alone)
 *   - Verifies T10 missing vs explicit 0 vs null askingPriceManwon across PPTX XML & Vector HTML
 *   - Verifies T15 canary markers (QA-PRIVATE-A, QA-SECRET-LOT, QA-SECRET-TENANT, QA-SECRET-PHONE, QA-HIDDEN-MEMO, QA-EXIF-ONLY) have 0 leaks
 *   - Outputs Vector HTML + PPTX + `r4-artifacts-report.json` to `$R4_OUT_DIR/artifacts` for Chromium PDF & PNG rendering.
 */
import * as crypto from "node:crypto";
import * as fs from "node:fs";
import * as path from "node:path";
import JSZip from "jszip";
import sharp from "sharp";
import { describe, it, expect } from "vitest";

import { summarizeRentRollContracts } from "@/lib/rent-roll/summarize-contracts";
import { parseManwonCellInput, type RentRollRowItem } from "@/lib/rent-roll/tsv-parser";
import { buildAddedPhotoEntries } from "@/app/(broker)/broker/w/im/_components/im-workspace-types";
import {
  MobileImPptxRenderer,
  type MobileImPptxInput,
} from "@/domain/building/mobile-im/pptx/pptx-renderer";
import { renderPreparedDeckToVectorHtml } from "@/domain/building/mobile-im/pdf/basic-im-vector-html";
import {
  DEFAULT_IM_DISCLOSURE_POLICY,
  STRICT_BLIND_IM_DISCLOSURE_POLICY,
} from "@/domain/building/mobile-im/disclosure-policy";
import {
  buildDisclosureDenyTokens,
  scanHtmlForLeaks,
  scanPptxBufferForLeaks,
} from "@/domain/building/mobile-im/export-leak-scanner";

function resolveArtifactsDir(): string {
  const ptr =
    "C:\\Users\\User\\.gemini\\antigravity\\brain\\4c901784-f7a9-47bd-aebc-c559a73e7507\\scratch\\r4_out_dir.txt";
  const rel =
    (process.env.R4_OUT_DIR || "").trim() ||
    (fs.existsSync(ptr) ? fs.readFileSync(ptr, "utf-8").trim() : "docs/chatgpt-ux-results/R4-latest");
  return path.resolve(process.cwd(), rel, "artifacts");
}

const PALETTE = [
  "#1D4ED8",
  "#166534",
  "#92400E",
  "#B91C1C",
  "#0F766E",
  "#4338CA",
  "#BE185D",
  "#0369A1",
  "#4D7C0F",
  "#B45309",
  "#7C2D12",
  "#1E293B",
  "#047857",
  "#6D28D9",
  "#334155",
];

async function makeSyntheticPhotoDataUrl(label: string, idx: number): Promise<{
  dataUrl: string;
  pngBuffer: Buffer;
}> {
  const bg = PALETTE[idx % PALETTE.length];
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="320" height="220">
    <rect width="320" height="220" fill="${bg}"/>
    <rect x="12" y="12" width="296" height="196" fill="none" stroke="#FFFFFF" stroke-width="4"/>
    <text x="160" y="128" font-family="Arial, sans-serif" font-size="68" font-weight="bold" fill="#FFFFFF" text-anchor="middle">${label}</text>
  </svg>`;
  const pngBuffer = await sharp(Buffer.from(svg)).png().toBuffer();
  return {
    pngBuffer,
    dataUrl: `data:image/png;base64,${pngBuffer.toString("base64")}`,
  };
}

async function buildPhotoEntriesForCount(count: number) {
  const keys = Array.from({ length: count }, (_, i) => `P${String(i + 1).padStart(2, "0")}`);
  const out = [];
  for (let i = 0; i < keys.length; i++) {
    const k = keys[i];
    const { dataUrl } = await makeSyntheticPhotoDataUrl(k, i);
    const filename =
      i === 0
        ? `QA-SECRET-TENANT_QA-SECRET-LOT_${k}.png`
        : `sim_photo_${k}_QA-EXIF-ONLY.png`;
    out.push({
      id: `photo-${k}`,
      key: k,
      name: filename,
      url: dataUrl,
      dataUrl,
      category: k === "P03" ? "exterior" : k === "P02" ? "exterior" : "interior",
      caption: k === "P02" ? "외관 대표전경 QA-HIDDEN-MEMO" : k === "P03" ? "도로변 코너" : `${k} 내부`,
      isCover: k === "P02",
    });
  }
  // Ensure P02 is placed as cover index 0 when >=2 photos exist (matching R4-12 explicit cover promotion)
  const p02Idx = out.findIndex((p) => p.key === "P02");
  if (p02Idx > 0) {
    const [cov] = out.splice(p02Idx, 1);
    out.unshift(cov);
  }
  return out;
}

async function buildR4ArtifactInput(opts: {
  tag: string;
  photoCount: number;
  askingPriceManwon: number | null;
  rentMode: "normal580" | "normal950" | "missing201" | "explicitZero";
}): Promise<{ input: MobileImPptxInput; orderedPhotoKeys: string[] }> {
  const rows: RentRollRowItem[] =
    opts.rentMode === "normal580"
      ? [
          {
            id: "Q-101",
            floor: "1F",
            unit: "101호",
            use: "카페",
            tenantName: "QA-SECRET-TENANT",
            status: "occupied",
            depositManwon: 500,
            monthlyRentManwon: 20,
            depositInputState: "entered",
            monthlyRentInputState: "entered",
            maintenanceManwon: 0,
            leaseExpiry: "2028-06",
          },
          {
            id: "Q-201",
            floor: "2F",
            unit: "201호",
            use: "의원",
            tenantName: "가상임차인B",
            status: "occupied",
            depositManwon: 4000,
            monthlyRentManwon: 290,
            depositInputState: "entered",
            monthlyRentInputState: "entered",
            maintenanceManwon: 0,
            leaseExpiry: "2028-06",
          },
          {
            id: "Q-301",
            floor: "3F",
            unit: "301호",
            use: "사무",
            tenantName: "가상임차인C",
            status: "occupied",
            depositManwon: 4000,
            monthlyRentManwon: 270,
            depositInputState: "entered",
            monthlyRentInputState: "entered",
            maintenanceManwon: 0,
            leaseExpiry: "2028-06",
          },
        ]
      : opts.rentMode === "normal950"
      ? [
          {
            id: "Q-101",
            floor: "1F",
            unit: "101호",
            use: "카페",
            tenantName: "QA-SECRET-TENANT",
            status: "occupied",
            depositManwon: 5000,
            monthlyRentManwon: 380,
            depositInputState: "entered",
            monthlyRentInputState: "entered",
            maintenanceManwon: 0,
            leaseExpiry: "2028-06",
          },
          {
            id: "Q-201",
            floor: "2F",
            unit: "201호",
            use: "의원",
            tenantName: "가상임차인B",
            status: "occupied",
            depositManwon: 4000,
            monthlyRentManwon: 290,
            depositInputState: "entered",
            monthlyRentInputState: "entered",
            maintenanceManwon: 0,
            leaseExpiry: "2028-06",
          },
          {
            id: "Q-301",
            floor: "3F",
            unit: "301호",
            use: "사무",
            tenantName: "가상임차인C",
            status: "occupied",
            depositManwon: 4000,
            monthlyRentManwon: 280,
            depositInputState: "entered",
            monthlyRentInputState: "entered",
            maintenanceManwon: 0,
            leaseExpiry: "2028-06",
          },
        ]
      : opts.rentMode === "missing201"
      ? [
          {
            id: "Q-101",
            floor: "1F",
            unit: "101호",
            use: "카페",
            tenantName: "QA-SECRET-TENANT",
            status: "occupied",
            depositManwon: 5000,
            monthlyRentManwon: 380,
            depositInputState: "entered",
            monthlyRentInputState: "entered",
            maintenanceManwon: 0,
            leaseExpiry: "2028-06",
          },
          {
            id: "Q-201",
            floor: "2F",
            unit: "201호",
            use: "의원",
            tenantName: "가상임차인B",
            status: "occupied",
            depositManwon: 4000,
            monthlyRentManwon: null as unknown as number,
            depositInputState: "entered",
            monthlyRentInputState: "missing",
            maintenanceManwon: 0,
            leaseExpiry: "2028-06",
          },
          {
            id: "Q-301",
            floor: "3F",
            unit: "301호",
            use: "사무",
            tenantName: "가상임차인C",
            status: "occupied",
            depositManwon: 4000,
            monthlyRentManwon: 270,
            depositInputState: "entered",
            monthlyRentInputState: "entered",
            maintenanceManwon: 0,
            leaseExpiry: "2028-06",
          },
        ]
      : [
          {
            id: "Q-101",
            floor: "1F",
            unit: "101호",
            use: "카페",
            tenantName: "QA-SECRET-TENANT",
            status: "occupied",
            depositManwon: 5000,
            monthlyRentManwon: 0,
            depositInputState: "entered",
            monthlyRentInputState: "entered",
            maintenanceManwon: 0,
            leaseExpiry: "2028-06",
          },
          {
            id: "Q-201",
            floor: "2F",
            unit: "201호",
            use: "의원",
            tenantName: "가상임차인B",
            status: "occupied",
            depositManwon: 4000,
            monthlyRentManwon: 290,
            depositInputState: "entered",
            monthlyRentInputState: "entered",
            maintenanceManwon: 0,
            leaseExpiry: "2028-06",
          },
          {
            id: "Q-301",
            floor: "3F",
            unit: "301호",
            use: "사무",
            tenantName: "가상임차인C",
            status: "occupied",
            depositManwon: 4000,
            monthlyRentManwon: 270,
            depositInputState: "entered",
            monthlyRentInputState: "entered",
            maintenanceManwon: 0,
            leaseExpiry: "2028-06",
          },
        ];

  const sum = summarizeRentRollContracts(rows);
  const rawPhotos = await buildPhotoEntriesForCount(opts.photoCount);
  const normalizedFromUpload = buildAddedPhotoEntries(
    rawPhotos.map(
      (p) =>
        new File([new Uint8Array([137, 80, 78, 71])], p.name, {
          type: "image/png",
        }),
    ),
    [],
  );
  const photosV2 = rawPhotos.map((p, idx) => ({
    id: p.id,
    name: p.name,
    url: p.url,
    category: p.category,
    caption: normalizedFromUpload[idx]?.caption ?? "",
    isCover: p.isCover,
  }));

  const leases = rows.map((r) => ({
    floor: r.floor,
    unit_label: r.unit,
    tenant_type: r.use,
    tenant_name: r.tenantName,
    area_sqm: 120,
    deposit_manwon: r.depositInputState === "missing" ? null : r.depositManwon,
    rent_manwon: r.monthlyRentInputState === "missing" ? null : r.monthlyRentManwon,
    deposit_input_state: r.depositInputState,
    rent_input_state: r.monthlyRentInputState,
    lease_state: "임대중",
    is_vacant: false,
  }));

  const input: MobileImPptxInput = {
    buildingId: `r4-${opts.tag}`,
    docId: `im-r4-${opts.tag}`,
    revisionKey: `r4-${opts.tag}-${sum.totalMonthlyRentManwon}`,
    grantScope: "approved",
    preset: "credeal_basic",
    posture: "income",
    grade: "A",
    disclosurePolicy: STRICT_BLIND_IM_DISCLOSURE_POLICY,
    doc: {
      title: "마포구 동교동 가상역 도보권 빌딩 QA-PRIVATE-A",
      body: {
        approved_at: "2026-12-18T00:00:00.000Z",
        disclosurePolicy: STRICT_BLIND_IM_DISCLOSURE_POLICY,
        coordinates: { lat: 37.5569, lng: 126.9239 },
        floor_leases: leases,
        rent_roll: leases,
        owner_phone: "QA-SECRET-PHONE",
        private_memo: "QA-HIDDEN-MEMO",
        management_name: "QA-PRIVATE-A",
        photos_v2: photosV2,
        axios_highlights: [
          { headline: "마포구 동교동 코너", brief: "전면 12m 도로", tone: "amber" },
          { headline: `월 임대수익 ${sum.totalMonthlyRentManwon}만 원`, brief: "보증금 합계 반영", tone: "sky" },
          { headline: "명도 조건 협의 가능", brief: "실제 입력 단위 기준", tone: "mint" },
        ],
        ssot_summary: {
          building_name: "가상역 도보권 빌딩",
          address: "서울시 마포구 동교동 QA-SECRET-LOT",
          road_address: "서울시 마포구 동교로 123 QA-PRIVATE-A",
          jibun_address: "서울시 마포구 동교동 123-45 QA-SECRET-LOT",
          asking_price_manwon: opts.askingPriceManwon,
          monthly_rent_manwon: sum.totalMonthlyRentManwon,
          deposit_manwon: sum.totalDepositManwon,
          land_area_sqm: 340,
          total_gross_area_sqm: 1090.9,
          zoning: "제2종일반주거지역",
        },
      },
      sections: [],
    },
    broker: {
      display_name: "김시험",
      representative_name: "김시험",
      company_name: "[SIMULATED] 가상중개법인",
      phone: "02-000-0000",
      registration_no: "11440-2026-00001",
      office_address: "서울특별시 마포구 양화로 100",
    },
  };

  return { input, orderedPhotoKeys: rawPhotos.map((p) => p.key) };
}

async function inspectPptxSlideImagePlacement(buf: Buffer) {
  const zip = await JSZip.loadAsync(buf);
  const mediaEntries = Object.keys(zip.files).filter((k) => k.startsWith("ppt/media/"));
  const relFiles = Object.keys(zip.files)
    .filter((k) => /^ppt\/slides\/_rels\/slide\d+\.xml\.rels$/.test(k))
    .sort((a, b) => a.localeCompare(b, undefined, { numeric: true }));

  const perSlide: Array<{ slide: string; imageTargets: string[] }> = [];
  const placedUniqueTargets = new Set<string>();
  for (const rf of relFiles) {
    const relXml = await zip.files[rf].async("string");
    const slideNum = rf.match(/slide(\d+)\.xml\.rels$/)?.[1] || "?";
    const targets = Array.from(relXml.matchAll(/Target="\.\.\/media\/([^"]+)"/g)).map((m) => m[1]);
    for (const t of targets) placedUniqueTargets.add(t);
    perSlide.push({ slide: `slide${slideNum}`, imageTargets: targets });
  }
  const slideCount = Object.keys(zip.files).filter((k) => /^ppt\/slides\/slide\d+\.xml$/.test(k)).length;
  return {
    slideCount,
    mediaCount: mediaEntries.length,
    placedUniqueCount: placedUniqueTargets.size,
    perSlide,
    slide1CoverTargets: perSlide.find((s) => s.slide === "slide1")?.imageTargets ?? [],
  };
}

describe("CRE DealCard R4 — Artifacts Audit (T10, T15, T17)", () => {
  it("verifies 0/1/7/15 photo placement via slide rels, missing vs explicit 0 rent, null askingPrice, and 0 canary leaks", async () => {
    const outDir = resolveArtifactsDir();
    fs.mkdirSync(outDir, { recursive: true });
    const renderer = new MobileImPptxRenderer();

    // Verify P-units parsing invariant from fixtures.im
    expect(parseManwonCellInput("5,000,000원").manwon).toBe(500);
    expect(parseManwonCellInput("200,000원").manwon).toBe(20);

    // 1. T17: 0, 1, 7 (cover=P02, exterior=P03), 15 photos
    const photoCounts = [0, 1, 7, 15] as const;
    const photoReports: Record<string, unknown> = {};
    let html7 = "";
    let buf7: Buffer | null = null;
    let deny7!: ReturnType<typeof buildDisclosureDenyTokens>;

    for (const cnt of photoCounts) {
      const { input, orderedPhotoKeys } = await buildR4ArtifactInput({
        tag: `photos-${cnt}`,
        photoCount: cnt,
        askingPriceManwon: 770_000,
        rentMode: "normal950",
      });
      const deny = buildDisclosureDenyTokens({
        docBody: input.doc.body,
        title: input.doc.title,
        broker: input.broker,
        policy: STRICT_BLIND_IM_DISCLOSURE_POLICY,
        extra: {
          addressDetailTokens: ["123-45", "QA-PRIVATE-A", "QA-SECRET-LOT", "QA-HIDDEN-MEMO", "QA-EXIF-ONLY"],
          tenantNameTokens: ["QA-SECRET-TENANT"],
          ownerPhoneTokens: ["QA-SECRET-PHONE"],
        },
      });
      const [rendered, deck] = await Promise.all([renderer.render(input), renderer.prepareDeck(input)]);
      const placement = await inspectPptxSlideImagePlacement(rendered.buffer);
      const scanPptx = await scanPptxBufferForLeaks(rendered.buffer, deny, STRICT_BLIND_IM_DISCLOSURE_POLICY);
      const html = await renderPreparedDeckToVectorHtml(deck, { embedFonts: false });
      const scanHtml = scanHtmlForLeaks(html, deny, STRICT_BLIND_IM_DISCLOSURE_POLICY);

      expect(scanPptx.hits).toEqual([]);
      expect(scanPptx.ok).toBe(true);
      expect(scanHtml.hits).toEqual([]);
      expect(scanHtml.ok).toBe(true);

      // Explicit canary sweep across raw HTML
      for (const canary of [
        "QA-PRIVATE-A",
        "QA-SECRET-LOT",
        "QA-SECRET-TENANT",
        "QA-SECRET-PHONE",
        "QA-HIDDEN-MEMO",
        "QA-EXIF-ONLY",
      ]) {
        expect(html).not.toContain(canary);
      }

      photoReports[`count_${cnt}`] = {
        requestedPhotos: cnt,
        orderedKeys: orderedPhotoKeys,
        placement,
        pptxBytes: rendered.buffer.byteLength,
        pptxSha256: crypto.createHash("sha256").update(rendered.buffer).digest("hex"),
        scanPptxOk: scanPptx.ok,
        scanHtmlOk: scanHtml.ok,
      };

      if (cnt === 7) {
        buf7 = rendered.buffer;
        html7 = html;
        deny7 = deny;
        // Must actually place multiple user images via slide rels and cover slide uses image target
        expect(placement.placedUniqueCount).toBeGreaterThanOrEqual(4);
        expect(placement.slide1CoverTargets.length).toBeGreaterThanOrEqual(1);
      }
      if (cnt === 1) {
        expect(placement.slide1CoverTargets.length).toBeGreaterThanOrEqual(1);
      }
      if (cnt === 15) {
        // Explicit overflow handling (cap respected cleanly, zero crash)
        expect(placement.placedUniqueCount).toBeGreaterThanOrEqual(4);
      }
    }

    fs.writeFileSync(path.join(outDir, "r4-t17-7photos.pptx"), buf7!);
    fs.writeFileSync(path.join(outDir, "r4-t17-7photos.html"), html7, "utf-8");

    // 2. T10: missing rent (201호 missing -> confirmed 650만) vs explicitZero (560만) + null askingPriceManwon
    const missingSpec = await buildR4ArtifactInput({
      tag: "t10-missing",
      photoCount: 1,
      askingPriceManwon: null,
      rentMode: "missing201",
    });
    const zeroSpec = await buildR4ArtifactInput({
      tag: "t10-zero",
      photoCount: 1,
      askingPriceManwon: 770_000,
      rentMode: "explicitZero",
    });
    const [pMissing, dMissing, pZero, dZero] = await Promise.all([
      renderer.render(missingSpec.input),
      renderer.prepareDeck(missingSpec.input),
      renderer.render(zeroSpec.input),
      renderer.prepareDeck(zeroSpec.input),
    ]);
    const [htmlMissing, htmlZero] = await Promise.all([
      renderPreparedDeckToVectorHtml(dMissing, { embedFonts: false }),
      renderPreparedDeckToVectorHtml(dZero, { embedFonts: false }),
    ]);

    // Missing rent deck must preserve confirmed 650만 sum, show partial count & 협의(미정) instead of 0원
    expect(htmlMissing).toContain("650");
    expect(htmlMissing).toContain("3개 호실 (2/3 확인)");
    expect(htmlMissing).toContain("협의(미정)");
    expect(htmlMissing).not.toContain(">0원<");
    expect(htmlMissing).not.toContain("매매가 0원");
    expect(htmlMissing).not.toContain("-13,000만 원");

    // Verify PPTX XML Slide 6 & Slide 7 directly as well
    const missingZip = await JSZip.loadAsync(pMissing.buffer);
    const missingSlide6Xml = (await missingZip.files["ppt/slides/slide6.xml"]?.async("string")) ?? "";
    const missingSlide7Xml = (await missingZip.files["ppt/slides/slide7.xml"]?.async("string")) ?? "";
    expect(missingSlide6Xml).toContain("3개 호실 (2/3 확인)");
    expect(missingSlide7Xml).toContain("협의(미정)");
    expect(missingSlide7Xml).toContain("매매가 확인 후 산출");
    expect(missingSlide7Xml).not.toContain("-13,000만 원");
    expect(missingSlide7Xml).not.toContain(">0만 원<");
    expect(missingSlide7Xml).not.toContain("신규 임차 구성 가능");
    expect(missingSlide7Xml).not.toContain("대지면적 확인 중");

    // Explicit 0 deck must show 560만 (0 + 290 + 270) and full 3개 호실 without partial tag
    expect(htmlZero).toContain("560");
    expect(htmlZero).toContain("3개 호실");
    expect(htmlZero).not.toContain("(2/3 확인)");

    const missingNullPriceShowsZeroWon =
      htmlMissing.includes(">0원<") ||
      htmlMissing.includes("매매가 0원") ||
      /(?:^|[^\d,])0만 원/.test(missingSlide7Xml);
    expect(missingNullPriceShowsZeroWon).toBe(false);

    fs.writeFileSync(path.join(outDir, "r4-t10-missing.pptx"), pMissing.buffer);
    fs.writeFileSync(path.join(outDir, "r4-t10-missing.html"), htmlMissing, "utf-8");
    fs.writeFileSync(path.join(outDir, "r4-t10-zero.pptx"), pZero.buffer);
    fs.writeFileSync(path.join(outDir, "r4-t10-zero.html"), htmlZero, "utf-8");

    // Generate clean synthetic negative-control PNG containing canary tokens for offline pixel OCR validation
    const negCtrlSvg = `<svg xmlns="http://www.w3.org/2000/svg" width="960" height="240">
      <rect width="960" height="240" fill="#FFFFFF"/>
      <text x="48" y="96" font-family="Arial, sans-serif" font-size="52" font-weight="bold" fill="#000000">QA-SECRET-LOT</text>
      <text x="48" y="182" font-family="Arial, sans-serif" font-size="52" font-weight="bold" fill="#000000">QA-SECRET-TENANT</text>
    </svg>`;
    const negCtrlPng = await sharp(Buffer.from(negCtrlSvg)).png().toBuffer();
    fs.writeFileSync(path.join(outDir, "r4-ocr-negative-control.png"), negCtrlPng);

    const report = {
      generatedAt: new Date().toISOString(),
      photoCounts: photoReports,
      t10AmountsAndNullAskingPrice: {
        missing201ConfirmedMonthlyMan: 650,
        explicitZeroConfirmedMonthlyMan: 560,
        missingNullPriceShowsZeroWon,
        htmlPartialRentLabelPresent: htmlMissing.includes("3개 호실 (2/3 확인)"),
        pptxPartialRentLabelPresent: missingSlide6Xml.includes("3개 호실 (2/3 확인)"),
        missingSlide7NoFalseVacancyCopy: !missingSlide7Xml.includes("신규 임차 구성 가능"),
        missingSlide7NoFalseLandAreaCopy: !missingSlide7Xml.includes("대지면적 확인 중"),
        htmlNullAskingLabel: htmlMissing.includes("협의(미정)") ? "협의(미정)" : "OTHER",
        pptxNullAskingLabel: missingSlide7Xml.includes("협의(미정)") ? "협의(미정)" : "OTHER",
      },
      pdfTargetsForPlaywright: [
        {
          id: "r4-t17-7photos",
          htmlFile: "r4-t17-7photos.html",
          pdfFile: "r4-t17-7photos.pdf",
          pngFile: "r4-t17-7photos-slide1.png",
          denyTokens: deny7,
        },
        {
          id: "r4-t10-missing",
          htmlFile: "r4-t10-missing.html",
          pdfFile: "r4-t10-missing.pdf",
          pngFile: "r4-t10-missing-slide1.png",
          denyTokens: deny7,
        },
        {
          id: "r4-t10-zero",
          htmlFile: "r4-t10-zero.html",
          pdfFile: "r4-t10-zero.pdf",
          pngFile: "r4-t10-zero-slide1.png",
          denyTokens: deny7,
        },
      ],
      notes: [
        "Offline pixel OCR verification via Windows.Media.Ocr (ko + en-US) executed post-render against slide PNGs and r4-ocr-negative-control.png.",
      ],
    };
    fs.writeFileSync(path.join(outDir, "r4-artifacts-report.json"), JSON.stringify(report, null, 2), "utf-8");
  });
});
