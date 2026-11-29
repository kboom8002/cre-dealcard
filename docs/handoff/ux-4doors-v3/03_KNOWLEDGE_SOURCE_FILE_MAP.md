# 차기 세션 지식 소스 파일 세트 (Knowledge Source File Map — Tier 0 ~ Tier 4)

> **활용법**: 새 세션 시작 시 에이전트가 전체 레포지토리를 맹목적으로 탐색하며 컨텍스트 윈도우를 낭비하지 않도록, **읽어야 할 정확한 순서(Tier 0 → Tier 4)와 파일별 역할·주의사항**을 정의한 지식 지도입니다.

---

## Tier 0. 세션 시작 첫 턴 필독 헌법 & 현행 백로그 (병렬 Read 대상 · 약 45KB)

새 세션의 첫 번째 턴에서 아래 5개 문서를 병렬로 읽어 컨텍스트를 100% 복원합니다.

| 순서 | 파일 경로 | 역할 및 핵심 내용 |
|:---:|:---|:---|
| 1 | `.agents/AGENTS.md` | 배포 규칙 및 `.agents/rules/01~12` 모듈 인덱스 허브 |
| 2 | `.agents/rules/01-cre-lexicon.md` | **Rule 1~5**: 외부 노출 문서 페르소나 직접 표기 금지, CRE 표준 실무 용어, 비중복 렌더링, 임차인명 정책 |
| 3 | `docs/finaltest/UI_UX_PRINCIPLES_AND_3COL_ESSENTIALISM_GUIDE.md` | **현행 UI/UX 아키텍처 v2.0 전체 설계도** (`U-01~U-05`, `G-UX-01~06`, 실전 함정 4선: `rem` 터치 축소·AA 명도비·`21px` 슬림행·모바일 다중 푸터) |
| 4 | `docs/handoff/ux-4doors-v3/01_COGNITIVE_UXWRITING_ESSENTIALISM_RUBRIC.md` | **차기 고도화 3축 정량 루브릭** (인지과학 $4\pm1$ 청크·빈 목록 은닉 / 한국어 UX 라이팅 치환표 / 에센셜리즘 뺄셈 예산) |
| 5 | `docs/handoff/ux-4doors-v3/02_4DOORS_CURRENT_AUDIT_AND_BACKLOG.md` | **실화면 캡처 기반 4대 공간 병목 진단표 및 `CW-01 ~ CW-06` 실행 백로그** |

---

## Tier 1. 공통 프레임워크 · 어휘 · 인체공학 코어 SSOT (코드 수정 전 필독)

4대 공간 전체에 영향을 미치는 공통 계층입니다. 개별 공간을 고치기 전에 먼저 이 계층에서 용어와 셸 규칙을 정리합니다(`CW-01`).

| 도메인 | 파일 경로 | 핵심 심볼 / 불변 계약 |
|:---|:---|:---|
| **4대 공간 정체성** | `src/lib/ux/workspace-identity.ts` | `WORKSPACE_IDENTITY` (`magazine`, `dealcards`, `im`, `inbox`), 브랜드 키 `accentHex` vs 흰 글씨 WCAG AA 필(`#047857`, `#B45309`, `#1D4ED8`, `#BE185D`) 분리 유지 |
| **어휘·마이크로카피 SSOT** | `src/lib/ux/lexicon.ts` | `TERMS`, `POSTURE_LABELS`, `IM_POSTURE_LABELS`, `SAVE_STATE_LABELS`, `BANNED_UI_TERMS`, `scanRuntimeSurfaceLexicon` |
| **명도비·테마 토큰** | `src/lib/ux/wcag-contrast.ts`<br>`src/components/workspace/tokens.ts`<br>`src/app/globals.css` | Porter-Duff 알파 합성 명도비(본문 `>=7:1`, 컨트롤 `>=4.5:1`), `data-font-scale`(`15/17/19/21px`), `.broker-paper-theme` 내 `!important <= 82` 단방향 감축 래칫(증가 절대 금지!) |
| **3열 콕핏 공통 셸** | `src/components/workspace/WorkspaceShell.tsx`<br>`src/components/workspace/list/WorkspaceList.tsx`<br>`src/components/workspace/FontScaleToggle.tsx`<br>`src/components/workspace/WorkspaceHelpButton.tsx` | 3단 반응형(`>=1280` 3열 / `1024~1279` 드로어+하단 미러 / `<1024` 모바일 탭), 모든 버튼 고정 `min-w-[44px] min-h-[44px]`, `SimpleListRow` `21px` 무잘림 `flex-wrap` |
| **양방향 인과율 동기화** | `src/components/workspace/preview-sync/useEditorPreviewSync.ts`<br>`src/components/workspace/preview-sync/PreviewEditableUnit.tsx`<br>`src/components/workspace/preview-sync/PreviewCausalityBar.tsx` | `validateEditorUnitTargets` 셀렉터 무결성 100% 유지 (`editorSelector` / `focusSelector` ID 변경 시 반드시 대응 프리뷰 유닛과 동시 검증!) |
| **브로커 홈 & 온보딩** | `src/app/(broker)/broker/_components/BrokerHome4Doors.tsx`<br>`src/app/(broker)/broker/_components/QuickStatutorySetupCard.tsx`<br>`src/components/workspace/ZeroBlankStarterCard.tsx`<br>`src/components/workspace/UndoConfirmToast.tsx` | 숫자키 `1~4` 단축키(`shouldIgnoreDoorShortcut`), `home-resume-bar`, 법정 5항목 완료 시 즉시 소멸, 파괴/덮어쓰기 실행 취소 토스트 |

