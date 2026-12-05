# CRE DealCard 부동산 뉴스(뉴스레터) 시스템 아키텍처 · 기능 명세 및 주요 프롬프트 소개서

> **기준일**: 2026-12-05 · **대상 코드베이스**: `c:\Users\User\cre-dealcard`  
> **문서 목적**: 외부 LLM(아키텍처 리뷰어, 프롬프트 엔지니어, QA/전략 에이전트)이 150여 개 소스코드를 직접 탐색하지 않고도 본 시스템의 구조, 데이터 흐름, 기능 계약, 주요 프롬프트 및 운영 경계를 **사실 기반으로 정확히 이해**하도록 작성된 기술 소개서입니다.

---

## §1. 시스템 정체성 & 도메인 멘탈 모델

### 1.1 비즈니스 맥락과 플라이휠
CRE DealCard는 대한민국 **소형 상업용 부동산(꼬마빌딩·근린생활시설·중소형 오피스)** 중개인을 위한 올인원 B2B 워크스페이스(딜카드 · 모바일/PPTX IM · **뉴스레터** · 인박스 CRM)입니다.  
이 중 **뉴스레터(내부 코드명: Mobile Magazine / Newsletter Studio)** 서브시스템은 중개사가 일회성 매물 영업에 그치지 않고, **고액 자산가·건물주·법인 매수자 구독자에게 정기적인 시장 인텔리전스와 블라인드 추천 매물을 배포해 신뢰와 상담 리드를 창출하는 아웃바운드 미디어 & CRM 엔진**입니다.

```
Morning Intelligence (매일 08:00 KST 뉴스·리포트·실거래·공공통계·감성 수집)
        │
        ▼
4-Step Newsletter Studio (/broker/w/newsletter — TF8 AI 초안 + AXIOS 5선 + 매물 IM 브릿지)
        │
        ▼
Defense-in-Depth Gates (법정 5대 표기 · 수치 QG · 8대 카피 크래프트 · 적합성 5축)
        │
        ▼
4-Deliverable Distribution (웹 뷰어 · 이메일 HTML · 카카오 알림톡 · OG/Story/Card PNG)
        │
        ▼
Cross-Channel Analytics & Buyer Temperature (30일 행동 점수 → 핫리드 ≥80 → 통화 브리핑)
```

### 1.2 타 LLM을 위한 도메인 용어 사전

| 용어 / 식별자 | 정의 및 코드상 의미 |
|:--|:--|
| **꼬마빌딩 / CRE** | 매매가 수십억~200억 원대 중소형 근린생활시설·사옥·오피스 빌딩. 본 시스템의 주력 자산군이며 순수 아파트·청약·가십 뉴스는 엄격히 배제됨 |
| **TaskFlow TF8** | `src/ai/schemas/magazine-taskflow.ts`에 정의된 8블록 프롬프트 계약 (`[T]Task, [K]Knowledge, [W]Warnings, [O]Output, [A]Audience, [S]Situation, [L]Logic, [F]Fallback` + `[E]Examples, [V]Self-Check`) |
| **M11 핀포인트 교정** | `src/ai/prompts/magazine-taskflow.ts`의 사후 블록 교정기. 출력 전체를 폐기하지 않고 미출처 숫자(`repairUngroundedNumbers`), 금지 투자권유어(`stripForbiddenSolicitation`), 글자 수 초과를 어절 경계 단위로 정밀 교정 |
| **AXIOS 5선 (`AxiosUnitIssue`)** | 일간·주간·월간 뉴스레터에서 항상 5개 고정 카드로 생성되는 단위 이슈 카드뉴스 (`title` ≤44자, `subtitle`, `bullets` 2~3줄, `brief` ≤96자, 5톤 파스텔 글래스 포스트잇 `amber/sky/mint/lavender/peach`) |
| **거래 온도 (`NewsletterToneStance`)** | 중개사가 선택하는 이번 호 논조 3단계: `positive`(긍정적·매수 활기, 기본값), `neutral`(중립적·균형 선별), `negative`(보수·신중·조정/방어 점검) |
| **화법 프리셋 (`NewsletterVoicePreset`)** | 중개사 페르소나 문체 3종: `calm_advisor`(담백·신뢰형), `field_broker`(현장 밀착형), `yield_focused`(실속·수익형) |
| **시장 온도 (`MarketTemperature`)** | 거시 지표/브로커 판단 5단계: `적극 매수`(🟩), `선별 매수`(🟨), `관망`(🟦), `조정 대기`(🟧), `위기 경계`(🟥) |
| **매수 온도 (`BuyerTemperature`)** | 구독자 리드 스코어 5단계 (`src/domain/magazine/buyer-temperature.ts`): `🔥 적극검토`(≥80), `📈 관심`(≥60), `⏸️ 관망`(≥40), `❄️ 냉각`(≥20 또는 183일 미열람), `⚪ 미확인` |
| **`EditionContentV1`** | `src/domain/magazine/types.ts`에 정의된 에디션 콘텐츠 JSON 정본 계약 |
| **`sendGate()`** | `src/domain/magazine/send-gate.ts`의 단일 발송 관문. 10단계 법적·동의·야간·멱등·상한 검증을 통과한 건만 Resend/Solapi 호출 |
| **`R1-NL-COPY-01~08`** | `src/domain/magazine/editorial-copy-contract.ts`의 LLM 비용 \$0 결정론적 카피 크래프트 8대 오라클 |
| **PPGT-Loop v2.2** | `src/lib/qa/newsletter-ppgt-personas.ts`의 가상 페르소나(`NL-MG-01..06`) 기반 DOM·접근성·카피·반아첨(Anti-Sycophancy) 자동 검증 체계 |

---

## §2. 전체 시스템 아키텍처

### 2.1 5-Layer End-to-End 파이프라인

```mermaid
flowchart TD
    subgraph L1["Layer 1: 데이터 수집 및 정제 (Morning Intelligence)"]
        C1["RSS 15종 / Google News 13쿼리 / Naver / BigKinds"] --> F1["5층 노이즈 필터 및 동일사건 중복제거"]
        C2["국토부 실거래 · BOK ECOS · R-ONE · KOSIS · 경매 · 카페감성"] --> DB1[("Supabase: external_news, external_transactions, rental_trend_data, cre_pulses")]
        F1 --> S1["LLM 배치 채점(luna) 및 5채널 균형 25선 선별"]
        S1 --> DB1
    end

    subgraph L2["Layer 2: 이원화 콘텐츠 생성 (Track A vs Track B)"]
        DB1 --> TA["Track A: 4단계 스튜디오 (/broker/w/newsletter)"]
        DB1 --> TB["Track B: 크론/자동 생성기 (weekly, special, simple, tax-clinic)"]
        IM["모바일 IM 브릿지 (im-to-magazine-bridge)"] --> TA
        IM --> TB
        TA --> TF8["TF8 프롬프트 (terra) + M11 핀포인트 교정 + 어절 압축"]
        TB --> LEG["CallMagazineJson (terra/luna) + Tax Rules 2026"]
    end

    subgraph L3["Layer 3: 품질 · 카피 · 법정 게이트"]
        TF8 --> QG["Quality Gate (Fail-Closed 수치·모순 검증)"]
        LEG --> QG
        QG --> CRAFT["Editorial Copy Contract (R1-NL-COPY-01~08, $0)"]
        CRAFT --> PUB["Publish Route (/api/magazine/editions/[id]/publish)"]
        PUB --> STAT["법정 5대 표기 검증 (assertPublishable, 422)"]
        PUB --> SUIT["적합성 5축 게이트 (422 차단 / 409 검토 경고)"]
        STAT --> RPC["원자 발행 RPC (magazine_editions -> magazine_issues)"]
        SUIT --> RPC
    end

    subgraph L4["Layer 4: 4대 산출물 렌더링 및 발송 관문"]
        RPC --> D_WEB["웹 뷰어 (/magazine/[brokerId]/[date] 및 /m/[slug])"]
        RPC --> D_IMG["Satori 이미지 (og 1200x630 / story / card)"]
        RPC --> DIST["배포 엔진 (distribute-magazine / distribute-queue)"]
        DIST --> GATE["sendGate 10단계 관문 + 멱등 원장 (magazine_dispatch_logs)"]
        GATE --> D_MAIL["이메일 HTML/Text (Resend + 429 재시도)"]
        GATE --> D_KAKAO["카카오 알림톡 텍스트 (Solapi, <=1000자)"]
    end

    subgraph L5["Layer 5: 독자 소비 · 웹훅 · 리드 CRM"]
        D_WEB --> TRK["ViewerTrackProvider 비콘 (/api/public/magazine/analytics)"]
        D_MAIL --> WH["Resend Svix Webhook (bounced/complained -> email_suppressions)"]
        TRK --> TEMP["Buyer Temperature (0.4 Engagement + 0.6 CrossChannel)"]
        WH --> TEMP
        TEMP --> CRM["핫리드 대시보드 및 통화 브리핑 (CallBriefingModal)"]
    end
```

