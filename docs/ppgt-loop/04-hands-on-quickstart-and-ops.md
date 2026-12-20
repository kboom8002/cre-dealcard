# 04. 초심자 10분 실습(Hands-On) · 트러블슈팅 · 운영 매뉴얼

> **이 장에서 배울 것**
> 1. CRE DealCard 레포지토리의 PPGT 파일 지도 한눈에 보기
> 2. **Windows PowerShell 5.1 기준 10분 따라하기 실습 4단계** (명령어·기대 출력·해석법)
> 3. 점수 하락 시 **3대 근본원인 진단 의사결정 트리**
> 4. 초심자가 가장 자주 빠지는 **7가지 함정(Anti-Patterns)과 처방전**
> 5. 팀 규모별 운영 체크리스트 (초기 1~3인 → 10인 UAT → $N_{\text{eff}} \ge 20$ 상용화)

---

## 1장. 레포지토리 PPGT 파일 지도

| 구분 | 경로 | 역할 |
| :--- | :--- | :--- |
| **1·2세대 핵심 엔진** | `src/lib/qa/broker-ux-ppgt-loop.ts` | 10종 페르소나, 23차원, `R1_STATIC_35_RULES`, `R1_V21_DYNAMIC_AND_ARTIFACT_RULES` (6개), `R2`/`R3` 혼합, `NC-UX-01..03`, `P-Score` |
| **3자 SSOT 문서·스키마** | `docs/qa/ppgt-broker-ux/persona-catalog.json`<br/>`docs/qa/ppgt-broker-ux/persona-catalog.schema.json`<br/>`docs/qa/ppgt-broker-ux/PERSONA_PROFILES.md` | JSON 카탈로그, 스키마, 사람용 프로필 문서 (Rule 84 잠금) |
| **3세대 실측 동반 모듈** | `src/lib/qa/empirical-uat-ppgt-archetypes.ts` | 익명 일반화 아키타입 4종(`EMP-*`), 현장 차원 4종(`EMP_D06~D09`), PII 검증기, `NC-EMP-01..02` |
| **베이지안 보정 엔진** | `src/domain/qa/ppgt-phase2-calibrator.ts` | 순수 결정론 모듈: $N_{\text{eff}}$, $\mu_{\text{cal}}$, 승격 게이트, `P-Score` 백로그 정렬 |
| **보정 CLI 스크립트** | `scripts/qa/ppgt-phase2-calibrate.ts` | `--input` (JSON) 또는 `--pull-db` (읽기 전용 DB 조회)로 원장 생성 |
| **익명 관측 & 보정 원장** | `docs/qa/uat-observations-261220.json`<br/>`docs/qa/ppgt-calibration-ledger.json` | 비PII 관측 레코드 원본 & 최신 베이지안 보정 결과 원장 |
| **자동 검증 테스트** | `src/tests/workspace/broker-ux-ppgt-loop.test.ts`<br/>`src/tests/qa/empirical-uat-ppgt-archetypes.test.ts` | 3자 SSOT 정합성, 35규칙, 음성 대조군, PII 차단, 확장 프로브 자동 테스트 |
| **프로브 상세 명세** | `docs/qa/R1_DETERMINISTIC_PROBE_SPEC.md` | `R1` DOM 측정 상세 기준서 |

---

## 2장. 초심자 10분 따라하기 4단계 실습 (PowerShell 5.1)

> [!NOTE]
> 아래 명령어는 모두 프로젝트 루트(`c:\Users\User\cre-dealcard`)에서 **Windows PowerShell 5.1** 기준으로 실행합니다. 사내/로컬 인증서 오류 방지를 위해 `$env:NODE_OPTIONS="--use-system-ca"`를 앞에 붙입니다. (`&&` 대신 `;`를 사용하세요.)

### 실습 1. 기존 3자 SSOT · 35규칙 · 아첨 방지 음성 대조군 검증 (1분)
```powershell
$env:NODE_OPTIONS="--use-system-ca"; npx vitest run src/tests/workspace/broker-ux-ppgt-loop.test.ts
```
- **무엇을 확인하나요?**
  - `BROKER_UX_PERSONAS` (10종), `BROKER_UX_DIMENSION_DEFS` (23차원), `R1_STATIC_35_RULES` (35규칙)이 JSON/Markdown과 **1:1로 일치**하는지
  - 양성 대조군(`PC-UX-01..03`)이 `>= 4.6`, 음성 대조군(`NC-UX-01..03`)이 `<= 2.9` + `floorRisk === true`인지
- **기대 결과**: `Test Files 1 passed (1)` · `Tests 4 passed (4)`

