# CRE DealCard 부동산 뉴스(뉴스레터) 시스템 소개서 및 상용화 전략 허브

> **기준일**: 2026-12-05 (실제 프로덕션 코드베이스 `src/`, `supabase/`, `vercel.json` 정밀 검증 기준)  
> **대상 독자**: 외부 LLM(아키텍처 리뷰어·프롬프트 엔지니어·전략 기획 AI), 프로덕트 오너, 시니어 엔지니어, 그로스/운영 담당자  
> **정본 범위**: 기존 `docs/magazine/`(2026-08~10 감사 스냅샷) 이후 고도화된 **TaskFlow TF8 v5.0, M11 핀포인트 교정, AXIOS 5선 카드뉴스, 4단계 뉴스레터 스튜디오(`/broker/w/newsletter`), 8대 결정론적 카피 크래프트 오라클(`R1-NL-COPY-01~08`), PPGT-Loop v2.2**까지 반영한 최신 정본(Canonical) 문서입니다.

---

## 1. 타 LLM 컨텍스트 주입 가이드 (How Other LLMs Should Read This Pack)

타 LLM에게 이 시스템을 설명하거나 후속 설계·프롬프트 튜닝·상용화 과제를 위임할 때는 목적에 따라 아래 순서로 문서를 주입하십시오.

| 작업 목적 | 권장 주입 문서 | 기대 효과 |
|:--|:--|:--|
| **시스템 구조 이해 · 기능 감사 · 프롬프트 리팩터링/평가** | `01-system-architecture-spec-and-prompts.md` 단독 주입 | 150+ 소스 파일을 직접 읽지 않고도 전체 파이프라인, API/DB 계약, 16개 LLM 호출 지점과 TF8/M11 프롬프트 전문, 현행 구조적 한계를 즉시 파악 |
| **상용화 기획 · UX 고도화 · GTM/과금/리드 전환 전략 수립** | `01-system-architecture-spec-and-prompts.md` → `02-commercialization-advancement-strategy.md` 순차 주입 | 현행 코드의 실측 강점/결손을 정확히 인지한 상태에서 주 사용자(중개사) 및 타깃 독자(건물주·법인 매수자) 맞춤 실행 계획 도출 |
| **Phase 0 ~ Phase 1 실제 코드 보완·개선 개발 실행** | `01-system-architecture-spec-and-prompts.md` → `03-phase0-phase1-development-plan.md` → `04-phase0-phase1-verification-report.md` 주입 | `V-ID` 보장 계약, 구현 완료된 파일 경계 및 `PASS`/`HOLD` 운영 개통 상태를 기반으로 후속 Phase 2 또는 실발송 카나리 개통 즉시 착수 |
| **60~70대 매수자(30억~500억 빌딩) 마스터 로드맵(`WP-M1~M7`) 완전 구현·검증 결과 참조** | `01-system-architecture-spec-and-prompts.md` → `08-master-roadmap-complete-development-plan.md` → `09-master-roadmap-verification-report.md` 주입 *(세부 리서치·원문 대조 시 `05`·`06`·`07` 참조)* | 15개 `V-ID` 보장 계약, 21개 원자 작업(`M1.1~M7.2`), 5대 전달 표면 정합성 기준 및 `T01~T18`·`V-01~V-67` 전 게이트 검증 실측 결과 즉시 파악 |
| **빠른 경영진/리뷰어 브리핑** | 본 `README.md`의 1-Page Executive Snapshot만 발췌 | 핵심 기술 스택, 4대 산출물, 6중 방어 체계, 핵심 상용화 병목을 1분 내 파악 |

---

## 2. 문서 인덱스