### 2.2 이원화 생성 아키텍처 (Track A vs Track B)

코드베이스에는 **대화형 에디터 중심 파이프라인(Track A)**과 **백그라운드 배치/특수 생성기(Track B)**가 공존합니다.

| 구분 | Track A: 4단계 스튜디오 (최신 TF8 v5.0) | Track B: 자동 배치 및 특수 생성기 |
|:--|:--|:--|
| **주 진입점** | `/broker/w/newsletter` (`src/app/(broker)/broker/magazine-editor/page.tsx`) | `cron/weekly-magazine`, `api/broker/magazine/special`, `editions/[id]/simple-summary` |
| **핵심 생성 모듈** | `src/ai/prompts/magazine-taskflow.ts` + `/api/broker/studio/ai-{draft,news-cluster,comment}` | `weekly-generator.ts`, `special-edition-generator.ts`, `simple-edition-generator.ts`, `tax-clinic-generator.ts` |
| **지원 주기** | `daily` / `weekly` / `monthly` | `weekly` (크론 전용), `special` (1-매물 속보), `simple` (간편판 요약) |
| **프롬프트 방식** | **TaskFlow TF8** 8~10블록 계약 + 7대 공통 하드 제약 + 거래 온도(`toneStance`)·화법(`voicePreset`) 분기 | 역할별 전용 System Prompt + `withGroundingRules` (`llm-guard.ts`) |
| **브리핑 형태** | 3줄 명사형 개조식 (줄당 `• ` 포함 ≤44자, 앞 라벨 금지) | `weekly`: 3~5문단 마크다운(400~900자) / `simple`: 2~3문장 존댓말 / `special`: 2~3문단 존댓말 |
| **뉴스 카드** | **AXIOS 5선** (`unitIssues`, 제목 ≤44자, 부제, 팩트 2~3불릿, 해설 ≤96자, 5톤 포스트잇) | `weekly`: `topNews` 6건 목록 + `theme_title`/`theme_body_md` |
| **후처리·교정** | M11 핀포인트 교정(`repairUngroundedNumbers`, `stripForbiddenSolicitation`) + `humanizeBuyerCopy` | `runMagazineQualityGate` (Fail-Closed → 불합격 시 `needs_review` 또는 폴백/null) |
| **발행 정책** | 중개사 실시간 미리보기·수동 편집 후 직접 발행 | `weekly` 크론은 **생성만 수행**(`needs_review` 상태 저장, 자동 발송 안 함) |

### 2.3 LLM 모델 계층 라우팅 (`src/ai/model-selector.ts`)

모델명을 코드에 하드코딩하지 않고 환경변수 오버라이드가 가능한 3계층 라우팅을 원칙으로 합니다.

| 계층 (`ModelTier`) | 기본 모델 슬러그 | 오버라이드 환경변수 | 뉴스레터 시스템 내 실제 용도 |
|:--|:--|:--|:--|
| **`sol`** | `gpt-5.6-sol` | `AI_MODEL_SOL` | (뉴스레터 파이프라인에서는 미사용, IM/복합 추론용) |
| **`terra`** | `gpt-6.1-terra` | `AI_MODEL_TERRA` / `AI_DEFAULT_MODEL` | `ai-draft`, `ai-news-cluster`, `ai-comment`, `weekly.briefing`, `simple.summary`, `special.briefing`, `tax-clinic`, `pulse-generator`, `oiticle-generator`, `morning-briefing` |
| **`luna`** | `gpt-5.6-luna` | `AI_MODEL_LUNA` | 크롤러 배치 채점(`scoreNewsChunk`), 기사 요약(`enhancedSummarize`), 리포트 1줄 요약, 경매·임대료 구조화, 네이버 카페 감성, `weekly.insert` |

> **참고**: `src/domain/pulse/pulse-generator.ts` 및 `oiticle-generator.ts`는 `getModel("terra")` 대신 `"gpt-5.6-terra"` 문자열을 직접 지정하는 레거시 예외 구간입니다.

---

## §3. 라우트 · API · Cron · DB 스키마 · 런타임 플래그 명세

### 3.1 UI 페이지 라우트

| 경로 | 파일 | 역할 및 접근 제어 |
|:--|:--|:--|
| `/broker/w/newsletter` | `src/app/(broker)/broker/w/newsletter/page.tsx` | 정식 4단계 뉴스레터 스튜디오 워크스페이스 (`MagazineEditorPage` 래핑, 브로커 인증 필수) |
| `/broker/magazine-editor` | `src/app/(broker)/broker/magazine-editor/page.tsx` | 3,798줄 통합 에디터 클라이언트(1.제목 → 2.내용 → 3.보내기 → 4.발송·수신확인 + 실시간 모바일 미리보기) |
| `/broker/w/magazine` | `src/app/(broker)/broker/w/magazine/page.tsx` | 매거진 워크스페이스 별칭 라우트 |
| `/magazine/[brokerId]` | `src/app/(magazine)/magazine/[brokerId]/page.tsx` | 브로커별 공개 매거진 아카이브 페이지 |
| `/magazine/[brokerId]/[date]` | `src/app/(magazine)/magazine/[brokerId]/[date]/page.tsx` | 공개 모바일 뷰어 (`magazine-view.tsx` Server Component 셸 + Client Islands, `?edition=<uuid>&target=&sid=` 지원) |
| `/magazine/[brokerId]/subscribe` | `src/app/(magazine)/magazine/[brokerId]/subscribe/page.tsx` | 공개 구독 신청 랜딩 (PIPA·광고성·만14세 동의 분리) |
| `/m/[slug]` | `src/app/(public)/m/[slug]/page.tsx` | 단축 URL 리다이렉트 (`status='published'`만 허용, 미발행·부존재 시 `/pulse`로 Fail-Closed 이동) |

### 3.2 API 엔드포인트 전체 맵

#### A. AI 생성 · 스튜디오 API (브로커 인증 + `enforceBrokerAiQuota`)
| 메서드 & 경로 | 주요 입력/출력 및 역할 | 가드 · 타임아웃 |
|:--|:--|:--|
| `POST /api/broker/studio/ai-draft` | 발행 연·월, 주기, 권역, 채널, 매물/뉴스 근거, 화법, `toneStance`, `avoidHeadlines` → `{ headline, summary, briefingTitle, briefingBody }` | `requireBroker`, `allowMock:false`, `maxDuration=60`, 뉴스 공백 시 `external_news` 자동 보강 |
| `POST /api/broker/studio/ai-news-cluster` | `cadence`, `preferredRegions`, `preferredChannels`, `toneStance`, `articles` → 결정론적 클러스터링 후 TF8 5선 `unitIssues` | `requireBroker`, `timeoutMs=25000`, 실패 시 결정론적 5선 안전 폴백 |
| `POST /api/broker/studio/ai-comment` | `mode='market_briefing'`(3줄 44자 윤문) 또는 기본(매물 한마디 3각도 순환 생성) | `requireBroker`, `allowMock:false`, `maxDuration=60` |

#### B. 에디션 CRUD · 발행 · 변환 API
| 메서드 & 경로 | 역할 및 계약 |
|:--|:--|
| `GET/POST/PATCH/DELETE /api/magazine/editions` | 에디션 목록 조회(`broker_id=me` 시 소유 전체+구독자 요약, 타인 조회 시 `published`만), 초안 생성·수정·삭제 |
| `GET/POST /api/magazine/editions/draft` | 슬롯별 에디션 초안 조회·자동저장 |
| `POST /api/magazine/editions/[id]/publish` | **단일 발행 관문**: `assertPublishable`(422) → `normalizeContentForPublish`(422) → `runNewsletterContentSuitabilityGate`(422/409) → `rpc_publish_magazine_edition` 원자 발행(실패 시 순차 롤백) + `qa_byod_anonymized_diff` 기록 |
| `POST /api/magazine/editions/[id]/simple-summary` | `generateSimpleEditionSummary` 호출 (간단 모드 30초 요약) |
| `POST /api/broker/magazine/special` | `generateSpecialEdition` 호출 (1-매물 속보 생성) |
| `GET /api/magazine/issues` | 공개 발행본 목록/단건 조회 |

