# CRE DealCard 3차 UI/UX 고도화(R3) 실행 및 검증 결과 요약

- **실행 일시**: 2026-12-17
- **감사 패키지 기준**: `docs/CREDeal_UX_R3` (감사 대상 커밋 `8ddeee8d`, `SHA256SUMS.txt` **14/14 OK, BAD=0**)
- **작업 트리 HEAD**: `bf2008dd` (선행 커밋 `a06d8ddf` 이후 R3 작업 착수, 결과 보존 경로: `docs/chatgpt-ux-results/R3-20261217-0846-a06d8ddf/`)
- **후보 빌드 식별자**: `bf2008dd+r3-cand1` (비커밋 워킹트리 후보; 운영 배포/커밋/푸시/실고객 발송 미수행)
- **보존 원칙 준수**: IM v2.0·v2.5(`layoutProfile`, `v25Fields`, `targetRent`, `privateBrokerMemo`, `locationGrades`), R1·R2 계약 및 사용자 미커밋 파일(`src/services/macro-transit-engine.ts`, `docs/credeal-phase1-r22-results/*`) 보존, `tsconfig.json` 클린 상태 복구 완료

---

## 1. 최우선 차단 결함 3종(P0) 해결 및 재현 증거

| 구분 | 감사 당시 결함 | 근본 원인 | 수정 내용 및 재현 검증 결과 |
| :--- | :--- | :--- | :--- |
| **① 금액 단위 오해석** (`A01`–`A04`) | `5,000,000원` → **500억**, `200,000원` → **20억**(합계 20억 560만 원) | `RentRollGrid`·`MobileRentRollCards`·`tsv-parser`에 `>= 10,000,000` 분기가 혼재해 명시적 `원` 표기를 숫자 크기로 덮어씀 | `src/lib/rent-roll/tsv-parser.ts` `parseManwonCellInput`을 단일 SSOT로 통합해 `원` 접미사 우선 해석, 비만원 '원'(`precision_confirmation_needed`)·대숫자 무단위(`unit_confirmation_needed`) 확인 다이얼로그 분리, `280/300` 및 음수 입력 시 원문 보존 + `aria-invalid="true"` + 수익률 차단. Chromium `R3-PHY-2`에서 `5,000,000원 → 500`, `200,000원 → 20` 및 합계 `580만 원`(PC·미리보기·PPTX `r3-dA-580.pptx`·PDF `r3-dA-580.pdf`) 일치 확인. |
| **② 세로 붙여넣기 오염** (`A05`–`A06`) | `380\n\n280` 붙여넣기 시 층이 `380F/280F`로 덮어쓰여 월세 합계가 **0원**으로 붕괴 | 셀 `onPaste`가 버블링을 멈추지 않아 `window` 전역 `paste` 핸들러가 동일 이벤트를 이중 처리(6열 TSV 전체 파싱으로 오인) | `RentRollGrid.tsx` `handlePaste`에서 `e.preventDefault()`, `e.stopPropagation()`, `__rrPasteHandled = true` 설정 및 `window` 리스너 차단, 단일열 붙여넣기 시 빈 줄 위치 보존·값 검증·diff 확인 다이얼로그(`rentroll-paste-confirm-dialog`) 적용, `isProvisionalDuplicate`·일반 Undo 버튼(`rentroll-general-undo-btn`) PC/모바일 배치. Chromium `R3-PHY-2`에서 `380\n\n280` 적용 후 `1F/290/280`·합계 `950만 원`, Undo 후 `940만 원` 복원 확인. |
| **③ 사진 7→4 침묵 유실** (`A07`–`A09`, `A13`–`A16`) | 원격 실패 후 대용량 인라인 사진 7장 중 4장만 payload에 남고 **실패 0건**으로 저장 | `buildPhotosPayload` / `sanitizePhotosForSync`가 3MB payload 한도 초과 시 조용히 슬라이싱·제거 | `im-workspace-types.ts`에 `buildPhotosPayloadDetailed`·`sanitizePhotosForSyncDetailed`·파일 지문(`fingerprint`) 도입, `page.tsx`·`useImServerHydration.ts`에서 탈락 사진을 `failed` 상태로 유지·재시도·제외 UI 제공 및 미저장 사진 존재 시 발행/반출 차단, `'원고 저장됨 · 사진 N장 미저장'` 분리 표기. `reaudit-r3-im-photos-autosave.test.tsx`에서 `A07-2` 검증 통과. |

---

## 2. 변경 파일 및 원인 분석

