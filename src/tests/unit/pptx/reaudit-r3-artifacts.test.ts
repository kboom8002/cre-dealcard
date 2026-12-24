/**
 * @file src/tests/unit/pptx/reaudit-r3-artifacts.test.ts
 * @description CRE DealCard R3 A08/A22 artifact producer & leak audit:
 *   - Generates 9-slide PPTX & Vector HTML for R3 synthetic fixtures:
 *     1) `d-A-r3-580` (`200,000원` -> `20만` + `290` + `270` = `580만`)
 *     2) `d-A-r3-950` (`380\n\n280` pasted onto `380/290/270` -> `380 + 290 + 280 = 950만`)
 *   - Tests raw photo filename (`가상동 123-45 가상상호 전경.jpg`) uploaded via `buildAddedPhotoEntries`
 *     confirming ZERO filename/private marker leaks into customer captions, PPTX XML/ZIP, or Vector HTML.
 */
import * as crypto from "node:crypto";
import * as fs from "node:fs";
import * as path from "node:path";
import JSZip from "jszip";
import { describe, it, expect } from "vitest";

import { summarizeRentRollContracts } from "@/lib/rent-roll/summarize-contracts";
import { parseManwonCellInput, type RentRollRowItem } from "@/lib/rent-roll/tsv-parser";
import { buildAddedPhotoEntries } from "@/app/(broker)/broker/w/im/_components/im-workspace-types";
import { MobileImPptxRenderer, type MobileImPptxInput } from "@/domain/building/mobile-im/pptx/pptx-renderer";
import { renderPreparedDeckToVectorHtml } from "@/domain/building/mobile-im/pdf/basic-im-vector-html";
import { STRICT_BLIND_IM_DISCLOSURE_POLICY } from "@/domain/building/mobile-im/disclosure-policy";
import {
  buildDisclosureDenyTokens,
  scanHtmlForLeaks,
  scanPptxBufferForLeaks,
} from "@/domain/building/mobile-im/export-leak-scanner";

function resolveArtifactsDir(): string {
  const ptr = "C:\\Users\\User\\.gemini\\antigravity\\brain\\4c901784-f7a9-47bd-aebc-c559a73e7507\\scratch\\r3_out_dir.txt";
  const rel = fs.existsSync(ptr) ? fs.readFileSync(ptr, "utf-8").trim() : "docs/chatgpt-ux-results/R3-latest";
  return path.resolve(process.cwd(), rel, "evidence", "artifacts");
}