#### C. 데이터 · 큐레이션 · 설정 API
| 메서드 & 경로 | 역할 |
|:--|:--|
| `GET/POST /api/broker/magazine/news-channels` | 5대 채널 뉴스 풀 조회(`external_news` + `live=1` 실시간 Google/Naver/언론사 RSS), `action='refresh'`(10회/분), `action='custom'`(직접 기사 추가) |
| `GET /api/broker/magazine/monthly-stats` | 권역별 월간 통계 그래픽 2선(`get_monthly_regional_tx_stats` RPC → `external_transactions` → 국토부 API → 온톨로지 기준치 폴백) |
| `GET/PATCH /api/broker/magazine/preferences` | 브로커 선호 권역·채널 조회/저장 |
| `GET /api/pulse/morning-briefing` | 권역별 모닝 브리핑 조회 (비인증 GET은 DB/캐시 전용, 인증 브로커/크론만 실시간 네이버+LLM 합성, 5회/10분) |

#### D. 배포 · 구독자 · 분석 · 공개 · 웹훅 API
| 메서드 & 경로 | 역할 및 보안/레이트리밋 |
|:--|:--|
| `POST /api/broker/magazine/distribute` | 발송 실행 (`action='cancel_schedule'` 취소, `scheduleMorning` 익일 08:30 예약, 구독자 >50명 또는 예약 시 비동기 큐 `enqueueMagazineDispatch`, 이하 동기 `distributeMagazine`). Rate Limit 5회/분 |
| `GET/POST /api/broker/magazine/subscribers` | 구독자 목록·등록·일괄 가져오기(`owner` 기반 격리) |
| `PATCH/DELETE /api/broker/magazine/subscribers/[id]` | 구독자 수정·삭제 |
| `POST /api/broker/magazine/subscribers/[id]/intent` | 매수 의향/메모 기록 |
| `GET /api/broker/magazine/analytics` | 브로커 성과 대시보드(최대 10,000행, `2026-10` 이후 v2 방문자 한정) 및 `subscriberId` 드릴다운 |
| `POST /api/public/magazine/subscribe` | 공개 구독 신청 (`withPublicGuard`: 8KB, IP 10/시간, 연락처 3/일, 더블 옵트인 `pending` 기록) |
| `GET/POST /api/public/magazine/confirm` | 이메일 토큰 더블 옵트인 확정 (`pending` → `confirmed`) |
| `GET/POST /api/public/magazine/unsubscribe` | HMAC 서명 토큰 원클릭 수신거부 + `email_suppressions` 등록 |
| `POST /api/public/magazine/poll` | 독자 설문 투표 기록 (`magazine_poll_responses`) |
| `POST /api/public/magazine/analytics` | 독자 `page_view`, `section_view`, `dwell`, `scroll_depth`, `click` 비콘 수집 |
| `GET/POST /api/public/magazine/referral` | 현재 비활성 정직 응답 (`enabled:false, count:null` / `tracked:false`) |
| `GET /api/magazine/[brokerId]/[date]/image` | Satori PNG 렌더링 (`format=story|card|og`, 발행본만 렌더) |
| `GET /api/og/magazine` | OG 메타 이미지 엔드포인트 |
| `POST /api/webhooks/resend` | Svix 서명 검증(`RESEND_WEBHOOK_SECRET`), 3일 `svix-id` 중복 차단, `email.bounced`/`email.complained` 시 `broker_clients`·`magazine_subscribers` 억제 및 `email_suppressions` SHA-256 등록 |

### 3.3 Vercel Cron 스케줄 (`vercel.json`, `regions: ["icn1"]`)

| Cron 표현식 (UTC) | KST 실행 시각 | 엔드포인트 | `maxDuration` | 핵심 동작 |
|:--|:--|:--|:--|:--|
| `0 23 * * *` | 매일 08:00 | `/api/cron/morning-briefing` | 300s | 멱등 슬롯 확보 후 배치(5)로 뉴스·리포트·감성·유튜브·경매·임대료 수집 + 정부 API 3권역(`gbd`, `seongsu`, `ybd`) 호출 |
| `0 1 * * 1` | 매주 월 10:00 | `/api/cron/weekly-magazine` | 300s | `pro`/`premium` 유료 브로커 대상 동시성 3으로 주간 에디션 **생성만** 수행(`needs_review`, 발송 안 함) |
| `0 13 * * 0` | 매주 일 22:00 | `/api/pulse/generate` | 300s | 8개 권역 주간 CRE 펄스(`cre_pulses`) 생성 |
| `20 1 * * *` | 매일 10:20 | `/api/cron/consent-reconfirm-2yr` | 60s | 정보통신망법 §50⑧ 기준 수신동의 23개월 도래 구독자 재확인 안내 메일 발송 (550ms 페이싱, 45s 예산) |
| `* * * * *` | 매 1분 | `/api/cron/magazine-dispatch-worker` | 60s | `magazine_dispatch_logs` `SKIP LOCKED` 워커 배치(기본 80건, 45s 예산, Resend ~2 req/s 페이싱, 15분 고착 행 회수) |
| `0 18 * * *` | 매일 03:00 | `/api/cron/retention-purge` | 60s | 보존기간 만료 로그/데이터 파기 |

### 3.4 데이터베이스 핵심 테이블 (PostgreSQL / Supabase)

| 구분 | 테이블명 | 핵심 역할 및 불변식 |
|:--|:--|:--|
| **에디션·발행** | `magazine_editions` | 브로커별 초안/검토/발행본 정본 (`status`: `draft/editing/review/needs_review/scheduled/published/archived`) |
| | `magazine_issues` | 공개 뷰어용 발행 스냅샷 (`broker_id, issue_date` 유일키, 발행 시에만 RPC/upsert 기록) |
| | `magazine_settings` | 브로커별 뉴스레터 기본 설정 및 에디터 모드 |
| **구독·동의·발송** | `magazine_subscribers` | 구독자 연락처, `channel`(`email/kakao/both`), `confirm_status`(`pending/confirmed`), `marketing_consent_at`, `night_consent`, `email_delivery_status`, `interest_profile` |
| | `magazine_dispatch_logs` | 발송 멱등 원장(`idempotency_key` unique) 겸 비동기 작업 큐(`pending_worker/queued/retryable/sent/dry_run/blocked/failed`, `SKIP LOCKED` RPC) |
| | `email_suppressions` | 반송(`bounced`)/신고(`complained`)/수신거부 이메일의 SHA-256 해시 영구 억제 테이블 |
| **분석·운영** | `magazine_analytics_events` | 독자 행태 이벤트(`page_view`, `section_view`, `dwell`, `scroll_depth`, `click`, `visitor_id` 해시) |
| | `magazine_poll_responses` | 매거진 내 설문 응답 기록 |
| | `magazine_cron_runs` | `weekly-magazine` 크론 브로커별 실행 결과(`ok/skipped/failed`) 감사 로그 |
| | `magazine_rate_limits` | 분산 환경 DB 기반 레이트리밋 버킷 |
| **외부 인텔리전스** | `external_news` | 크롤링된 5대 채널 뉴스 (`url` unique, `importance_score`, `regions`, `topic`, `sentiment`) |
| | `external_reports` | 6대 CRE 리서치 기관 보고서 요약 (`url` unique) |
| | `external_transactions` | 국토부 실거래가 ETL 데이터 |
| | `social_sentiment` | 네이버 카페 키워드별 감성 점수(0~100) 및 실측 언급수 |
| | `auction_listings` | AI 구조화된 상업용 경매 물건 (`case_number` unique) |
| | `rental_trend_data` / `rental_market_data` | 권역별 분기 임대 동향(공실률·임대지수) 및 뉴스 추출 임대 시세 |
| | `commercial_district` | 상권별 매출·유동인구 지수 |
| | `cre_pulses` / `cre_oiticles` | 권역별 주간 5축 시그널 펄스 및 8유형 SEO 롱폼 인사이트 아티클 |
| **플랫폼 연동** | `building_ssot_lite`, `document_objects`, `broker_profiles`, `profiles`, `user_subscriptions`, `activity_events` | 매물 SSOT, IM JSON, 브로커 법정 정보 및 `pending_magazine_deals`(최대 20건), 유료 티어, 활동 감사 이벤트 |

### 3.5 `EditionContentV1` 단일 콘텐츠 계약 (`src/domain/magazine/types.ts`)
- **식별·메타**: `schemaVersion: 1`, `kind` (`'weekly' | 'special' | 'daily' | 'monthly'`), `issueDate`, `weekLabel`
- **핵심 서사**: `headline`, `briefing` (`ai_briefing` 별칭), `market_temp`, `cover_keywords`, `cover_image_url`, `theme_title`, `theme_body_md`
- **구조화 카드(스튜디오/월간)**: `unitIssues?: AxiosUnitIssue[]`, `monthlyCharts?: MonthlyRegionalChart[]`, `monthlyRegion?`, `monthlySummary?`
- **매물·인텔리전스·부가**: `featured_deal_ids`, `dealHighlights`/`featured_deals`, `teaserCards`, `topNews`, `recentTransactions`, `sentiment`, `auctionPicks`, `reports`, `rentalTrend`, `commercialDistrict`, `poll`, `tax_clinic?` (근거·면책이 있을 때만 키 생성)
- **브로커·생성 추적**: `broker` (`name`, `slug`, `company`, `phone`, `photoUrl`, `tagline`, `specialtyRegions`, `specialtyAssets`), `generation` (`model`, `isMock`, `totalTokens`, `llmCalls`, `generatedAt`, `qualityGate`, `sources`, `sourceErrors`)

