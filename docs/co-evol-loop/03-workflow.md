# 03. 종단 간 워크플로우 (Workflow) — 수집부터 결정론 면역까지의 전 과정

본 문서는 한 번의 베타 코호트(예: `beta-1`, 참가자 3~5명)가 실행된 뒤 다음 판본이 수선·면역화되기까지의 **`[0] → [1] → [1.5] → [2~5]` 7단계 순환 워크플로우**와 안건 상태 전이를 설명합니다.

---

## 1. 전체 시퀀스 다이어그램

```mermaid
sequenceDiagram
  autonumber
  actor Participant as 베타 참가자 (중개사·기획자)
  participant Guide as 안내서 / 웹 허브 (/testguide)
  participant API as /api/public/qa-workbench
  participant Engine as 공진화 엔진 v2 (self-evolving-loop)
  actor Planner as 기획자 (Tier 1) / 마스터 (Tier 2)
  participant Agent as 코딩 에이전트 (/value-spec 체인)

  Note over Participant,Guide: [0] 동의 기반 무힌트 관찰 및 정형 텔레메트리
  Participant->>Guide: 1문장 익명 기록 안내 확인 (기본 켜짐, 언제든 Opt-out 가능)
  Participant->>Guide: 설명 없이 목표 수행 (막힐 때만 <details> 도움말 펼침)
  Participant->>Guide: [결과 복사하기] 클릭 (서술 답변은 클립보드에만 복사)
  Guide->>API: POST mode="zero_hint_telemetry" (정형 코드·횟수만 전송, 텍스트 미전송)

  Note over API,Engine: [1] 소표본 비모수 보정 & 봉인 홀드아웃 감시
  Planner->>API: GET ?mode=evolution_loop&cohort=beta-1
  API->>Engine: synthesizeSelfEvolvingLoopReport(events, ppgtRuns)
  Engine->>Engine: n=1 단일 세션 노이즈 제거 (>=2세션 일치만 채택, N<20 R² 잠금)
  Engine->>Engine: BRK-UX-06·10 홀드아웃 표류 감시 & P-Score 산정

  Note over Engine,Planner: [1.5] 3분류 근본원인 게이트 & 최소 HITL 판정
  Engine-->>Planner: Tier 0(PR 초안 큐) / Tier 1(최대 3건 1탭) / Tier 2(SPEC_DEFICIT 동결)
  Planner->>API: Tier 1 1탭 승인 (APPROVED_OPTION_A / B / HOLD_DEFERRED)
  Planner->>API: Tier 2 마스터 방향 확정 (TIER2_DIRECTION_APPROVED + rationaleNote)

  Note over Agent,Engine: [2~5] 5단 스킬 체인 실행 & 양·음성 프로브 박제
  Agent->>Engine: npm run loop:evolve (READY_FOR_PR_DRAFT 큐 로드)
  Agent->>Agent: value-spec → contract-plan → invariant-build → golden-run
  Agent->>Agent: gap-immunize (양성 PC-UX + 음성 NC-UX 샘플 쌍 동봉)
  Agent-->>Planner: PR 초안 생성 (최종 코드 리뷰·머지·배포는 사람이 확정)
```

---

## 2. 단계별 상세 운영 절차

### 단계 `[0]` · 동의 기반 정형 신호 수집 (Consent-First Telemetry)
1. 참가자가 기획자용 키트(`/kits/planner`), 중개인용 키트(`/kits/broker`), 또는 `/testguide`를 열면 첫 화면 상단에 **1문장 익명 기록 안내와 체크박스/토글**이 표시됩니다.
2. 참가자가 토글을 끄면(`consentGranted: false`) 비콘 전송 자체가 생략되며, 혹시 요청이 도착하더라도 API가 무저장(`skippedByOptOut: true`)으로 즉시 종료합니다.
3. 토글이 켜진 상태에서 참가자가 결과 복사·파일 저장 버튼을 누르면 다음 **정형 신호만** 전송됩니다.
   - `hintsOpened`: 펼쳐 본 접기식 도움말 코드 배열(예: `["1단계(제목수정)"]`)
   - `stepVerdicts`: 항목별 `PASS` / `FAIL` / `HOLD` 코드 맵
   - `viewportBucket`: `'mobile'` | `'tablet'` | `'desktop'`
   - `hesitationCount`, `misclickCount`: 정수 카운트
   - *(참가자가 입력칸에 적은 성함·매물명·서술형 소감은 절대 전송되지 않고 본인 클립보드 복사로만 전달됩니다.)*

### 단계 `[1]` · 소표본 비모수 일치도 분석 및 홀드아웃 감시
1. **단일 세션 노이즈 제거 (`minSpatialCoLocationSessions >= 2`)**:
   - 한 명(`1`세션)만 우연히 누른 실패 표시나 도움말 열람은 `singleSessionNoiseFilteredCount`로만 기록되고 안건으로 승격되지 않습니다.
   - 최소 **2개 이상의 서로 다른 세션**에서 동일 단계 실패 또는 동일 축 마찰이 관측되어야 유효 신호로 인정됩니다.
2. **소표본 모수 잠금 (`smallNThreshold = 20`)**:
   - 유효 세션 수 $N_{\text{eff}} < 20$인 동안에는 `calibrationRegime = 'SMALL_N_NONPARAMETRIC'`, `rSquared = null`, `parametricWeightsLocked = true`가 유지됩니다.
   - 대신 축별 마찰률 순위와 합성 `R2` 점수 역순 간의 **비모수 순위부호 일치율(`rankDirectionConcordant`)** 및 **상위-2 마찰 축 교집합(`topKFrictionOverlap`)**을 산출합니다.
