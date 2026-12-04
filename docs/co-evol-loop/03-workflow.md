# 03. 종단 간 워크플로우 (Workflow) — 다중 신호 수집부터 결정론 면역까지의 전 과정

본 문서는 한 번의 베타 코호트 또는 실운영 점검 주기가 실행된 뒤 다음 판본이 수선·면역화·배포되기까지의 **`[0] → [0.5] → [1] → [1.5] → [2~5]` 순환 워크플로우**와 홀드아웃 서킷브레이커 복구 절차를 설명합니다.

---

## 1. 전체 시퀀스 다이어그램 (v2.1)

```mermaid
sequenceDiagram
  autonumber
  actor Participant as 베타 참가자 / 실사용자
  participant Guide as 안내서 · 작업실 · 공개뷰어
  participant API as /api/public/qa-workbench & activity_events
  participant PPGT as 실브라우저 러너 (npm run ppgt:ux)
  participant Engine as 공진화 엔진 v2.1 (self-evolving-loop)
  actor Planner as 기획자 (Tier 1) / 마스터 (Tier 2)
  participant Agent as 코딩 에이전트 (/value-spec 체인)

  Note over Participant,API: [0] 자발적 무힌트 신호 + 비자발적 실운영 마찰 수집
  Participant->>Guide: 목표 수행 (막힐 때만 도움말 열람 · 빨간펜 핀)
  Guide->>API: zero_hint_telemetry (동의 시 정형 코드만 전송) / qa_pin_created
  Guide->>API: 실운영 비자발적 이벤트 (client_error_reported, im_upserted)

  Note over PPGT,Engine: [0.5] 10대 페르소나 동적 브라우저 · 산출물 측정
  Agent->>PPGT: npm run build && npm run ppgt:ux
  PPGT->>PPGT: 10 페르소나 동적 스크롤·oklch 명도비·실공유 IM 검증 → broker-ux-ppgt-report.json

  Note over API,Engine: [1] 소표본 비모수 보정 · 운영 마찰 분류 · 홀드아웃 감시
  Agent->>Engine: npm run loop:evolve -- --cohort all
  Engine->>API: 최근 500건 이벤트 역순 로드 + armBRuns 결합
  Engine->>Engine: n=1 신호는 관측 기록만 유지, >=2세션 반복 오류·마찰만 안건 승격 (N<20 R² 잠금)
  Engine->>Engine: 35+6 결정론 규칙 & BRK-UX-06·10 홀드아웃 서킷브레이커 검증

  Note over Engine,Planner: [1.5] 3분류 근본원인 게이트 & 최소 HITL 판정
  Engine-->>Planner: Tier 0(PR 초안 큐) / Tier 1(최대 3건 1탭) / Tier 2(SPEC_DEFICIT 동결)
  Planner->>API: Tier 1 1탭 승인 (APPROVED_OPTION_A / B / HOLD_DEFERRED)
  Planner->>API: Tier 2 마스터 방향 확정 (TIER2_DIRECTION_APPROVED + rationaleNote)

  Note over Agent,Engine: [2~5] 5단 스킬 체인 실행 · Vector PDF/오라클 검증 · 면역 박제
  Agent->>Agent: value-spec → contract-plan → invariant-build → golden-run
  Agent->>Agent: gap-immunize (단위·기하 면역 테스트 + PC/NC 쌍 검증)
  Agent-->>Planner: 전 릴리즈 게이트 녹색 통과 확인 후 PR/배포 확정
```

---

## 2. 단계별 상세 운영 절차

### 단계 `[0]` · 동의 기반 정형 신호 + 실운영 마찰 원장 수집
1. **자발적 베타 정형 신호 (`qa_zero_hint_telemetry`, `qa_pin_created`, `qa_byod_anonymized_diff`)**:
   - 기획자용 키트(`/kits/planner#ch1..3`), 중개인용 키트(`/kits/broker#ch0..5`), `/testguide` 상단의 1문장 익명 기록 고지 및 Opt-out 토글을 존중합니다(`consentGranted: false` 시 무저장).
   - 전송 허용 항목은 `hintsOpened`, `stepVerdicts`(`PASS`/`FAIL`/`HOLD`), `viewportBucket`, `hesitationCount`, `misclickCount` 정형 값뿐이며 서술형 입력은 클립보드 복사로만 전달됩니다.