### 3.6 런타임 안전 스위치 (`src/lib/magazine/send-flags.ts`)
모듈 로드 시 캐싱하지 않고 **매 요청 시 런타임 `process.env`를 직접 조회**하며, 모든 기본값은 **Fail-Closed**입니다.

| 환경변수 | 기본값 (미설정 시) | 역할 |
|:--|:--|:--|
| `MAGAZINE_SEND_ENABLED` | `false` | 마스터 발송 킬스위치 (`true`/`1`일 때만 `sendGate` 통과) |
| `MAGAZINE_SEND_DRY_RUN` | `true` | `false`/`0`을 명시해야만 실제 Resend/Solapi 호출 (기본은 원장에 `dry_run`만 기록) |
| `MAGAZINE_SEND_ALLOWLIST` | `""` (전체 허용) | 콤마/공백 구분 카나리 허용 연락처·이메일 목록 |
| `MAGAZINE_DAILY_CAP` | 무제한 | 브로커 일일 발송 상한 |
| `MAGAZINE_CRON_GENERATE_ENABLED` | `false` | 월요일 주간 자동 생성 크론 활성 스위치 |
| `MAGAZINE_AUTO_SEND_ALLOWED` | `false` | 브로커 자동 발송 옵트인 허용 스위치 |
| `MAGAZINE_ALLOW_LLM_MOCK` | `false` | 로컬 전용 Mock 허용 (`NODE_ENV=production`에서는 항상 `false` 강제) |
| `MAGAZINE_TRACKING_ENABLED` | `true` | 독자 행태 수집 비콘 활성 스위치 |

---

## §4. 상세 기능 명세

### 4.1 모닝 인텔리전스 & 5대 채널 뉴스 큐레이션
1. **다채널 수집 (`market-crawlers.ts`, `naver-search.ts`, `news-channels.ts`)**:
   - **5대 특화 채널**: `real_estate`(부동산·빌딩), `economy_finance`(경제·금리·금융), `tax_wealth`(절세·상속·자산관리), `commercial_trend`(상권·트렌드·교양), `culture_lifestyle`(문화·예술·라이프).
   - **소스**: 경제지·문화지 직접 RSS 피드 15종+(50건 전수 스캔 후 `hasStrongCreOrChannelSignal` 선별), Google News KR 13개 정밀 쿼리, BigKinds API, 네이버 뉴스 7개 고신호 CRE 쿼리.
   - **5층 노이즈 필터 (`isCreRelevantArticle`)**: ① 연예인 자택 경매 가십(`CELEBRITY_HOME_GOSSIP_RE`), ② 정치·연예·사건사고(`NON_CRE_GOSSIP_RE`), ③ 출간/세미나/홍보 PR(`PROMO_PR_NOISE_RE`), ④ 개별 주식 리포트(`STOCK_TICKER_NOISE_RE`), ⑤ 직접 CRE 시그널 없는 순수 아파트/청약/전세 노이즈(`RESIDENTIAL_ONLY_NOISE_RE` without `DIRECT_CRE_OVERRIDE_RE`) 차단.
   - **균형 선별 (`selectBalancedTopNews`, 최대 25건)**: 동일 사건 중복(`areArticlesSameEvent`) 제거 후 5대 채널 최소 쿼터(부동산 8, 경제 4, 절세 4, 상권 4, 문화 3)를 우선 보장하여 부동산 기사에 밀려 절세·문화 기사가 0건이 되는 편중을 방지합니다.
2. **전문 데이터 수집 (`gov-premium-apis.ts`, `market-crawlers.ts`)**:
   - 국토부 통건물 실거래가, 한국은행 ECOS 대출금리, 한국부동산원 R-ONE 임대동향, KOSIS 상권 지표, 6대 CRE 리서치(`CBRE`, `Cushman & Wakefield`, `JLL`, `Savills`, `부동산플래닛`, `알스퀘어`), 네이버 카페 감성, 경매 물건 구조화.
   - `getSourceAvailability()`는 가용하지 않은 소스(`no_rows`, `stale`, `query_error`)에 대해 가짜 기본값을 만들지 않고 해당 섹션을 **생략**하도록 판정합니다.

### 4.2 4단계 인터랙티브 뉴스레터 스튜디오 (`/broker/w/newsletter`)
1. **Step 1 — 1. 제목 (`NewsletterTitleStepPanel.tsx`)**:
   - 발행 주기(`daily` / `weekly` / `monthly`), 발행 연·월/일자, **거래 온도 3단계(`toneStance`)**, **화법 프리셋(`voicePreset`)**, **선호 권역 8대 프리셋(`BROKER_REGION_PRESETS`)·선호 채널** 설정.
   - `MagazineQuickDraftCard` 원클릭 AI 초안 생성 + 이전 제목 회피(`avoidHeadlines`) 기반 재시도.
2. **Step 2 — 2. 내용 (`NewsletterContentStepPanel.tsx`)**:
   - **섹션 ON/OFF (`BlockSelectionGrid`)**: 주기별 기본 활성 섹션 토글.
   - **3줄 44자 명사형 개조식 시장 브리핑**: 줄당 `• ` 시작, 44자 이내 명사 종결 + AI 윤문(`mode=market_briefing`).
   - **월간 권역 통계 그래픽 2선**: 6종 조합 프리셋(`molit_bok`, `reb_core3`, `molit_band`, `reb_molit` 등), 출처 정직성 배지(`public_db` 실측 vs `reference_benchmark` 온톨로지 기준치 vs `broker_custom` 수기 수정), 기본 접힘 + 우측 미리보기 클릭-투-에딧 자동 펼침.
   - **AXIOS 5선 카드뉴스 (`AxiosIssuesEditorPanel.tsx`)**: 5톤 글래스 포스트잇 카드, AI 5선 재구성 + 이전 이슈 복원(Undo), 채널별 실시간 새로고침 및 중개사 직접 기사 추가.
   - **추천 매물 슬롯 (`DealSlotAssigner.tsx`)**: 모바일 IM 생성 완료 시 `extractAndAppendDealSnippet`가 `pending_magazine_deals`에 최대 20건 중복 제거 적재 → `composeStoryToDealBridge`가 수기 코멘트(`CRE-01`)를 보존하거나 공란/스펙 전용 문구일 때 시장 기조와 검증 수익률 지표를 잇는 1문장 브릿지를 합성 → AI 현장 한마디 3각도 순환 추천.
3. **Step 3 — 3. 보내기 (`NewsletterSendStepPanel.tsx`)**:
   - 발송 모드 3종: `now`(즉시 발송), `schedule_0830`(익일 오전 08:30 KST 예약), `web_only`(웹 공개·링크 복사 전용).
   - 발송 대상 세그먼트(`all`/`buyer`/`seller`), 구독자 0명 시 `ContactBulkImportModal` CSV 가져오기 유도, 야간(21:00~08:00 KST) 예약 권고, 카카오톡 공유 및 인사말 복사, 법정 5대 표기 누락(`422`) 시 프로필 설정 복구 동선 제공.
4. **Step 4 — 4. 발송·수신확인 & 분석 (`NewsletterDeliveryReceiptsPanel.tsx`, `EditorAnalyticsTab.tsx`)**:
   - 발송 원장 영수증, 구독자 CRM 테이블, 5단계 매수 온도 배지, 핫리드(🔥/📈) 필터, **`CallBriefingModal.tsx` 통화 브리핑 스크립트**(AI 미사용 — 실제 열람 횟수·관심 섹션·관심 태그만 반영한 시니어 친화 전화 인사말).
5. **시니어 인체공학 원칙**: `xlarge(21px)` 글꼴에서도 통계 배지·사이드바 겹침 제로, 버튼 터치 타겟 ≥44px, 모바일 390/360px 가로 넘침 0px, 개발자 전문용어(`slug`, `payload` 등) UI 노출 전면 배제.

### 4.3 다층 품질 · 카피 크래프트 · 법정 게이트 체계

