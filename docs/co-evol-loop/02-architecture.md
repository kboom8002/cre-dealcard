# 02. 시스템 아키텍처 (Architecture) — 계층 구조와 데이터·권한·산출물 경계

## 1. 전체 6계층 아키텍처 개요 (v2.1)

공진화 루프 v2.1은 **다중 수집 표면(자발적 UX + 비자발적 운영 로그) → QA 워크벤치 API & 권한 경계 → 정본 수식·동적 페르소나 코어 → Single-SSOT 산출물 동형 검증 계층 → 3분류 거버넌스 합성 엔진 → 인간 결정 보드 & CLI**로 구성됩니다.

```mermaid
flowchart TB
  subgraph L0["Layer 0 · 다중 신호 수집 표면 (Consent-First & Operational Surfaces)"]
    W1["/testguide 통합 웹 허브 & HTML 키트 2종\n(무힌트 단계 + 1클릭 Opt-out + #ch2 목차 동기화)"]
    P1["작업실 빨간펜 핀 & BYOD 익명 Diff"]
    OP["실운영 비자발적 마찰 원장\n(client_error_reported · system_error · im_upserted 폭주)"]
  end

  subgraph L1["Layer 1 · QA 워크벤치 API & 권한 경계 (/api/public/qa-workbench)"]
    ING["Zero-Content Ingress Filter\n(consentGranted 검사 · shortAnswers 즉시 폐기)"]
    RBAC["3단계 QA 키 권한 검증기\n(broker < tester < master)"]
    DB[("Supabase activity_events\n+ Process Memory Ring Buffer")]
  end

  subgraph L2["Layer 2 · 정본 수식 · 실브라우저 동적 프로브 & 산출물 검증"]
    SSOT["credeal/ssot/p-score.json\n+ p-score-ssot.ts (SHA-256 지문)"]
    LIVE["run-broker-ux-ppgt.ts (Playwright 실브라우저)\n10 페르소나 × oklch 캔버스 명도비 × 스크롤 충돌 검사"]
    PDF_SSOT["PreparedSlideDeck Single-SSOT\nPPTX (PptxGenJS) === Vector PDF (Chromium Print-CSS)"]
    PPGT["broker-ux-ppgt-loop.ts\nR1 정적 35규칙 + v2.1 동적·산출물 6규칙 + PC/NC 쌍"]
    FLY["redpen-flywheel-analyzer.ts\n용어 승격 & 40%+ 재수정 필드 집계"]
  end

  subgraph L3["Layer 3 · 공진화 합성 엔진 (self-evolving-loop.ts)"]
    CAL["소표본 비모수 보정기 (N<20 잠금)\n실운영 마찰 어댑터 (n=1 관측 vs >=2 승격)\n봉인 홀드아웃(BRK-UX-06·10) 서킷브레이커"]
    GATE["3분류 근본원인 게이트\n(classifyRootCauseGate)"]
    VSPEC["/value-spec 5단 작업 패킷 합성기\n(SPEC_DEFICIT은 null 동결)"]
  end

  subgraph L4["Layer 4 · 인간 결정 & 에이전트 실행 인터페이스"]
    UI["SelfEvolvingHitlPanel.tsx\n(Tier 1 1탭 · Tier 2 마스터 감사 · 브리프 복사)"]
    CLI["scripts/qa/run-self-evolving-loop.ts\n(evolution-queue.json / evolution-brief.md)"]
  end

  W1 & P1 --> ING --> DB
  OP --> DB
  DB --> CAL
  SSOT --> PPGT & CAL & GATE
  LIVE & PDF_SSOT --> PPGT
  PPGT & FLY --> GATE --> VSPEC
  VSPEC --> UI & CLI
  UI -->|"POST hitl_arbiter_decision"| RBAC --> DB
```

---

## 2. 핵심 모듈별 책임 및 파일 매핑

