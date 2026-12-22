---
name: cre-5space-uat-preflight
description: >-
  테스터 안내 전 또는 배포 직후 홈·부동산뉴스·딜카드·제안서(IM)·고객소통·시장동향 5대 공간과
  UAT HTML 점검서를 실계정 DB·코드 횡단·모바일 시니어 뷰포트(390x844 표준/아주크게)로 사전 감사할 때 사용합니다.
---

# 5대 공간 모바일·시니어 UAT 프리플라이트 감사 워크플로우

## Step 1: 테스터 실계정 Read-Only 프리플라이트
1. `$env:NODE_OPTIONS="--use-system-ca"` 후 `getAggregatedBrokerHomeData` 및 `auth.admin.getUserById`로 대상 계정을 조회한다 (쓰기 금지).
2. 점검 항목:
   - 중복 이메일(`.net`/`.com`) 존재 시 `last_sign_in_at` 기준 실제 활성 대표 계정 확정
   - 법정표시정보(`statutory.isComplete`, `5/5`) 완비 여부 (미비 시 발행 `422` 차단 위험)
   - 각 도어 보유 건수(특히 뉴스 일/주/월 보유 여부, 고객 소통 0건 시 점검서 빈 화면 안내 여부)
   - 일반 기본값 제목(`"매물"`, `"매물 IM"`) 발견 시 `draft_payload` 확인 후 표시 대체 여부 점검 (임의 삭제 금지, Rule 88)

## Step 2: 5대 공간 공통 UX · 무균실 코드 횡단 스캔
1. 예방 테스트 실행: `npx vitest run src/tests/preventive/commercial-cleanroom-5space.test.ts`
2. 수동 확인 포인트 (Rule 85~89):
   - 모든 작업공간 `<WorkspaceShell>`의 `mobileStartOnList` 적용 여부
   - 우측 팝오버 `left-0 sm:left-auto sm:right-0 whitespace-nowrap` 적용 여부
   - 상용 화면 내 개발자 토큰(`[GT-UAT-`, `v11.5`, `(?token=)`, `시뮬레이션`, `#bld-`) 0건
   - `public/uat/*.html` ↔ `docs/*-uat-*.html` 미러 일치 및 링크 쿼리(`?tab=list`) 일치

## Step 3: 실브라우저 `390×844` × `{표준, 아주 크게}` 기하 검증
1. `browser` 서브에이전트(`Model: "flash"`)로 대상 공간 및 `/uat/*.html`을 `390×844`에서 연다.
2. `표준 글씨`와 `아주 크게(xlarge)` 각각에서 측정:
   - `document.documentElement.scrollWidth <= window.innerWidth` (가로 오버플로우 `0px`)
   - 상단 좌측 작업공간 명칭 무절단(`...` 없음), 팝오버 열림 시 좌·우 뷰포트 경계 내부 포함
   - 내부 중첩 스크롤 없이 단일 문서 스크롤 동작
3. 점검 종료 후 반드시 글자 크기를 `표준 글씨`로 원복한다.

## Step 3.5: 무샌드박스 `0→1` 신규 중개인 4-Door 실운영 E2E 게이트 (Rule 108~112)
1. 다건 샘플 계정 점검과 별도로, 신규 테스터 투입 전에는 `$env:NODE_OPTIONS="--use-system-ca"; npm run qa:live:0to1` (`scripts/qa/live-0to1-4door-e2e.mts`)를 실행한다.
2. API 모킹 0건 상태로 일회용 `e2e-0to1-live-*@credeal.test` 계정이 ① 법정 프로필 온보딩 → ② BYOD 메모→블라인드 딜카드→공개 `/dc`·OG PNG → ③ `DC→IM` 지번 비노출·422 면적/렌트롤 복구·전세/렌트프리·사진 업로드·실물 PPTX(ZIP 매직·무독성·422 오탐 0건)·서명 Web IM → ④ 문의 접수→소통함→승인 → ⑤ 부동산뉴스 0→1→발행→독자뷰 **5/5 PASS** 및 `Cleanup residualRows=0`을 달성하는지 확인한다.

## Step 4: 결과 분류 및 릴리즈 게이트
- 결함을 `P0(차단·잘림)` / `P1(실매물 422·계정·가이드 불일치)` / `P2(경미 체감)`로 보고하고, 수정 시 `npx tsc --noEmit` → 관련 Vitest → `scripts/release/worktree-build.ps1`(`BUILD_EXIT=0`) 순서로 검증한다.