| 방어 계층 | 담당 모듈 | 검증/교정 내용 | 실패 시 동작 |
|:--|:--|:--|:--|
| **L1. 프롬프트 위생** | `src/lib/magazine/llm-guard.ts` | `MAX_PROMPT_CHARS=30000`, 바이너리/사진 키 11종 제거, Base64 차단, 프로덕션 Mock 거부, 공통 그라운딩 규칙 자동 부착 | `MagazineLlmError('PROMPT_REJECTED' \| 'MOCK_RESPONSE')` 예외 발생 (저장 차단) |
| **L2. M11 핀포인트 교정** | `src/ai/prompts/magazine-taskflow.ts` | 미출처 수치만 자연어 치환(`repairUngroundedNumbers`), 금지 투자권유어 8종 치환(`stripForbiddenSolicitation`), 하드 슬라이스 금지 어절 압축, 쉬운 우리말(`humanizeBuyerCopy`) | 경고(`warnings`) 첨부 후 교정 본문 및 `AgentOutputEnvelope` 반환 |
| **L3. 수치·모순 QG** | `src/domain/magazine/quality-gate.ts` (`runMagazineQualityGate`) | 본문 숫자+단위 추출 → 동일 차원 근거 숫자 대조(자릿수 반올림 허용오차, 금액 억/만원·면적 평/㎡ 환산) + 지표 모순 4규칙(과열↔공실최고, 심리지수↔서사 충돌) | **Fail-Closed**: `passed=false`, `status='needs_review'` |
| **L4. 발행 관문** | `publish/route.ts` + `runNewsletterContentSuitabilityGate` | ① 공인중개사법 §18의2 5대 표기(`assertPublishable`), ② `EditionContentV1` 정규화, ③ 하드 위반(금지 권유어·`undefined/NaN/mocked`·내부 AI 라벨), ④ 검토 경고(비CRE 가십·말줄임/매달린 조사·주기↔시점 불일치·모순) | 법정/하드 위반 → **422 차단**, 검토 경고 → **409 `QUALITY_GATE_REVIEW`**(명시적 확인 후 발행), RPC 원자 발행 |
| **L5. 카피 크래프트 오라클** | `src/domain/magazine/editorial-copy-contract.ts` | LLM 비용 **\$0** 결정론적 8대 규칙 채점 (`R1-NL-COPY-01~08` + 반사실 기조 변별력 `>=0.35`) | 스튜디오 실시간 어드바이저리, PPGT-Loop 점수 감점 및 릴리즈 오라클 차단 |

**8대 결정론적 카피 크래프트 규칙 (`R1-NL-COPY-01~08`) 요약**:
- `R1-NL-COPY-01`: 커버 헤드라인 권역·주제 앵커(`HEADLINE_CRE_ANCHOR_RE`) 포함 및 8~56자 완결성(말줄임/미완결 조사 차단).
- `R1-NL-COPY-02`: 3줄 브리핑 `[현장 흐름 → 근거 지표 → 점검 기준]` 논리 아크 ≥2충족 및 공허 치환 상투구(`시장 평균 범위`, `합리적 수준` 등) 차단.
- `R1-NL-COPY-03`: 단위 이슈 카드 제목↔해설 Jaccard 유사도 ≤0.68(동어반복 방지) 및 독자 실익(`READER_SO_WHAT_RE`) 커버리지(5카드 기준 ≥80%).
- `R1-NL-COPY-04`: `standard` 모드에서 `Cap Rate`, `NOI`, `LTV`, `DSCR`, `ROE`, `NPL`, `PF`, `CapEx`, `YoY`, `QoQ`, `bp` 첫 등장 한글 병기 / `simple` 모드에서 영문 약어 14종 **0건** 강제.
- `R1-NL-COPY-05`: 5대 이슈 중 단일 채널 최대 2장 상한 및 제목 중복 0건.
- `R1-NL-COPY-06`: 월간 통계 차트 노트 제목↔해설 Jaccard ≤0.60 및 증감 해석 어휘 포함.
- `R1-NL-COPY-07`: 추천 매물 코멘트 10자 이상 자문형 브릿지(단순 스펙 나열 금지), 투자권유어·미마스킹 지번(`736-1`)·보수 기조↔공격 매수 모순 차단.
- `R1-NL-COPY-08`: 모바일 알림톡·이메일 프리헤더 첫 60자 훅(`buildMobileLead60CharHook`) 10~60자 완결성 검증.

### 4.4 4종 산출물 렌더링 & 법정 발송 관문 (`sendGate` + 비동기 큐)
- **`sendGate()` 10단계 차단 순서** (`src/domain/magazine/send-gate.ts`):
  1. `SEND_DISABLED` (`MAGAZINE_SEND_ENABLED !== 'true'`)
  2. `NOT_ALLOWLISTED` (`MAGAZINE_SEND_ALLOWLIST` 미포함)
  3. `UNSUBSCRIBED` / `SUPPRESSED` (`email_delivery_status='bounced'|'complained'` 또는 `suppressed=true`)
  4. `NO_CONSENT` (`marketing_consent_at` 부재 — 법적 최우선 확인) → `PENDING_CONFIRM` (`confirm_status !== 'confirmed'`) → `CHANNEL_NOT_CONSENTED`
  5. `QUIET_HOURS` (KST 21:00~08:00 야간 발송 금지, 단 `night_consent === true` 제외)
  6. `MISSING_AD_LABEL` (제목/본문 `(광고)` 표기) · `MISSING_UNSUB_LINK` · `MISSING_SENDER`
  7. `NO_PROVIDER` (실발송 시 `RESEND_API_KEY` 또는 `SOLAPI_*` 4종 키 누락)
  8. 멱등 원장 `magazine_dispatch_logs` insert 또는 CAS 재점유 (`DUPLICATE` / `LEDGER_UNAVAILABLE`)
  9. `DAILY_CAP` (일일 발송 상한 초과)
  10. `dry_run` 기록 또는 `sendEmailProvider`(Resend 429 지수백오프 최대 2회 재시도) / `sendKakaoProvider`(Solapi) 실행 후 `sent` / `failed` 갱신
- **비동기 발송 워커 (`src/domain/magazine/distribute-queue.ts`)**:
  - 활성 구독자 >50명 또는 오전 08:30 예약 발송 시 자동 enqueue (`enqueueMagazineDispatch`, PII 원문 저장 금지).
  - `SKIP LOCKED` RPC로 동시 워커 중복 점유 방지, 45초 시간 예산, 15분 이상 `queued` 고착 행은 `reclaimStaleQueuedDispatches`가 `retryable`로 자동 회수, 최대 5회 재시도, 속보는 주 2회 상한(`checkFlashWeeklyCap`) 적용.

### 4.5 구독자 동의 생명주기 · 리드 온도 · QA 공진화 루프
- **동의 & 억제 생명주기**: 더블 옵트인(`pending` → 이메일 링크 `/api/public/magazine/confirm` → `confirmed`), 원클릭 HMAC 서명 수신거부(`/api/public/magazine/unsubscribe`), Resend Svix 웹훅 반송/스팸신고 즉시 `email_suppressions` 영구 등록, 23개월 경과 구독자 2년 재확인 크론(`consent-reconfirm-2yr`).
- **리드 온도 모델 (`src/domain/magazine/buyer-temperature.ts`)**:
  - `composite = round(engagement * 0.4 + crossChannel * 0.6)` (0~100점)
  - 30일 창 이벤트 점수(상한): `im_request` 30(30), `phone_click` 25(25), `listing_click` 20(40), `inquiry` 20(20), `poll_vote` 15(15), `calc_simulate` 10(10), `page_view` 5(30), `dwell_page` ≥30s 5(10), `scroll_complete` 5(5), `section_view` 1(10). `share`/`referral_copy`/`accordion`은 0점 기록 전용.
  - **행동 하한**: 최근 14일 내 `im_request` 또는 `phone_click`이 있으면 최소 60점(`📈 관심`) 보장 (`🔥 적극검토`는 프로필+고관여 행동 모두 필요).
  - **냉각 규칙**: 183일(6개월) 이상 미열람 시 점수와 무관하게 강제 `❄️ 냉각`.
- **PPGT-Loop & 인간 빨간펜 검수 보드**:
  - `src/lib/qa/newsletter-ppgt-personas.ts`: 6대 페르소나(`NL-MG-01..06`) 기반 R1(DOM/카피) · R2(비보상 하한 캡) · R3(멀티모달 심판, `0.70*R2 + 0.30*R3`) 및 음성 대조군(`NC-NL-01..03`).
  - `src/lib/qa/newsletter-copy-review-pack.ts`: 6대 실전·경계 시나리오(`PACK-01~06`) × 8대 슬롯 검수 팩 + 브로커의 `PASS/EDIT/FAIL`·빨간펜 교정 쌍·블라인드 A/B 투표를 `Co-Evolution Loop v2.2` 표준 이벤트로 변환.

