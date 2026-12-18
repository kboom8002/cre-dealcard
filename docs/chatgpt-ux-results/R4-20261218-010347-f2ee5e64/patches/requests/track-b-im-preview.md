# Track B Cross-Track Patch Request — IM Preview Null Asking Price & Copy Alignment

- Track: **Track B (RentRoll Amounts & Entry Flow)**
- Result Dir: `docs/chatgpt-ux-results/R4-20261218-010347-f2ee5e64`
- Scope Note: Track B does NOT edit Track A files (`ImPreviewPane.tsx`, `im-workspace-types.ts`, `ImEditorPanels.tsx`), protected `src/domain/building/mobile-im/**`, or test files outside Track B ownership.

---

## 1. Null / Zero `askingPriceManwon` Rendering `'0원'` (Pending Track A)

### A. `src/app/(broker)/broker/w/im/_components/im-workspace-types.ts` (`buildBasicImSlides`)
Lines 1513, 1583, and 1663 pass `askingPriceManwon` directly into `formatKoreanCurrencyReadout(askingPriceManwon)`, which returns `'= 0원'` when `askingPriceManwon` is `0`, `null`, or `undefined`.

Proposed diff:
```diff
--- a/src/app/(broker)/broker/w/im/_components/im-workspace-types.ts
+++ b/src/app/(broker)/broker/w/im/_components/im-workspace-types.ts
@@ -1510,7 +1510,9 @@
       title: "요약",
       summary:
         axiosHighlights[0]?.headline ||
-        `희망 매매가 ${formatKoreanCurrencyReadout(askingPriceManwon).replace(/^=\s*/, "")}`,
+        (askingPriceManwon > 0
+          ? `희망 매매가 ${formatKoreanCurrencyReadout(askingPriceManwon).replace(/^=\s*/, "")}`
+          : "희망 매매가 미입력"),
       metric: yieldMetricText,
     },
@@ -1580,7 +1582,9 @@
             title: "인근 실거래 비교",
             summary: `${address.split(" ").slice(1, 3).join(" ") || "인근"} 실거래 ${compCount}건 비교`,
-            metric: `희망 매매가 ${formatKoreanCurrencyReadout(askingPriceManwon).replace(/^=\s*/, "")}`,
+            metric:
+              askingPriceManwon > 0
+                ? `희망 매매가 ${formatKoreanCurrencyReadout(askingPriceManwon).replace(/^=\s*/, "")}`
+                : "희망 매매가 미입력",
           },
         ]
       : []),
@@ -1660,7 +1664,10 @@
     unitId: "im-unit-cover",
     title: "표지",
     summary: `${cleanCoverTitle || "매물"} · ${maskedSlideAddress || "주소 미입력"}`,
-    metric: `${formatKoreanCurrencyReadout(askingPriceManwon).replace(/^=\s*/, "")} (${postureKoreanLabel})`,
+    metric: `${
+      askingPriceManwon > 0
+        ? formatKoreanCurrencyReadout(askingPriceManwon).replace(/^=\s*/, "")
+        : "가격 미입력"
+    } (${postureKoreanLabel})`,
   };
```

### B. `src/app/(broker)/broker/w/im/_components/ImPreviewPane.tsx`
- Lines 427–432 (cover card) already guard `askingPriceManwon > 0 ? ... : "가격 미입력"`.
- However, lines 701–709 (section `06` RentRoll table cells) render `(r.depositManwon ?? 0).toLocaleString() / (r.monthlyRentManwon ?? 0).toLocaleString()` without checking `resolveCanonicalRentRollAmountState` (unlike `ImSlideVisualCard.tsx` L86–105), so unentered occupied rows still display `0 / 0`.