2. **비자발적 실운영 마찰 원장 (`client_error_reported`, `system_error`, `im_upserted`)**:
   - 공개 뷰어·작업실 경계에서 포착된 런타임 오류 참조코드(`ERR-XXXX`)와 동일 매물에 대해 **30분 슬라이딩 윈도우 내 8회 이상 집중 발생한 `im_upserted` 폭주(`BURST-IM-*`)** 를 자동 수집합니다.

### 단계 `[0.5]` · 실브라우저 10대 페르소나 동적 측정 (`npm run ppgt:ux`)
합성 점수가 코드 변경 직후의 실제 화면을 정확히 반영하도록 로컬 프로덕션 서버(`next start`) 위에 헤드리스 Chromium을 띄워 10대 페르소나를 실측합니다.
- **측정 항목**: 첫 화면 행동 그룹 수, 0건 빈 목록 소음, `44px` 미만 터치 타깃, `1x1 <canvas>` 기반 Tailwind v4 `oklch` 실제 명도비, 에디터 `200px` 스크롤 후 스티키 헤더↔스텝바 비겹침(`stickyHeaderOverlapDetected`), `im_share_links` 실공유 토큰 기반 카톡 인앱 모바일 IM(`BRK-UX-10`) 완주 여부.
- **산출물**: `artifacts/qa/ppgt-broker-ux/broker-ux-ppgt-report.json` (`armBRuns`, `armARuns`, `armBBacklog`).

### 단계 `[1]` · 소표본 비모수 일치도 분석 및 홀드아웃 서킷브레이커
1. **단일 세션 노이즈 분리 (`minSpatialCoLocationSessions >= 2`)**:
   - `1`개 세션에서만 관측된 실패 표시나 `n=1` 운영 이상 징후(예: 단일 테스터의 `BURST-IM` 또는 `ERR-53FE` 1세션)는 가중치를 흔들지 않고 브리프 `1-B. 실운영 마찰·이상 징후 관측` 섹션에 투명하게 기록합니다.
   - 최소 **2개 이상의 독립 세션/액터**에서 동일 단계 마찰 또는 동일 `ERR-XXXX` 코드가 반복 관측되면 즉시 유효 안건 후보로 승격됩니다.
2. **소표본 모수 잠금 (`smallNThreshold = 20`)**:
   - $N_{\text{eff}} < 20$ 구간에서는 `calibrationRegime = 'SMALL_N_NONPARAMETRIC'`, `rSquared = null`, `parametricWeightsLocked = true`를 강제합니다.
3. **봉인 홀드아웃 서킷브레이커 (`BRK-UX-06`, `BRK-UX-10`)**:
   - 두 홀드아웃 페르소나 평균이 `4.5` 미만이거나 과락(`floorRisk`)이 발생하면 `HOLDOUT_DRIFT`로 즉시 종료 코드 `1`을 반환하며, 원인이 된 물리 결함(예: 터치 타깃 미달, 공유 링크 오류)을 먼저 고친 뒤 재실행해야 합니다.

### 단계 `[1.5]` · 3분류 근본원인 게이트 (`classifyRootCauseGate`)

