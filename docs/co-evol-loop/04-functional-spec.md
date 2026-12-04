# 04. 기능·수식·API 명세 (Functional Specification)

본 문서는 공진화 루프 v2를 구성하는 정본 데이터 스키마, 수학 공식, REST API 입출력 규약, 35개 결정론 규칙 카탈로그 및 12대 피어 리뷰 불변식 매핑을 정의합니다.

---

## 1. `credeal/ssot/p-score.json` 정본 스키마 및 수식 명세

### 1.1 `P-Score` 우선순위 산식
결함 또는 마찰 안건 $b$가 영향을 미치는 페르소나 집합을 $\text{Affected}(b)$, 주 관련 평가 축을 $a$라 할 때 우선순위 점수 $\text{P-Score}(b)$는 다음과 같이 결정론적으로 계산됩니다.

$$
\text{P-Score}(b) = M_{\text{floor}}(b) \cdot \sum_{p \in \text{Affected}(b)} \Big( W_{\text{GTM}}(p) \cdot w_{p,a} \cdot \max\big(\delta_{\min},\; 5.0 - S^{(2)}_{p,a}\big) \Big)
$$

- $W_{\text{GTM}}(p)$: `p-score.json`의 `gtmWeights` (`P0_conversion: 1.5`, `P0_viral: 1.5`, `P1_retention: 1.2`, `OPS_foundation: 1.2`, `P2_expansion: 1.0`)
- $w_{p,a} \in [0.60, 1.00]$: 페르소나 $p$의 관측 차원 민감도(Salience, $0.5 + 0.5 \max O_{p,a}$, 관측 차원 부재 시 `0.60`)
- $\delta_{\min} = 0.25$: 최소 결손 바닥값 (`minDeficit`)
- $M_{\text{floor}}(b)$: 영향 페르소나 중 단 하나라도 과락 위험(`floorRisk === true`)이 있으면 `floorMultiplier`(`1.5`), 없으면 `1.0`

### 1.2 파레토 불악화 (`verifyParetoNonDegradation`) 판정식
수선 전 전수 페르소나 점수를 $S^{\text{before}}_p$, 수선 후 점수를 $S^{\text{after}}_p$라 할 때 Tier 0 진입을 위한 파레토 불악화 조건은 다음 두 식을 동시에 만족해야 합니다.

$$
\forall p \in \{1,\dots,10\}, \quad S^{\text{after}}_p - S^{\text{before}}_p \ge -\epsilon_{\text{hold}} \quad (\epsilon_{\text{hold}} = 0.05)
$$

$$
\forall p \in \{1,\dots,10\}, \quad \neg \text{floorRisk}^{\text{before}}_p \implies \neg \text{floorRisk}^{\text{after}}_p \quad (\text{신규 과락 무관용 } 0)
$$

### 1.3 `p-score.json` 주요 거버넌스 파라미터 표

| 필드 경로 | 기본값 | 소유/변경 권한 | 설명 |
|:---|:---:|:---:|:---|
| `ownerRole` / `mutationTier` | `"master"` / `"TIER_2_MASTER_ONLY"` | `master` 고정 | 정본 소유자 및 변경 등급 잠금 (`validatePScoreSsot` 검증) |
| `ppgtFloorCap` | `2.85` | 상향 금지 | 과락 위험 발생 시 비보상 상한선 캡 (`> 2.85` 완화 시 즉시 오류) |
| `calibrationPolicy.smallNThreshold` | `20` | $\ge 20$ 필수 | 모수 보정 및 $R^2$ 산출이 해금되는 최소 유효 세션 수 |
| `calibrationPolicy.minSpatialCoLocationSessions` | `2` | $\ge 2$ 필수 | 단일 세션 노이즈를 거르기 위한 최소 반복 세션 수 |
| `calibrationPolicy.sealedHoldoutPersonas` | `["BRK-UX-06", "BRK-UX-10"]` | 2종 이상 | 보정·수선 시 역전 여부를 감시하는 봉인 홀드아웃 페르소나 |
| `hitlGovernance.maxActiveTier1Cards` | `3` | $1 \dots 5$ | 회차당 기획자에게 동시에 노출할 최대 Tier 1 질문 수 |
| `hitlGovernance.goldenHoldTolerance` | `0.05` | $0 \dots 0.10$ | 비타깃 페르소나 파레토 비교 시 반올림 흔들림 허용폭 |
| `sharedBlastRadiusPatterns` | `["WorkspaceShell.tsx", "globals.css", "pptx-renderer.ts", ...]` | 3개 이상 | 수정 시 Tier 0 자동화를 차단하고 Tier 2로 격상할 공통 코어 파일 패턴 |