---

## Tier 2. 4대 공간별 타깃 소스 파일 경계 (병렬 서브에이전트 분할 시 소유권 경계)

병렬 서브에이전트(`invoke_subagent`)로 Wave를 나눌 때 파일 충돌(`merge conflict`)이 발생하지 않도록 아래 4개 디렉터리 경계를 엄격히 분리합니다.

### Door 1 — `📰 부동산뉴스` (`CW-05`)
- 엔트리: `src/app/(broker)/broker/w/newsletter/page.tsx` → `src/app/(broker)/broker/magazine-editor/page.tsx`
- 핵심 컬럼/패널:
  - 1열 목록: `src/app/(broker)/broker/magazine-editor/_components/EditionListSidebar.tsx`
  - 2열 단계별 패널:
    - `src/app/(broker)/broker/magazine-editor/_components/NewsletterTitleStepPanel.tsx`
    - `src/app/(broker)/broker/magazine-editor/_components/NewsletterContentStepPanel.tsx`
    - `src/app/(broker)/broker/magazine-editor/_components/NewsletterSendStepPanel.tsx`
    - `src/app/(broker)/broker/magazine-editor/_components/BrokerPreferencesSection.tsx`
  - 3열 미리보기:
    - `src/app/(broker)/broker/magazine-editor/_components/NewsletterPreviewSlot.tsx`
    - `src/app/(broker)/broker/magazine-editor/_components/NewsletterPreviewCard.tsx`

### Door 2 — `📄 딜카드` (`CW-02`)
- 엔트리 및 상태 오케스트레이션: `src/app/(broker)/broker/w/dealcards/page.tsx`
- 핵심 컬럼:
  - 1열 목록: `src/app/(broker)/broker/w/dealcards/_components/DealCardListColumn.tsx`
  - 2열 입력: `src/app/(broker)/broker/w/dealcards/_components/DealCardEditorColumn.tsx`
  - 3열 미리보기: `src/app/(broker)/broker/w/dealcards/_components/DealCardPreviewColumn.tsx`
  - 카톡/수신 카드 프리뷰: `src/components/broker/deal-card/LiveDealCardPreviewCard.tsx`, `src/components/broker/deal-card/BlindDealCardPreview.tsx`

### Door 3 — `📊 IM` (`CW-03`)
- 엔트리 및 상태 오케스트레이션: `src/app/(broker)/broker/w/im/page.tsx`
- 핵심 컬럼/패널:
  - 1열 목록: `src/app/(broker)/broker/w/im/_components/ImListSidebar.tsx`
  - 2열 입력: `src/app/(broker)/broker/w/im/_components/ImEditorPanels.tsx`, `ImEditorHeaderActions.tsx`
  - 3열 미리보기 & 하단 액션: `src/app/(broker)/broker/w/im/_components/ImPreviewPane.tsx`, `ImDeckReadinessBar.tsx`, `ImSlideVisualCard.tsx`, `ImBottomActionBar.tsx`

### Door 4 — `💬 고객 소통` (`CW-04`)
- 엔트리 및 상태 오케스트레이션: `src/app/(broker)/broker/w/inbox/page.tsx`
- 핵심 컬럼/패널:
  - 1열 목록: `src/app/(broker)/broker/w/inbox/_components/InboxListColumn.tsx`
  - 2열 응대/발송: `src/app/(broker)/broker/w/inbox/_components/InboxEditorColumn.tsx`
  - 3열 고객 요약/잠금: `src/app/(broker)/broker/w/inbox/_components/InboxPreviewColumn.tsx`, `InboxDispatchTimeline.tsx`, `InboxClientModals.tsx`

### 고객 수신 공개 표면 (연동 점검 대상)
- 딜카드 수신 웹: `src/app/(public)/dc/[id]/page.tsx`, `GateRequestForm.tsx`
- 모바일 IM 수신 웹: `src/app/(public)/im-lite/[buildingId]/mobile-im-viewer.tsx`, `components/floating-action-bar.tsx`, `components/im-inquiry-bottom-sheet.tsx`
- 모바일 인앱/키보드 유틸: `src/lib/ux/inapp-webview.ts`, `src/lib/ux/use-mobile-keyboard-safe-zone.ts`, `src/components/public/InAppBrowserBanner.tsx`

