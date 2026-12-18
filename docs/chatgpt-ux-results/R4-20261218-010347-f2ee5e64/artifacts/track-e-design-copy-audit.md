# Track E Design, Accessibility & Copy Audit (R4-17, R4-18, R4-19 + Pre-UAT Round 3)

- **Result Dir**: `docs/chatgpt-ux-results/R4-20261218-010347-f2ee5e64`
- **Scope**: Home 360×660 fold & PC toolbar (`R4-17`), visual token/border/shadow/radius/contrast polish (`R4-18`), banned lexicon & `copy.csv` copy polish (`R4-19`), plus Pre-UAT Round 3 accessibility (`jsx-a11y`), ESLint 0-error closure, 21px mobile readability, Slide 7 secondary copy alignment, and offline WinRT pixel OCR (`T15`).

---

## 1. Audited & Modified Files

1. `src/app/(broker)/broker/_components/BrokerHome4Doors.tsx`
2. `src/app/(broker)/broker/basic-im-studio/[buildingId]/page.tsx`
3. `src/app/(broker)/broker/w/dealcards/_components/DealCardListColumn.tsx`
4. `src/app/(broker)/broker/w/dealcards/_components/DealCardEditorColumn.tsx`
5. `src/app/(broker)/broker/w/inbox/_components/InboxListColumn.tsx`
6. `src/app/(broker)/broker/w/inbox/_components/InboxEditorColumn.tsx`
7. `src/app/(broker)/broker/w/im/_components/ImBottomActionBar.tsx`
8. `src/app/(broker)/broker/w/im/_components/ImEditorPanels.tsx`
9. `src/app/(broker)/broker/magazine-editor/_components/NewsletterPreviewSlot.tsx`
10. `src/app/(broker)/broker/magazine-editor/_components/NewsletterSendStepPanel.tsx`
11. `src/components/workspace/MobileRentRollCards.tsx`
12. `src/components/workspace/RentRollGrid.tsx`
13. `src/components/workspace/WorkspaceShell.tsx`
14. `src/domain/building/mobile-im/pptx/archetypes/a23-yield-formula.ts`
15. `scripts/qa/ocr-leak-check.ps1`
16. `docs/chatgpt-ux-results/R4-20261218-010347-f2ee5e64/artifacts/track-e-design-copy-audit.md` (this report)

> Protected files (`protected-files.txt`) and `tsconfig.json` remain untouched/clean.

---

## 2. R4-17: Home 360×660 Fold (`<= 495px`) & PC Toolbar Overlap Fix (`BrokerHome4Doors.tsx`)

- **Measured DOM Physics (`dom/after-metrics.json` & `after/home-360-660-21.png`)**:
  - `home360.lastDoorBottom`: `610px` (`92.4%` before R4) → **`438px` (`66.4%` <= `75%` / `<= 495px`)** at `360×660 @ 21px`.
  - `home360.overflowPx`: `0px`.
  - `h1Contrast`: **`15.46 : 1`** (`rgb(29,29,31)` on `rgb(245,245,247)`).
- Deleted the redundant subtitle repeating the 4 doors, compacted `home-header-toolbar`, condensed `home-pending-requests-banner`, unified `"매물 메모 쓰기"`, and suppressed duplicate Inbox door badges when `showPendingRequestsBanner` is visible.

---

## 3. R4-18: Decorative Border, Shadow, Radius & `#1E40AF` CTA Audit

### 3.1 Decorative Border, Shadow & Heavy Radius Reduction
- **4 Core Audited Surfaces**:
  - `BrokerHome4Doors.tsx`: `72 → 66` border tokens, decorative inner/`border-2` borders `10 → 0`, shadows `7 → 0`, oversized `rounded-2xl/3xl` `11 → 0`.
  - `DealCardListColumn.tsx`: `76 → 59` border tokens, decorative badges `6 → 0`, shadows `1 → 0`.
  - `InboxListColumn.tsx`: `96 → 73` border tokens, decorative triage/tile/priority borders `7 → 0`, shadows `7 → 0`.
  - `NewsletterSendStepPanel.tsx`: `104 → 96` border tokens, nested card double borders `4 → 0`, `rounded-2xl/3xl` `3 → 0`.