| # | 문서 | 핵심 수록 내용 |
|:--|:--|:--|
| **01** | [시스템 아키텍처 · 기능 명세 및 주요 프롬프트 소개서](./01-system-architecture-spec-and-prompts.md) | 도메인 멘탈 모델, 5-Layer 아키텍처, Track A(TF8 스튜디오) vs Track B(자동 배치) 이원 구조, UI/API/Cron/DB/플래그 명세, 6단계 기능 명세, 16개 LLM 호출 지점 및 주요 프롬프트 원문 카탈로그, 현행 구조적 경계 |
| **02** | [주 사용자·타깃 독자 맞춤형 상용화 고도화 전략](./02-commercialization-advancement-strategy.md) | 주 사용자(중개사 3종) × 타깃 독자(건물주·법인 매수자·구독자 3종) 세분화, 상용화 준비도 갭 진단, 6대 고도화 전략(전달 레일·3분 작성·초격차 콘텐츠·Closed-Loop CRM·SaaS 과금·거버넌스), 3-Phase 로드맵, KPI, 리스크 레지스터 |
| **03** | [Phase 0 ~ Phase 1 보완·개선 개발 계획서](./03-phase0-phase1-development-plan.md) | `value-spec`/`contract-plan` 기반 `V-NL-P0-01~05` · `V-NL-P1-01~06` 보장 매트릭스, 11개 Work Package별 결함 원인·파일/스키마 계약·하위 호환·롤백 절차, 다중 화면 교차 정합성 기준 및 4단 릴리즈 검증 게이트 |
| **04** | [Phase 0 ~ Phase 1 골든 런 검증 보고서 (`golden-run`)](./04-phase0-phase1-verification-report.md) | 11개 Work Package 전체 구현 결과, RED→GREEN 계약 테스트·`tsc`·Vitest·프로덕션 빌드 실측 증적, `V-ID`별 `PASS`(코드·오라클 완결) vs `HOLD`(외부 실키·심사·카나리 육안 검수) 판정 및 S-0~S-5 개통 절차 |
| **05** | [외부 리서치 벤치마크 기반 상용화 고도화 개선 포인트 도출서](./05-gdoc-benchmark-and-advancement-points.md) | 30억~500억 중소형 빌딩 6대 MECE 분류 체계 및 60~70대 매수자 PB 자문형 4단계 작성 공식 리서치와 현행 코드베이스(Phase 0~1 완료 기준) 1:1 정합성 대조, 8대 핵심 고도화 포인트 및 Phase 1.5~2 실행 로드맵 |
| **06** | [Claude Playbook v0.5 정밀 분석 및 3자 포용적 통합 고도화 전략서](./06-claude-playbook-v05-synthesis-and-roadmap.md) | `newsletter-playbook v0.5` 전수 분석, 미확인 코드 질문(`0-1~0-4`) 실측 해답, [현행 시스템(Phase 0~1)]×[Google Doc 리서치(`05`)]×[Playbook v0.5] 3자 충돌 해소 및 10대 핵심 반영 포인트·골든 자산 이식 매핑 |
| **07** | [ChatGPT Upgrade Repo Kit 정밀 분석 및 4자 포용적 마스터 고도화 전략서](./07-chatgpt-repokit-and-4way-master-synthesis.md) | `CRE_DealCard_Newsletter_Upgrade_Repo_Kit_KO` 전수 분석, 실제 코드 결함 5건(`reb_core3_trend` 스키마 드리프트 등) 실측 확인, 4대 매수 목적 서류 질문·`SourceAsset`/`UseDecision` 권원 엔진·`T01~T18` 인수 벡터 도출 및 4대 축 통합 마스터 로드맵(`WP-M1~M7`) |
| **08** | [마스터 로드맵(`WP-M1` ~ `WP-M7`) 완전 개발 계획서](./08-master-roadmap-complete-development-plan.md) | `value-spec`/`contract-plan` 기반 **18개 `V-ID` 보장 매트릭스**, 출시 차단 품질 예산 & 6대 코드 불변식, **7개 마스터 패키지(21개 원자 작업 `M1.1~M7.2`)** 파일·스키마·API·UI 상세 명세, 5대 전달 표면 정합성 표 및 5단계 릴리즈 검증 게이트 |
| **09** | [마스터 로드맵(`WP-M1` ~ `WP-M7`) 구현 및 5단계 골든 검증 보고서](./09-master-roadmap-verification-report.md) | 7개 마스터 패키지(`WP-M1~M7`)·15개 `V-ID` 구현 완료 판정, Playbook v0.5 & Repo Kit 골든 테스트 3종 이식, 5단계 릴리즈 검증 게이트 실측 결과(`tsc`·Vitest 227케이스+·`next build` 236페이지) 및 레거시 테스트 정렬 내역 |
| **SPA** | [실제 생성 화면 8종 검수 보드 SPA (`docs/05-newsletter-production-review-spa.html`)](../05-newsletter-production-review-spa.html) | 라이브 LLM(`gpt-6.1-terra`) + 실 DB 뉴스·월간 통계로 생성한 일간 3·주간 3·월간 2 실물 8편(웹/모바일 360px·실제 이메일·카톡·1p 진단 인쇄 4표면 전환) 자립형 검수 보드 (`npm run qa:newsletter:spa`) |

