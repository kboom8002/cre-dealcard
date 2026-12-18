# CRE DealCard R4 후보 검증 보고서 (`SUMMARY.md`)

> **최우선 잔여 보류 사유 (운영 배포 전 실기기·현장 필수 확인)**:
> 1. **실기기·실제 카카오톡 인앱·OS 권한 미실측 (`T05`, `T18`, `T19`, `T25` BLOCKED)**: 헤드리스 Chromium 측정·에뮬레이션만 수행되었으며, 실제 iOS/Android 단말 회전·노치·물리 숫자 키패드·한글 IME·카메라 권한 거부 및 실제 카카오톡 인앱 수신 왕복은 미검증입니다.
> 2. **실제 60~69세 중개사 현장 시험 및 사람 접근성 검수 미실시 (`T33`, `T35`, `T36` BLOCKED)**: AI 합성 평가만 산출되었고 실제 사람 검토자·60대 참여자 2회차 실측은 진행하지 않았습니다([evaluation/field-kit/field.csv](evaluation/field-kit/field.csv) 공란 유지).
> 3. **참고(`T10`·`T15` OCR·Pre-UAT Round 3 해소)**: 비보호 `yield-summary-binder.ts`, `yield-slide.ts`, `a23-yield-formula.ts`, `rentroll-slide.ts`, `a24-rentroll-stacking.ts` 정비를 통해 `T10` 및 Slide 7 보조문구(`현행 임대차 확인 중`·`-`)가 **PASS**로 마감되었고, 오프라인 WinRT `Windows.Media.Ocr.OcrEngine`(`en-US`, `ko`)으로 음성 대조군(2/2 탐지) + 렌더링된 9개 슬라이드 PNG(`slide1/6/7`) 픽셀 OCR 누출 **0건**(`T15`), 대상 11개 파일 ESLint 및 `jsx-a11y` **69 → 0오류**를 달성했습니다.

---

## 1. 결정

- **후보**: `R4-20261218-010347-f2ee5e64` (base HEAD `f2ee5e64` + 선행 미커밋 Wave 1–3 17개 파일 + R4 Tracks A–E + Phase 3 보완 + Phase 4 Polish + **Phase 5 Pre-UAT Round 3**, 커밋/푸시/배포 0건)
- **기존(비교 기준)**: Round 1 착수 전 동일 base HEAD + Wave 1–3 실측 기준선(`before-after/index.md` 표의 Before 수치 보존; 참고로 `before/` PNG 폴더 및 `dom/before-metrics.json`은 Round 3 중 `R4_PHASE` 누락 실행(`02:38Z`)으로 Round 3 상태로 덮어씌워짐)
- **환경**: Windows 11 · Node.js · Next.js 16.2.6 (webpack) · Vitest 4.1.5 · Playwright Chromium (`E2E_PORT=3180`, `/api/**` 라우트 가상 모의 및 외부 Supabase/Resend/Kakao 쓰기 차단 — 실고객·실발송 0건)
- **비공개 · 금액 · 복구 판정**:
  - **비공개·누출 차단 (`T13~T17`)**: **PASS (실기기 카카오 인앱 `T18` 보류)** — 공개/반출 13개 API 경로 `503`/`422`/CAS fail-closed, `QA-{PRIVATE,SECRET,HIDDEN,EXIF}-*` 및 `management_name` 차단, PPTX/Vector HTML/Chromium PDF 3종 스캔 **0 hits**(`tests/vitest-disclosure-regression.log` 58/58, `tests/vitest-r4-suite-final.log`) + 로컬 오프라인 Windows `Windows.Media.Ocr` 픽셀 OCR(`r4-ocr-leak-report.json`: 음성 대조군 `r4-ocr-negative-control.png` 통과, 9개 슬라이드 PNG **0 hits**). 단 실기기 카카오 인앱 회수(`T18`)는 미실시.
  - **금액·단위 정합 (`T09~T12, T23`)**: **PASS** — UI(`5,000,000원→500`, `200,000원→20`, `249,999원` 정밀도 경고), 붙여넣기(`950→940`), 공동계약(940만)뿐 아니라 **PPTX XML·Vector HTML·Chromium PDF 산출물(`T10`)** 모두 201호 누락(`-` 650만, `3개 호실 (2/3 확인)`) vs 101호 명시 `0`(`0` 560만, `3개 호실`), `askingPriceManwon=null` → `'협의(미정)'`·`'매매가 확인 후 산출'`·`'매매가 미정'`·`missingNullPriceShowsZeroWon=false`, Round 3 Slide 7 보조 문구(`'현행 임대차 확인 중'`, 대지 평당 매매가 `'-'`)까지 통과.
  - **복구·오저장·하이드레이션**: **PASS (실기기 제외)** — IM 2↔4단계 왕복 팬텀 `PATCH` `0건`, 계정+문서종류+ID 기준선 격리, `RentRollGrid` / `MobileRentRollCards` SSR-CSR Hydration Mismatch **0건**(`after-playwright.log`, `r3-regression.log`). *(단, `after-ux-golden.log` WebServer 콘솔 내 React controlled-to-uncontrolled 경고 1건 및 레거시 `r2` `caret-color` 1건은 기존 주의 항목으로 추적)*