- `DealCardEditorColumn.tsx` (`4` `rounded-2xl → rounded-xl`) and `MobileRentRollCards.tsx` (`border-2 shadow-sm → border`, `3` card/pill shadows removed) also aligned to flat R12 card geometry.
- `WorkspaceShell.tsx` / `PreSendConfirmationSheet.tsx` modal/drawer/sheet elevations remain preserved per R16 sheet physics (`reaudit-r3-design-and-surfaces.test.tsx`).

### 3.2 Primary Execution CTA `#1E40AF` & Contrast Verification

| Color Pair / Token | Role | Contrast Ratio | Target | Status |
| :--- | :--- | :---: | :---: | :--- |
| `#FFFFFF` on `#1E40AF` | Final primary execution CTA | **8.72:1** | `>= 7.0:1` | Pass |
| `#FFFFFF` on `#1E3A8A` | Final CTA hover | **10.36:1** | `>= 7.0:1` | Pass |
| `#0F172A` on `#FFFFFF` | Key numbers / headings | **17.85:1** | `>= 9.0:1` | Pass |
| `#1D1D1F` on `#FFFFFF` | Primary body copy | **16.83:1** | `>= 5.5:1` | Pass |
| `#334155` on `#FFFFFF` | Secondary copy | **10.35:1** | `>= 5.5:1` | Pass |
| `#475569` on `#FFFFFF` / `#F1F5F9` | Helper copy & disabled unit nav | **7.58:1 / 6.75:1** | `>= 5.5:1 / >= 4.5:1` | Pass |
| `#64748B` on `#FFFFFF` | Resting input border | **4.76:1** | `>= 3.0:1` | Pass |
| `#191919` on `#FEE500` | Kakao direct share CTA | **13.75:1** | `>= 7.0:1` | Pass |

- **Unified to `#1E40AF` / `#1E3A8A` across R4 Round 2–3**:
  - `BrokerHome4Doors.tsx`, `DealCardListColumn.tsx` (both Simple & Detailed rows), `DealCardEditorColumn.tsx`, `InboxEditorColumn.tsx`, `NewsletterSendStepPanel.tsx`, `NewsletterPreviewSlot.tsx` (plus disabled `bg-[#E2E8F0] text-[#334155] border-[#94A3B8]`), `ImBottomActionBar.tsx`, and `MobileRentRollCards.tsx` (including high-contrast disabled `‹ 이전 호실` / `다음 호실 ›`).

---

## 4. R4-19 & Pre-UAT Round 3: Lexicon, Accessibility, 21px Mobile & Pixel OCR

### 4.1 Lexicon & `copy.csv` Compliance (Zero Remaining Exceptions)

| Check Item | Target Surface | Status | Verification Note |
| :--- | :--- | :---: | :--- |
| Banned terms purge (`ux-lexicon-guard`) | Workspace, IM, Studio (`basic-im-studio`) | **Done (210/210)** | `ux-lexicon-guard.test.ts` passes `210/210` |
| 홈 중복 문구 제거 | `BrokerHome4Doors.tsx` | **Done** | Subtitle `<p>` removed |
| 홈 `'매물 메모 쓰기'` 단일화 | `BrokerHome4Doors.tsx`, `DealCardEditorColumn.tsx` | **Done** | Unified across mobile & desktop |
| 고객 소통 `'익명으로 본 매물'` 단일화 | `InboxListColumn.tsx` | **Done** | Unified `'익명으로 본 매물'` |
| 고객 소통 `'고객 확인 후 보낼 수 있습니다.'` | `InboxEditorColumn.tsx` | **Done** | Updated `inbox-anon-no-outbound-card` |
| 딜카드 간단히 21px 비교 수치 보존 | `DealCardListColumn.tsx` (`renderSimpleDealCardRow`) | **Done (Round 3)** | `priceBand · area · use · region` + `line-clamp-2 break-keep` (`after/dealcards-similar-390-21.png`) |
| 모바일 호실 이동 버튼 단일 행·고대비 | `MobileRentRollCards.tsx` | **Done (Round 3)** | `whitespace-nowrap`, disabled `#475569` on `#F1F5F9` (`after/im-step2-bottom-390-21.png`) |
| 뉴스 0구독자 보내기 확정 캡처 정돈 | `NewsletterSendStepPanel.tsx`, `e2e/reaudit-r4.auth.spec.ts` | **Done (Round 3)** | Settled 0-sub empty card captured + `pb-6` bottom clearance (`after/news-send-0sub-390-21.png`) |
| PPTX Slide 7 미확정/누락 보조 문구 정합 | `a23-yield-formula.ts`, `r4-artifacts.test.ts` | **Done (Round 3)** | No false `'신규 임차 구성 가능'` or `'대지면적 확인 중'` on occupied/null-price missing decks (`artifacts/r4-t10-missing-slide7.png`) |

