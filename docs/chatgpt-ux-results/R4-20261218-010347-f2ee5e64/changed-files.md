# CRE DealCard R4 Changed Files & Traceability Matrix

- Candidate base HEAD: `f2ee5e64` (plus prior uncommitted 17 Wave 1–3 files included in pre-R4 baseline)
- Result directory: `docs/chatgpt-ux-results/R4-20261218-010347-f2ee5e64`
- Protected concurrent files (`protected-files.txt`, strictly untouched): `src/services/macro-transit-engine.ts`, `src/domain/building/mobile-im/pptx/pptx-renderer.ts` (and dirty golden captures/telemetry in `docs/test/**`, `docs/credeal-phase1-r22-results/**`, `supabase/.temp/cli-latest`)

## Production Source Files

| File | Track / Scope | Origin Tag | R4 Job IDs | Core Symbols |
|---|---|---|---|---|
| `src/components/workspace/WorkspaceShell.tsx` | Track A + Round 2–3 | R4 | R4-01, R4-06, R4-08, R4-15, R4-17 | `editorScrollResetKey`, `suppressEditorScrollReset`, `isStreamlinedImMobile`, 4/4 unclipped label, `handleMobileBackToList` React Compiler cleanups |
| `src/app/(broker)/broker/w/im/page.tsx` | Track A + C1 | Wave1–3+R4 | R4-01, R4-03, R4-06, R4-10, R4-12, R4-15 | `navigateToStep`, `previewReturnSnapshotRef`, `handleSelectCoverPhoto`, `useWorkspaceAutosave`, `resolveWorkspaceAutosaveBadge` |
| `src/app/(broker)/broker/w/im/_components/ImEditorPanels.tsx` | Track A + B + Round 3 | Wave1–3+R4 | R4-01, R4-02, R4-04, R4-06, R4-10, R4-12 | `data-editor-step-heading`, `im-photo-select-btn` top placement, 19 `<label htmlFor>` A11y links, React Compiler ref-state fix |
| `src/app/(broker)/broker/w/im/_components/ImBottomActionBar.tsx` | Track A + Round 2–3 | Wave1–3+R4 | R4-06, R4-10, R4-15, R4-18 | Slim mobile action bar, `#1E40AF` CTA, derived `exportOpen` |
| `src/app/(broker)/broker/w/im/_components/ImPreviewPane.tsx` | Track A + B | Wave1–3+R4 | R4-04, R4-12, R4-15 | `resolveCanonicalRentRollAmountState`, `총 {n}장 중 {m}장 미리보기` |
| `src/app/(broker)/broker/w/im/_components/ImListSidebar.tsx` | Track A | Wave1–3+R4 | R4-08, R4-18 | List focus/tab alignment |
| `src/app/(broker)/broker/w/im/_components/im-workspace-types.ts` | Track A + B | R4 | R4-04, R4-12 | `isCover`, unclassified vs interior slide filtering, null `askingPriceManwon` readout |
| `src/app/(broker)/broker/w/im/_lib/r4-flags.ts` | Track A (new) | R4 | R4-10 | `IM_R4_STEP_PRIMARY` (`human_tier1_2_decision` reversible flag) |
| `src/app/(broker)/broker/w/im/_lib/im-page-helpers.ts` | Track C1 | R4 | R4-03 | `stripVolatileAutosaveFields`, `applyImItemPatchToList` (`markDirty`) |
| `src/components/workspace/MobileRentRollCards.tsx` | Track B + E + Round 3 | Wave1–3+R4 | R4-04, R4-11, R4-18 | `resolveCanonicalRentRollAmountState`, value-first card, `#1E40AF` CTAs, `whitespace-nowrap` prev/next unit nav & disabled contrast `#475569`/`#F1F5F9`, 5 A11y label fixes |
| `src/components/workspace/RentRollGrid.tsx` | Track B + Phase 4–5 Polish | Wave1–3+R4 | R4-04, R4-11 | `buildPasteListSignature`, SSR-safe init, `useSyncExternalStore` area unit, `useLayoutEffect` ref sync |
| `src/lib/rent-roll/summarize-contracts.ts` | Track B | R4 | R4-04 | `resolveCanonicalRentRollAmountState`, `formatCanonicalRentRollAmountReadout`, per-field contract group dedup |
| `src/lib/rent-roll/tsv-parser.ts` | Track B | R4 | R4-04, R4-11 | `parseManwonCellInput` (`precision_confirmation_needed`) |
| `src/lib/hooks/useWorkspaceAutosave.ts` | Track C1 | R4 | R4-03 | `${accountId}:${docKind}:${docId}` baseline scoping, `saveSeq`, `resolveWorkspaceAutosaveBadge` |
| `src/lib/workspace/summary/patch-upsert.ts` | Track C1 | R4 | R4-03 | `normalizeDisclosurePolicyValue`, `updated_at` preservation |
| `src/lib/workspace/summary/patch-upsert-im.ts` | Track C1 | R4 | R4-03 | `areCanonicalImDraftStatesEqual` early no-op return |
| `src/lib/broker/dealcard-count.ts` | Track C1 (new) | R4 | R4-07 | `countActiveDealcardsAndMemos`, `diffDealCardIdSets` |
| `src/domain/broker/home-aggregated.ts` | Track C1 | R4 | R4-03, R4-07, R4-08 | Pure ID-set count parity, `/broker/w/newsletter?tab=list`, content-modified resume sorting |
| `src/app/(broker)/broker/_components/BrokerHome4Doors.tsx` | Track C1 + E + Phase 4 Polish | R4 | R4-07, R4-08, R4-17, R4-18, R4-19, R4-20 | `360×660 <= 495px` fold, `useSyncExternalStore` today label, card `div` `onClick` lint fix, unified `'매물 메모 쓰기'`, duplicate inbox badge suppression when pending banner shown |
| `src/app/(broker)/broker/page.tsx` | Track C1 | R4 | R4-07, R4-20 | Safe fetch-error fallback props for `BrokerHome4Doors` |
| `src/app/(broker)/broker/basic-im-studio/[buildingId]/page.tsx` | Track E + Phase 4 Polish | R4 | R4-19 | Removed banned `"포스처"` UI copy, upgraded `text-xs -> text-sm`, accessible shortcut help dialog (`jsx-a11y`) |
| `src/app/api/broker/dealcards/[id]/publish/route.ts` | Track C2 | R4 | R4-05 | `QA-*` canary check, failed/blob photo block, `gateOutcome`, CAS ordering |
| `src/app/api/broker/deal-card/[id]/route.ts` | Track C2 | R4 | R4-05 | Public snapshot canary/photo/fallback teaser revision gates |
| `src/app/api/broker/deal/[id]/teaser/publish/route.ts` | Track C2 | R4 | R4-05 | Validate `body.card4 ?? draftCard4` before CAS & secondary mutations |
| `src/app/api/broker/im-lite/quick-generate/route.ts` | Track C2 | R4 | R4-05 | Fail-closed `[300,400)` area/503/canary/photo checks on explicit publish; standalone preserved |
| `src/app/api/public/im-lite/[buildingId]/{route,export,pdf,pptx,translate,tts,view}/route.ts` | Track C2 + Phase 3 | R4 | R4-05, R4-16 | Fail-closed `503`, `422 EXPORT_LEAK_DETECTED` (incl. raw-doc pre-build canary check in `export/route.ts`), `sanitizePublicPhotoList`, `scrubPublicCanaries` |
| `src/domain/building/mobile-im/export-leak-scanner.ts` | Phase 3 | R4 | R4-05, R4-16 | Extended `TEST_PRIVATE_CANARY_RE` (`QA-{PRIVATE,SECRET,HIDDEN,EXIF}-*`) and `privateMemoSet` (`management_name`/`internal_name`/`internal_title`) |
| `src/domain/building/mobile-im/disclosure-policy.ts` | Phase 3 | R4 | R4-05, R4-16 | Extended `maskImAddressToDong`, `maskImAddressInProse`, `extractCleanUseWithoutTenant` to strip `QA-*` canaries |
| `src/domain/building/mobile-im/pptx/binder/yield-summary-binder.ts` | Phase 4 Polish (Artifacts) | R4 | R4-04 (T10) | Exposed `hasUnconfirmedRent`, `missingRentCount`, `confirmedRentCount`, `confirmedAnnualRentKrw` via `summarizeRentRollContracts` |
| `src/domain/building/mobile-im/pdf/slides/yield-slide.ts` | Phase 4 Polish (Artifacts) | R4 | R4-04 (T10) | Render `'협의(미정)'`, `'매매가 확인 후 산출'`, confirmed partial annual rent instead of `0원` on null askingPrice / missing unit rent |
| `src/domain/building/mobile-im/pptx/archetypes/a23-yield-formula.ts` | Phase 4–5 Polish (Artifacts) | R4 | R4-04 (T10) | `'협의(미정)'`, `'매매가 확인 후 산출'`, `'현행 임대차 확인 중'` / `'-'` (eliminated false `'신규 임차 구성 가능'` & `'대지면적 확인 중'` on Slide 7 XML) |
| `src/domain/building/mobile-im/pdf/slides/rentroll-slide.ts` | Phase 4 Polish (Artifacts) | R4 | R4-04 (T10) | Display `${leasableCnt}개 호실 (${confirmedRentCnt}/${occupiedCnt} 확인)` on Slide 6 total when any active row omits rent |
| `src/domain/building/mobile-im/pptx/archetypes/a24-rentroll-stacking.ts` | Phase 4 Polish (Artifacts) | R4 | R4-04 (T10) | Display `${totalLeasableCnt}개 호실 (${confirmed}/${occupied} 확인)` in PPTX Slide 6 summary when partial rent confirmed |
| `src/app/api/magazine/editions/[id]/publish/route.ts` | Track C2 | R4 | R4-05 | Optimistic CAS + per-slot `pinned_attachments` verification |
| `src/app/api/cron/magazine-dispatch-worker/route.ts` | Track C2 | R4 | R4-05 | Dispatch-time slot & area/canary/photo re-validation (`heldCount`, CAS block) |
| `src/app/(broker)/broker/w/dealcards/page.tsx` | Coordinator (C1) | R4 | R4-07 | Pass `ownerUserId` to `DealCardListColumn` |
| `src/app/(broker)/broker/w/dealcards/_components/dealcards-types.ts` | Track C2 | R4 | R4-09 | `describeDealCardStatus` parity with `PreSendConfirmationSheet` |
| `src/app/(broker)/broker/w/dealcards/_components/DealCardListColumn.tsx` | Track C2 + C1 + E + Round 3 | Wave1–3+R4 | R4-07, R4-09, R4-16, R4-18 | `countActiveDealcardsAndMemos`, simple-row price/area priority & `#1E40AF` selection at `390px @ 21px`, narrow-PC overflow |
| `src/app/(broker)/broker/w/dealcards/_components/DealCardEditorColumn.tsx` | Track E (+W2) | Wave1–3+R4 | R4-18, R4-19 | `#1E40AF` CTA, `'매물 메모 쓰기'` (`copy.csv`), reduced borders |
| `src/app/(broker)/broker/w/dealcards/_components/DealCardPreviewColumn.tsx` | Wave 2 | Wave1–3 | — | Retained from Wave 1–3 pre-R4 baseline |
| `src/components/broker/deal-card/Card4ConfirmCard.tsx` | Wave 2 | Wave1–3 | — | Retained from Wave 1–3 pre-R4 baseline |
| `src/components/broker/deal-card/PreSendConfirmationSheet.tsx` | Track C2 | Wave1–3+R4 | R4-05, R4-09, R4-16 | Extended `SYNTHETIC_PRIVATE_MARKER_RE`, `imReconciliation.blocked`, aligned status banners |
| `src/components/magazine-editor/DealSlotAssigner.tsx` | Track C2 | R4 | R4-16 | Removed `'식별 xxxx'` leak; public region/area/price + broker-only `managementName` |
| `src/app/(broker)/broker/w/inbox/page.tsx` | Track D | Wave1–3+R4 | R4-13, R4-20 | `initialLoading`, `listFetchSeqRef`, `activeBrokerUidRef`, list scroll persistence |
| `src/app/(broker)/broker/w/inbox/_components/{InboxListColumn,InboxEditorColumn,InboxPreviewColumn,InboxDispatchTimeline}.tsx` | Track D + E + Phase 3 | Wave1–3+R4 | R4-13, R4-18, R4-19, R4-20 | Loading/retry/clear filters, unit separation (`명`/`건`/`회`), zero-count calm styling, `#1E40AF` CTAs, `flex-wrap` + `break-keep` filter chip layout (`InboxListColumn`) |
| `src/app/(broker)/broker/magazine-editor/_components/{NewsletterPreviewSlot,NewsletterSendStepPanel,NewsletterTitleStepPanel}.tsx` | Track D + E + Phase 4 Polish | R4 | R4-14, R4-17, R4-18 | 5-state 0-subscriber web-only flow, vertical 21px CTA layout, `#1E40AF` CTA & high-contrast disabled tokens (`#334155` on `#E2E8F0`), `WorkspaceShell` duplicate mobile preview button removal |
| `src/components/magazine-editor/MagazinePublishChecklist.tsx` | Track D | R4 | R4-14, R4-17 | Vertical `flex-col` checklist layout (`제목 입력하기`) |
| `src/app/(broker)/broker/magazine-editor/page.tsx` | Track D | R4 | R4-14, R4-17 | Confirmed subscriber checks, `publishFailed` guard, `'웹에만 공개하기'` confirm |