### 실습 2. 실측 익명 아키타입 · PII 차단 · 현장 프로브 검증 (1분)
```powershell
$env:NODE_OPTIONS="--use-system-ca"; npx vitest run src/tests/qa/empirical-uat-ppgt-archetypes.test.ts
```
- **무엇을 확인하나요?**
  - `EMP-QA-IOS`, `EMP-BRK-BYOD`, `EMP-DAY0-NEW`, `EMP-RCV-KAKAO` 안에 실명·이메일·전화번호·지번이 **단 1건도 없는지**
  - `TC21`(`populationShare: null`), `TC23`(결측 사유 명시), `TC34`(민감 차원 0건) 위반이 없는지
  - `NC-EMP-01`, `NC-EMP-02`가 `<= 2.9` 과락으로 잡히는지
- **기대 결과**: `Test Files 1 passed (1)` · `Tests 4 passed (4)`

### 실습 3. 내 익명 관측 JSON으로 베이지안 보정 원장 생성해 보기 (3분)
기존 원장을 덮어쓰지 않고 **연습용 출력 경로(`--out`)**로 직접 돌려 보세요.

```powershell
$env:NODE_OPTIONS="--use-system-ca"; npx tsx scripts/qa/ppgt-phase2-calibrate.ts --input docs/qa/uat-observations-261220.json --out scratch/practice-ledger.json
```
- **기대 JSON 출력 요약**:
  - `"ok": true`
  - `"overallStatus": "partial_calibration"`
  - `"effectiveSampleSizeNEff": 3.9644`
  - `"observationCount": 4`
  - `CRE-PRO-01`: `muS: 4.18` → `muCal: 4.0097`
  - `CRE-BUY-01`: `muS: 4.22` → `muCal: 4.0575`
  - `CRE-JRN-01`: `muS: 4.28` → `muCal: 4.1567`

**응용 실험 (직접 바꿔 보세요!)**: 관측 JSON을 복사해 샘플 데이터를 추가할 때는 반드시 아래 **비PII 스키마**를 지키세요.
```json
[
  {
    "observationId": "anon-uat-batch-001",
    "brokerSlug": "emp-day0-new-anon",
    "cadence": "daily",
    "editDiffRatio": 0.18,
    "timeToReadySec": 480,
    "brokerRating1To5": 4.2,
    "readerRating1To5": 4.1,
    "sampleWeight": 1.0,
    "axisFeedback": {
      "U1_first10s_clarity": 4.3,
      "U2_visual_ergonomics": 4.1,
      "U3_flow_resilience": 4.2,
      "C1_provenance_honesty": 4.4,
      "C2_artifact_shareability": 4.0,
      "C3_safe_domain_fit": 4.3
    },
    "observedAt": "2026-12-21T09:00:00.000Z"
  }
]
```
*(실습 후 연습 파일 `scratch/practice-ledger.json`은 자유롭게 삭제하거나 커밋에서 제외하세요.)*

### 실습 4. 읽기 전용 실DB 텔레메트리 보정(`--pull-db`) 이해하기 (안전 경계)
운영 환경의 실제 익명 텔레메트리를 끌어와 보정할 때는 다음 명령을 씁니다.
```powershell
# 실행 시 .env.local의 Supabase URL / Service Role Key가 필요 (비밀값 출력 금지!)
$env:NODE_OPTIONS="--use-system-ca"; npx tsx --env-file=.env.local scripts/qa/ppgt-phase2-calibrate.ts --pull-db --broker <익명_또는_대상_슬러그> --out docs/qa/ppgt-calibration-ledger.json
```
- **안전 보장**:
  - **DB 쓰기 0건 · 외부 발송 0건** (100% 읽기 전용 `select`만 수행)
  - QA 자동 시드 초안은 제외하고 실제 작성/발행, `qa_byod_anonymized_diff`, `magazine_analytics`(`open`/`read`/`deal_inquiry`/`reply`), Closed UAT 설문(`poc_surveys.step_index = 91`)만 집계합니다.

---

## 3장. 평가 결과 해석 & 3대 근본원인 진단 의사결정 트리

점수가 낮게 나왔을 때 무조건 UI 코드부터 고치면 헛수고하기 쉽습니다. 먼저 **어디가 원인인지** 3갈래로 가르세요.

```mermaid
flowchart TD
    LOW["PPGT 평가 저득점 또는 floorRisk 발생"] --> Q1{"R1 물리 점수가<br/>5.0 미만인가?"}
    Q1 -->|"예 (R1 < 5.0)"| A["원인 A: 실제 UI·자산·흐름 결함<br/>→ 해당 컴포넌트·API 최소 수정 후<br/>R1 재측정으로 Δ > 0 확인"]
    Q1 -->|"아니오 (R1 = 5.0)"| Q2{"R3가 인용한 화면 요소에<br/>배지·문구가 누락됐나?"}
    Q2 -->|"예 (셀렉터/슬라이스 누락)"| C["원인 C: 측정 프로브 결함<br/>→ visibleBadges 등 DOM 수집기 보완<br/>(제품 코드는 건드리지 않음!)"]
    Q2 -->|"아니오 (실제로 화면에 없음)"| B["원인 B: 첫 화면 신뢰·안내 카피 부족<br/>→ 출처·안심·복구 안내 문구 보강 후<br/>재평가로 floorRisk 해소 확인"]
```

