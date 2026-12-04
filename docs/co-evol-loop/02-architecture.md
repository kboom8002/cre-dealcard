# 02. 시스템 아키텍처 (Architecture) — 계층 구조와 데이터·권한 경계

## 1. 전체 5계층 아키텍처 개요

공진화 루프 v2는 **프론트엔드 수집 경계 → 서버리스 이중 영속 계층 → 정본 수식·페르소나 코어 → 3분류 거버넌스 엔진 → 운영자 보드 & CLI**의 5개 계층으로 구성됩니다. 런타임 의존성을 최소화하여 외부 LLM 호출 없이도 결정론적으로 동작합니다.

```mermaid
flowchart TB
  subgraph L0["Layer 0 · 동의 기반 수집 표면 (Consent-First Surfaces)"]
    W1["/testguide 통합 웹 허브\n(무힌트 4단계 + 동의 토글)"]
    K1["기획자용 큰글씨 HTML 키트\n(/api/public/testguide-assets/kits/planner)"]
    K2["대표공인중개사 실전 HTML 키트\n(/api/public/testguide-assets/kits/broker)"]
    P1["작업실 빨간펜 핀 & BYOD 익명 Diff"]
  end

  subgraph L1["Layer 1 · QA 워크벤치 API & 권한 경계 (/api/public/qa-workbench)"]
    ING["Zero-Content Ingress Filter\n(consentGranted 검사 · shortAnswers 즉시 폐기)"]
    RBAC["3단계 QA 키 권한 검증기\n(broker < tester < master)"]
    DB[("Supabase activity_events\n+ Process Memory Ring Buffer")]
  end

  subgraph L2["Layer 2 · 정본 수식 & 결정론 페르소나 코어 (src/lib/qa/)"]
    SSOT["credeal/ssot/p-score.json\n+ p-score-ssot.ts (SHA-256 지문)"]
    PPGT["broker-ux-ppgt-loop.ts\n10 페르소나 × 23 차원\nR1 35규칙 + PC/NC 6종 쌍 검증"]
    FLY["redpen-flywheel-analyzer.ts\n용어 승격 & 40%+ 재수정 필드 집계"]
  end

  subgraph L3["Layer 3 · 공진화 합성 엔진 (self-evolving-loop.ts)"]
    CAL["소표본 비모수 보정기 (N<20 잠금)\n& 봉인 홀드아웃(BRK-UX-06·10) 감시"]
    GATE["3분류 근본원인 게이트\n(classifyRootCauseGate)"]
    VSPEC["/value-spec 5단 작업 패킷 합성기\n(SPEC_DEFICIT은 null 동결)"]
  end

  subgraph L4["Layer 4 · 인간 결정 & 에이전트 실행 인터페이스"]
    UI["SelfEvolvingHitlPanel.tsx\n(Tier 1 1탭 · Tier 2 마스터 감사 · 브리프 복사)"]
    CLI["scripts/qa/run-self-evolving-loop.ts\n(evolution-queue.json / evolution-brief.md)"]
  end

  W1 & K1 & K2 & P1 --> ING --> DB
  DB --> CAL
  SSOT --> PPGT & CAL & GATE
  PPGT & FLY --> GATE --> VSPEC
  VSPEC --> UI & CLI
  UI -->|"POST hitl_arbiter_decision"| RBAC --> DB
```

---

## 2. 핵심 모듈별 책임 및 파일 매핑

| 계층 | 파일 경로 | 핵심 역할 및 불변 책임 |
|:---|:---|:---|
| **SSOT 정본** | `credeal/ssot/p-score.json` | `P-Score` 수식, GTM 가중치, `floorMultiplier`(`1.5`), `ppgtFloorCap`(`2.85`), `smallNThreshold`(`20`), `maxActiveTier1Cards`(`3`), `goldenHoldTolerance`(`0.05`), 공통 파일 목록(`sharedBlastRadiusPatterns`) 보관 |
| **정본 로더** | `src/lib/qa/p-score-ssot.ts` | 정적 JSON import(서버·브라우저 공용, Turbopack NFT 과추적 0건), 스키마 검증(`validatePScoreSsot`), 순수 TS SHA-256 해시(`P_SCORE_CONFIG_SHA256`), 파레토 검증(`verifyParetoNonDegradation`), 공통 파일 판별(`isSharedBlastRadiusFile`) |
| **페르소나 & R1** | `src/lib/qa/broker-ux-ppgt-loop.ts` | 10종 미시 타깃 페르소나(`BRK-UX-01`..`10`), 23개 차원, `R1` 6축 결정론 채점, `R2` 비보상 과락 캡(`<= 2.85`), 35개 정적·물리 규칙(`R1_STATIC_35_RULES`), 양·음성 대칭 검증(`verifyDeterministicProbePairs`) |
| **플라이휠 집계** | `src/lib/qa/redpen-flywheel-analyzer.ts` | `qa_pin_created`(빨간펜 원문→교정문 2회 이상 반복) 및 `qa_byod_anonymized_diff`(필드별 수동 재수정률 $\ge 40\%$) 집계 |
| **공진화 엔진** | `src/lib/qa/self-evolving-loop.ts` | Zero-Content 살균기, 소표본 비모수 일치도(`SmallNConcordanceSummary`), 홀드아웃 감시, 3분류 근본원인 게이트, Tier 1 상한 캡핑, 루프 메타 KPI, 마크다운 실행 지시서 렌더링 |
| **API & 감사** | `src/app/api/public/qa-workbench/route.ts` | `GET ?mode=evolution_loop`, `POST mode=zero_hint_telemetry`, `POST mode=hitl_arbiter_decision` 처리 및 `qa_tier2_governance_audit` 마스터 전용 감사 기록 |
| **정적 안내서 서빙** | `src/app/api/public/testguide-assets/[...slug]/route.ts` | `credeal/ssot/qa-kits/` 내 기획자·중개인 HTML 키트를 QA 게이트 통과 사용자에게 `HTTP 200` 서빙 (`next.config.ts` 번들 트레이싱 규칙 준수) |
| **웹 보드 UI** | `src/app/testguide/_components/SelfEvolvingHitlPanel.tsx` | 사전 동의·Opt-out 배너, 6축 보정 스트립, Tier 1 1탭 카드, Tier 2 마스터 심층 검토 카드, PR 초안 브리프 복사 제공 |
| **CLI 러너** | `scripts/qa/run-self-evolving-loop.ts` | 로컬 시드(`--dry-run`) 또는 실측 Supabase 이벤트를 읽어 `artifacts/qa/self-evolving/` 아래 JSON 큐와 마크다운 지시서 생성 |