3. **봉인 홀드아웃 감시 (`BRK-UX-06`, `BRK-UX-10`)**:
   - 보정 및 수선 전후로 두 봉인 홀드아웃 페르소나의 평균 점수가 `4.5` 미만이 되거나 과락(`floorRisk`)이 발생하면 `holdoutDriftDetected = true`로 판정해 전체 자동 실행 큐를 즉시 멈춥니다.

### 단계 `[1.5]` · 3분류 근본원인 게이트 (`classifyRootCauseGate`)
유효 신호로 채택된 항목은 아래 의사결정 나무에 따라 정확히 세 갈래 중 하나로 배정됩니다.

| 판별 질문 | 분기 결과 | 거버넌스 티어 | 허용 행동 경계 |
|:---|:---|:---|:---|
| 1. 미정의 정책·권한 경계(`공동중개`, `다중 사무소`, `p-score` 변경 등) 신호인가? | 예 → **`SPEC_DEFICIT`** | `TIER_2_SPEC_DISCOVERY` | **`autoSpecAllowed: false`, `valueSpecChain: null`**. 자동 스펙·코드 수정 금지. 마스터 키(`QA_ACCESS_KEY`) + 설계 사유(`rationaleNote`) 필수 |
| 2. 구현 결함 후보이나 수정 대상이 공통 코어 파일(`WorkspaceShell.tsx`, `pptx-renderer.ts` 등)이거나 파레토 허용폭(`-0.05`)을 벗어나는가? | 예 → **`SPEC_DEFICIT` 격상** | `TIER_2_SPEC_DISCOVERY` | 공통 파급 위험 차단을 위해 Tier 0 진입 거부 후 Tier 2 검토로 상정 |
| 3. 계약이 이미 확정된 단일 리프 컴포넌트의 물리·인체공학 결함이고 전 페르소나 파레토 불악화를 만족하는가? | 예 → **`IMPL_DEFECT`** | `TIER_0_PR_DRAFT` | 사전 질문 없이 `/value-spec` 5단 패킷 확정 → **`READY_FOR_PR_DRAFT`** (PR 초안까지만, 머지는 사람) |
| 4. 기존 도메인 개념 안에서의 문구·강조·용어·초안 어조 선택 문제인가? | 예 → **`CONTRACT_CHOICE`** | `TIER_1_ONE_TAP` | `P-Score` 상위 **최대 3건**만 `AWAITING_HITL_DECISION` 노출(초과분은 `DEFERRED_BACKLOG`). 기획자 1탭 승인 시 `READY_FOR_PR_DRAFT`로 합류 |

### 단계 `[2~5]` · `/value-spec` 5단 체인 실행 및 결정론 면역화
`READY_FOR_PR_DRAFT` 큐에 들어온 안건(`Tier 0` + 승인 완료된 `Tier 1`)에 대해서만 개발자 또는 코딩 에이전트가 아래 5단계를 순서대로 실행합니다.

1. **`[2] /value-spec`**: 확정된 `guaranteeSentence`(1문장 사용자 보장 약속)와 정상·경계·복구 3대 시나리오 고정.
2. **`[3] /contract-plan`**: 허용된 리프 컴포넌트(`contractInterfaces`)로만 수정 범위를 국소화(공통 코어 파일 침범 금지).
3. **`[4] /invariant-build`**: 수정 전 현재 코드에서 목표 결함 때문에 실패하는 회귀 테스트(`failingTestTarget`)를 먼저 작성한 뒤 최소 범위로 코드 수정.
4. **`[4.5] /golden-run`**: `npm run golden:fast`, `ORACLE_STRICT=1 npm run test:oracle`, `npm run typecheck`, `npm run build` 및 전 페르소나 파레토 검증(`verifyParetoNonDegradation`) 통과 확인.
5. **`[5] /gap-immunize`**: 같은 마찰이 다른 파일에서 재발해도 즉시 잡히도록 `R1` 결정론 프로브에 **양성 샘플(`PC-UX`) + 음성 샘플(`NC-UX`) 쌍**을 동봉 등록하고 PR 초안을 제출합니다.

---

## 3. 안건 상태 전이도 (Agenda State Machine)

```mermaid
stateDiagram-v2
  [*] --> READY_FOR_PR_DRAFT : IMPL_DEFECT\n(비공통 파일 & 파레토 통과)
  [*] --> AWAITING_HITL_DECISION : CONTRACT_CHOICE\n(상위 P-Score 1~3위)
  [*] --> DEFERRED_BACKLOG : CONTRACT_CHOICE\n(4위 이하 인지예산 캡핑)
  [*] --> AWAITING_TIER2_MASTER : SPEC_DEFICIT\n(미정의 정책 또는 공통 코어 파급)

  AWAITING_HITL_DECISION --> APPROVED_OPTION_A : 기획자/마스터 [안건 A 채택]
  AWAITING_HITL_DECISION --> APPROVED_OPTION_B : 기획자/마스터 [안건 B 채택]
  AWAITING_HITL_DECISION --> HOLD_DEFERRED : 기획자/마스터 [보류]

  APPROVED_OPTION_A --> READY_FOR_PR_DRAFT : 선택된 보장문으로 /value-spec 확정
  APPROVED_OPTION_B --> READY_FOR_PR_DRAFT : 선택된 보장문으로 /value-spec 확정

  AWAITING_TIER2_MASTER --> TIER2_DIRECTION_APPROVED : 마스터 전용 승인\n(+ rationaleNote + SHA-256 감사)
  AWAITING_TIER2_MASTER --> HOLD_DEFERRED : 마스터 [보류]

  TIER2_DIRECTION_APPROVED --> [*] : 인간 주도 신규 /plan 기획으로 이관\n(자동 코드 수정 안 함)
  READY_FOR_PR_DRAFT --> [*] : 5단 스킬 체인 수선 + PR 초안 제출 → 사람 머지
```