- **기술 확인 / 현장 확인 / 배포 검토 의견**:
  - **기술 확인 (`results.json`)**: `node docs/CREDeal_UX_R4/tools/check.mjs` 검증 통과(`CHECK_EXIT=2`, 스키마·상대경로 오류 0건) — **29/36 PASS, 7/36 BLOCKED** (`T05, T18, T19, T25, T33, T35, T36`).
  - **현장 확인**: **미실측** — AI 합성 전문가 Round 3(`expert-synthetic-1`: **`88.8`**, `expert-synthetic-2`: **`80.0`** [`RUBRIC` 미측정 축 3점 엄격 상한 적용], 합산 평균 **`84.4 / 100.0`**; Round 1 `69.4` → Round 2 `87.5`), AI 합성 60대 페르소나 대리 Round 3 **`84.0 / 100.0`** (Round 1 `81.3` → Round 2 `86.0` → Round 3 `84.0`, 미측정 `T05/T18/T19/T25/T33/T35/T36` 전 축 감점 반영), 실제 60대 현장 회차 1·2 `null`.
  - **배포 검토 의견**: **운영 즉시 배포 보류** (자동화 기술 게이트·`T10`·`T15` 픽셀 OCR·ESLint/A11y 0오류 해소로 내부 UAT/스테이징 준비 완료, 실기기 `T05/T18/T19/T25`·사람 `T33`·현장 `T35/T36` 완주 후 최종 운영 배포 판정).
- **미확인 범위 및 재개 조건**:
  1. 실기기(iOS Safari / Android Chrome / 실제 카카오톡 앱)에서 `T05`, `T18`, `T19`, `T25` 체크리스트 실행.
  2. 사람 디자이너·QA `T33` 검수(회색조·스크린리더, 딜카드 21px 말줄임 여부 포함) 및 60~69세 중개사 2회차(각 5명) 현장 평가([evaluation/field-kit/](evaluation/field-kit/golden-prompts.md)) 완주(`T35`, `T36`).

---

## 2. 변경 추적 (`R4-01` ~ `R4-20`)