| 판별 질문 | 분기 결과 | 거버넌스 티어 | 허용 행동 경계 |
|:---|:---|:---|:---|
| 1. 미정의 정책·권한 경계(`공동중개`, `다중 사무소`, `p-score` 변경 등) 신호인가? | **`SPEC_DEFICIT`** | `TIER_2_SPEC_DISCOVERY` | **`autoSpecAllowed: false`, `valueSpecChain: null`**. 자동 스펙·코드 수정 금지. 마스터 키 + `rationaleNote` 필수 |
| 2. 구현·런타임 결함 후보이나 수정 대상이 공통 코어 파일(`WorkspaceShell.tsx`, `pptx-renderer.ts` 등)이거나 파레토 허용폭(`-0.05`)을 벗어나는가? | **`SPEC_DEFICIT` 격상** | `TIER_2_SPEC_DISCOVERY` | 공통 파급 위험 차단을 위해 Tier 0 진입 거부 후 Tier 2 마스터 검토로 상정 |
| 3. 계약이 확정된 단일 리프 컴포넌트의 물리·인체공학 결함 또는 반복 런타임 오류(`EVO-OPS-*`)이고 전 페르소나 파레토 불악화를 만족하는가? | **`IMPL_DEFECT`** | `TIER_0_PR_DRAFT` | 사전 질문 없이 `/value-spec` 5단 패킷 확정 → **`READY_FOR_PR_DRAFT`** (PR 초안까지만, 머지는 사람) |
| 4. 기존 도메인 개념 안에서의 문구·강조·용어·초안 어조 선택 문제인가? | **`CONTRACT_CHOICE`** | `TIER_1_ONE_TAP` | `P-Score` 상위 **최대 3건**만 `AWAITING_HITL_DECISION` 노출(4위 이하 `DEFERRED_BACKLOG`). 기획자 1탭 승인 시 `READY_FOR_PR_DRAFT` 합류 |

### 단계 `[2~5]` · `/value-spec` 5단 체인 실행 및 결정론 면역화
1. **`[2] /value-spec`**: 확정된 1문장 보장 약속(`guaranteeSentence`)과 정상·경계·복구 3대 시나리오 고정.
2. **`[3] /contract-plan`**: 허용된 리프 인터페이스(`contractInterfaces`)로만 수정 범위 국소화.
3. **`[4] /invariant-build`**: 수정 전 목표 결함을 재현하는 실패 테스트(`failingTestTarget`) 선행 작성 후 최소 범위 수정.
4. **`[4.5] /golden-run`**: `npm run preflight`(`check:schema-drift` 포함), `npm run golden:fast`(736 팩트 오라클), `npm run typecheck`, `npm run build`, 그리고 PPTX/Vector PDF 변경 시 6에디션 기하·텍스트 정합 검증 통과 확인.
5. **`[5] /gap-immunize`**: `R1` 결정론 센서(`R1_STATIC_35_RULES` / `R1_V21_DYNAMIC_AND_ARTIFACT_RULES`) 및 면역 단위 테스트(`audit-261204-immunity.test.ts` 등)에 박제한 뒤 사람이 최종 검토·배포합니다.

---

## 3. 안건 상태 전이도 (Agenda State Machine)

```mermaid
stateDiagram-v2
  [*] --> READY_FOR_PR_DRAFT : "IMPL_DEFECT (리프 파일 & 파레토 통과 & >=2세션 OPS 오류 포함)"
  [*] --> AWAITING_HITL_DECISION : "CONTRACT_CHOICE (상위 P-Score 1~3위)"
  [*] --> DEFERRED_BACKLOG : "CONTRACT_CHOICE (4위 이하 인지예산 캡핑)"
  [*] --> AWAITING_TIER2_MASTER : "SPEC_DEFICIT (미정의 정책 또는 공통 코어 파급)"

  AWAITING_HITL_DECISION --> APPROVED_OPTION_A : "기획자/마스터 [안건 A 채택]"
  AWAITING_HITL_DECISION --> APPROVED_OPTION_B : "기획자/마스터 [안건 B 채택]"
  AWAITING_HITL_DECISION --> HOLD_DEFERRED : "기획자/마스터 [보류]"

  APPROVED_OPTION_A --> READY_FOR_PR_DRAFT : "선택된 보장문으로 /value-spec 확정"
  APPROVED_OPTION_B --> READY_FOR_PR_DRAFT : "선택된 보장문으로 /value-spec 확정"

  AWAITING_TIER2_MASTER --> TIER2_DIRECTION_APPROVED : "마스터 전용 승인 (+ rationaleNote + SHA-256 감사)"
  AWAITING_TIER2_MASTER --> HOLD_DEFERRED : "마스터 [보류]"

  TIER2_DIRECTION_APPROVED --> [*] : "인간 주도 신규 /plan 아키텍처 트랙으로 이관"
  READY_FOR_PR_DRAFT --> [*] : "5단 스킬 체인 수선 + 전 게이트 통과 → 사람 머지·배포"
```
