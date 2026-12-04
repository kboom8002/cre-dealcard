# 04. 기능·수식·API 명세 (Functional Specification — v2.1)

본 문서는 공진화 루프 v2.1을 구성하는 정본 데이터 스키마, 수학 공식, 실운영 마찰 어댑터 규약, REST API 입출력, `35 + 6 = 41` 결정론 규칙 카탈로그 및 불변식·면역 테스트 매핑을 정의합니다.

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
  - *(예시: `261204` 사이클에서 `ImEditorPanels.tsx`의 `37px` 터치 타깃 결함은 `BRK-UX-03`·`BRK-UX-04` 과락을 유발해 `P-Score = 17.46` 최우선 `P0_immediate`로 산출됨)*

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
| `calibrationPolicy.minSpatialCoLocationSessions` | `2` | $\ge 2$ 필수 | 단일 세션 노이즈를 거르기 위한 최소 반복 세션 수 (`n=1` 가드) |
| `calibrationPolicy.sealedHoldoutPersonas` | `["BRK-UX-06", "BRK-UX-10"]` | 2종 이상 | 보정·수선 시 역전 여부를 감시하는 봉인 홀드아웃 페르소나 |
| `hitlGovernance.maxActiveTier1Cards` | `3` | $1 \dots 5$ | 회차당 기획자에게 동시에 노출할 최대 Tier 1 질문 수 |
| `hitlGovernance.goldenHoldTolerance` | `0.05` | $0 \dots 0.10$ | 비타깃 페르소나 파레토 비교 시 반올림 흔들림 허용폭 |
| `sharedBlastRadiusPatterns` | `["WorkspaceShell.tsx", "globals.css", "pptx-renderer.ts", ...]` | 3개 이상 | 수정 시 Tier 0 자동화를 차단하고 Tier 2로 격상할 공통 코어 파일 패턴 |

---

## 2. 실운영 마찰 어댑터 명세 (`OperationalFrictionSummary`, v2.1)

`src/lib/qa/self-evolving-loop.ts`는 자발적 베타 텔레메트리 외에 `activity_events` 원장의 비자발적 운영 마찰 이벤트를 수집·분류합니다.

### 2.1 탐지 규칙 및 소표본 가드
1. **자동저장 폭주 탐지 (`kind: 'autosave_burst'`)**:
   - 동일 `entity_id`(또는 `buildingId`/`actor_id`)에 대해 **30분(`1,800,000ms`) 슬라이딩 윈도우 내 `im_upserted` 이벤트가 `8`회 이상** 집중 발생하면 `BURST-IM-*` 이상 징후로 포착합니다.
   - 포커스 복귀(`focus`/`visibilitychange`) 과잉 동기화나 `keepalive` 64KB 한도 초과 재시도 루프를 조기 경보합니다.
2. **런타임 오류 집계 (`kind: 'runtime_error'`)**:
   - `client_error_reported` 및 `system_error` 이벤트를 오류 참조코드(`ERR-XXXX`, 예: `ERR-53FE`, `ERR-0029`) 단위로 묶고 독립 세션/액터 수를 계산합니다.
3. **승격 기준 (`minSpatialCoLocationSessions >= 2`)**:
   - `distinctSessions === 1` (`n=1`): 페르소나 가중치 및 실행 큐에 영향을 주지 않고 `observedAnomalies` 및 브리프 `1-B` 섹션에만 기록(`promotedToAgenda: false`).
   - `distinctSessions >= 2`: `classifyRootCauseGate({ sourceKind: 'operational_runtime_error', ... })`를 거쳐 비공통 리프 파일이면 `TIER_0_PR_DRAFT` (`EVO-OPS-ERRXXXX`), 공통 코어 경계면 `TIER_2_SPEC_DISCOVERY` 안건으로 자동 승격(`promotedToAgenda: true`).

### 2.2 데이터 인터페이스
```ts
export interface OperationalAnomalyItem {
  kind: 'runtime_error' | 'autosave_burst';
  code: string;                 // 예: 'ERR-53FE', 'BURST-IM-[UUID]'
  boundaryOrSurface: string;    // 예: 'public-im-lite', 'workspace:im'
  eventCount: number;
  distinctSessions: number;
  promotedToAgenda: boolean;
  noteKo: string;
}

export interface OperationalFrictionSummary {
  clientErrorEvents: number;
  uniqueErrorRefs: string[];
  autosaveBurstCount: number;
  promotedOperationalAgendas: number;
  observedAnomalies: OperationalAnomalyItem[];
}
```