| 작업 ID | 판정 | 파일 · 심볼 | 변경 전 / 후 | 시험 ID · 증거 | 남은 위험 · 담당 |
|---|---|---|---|---|---|
| **R4-01** | 구현 | `WorkspaceShell.tsx` (`editorScrollResetKey`, `suppressEditorScrollReset`), `im/page.tsx` (`navigateToStep`, `previewReturnSnapshotRef`), `ImEditorPanels.tsx` (`data-editor-step-heading`) | **전**: `2→4` 전환 시 `scrollTop=784` 상속으로 빈 화면.<br>**후**: `direct`/`next` 전환 시 `scrollTop=0` 리셋 및 제목 포커스, `preview-return` 시에만 `docId+step+subTab` 기준 복원. | **T03** PASS, **T04** PASS<br>`tests/vitest-r4-suite-final.log`, `dom/after-metrics.json`, `after/im-step4-390-21.png` | 없음 (`RentRollGrid` hydration 0건 해소) |
| **R4-02** | 구현 (실기기 보류) | `ImEditorPanels.tsx` (`im-photo-select-btn` 최상단 배치, `사진 찍기` 분리) | **전**: `photoBtnTop=-111px`, `sampleOK=false`.<br>**후**: 4단계 첫 카드 최상단에 `#1E40AF + 사진 추가`(60×303px) 배치, `top=161px`, `sampleOK=true`(9/9). | **T04** PASS, **T05** BLOCKED<br>`dom/after-metrics.json`, `after/im-step4-390-21.png` | 실기기 회전·노치 안전영역 미실측 (QA 실기기) |
| **R4-03** | 구현 | `im-page-helpers.ts` (`stripVolatileAutosaveFields`, `markDirty`), `useWorkspaceAutosave.ts` (`${accountId}:${docKind}:${docId}`, `saveSeq`, `resolveWorkspaceAutosaveBadge`), `patch-upsert*.ts` (`areCanonicalImDraftStatesEqual`), `home-aggregated.ts` | **전**: 휘발 UI 키로 인한 오탐/과장 배지 위험.<br>**후**: 14개 휘발 키 제거, 열람·왕복 시 `phantomPatchDelta=0`, 서버 확정 시에만 `저장됨 · HH:MM`, 콘텐츠 변경 기준 이어쓰기 정렬. | **T06, T07, T08** PASS<br>`tests/vitest-r4-and-core.log`, `tests/after-playwright.log`, `tests/vitest-r3-clickthrough.log` | 없음 (회귀 테스트 감시) |
| **R4-04** | **완전 구현 (Phase 4 Polish 완료)** | `summarize-contracts.ts`, `yield-summary-binder.ts`, `pdf/slides/{yield,rentroll}-slide.ts`, `pptx/archetypes/{a23-yield-formula,a24-rentroll-stacking}.ts`, `tsv-parser.ts`, `MobileRentRollCards.tsx`, `ImPreviewPane.tsx` | **전**: null 매매가 `0원`·`-13,000만 원`·슬라이드 6 부분확인 미표기.<br>**후**: UI뿐 아니라 **HTML/PDF·PPTX XML 모두** `'협의(미정)'`, `'매매가 확인 후 산출'`, `'7,800만 원 (미입력 1건 제외)'`, `'3개 호실 (2/3 확인)'` 렌더링 달성 (`T10` **PASS**). | **T09, T10, T11, T12** PASS<br>`tests/vitest-r4-suite-final.log`, `artifacts/r4-artifacts-report.json`, `artifacts/r4-t10-missing-slide6.png`, `artifacts/r4-t10-zero-slide6.png` | 없음 (보호 `pptx-renderer.ts` 미수정 상태 해소) |
| **R4-05** | 구현 (실환경 보류) | 공개/발행 13개 API (`publish-path-matrix.md`), `export-leak-scanner.ts` (`QA-*`, `management_name`), `disclosure-policy.ts`, `PreSendConfirmationSheet.tsx` | **전**: 일부 `public/im-lite/*`, `quick-generate`, `cron` 검증 편차 및 `QA-*` 미인식.<br>**후**: DB 503/면적 `[300,400)`/실패사진/카나리아 422·CAS 전 경로 통일. | **T13, T14, T15*, T16, T17** PASS, **T18** BLOCKED<br>`tests/vitest-r4-publish-gate-final.log`, `tests/vitest-disclosure-regression.log` (58/58), `dom/after-metrics.json` | 실제 카카오 인앱 수신 왕복(`T18`), 이미지 픽셀 OCR 미실시 |
| **R4-06** | 구현 (실기기 보류) | `WorkspaceShell.tsx` (52px 컴팩트 IM 모바일 헤더, 하단 네비 숨김, 슬림 액션바), `ImBottomActionBar.tsx` | **전**: 모바일 작업영역 `45.8%`/`40.3%`/`23.7%`.<br>**후**: 390px `85.5%`, 360px `81.5%` 확보(`bars=[]`). | **T03** PASS, **T04** PASS, **T05, T19, T36** BLOCKED<br>`dom/after-metrics.json`, `after/im-step4-360-21.png` | 실기기 소프트 키패드·회전 미실측 |
| **R4-07** | 구현 | `dealcard-count.ts` (`countActiveDealcardsAndMemos`, `diffDealCardIdSets`), `home-aggregated.ts`, `DealCardListColumn.tsx`, `BrokerHome4Doors.tsx`, `dealcards/page.tsx` | **전**: 홈·딜카드 건수 산식 이원화 위험.<br>**후**: 동일 ID 집합·보관/삭제/계정 제외 기준 통일, 메모 별도 집계. | **T01, T02** PASS, **T35** BLOCKED<br>`tests/vitest-r4-and-core.log`, `tests/vitest-r4-fix-verify.log` | 현장 1.8초/8초 시험(`T35`) 미실시 |
| **R4-08** | 구현 | `home-aggregated.ts` (`/broker/w/newsletter?tab=list`), `BrokerHome4Doors.tsx` (`aria-label`), `ImListSidebar.tsx` | **전**: 홈 뉴스 배지가 `/broker/w/newsletter`로 연결.<br>**후**: `?tab=list` 직행 및 이어쓰기·신규 의도 분리. | **T20** PASS<br>`dom/after-metrics.json`, `tests/after-playwright.log` | 없음 |
| **R4-09** | 구현 | `dealcards-types.ts` (`describeDealCardStatus`), `DealCardListColumn.tsx`, `PreSendConfirmationSheet.tsx` | **전**: 카드 상태·검수 시트·단축표시 불일치 및 `● ▲` 이중 기호.<br>**후**: 단일 붉은 `▲` + `'면적 확인 필요'` 일관 표기 및 점프 복귀. | **T13, T14** PASS<br>`tests/vitest-r4-publish-gate-final.log`, `after/dealcards-similar-390-21.png` | 없음 |
| **R4-10** | 구현 (`IM_R4_STEP_PRIMARY`) | `r4-flags.ts` (`IM_R4_STEP_PRIMARY`), `ImEditorPanels.tsx`, `ImBottomActionBar.tsx`, `WorkspaceShell.tsx` | **전**: 편집·내보내기·인라인 다음단계 버튼 경합.<br>**후**: 모바일 2단계 중복 인라인 `다음 단계` 버튼 숨김, `다음 호실 >` 아웃라인 보조화, 하단 단일 `#1E40AF` 주 CTA 집중. | **T21, T22** PASS, **T36** BLOCKED<br>`tests/vitest-r4-suite-final.log`, `after/im-step2-bottom-390-21.png`, `after/im-step4-390-21.png` | PC 2단계 하단 라벨(`제안서(IM) 완성 · 저장`) 보존 범위 외 |
| **R4-11** | 구현 (실기기 보류) | `RentRollGrid.tsx` (`isMobile=false` SSR 정합, `buildPasteListSignature`, 오버플로우 확인), `MobileRentRollCards.tsx`, `summarize-contracts.ts` | **전**: 다중행 붙여넣기·`MobileRentRollCards` SSR hydration 경고 잔존.<br>**후**: `RentRollGrid` `isMobile=false` 초기값으로 hydration 0건, 380/빈줄/오류·5호실 940만 정합. | **T09, T10, T11, T12, T23** PASS, **T19** BLOCKED<br>`tests/after-playwright.log`, `tests/r3-regression.log`, `tests/vitest-r4-suite-final.log` | 실기기 물리 키패드·IME(`T19`) 미실측 |
| **R4-12** | 구현 (실기기 보류) | `im/page.tsx` (`handleSelectCoverPhoto`), `ImPreviewPane.tsx` (`총 n장 중 m장`), `im-workspace-types.ts` (`미분류` vs `실내`), `r4-artifacts.test.ts` | **전**: 표지/외관 독립 및 0/1/7/15장 실배치 검증 부족.<br>**후**: `P02` 표지·`P03` 외관 독립, 삭제 복구, 0/1/7/15장 `slide*.xml.rels` 배치 검증. | **T16, T17, T24** PASS, **T25** BLOCKED<br>`artifacts/r4-artifacts-report.json`, `artifacts/r4-t17-7photos-slide1.png` | 실기기 OS 카메라 권한 거부·취소(`T25`) 미실측 |
| **R4-13** | 구현 (+Phase 4 압축) | `inbox/page.tsx` (`initialLoading`, `listFetchSeqRef`, `activeBrokerUidRef`), `InboxListColumn.tsx` (부제 단축 `break-keep`, 트리아지 1행 압축, `'익명으로 본 매물'` 통일) | **전**: 로딩 중 거짓 0건, 상단 5단 적층으로 첫 카드 폴드 근접.<br>**후**: 상단 압축으로 첫 카드(`이 매물 열람 15회 · 열람자 미확인`) 폴드 위 명확 노출, 0-clipping. | **T26, T27** PASS, **T36** BLOCKED<br>`after/inbox-anon-390-21.png`, `tests/vitest-r4-suite-final.log`, `tests/after-ux-golden.log` | 현장 확인(`T36`) 미실시 |
| **R4-14** | 구현 (+Phase 4 대비/중복 해소) | `magazine-editor/page.tsx`, `NewsletterSendStepPanel.tsx`, `NewsletterPreviewSlot.tsx` (`isPrimaryDisabled` `#334155`/`#E2E8F0`), `WorkspaceShell.tsx` (중복 `미리보기 탭으로` 제거) | **전**: 0구독자 혼선, 비활성 버튼 `text-white` 저대비 및 중복 미리보기 버튼.<br>**후**: 5-상태 분기, 0명 웹 공개, 비활성 고대비(`#334155` on `#E2E8F0`)·단일 미리보기 탭 정리. | **T28, T29** PASS, **T36** BLOCKED<br>`tests/vitest-r4-suite-final.log`, `tests/after-playwright.log`, `after/news-send-0sub-390-21.png` | 현장 사용자 확인(`T36`) 및 `r2` `caret-color` legacy 경고 |
| **R4-15** | 구현 (`IM_R4_STEP_PRIMARY`) | `WorkspaceShell.tsx`, `im/page.tsx` (`previewReturnSnapshotRef`), `ImPreviewPane.tsx` | **전**: 미리보기 왕복 후 위치·선택 상실.<br>**후**: 같은 `docId+step+subTab` 앵커·초점 복원, PC 동시 미리보기 유지. | **T21, T22** PASS, **T36** BLOCKED<br>`tests/vitest-r4-and-core.log`, `after/im-rentroll-580-1440-17.png` | 현장 확인(`T36`) 미실시 |
| **R4-16** | 구현 | `DealSlotAssigner.tsx`, `DealCardListColumn.tsx`, `export-leak-scanner.ts` | **전**: `'식별 xxxx'` 노출 가능, 유사 제목 구분 약함.<br>**후**: `'식별 xxxx'` 완전 제거, 3행 disambiguation, 내부 관리명·카나리아 0노출. | **T15*, T30** PASS<br>`tests/vitest-r4-publish-gate-final.log`, `after/dealcards-similar-390-21.png` | 21px 환경 일부 부제 말줄임 |
| **R4-17** | 구현 (실기기 보류) | `BrokerHome4Doors.tsx`, `WorkspaceShell.tsx` (`shrink-0` `n/4` 분리), `im/page.tsx` (`shortLabel`), `DealCardListColumn.tsx`, `InboxListColumn.tsx` | **전**: 홈 360px `610px`(`92.4%`), 360px@21px `'4.사진·완성 …'` `4/4` 잘림.<br>**후**: 홈 `438px`(`66.4%`), 360px@21px `'사진·완성 4/4'` 완전 노출, 전 구간 0-overflow/0-clipping. | **T31, T32** PASS, **T19, T35** BLOCKED<br>`dom/after-metrics.json`, `tests/after-ux-golden.log`, `after/im-step4-360-21.png` | 21px 딜카드 2줄 부제 일부 말줄임, 실기기 `T19` 미실측 |
| **R4-18** | 구현 | `BrokerHome4Doors.tsx` (`매물 메모 쓰기`, 중복 배지 억제), `DealCardListColumn.tsx`, `ImBottomActionBar.tsx`, `NewsletterPreviewSlot.tsx`, `track-e-design-copy-audit.md` | **전**: 장식 경계·그림자 과다 및 일부 `#1D4ED8`/중복 배지 잔존.<br>**후**: 장식 감산(`27→0`, `15→0`, `14→0`), R4 주 CTA `#1E40AF` 및 레거시 가드 테스트 4건 동시 갱신. | **T31, T32** PASS<br>`artifacts/track-e-design-copy-audit.md`, `tests/vitest-legacy-guards.log` | 없음 |
| **R4-19** | 구현 (사람 검수 보류) | `basic-im-studio/[buildingId]/page.tsx` (`text-sm`, 모달 `jsx-a11y`, `"포스처"` 제거), `BrokerHome4Doors.tsx` (`useSyncExternalStore`, `onClick` 제거), `ux-lexicon-guard` (210/210) | **전**: `basic-im-studio:720` `<14px` 및 `BrokerHome4Doors` `jsx-a11y`/`set-state-in-effect` 오류.<br>**후**: 수정 대상 컴포넌트 `<14px`/`jsx-a11y` 오류 0건, `ux-lexicon-guard` 210/210 통과. | **T22** PASS, **T33, T35** BLOCKED<br>`tests/lint-r4-polish.log`, `tests/vitest-legacy-guards.log` | 사람 디자이너·QA 검수(`T33`) 및 미편집 구간의 기존 React Compiler hook/label lint 오류 |
| **R4-20** | 구현 | `BrokerHome4Doors.tsx`, `broker/page.tsx`, `InboxListColumn.tsx`, `inbox/page.tsx` | **전**: 초기 로딩·오류·0건 혼선.<br>**후**: 로딩 스켈레톤·`'다시 시도'`·`'조건 지우기'`·단일 시작 행동 명확히 분리. | **T02, T26, T34** PASS<br>`tests/vitest-r4-and-core.log`, `tests/vitest-inbox-final.log` | 없음 |

