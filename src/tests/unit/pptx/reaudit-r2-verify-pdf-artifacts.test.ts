/**
 * @file src/tests/unit/pptx/reaudit-r2-verify-pdf-artifacts.test.ts
 * @description Verifies Headless Chromium `%PDF-` binaries (`d-A-published-940.pdf`, `d-A-draft-950.pdf`)
 *   against `scanPdfBufferForLeaks`, confirms distinct SHA-256 digests (`940` vs `950`),
 *   and updates `evidence/artifacts/r2-artifacts-report.json`.
 */
import * as crypto from "node:crypto";
import * as fs from "node:fs";
import * as path from "node:path";
import { describe, it, expect } from "vitest";

import { STRICT_BLIND_IM_DISCLOSURE_POLICY } from "@/domain/building/mobile-im/disclosure-policy";
import {
  scanPdfBufferForLeaks,
  type DisclosureDenyTokens,
} from "@/domain/building/mobile-im/export-leak-scanner";

const ARTIFACTS_DIR = (process.env.R2_OUT_DIR || "").trim()
  ? path.resolve(process.cwd(), process.env.R2_OUT_DIR!.trim(), "evidence", "artifacts")
  : path.resolve(
      process.cwd(),
      "docs/chatgpt-ux-results/2026-12-15-reaudit-r2-e2eca189/evidence/artifacts",
    );

describe("CRE DealCard R2 — Real Chromium PDF Binary Leak Audit", () => {
  it("scans d-A-published-940.pdf and d-A-draft-950.pdf with scanPdfBufferForLeaks (0 leaks, distinct SHA-256)", async () => {
    const metaPath = path.join(ARTIFACTS_DIR, "r2-artifacts-meta.json");
    const reportPath = path.join(ARTIFACTS_DIR, "r2-artifacts-report.json");
    expect(fs.existsSync(metaPath)).toBe(true);
    expect(fs.existsSync(reportPath)).toBe(true);

    const meta = JSON.parse(fs.readFileSync(metaPath, "utf-8")) as {
      denyTokens: {
        published_940: DisclosureDenyTokens;
        draft_950: DisclosureDenyTokens;
      };
    };
    const report = JSON.parse(fs.readFileSync(reportPath, "utf-8"));

    const pubPdfPath = path.join(ARTIFACTS_DIR, "d-A-published-940.pdf");
    const draftPdfPath = path.join(ARTIFACTS_DIR, "d-A-draft-950.pdf");
    expect(fs.existsSync(pubPdfPath)).toBe(true);
    expect(fs.existsSync(draftPdfPath)).toBe(true);

    const pubBuf = fs.readFileSync(pubPdfPath);
    const draftBuf = fs.readFileSync(draftPdfPath);

    expect(pubBuf.subarray(0, 5).toString("ascii")).toBe("%PDF-");
    expect(draftBuf.subarray(0, 5).toString("ascii")).toBe("%PDF-");

    const pubSha = crypto.createHash("sha256").update(pubBuf).digest("hex");
    const draftSha = crypto.createHash("sha256").update(draftBuf).digest("hex");
    expect(pubSha).not.toBe(draftSha);

    const [pubScan, draftScan] = await Promise.all([
      scanPdfBufferForLeaks(pubBuf, meta.denyTokens.published_940, STRICT_BLIND_IM_DISCLOSURE_POLICY),
      scanPdfBufferForLeaks(draftBuf, meta.denyTokens.draft_950, STRICT_BLIND_IM_DISCLOSURE_POLICY),
    ]);

    expect(pubScan.ok).toBe(true);
    expect(pubScan.hits).toEqual([]);
    expect(draftScan.ok).toBe(true);
    expect(draftScan.hits).toEqual([]);

    // Ensure report matches actual SHA-256 and records clean PDF scan results
    report.pdf = report.pdf || {};
    report.pdf.published_940 = {
      ...(report.pdf.published_940 || {}),
      filename: "d-A-published-940.pdf",
      sha256: pubSha,
      bytes: pubBuf.byteLength,
      scanOk: pubScan.ok,
      foundMarkers: pubScan.hits,
    };
    report.pdf.draft_950 = {
      ...(report.pdf.draft_950 || {}),
      filename: "d-A-draft-950.pdf",
      sha256: draftSha,
      bytes: draftBuf.byteLength,
      scanOk: draftScan.ok,
      foundMarkers: draftScan.hits,
    };
    report.pdfVerifiedAt = new Date().toISOString();
    fs.writeFileSync(reportPath, JSON.stringify(report, null, 2), "utf-8");
  });
});
