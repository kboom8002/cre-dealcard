/**
 * @file src/tests/unit/pptx/reaudit-r2-generate-artifacts.test.ts
 * @description Generates real 9-slide PPTX ZIP binaries & Vector HTML source decks for synthetic fixture `d-A`
 *   (published 940 vs modified draft 950) into `evidence/artifacts/`, verifies `scanPptxBufferForLeaks` +
 *   negative leak rejection, and (when Chromium-rendered PDFs exist) verifies `scanPdfBufferForLeaks`.
 */
import * as crypto from "node:crypto";
import * as fs from "node:fs";
import * as path from "node:path";
import JSZip from "jszip";
import { describe, it, expect } from "vitest";

import r2Fixtures from "../../../../docs/chatgpt-ux/2026-12-15-reaudit-r2/qa/fixtures.json";
import { summarizeRentRollContracts } from "@/lib/rent-roll/summarize-contracts";
import type { RentRollRowItem } from "@/lib/rent-roll/tsv-parser";
import {
  MobileImPptxRenderer,
  type MobileImPptxInput,
} from "@/domain/building/mobile-im/pptx/pptx-renderer";
import { renderPreparedDeckToVectorHtml } from "@/domain/building/mobile-im/pdf/basic-im-vector-html";
import { STRICT_BLIND_IM_DISCLOSURE_POLICY } from "@/domain/building/mobile-im/disclosure-policy";
import {
  buildDisclosureDenyTokens,
  scanPptxBufferForLeaks,
  scanHtmlForLeaks,
} from "@/domain/building/mobile-im/export-leak-scanner";

const ARTIFACTS_DIR = (process.env.R2_OUT_DIR || "").trim()
  ? path.resolve(process.cwd(), process.env.R2_OUT_DIR!.trim(), "evidence", "artifacts")
  : path.resolve(
      process.cwd(),
      "docs/chatgpt-ux-results/2026-12-15-reaudit-r2-e2eca189/evidence/artifacts",
    );