---

## 3. REST API 명세 (`/api/public/qa-workbench`)

### 3.1 `GET /api/public/qa-workbench?mode=evolution_loop`
- **쿼리 파라미터**:
  - `mode=evolution_loop` (필수)
  - `cohort`: 코호트 식별자 (기본값 `"beta-1"`, 전체 운영 로그 통합 조회 시 `"all"`)
  - `useSeed`: 실측 이벤트가 0건일 때 시드 픽스처 사용 여부 (`"0"`이면 빈 실측 상태 반환, 기본값 `"1"`)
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
      "cohort": "all",
      "dataSource": "live_activity_events",
      "safetyGuards": {
        "passed": true,
        "static35RulesPassed": true,
        "v21ExtendedProbesPassed": true,
        "pairedProbesPassed": true,
        "holdoutGuardIntact": true
      },
      "smallNConcordance": {
        "effectiveSampleSize": 4,
        "calibrationRegime": "SMALL_N_NONPARAMETRIC",
        "rSquared": null
      },
      "sealedHoldout": {
        "holdoutPersonaIds": ["BRK-UX-06", "BRK-UX-10"],
        "holdoutMeanScore": 5.0,
        "holdoutDriftDetected": false
      },
      "operationalFriction": {
        "clientErrorEvents": 5,
        "uniqueErrorRefs": ["ERR-53FE"],
        "autosaveBurstCount": 1,
        "promotedOperationalAgendas": 0,
        "observedAnomalies": []
      },
      "readyForBuildQueue": [],
      "awaitingHitlQueue": [],
      "tier2SpecQueue": [],
      "deferredBacklogQueue": []
    },
    "briefMarkdown": "# 공진화 루프 v2 실행 브리프..."
  }
  ```

### 3.2 `POST /api/public/qa-workbench` (`mode: "zero_hint_telemetry"`)
- **권한**: 유효한 QA 키(`master` | `tester` | `broker`) 또는 로그인 중개사 세션
- **핵심 규약**:
  - `consentGranted === false`이면 저장 없이 `{ "ok": true, "saved": false, "skippedByOptOut": true, "telemetry": null }` 반환.
  - `shortAnswers`·`deviceLabel` 등 모든 자유 텍스트 필드는 서버 수신 즉시 폐기(`undefined`).

### 3.3 `POST /api/public/qa-workbench` (`mode: "hitl_arbiter_decision"`)
- **상태 코드 및 에러 코드**:
  - `200 OK`: 승인/보류 기록 완료 (Tier 1은 `qa_hitl_arbiter_decision`, Tier 2는 `qa_tier2_governance_audit` + `pScoreConfigSha256` 저장)
  - `400 TIER2_RATIONALE_REQUIRED`: Tier 2 `TIER2_DIRECTION_APPROVED` 요청에 `rationaleNote`가 비어 있을 때
  - `403 FORBIDDEN_ARBITER_ROLE`: `broker` 키로 Tier 1/2 판정을 시도했을 때
  - `403 FORBIDDEN_TIER2_MASTER_ONLY`: `tester` 키로 Tier 2(`SPEC_DEFICIT` 또는 `PSCORE-*`) 승인을 시도했을 때

---

## 4. `35 + 6 = 41` 결정론 규칙 카탈로그 및 실브라우저 프로브 명세

상세 개별 정의는 [`docs/qa/R1_DETERMINISTIC_PROBE_SPEC.md`](../qa/R1_DETERMINISTIC_PROBE_SPEC.md)와 [`src/lib/qa/broker-ux-ppgt-loop.ts`](../../src/lib/qa/broker-ux-ppgt-loop.ts)에 구현되어 있습니다.

1. **`R1_STATIC_35_RULES` (기본 35규칙, `verifyR1Static35Rules`)**:
   - **`R1-DOM-01` ~ `R1-DOM-22` (22개 DOM 물리 규칙)**: 차단 모달 `0`, 행동 그룹 $\le 8$, 중복 CTA `0`, 빈 목록 소음 `0`, 장식 배지 혼선 `0`, 가로 넘침 $\le 2\text{px}$, 단추 잘림 `0`, `44px` 미만 터치 타깃 `0`, CSS Color 4(`oklch` 지원 `<canvas>`) 저대비 `0`, 깨진 이미지 `0`, 3열 상단 $\le 150\text{px}$, 가상 키보드 회피, 과업 완주, 콘솔/5xx 에러 `0`, 복귀 경로, 출처/저장 신호, 독성 토큰·금지 어휘 `0`, 산출물 유효성, 블라인드·법정 고지 무결성.
   - **`R1-STAT-23` ~ `R1-STAT-35` (13개 정적 통계·거버넌스 불변식)**: `TC21`, `TC23`, `TC34`, `INV-403`, `[SIMULATED] ` 접두사, 개인 타겟팅 금지, `PPGT_FLOOR_CAP === 2.85`, 스팬 그라운딩 $\ge 0.5$, 아첨 편차 $< 2.0$, `p-score.json` 마스터 잠금, $N < 20$ 모수 잠금, 홀드아웃 분리, `PC-UX` $\times$ `NC-UX` 6종 대칭 통과.
2. **`R1_V21_DYNAMIC_AND_ARTIFACT_RULES` (v2.1 확장 6규칙, `verifyR1V21ExtendedProbes`)**:
   - **`R1-DYN-01`**: 에디터 스크롤(`200px`) 후 상단 고정 헤더(`z-30`)와 `WorkspaceStepBar`(`sticky top-0 z-20`) 비겹침(`stickyHeaderOverlapDetected !== true`, 위반 시 `U2` `-1.50` 감점).
   - **`R1-DYN-02`**: `MAX_KEEPALIVE_BYTES = 56_000` 초과 페이로드의 탭 전환(`visibilitychange`) 시 `keepalive` 자동 해제로 `Failed to fetch` 원천 차단.
   - **`R1-DYN-03`**: 창 복귀(`focus`) 시 구조적 스냅샷 지문 비교 무음 스킵 및 `60초` 쓰로틀로 과잉 `im_upserted` 재저장 루프 차단.
   - **`R1-DYN-04`**: QA 점검 안내서(`docs/` === `credeal/ssot/qa-kits/` 바이트 일치) 초기 `#ch2` 해시 진입·클릭·`focus-mode` 및 `IntersectionObserver` 좌측 목차 활성 동기화.
   - **`R1-ART-01`**: PPTX와 Vector PDF가 단일 `PreparedSlideDeck` SSOT 및 선택 가능한 한글 벡터 텍스트·6종 에디션 명도비·기하 오버플로 `0px`을 1:1 보장(Sharp SVG 내 `<text>` `0건` 포함).
   - **`R1-ART-02`**: 공개 모바일 IM 뷰어 `next/image` 로컬 시드(`localhost`/`127.0.0.1`) 상대 경로 정규화 및 비등록 외부 호스트 `unoptimized` 처리로 `ERR-53FE` 서버 렌더 크래시 차단.