---

## §5. 주요 LLM 프롬프트 아키텍처 및 전체 카탈로그

### 5.1 TaskFlow 8-Block (TF8) 메타 프레임워크 (`src/ai/schemas/magazine-taskflow.ts`)

스튜디오의 최신 생성기 4종은 모두 `renderTf8Prompt(spec)`를 통해 동일한 System/User 분리 구조로 렌더링됩니다.

```text
[System Prompt]
# TaskFlow TF8 Prompt Contract ({slotKey} v{version})
[T] Task: ...
[A] Audience & Persona: ...
[W] Warnings & Hard Constraints: 1. ... 2. ...
[O] Output Schema & Char Budgets: ...
[L] Logic Chain: Step 1. ... Step 2. ...
[E] Examples (Good ✅ / Bad ❌): ... (선택)
[V] Self-Verification Before Output: ☐ 1. ... (선택)
[F] Fallback & M11 Pinpoint Block Repair: ...

[User Prompt]
[S] Situation & Broker Preferences: ...
[K] Knowledge (FactBook — ONLY Grounded Source): ...
```

**공통 7대 하드 제약 (`COMMON_COPY_WARNINGS`, `src/ai/prompts/magazine-taskflow.ts`)**:
1. `[No-LLM-Numbers]`: FactBook에 없는 수치(공실률·수익률·매매가·변동률·건수·금리·날짜) 창작·추정·반올림 금지.
2. `[Unit-Denominator-Lock]`: `평당`, `감정가 대비`, `전년 대비`, `연`, 권역/유형 등 기준 단위·모수 누락 금지.
3. `[No-Solicitation]`: `100% 보장`, `원금 보장`, `수익 보장`, `확정 수익`, `무조건 상승`, `반드시 오릅니다`, `즉시 매수 권유`, `절대 손해` 절대 금지.
4. `[No-Internal-Labels]`: `핵심 팩트:`, `브로커 임플리케이션:`, `추천 액션:`, `Why it matters:`, 파이프(`|`), 마크다운(`#`, `**`, `-`), 코드펜스, 이모지 출력 금지.
5. `[No-Gossip]`: 연예인·정치인·사생활·자택 경매·아파트 시세 등 비상업용 소재 언급 금지.
6. `[No-Truncation]`: 말줄임표(`…`, `...`), 미완결 조사·관형형(`~의`, `~에`, `~을`, `~따른`, `~할 수`), 어색한 개조식 단문(`~있음.`, `~됨.`) 금지.
7. `[PB-Measured-Tone]`: 분양 상투어(`최적의 입지`, `폭발적인 미래가치`, `대박`) 배제, `[검증 팩트 → 행동 함의 → 매물 기준]` 프라이빗 웰스 품격 유지.

**거래 온도(`TONE_STANCE_PROMPT_RULES`) × 화법(`VOICE_PRESET_GUIDANCE`) × 주기(`CADENCE_PROMPT_META`) 동적 주입**:
- 거래 온도 3종(`positive` / `neutral` / `negative`)마다 `headlineRule`, `briefingRule`, `clusterSoWhatRule`, `dealCommentRule` 4개 축의 프레이밍 지시가 동적으로 바뀝니다.
- 화법 3종: `calm_advisor`(1:1 자산 자문), `field_broker`(직접 임장 생생함), `yield_focused`(월세·이자·공실 방어 현금흐름).
- 주기 4종(`daily` `'오늘'`, `weekly` `'이번 주'`, `monthly` `'이번 달'`, `special` `'지금'`)으로 시점 일관성 강제.

**래퍼 공통 규칙 (`MAGAZINE_GROUNDING_RULES`, `src/lib/magazine/llm-guard.ts`)**: `callMagazineLlm` / `callMagazineJson`을 타는 모든 레거시/배치 프롬프트의 시스템 프롬프트 말미에 자동 주입되어 미입력 수치·기관·법령·사례 생성 및 매수·자문 표현을 차단합니다.

---

### 5.2 전체 16개 LLM 호출 지점 마스터 매트릭스

| # | 슬롯 / 호출 ID | 소스 파일 · 함수 | 티어 | Temp / MaxTok | 응답 포맷 | 후처리 · 게이트 | 현행 상태 |
|:--:|:--|:--|:--|:--|:--|:--|:--|
| 1 | `magazine_draft_tf8` v5.0 | `prompts/magazine-taskflow.ts` → `studio/ai-draft` | `terra` | 0.4 / 0.72 / 0.85 · 1200 | `json_object` | M11 블록 교정 + `formatMarketBriefingThreeBullets` + `humanizeBuyerCopy` | **핵심 운영** |
| 2 | `magazine_axios_cluster_tf8` v4.0 | `prompts/magazine-taskflow.ts` → `studio/ai-news-cluster` | `terra` | 0.35 · 2800 | `json_object` | M11 교정 + `AxiosClusterOutputSchema` (실패 시 결정론적 5선 폴백) | **핵심 운영** |
| 3 | `magazine_comment_tf8` v3.0 | `prompts/magazine-taskflow.ts` → `studio/ai-comment` | `terra` | 0.4 / 0.72 / 0.85 · 1024 | text | `repairCommentOutputBlock` + `humanizeBuyerCopy` + 150자 어절 압축 | **핵심 운영** |
| 4 | `magazine_briefing_polish_tf8` v3.0 | `prompts/magazine-taskflow.ts` → `studio/ai-comment` (`market_briefing`) | `terra` | 0.4 / 0.72 / 0.85 · 1024 | text | `repairBriefingPolishOutputBlock` + 3줄 44자 명사 개조식 정규화 | **핵심 운영** |
| 5 | `weekly.briefing` | `weekly-generator.ts` (`generateLLMContent`) | `terra` | 0.5 · 1600 | `json_object` | `callMagazineJson` + `runMagazineQualityGate` (불합격→`needs_review`) | 크론(플래그 off) |
| 6 | `weekly.insert` | `weekly-generator.ts` (`generatePersonalizedInsert`) | `luna` | 0.3 · 250 | `json_object` | `callMagazineJson` + QG + 6시간/500건 세그먼트 캐시 | **구현 완료/미호출** |
| 7 | `simple.summary` | `simple-edition-generator.ts` | `terra` | 0.3 · 700 | `json_object` | QG + `compressKoreanTitle` + `humanizeBuyerCopy` (실패 시 폴백) | 운영 |
| 8 | `special.briefing` | `special-edition-generator.ts` | `terra` | 0.5 · 900 | `json_object` | `callMagazineJson` + 블라인드 티저 + QG | 운영 |
| 9 | `tax-clinic` | `tax-clinic-generator.ts` (`generateForTopic`) | `terra` | 0.3 · 900 | `json_object` | 금지어 정규식 + QG + 필수 전제 키워드 + 주 1회 6시간 캐시 | **크론 전용/UI 미노출** |
| 10 | 뉴스 배치 채점 | `market-crawlers.ts` (`scoreNewsChunk`, 30건 청크) | `luna` | 0.15 · 2500 | JSON 배열 | `JSON.parse` 실패 시 규칙 기반 `ruleBasedScore` 폴백 | **크론 운영** |
| 11 | 뉴스 강화 요약 | `market-crawlers.ts` (`enhancedSummarize`) + `naver-search.ts` | `luna` | 0.2 · 1200 (단독 200) | text | `score >= 7`만 호출, 내부 라벨/파이프 제거 | **크론 운영** |
| 12 | 리포트 1줄 요약 | `market-crawlers.ts` (`ingestGlobalReports`) | `luna` | 0.2 · 80 | text | `cleanNewsText` (실패 시 원문 발췌) | **크론 운영** |
| 13 | 경매 구조화 추출 | `market-crawlers.ts` (`crawlAuctions`) | `luna` | 0.1 · 200 | JSON | 유효 날짜·사건번호·소재지·금액 모두 존재 시만 적재 | **크론 운영** |
| 14 | 임대 시세 구조화 | `market-crawlers.ts` (`computeRentalMarketRates`) | `luna` | 0.1 · 300 | JSON 배열 | 수치 1개 이상 존재 시만 적재 | **크론 운영** |
| 15 | 카페/뉴스 감성 | `naver-search.ts` (`scoreSentiment`, `crawlNaverCRENews`) | `luna` | 0.1 · 10 | 숫자 / 단어 | 실패 시 키워드 휴리스틱 폴백 | **크론 운영** |
| 16 | 펄스 · 모닝 · 오이티클 | `pulse-generator.ts`, `morning-briefing/route.ts`, `oiticle-generator.ts` | `terra` (일부 하드코딩) | 0.7 · 600~4096 | JSON / 마크다운 | `pulse`·`oiticle`은 `llm-guard` 미경유, 실패 시 폴백 문자열 | 크론/모닝 운영 |