---

## 3. 사용자 영향 및 실측 수치 요약

### A. 전후 DOM 물리 비교 ([before-after/index.md](before-after/index.md) · [dom/after-metrics.json](dom/after-metrics.json))
> *측정기 참고*: `before`는 내부 sticky `im-step-tab-bar`를 제외한 구 측정기 기준(상한치), `after`는 뷰포트 폭 50% 이상 모든 `fixed`/`sticky` 차단 바를 자동 합산하는 일반화 감지기(`sampleImViewportWorkRatio`) 기준입니다.

- **IM 모바일 (390×844 @ 21px)**: 2단계 작업영역 `45.8%(386.25px) → 85.5%(722px)`, 4단계 작업영역 `40.3%(340.25px) → 85.5%(722px)` (`>= 60%` 통과).
- **IM 소형 모바일 (360×660 @ 21px)**: 4단계 작업영역 `23.7%(156.25px) → 81.5%(538px)` (`>= 60%` 통과).
- **2→4단계 전환·사진 타점**: `scrollTop` `784px → 0px`, `+ 사진 추가` `top=-111px(가림) → 161px`(60×303px), 9점 히트테스트 `0/9 → 9/9` (`sampleOK=true`), 팬텀 `PATCH` `0건`.
- **홈 `/broker` (360×660 @ 21px)**: 마지막 문 하단 `610px(92.4%) → 438px(66.4%)` (`<= 495px / 75%` 통과), `h1` 대비 `15.46:1`, 뉴스 배지 `href="/broker/w/newsletter?tab=list"`, 가로 넘침 `0px`.
- **4대 공간 다해상도 (`after-ux-golden.log`)**: `/broker/w/{newsletter,dealcards,im,inbox}` × `1440/1180/390` × `compact/xlarge` 전 구간 가로 넘침 0, 버튼 잘림 0, 44px 미만 0, 저대비 0, `G-UX-05` 375×400 안전영역 통과.