---

## Tier 3. 현업 중개인 · 일반인 눈높이 시각 기준선 (Before 레퍼런스)

UI/UX 문구나 레이아웃을 다듬을 때 **"50~60대 중개인과 스마트폰 일반 독자에게 어떻게 보이는가?"**를 검증하는 기준 문서와 실화면 이미지입니다.

- 중개인 눈높이 기준서: `docs/finaltest/BETA_GUIDE_FOR_BROKER.md`
- 일반인 모바일 눈높이 기준서: `docs/finaltest/BETA_GUIDE_FOR_GENERAL_USER.md`
- 시각 캡처 기준선(Before):
  - 홈: `docs/finaltest/assets/guide-shots/01-broker-home-4doors.jpg`
  - 딜카드 3열: `docs/finaltest/assets/guide-shots/03-broker-dealcard-3col.jpg`
  - IM 3열: `docs/finaltest/assets/guide-shots/05-broker-im-slides-3col.jpg`
  - 고객 소통 3열: `docs/finaltest/assets/guide-shots/06-broker-inbox-3col.jpg`
  - 일반인 모바일 4종: `docs/finaltest/assets/guide-shots/08~11*.jpg`
- *(선택)* 큰 폭의 UI 개선 완료 시 베타 가이드 캡처(`03`, `05`, `06` 등)도 최신 화면으로 갱신하면 문서-프로덕트 정합성이 100% 유지됩니다.

---

## Tier 4. 골든 테스트 스위트 & 배포 전 필수 5단계 릴리즈 게이트

> [!IMPORTANT]
> **Rule 73 (오라클 약화 절대 금지)**: 기존 테스트의 임계값 완화, `data-testid` 무단 삭제로 인한 셀렉터 회피, `.skip` 처리는 엄격히 금지됩니다. UI 구조 변경 시 아래 테스트 파일들의 `data-testid` 및 셀렉터 계약을 먼저 확인하세요.

### 핵심 UX 골든 테스트 파일 6종
1. `src/tests/workspace/ux-lexicon-guard.test.ts` — 작업공간 JSX 금지어 정적 스캔
2. `src/tests/golden/wcag-contrast-and-theme-ratchet.test.ts` — 알파 합성 명도비 & 다크 클래스(`0건`)/`!important`(`<=82`) 래칫
3. `src/tests/golden/preview-editor-causality-oracle.test.ts` — 4대 공간 모든 `PreviewEditableUnit` ↔ 에디터 DOM 셀렉터 정합성
4. `src/tests/golden/runtime-api-error-lexicon.test.ts` — 7대 산출물 + API 에러 응답 런타임 어휘 방역
5. `src/tests/golden/four-door-funnel-continuity.test.ts` — `딜카드 → 뉴스레터 → IM → 소통함` 원클릭 이어달리기 무결성
6. `e2e/workspace-ux-physics-and-inapp.auth.spec.ts` — 실브라우저 4대 공간 × 3 뷰포트 × `15px/21px` 배율 물리 검증 & 카톡 키보드 회피

### 배포 전 필수 5단계 실행 명령어 (PowerShell 규격 — `&&` 사용 금지)
```powershell
# 1단계: 결정론적 Ring 1 골든 스위트 (명도비 래칫 · 인과율 · 런타임 어휘 · 퍼널 연속성)
npm run golden:fast ; if ($LASTEXITCODE -ne 0) { exit $LASTEXITCODE }

# 2단계: 작업공간 어휘 및 유닛 테스트
npx vitest run src/tests/workspace/ux-lexicon-guard.test.ts src/tests/workspace/ux-foundation.test.ts ; if ($LASTEXITCODE -ne 0) { exit $LASTEXITCODE }

# 3단계: 프리플라이트 & 타입체크 & 프로덕션 빌드
npm run preflight ; if ($LASTEXITCODE -ne 0) { exit $LASTEXITCODE }
npx tsc --noEmit ; if ($LASTEXITCODE -ne 0) { exit $LASTEXITCODE }
npm run build ; if ($LASTEXITCODE -ne 0) { exit $LASTEXITCODE }

# 4단계: 실브라우저 멀티배율 · 명도비 · 카톡 인앱 골든 E2E (G-UX-01 ~ G-UX-05)
npm run test:ux-golden ; if ($LASTEXITCODE -ne 0) { exit $LASTEXITCODE }

# 5단계: 선택적 스테이징 및 배포 (.agents/rules/10-powershell-git.md 준수, git add -A 금지)
git status -s
```