---

### 5.3 핵심 프롬프트 상세 명세 (외부 LLM 검토용 전문/핵심 발췌)

#### 1) `magazine_draft_tf8` v5.0 — 표지 헤드라인 + 3줄 명사형 시장 브리핑 (`src/ai/prompts/magazine-taskflow.ts`)
- **호출 경로**: `POST /api/broker/studio/ai-draft` (`avoidHeadlines` 개수 0/1/2+에 따라 `temperature` 0.4 / 0.72 / 0.85 동적 상향)
- **입력 FactBook (`[K]`)**: 발행 호수/시기, 발행 주기(`cadence.label` 및 `'오늘'/'이번 주'/'이번 달'/'지금'`), 목표 거래 온도, 선택 화법, 주력 권역, 관심 분야, 추천 매물 Fact(미입력 시 일반 시장 브리핑), 권역 시황 통계 Fact, 핵심 뉴스 수치·근거 Fact(클라이언트 공란 시 서버가 `external_news` 최대 5건 자동 보강), 중개사 메모.
- **프롬프트 핵심 지시 (`[T]`, `[W]`, `[O]`)**:
```text
[T] Task:
한국 소형부동산(꼬마빌딩·근생빌딩) 공인중개사가 매수자·건물주 고객에게 보내는 {일간|주간|월간|호외} 뉴스레터({monthLabel})의 제목(headline, 36자 이내)과 정확히 3줄 명사형 개조식 시장 브리핑(briefingBody, 줄당 44자 이내)을 JSON으로 작성합니다.

[W] 핵심 슬롯 규칙:
- [3-Bullet-Executive-Brief] briefingBody는 줄바꿈(\n)으로 나눈 정확히 3줄 개조식 뷸렛 목록('• ' 시작, 앞 라벨 금지, 서술형 대신 '~지속/~선호/~점검 권장/~완화' 명사 종결, 마침표 없음, 뷸렛 제외 줄당 ≤44자):
  1줄: '{period}' 시점과 제목 권역을 일치시킨 실제 문의·매수 흐름
  2줄: FactBook 뉴스·통계의 검증 수치(평당·연·대비 등 기준 단위 필수)와 변수
  3줄: 추천 매물과 연결한 매수·보유 핵심 체크포인트
- [Natural-Korean-Particles] 줄 끝만 명사형으로 맺고 문장 중간 자연스러운 조사('~을 위한', '~이 확인된')는 생략 금지
- [Field-Broker-Cover-Headline] 'OO 중개사의 ...' 같은 3인칭 자기호칭 및 관료적 상투어 금지. FactBook 핵심 뉴스 변수 + 주력 권역 결합, 제목과 본문 1줄차 권역명 일치
- [70s-Buyer-Plain-Korean] '금리 스프레드→은행 대출금리 차이', '조달 금리→대출 이자', '자기자본수익률→내 돈 대비 실제 수익', '밸류애드→건물 수리·세입자 개선', '리파이낸싱→대출 갈아타기', '명도→기존 세입자 퇴거 협의' 등 일상어 변환

[O] Output Schema:
{ "headline": "36자 이내", "summary": "", "briefingTitle": "", "briefingBody": "• 1줄\n• 2줄\n• 3줄" }
```
- **후처리**: `repairDraftOutputBlock`(미출처 수치 교정·어절 압축) → `humanizeBuyerCopy` → `formatMarketBriefingThreeBullets` → `aiDraftResultSchema` 검증.

#### 2) `magazine_axios_cluster_tf8` v4.0 — AXIOS 5선 카드뉴스 재작성 (`src/ai/prompts/magazine-taskflow.ts`)
- **호출 경로**: `POST /api/broker/studio/ai-news-cluster` (`temperature: 0.35`, `maxTokens: 2800`, `timeoutMs: 25000`)
- **선행 단계**: 결정론적 `clusterArticlesIntoFiveIssues`가 가십 제거 + 권역/채널/거래온도 가중치로 5개 단일 이벤트 후보와 `extractArticleNumericEvidence` 원문 수치 근거를 추출하여 `[K]`에 주입.
- **프롬프트 핵심 지시 (`[T]`, `[W]`, `[O]`)**:
```text
[T] Task:
클러스터링된 5개 상업용 부동산·자산관리 이슈 후보를 고객용 {cadence} 뉴스레터 카드(2줄 권장 제목 44자 이내 + 원문 수치 데이터·근거를 최우선 기술하는 2문장 해설 96자 이내)로 정밀 재작성합니다.

[W] 핵심 슬롯 규칙:
- [Data-Evidence-First] '검증된 원문 수치·근거'가 있으면 반드시 title 앞부분과 brief 첫 문장에 최우선 기술 (원문 수치 0건 기사는 기관·시점·구역만 쓰고 숫자 창작 금지)
- [No-Broker-Coaching] '소구가 가능합니다', '성사율을 높입니다', '브리핑에 활용하세요' 같은 내부 코칭 말투 금지
- [44-Char Card Title] [배경·대조 구절, 발표 주체 + 핵심 수치·변화] 구조 (22~40자 권장, 최대 44자, 말줄임표 금지)
- [Journalistic-Subtitle-And-3-Fact-Bullets] subtitle(12~28자 명사형) + bullets(2~3줄, 각 16~44자 원문 팩트, 설교 금지)
- [96-Char Detailed Brief] 1문장 원문 수치·공식 근거 사실 + 2문장 실질 시장 영향 (56~92자 권장, 최대 96자, '~합니다./~입니다.' 완결 평서문)
- [Grounding] 1카드 = 1단일 뉴스 이벤트, 후보 id·채널 변경 금지, 5개 카드 주제 비중복

[O] Output Schema:
{ "unitIssues": [{ "id": "...", "title": "...", "subtitle": "...", "bullets": ["...", "..."], "brief": "...", "channel": "real_estate|economy_finance|tax_wealth|culture_lifestyle|commercial_trend", "sentiment": "bullish|bearish|neutral" }] }
```
- **후처리**: `repairAxiosClusterOutputBlock` (노이즈/중복 ID 시 결정론적 폴백 카드 핀포인트 교체) → `AxiosClusterOutputSchema` 검증 실패 시 결정론적 클러스터로 안전 폴백 (`usedFallback: true`).

#### 3) `magazine_comment_tf8` v3.0 — 매물 추천 코멘트 3각도 순환 생성
- **호출 경로**: `POST /api/broker/studio/ai-comment` (기본 모드)
- **각도 순환 (`attemptSeed % 3`)**: `scarcity_location`(희소성·입지) → `cashflow_stability`(임차·수익 안정성) → `usage_exit`(사옥·리모델링 활용성)
- **핵심 규칙**: `[No-LLM-Numbers]`, `[No-Solicitation]`, `[No-Tautology]`(단순 메모 번역 투 금지, 입지·임차 근거와 매수자 실익 연결), 60~140자(최대 150자) 순수 한국어 존댓말 2문장.

#### 4) `magazine_briefing_polish_tf8` v3.0 — 중개인 메모 3줄 윤문
- **호출 경로**: `POST /api/broker/studio/ai-comment` (`mode === "market_briefing"`)
- **핵심 규칙**: 중개사의 거친 1~3줄 현장 메모를 `• ` 시작, 44자 이내, 명사 종결, 마침표/소제목/라벨 없는 3줄 개조식 시장 브리핑으로 윤문 → `repairBriefingPolishOutputBlock`.

#### 5) `weekly.briefing` & `weekly.insert` (`src/domain/magazine/weekly-generator.ts`)
- **`weekly.briefing` (`generateLLMContent`)**: `facts.lines`(권역, 펄스, 심리지수, 임대동향, 뉴스 6건, 실거래 5건, 활성 매물 수) + 지번 마스킹된 `dealDigest`를 입력받아 1회 JSON 호출로 `{ ai_briefing (3~5문단 마크다운 400~900자), theme_title (15~25자), theme_body_md (300~700자), poll, matchedDealIds }` 생성.
- **`weekly.insert` (`generatePersonalizedInsert`)**: `luna` 티어, `interestTags`(희망 권역·자산·토픽 — 취미 등 개인 속성 제외) + 관련 뉴스 3건만 근거로 `{ insight }` 120자 내외 요약 생성 후 6시간/500건 세그먼트 캐시. *(현재 프로덕션 발송/뷰어 경로에서 미호출)*