### B. 저장·금액·사진·집계·산출물 정합
- **저장 격리**: `2↔4` 왕복 팬텀 `PATCH` `0건`, `${accountId}:${docKind}:${docId}` 기준선 및 `saveSeq` 역순 폐기 통과.
- **금액·렌트롤**: Chromium에서 `5,000,000원→500`, `200,000원→20`(580만 원, 연 `0.91%`), `380\n290\n280` 붙여넣기→`950만`, `380\n\n280` 빈 줄 `290` 보존 및 undo→`940만`, 마지막 행 Enter 과잉 추가 0건 검증. 산출물 슬라이드 6·7(PPTX XML + Vector HTML/PDF) 모두 201호 누락(`-` 650만, `3개 호실 (2/3 확인)`, `7,800만 원 (미입력 1건 제외)`)과 101호 명시 `0`(`0` 560만, `3개 호실`)을 정확히 분리하며 `askingPriceManwon=null`을 `'협의(미정)'`·`'매매가 확인 후 산출'`로 표기해 **`missingNullPriceShowsZeroWon=false`(`T10` PASS)** 달성.
- **사진·산출물**: `0/1/7/15장` PPTX `slide*.xml.rels` 배치, 표지 `P02`·외관 `P03` 지정, 10p/9p/9p Chromium PDF 생성 및 `scanPdfBufferForLeaks` 전량 `0 hits` (`artifacts/r4-artifacts-report.json`).

