import { describe, expect, it } from "vitest";
import fs from "node:fs";
import path from "node:path";
import { formatDateYmdKst } from "@/domain/building/mobile-im/disclosure-policy";

const ROOT = process.cwd();

function stripComments(source: string): string {
  return source.replace(/\/\*[\s\S]*?\*\//g, "").replace(/(^|\s)\/\/.*$/gm, "$1");
}

describe("Cycle 2 T6 static immunity (s13 / s14)", () => {
  it("s13: core IMP-008 IM/PPTX/PDF floor-lease paths contain zero untyped any[]", () => {
    const targets = [
      "src/lib/im-lite/quick-generate/floor-area-synthesizer.ts",
      "src/lib/im-lite/quick-generate/document-payload-and-persistence.ts",
      "src/lib/im-lite/quick-generate/existing-building-resolver.ts",
      "src/lib/im-lite/quick-generate/photo-storage-offload.ts",
      "src/domain/building/mobile-im/pptx/binder/land-rentroll-binder.ts",
      "src/domain/building/mobile-im/pptx/binder/rent-roll-table-builder.ts",
      "src/domain/building/mobile-im/pptx/binder/premium-binders.ts",
      "src/domain/building/mobile-im/pptx/binder/yield-summary-binder.ts",
      "src/domain/building/mobile-im/broker-extras.ts",
      "src/domain/building/mobile-im/im-section-generator.ts",
      "src/domain/building/mobile-im/pdf/slides/rentroll-slide.ts",
    ];
    const anyArrayRe = /\bany\s*\[\s*\]/;
    const hits: string[] = [];
    for (const rel of targets) {
      const code = stripComments(fs.readFileSync(path.resolve(ROOT, rel), "utf8"));
      code.split(/\r?\n/).forEach((line, idx) => {
        if (anyArrayRe.test(line)) hits.push(`${rel}:${idx + 1}`);
      });
    }
    expect(hits).toEqual([]);
  });

  it("s14: formatDateYmdKst prevents 00:00~08:59 KST previous-day UTC slice drift", () => {
    // 2026-12-30T16:30:00Z === 2026-12-31 01:30 KST
    expect(formatDateYmdKst("2026-12-30T16:30:00.000Z", ".")).toBe("2026.12.31");
    expect(formatDateYmdKst("2026-12-30T16:30:00.000Z", "-")).toBe("2026-12-31");
    expect(formatDateYmdKst("2026-12-31", "-")).toBe("2026-12-31");
  });

  it("s14: raw UTC slice regex catches bad patterns and ignores KST-shifted ones", () => {
    const rawUtcSliceRe =
      /(?:new Date\(\s*\)\.toISOString\(\)|new Date\((?!.*(?:\+\s*9\s*\*|kst|KST|Date\.UTC))[^)]*\)\.toISOString\(\)|(?:created_at|published_at|issued_at|updated_at)\??)\.slice\(\s*0\s*,\s*10\s*\)/;
    expect(rawUtcSliceRe.test("const d = new Date().toISOString().slice(0, 10);")).toBe(true);
    expect(rawUtcSliceRe.test("const d = ed.published_at?.slice(0, 10);")).toBe(true);
    expect(rawUtcSliceRe.test("const d = new Date(Date.now() + 9 * 3600_000).toISOString().slice(0, 10);")).toBe(false);
    expect(rawUtcSliceRe.test("const d = formatDateYmdKst(ed.published_at, '-');")).toBe(false);
  });
});