## Verification & E2E Files
- New E2E, OCR & Artifacts: `e2e/r4/fixtures-and-guards.ts`, `e2e/reaudit-r4.auth.spec.ts`, `src/tests/unit/pptx/r4-artifacts.test.ts`, `scripts/qa/ocr-leak-check.ps1`
- New R4 Vitest Suites: `src/tests/workspace/r4-im-navigation-workarea.test.tsx`, `src/tests/workspace/r4-rentroll-amounts-paste.test.tsx`, `src/tests/workspace/r4-state-autosave-and-counts.test.tsx`, `src/tests/workspace/r4-publish-gate-and-readiness.test.tsx`, `src/tests/workspace/r4-inbox-and-newsletter-flows.test.tsx`
- Updated Regression/Contract Tests: `e2e/reaudit-r3-browser-physics.auth.spec.ts` (compact switcher & clock-independent localStorage reset before reload), `e2e/workspace-ux-physics-and-inapp.auth.spec.ts` (`inbox-loading-state` settle wait), `src/tests/unit/pptx/reaudit-r2-{generate-artifacts,verify-pdf-artifacts}.test.ts` (`R2_OUT_DIR`), `src/tests/workspace/{v4-precision-workbench-guard,reaudit-r2-g08,clickthrough-x01-x08-cross-journeys,home-wave3-ux-r13-r16-r17-r20}` (aligned to `#1E40AF`, `'매물 메모 쓰기'`, `'익명으로 본 매물'`), `src/tests/workspace/clickthrough-ux03-ux06-rentroll.test.tsx`, `src/tests/unit/wave4-p2-rentroll-mobile-cta.test.tsx`, `src/tests/workspace/inbox-3col-cockpit-redesign.test.tsx`, `src/tests/workspace/reaudit-r3-rentroll.test.tsx`, `src/tests/workspace/im-wave2-ux-r02-r03-math.test.tsx`, `src/tests/workspace/live-followup-w01-w09-w11-im.test.tsx`
- Polish Diff Snapshots: `patches/phase4-polish.patch`, `patches/phase5-pre-uat-polish.patch`