### Phase 1 · 2: 렌트롤 & IM 사진·자동저장 (`A01`–`A16`)
- `src/lib/rent-roll/tsv-parser.ts`: 단일 금액 셀 파싱 SSOT(`parseManwonCellInput`, `parseManwonAmount`) 정립, '원' 표기 우선, 정밀도·단위 확인 상태 및 오류 상태 반환.
- `src/lib/rent-roll/summarize-contracts.ts`: `invalidAmountRowCount`, `missingDepositRowIds`, `missingRentRowIds` 추가 및 오류/가확정 복제(`isProvisionalDuplicate`) 행 합계·수익률 차단.
- `src/components/workspace/RentRollGrid.tsx`: 단일/다중열 붙여넣기 이벤트 격리 및 diff 확인 모달(`추가/교체/취소`), 일반 Undo, 마지막 행 Enter 자동행 추가 억제, `<details>` 행 메뉴 포커스 훔침 방지, `text-xs` → `text-sm` 상향.
- `src/components/workspace/MobileRentRollCards.tsx`: SSOT 파서 연동, `[층/호수]+[보증금|월세]` 카드 최상단 배치, 3개 주 상태 칩+보조 상태 접기, `rounded-md` `min-h-[54px]` 입력·`rounded-lg` 버튼·`rounded-xl` 카드, 부분 미입력 배너 대상 일치, `text-xs` → `text-sm` 상향.
- `src/app/(broker)/broker/w/im/_components/im-workspace-types.ts`: 사진 동기화 상태(`ImPhotoSyncStatus`), `fingerprint`, `buildPhotosPayloadDetailed`, 원본 파일명/비공개 표식 차단(`caption: ""`, `buildBasicImSlides`), 모호 파일명 `general`(미분류) 기본값.
- `src/app/(broker)/broker/w/im/_components/ImEditorPanels.tsx`: `미분류` 표기, `01 · 표지로 사용 중` 배지, `위로`/`아래로`/`★ 표지로 지정` 순서 제어, 보조 카테고리 드롭존 접힘, PPTX 슬라이드 계산 정합화(`extCount >= 2 && nonExtCount >= 2 ? 2 : 1`) 및 v2.5 컨트롤 100% 보존.
- `src/app/(broker)/broker/w/im/_components/ImBottomActionBar.tsx`: `media_publish` 단계 `defaultExportOpen=false`, 주 실행 버튼 `min-h-[56px] rounded-lg`, 보조 버튼 `min-h-[48px] rounded-lg`.
- `src/app/(broker)/broker/w/im/_components/ImPreviewPane.tsx` & `ImSlideVisualCard.tsx`: 4장 초과 사진 배지(`im-mobile-photos-overflow-indicator`), Slide 6 상단 배지 인라인 배치(Row 0 금액 가림 해소).
- `src/app/(broker)/broker/w/im/page.tsx` & `_hooks/useImServerHydration.ts`: 사진 실패 재시도/제외·중복 스킵·`blob:` 해제·인덱스 Undo(`latestPhotoEntriesRef`), 탭 전환 시 팬텀 PATCH/프로필 재조회 차단(`applyItemToFormState` 의존성 분리 및 `hydratedProfileForUserRef` 가드).

### Phase 3: 전역 디자인 시스템 & 4대 업무 공간 (`A17`–`A20`)
- `src/app/globals.css` & `src/components/workspace/tokens.ts`: 고정 px 역할별 반경(`--radius-sm: 4px`, `md: 8px`, `lg: 10px`, `xl: 12px`, `2xl: 14px`, `3xl: 16px`), 대기 입력 테두리 `#64748B`(hover `#334155`, focus `#1D4ED8`), `WORKSPACE_TOUCH_TARGETS.core` (`53px`), amber 대기 토큰.
- `src/app/(broker)/broker/_components/BrokerHome4Doors.tsx`: 4대 업무 카드 그라데이션·그림자 제거, `rounded-xl`, `min-h-[68px]`(내부 링크 `min-h-[53px]`), `home-resume-primary-link` `min-h-[56px] rounded-lg flex-wrap` 적용으로 390×844 @21px 첫 화면 75% 이내 수납.
- `src/components/workspace/EditorPrimitives.tsx` & `WorkspaceShell.tsx`: `EditorSectionCard` `headerAction` 및 `WorkspaceShell` `ws-editor-header-actions`에서 `shrink-0` 제거 → `flex-wrap min-w-0 max-w-full`(육안 감사에서 발견한 뉴스레터 390px @21px 헤더 `[복제·삭제]` 우측 잘림 해결).
- `src/components/broker/deal-card/PreSendConfirmationSheet.tsx`, `DealCardListColumn.tsx`, `DealCardEditorColumn.tsx`: 하단 복사·공유 버튼에 `현재 공개본 vN` 맥락 표기·`min-h-[56px] rounded-lg`, 목록 딜카드·미변환 메모 집계 구분.
- `src/components/magazine-editor/DealSlotAssigner.tsx`, `NewsletterContentStepPanel.tsx`, `src/app/(broker)/broker/magazine-editor/page.tsx`: `text-[15px]` → `text-base`, `선택 N/6`, 중복 제목 단서 통합, `<=280px` 후보 카드, 카탈로그 로딩·재시도 연동.
- `src/app/(broker)/broker/w/inbox/_components/InboxListColumn.tsx`, `InboxEditorColumn.tsx`: 상단 압축, 중복 `inbox-filtered-visible-count` 및 반복 `15회` 제거.