---

## 3. 1-Page Executive System Snapshot

### 3.1 제품 정체성
**CRE DealCard 부동산 뉴스(뉴스레터) 시스템**은 대한민국 **소형 상업용 부동산(꼬마빌딩·근린생활시설·중소형 오피스)** 전문 공인중개사가 매일·매주·매월 축적되는 시장 뉴스·공공 통계·보유 매물(모바일 IM/딜카드)을 결합하여 **고액 자산가·건물주·법인 대표 고객에게 품격 있는 모바일 뉴스레터를 발행·배포하고 핫리드를 포착**하는 B2B2C AI 미디어 & CRM 엔진입니다.

### 3.2 핵심 기술 스택
| 영역 | 실제 코드베이스 구성 |
|:--|:--|
| **프레임워크 / 런타임** | Next.js 16 (App Router), React 19, TypeScript 5, Vercel (`icn1` 서울 리전, Serverless Functions + 12종 Cron) |
| **데이터베이스 / RPC** | Supabase (PostgreSQL, RLS, `rpc_publish_magazine_edition`, `get_monthly_regional_tx_stats`, `append_magazine_deal_snippet`, `SKIP LOCKED` 큐) |
| **LLM 3계층 라우팅** | `src/ai/model-selector.ts` (`sol`: `gpt-5.6-sol`, `terra`: `gpt-6.1-terra` 기본, `luna`: `gpt-5.6-luna` 경량 분류/요약) |
| **외부 데이터 수집** | 다채널 RSS 15종+, Google News KR 13쿼리, 네이버 검색/카페 API, BigKinds, YouTube, 국토부 실거래가·한국은행 ECOS·한국부동산원 R-ONE·KOSIS |
| **전달 채널 / 렌더링** | Resend SDK (Email HTML/Text + Svix Webhook), Solapi (카카오 알림톡), Satori (`story` 1080×1920 · `card` 1080×1080 · `og` 1200×630 PNG) |
| **품질·페르소나 QA** | 결정론적 오라클(`quality-gate.ts`, `editorial-copy-contract.ts` `R1-NL-COPY-01~08`), PPGT-Loop v2.2(`NL-MG-01..06`), 인간 검수 팩(`newsletter-copy-review-pack.ts`) |

### 3.3 4대 산출물 (4 Deliverables)
1. **모바일 웹 뷰어** (`/magazine/[brokerId]/[date]`, 단축 URL `/m/[slug]`): Server Component 셸 + 상호작용 Islands(독자 투표, ROI 계산기, 매물 문의 바텀시트, 행태 추적 비콘).
2. **이메일 HTML / Plain Text** (`src/domain/magazine/email-template.tsx`): Outlook 호환 테이블 레이아웃, 단색 고대비(WCAG 4.5:1+), `(광고)` 제목·본문, `List-Unsubscribe` RFC 8058 헤더, 5대 법정 표기 푸터, 지번 자동 마스킹.
3. **카카오 알림톡 텍스트** (`src/domain/magazine/templates/kakao-text.ts`): 1,000자 제한 준수, 60자 완결 모바일 훅, 주기별 도착 문구 동기화, 원클릭 수신거부 URL.
4. **공유 이미지 3종** (`GET /api/magazine/[brokerId]/[date]/image?format=story|card|og`): 발행(`published`) 완료 호수에 한해 동적 렌더링(미발행 시 중립 브랜드 이미지 Fail-Closed).