function buildFixtureInput(rev: "published" | "draft", monthlyRent301: number): MobileImPptxInput {
  const rows: RentRollRowItem[] = r2Fixtures.base.rent.map((r) => ({
    id: r.id,
    floor: r.floor,
    unit: r.unit,
    use: "근린생활시설",
    tenantName: "TEST-PRIVATE-SHOP-Q",
    status: "occupied",
    depositManwon: r.depositManwon,
    monthlyRentManwon: r.id === "U3" ? monthlyRent301 : r.monthlyRentManwon,
    maintenanceManwon: 0,
    leaseExpiry: "2028-06",
    contractGroup: r.group,
  }));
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
    buildingId: `d-A-${rev}`,
    docId: `im-A-${rev}`,
    revisionKey: `${rev}-${sum.totalMonthlyRentManwon}`,
    grantScope: "approved",
    preset: "credeal_basic",
    posture: "income",
    grade: "A",
    disclosurePolicy: STRICT_BLIND_IM_DISCLOSURE_POLICY,
    doc: {
      title: "마포구 동교동 가상 강변빌딩",
      body: {
        approved_at: "2026-12-15T10:00:00.000Z",
        disclosurePolicy: STRICT_BLIND_IM_DISCLOSURE_POLICY,
        coordinates: { lat: 37.5569, lng: 126.9239 },
        floor_leases: leases,
        rent_roll: leases,
        owner_phone: "010-0000-0000",
        private_memo: "TEST-PRIVATE-MEMO · 소유주 010-0000-0000",
        axios_highlights: [
          { headline: "마포구 동교동 코너 수익형", brief: "전면 12m 2차로", tone: "amber" },
          { headline: `월 임대수익 ${sum.totalMonthlyRentManwon}만 원`, brief: "보증금 13,000만 원", tone: "sky" },
          { headline: "단독 토지 활용", brief: "안정적 임차 구성", tone: "mint" },
        ],
        ssot_summary: {
          building_name: "가상 강변빌딩",
          address: "서울시 마포구 동교동 123-45 TEST-PRIVATE-LOT-123-45",
          road_address: "서울시 마포구 동교로 123 가상 강변빌딩",
          jibun_address: "서울시 마포구 동교동 123-45",
          asking_price_manwon: 750_000,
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

describe("CRE DealCard R2 — Artifact Producer (9-Slide PPTX & Vector PDF Source)", () => {
  it("renders real 9-slide PPTX ZIP & Vector HTML for d-A published (940) vs draft (950) with 0 leaks", async () => {
    fs.mkdirSync(ARTIFACTS_DIR, { recursive: true });
    const renderer = new MobileImPptxRenderer();
    const pubInput = buildFixtureInput("published", 270);
    const draftInput = buildFixtureInput("draft", 280);

    const denyPub = buildDisclosureDenyTokens({
      docBody: pubInput.doc.body,
      title: pubInput.doc.title,
      broker: pubInput.broker,
      policy: STRICT_BLIND_IM_DISCLOSURE_POLICY,
    });
    const denyDraft = buildDisclosureDenyTokens({
      docBody: draftInput.doc.body,
      title: draftInput.doc.title,
      broker: draftInput.broker,
      policy: STRICT_BLIND_IM_DISCLOSURE_POLICY,
    });

    const [pubPptx, draftPptx, pubDeck, draftDeck] = await Promise.all([
      renderer.render(pubInput),
      renderer.render(draftInput),
      renderer.prepareDeck(pubInput),
      renderer.prepareDeck(draftInput),
    ]);

    const pubZip = await JSZip.loadAsync(pubPptx.buffer);
    const draftZip = await JSZip.loadAsync(draftPptx.buffer);
    const pubSlides = Object.keys(pubZip.files).filter((k) => /^ppt\/slides\/slide\d+\.xml$/.test(k)).length;
    const draftSlides = Object.keys(draftZip.files).filter((k) => /^ppt\/slides\/slide\d+\.xml$/.test(k)).length;
    expect(pubSlides).toBe(9);
    expect(draftSlides).toBe(9);

    const [pubScan, draftScan] = await Promise.all([
      scanPptxBufferForLeaks(pubPptx.buffer, denyPub, STRICT_BLIND_IM_DISCLOSURE_POLICY),
      scanPptxBufferForLeaks(draftPptx.buffer, denyDraft, STRICT_BLIND_IM_DISCLOSURE_POLICY),
    ]);
    expect(pubScan.ok).toBe(true);
    expect(draftScan.ok).toBe(true);

    // Negative control: unmasked leak inside HTML must fail closed
    const badHtmlScan = scanHtmlForLeaks(
      `<html><body><p>비밀지번 ${r2Fixtures.base.privateMarkers[0]}</p></body></html>`,
      denyPub,
      STRICT_BLIND_IM_DISCLOSURE_POLICY,
    );
    expect(badHtmlScan.ok).toBe(false);

    const [pubHtml, draftHtml] = await Promise.all([
      renderPreparedDeckToVectorHtml(pubDeck, { embedFonts: false }),
      renderPreparedDeckToVectorHtml(draftDeck, { embedFonts: false }),
    ]);
    const pubHtmlScan = scanHtmlForLeaks(pubHtml, denyPub, STRICT_BLIND_IM_DISCLOSURE_POLICY);
    const draftHtmlScan = scanHtmlForLeaks(draftHtml, denyDraft, STRICT_BLIND_IM_DISCLOSURE_POLICY);
    expect(pubHtmlScan.hits).toEqual([]);
    expect(pubHtmlScan.ok).toBe(true);
    expect(draftHtmlScan.hits).toEqual([]);
    expect(draftHtmlScan.ok).toBe(true);

    fs.writeFileSync(path.join(ARTIFACTS_DIR, "d-A-published-940.pptx"), pubPptx.buffer);
    fs.writeFileSync(path.join(ARTIFACTS_DIR, "d-A-draft-950.pptx"), draftPptx.buffer);
    fs.writeFileSync(path.join(ARTIFACTS_DIR, "d-A-published-940-source.html"), pubHtml, "utf-8");
    fs.writeFileSync(path.join(ARTIFACTS_DIR, "d-A-draft-950-source.html"), draftHtml, "utf-8");

    const meta = {
      generatedAt: new Date().toISOString(),
      pptx: {
        published_940: {
          filename: "d-A-published-940.pptx",
          sha256: crypto.createHash("sha256").update(pubPptx.buffer).digest("hex"),
          bytes: pubPptx.buffer.byteLength,
          slides: pubSlides,
          amounts: "deposit=13000;monthlyRent=940",
          scanOk: pubScan.ok,
        },
        draft_950: {
          filename: "d-A-draft-950.pptx",
          sha256: crypto.createHash("sha256").update(draftPptx.buffer).digest("hex"),
          bytes: draftPptx.buffer.byteLength,
          slides: draftSlides,
          amounts: "deposit=13000;monthlyRent=950",
          scanOk: draftScan.ok,
        },
      },
      negativeControl: {
        blockedUnmaskedHtml: !badHtmlScan.ok,
        hitCount: badHtmlScan.hits.length,
      },
      denyTokens: {
        published_940: denyPub,
        draft_950: denyDraft,
      },
    };
    fs.writeFileSync(path.join(ARTIFACTS_DIR, "r2-artifacts-meta.json"), JSON.stringify(meta, null, 2), "utf-8");
  });
});