---

## 3. 수정 전후 실측값 대조 (DOM · 시각 · 명도 대비)

| 지표 | 감사 기준선 (`docs/CREDeal_UX_R3/evidence/*.json`) | 수정 후 실측 (`evidence/dom/r3-browser-metrics.json`) | 판정 |
| :--- | :--- | :--- | :--- |
| 홈 4대 업무 하단 (`390×844 @21px`) | 75% 초과 (633px 초과 노출 밀림) | `lastDoorBottom: 610px` (`foldRatioPct: 72.3% <= 75%`), `overflowPx: 0` | PASS |
| 홈 4대 업무 버튼 높이 / 반경 | 과도한 라운딩·그라데이션 혼재 | 각 `53px` 이상 (`width: 152`), `radiusPx: 12`, `quickMemoH: 53`, `resumeLinkH: 56`, `resumeRadiusPx: 10` | PASS |
| 홈 명도 대비 (`@21px`) | 대비 미흡 요소 존재 | `titleOnWhite: 16.83` (>=5.5), `resumeBtnTextOnBg: 6.46` (>=5.5) | PASS |
| 홈 `360×800 @21px` 잘림 | 이어하기 CTA 가로 잘림 | `overflowPx: 0`, `resumeOverflowPx: 0` | PASS |
| IM 모바일 렌트롤 (`390×844 @21px`) | `>=16px` 과라운딩·하단 입력 배치 | `depositRadiusPx: 8`, `rentRadiusPx: 8`, `depositH: 54`, `rentH: 54`, `overflowPx: 0` | PASS |
| IM 사진 탭 진입 (`390×844 @21px`) | 반출 패널 열림·추가 버튼 가림 위험 | `exportOpenByDefault: false`, `+ 사진 추가` 5점 히트테스트 `[true,true,true,true,true]` (`49,436,292×60`), 탭 전환 팬텀 PATCH `0` | PASS |
| 뉴스레터 후보 27건 (`390×844 @21px`) | 21px 미확대·카드 과대·잘림 | `candidateCount: 27`, `firstCardHeightPx: 263` (<=280), `titleFontPx: 22.3125` (>=19), `collapseRightPx: 281` (<=390), `overflowPx: 0` | PASS |
| 고객 소통함 익명 6건 (`390×844 @21px`) | 첫 화면 목록 미노출·중복 합계 | `anonRowCount: 6`, `firstRowTop: 674` (<844), `todoCountText: "⚡ 오늘 할 일0"`, `overflowPx: 0` | PASS |

육안 감사 스크린샷(`evidence/visual/`, `evidence/artifacts/`) 11종(`r3-home-390-21.png`, `r3-home-360-21.png`, `r3-home-1440-17.png`, `r3-im-rent-580-pc-1440.png`, `r3-im-rent-mobile-390-21.png`, `r3-im-photo-390-21.png`, `r3-news-27-390-21.png`, `r3-inbox-anon-390-21.png`, `r3-pdf-slide1-cover.png`, `r3-pdf-slide6-580.png`, `r3-pdf-slide6-950.png`) 전수 확인 완료.

---

## 4. 자동화 테스트 · 빌드 · 최종 산출물 검증 결과

모든 검사는 **최종 소스(`src/`·`e2e/`) 수정 완료 후** 실행·수집한 결과다.