## Generated Artifact SHA-256 Digests (`artifacts/`)
| File | SHA-256 |
|---|---|
| `r4-t10-missing.pptx` | `618C7089830E46D5053330E24BE4CB43FAE2865DBE1B3AB092D409B6B018FE2D` |
| `r4-t10-zero.pptx` | `EF759E591F94888906E4510BC072D79D8B5B250DDFB245B1AB65DC2CC1FCA524` |
| `r4-t17-7photos.pptx` | `100575744CFD6E564C94C2F6CB7FDBE28B675C7F1877310E8A694FD177C59F1B` |
| `r4-t10-missing.html` | `71A176129DA93494DD0D552F883B7FB08351140405FE748E66357041D6F68860` |
| `r4-t10-zero.html` | `DD5371CD8044E93C58037017AB6B2CB86BCD243CDF85587BA93D25AF47C6BABC` |
| `r4-t17-7photos.html` | `4D6767927E816254DBFD14942186B98B9022F108F9A47E6DCED1A5953AD9BB1D` |
| `r4-t10-missing.pdf` | `6E4E989D187FA3C6EA57A6D87D2D44C8E422904D321E141B2492A58DDAC33864` |
| `r4-t10-zero.pdf` | `703A797A2266E463B35A5EE9F908162285DE8EBE430FEF54C139ADB45A9B3D41` |
| `r4-t17-7photos.pdf` | `F1D00C79EE990D008F075DB9F908162285DE8EBE430FEF54C139ADB45A9B3D41` |
| `r4-ocr-leak-report.json` | `F2103F9AD4CC4781479CECAD19DF8138CDF84D0E89F9A54F44FBDAFC61FCDF64` |
