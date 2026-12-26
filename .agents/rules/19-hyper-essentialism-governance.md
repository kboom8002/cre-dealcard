<!-- BEGIN:cre-hyper-essentialism-governance -->
# 초에센셜리즘(Hyper-Essentialism) UI/UX 거버넌스 규칙 (2026-12-24 3-LLM 합성 헌장)

### 113. 화면 예산 · 고정 문구 상한 · 설명 부제 0의 원칙
- 5대 공간 첫 화면의 **고정 UI 문구 상한**(공백·날짜·이름·숫자·제목·본문 등 사용자 데이터 제외):
  - `home ≤ 65자`, `dealcards ≤ 180자`, `inbox ≤ 200자`, `newsletter ≤ 220자`, `im ≤ 240자`.
- 화면당 솔리드 블루(`#1D4ED8`, 높이 `56px`) 주행동 버튼은 최대 **1개**만 허용하며, AI 보조 단추는 채움 없는 Quiet 스타일(`✦` + `#1D4ED8` 텍스트, 실행 후 `되돌리기`/비교)로 분리한다.
- 상시 설명문 감소율 `R_explanation ≥ 0.80` **및** 보조 조작 수 감소율 `R_auxiliary ≥ 0.80`을 분리 측정한다.
- 작업 화면의 상시 라벨·버튼·제목에 `~요`/`~니다`/`~세요` 장문 해설을 두지 않는다(법정 고지·오류 복구·발송 직전 안전 확인 캡션만 allowlist).
- 입력 칸의 안내문을 `placeholder`에 숨기지 않는다. 칸 이름은 항상 칸 밖에 명시하고 `placeholder`는 짧은 예시만 허용한다.

### 114. 4대 공간 고정 문법 · 1-Drawer-at-a-Time · 시장동향 우측 서랍
- 상단 헤더 및 모바일 하단 내비게이션은 순수 명사 4종(`부동산뉴스 · 딜카드 · 제안서(IM) · 고객 소통`)만 유지하며, 최상위 `시장동향` 탭과 장식 이모지를 영구 폐지한다.
- 데스크톱 작업실(`dealcards`, `magazine-editor`, `im`)의 보관함 좌측 레일은 `?tab=list` 외 기본 접힘(`defaultRailCollapsed`)을 유지한다.
- 좌측 보관함 레일과 우측 `ContextualMarketTrendsDrawer`는 **`1-Drawer-at-a-Time`** 원칙(`WORKSPACE_COLLAPSE_LEFT_RAIL_EVENT` / `WORKSPACE_LEFT_RAIL_EXPANDED_EVENT`)으로 상호 배타 동작한다.
- 시장동향 서랍은 실 DB `GET /api/broker/trends?region=...`(`compactFactSheet`)만 사용하며, `no_data` / `delayed` / 합성 표본은 정직하게 **`자료 없음`**으로 표기하고 `[넣기]`를 비활성화한다.
- 제안서(IM)는 4줄 요약 아코디언(`주소 · 임대 · 장점 · 사진`, 실시간 요약값, 1개 패널만 펼침)을 유지하고, 공개본 수정 후 재반영 버튼 문구는 부동산뉴스·IM 모두 **`다시 올리기`**로 통일한다(`발행` 금지).

### 115. 2단계 다크 에어락 · 5대 외부 사건 분리 · 먹칠 금고 · 10초 승인 취소
- **Stage 1**(밝은 `#E9EEF5` 집무실)에서는 외부 전송 부작용이 0건이어야 한다.
- **Stage 2**(`#0F172A` `data-theme-lock="dark"` 검수 에어락)에서만 먹칠 칩(`presend-redacted-token-chips`)·수신 대상·채널 정직 라벨(`카톡에서 대상 선택해 전달`, `요약+링크 복사`, `링크 복사`)을 대조한 뒤 단 1개 동작을 실행한다.
- 내 메모의 지번·건물명·전화번호·임차인 상호 자동 탐지 및 먹칠 칩(`extractMemoRedactionChips`)은 `blind-guard.ts`의 `validateBlindPoints` SSOT를 재사용한다.
- 고객 소통 승인은 수신자 실명 버튼 + **10초 취소 유예 바**(`approve-grace-bar`, `bg-[#1E293B]`, `data-theme-lock="dark"`) + 링크 회수 경로를 유지한다.
- 법정 표시 5항목 누락은 외부 공개 직전 Just-in-Time 보완 시트로 처리하며, 저장 후 자동 발송하지 않고 에어락 검토 화면으로 복귀한다.
- **공개 범위 실무 분리 (Option A-2, 도메인 헌법 §1 v1.1)**: 딜카드(`/dc/[id]`)와 카톡 미리보기(OG)는 불특정·1차 매수자용으로 **항상 100% 블라인드**(소유주 연락처 포함 상시 차단)를 유지한다. 반면 승인 전용 Web IM(`/im-lite/[buildingId]?token=...`)과 PPTX Basic IM은 **기본값 `상세 공개`**(`DEFAULT_IM_DISCLOSURE_POLICY` 전 항목 `false` — 상세 지번·건물명·지적도·정확한 면적·임차 상호·중개인 메모 추출 소유주 연락처 공개)로 운영하되, 중개인 비공개 메모와 테스트 카나리(`TEST-PRIVATE-*`, `QA-*`)는 어떤 설정에서도 **영구 차단**한다. 보안 매물은 IM 1단계 `고객 공개 범위 [설정 ▾]`에서 선택적 `'동까지만 비공개'`(`STRICT_BLIND_IM_DISCLOSURE_POLICY`) 또는 `'소유주 연락처 숨기기'`로 전환한다.

### 116. 모바일 `390×844 @ 21px` 시니어 기하 · 재복잡화 방지 게이트
- 모바일 `390×844` 표준(`17px`) 및 아주 크게(`21px`, `credeal-workspace-font-scale-v1=xlarge`)에서 가로 넘침 **`0px`**, 주행동 높이 **`≥ 56px`**, 터치 타깃 **`≥ 44px`**(권장 `48px+`), 텍스트 잘림·겹침 0건을 유지한다.
- 작업 화면에 상시 안내문이나 보조 버튼을 추가하는 변경은 반드시 ① 제거할 기존 요소 ② 노출/소멸 조건 ③ `npm run qa:essentialism:audit` 통과를 동반해야 한다.
- 배포 전/UAT 직전에는 `npm run qa:essentialism:audit`, `npm run qa:newsletter:editorial`, `npx tsc --noEmit`, `npm run build` 통과를 확인하고, 실운영 확인 시 `npm run qa:essentialism:audit:live`는 일회용 `@credeal.test` 계정으로만 실행해 종료 시 잔여 행 `0건`을 검증한다.
<!-- END:cre-hyper-essentialism-governance -->