### 4.2 ESLint, React Compiler & Accessibility (`jsx-a11y`) Closure
- Cleaned **69 → 0 ESLint errors (`0 errors, 0 warnings, exit=0`)** across all 11 audited files (`tests/lint-r4-polish.log`):
  - Connected `htmlFor`/`id` pairs for all **19** `<label>` inputs in `ImEditorPanels.tsx` and **4** `<label>` inputs + **1** `role="group" aria-labelledby` status group in `MobileRentRollCards.tsx` (`25/25 jsx-a11y` resolved).
  - Removed non-interactive `tabIndex={0}` on `im-photo-dropzone-exterior` (`ImEditorPanels.tsx`).
  - Eliminated React Compiler ref-during-render, immutability, memoization, and synchronous `set-state-in-effect` violations in `WorkspaceShell.tsx`, `RentRollGrid.tsx`, `MobileRentRollCards.tsx`, `ImEditorPanels.tsx`, `ImBottomActionBar.tsx`, `NewsletterPreviewSlot.tsx`, `NewsletterSendStepPanel.tsx`, `InboxListColumn.tsx`, and `basic-im-studio/[buildingId]/page.tsx` (`15` `any` replaced with typed narrowing).

### 4.3 Offline Pixel OCR (`T15`)
- Script: `scripts/qa/ocr-leak-check.ps1` using offline Windows 11 `Windows.Media.Ocr.OcrEngine` (`en-US`, `ko`, zero network calls).
- Negative control (`artifacts/r4-ocr-negative-control.png`): detected `["QA-SECRET-LOT", "QA-SECRET-TENANT"]` (`passed: true`).
- Scanned PNGs: **9/9** (`r4-t17-7photos-slide{1,6,7}.png`, `r4-t10-missing-slide{1,6,7}.png`, `r4-t10-zero-slide{1,6,7}.png`) with **`totalCanaryHits: 0` (`allClean: true`)** recorded in `artifacts/r4-ocr-leak-report.json`.

---

## 5. Verification Summary (All Post-Round-3 Final Edit)

1. `npx tsc --noEmit`: Exit `0` (`tests/typecheck-final.log`).
2. `npx eslint --quiet` (11 audited files): **0 errors, 0 warnings**, Exit `0` (`tests/lint-r4-polish.log`).
3. R4 7-file Vitest (`--no-file-parallelism`): **7/7 files, 54/54 tests PASS** (`tests/vitest-r4-suite-final.log`).
4. Legacy Guard 6-file Vitest (`--no-file-parallelism`): **6/6 files, 242/242 tests PASS** (`tests/vitest-legacy-guards.log`).
5. Disclosure & Artifact 6-file Vitest (`--no-file-parallelism`): **6/6 files, 58/58 tests PASS** (`tests/vitest-disclosure-regression.log`).
6. Isolated `npx next build --webpack` (`NEXT_DIST_DIR=".next/r4-build"`): Exit `0` (`tests/next-build-final.log`, cleaned up).
7. Sequential Playwright (`E2E_PORT=3180 --workers=1`):
   - `e2e/reaudit-r4.auth.spec.ts` (`R4_PHASE=after`): **5/5 PASS**, 0 hydration (`tests/after-playwright.log`)
   - `e2e/workspace-ux-physics-and-inapp.auth.spec.ts`: **3/3 PASS** (`tests/after-ux-golden.log`)
   - `e2e/reaudit-r3-browser-physics.auth.spec.ts`: **6/6 PASS** (`tests/r3-regression.log`)
   - `e2e/reaudit-r2-browser-physics.auth.spec.ts`: **6/6 PASS** (`tests/r2-regression.log`)