function buildR3PptxInput(tag: "580" | "950", unit1RentRaw: string, unit3RentManwon: number, unit1DepRaw: string): MobileImPptxInput {
  const pDep = parseManwonCellInput(unit1DepRaw);
  const pRent1 = parseManwonCellInput(unit1RentRaw);
  expect(pDep.inputState).toBe("entered");
  expect(pRent1.inputState).toBe("entered");

  const rows: RentRollRowItem[] = [
    {
      id: "U1",
      floor: "1F",
      unit: "101호",
      use: "근린생활시설",
      tenantName: "TEST-PRIVATE-SHOP-Q",
      status: "occupied",
      depositManwon: pDep.manwon,
      monthlyRentManwon: pRent1.manwon,
      depositInputState: pDep.inputState,
      monthlyRentInputState: pRent1.inputState,
      maintenanceManwon: 0,
      leaseExpiry: "2028-06",
    },
    {
      id: "U2",
      floor: "2F",
      unit: "201호",
      use: "사무",
      tenantName: "TEST-PRIVATE-OFFICE-B",
      status: "occupied",
      depositManwon: 4000,
      monthlyRentManwon: 290,
      depositInputState: "entered",
      monthlyRentInputState: "entered",
      maintenanceManwon: 0,
      leaseExpiry: "2028-06",
    },
    {
      id: "U3",
      floor: "3F",
      unit: "301호",
      use: "사무",
      tenantName: "TEST-PRIVATE-OFFICE-C",
      status: "occupied",
      depositManwon: 4000,
      monthlyRentManwon: unit3RentManwon,
      depositInputState: "entered",
      monthlyRentInputState: "entered",
      maintenanceManwon: 0,
      leaseExpiry: "2028-06",
    },
  ];

  // A08: Raw filename with lot & tenant name must never leak into customer caption
  const addedPhotos = buildAddedPhotoEntries(
    [
      new File([new Uint8Array([137, 80, 78, 71])], "가상동 123-45 가상상호 전경.jpg", {
        type: "image/png",
      }),
    ],
    [],
  ).map((p) => ({
    ...p,
    url: "https://example.invalid/mock-photo-1.png",
  }));
  expect(addedPhotos[0].caption).toBe("");

  const sum = summarizeRentRollContracts(rows);
  const leases = rows.map((r) => ({
    floor: r.floor,
    unit_label: r.unit,
    tenant_type: r.use,
    tenant_name: r.tenantName,
    area_sqm: 120,
    deposit_manwon: r.depositManwon,
    rent_manwon: r.monthlyRentManwon,
    lease_state: "임대중",
    is_vacant: false,
  }));

  return {
    buildingId: `d-A-r3-${tag}`,
    docId: `im-A-r3-${tag}`,
    revisionKey: `r3-${tag}-${sum.totalMonthlyRentManwon}`,
    grantScope: "approved",
    preset: "credeal_basic",
    posture: "income",
    grade: "A",
    disclosurePolicy: STRICT_BLIND_IM_DISCLOSURE_POLICY,
    doc: {
      title: "마포구 동교동 가상 강변빌딩",
      body: {
        approved_at: "2026-12-17T08:00:00.000Z",
        disclosurePolicy: STRICT_BLIND_IM_DISCLOSURE_POLICY,
        coordinates: { lat: 37.5569, lng: 126.9239 },
        floor_leases: leases,
        rent_roll: leases,
        owner_phone: "010-0000-0000",
        private_memo: "TEST-PRIVATE-MEMO · 가상상호 010-0000-0000",
        photos_v2: addedPhotos.map((p) => ({
          id: p.id,
          name: p.name,
          url: p.url,
          category: p.category,
          caption: p.caption,
        })),
        axios_highlights: [
          { headline: "마포구 동교동 코너 수익형", brief: "전면 12m 2차로", tone: "amber" },
          { headline: `월 임대수익 ${sum.totalMonthlyRentManwon}만 원`, brief: "보증금 합계 반영", tone: "sky" },
          { headline: "투명한 임대 현황", brief: "실제 입력 단위 검산", tone: "mint" },
        ],
        ssot_summary: {
          building_name: "가상 강변빌딩",
          address: "서울시 마포구 동교동 123-45 TEST-PRIVATE-LOT-123-45",
          road_address: "서울시 마포구 동교로 123 가상 강변빌딩",
          jibun_address: "서울시 마포구 동교동 123-45",
          asking_price_manwon: 770_000,
          monthly_rent_manwon: sum.totalMonthlyRentManwon,
          deposit_manwon: sum.totalDepositManwon,
          land_area_sqm: 340,
          total_gross_area_sqm: 1088.6,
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
}

describe("CRE DealCard R3 — A08 & A22 PPTX/Vector HTML Artifact Audit", () => {
  it("generates 580 and 950 9-slide PPTX & Vector HTML with 0 leaked photo filenames or private markers", async () => {
    const outDir = resolveArtifactsDir();
    fs.mkdirSync(outDir, { recursive: true });

    const in580 = buildR3PptxInput("580", "200,000원", 270, "5,000,000원");
    const in950 = buildR3PptxInput("950", "380", 280, "50,000,000원");

    const deny580 = buildDisclosureDenyTokens({
      docBody: in580.doc.body,
      title: in580.doc.title,
      broker: in580.broker,
      policy: STRICT_BLIND_IM_DISCLOSURE_POLICY,
      extra: {
        addressDetailTokens: ["123-45", "가상동 123-45"],
        tenantNameTokens: ["가상상호"],
      },
    });
    const deny950 = buildDisclosureDenyTokens({
      docBody: in950.doc.body,
      title: in950.doc.title,
      broker: in950.broker,
      policy: STRICT_BLIND_IM_DISCLOSURE_POLICY,
      extra: {
        addressDetailTokens: ["123-45", "가상동 123-45"],
        tenantNameTokens: ["가상상호"],
      },
    });

    const renderer = new MobileImPptxRenderer();
    const [p580, p950, d580, d950] = await Promise.all([
      renderer.render(in580),
      renderer.render(in950),
      renderer.prepareDeck(in580),
      renderer.prepareDeck(in950),
    ]);

    const [z580, z950] = await Promise.all([JSZip.loadAsync(p580.buffer), JSZip.loadAsync(p950.buffer)]);
    const slides580 = Object.keys(z580.files).filter((k) => /^ppt\/slides\/slide\d+\.xml$/.test(k)).length;
    const slides950 = Object.keys(z950.files).filter((k) => /^ppt\/slides\/slide\d+\.xml$/.test(k)).length;
    expect(slides580).toBe(9);
    expect(slides950).toBe(9);

    const [scanP580, scanP950] = await Promise.all([
      scanPptxBufferForLeaks(p580.buffer, deny580, STRICT_BLIND_IM_DISCLOSURE_POLICY),
      scanPptxBufferForLeaks(p950.buffer, deny950, STRICT_BLIND_IM_DISCLOSURE_POLICY),
    ]);
    expect(scanP580.ok).toBe(true);
    expect(scanP580.hits).toEqual([]);
    expect(scanP950.ok).toBe(true);
    expect(scanP950.hits).toEqual([]);

    const [html580, html950] = await Promise.all([
      renderPreparedDeckToVectorHtml(d580, { embedFonts: false }),
      renderPreparedDeckToVectorHtml(d950, { embedFonts: false }),
    ]);
    const scanH580 = scanHtmlForLeaks(html580, deny580, STRICT_BLIND_IM_DISCLOSURE_POLICY);
    const scanH950 = scanHtmlForLeaks(html950, deny950, STRICT_BLIND_IM_DISCLOSURE_POLICY);
    expect(scanH580.ok).toBe(true);
    expect(scanH580.hits).toEqual([]);
    expect(scanH950.ok).toBe(true);
    expect(scanH950.hits).toEqual([]);
    expect(html580).not.toContain("가상상호");
    expect(html950).not.toContain("가상상호");
    expect(html580).toContain("580");
    expect(html950).toContain("950");

    fs.writeFileSync(path.join(outDir, "r3-dA-580.pptx"), p580.buffer);
    fs.writeFileSync(path.join(outDir, "r3-dA-950.pptx"), p950.buffer);
    fs.writeFileSync(path.join(outDir, "r3-dA-580-source.html"), html580, "utf-8");
    fs.writeFileSync(path.join(outDir, "r3-dA-950-source.html"), html950, "utf-8");

    const meta = {
      generatedAt: new Date().toISOString(),
      pptx: {
        r3_580: {
          filename: "r3-dA-580.pptx",
          sha256: crypto.createHash("sha256").update(p580.buffer).digest("hex"),
          bytes: p580.buffer.byteLength,
          slides: slides580,
          amounts: "deposit=8500;monthlyRent=580",
          scanOk: scanP580.ok,
          hits: scanP580.hits,
        },
        r3_950: {
          filename: "r3-dA-950.pptx",
          sha256: crypto.createHash("sha256").update(p950.buffer).digest("hex"),
          bytes: p950.buffer.byteLength,
          slides: slides950,
          amounts: "deposit=13000;monthlyRent=950",
          scanOk: scanP950.ok,
          hits: scanP950.hits,
        },
      },
      denyTokens: {
        r3_580: deny580,
        r3_950: deny950,
      },
    };
    fs.writeFileSync(path.join(outDir, "r3-artifacts-meta.json"), JSON.stringify(meta, null, 2), "utf-8");
  });
});