---

## 3. 서버리스 번들링 및 정본 배치 규칙 (Next.js / Vercel)

`next.config.ts`의 `outputFileTracingExcludes` 설정에 의해 `./docs/**` 경로는 운영 서버리스 함수 번들에서 제외되고, `./credeal/ssot/**` 경로만 런타임 번들에 포함됩니다. 따라서 아키텍처상 다음 두 경로의 역할을 엄격히 구분합니다.

1. **런타임 정본 (`credeal/ssot/`)**:
   - 서버 API나 웹 컴포넌트가 실행 시점에 읽어야 하는 파일(`credeal/ssot/p-score.json`, `credeal/ssot/qa-kits/*.html`)은 반드시 이 경로에 위치합니다.
   - 특히 `p-score-ssot.ts`는 동적 `fs.readFileSync(process.cwd(), ...)` 대신 정적 JSON import를 사용해 Turbopack NFT가 불필요한 프로젝트 파일을 추적하지 않도록 설계되었습니다.
2. **설계·운용 문서 (`docs/co-evol-loop/`, `docs/qa/`)**:
   - 사람이 읽거나 코딩 에이전트가 수선 작업 시 참조하는 명세서(`R1_DETERMINISTIC_PROBE_SPEC.md`, 본 가이드 세트)는 `docs/` 아래에 보관하여 서버리스 콜드스타트 크기에 영향을 주지 않습니다.
   - `docs/*-kit-v2.html`을 수정할 때는 항상 `credeal/ssot/qa-kits/*-kit-v2.html`과 동일 바이트로 동기화합니다.

---

## 4. 3단계 역할 기반 권한 경계 (RBAC Matrix)

| 요청 주체 (액세스 키) | `GET ?mode=evolution_loop` | `POST zero_hint_telemetry` | `POST hitl_arbiter_decision` (Tier 1) | `POST hitl_arbiter_decision` (Tier 2 & `p-score`) |
|:---|:---:|:---:|:---:|:---:|
| **비인증 외부 요청** | `404` / `401` 차단 | `404` / `401` 차단 | `404` / `401` 차단 | `404` / `401` 차단 |
| **중개인 키 (`QA_BROKER_ACCESS_KEY`)** | 조회 허용 (`canDecideHitl: false`) | **허용 (`200`)** | **`403 FORBIDDEN_ARBITER_ROLE`** | **`403 FORBIDDEN_ARBITER_ROLE`** |
| **기획·검수자 키 (`QA_TESTER_ACCESS_KEY`)** | 조회 허용 (`canDecideHitl: true`, `canDecideTier2: false`) | **허용 (`200`)** | **허용 (`200`)** | **`403 FORBIDDEN_TIER2_MASTER_ONLY`** |
| **총괄 마스터 키 (`QA_ACCESS_KEY`)** | 전체 허용 (`canDecideHitl: true`, `canDecideTier2: true`) | **허용 (`200`)** | **허용 (`200`)** | **허용 (`200` + `rationaleNote` 필수 + SHA-256 감사 기록)** |

---

## 5. 개인정보·보안·반(反)굿하트 3중 방어막

1. **Ingress 방어막 (Zero-Content & Opt-Out)**:
   - 클라이언트 비콘과 API 수신부 양쪽에서 자유 텍스트(`shortAnswers`, `deviceLabel`)를 물리적으로 제거합니다.
   - `consentGranted === false`이면 메모리 버퍼와 DB 어느 곳에도 레코드를 남기지 않고 즉시 `{ ok: true, saved: false, skippedByOptOut: true }`를 반환합니다.
2. **PII·블라인드 정규식 살균기 (`scrubTelemetryString`)**:
   - 판정자 이름이나 마스터 사유 메모처럼 허용된 짧은 관리 필드에서도 상세 번지(`동교동 189-6`), 도로명 건물번호, 휴대전화번호, 이메일, UUID, 공유 토큰(`slk.*`)이 감지되면 즉시 `[지번비공개]`, `[PHONE]`, `[TOKEN]` 등으로 치환합니다.
3. **Anti-Goodhart & 불변 안전 봉투 (`verifySelfEvolvingSafetyGuards`)**:
   - `expected_facts.json` 완화, `NC-UX` 과락 기준 완화, `ppgtFloorCap > 2.85` 상향, 지번 전체 공개, 공유 토큰 해제, 법정 표시사항 생략 문구가 단 한 줄이라도 포함되면 `safetyGuards.passed = false`로 전환되어 전체 실행 큐(`readyForBuildQueue`)가 즉시 잠깁니다.
