/**
 * @file src/tests/unit/pptx/reaudit-r3-verify-pdf-artifacts.test.ts
 * @description Scans Chromium-rendered `r3-dA-580.pdf` and `r3-dA-950.pdf` via `scanPdfBufferForLeaks`
 *   to confirm ZERO private marker / filename leakage (`가상상호`, `123-45`) and distinct SHA-256 hashes.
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

function resolveArtifactsDir(): string {
  const ptr = "C:\\Users\\User\\.gemini\\antigravity\\brain\\4c901784-f7a9-47bd-aebc-c559a73e7507\\scratch\\r3_out_dir.txt";
  const rel = fs.existsSync(ptr) ? fs.readFileSync(ptr, "utf-8").trim() : "docs/chatgpt-ux-results/R3-latest";
  return path.resolve(process.cwd(), rel, "evidence", "artifacts");
}

describe("CRE DealCard R3 — Chromium PDF Binary Leak Audit", () => {
  it("verifies r3-dA-580.pdf and r3-dA-950.pdf pass scanPdfBufferForLeaks with 0 leaks", async () => {
    const dir = resolveArtifactsDir();
    const meta = JSON.parse(fs.readFileSync(path.join(dir, "r3-artifacts-meta.json"), "utf-8")) as {
      denyTokens: { r3_580: DisclosureDenyTokens; r3_950: DisclosureDenyTokens };
    };
    const reportPath = path.join(dir, "r3-artifacts-report.json");
    const report = JSON.parse(fs.readFileSync(reportPath, "utf-8"));

    const buf580 = fs.readFileSync(path.join(dir, "r3-dA-580.pdf"));
    const buf950 = fs.readFileSync(path.join(dir, "r3-dA-950.pdf"));
    expect(buf580.subarray(0, 5).toString("ascii")).toBe("%PDF-");
    expect(buf950.subarray(0, 5).toString("ascii")).toBe("%PDF-");

    const sha580 = crypto.createHash("sha256").update(buf580).digest("hex");
    const sha950 = crypto.createHash("sha256").update(buf950).digest("hex");
    expect(sha580).not.toBe(sha950);

    const [scan580, scan950] = await Promise.all([
      scanPdfBufferForLeaks(buf580, meta.denyTokens.r3_580, STRICT_BLIND_IM_DISCLOSURE_POLICY),
      scanPdfBufferForLeaks(buf950, meta.denyTokens.r3_950, STRICT_BLIND_IM_DISCLOSURE_POLICY),
    ]);
    expect(scan580.ok).toBe(true);
    expect(scan580.hits).toEqual([]);
    expect(scan950.ok).toBe(true);
    expect(scan950.hits).toEqual([]);

    report.pdf.r3_580 = { ...report.pdf.r3_580, sha256: sha580, scanOk: scan580.ok, foundMarkers: scan580.hits };
    report.pdf.r3_950 = { ...report.pdf.r3_950, sha256: sha950, scanOk: scan950.ok, foundMarkers: scan950.hits };
    report.pdfVerifiedAt = new Date().toISOString();
    fs.writeFileSync(reportPath, JSON.stringify(report, null, 2), "utf-8");
  });
});