| 계층 | 파일 경로 | 핵심 역할 및 불변 책임 |
|:---|:---|:---|
| **SSOT 정본** | `credeal/ssot/p-score.json` | `P-Score` 수식, GTM 가중치, `floorMultiplier`(`1.5`), `ppgtFloorCap`(`2.85`), `smallNThreshold`(`20`), `minSpatialCoLocationSessions`(`2`), `maxActiveTier1Cards`(`3`), `goldenHoldTolerance`(`0.05`), 공통 코어 파일 패턴(`sharedBlastRadiusPatterns`) 보관 |
| **정본 로더** | `src/lib/qa/p-score-ssot.ts` | 정적 JSON import(서버·브라우저 공용), 스키마 검증(`validatePScoreSsot`), 결정론적 SHA-256 지문(`P_SCORE_CONFIG_SHA256`), 파레토 검증(`verifyParetoNonDegradation`), 공통 파급 판별(`isSharedBlastRadiusFile`) |
| **페르소나 & `35+6` 규칙** | `src/lib/qa/broker-ux-ppgt-loop.ts` | 10종 미시 타깃 페르소나(`BRK-UX-01`..`10`), 23개 차원, `R1` 6축 결정론 채점(`stickyHeaderOverlapDetected` 반영), `R2` 과락 캡(`<= 2.85`), 35개 기본 규칙(`R1_STATIC_35_RULES`) + 6개 v2.1 동적·산출물 규칙(`R1_V21_DYNAMIC_AND_ARTIFACT_RULES`), 양·음성 대칭 검증 |
| **실브라우저 동적 러너** | `scripts/qa/run-broker-ux-ppgt.ts` | 무오염 샌드박스(`e2e-playwright@credeal.test`, 변경 요청 인터셉트), `im_share_links` 실공유 토큰 시드 해석, `1x1 <canvas>` 기반 CSS Color 4(`oklch`/`oklab`) 명도비 실측, 스크롤 후 헤더↔스텝바 충돌 검사, `broker-ux-ppgt-report.{json,md}` 산출 |
| **Single-SSOT 산출물 계층** | `src/lib/im-lite/resolve-im-pptx-input.ts`<br>`src/domain/building/mobile-im/pdf/basic-im-vector-html.ts`<br>`src/lib/pdf/chromium-pdf-renderer.ts` | PPTX와 PDF의 입력·시퀀스·에디션 팔레트·R-ONE 차트·지적도를 `PreparedSlideDeck` 단일 모델로 일원화하고, 로컬 `NotoSansKR` WOFF 임베딩 + `@sparticuz/chromium`(`headless: 'shell'`)으로 100% 선택 가능한 16:9 벡터 PDF 생성 |
| **플라이휠 집계** | `src/lib/qa/redpen-flywheel-analyzer.ts` | `qa_pin_created`(빨간펜 원문→교정문 2회 이상 반복) 및 `qa_byod_anonymized_diff`(필드별 수동 재수정률 $\ge 40\%$) 집계 |
| **3대 프론티어 위원회 (Layer 0.5)** | `src/lib/qa/frontier-council/*`<br>`credeal/ssot/frontier-council-weights.json`<br>`scripts/qa/frontier-council-{pack,ingest,calibrate}.ts` | Zero-API 3사 웹앱 교차 비평 파서, 강화된 3중 접지(`CC-02`), 블라인드 대조군(`CC-03`), 외부 반출 게이트(`CC-05`), Hybrid 교차확증·권위 상한 어댑터(`council-adapter.ts`), Stage 3 메타 보정·`$0` 면역 스텁 |
| **공진화 합성 엔진** | `src/lib/qa/self-evolving-loop.ts` | Zero-Content 살균기, **실운영 마찰 어댑터(`OperationalFrictionSummary`: `im_upserted` 30분 슬라이딩 폭주 & `ERR-*` 집계)**, 8번째 위원회 어댑터 결합, 소표본 비모수 일치도, 봉인 홀드아웃 감시, 3분류 게이트, Tier 1 상한 캡핑, 실행 브리프 렌더링 |
| **CLI 오케스트레이터** | `scripts/qa/run-self-evolving-loop.ts` | 최신 `broker-ux-ppgt-report.json`(`armBRuns`) 자동 결합 + Supabase 최근 500건 이벤트 역순 조회(시간순 정렬) 후 `artifacts/qa/self-evolving/` 산출 |
| **API & 웹 보드 UI** | `src/app/api/public/qa-workbench/route.ts`<br>`src/app/testguide/_components/SelfEvolvingHitlPanel.tsx` | 동의·Opt-out 배너, 6축 보정 스트립, Tier 1 1탭 승인 카드, Tier 2 마스터 전용 감사 기록(`qa_tier2_governance_audit`), 브리프 클립보드 복사 |

---

## 3. 서버리스 번들링 및 정본 배치 규칙 (Next.js 16 / Vercel)

`next.config.ts`의 `outputFileTracingExcludes` 및 `outputFileTracingIncludes` 정책에 맞추어 런타임 자산과 문서를 엄격히 분리합니다.

1. **런타임 정본 (`credeal/ssot/`)**:
   - 서버 API·웹 컴포넌트가 실행 시점에 읽는 `credeal/ssot/p-score.json` 및 `credeal/ssot/qa-kits/*-kit-v2.html`은 반드시 이 경로에 위치합니다.
   - `docs/*-kit-v2.html` 수정 시에는 항상 `credeal/ssot/qa-kits/*-kit-v2.html`과 바이트 단위로 동일하게 미러링합니다(`audit-261204-immunity.test.ts`가 상시 검증).