---

## 2. REST API 명세 (`/api/public/qa-workbench`)

### 2.1 `GET /api/public/qa-workbench?mode=evolution_loop`
- **쿼리 파라미터**:
  - `mode=evolution_loop` (필수)
  - `cohort`: 코호트 식별자 (기본값 `"beta-1"`)
  - `useSeed`: 실측 이벤트가 아직 0건일 때 시드 픽스처 사용 여부 (`"0"`이면 빈 실측 상태 반환, 기본값 `"1"`)
  - `qaKey`: QA 액세스 키 (`master` | `tester` | `broker`)
- **응답 (`200 OK`)**:
  ```json
  {
    "ok": true,
    "keyRole": "tester",
    "canDecideHitl": true,
    "canDecideTier2": false,
    "pScoreConfigSha256": "eb822f357823b491...",
    "report": {
      "cohort": "beta-1",
      "dataSource": "live_activity_events",
      "safetyGuards": { "passed": true, "static35RulesPassed": true, "pairedProbesPassed": true },
      "smallNConcordance": { "effectiveSampleSize": 4, "calibrationRegime": "SMALL_N_NONPARAMETRIC", "rSquared": null },
      "sealedHoldout": { "holdoutPersonaIds": ["BRK-UX-06", "BRK-UX-10"], "holdoutDriftDetected": false },
      "loopMetaKpis": { "estimatedHumanMinutes": 1.0, "maxActiveTier1Cards": 3, "pairedProbePassRate": 1 },
      "readyForBuildQueue": [],
      "awaitingHitlQueue": [],
      "tier2SpecQueue": [],
      "deferredBacklogQueue": []
    },
    "briefMarkdown": "# 공진화 루프 v2 실행 브리프..."
  }
  ```

### 2.2 `POST /api/public/qa-workbench` (`mode: "zero_hint_telemetry"`)
- **권한**: 유효한 QA 키(`master` | `tester` | `broker`) 또는 로그인 중개사 세션
- **요청 본문 (Zero-Content 규약)**:
  ```json
  {
    "mode": "zero_hint_telemetry",
    "sessionId": "zh-beta-1-01",
    "cohort": "beta-1",
    "guideKind": "broker_kit",
    "consentGranted": true,
    "viewportBucket": "mobile",
    "hintsOpened": ["1단계(제목수정)"],
    "stepVerdicts": { "m1": "PASS", "m2": "PASS" },
    "hesitationCount": 1,
    "misclickCount": 0
  }
  ```
- **핵심 동작**:
  - `consentGranted === false`이면 저장 없이 `{ "ok": true, "saved": false, "skippedByOptOut": true, "telemetry": null }` 반환.
  - 요청에 `shortAnswers` 또는 `deviceLabel` 필드가 포함되어 있어도 서버 진입 즉시 완전 폐기(`undefined`).

### 2.3 `POST /api/public/qa-workbench` (`mode: "hitl_arbiter_decision"`)
- **요청 본문**:
  ```json
  {
    "mode": "hitl_arbiter_decision",
    "agendaId": "EVO-CAL-U1_FIRST10S_CLARITY",
    "governanceTier": "TIER_1_ONE_TAP",
    "cohort": "beta-1",
    "choice": "APPROVED_OPTION_A",
    "decidedByName": "이상덕 위원",
    "rationaleNote": "선택적 메모 (Tier 2 방향 확정 시에는 필수)"
  }
  ```
- **상태 코드 및 에러 코드**:
  - `200 OK`: 승인/보류 기록 완료 (Tier 1은 `qa_hitl_arbiter_decision`, Tier 2는 `qa_tier2_governance_audit` + `pScoreConfigSha256` 저장)
  - `400 TIER2_RATIONALE_REQUIRED`: Tier 2 `TIER2_DIRECTION_APPROVED` 요청에 `rationaleNote`가 비어 있을 때
  - `403 FORBIDDEN_ARBITER_ROLE`: `broker` 키로 Tier 1/2 판정을 시도했을 때
  - `403 FORBIDDEN_TIER2_MASTER_ONLY`: `tester` 키로 Tier 2(`SPEC_DEFICIT` 또는 `PSCORE-*`) 승인을 시도했을 때