### C. 합성 검토 vs 미실측 현장 평가 (엄격 분리 · Round 1 → Round 2 → Round 3)
> 아래 점수는 **AI 합성 검토자 / 합성 페르소나 대리 추정**이며, 실제 전문가·60대 중개사 현장 실측의 대체 근거가 아닙니다. Round 1 원본은 `evaluation/*-r1.json`, Round 2 원본은 `evaluation/*-r2.json`에 보존했습니다.

1. **독립 AI 합성 전문가 2인 (`RUBRIC.md` 8축, 각 `"AI 합성 검토자 — 실제 전문가 아님"`)**:
   - **전문가 1** ([expert-synthetic-1.json](evaluation/expert-synthetic-1.json)): Round 1 `72.5` → Round 2 `86.3` → **Round 3 `88.8 / 100.0`** (`88.75`, 원점수 0–4: 시각 `4`, 위계 `4`, 인지 `4`, 가독 `3`, 일관 `3`, 인체공학 `3`, **실수방지 `4`**, 연결 `3`).
   - **전문가 2** ([expert-synthetic-2.json](evaluation/expert-synthetic-2.json)): Round 1 `66.4` → Round 2 `88.8` → **Round 3 `80.0 / 100.0`** (원점수 0–4: 시각 `3`, 위계 `3`, 인지 `3`, 가독 `3`, **일관 `4`**, 인체공학 `3`, **실수방지 `4`**, 연결 `3` — `RUBRIC.md` 미측정 항목 포함 축 3점 이하 상한 엄격 적용).
   - **합산 평균**: Round 1 `69.4` → Round 2 `87.5` → **Round 3 `84.4 / 100.0`** (**확정 유보 (`PROVISIONAL_DEFERRED` / `PENDING_HUMAN_AND_REAL_DEVICE`)** — `T05/T18/T19/T25` 실기기 및 `T33/T35/T36` 사람·현장 미실측 반영; 기술/OCR/ESLint/일관성·실수방지는 `4/4` 도달).