2. **서버리스 Vector PDF 바이너리 트레이싱 (`next.config.ts`)**:
   - Next.js picomatch 글로브에서 `[buildingId]` 대괄호가 문자 클래스로 오해석되어 Lambda 번들에서 누락되지 않도록 `outputFileTracingIncludes` 키는 반드시 와일드카드 경로(`"/api/public/im-lite/*/pdf"`)로 선언하여 `./node_modules/@sparticuz/chromium/bin/**` 및 `./public/fonts/**`가 `.nft.json`에 포함되도록 보장합니다.
3. **설계·운용 문서 (`docs/co-evol-loop/`, `docs/qa/`)**:
   - `./docs/**`는 서버리스 함수 번들에서 제외되어 콜드스타트 크기에 영향을 주지 않습니다.

---

## 4. 3단계 역할 기반 권한 경계 (RBAC Matrix)

| 요청 주체 (액세스 키) | `GET ?mode=evolution_loop` | `POST zero_hint_telemetry` | `POST hitl_arbiter_decision` (Tier 1) | `POST hitl_arbiter_decision` (Tier 2 & `p-score`) |
|:---|:---:|:---:|:---:|:---:|
| **비인증 외부 요청** | `404` / `401` 차단 | `404` / `401` 차단 | `404` / `401` 차단 | `404` / `401` 차단 |
| **중개인 키 (`QA_BROKER_ACCESS_KEY`)** | 조회 허용 (`canDecideHitl: false`) | **허용 (`200`)** | **`403 FORBIDDEN_ARBITER_ROLE`** | **`403 FORBIDDEN_ARBITER_ROLE`** |
| **기획·검수자 키 (`QA_TESTER_ACCESS_KEY`)** | 조회 허용 (`canDecideHitl: true`, `canDecideTier2: false`) | **허용 (`200`)** | **허용 (`200`)** | **`403 FORBIDDEN_TIER2_MASTER_ONLY`** |
| **총괄 마스터 키 (`QA_ACCESS_KEY`)** | 전체 허용 (`canDecideHitl: true`, `canDecideTier2: true`) | **허용 (`200`)** | **허용 (`200`)** | **허용 (`200` + `rationaleNote` 필수 + SHA-256 감사 기록)** |

### 4-B. `/api/public/qa-council` 권한 경계
- **비인증**: `404 Not Found` (`noindex`)
- **`broker` 키**: `GET ?mode=status` 조회만 허용 (`prompts` / `loop_preview` / `calibration_preview` / `commit_verdict` 모두 `403 FORBIDDEN_COUNCIL_ROLE`)
- **`tester` 키**: 프롬프트 조회 및 서버 재합의 미리보기(`loop_preview`, `calibration_preview`) 허용, 확정 커밋은 `403 FORBIDDEN_COUNCIL_MASTER_ONLY`
- **`master` 키**: `POST mode=commit_verdict` 허용 (`rationaleNote >= 4자` 필수, 서버 측 재합의 강제)

---

## 5. 개인정보·보안·반(反)굿하트 4중 방어막

1. **Ingress 방어막 (Zero-Content & Opt-Out)**:
   - 클라이언트 비콘과 API 수신부 양쪽에서 자유 텍스트(`shortAnswers`, `deviceLabel`)를 물리적으로 폐기하며, `consentGranted === false` 요청은 무저장 종료합니다.
2. **PII·블라인드 정규식 살균기 (`scrubTelemetryString`)**:
   - 운영 오류 경로나 판정 메모에서도 상세 번지, 도로명 건물번호, 전화번호, 이메일, UUID, 공유 토큰(`slk.*`)을 `[지번비공개]`, `[UUID]`, `[TOKEN]` 등으로 즉시 마스킹합니다.
3. **무오염 브라우저 샌드박스 (`run-broker-ux-ppgt.ts`)**:
   - 전용 테스트 세션(`e2e-playwright@credeal.test`)만 허용하며, Playwright 라우트 계층에서 모든 변경성 HTTP 요청(`POST`/`PATCH`/`PUT`/`DELETE`)을 인터셉트해 운영 데이터 오염 `0건`을 보장합니다.
4. **Anti-Goodhart & 확장 결정론 가드 (`verifySelfEvolvingSafetyGuards`)**:
   - `35`개 기본 규칙 + `6`개 v2.1 동적·산출물 규칙 + `PC-UX`/`NC-UX` 대칭 쌍 + 봉인 홀드아웃(`BRK-UX-06`, `BRK-UX-10`) 중 단 하나라도 실패하면 즉시 실행 큐 전체를 잠그고 종료 코드 `1`로 실패(Fail-Loud)합니다.