> [!IMPORTANT]
> **R3 LLM Judge 비용·승인 원칙**:  
> 평소 반복 수정 중에는 비용 0원·100% 재현되는 **`R1 + R2` 결정론 검증을 기본값**으로 돌리세요. 토큰이 드는 전체 다중 페르소나 **`R3`(`--with-llm-judge`) 재평가는 자동 실행하지 말고, 꼭 필요한 마일스톤에서 승인 후 실행**하세요. API 키(`OPENAI_API_KEY`)나 모델 오류(`401`, `404`, `incomplete`)가 나면 조용히 다른 모델로 바꾸지 말고 **즉시 중단하고 보고(Fail-Loud)**해야 합니다.

---

## 4장. 초심자가 가장 자주 빠지는 7가지 함정과 처방전

| # | 흔한 실수 (Anti-Pattern) | 왜 위험한가? | 올바른 처방전 |
| :---: | :--- | :--- | :--- |
| **1** | **보상적 평균 내기** | 5개 축 `5.0`이 1개 치명 축 `1.5`를 가려버림 | 항상 `floorRisk` 발동 시 `<= 2.85` 강제 캡 유지 |
| **2** | **모르는 차원에 `0.5` 넣기** | 관측 안 한 값을 "보통"으로 위조해 점수 왜곡 | `estimate: null` + `missingReason` 명시 (`TC23`) |
| **3** | **소표본으로 비중 추측하기** | 3~4명 데이터로 시장 전체를 단정 | $N_{\text{eff}} < 20$ 구간에서는 `populationShare: null` 잠금 (`TC21`) |
| **4** | **근거 없는 LLM 칭찬 신뢰** | 화면에 없는 버튼을 칭찬하는 환각 혼입 | `groundedRatio >= 0.5` & `|mean(R3) - R2| < 2.0` 검증 필수 |
| **5** | **실제 고객 정보 직접 기입** | 개인정보 유출 및 특정 개인 표적화 위험 | `EMP-*` 익명 일반화 + PII 정규식 테스트 자동 차단 |
| **6** | **기존 3자 SSOT 직접 뜯어고치기** | Rule 84 등 검증된 기존 테스트 대량 파손 | 동반 계층(Companion Layer) + 선택(`?`) 필드로 무파괴 확장 |
| **7** | **마찰 횟수 하드코딩** | 코드를 고쳐도 점수가 안 올라 개선 검증 불가 | 항상 실시간 DOM 상태에서 동적으로 계산 |

*(보너스 — Next.js 격리 프로브 팁: `.env.local`의 원격 DB 키를 `delete process.env.KEY`로 지우면 Next.js `@next/env`가 다시 읽어버립니다. 격리 샌드박스 실행 시에는 반드시 **빈 문자열(`''`)로 덮어써서** 운영 DB 오염을 원천 차단하세요.)*

---

## 5장. 팀 규모별 단계적 운영 체크리스트

| 단계 | 목표 $N_{\text{eff}}$ | 권장 루틴 | 핵심 통과 기준 |
| :--- | :---: | :--- | :--- |
| **Phase 0: 내부 기초(1~3인)** | `0` (`provisional`) | 매 기능 변경 시 `R1 + R2` 테스트 실행, 핵심 마일스톤에만 `R3` 승인 실행 | 3자 SSOT 일치, `NC-* <= 2.9`, `PC-* >= 4.6`, 콘솔/5xx `0`건 |
| **Phase 1: 초기 10인 UAT** | `3 ~ 12` (`partial_calibration`) | 매 라운드 피드백을 비PII JSON으로 누적 → `ppgt-phase2-calibrate.ts` 실행, 새 결함은 선택 필드로 센서화 | `P0_immediate`(`anyFloorRisk`) 0건, 422 원클릭 복구 경로 확보, 상용 무균실(개발자 UI 0건) |
| **Phase 2: 30인 베타 확장** | `12 ~ 20` (`partial_calibration`) | `editDiffRatio`·열람/회신·Closed UAT 설문을 읽기 전용 `--pull-db`로 주간 갱신 | 사전/실측 괴리 축소, `populationShare` 여전히 `null` 유지 |
| **Phase 3: 상용화 정식 보정** | **`>= 20` (`calibrated`)** | 반기/분기별 사전 정밀도 재점검, 신규 업종 기능 추가 시 확장 차원 1~2개 동반 추가 | $N_{\text{eff}} \ge 20$ 달성, 모집단 비중 해제 검토, 핵심 과락 재발 `0`건 |

---

> **문서 끝 — 관련 문서 바로가기**  
> [← 00. 입문 총괄 · 용어 사전](./README.md) · [01. 핵심 이론 & 손계산](./01-core-theory-and-architecture.md) · [02. 베이지안 보정 & 진화](./02-bayesian-empirical-calibration.md) · [03. 업종 특화 플레이북](./03-domain-adaptation-playbook.md)