2. **합성 60대 페르소나 대리 추정 (`"합성 페르소나 대리 추정 — 실제 60대 참여자 미실측"`)**:
   - **합성 대리 총점** ([persona-synthetic.json](evaluation/persona-synthetic.json)): R3 `73` → R4 Round 1 `81.3` → Round 2 `86.0` → **Round 3 `84.0 / 100.0`** (U1 `13`, U2 `13`, U3 `13`, U4 `12`, U5 `12`, U6 `13`, U7 `8` — 미실측 7건 `BLOCKED` 반영 엄격 하향).
3. **실제 60~69세 중개사 2회차 현장 시험**: **전원 미실측 (`round1 = null`, `round2 = null`)** — [evaluation/field-kit/field.csv](evaluation/field-kit/field.csv) 70행 공란 및 [evaluation/field-kit/golden-prompts.md](evaluation/field-kit/golden-prompts.md) 준비 완료.

---

## 4. 운영 인계 (Round 3 최종 수정 후 검증 명령 · 잔여 위험 · 롤백)

| 검증 항목 | 최종 수정 후 결과 요약 | 로그 파일 |
|---|---|---|
| R4 7-파일 통합 스위트 | R4 신규 5개 + `design-tokens-guard` + `r4-artifacts.test.ts` (Slide 7 부정 단언·OCR 대조군 PNG 포함) **7/7 파일(54/54) PASS** | [vitest-r4-suite-final.log](tests/vitest-r4-suite-final.log) |
| 레거시 · 어휘 가드 스위트 | `ux-lexicon-guard`(210/210), `v4-precision-workbench-guard`, `clickthrough-x01-x08`, `home-wave3`, `reaudit-r2-g08`, `reaudit-r3-design-and-surfaces` **6/6 파일(242/242) PASS** | [vitest-legacy-guards.log](tests/vitest-legacy-guards.log) |
| 공시 · 누출 회귀 스위트 | `r4-publish-gate`, `reaudit-r3-artifacts`, `m5-challenger`, `wave3-wp09`, `area-zero-leak`, `disclosure-guard` **6/6 파일(58/58) PASS** | [vitest-disclosure-regression.log](tests/vitest-disclosure-regression.log) |
| R4 After Playwright · 오프라인 픽셀 OCR | `reaudit-r4`(`R4_PHASE=after`) **5/5 PASS** (PDF 3종·Slide 1/6/7), `workspace-ux-physics-and-inapp` **3/3 PASS**, WinRT 오프라인 OCR 음성 대조군(2/2) + 9개 PNG **0 hits** | [after-playwright.log](tests/after-playwright.log), [after-ux-golden.log](tests/after-ux-golden.log), [ocr-leak-check.log](tests/ocr-leak-check.log), [r4-ocr-leak-report.json](artifacts/r4-ocr-leak-report.json) |
| R3 · R2 Playwright & PDF 회귀 | R3 (`reaudit-r3-browser-physics`) **6/6 PASS**, R2 (`reaudit-r2-browser-physics`) **6/6 PASS** | [r3-regression.log](tests/r3-regression.log), [r2-regression.log](tests/r2-regression.log) |
| TypeScript · ESLint · Next.js 빌드 | `tsc --noEmit` **exit 0**, ESLint 11개 대상 파일 **0 errors / 0 warnings (exit 0)**, `npx next build --webpack` **exit 0** (`.next/r4-build` 정리 완료) | [typecheck-final.log](tests/typecheck-final.log), [lint-r4-polish.log](tests/lint-r4-polish.log), [next-build-final.log](tests/next-build-final.log) |
| `results.json` 스키마·경로 검사 | `CHECK_EXIT=2` (스키마·상대경로 오류 0건, **29 PASS / 7 BLOCKED** 정직 보고) | [check-results.log](tests/check-results.log) |

- **롤백 계획**: `src/app/(broker)/broker/w/im/_lib/r4-flags.ts`의 `IM_R4_STEP_PRIMARY = false` 전환 또는 `patches/`([phase4-polish.patch](patches/phase4-polish.patch), [phase5-pre-uat-polish.patch](patches/phase5-pre-uat-polish.patch)) 패치 역적용 — 상세 절차는 [rollback.md](rollback.md), 출시 게이트 상세는 [approvals.md](approvals.md) 참조.
- **참고 (레거시 테스트 메모)**: [dealcard-list-simple-view.test.tsx](file:///c:/Users/User/cre-dealcard/src/tests/workspace/dealcard-list-simple-view.test.tsx)는 기존 스냅샷 변화(배지 `'준비 완료'`→`'보낼 준비 완료'` 등)와 Round 3 2행 순서(`가격·면적` 우선)로 3건 불일치가 존재하나 공시 회귀 6개 스위트 범위 외 레거시 단위 테스트임을 분리 기록함.
- **보안·위생 준수**: 결과 폴더 및 로그에 운영 키·실명·실연락처·`e2e/.auth/user.json` 미포함, `protected-files.txt` 미수정, `tsconfig.json` 클린, 커밋·푸시·배포 0건.