#### 6) `simple.summary` (`src/domain/magazine/simple-edition-generator.ts`) & `special.briefing` (`src/domain/magazine/special-edition-generator.ts`)
- **`simple.summary`**: 중개사 '이번 주 한마디' + 매물(최대 `SIMPLE_DEAL_LIMIT`) + 뉴스 + 지표만으로 `{ headline(10~42자), briefing(2~3문장 존댓말), marketTemp, keywords }` 생성. Mock/스키마/QG 불합격 시에도 예외를 던지지 않고 `deriveFallbackHeadline` + `deriveFallbackBriefing` 결정론적 폴백 반환.
- **`special.briefing`**: 단일 매물 블라인드 티저(`hookCopy`, `bandedPrice`, `bandedCapRate`, `structuralSignals`) + 브로커 급보 메모 기반(최소 2개 Fact 필수)으로 `[단독 속보]`/`[신규 매물]` 헤드라인(18~40자) + 2~3문단 브리핑 생성. 지번·상세 주소·"급매/수익 보장/저평가" 금지. QG 불합격 시 `needs_review` 저장.

#### 7) `tax-clinic` (`src/domain/magazine/tax-clinic-generator.ts`)
- **단일 법령 사실원**: `src/domain/magazine/tax-rules-2026.ts` (`TAX_RULES_AS_OF = '2026-01-01'`, `TAX_RULES_REVIEW_STATUS = 'UNREVIEWED'`)의 조문 Fact만 주입.
- **프롬프트 & 가드**:
```text
당신은 상업용 부동산 건물주를 위한 매거진 편집자입니다. 세무사가 아니며, 세무 자문을 하지 않습니다.
"세대 전환 전략" 코너에 들어갈 **일반 정보** 비교 글을 작성하세요.
- 제공된 "법령 사실"만 사용해 두 가지 대안을 중립적으로 비교하십시오. 어느 한쪽을 추천하거나 우열을 단정하지 마십시오.
- 가상의 인물·건물 가격·세액 계산 예시를 만들지 마십시오.
- "감수", "세무사", "전문가 결론" 같은 표현을 쓰지 마십시오.
```
- **사후 검증 3중 필터**: ① `FORBIDDEN_PHRASES` 정규식(`감수`, `세무사`, `추천 드립니다`, `반드시 유리`, `무조건`), ② `runMagazineQualityGate`(법령 사실 밖 숫자 차단), ③ `mustMention` 필수 전제 키워드(`이월과세`, `양도소득세` 등) 누락 시 `null` 반환(폴백 없이 섹션 생략).

#### 8) 데이터 수집 · 펄스 · 롱폼 프롬프트 7종 (요약)
| 호출 지점 | 파일 · 티어 | 프롬프트 핵심 지시 및 출력 계약 |
|:--|:--|:--|
| **뉴스 배치 채점** | `market-crawlers.ts` (`scoreNewsChunk`, `luna`) | 30건 단위 뉴스의 5대 채널 적합성(1~10점, 아파트·PR·주식·가십 1~3점 탈락), 권역(`gbd/seongsu/ybd/all`), 토픽(11종), 감성(`bullish/bearish/neutral`) JSON 배열 출력 |
| **뉴스 팩트 요약** | `naver-search.ts` (`NEWS_SUMMARY_SYSTEM_PROMPT`, `luna`) | 데스크 기자 관점 원문 수치·주체·변화만 2~3문장(180자 이내) 완결 평서문(`~했습니다.`). 내부 라벨·파이프·설교 금지 |
| **리포트 1줄 요약** | `market-crawlers.ts` (`ingestGlobalReports`, `luna`) | 6대 CRE 리서치 뉴스 1줄(50자 이내) 요약, 원문 외 수치 금지 |
| **경매 구조화** | `market-crawlers.ts` (`crawlAuctions`, `luna`) | `{ case_number, court, address, appraised_value, minimum_bid, status, auction_date }` JSON 추출 (없으면 `null`) |
| **임대 시세 구조화** | `market-crawlers.ts` (`computeRentalMarketRates`, `luna`) | `[{ building_type, deposit_avg, monthly_rent_avg, vacancy_rate, source }]` 추출 (원문 수치 없으면 `[]`) |
| **감성 분석** | `naver-search.ts` (`scoreSentiment`, `luna`) | 네이버 카페 글 0~100 숫자 단일 출력 / 뉴스 `bullish/bearish/neutral` 단일 단어 출력 |
| **펄스 · 모닝 · 오이티클** | `pulse-generator.ts`, `morning-briefing/route.ts`, `oiticle-generator.ts` (`terra`) | 주간 5축 시그널 `{ summary, keyFindings, seoTitle }` / 아침 8시 권역 브리핑 마크다운 / 8유형(`MA, CS, LG, TX, PM, IA, TR, PS`) 롱폼 + SEO 메타 JSON |

---

## §6. 현행 구조적 한계 · 이원화 지점 및 운영 경계

외부 LLM이 본 시스템을 분석·개선할 때 코드에 없는 기능을 있다고 가정(환각)하지 않도록, **2026-12-05 기준 코드베이스에서 직접 확인된 구조적 경계 8가지**를 명시합니다.

1. **Track A(TF8 스튜디오) vs Track B(자동 주간 크론·펄스) 포맷 및 프롬프트 이원화**: 스튜디오는 3줄 44자 명사 개조식 + AXIOS 5선을 생성하는 반면, `weekly-generator.ts`는 3~5문단 마크다운 + `topNews` 목록을 생성합니다. 또한 `pulse-generator.ts`와 `oiticle-generator.ts`는 `getModel()` 대신 `"gpt-5.6-terra"`를 하드코딩하고 `llm-guard.ts`를 거치지 않습니다.
2. **카카오 알림톡 상용화 정책 충돌**: `weekly-issue.kakao.md`와 `flash-issue.kakao.md`는 `v1-draft` 미심사 상태입니다. `sendGate()`는 정보통신망법 준수를 위해 `(광고)` 표기를 강제하나, 카카오 **알림톡**은 비광고성 정보성 메시지만 심사 승인하므로 광고성 발송은 친구톡/브랜드메시지로 분리해야 합니다. 아울러 이메일 없는 카카오 단독 구독자는 현재 더블 옵트인 확인 메시지를 보낼 수 없습니다(`subscribe/route.ts:39`).
3. **커스텀 기사 추가 시 발행 관문 자가 충돌 버그**: `src/app/api/broker/magazine/news-channels/route.ts:461`에서 중개사가 요약 없이 기사를 직접 추가하면 `핵심 팩트: ... | 브로커 임플리케이션: ...` 기본 문자열을 생성하는데, 이는 `publish/route.ts`의 `runNewsletterContentSuitabilityGate`에서 `INTERNAL_READER_LABEL_RE`에 걸려 **422 `CONTENT_POLICY_BLOCKED`**로 발행을 차단합니다.
4. **미연결·비활성 모듈 존재**:
   - `generatePersonalizedInsert` (`weekly-generator.ts:787`)는 구현·테스트되어 있으나 실제 발송/뷰어 경로에서 호출되지 않습니다.
   - `/api/public/magazine/referral`은 마이그레이션 `000004` 보류로 인해 `enabled: false`를 반환합니다.
   - `tax-clinic-generator.ts`는 `UNREVIEWED` 상태이며 4단계 스튜디오 UI 편집 패널에 노출되어 있지 않습니다.
   - `webhooks/resend/route.ts`는 `bounced`/`complained`/`delivered`만 처리하며 `email.opened`·`email.clicked`는 수집하지 않습니다.
5. **모닝 인텔리전스 권역 편중**: `src/app/api/cron/morning-briefing/route.ts`는 3개 권역(`gbd`, `seongsu`, `ybd`)과 고정된 공시지가 PNU 3건만 호출하는 반면, 스튜디오 선호 권역 프리셋은 수도권 8대 권역(`BROKER_REGION_PRESETS`), 월간 통계는 5개 권역으로 불균형이 존재합니다.
6. **발송 킬스위치 및 처리율·과금 한계**: `send-flags.ts` 기본값이 모두 차단(`MAGAZINE_SEND_ENABLED=false`, `DRY_RUN=true`) 상태이며, 워커 페이싱이 Resend 기본 플랜(~2 req/s, 1분 80건)에 맞춰져 있습니다. `tier-gate.ts`에는 `deal_card_creation`, `im_generation`, `ai_generation_daily`만 있고 뉴스레터 발송/구독자 상한·PG 결제는 미구현 상태입니다.
7. **에디터 단일 파일 비대화**: `src/app/(broker)/broker/magazine-editor/page.tsx`가 3,798라인의 단일 컴포넌트로 상태가 집중되어 있습니다.
8. **브릿지 모듈 중복**: `src/domain/building/mobile-im/im-to-magazine-bridge.ts`와 `src/domain/magazine/im-to-magazine-bridge.ts` 두 경로가 공존합니다.
