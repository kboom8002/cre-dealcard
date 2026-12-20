<!-- BEGIN:cre-recovery-ux-and-empirical-ppgt-rules -->
# 422 원클릭 복구 UX · 실측 PPGT 진화 · 탑재용 UAT HTML 표준 (2026-12-20 교훈)

### 95. 422 무결성 게이트 원클릭 정직 복구 원칙 (Zero-Dead-End Honest 422 Recovery)
- Rule 74~76·82의 422 차단(`STATUTORY_DISCLOSURE_INCOMPLETE`, `IM_RENTROLL_AMOUNTS_INCOMPLETE`, `AREA_BAND_MISMATCH`, `IM_STALE_HIGHLIGHT_NUMBERS`)을 완화하거나 `0`원 허위 채움을 절대 금지한다.
- 대신 타 페이지 이동을 강제하는 막다른 길 422를 두지 않고, 현재 화면 내 인라인 모달(`StatutoryDisclosureRecoveryModal`), 빈 호실 `'미확인'` 일괄 전환(`convertIncompleteRowsToUnconfirmed` + `UndoToast`), 연결 딜카드 면적 구간 원클릭 동기화(`/api/broker/deal-card/[id]/sync-area-from-im`)를 기본 복구 경로로 제공한다.
- 임대료 누락 호실 건수 표시는 반드시 `new Set([...missingDepositRowIds, ...missingRentRowIds]).size` 합집합을 사용한다(`Math.max` 사용 금지).

### 96. `upsertWorkspaceItem` 발행 스냅샷 불변성 함정
- `src/lib/workspace/workspace-repository.ts`의 `upsertWorkspaceItem`은 `input.status`가 `'published'` 또는 `'sent'`이면 `isExplicitPublishStatus = true`로 간주해 기존 `published_snapshot`을 `draftPayload`로 덮어쓴다.
- 면적 동기화·초안 보정 같은 비발행 업데이트 API에서는 `status` 필드를 생략(`undefined`)해 `existing.status`와 기존 `published_snapshot`/`published_at`을 보존하고 `hasUnpublishedEdits: true`만 표시한다.

### 97. Next.js 16 App Router `route.ts` 순수 HTTP 핸들러 Export 규칙
- `src/app/api/**/route.ts` 파일에는 HTTP 핸들러(`GET`, `POST`, `PUT`, `PATCH`, `DELETE` 등) 및 Next.js 라우트 설정 상수만 export한다.
- 테스트나 다른 모듈에서 재사용하는 순수 헬퍼(`formatAreaBandFromPyung` 등)는 반드시 `src/lib/**` 아래 별도 파일로 분리한다.

### 98. PPGT 무파괴 동반 확장 & 베이지안 실측 승격 원칙
- 기존 3자 SSOT(`BROKER_UX_PERSONAS` 10, `BROKER_UX_DIMENSION_DEFS` 23, `R1_STATIC_35_RULES` 35, Rule 84)를 직접 수정하거나 개수를 증감하지 않는다.
- 실측 UAT 기반 익명 아키타입(`EMP-*`)과 현장 차원은 동반 모듈(`src/lib/qa/empirical-uat-ppgt-archetypes.ts`)에 분리하고, 새 R1 현장 센서는 `BrokerUxDomProbeMetrics`에 하위 호환 선택(`?`) 필드로만 추가한다.
- 관측 JSON(`docs/qa/uat-observations-*.json`), 아키타입, 가이드 문서에 실명·이메일·전화번호·민감 지번(PII)을 절대 기입하지 않으며, $N_{\text{eff}} < 20$ 구간(`provisional`, `partial_calibration`)에서는 `populationShare: null`을 강제 유지한다.

### 99. Vitest `jsdom` & Next.js App Router 컴포넌트 테스트 경계
- `src/tests/unit/*.test.tsx`에서 React DOM을 렌더링할 때는 파일 1행에 `// @vitest-environment jsdom`을 명시한다.
- 내부에서 `useRouter()`를 호출하는 컴포넌트(`QuickStatutorySetupCard` 등)를 포함하는 단위 테스트는 `vi.mock("next/navigation", () => ({ useRouter: () => ({ push: vi.fn(), refresh: vi.fn(), replace: vi.fn() }) }))`을 선언한다.

### 100. 단일 파일 탑재용 UAT HTML 스크린샷 캡처·경량화·익명화 표준
- 실서버 캡처는 `browser` 서브에이전트로 1턴 1화면씩 호스트 검증(`BROWSER_HOST_FACTS`)으로 수집하고, 모든 캡처를 `read_file`로 육안 검수한 뒤 개인 성명·연락처 노출 부위만 `sharp`로 최소 마스킹한다.
- 워크스페이스 외부 스크립트에서 `sharp`를 불러올 때는 `$env:NODE_PATH="c:\Users\User\cre-dealcard\node_modules"`를 지정한다.
- 단일 HTML 내장 시 JPEG(`mozjpeg`) base64 문자열은 `<img src>`에 1회만 삽입하고 라이트박스 확대 뷰어는 `thumb.currentSrc || thumb.src`를 재사용해 파일 크기를 절반 수준으로 유지한다.
<!-- END:cre-recovery-ux-and-empirical-ppgt-rules -->