### 3.4 6중 안전·품질 방어 체계 (Defense-in-Depth)
1. **프롬프트 위생 (`src/lib/magazine/llm-guard.ts`)**: `MAX_PROMPT_CHARS = 30,000`, 바이너리/이미지 키 11종(`PROMPT_FORBIDDEN_KEYS`) 차단, 프로덕션 `allowMock: false` 강제, 공통 그라운딩 규칙 주입.
2. **구조화 프롬프트 + 핀포인트 교정 (`src/ai/prompts/magazine-taskflow.ts`)**: TaskFlow 8-Block(TF8) 계약 + M11 `repairUngroundedNumbers`(미출처 숫자 핀포인트 치환), `stripForbiddenSolicitation`(투자권유 금지어 8종 치환), 어절 경계 압축(하드 슬라이스 금지).
3. **Fail-Closed 수치·모순 게이트 (`src/domain/magazine/quality-gate.ts`)**: 본문 숫자+단위 클레임 추출 → 동일 차원 근거 숫자 대조(반올림 허용오차, 억원/만원·평/㎡ 환산) → 불일치·모순 시 `needs_review`.
4. **LLM 비용 $0 카피 크래프트 오라클 (`src/domain/magazine/editorial-copy-contract.ts`)**: 헤드라인 훅, 3줄 논리 아크, 이슈 So-What, 영문 약어 한글 병기(`standard`)/배제(`simple`), 채널 균형, 차트 노트 비반복, 매물 브릿지, 60자 모바일 훅 등 8대 규칙(`R1-NL-COPY-01~08`) 실시간 채점.
5. **발행 관문 (`src/app/api/magazine/editions/[id]/publish/route.ts`)**: 공인중개사법 §18의2 법정 5대 표기(`assertPublishable` → `422`), 하드 위반(`422 CONTENT_POLICY_BLOCKED`), 검토 경고(`409 QUALITY_GATE_REVIEW`), 원자적 RPC 발행.
6. **단일 발송 관문 (`src/domain/magazine/send-gate.ts`)**: 킬스위치 → 허용목록 → 수신거부/반송억제/동의/더블옵트인 → 야간발송 금지(21:00~08:00 KST) → `(광고)`·수신거부·발신자 검증 → 멱등 원장(`magazine_dispatch_logs`) → 일일 상한 → 실발송.

### 3.5 현행 상용화 핵심 병목 (요약)
- **코드 완성도 대비 런타임 스위치/정책 미개통**: `MAGAZINE_SEND_ENABLED=false`, `MAGAZINE_SEND_DRY_RUN=true`로 실발송 전면 차단 상태이며, 카카오 알림톡 템플릿 2종(`v1-draft`)은 `(광고)` 표기 정책 충돌로 미심사 상태입니다.
- **이원화된 생성 파이프라인**: 스튜디오(Track A, TF8 v5.0)와 자동 주간 크론(Track B, `weekly-generator.ts`)의 프롬프트·출력 포맷이 상이하고, 일부 크론/모듈(`morning-briefing` 3권역 고정, `generatePersonalizedInsert` 미연결, `referral` 비활성)이 상용 규모 확장을 제약합니다.
- **자세한 진단과 6대 실행 전략은 [`02-commercialization-advancement-strategy.md`](./02-commercialization-advancement-strategy.md)에 수록되어 있습니다.**