| 검사 구분 | 실행 명령/범위 | 결과 | 로그 파일 |
| :--- | :--- | :--- | :--- |
| R3 단위·계약 Vitest | `reaudit-r3-rentroll.test.tsx`, `reaudit-r3-im-photos-autosave.test.tsx`, `reaudit-r3-design-and-surfaces.test.tsx` | **3 files, 19 tests PASS** | `evidence/tests/vitest-r3.log` |
| R2 비회귀 Vitest | `src/tests/**/*reaudit-r2*.test.*` (13개 파일) | **13 files, 57 tests PASS** | `evidence/tests/vitest-r2.log` |
| Clickthrough 통합 Vitest | `src/tests/**/*clickthrough*.test.*` (8개 파일) | **8 files, 64 tests PASS** | `evidence/tests/vitest-clickthrough.log` |
| IM v2.5 보존 Vitest | `src/tests/**/*phase-c*.test.*` (4개 파일) | **4 files, 22 tests PASS** | `evidence/tests/vitest-im-v25.log` |
| 토큰·렌트롤 가드 Vitest | `design-tokens-guard.test.ts` (9) + `reaudit-r3-rentroll.test.tsx` (7) | **2 files, 16 tests PASS** | `evidence/tests/vitest-guards.log` |
| TypeScript 정적 검사 | `npx tsc --noEmit` | **exit 0 (0 errors)** | `evidence/tests/tsc-app.log` |
| Next.js 프로덕션 빌드 | `NEXT_DIST_DIR='.next/r3-build' npx next build --webpack` | **exit 0 (성공)** | `evidence/tests/next-build-webpack.log` |
| R3 Chromium 물리 E2E | `e2e/reaudit-r3-browser-physics.auth.spec.ts` (`E2E_PORT=3180`) | **6 passed (auth + R3-PHY-1..5)** | `evidence/tests/playwright-r3.log` |
| R2 Chromium 비회귀 E2E | `e2e/reaudit-r2-browser-physics.auth.spec.ts` (`E2E_PORT=3180`) | **6 passed (auth + R2-PHY-1..5)** | `evidence/tests/playwright-r2-nonregression.log` |
| PPTX 산출물 생성·누출 검사 | `src/tests/unit/pptx/reaudit-r3-artifacts.test.ts` | **1 file, 1 test PASS** | `evidence/tests/vitest-r3-artifacts.log` |
| PDF 바이너리 누출 스캔 | `src/tests/unit/pptx/reaudit-r3-verify-pdf-artifacts.test.ts` | **1 file, 1 test PASS** | `evidence/tests/vitest-r3-verify-pdf.log` |

### 최종 PPTX · PDF 바이너리 검증 (`evidence/artifacts/r3-artifacts-report.json`)
- `r3-dA-580.pptx`: `1,104,793 bytes`, `9`슬라이드, `deposit=8500;monthlyRent=580`, `scanOk: true` (`hits: []`), SHA-256 `510761fc37057dde0a1e169e709aece83eb927ebeadad956e4d90aece5081932`
- `r3-dA-950.pptx`: `1,104,780 bytes`, `9`슬라이드, `deposit=13000;monthlyRent=950`, `scanOk: true` (`hits: []`), SHA-256 `bed8ea632512ae811e29ad09ec8aa5376413ebcd9d8302589aba472a9a7f60f9`
- `r3-dA-580.pdf`: `663,740 bytes`, `9`페이지(`%PDF-`), `scanPdfBufferForLeaks` 유출 0건, SHA-256 `440ff027bd3d208611aaa1b98c1b4631f2dd97b55c55d0904f1775a917e78974`
- `r3-dA-950.pdf`: `663,877 bytes`, `9`페이지(`%PDF-`), `scanPdfBufferForLeaks` 유출 0건, SHA-256 `cb29d22a95f93deea071c271c801699cb59334492d15f281871868e7a4`

---

## 5. 미해결·미실시 항목 및 배포 판단

- **PASS (`A01`–`A20`)**: 3대 P0 차단 결함, IM 렌트롤·사진·자동저장 UX, 홈/뉴스/소통함/딜카드 전역 시각 체계 및 대비·반경·터치 타겟 기준 모두 자동화 시험과 Headless Chromium 실브라우저 실측을 통과.
- **NOT_RUN (`A21`)**: 60~69세 현업 중개사 5명×2회차 대면 비교 실험(2초 회상·10초 내 첫 메모 도달)은 실제 참가자 코호트가 없어 미실시.
- **BLOCKED (`A22` 실물 카카오톡 인앱 브라우저)**: 동일 매물의 격리 계층 왕복(금액 정정 → PPTX/PDF 바이너리 → 비로그인 `/dc/[id]` 수신 → 승인/차단 → 홈 배지 동기화)은 JSDOM·Headless Chromium에서 모두 검증됐으나, **실기기 모바일 카카오톡 인앱 WebView 실물 확인은 물리 단말 미제공으로 차단(`BLOCKED`)**.
- **잔존 위험**: ① 실기기 iOS/Android 소프트 키보드(`visualViewport`) 올라온 상태에서의 `360×800`/`375×660` 실입력 체감, ② 실제 카카오톡 인앱 브라우저 공유·파일 열기 동작, ③ `A21` 60대 중개사 무안내 과업 성공률 미측정.
- **배포 판단**: **A01–A20 코드·브라우저 기준 충족 / 스테이징·실기기 최종 검수 조건부 배포 가능 (`A22` 카카오톡 인앱 실물 확인 완료 전 무검수 운영 즉시 배포는 보류 권고)**.