Proposed diff:
```diff
--- a/src/app/(broker)/broker/w/im/_components/ImPreviewPane.tsx
+++ b/src/app/(broker)/broker/w/im/_components/ImPreviewPane.tsx
@@ -7,6 +7,7 @@
 import { formatKoreanCurrencyReadout } from "@/lib/rent-roll/tsv-parser";
 import {
+  resolveCanonicalRentRollAmountState,
   resolveEffectiveRentRollStatus,
   summarizeRentRollContracts,
 } from "@/lib/rent-roll/summarize-contracts";
@@ -705,7 +706,17 @@
                               : rowSt === "merged_contract"
                                 ? "통합계약"
                                 : rowSt === "free"
                                   ? "무상"
-                                  : `${(r.depositManwon ?? 0).toLocaleString()} / ${(r.monthlyRentManwon ?? 0).toLocaleString()}`}
+                                  : (() => {
+                                      const depSt = resolveCanonicalRentRollAmountState(r, "deposit");
+                                      const rentSt = resolveCanonicalRentRollAmountState(r, "monthlyRent");
+                                      if (depSt === "missing" && rentSt === "missing") return "미입력";
+                                      const depTxt =
+                                        depSt === "value" || depSt === "explicitZero"
+                                          ? (r.depositManwon ?? 0).toLocaleString()
+                                          : depSt === "invalid"
+                                            ? "확인 필요"
+                                            : "미입력";
+                                      const rentTxt =
+                                        rentSt === "value" || rentSt === "explicitZero"
+                                          ? (r.monthlyRentManwon ?? 0).toLocaleString()
+                                          : rentSt === "invalid"
+                                            ? "확인 필요"
+                                            : "미입력";
+                                      return `${depTxt} / ${rentTxt}`;
+                                    })()}
```
- Also in `ImPreviewPane.tsx` L669, `"계약 확인 ..."` should align with `copy.csv` (`"상태 확인 ..."`).

### C. `src/app/(broker)/broker/w/im/_components/ImEditorPanels.tsx`
- Line 1306 (`data-testid="im-price-readout"`): `{formatKoreanCurrencyReadout(askingPriceManwon)}` renders `"= 0원"` when `askingPriceManwon` is `0` / `null` / `undefined`. Recommend:
```tsx
{askingPriceManwon > 0 ? formatKoreanCurrencyReadout(askingPriceManwon) : "아직 입력하지 않음"}
```

---

## 2. `src/domain/building/mobile-im/pptx/pptx-renderer.ts` (Blocked / Pending on Concurrent Refactor)

- Status: **PENDING / BLOCKED ON CONCURRENT REFACTOR** (`git status -s` shows `M src/domain/building/mobile-im/pptx/pptx-renderer.ts`, plus untracked binder files in `src/domain/building/mobile-im/pptx/binder/`).
- Observed lines (`pptx-renderer.ts` L603, L613–617):
  - `safeCoverAsk` returns `price_band` or `''` when `rawCoverAsk <= 0`, while `askingPriceManwon` at L603 passes `undefined` to `formatBasicCoverTitle`.
  - Any further null `askingPriceManwon` / canonical RentRoll amount-state alignment in `pptx-renderer.ts` must wait until the concurrent `mobile-im/pptx` refactor lands cleanly.

---

## 3. Out-of-Scope Test Files Requiring `copy.csv` / R4-04 Copy Alignment (Coordinator / Track A)

Track B updated `clickthrough-ux03-ux06-rentroll.test.tsx` and `wave4-p2-rentroll-mobile-cta.test.tsx`, and left the following non-owned test files untouched per strict file ownership:
1. `src/tests/workspace/reaudit-r3-rentroll.test.tsx`:
   - L493–496: expects `.sr-only` `mobile-rent-roll-unentered-zero` and `"월세 미입력 1건"` / `"201호 채우기"` (R4-04 eliminated the E04 `0호실` contradiction and updated the button to `"201호 월세 입력하기"`).
   - L532: expects `"+ 호실 추가"` on empty state (R4-11 updated empty state CTA to `"+ 첫 호실 추가"`).
2. `src/tests/workspace/clickthrough-x01-x08-cross-journeys.test.tsx` (L2302, L2318, L2460): asserts `"집계 계약 3건"` and `"임대 금액 미입력 0호실"`.
3. `src/tests/workspace/im-wave2-ux-r02-r03-math.test.tsx` (L914–915): asserts `"집계 계약 1건"` and `"임대 금액 미입력 0호실"`.
4. `src/tests/workspace/live-followup-w01-w09-w11-im.test.tsx` (L1011–1023): asserts `"집계 계약 3건"`, `"임대 금액 미입력 0호실"`, and `"확인분 월합계"`.