---

## 3. 35개 정적·결정론 규칙 및 양·음성 프로브 명세 요약

상세 개별 정의는 [`docs/qa/R1_DETERMINISTIC_PROBE_SPEC.md`](../qa/R1_DETERMINISTIC_PROBE_SPEC.md)와 [`src/lib/qa/broker-ux-ppgt-loop.ts`](../../src/lib/qa/broker-ux-ppgt-loop.ts)에 구현되어 있습니다.

- **`R1-DOM-01` ~ `R1-DOM-22` (22개 DOM 물리 규칙, LLM 호출 0회)**:
  - **U1 (첫 10초 명확성)**: 차단 모달 `0`, 첫 화면 행동 그룹 $\le 8$, 중복 CTA `0`, 0건 빈 목록 소음 `0`, 비클릭 장식 배지 혼선 `0`.
  - **U2 (시각·모바일 인체공학)**: 가로 넘침 $\le 2\text{px}$, 단추 잘림 `0`, `44px` 미만 단추 `0`, 저대비 `0`, 깨진 이미지 `0`, 데스크톱 3열 상단 $\le 150\text{px}$, 가상 키보드 안전영역 회피.
  - **U3 (흐름 탄력성)**: 과업 완주 가능, 콘솔 에러 `0`, HTTP 5xx `0`, 복귀 동선 명확성.
  - **C1~C3 (도메인 정직성·품격·안전)**: 출처·저장 신호 명시, 독성 토큰 `0`, 금지 어휘 `0`, 산출물 유효성, 블라인드·법정 고지 위반 `0`, 안심 문구 노출.
- **`R1-STAT-23` ~ `R1-STAT-35` (13개 정적 통계·거버넌스 불변식)**:
  - `TC21`(`provisional` 모집단 비중 `null`), `TC23`(`0.5` 임의 대치 금지), `TC34`(민감 차원 금지), `INV-403`(고정 차원 vs 일시 상태 분리), `[SIMULATED] ` 접두사 강제, 개인 타겟팅 금지, 과락 캡 `2.85`, 스팬 그라운딩 $\ge 0.5$, 아첨 편차 $< 2.0$, `p-score.json` 마스터 잠금, $N < 20$ 모수 잠금, 홀드아웃 분리, 양·음성 6종 대칭 통과.

---

## 4. 12대 피어 리뷰 보완 포인트 ↔ 자동 검증 테스트 대조표

[`src/tests/qa/self-evolving-loop.test.tsx`](../../src/tests/qa/self-evolving-loop.test.tsx)의 6개 통합 스위트가 아래 12개 요구사항을 상시 검증합니다.

| 보완 포인트 | 테스트 케이스 번호 | 핵심 단언(Assertion) |
|:---|:---:|:---|
| 높음 #8 (자유 텍스트 폐기 & Opt-out) | Test `1`, `6` | `shortAnswers`/`deviceLabel` `undefined` 확인, `consentGranted: false` 무저장 확인, UI 토글 동작 확인 |
| 높음 #1 ($N < 20$ 비모수 잠금 & `n=1` 제거) | Test `2` | `calibrationRegime === 'SMALL_N_NONPARAMETRIC'`, `rSquared === null`, `n=1` 실패 항목 미승격 단언 |
| 높음 #2 (`p-score.json` 정본 & SHA-256) | Test `3` | Node `crypto` SHA-256 일치, `ownerRole !== 'master'` 및 `ppgtFloorCap > 2.85` 거부 단언 |
| 높음 #3 & 낮음 #1 (공통 파일 격상 & 파레토 `0.05`) | Test `3` | `pptx-renderer.ts` 수선이 Tier 0 제외 → Tier 2로 격상됨, `-0.04` 허용 vs `-0.09`/신규 과락 차단 단언 |
| 높음 #7 & 낮음 #2 (`SPEC_DEFICIT` 동결 & 마스터 감사) | Test `4` | `autoSpecAllowed === false`, `valueSpecChain === null`, `tester` 키 `403`, `master` 키 감사 해시 기록 단언 |
| 높음 #6 & 중간 #1~#4 (35규칙·양음성·상한 3건·홀드아웃) | Test `5` | `35/35` 통과, `PC-UX` 3종 + `NC-UX` 3종 통과, 5개 안건 중 활성 3건 캡핑(`deferred` 2건), `BRK-UX-06` 표류 감지 단언 |