---

## 5. 불변식 & 실전 감사 면역 테스트 대조표

| 검증 스위트 | 핵심 커버리지 및 단언(Assertion) |
|:---|:---|
| [`src/tests/qa/self-evolving-loop.test.tsx`](../../src/tests/qa/self-evolving-loop.test.tsx) (6 케이스) | ① Zero-Content 자유 텍스트 폐기 & Opt-out ② $N < 20$ 비모수 잠금 & `n=1` 필터 ③ `p-score.json` SHA-256 & 공통 코어 파일 Tier 2 격상 & 파레토 `0.05` ④ `SPEC_DEFICIT` `null` 동결 & 마스터 전용 감사 ⑤ 35규칙·양음성 쌍·활성 3건 캡핑·홀드아웃 표류 감지 ⑥ 웹 보드 동의 UI 동작 |
| [`src/tests/unit/audit-261204-immunity.test.ts`](../../src/tests/unit/audit-261204-immunity.test.ts) (8 케이스) | ① 천 단위 쉼표(`68,000만원`) 분리 방지 ② Sharp 지도 오버레이 `<text>` `0건`(Rule 66) ③ 도보권(`<=1km`) 역세권 집계 & 상권 합산 일치 ④ `PreparedSlideDeck` 기대 렌트롤 `평` 변환 및 Vector HTML 수치(`88,000`/`6,800`/`3.38%`/이메일) 1:1 일치 ⑤ `56KB` 초과 `keepalive` 해제 및 `markClean` 동기화 ⑥ QA 키트 바이트 미러링 및 해시 동기화 ⑦ `ERR-53FE` 호스트 안전 정규화 ⑧ v2.1 6대 센서 및 `BURST-IM` / `ERR-53FE` `n=1` 가드 vs `n>=2` 자동 승격 검증 |
