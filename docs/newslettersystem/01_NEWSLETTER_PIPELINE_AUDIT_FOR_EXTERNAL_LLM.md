# CRE DealCard 뉴스레터 제작 파이프라인 정밀 감사 레포지토리 문서 (External LLM Review Dossier — Post-Remediation)

> **문서 성격**: 외부 프론티어 LLM(Claude / ChatGPT / Gemini) 및 외부 아키텍트에게 현재 구현된 상업용 부동산(CRE) 뉴스레터 제작 파이프라인(**수집 → 저장/롤업 → 선별/큐레이션 → AI 생성/검증 → 지면 렌더링/발송/분석**)의 **5대 보완 트랙 구현 이후(`c9391c31`)** 실제 코드·DB·운영 실태와 잔여 구조 과제를 있는 그대로 공유하기 위한 **Zero-PII 기술 감사 기준서(SSOT)**.
> - **감사 기준 시점**: `2026-12-14` (`main` 브랜치 커밋 `c9391c31` 기준 · 1차 감사 `99cd62d4` 대비 5대 보완 트랙 40개 파일 `+2,355 / -240` 반영 완료 · 실 Supabase DB 집계 텔레메트리 포함)
> - **코드 검증 증거**: `npx tsc --noEmit` 0 errors · 17개 회귀/코어 Vitest 스위트 **246/246 PASS** (`newsletter-audit-5tracks-remediation.test.ts` 신규 12케이스 포함) · Rule 71 격리 워크트리 프로덕션 빌드(`next build`) **PASS (`BUILD_EXIT=0`)**
> - **보안 준수**: 실제 고객·구독자·중개사 개인정보(PII), API 키, 시크릿, 개별 필지 지번은 100% 배제하고 집계 통계와 코드 경로·라인 번호만 기재함.
> - **동반 문서**: [02_CADENCE_MECE_LIMITATIONS_AND_IMPROVEMENT_PLAN.md](./02_CADENCE_MECE_LIMITATIONS_AND_IMPROVEMENT_PLAN.md) (일간·주간·월간 주기별 잔여 한계점 MECE 분해 및 Phase 2/3 개선 로드맵)

---

## 0. 시스템 개요 · 5대 보완 완료 내역 · 잔여 구조 과제 (TL;DR)

**CRE DealCard 뉴스레터 시스템**은 상업용 빌딩(꼬마빌딩·중소형 오피스·신축부지) 중개법인이 자산가 매수자(`buyer`) 또는 보유 건물주(`owner`) 구독자에게 **일간(Daily) · 주간(Weekly) · 월간(Monthly) · 긴급 호외(Special)** 부동산 브리핑과 블라인드 추천 매물(최대 6건)을 자동 초안·편집·웹/이메일/카카오톡으로 발송하는 B2B2C 콘텐츠 파이프라인이다.

### 0.1 1차 감사 적발 5대 P0/P1 결함 보완 완료 대조표 (`99cd62d4` → `c9391c31`)

| 보완 트랙 | 1차 감사 적발 결함 (`99cd62d4`) | 보완 구현 완료 내역 (`c9391c31`) | 현 상태 |
| :--- | :--- | :--- | :---: |
| **Track 1**<br>통합 뉴스룸 엔진 & v7 이관 | v7 모듈(`magazine-newsroom-v7`, `public-data-stories`, `live-pipeline-v2-linter`, `excludeEventClusterIds`) 프로덕션 호출 0건; `weekly-generator`가 월간 요청도 주간으로 강제 생성; `ai-comment` SSOT 옵션 5종 누락; `[brokerId]` PublishGate 우회; Reasoning 소형 호출 토큰 25.6배 팽창 | - `src/domain/magazine/newsroom-engine.ts` 신설(`runUnifiedNewsroomEdition`, `loadBrokerRecentEventClusterIds`, `ensureFactAtomsOnPool`, `buildSafeFactAtomFallbackBrief`)<br>- `magazine-newsroom-v7.ts` 홀드아웃 고유 수치 하드코딩 제거(일반화 원칙 전환) + `cadenceDigestSummary`·`brokerStyleGuidelines` 입력 추가<br>- `openai.ts` 소형 호출(`<=600tok`) 추론 예산 `[1024..2048]` 캡 적용<br>- `ai-news-cluster`·`ai-draft`·`ai-comment`(9개 풀옵션)·`weekly-generator`(전 주기 분기)·`[brokerId]`(`evaluateUnifiedPublishGate` 422 + `projectPublicEditionContent`)·`issues`(스타일 메모리 갱신) 전면 배선 | **핵심 반영 완료**<br>*(단, 단일 Holistic 1회 호출 전면 스위치는 Phase 2A 카나리 대기)* |
| **Track 2**<br>롤업·거시시계열·크론 복구 | `monthly_market_snapshots` `snake_case`/`camelCase` 불일치로 100% Dead-End; R-ONE 공실 1개 분기만 적재(QoQ 불가); `rental_series` 미채움; `monthly-snapshot-rollup` UTC↔KST 드리프트(2/16/29일 실행); BigKinds `pubDate` 누락; Google News 언론사의 `gov_notice_fact` 오승격; `news-channels` `cadence` 미전달 | - `external-news-loader.ts` 양방향 키(`tx_count`/`txCount`) + `macro_series`/`rental_series`/`top_events` + `weekly_market_digests` 확장 소비 + **`buildPublicDataCreStories` 프로덕션 상시 편입**<br>- `cadence-rollup.ts` `published_at` 창 필터·`is_competitor_pr`/`kogl_type4_restricted` 제외·`rental_series` 실데이터 적재<br>- `macro-stats-sync.ts` R-ONE 최근 6분기 다분기 조회(`fetchTableMultiQuarter`) + SEMAS 오류 표면화<br>- `market-crawlers.ts` BigKinds `pubDate`/`provider` 매핑 + `.go.kr` 미일치 언론사 `gov_notice_fact` 승격 차단<br>- `vercel.json` `monthly-snapshot-rollup` `"0 0 1,15,28 * *"`(정확히 1/15/28일 09:00 KST) 교정 | **코드 복구 완료**<br>*(실DB 공급 다변화·SEMAS 인증 진단은 Phase 2)* |
| **Track 3**<br>저작권 방화벽 Fail-Closed | `filterPoolForExternalLlmInput`이 `licenseKind===null` 시 원문 통과(Fail-Open); `ai-news-cluster` Zod가 `licenseKind`/`factAtoms` strip; `weekly-generator`·폴백 경로 원문 직출; `findVerbatimCopyOverlap` 프로덕션 호출 0건 | - `publish-rights-gate.ts:169` **Fail-Closed 전환**(미분류 기사는 자동 분류 후 비공공이면 `publisher_link_only` 강등·원문 `summary` 스트립·`factMemo`만 전달)<br>- `publish-rights-gate.ts:358,395` `evaluateUnifiedPublishGate`에 **10어절 직복제(`findVerbatimCopyOverlap`) 422 하드블록** 상시 배선<br>- `ai-news-cluster` Zod 메타 보존 + LLM 출력/폴백 양쪽 직복제 검사 + `buildSafeFactAtomFallbackBrief` 치환; `weekly-generator` Fail-Closed 적용 | **P0 봉쇄 완료** |
| **Track 4**<br>4대 지면·이메일·UX 패리티 | 월간 이메일 `series`·`readingGuide`·`monthlyDashboard`·`taxClinic`·`publishedAtYmd`·`issueSerialNumber` 누락; `reb_core3` 프리셋 손상; 일간/주간 `monthlyStatsSummary` 오염; `audienceRole`·`toneAck`·`brokerRegNumber` 미배선; `&edition=` OG 누락; 뷰어 20px 불일치 | - `send-batch.ts:271,574,1082` 월간·뉴스·세무·호수·`consentDate` 전체 수화 및 `mergeHydratedEdition` 통합<br>- `normalizeMonthlyPairId`에 `"reb_core3"` 추가; `monthlyStatsSummary`를 `cadence==="monthly"`로 엄격 격리<br>- 에디터→API→뷰어 `audienceRole`(`buyer`/`owner`), `toneAck`, `brokerRegNumber`/`officeAddress`, `?cadence=` 전파<br>- `buildOgImageUrl` & `[date]/image` `&edition=<id>` 지원; 웹뷰어 `xlarge` **21px 통일**·커버 `[text-wrap:balance]`·매물 코멘트 `KoreanSafeText` + `line-clamp-2` | **P0/P1 패리티 완료**<br>*(이메일 정적 차트 PNG·21px 이메일은 Phase 3)* |
| **Track 5**<br>컴플라이언스 & Resend 분석 | `CADENCE_DOWNGRADED`("월 1회만 받기") 미동작; `ALREADY_SENT_TODAY` 미구현; KISA `consentDate` 미전달; 비동기 큐 `personalizedInsert` 누락; Resend 웹훅 `email_*` vs `v2_%` 불일치 및 `broker_id` slug 매칭 실패 | - `send-batch.ts`·`distribute-queue.ts`에 `extractPreferredCadenceFromProfile` + KST 일자 경계 `loadSentTodaySubscriberIds`(법정 `reconfirm:`·동일 호 멀티채널 제외) + 실제 `cadence` → `sendGate()` 배선<br>- `send-batch.ts:861` `consentDate` 전달; `distribute-queue.ts:856-905` 비동기 `segmentInsertsBySubId` 주입<br>- `webhooks/resend/route.ts:483,542` `broker_user_id` 병행 조회 + **실제 사람 클릭(`email.clicked`)만 `v2_email_<subPrefix>` 적재**(Apple MPP `email_*` 오픈 격리 유지하면서 분석·온도 점수 자동 연동); `analytics/route.ts` `deliveredAt`/`clickedAt`/`clickCount` 노출 | **P0 법적/분석 복구 완료**<br>*(Resend Batch API 20x 확장은 Phase 3)* |

### 0.2 보완 이후 남아 있는 5대 구조·공급·스케일 과제 (외부 LLM 집중 검토 영역)
1. **[공급원 편중 & 1차 소스 부족]**: 실DB `external_news` 391건 중 **94.6%(370건)가 언론사 스니펫**이고, 중앙부처(국토부·한은·국세청·금융위·기재부) 공식 KOGL-1 RSS가 **0개**(서울시 5개만 존재)이며 `semas` 실DB가 **0행**이다. `external_news`·롤업 테이블의 60일 TTL 정리도 아직 없다.
2. **[5대 권역 분류체계 충돌 & 저표본/신고시차]**: `collector-regions`(8키) vs `broker-preferences`(용산을 `cbd` 편입) vs `monthly-stats-charts`(5키 전용 — **송파·강동·분당 선택 시 `gbd` 강제 치환**)가 공존한다. 통건물 실거래 특성상 월 `<3건` 저표본과 30일 신고시차로 인한 14일 주간 거래 0건(4개 권역) 문제가 남아 있다.
3. **[단일 Holistic 1회 호출 카나리 전환 & 단건→다중 출처 합성]**: `newsroom-engine.ts`(`runUnifiedNewsroomEdition`)가 프로덕션 도메인 엔진으로 구현되었으나, 기존 Studio 2단계 UX(`ai-news-cluster` → 중개사 편집 → `ai-draft`)와 `weekly-generator`의 단일 1회 호출 전면 전환은 Feature-Flag 카나리(Phase 2A)로 남아 있다. 또한 동일 사건 복수 기사를 묶더라도 현재는 대표 1건 중심 입력이라 다중 출처 교차 합성(`EventDossier`)이 미완성이다.
4. **[자동 크론 구조 한계]**: `morning-briefing` 크론이 `news-ingest`/`molit-tx-sync`와 수집을 중복 실행하며 일간·월간 자동 초안 생성 크론이 없다. `weekly-magazine` 크론은 동시성 3·270초 컷으로 중개사 50~80명 초과 시 커서 없이 스킵된다.
5. **[대량 발송 병목 · 이메일 시각화 · 관측 사각지대]**: `distribute-queue.ts`는 여전히 500ms 순차 발송(시간당 ~1,000통, Resend Batch API 미적용)이고, 이메일은 정적 차트 PNG 및 시니어 21px 모드가 없으며, `collector_health_logs`는 100% Write-Only다.

---

## 1. End-to-End 파이프라인 아키텍처 맵 (Post-`c9391c31`)

```mermaid
flowchart LR
  subgraph S1["Stage 1: 수집 · 저장 · 롤업 (Vercel Crons -> Supabase)"]
    C1["news-ingest (3x/day)\nBigKinds·Google .go.kr 보강\nmorning-briefing (중복수집 잔존)"] --> DB_NEWS["external_news (391건)\nexternal_reports (16건)"]
    C2["molit-tx-sync (04:00 KST)"] --> DB_TX["external_transactions (866건/6M)"]
    C3["macro-stats-sync (수 05:00)\nR-ONE 6분기 조회 적용"] --> DB_MACRO["market_macro_series (213건+)\n(ECOS + R-ONE 6Q + SEMAS 진단필요)"]
    C4["weekly-digest-rollup (일 22:00)\npublished_at창·PR/KOGL4 제외"] --> DB_W["weekly_market_digests (16건)"]
    C5["monthly-snapshot-rollup\n(1/15/28일 09:00 KST 교정 · rental_series 적재)"] --> DB_M["monthly_market_snapshots (7건)"]
  end

  subgraph S2["Stage 2: 공통 공급 · 저작권 Fail-Closed 레이어 (c9391c31 통합)"]
    DB_NEWS --> LOADER["external-news-loader.ts\n층화 풀 + loadCadenceDigestContext\n(snake/camel·macro·rental 양방향 복구)"]
    DB_MACRO --> PUB["public-data-stories.ts\n(R-ONE/ECOS KOGL-1 오리지널 — LIVE)"]
    PUB --> LOADER
    DB_W --> LOADER
    DB_M --> LOADER
    LOADER --> FW["publish-rights-gate.ts\nFail-Closed 방화벽 + Fact-Atom 강제\n+ 10어절 직복제 422 게이트"]
  end

  subgraph S3["Stage 3: 프로덕션 생성 경로 & 통합 뉴스룸 엔진"]
    FW --> P1["1) Studio Interactive\nai-news-cluster (중복제외+68점+직복제차단)\n+ ai-draft (cadence 격리+롤업소비)\n+ ai-comment (SSOT 9풀옵션)"]
    FW --> P2["2) Cron / Manual Editions\nweekly-generator.ts (전주기 분기·Fail-Closed)"]
    FW --> P3["3) Legacy Daily [brokerId]\n(UnifiedPublishGate 422 배선 완료)"]
    FW -. "Phase 2A Canary Cutover" .-> ENGINE["newsroom-engine.ts (구현 완료)\n일반화 v7 Holistic Desk + L0 14규칙\n+ 1회 Pinpoint 교정"]
    DB_TX --> MS["GET /api/broker/magazine/monthly-stats\n(5권역 제한·500행 fallback 잔존)"]
  end

  subgraph S4["Stage 4: 지면 렌더링 · 발송 · 컴플라이언스 · 분석"]
    P1 --> DB_ED["magazine_editions / magazine_issues\n(양쪽 스타일메모리 갱신)"]
    P2 --> DB_ED
    P3 --> DB_ED
    MS --> DB_ED
    DB_ED --> R1["1) Editor Preview (21px)\nregNo·주소·audienceRole·toneAck·reb_core3 완료"]
    DB_ED --> R2["2) Public Web Viewer (21px 통일)\naudienceRole·KoreanSafeText 보강"]
    DB_ED --> R3["3) Email HTML (Resend)\nseries·대시보드·taxClinic·consentDate 완전 수화\n(500ms 순차발송 병목 잔존)"]
    DB_ED --> R4["4) Kakao / OG PNG\n&edition=ID 충돌 해결 (다크·무차트 잔존)"]
    R3 --> GATE["sendGate P0 3종 복구\nCADENCE_DOWNGRADED · ALREADY_SENT_TODAY · 비동기 개인화"]
    R3 --> W1["Resend Webhook (broker_user_id 보강)\n클릭만 v2_email_* -> 분석/온도 자동 연동"]
  end
```

---

## 2. Stage 1 정밀 감사 — 수집(Ingestion), 저장, 롤업 및 실DB 공급량

### 2.1 Vercel Cron 스케줄 및 운영 실태 (`vercel.json` — Post-`c9391c31`)

| 엔드포인트 | Cron (UTC) | 실제 실행 (KST) | `maxDuration` | 멱등성 키 (`magazine_cron_runs`) | 감사 상태 (`c9391c31` 반영 후) |
| :--- | :--- | :--- | :---: | :--- | :--- |
| `/api/cron/news-ingest` | `30 21,3,9 * * *` | 매일 06:30, 12:30, 18:30 | 180s | `news-ingest:{YYYY-MM-DDTHH}` | 정상 (BigKinds `pubDate`/`provider`·Google `.go.kr` 가드 반영) |
| `/api/cron/morning-briefing` | `0 23 * * *` | 매일 08:00 | 300s | `morning-briefing:{YYYY-MM-DD}` | **[잔여]** 06:30 `news-ingest`·04:00 `molit-tx-sync`와 수집 중복; 일간 뉴스레터 자동 생성 미수행 |
| `/api/cron/molit-tx-sync` | `0 19 * * *` | 매일 04:00 | 300s | `molit-tx-sync:{YYYY-MM-DD}` | 26개 시군구(서울 25구+분당 `41135`) × 3개월 롤링 (15.7초) |
| `/api/cron/macro-stats-sync` | `0 20 * * 2` | 매주 수 05:00 | 120s | `macro-stats-sync:{YYYY-MM-DD}` | **[개선]** R-ONE 최근 6분기 다분기 조회(`fetchTableMultiQuarter`) + SEMAS 에러 로깅 추가 (**[잔여]** 실DB SEMAS 0행 원인 검증 필요) |
| `/api/cron/weekly-digest-rollup` | `0 13 * * 0` | 매주 일 22:00 | 120s | `weekly-digest-rollup:{isoWeek}` | **[개선]** `published_at` 창·PR/KOGL4 제외·`coverage_count` 보존 적용 |
| `/api/cron/weekly-magazine` | `0 1 * * 1` | 매주 월 10:00 | 300s | `magazine_editions` 존재 확인 | **[잔여]** 동시성 3·270초 컷(50~80명 상한, 커서 없음); 단, `weekly-generator`에 Fail-Closed·롤업 소비 적용 완료 |
| `/api/cron/monthly-snapshot-rollup` | **`0 0 1,15,28 * *`** | **매월 1, 15, 28일 09:00** | 120s | `monthly-snapshot-rollup:{ym}:{date}` | **✅ 교정 완료** (`30 20 1,15,28` → `0 0 1,15,28`, `rental_series` R-ONE 적재 추가) |
| `/api/cron/magazine-dispatch-worker` | `*/5 * * * *` | 5분 간격 | 60s | `SKIP LOCKED` RPC | **[개선]** 컴플라이언스 3종+비동기 `personalizedInsert` 복구 (**[잔여]** 500ms 순차발송 ~80~90통/틱) |
| `/api/cron/consent-reconfirm-2yr` | `20 1 * * *` | 매일 10:20 | 60s | 일별 슬롯 | 23개월 경과자 재확인 통지 (`loadSentTodaySubscriberIds`에서 법정 통지는 일반 뉴스레터 1일 차단 대상에서 제외 처리) |

- **[잔여] TTL/보존 정책 누락**: `/api/cron/retention-purge`와 `/api/cron/data-hygiene`는 아직 `external_news`, `external_transactions`, `weekly_market_digests`, `monthly_market_snapshots`, `collector_health_logs`의 노후 행을 정리하지 않는다.

### 2.2 수집 원천 12종 인벤토리 (`market-crawlers.ts`, `news-channels.ts`, `molit-tx-etl.ts`, `macro-stats-sync.ts`)
1. **직접 언론사 RSS (`MULTI_CHANNEL_RSS_FEEDS`, 13개)**: `real_estate` 5, `economy_finance` 5, `culture_lifestyle` 3, **`tax_wealth` 0, `commercial_trend` 0**.
2. **공공 공식 RSS (`OFFICIAL_PUBLIC_RSS_FEEDS`, 5개)**: **전부 서울시(`news.seoul.go.kr`) 전용**. 국토부·한국은행·국세청·기재부·금융위·한국부동산원 등 **중앙부처 KOGL-1 RSS 0개** (핵심 공급 한계).
3. **Google News KR RSS (21개 쿼리, `when:21d`)**: `c9391c31`에서 비-`.go.kr` URL에 공공 라벨이 붙어 `gov_notice_fact`로 오승격되던 버그 봉쇄 완료 (`market-crawlers.ts`). 단, 각 채널 3번째 프리셋 쿼리는 여전히 미사용.
4. **Naver News API (`NAVER_CRE_NEWS_KEYWORDS`, 32개 순차 쿼리)**: `real_estate` 17(53.1%) 편중, `culture_lifestyle` 1개.
5. **글로벌/국내 CRE 리서치 (`ingestGlobalReports`, 6개 기관)**: `external_reports` 적재. `c9391c31`에서 `external-news-loader.ts` 병합 시 `licenseKind`/`factAtoms` 명시 부여 완료.
6. **BigKinds API (선택)**: `c9391c31`에서 `published_at` → `pubDate` 및 `provider` → `feedSource` 매핑 복구 완료.
7. **Naver Cafe / YouTube / 경매 / 임대시세 크롤러 (`morning-briefing` 전용)**: `youtube_trends` 미사용, `computeRentalMarketRates` `"2026"` 하드코딩 및 3권역 한정 잔존.
8. **국토교통부 실거래가 (`RTMSDataSvcNrgTrade`, `molit-tx-etl.ts`)**: 26개 시군구, 집합·해제·지분 0% 누수, `PROVISIONAL_LAG_DAYS = 35일`.
9. **한국은행 ECOS (`macro-stats-sync.ts`)**: 7개 시리즈 정상 적재 + `c9391c31`에서 `public-data-stories.ts`를 통해 프로덕션 뉴스 풀로 직공급 개통.
10. **한국부동산원 R-ONE (`macro-stats-sync.ts`)**: `c9391c31`에서 `fetchTableMultiQuarter`(최근 6분기 `WRTTIME_IDTFR_ID` 조회 + 최신 페이지 폴백) 구현 및 `monthly_market_snapshots.rental_series` 적재 연결 완료(다음 수요일/스냅샷 크론부터 다분기 QoQ/YoY 실데이터 축적).
11. **소상공인진흥공단 SEMAS (`macro-stats-sync.ts`)**: `c9391c31`에서 HTTP/API 에러 문자열을 `result.errors`에 기록하도록 개선했으나 실DB 0행의 근본 원인(환경변수 키·엔드포인트 응답 스키마)은 운영 DB/키 확인 필요.
12. **구형 공공 API (`gov-premium-apis.ts`)**: `commercial_district` `D001~D003` 한정 및 `construction_permits` 강남구(`11680`) 폴백 오염 잔존.

### 2.3 실 Supabase 프로덕션 DB 공급량 실측 텔레메트리 (`2026-12-14` 기준)

| 테이블 | 실측 행 수 | 세부 분포 및 공급 진단 (보완 이후 소비 상태 포함) |
| :--- | :---: | :--- |
| **`external_news`** | **391건** (클러스터 378 · 절단제목 0 · 고완성도≥70 183건) | **채널 편중**: `real_estate` 224(57.3%) · `economy_finance` 95(24.3%) · `commercial_trend` 34(8.7%) · `tax_wealth` 22(5.6%) · `culture_lifestyle` 11(2.8%) · `null` 5(1.3%)<br>**저작권 티어**: `media_meta` **370건(94.6%)** · `official_kogl1` **13건(3.3%)** · `research_house` **8건(2.0%)**<br>**신선도**: 24h 52 · 48h 64 · 7d 121 · 30d 268 · **30일 초과 노후 123건(31.5%)**<br>**권역 편중**: `all` 266(68.0%) · `gbd` 56 · `mapo_yongsan` 32 · `cbd` 32 · `seongsu` 28 · `seoul_other` 16 · **`songpa_gangdong` 14 · `ybd` 8 · `bundang_pangyo` 6**<br>**출처 미식별**: `네이버뉴스`(122)+`경제·업계 보도`(79) = **201건(51.4%)** |
| **`market_macro_series`** | **213건** | `bok_ecos` 96건 · `reb_rone` 117건(코드상 6분기 확장 완료, 다음 크론 실행 시 다분기 적재) · `semas` 0건 → **`c9391c31`부터 `public-data-stories` & `rental_series`로 프로덕션 실소비 개통** |
| **`external_transactions`** (6M) | **866건** (통건물 100%) | **월별 저표본(<3건)**: 성동 `26-10`(1건)·송파 `26-10/11`(각 1건)·용산 `26-11`(1건)·광진 `26-07`(1건)/`26-11`(2건)<br>**14일 주간 롤업(`W50-2026`)**: 서울 10건, `mapo_yongsan`/`ybd`/`songpa_gangdong`/`bundang_pangyo` 각 **0건** (30일 신고시차 구조적 제약) |
| **`weekly_market_digests`** | **16건** | **`c9391c31`에서 소비 개통**: `ai-news-cluster`·`ai-draft`·`weekly-generator`가 `top_events`, `research_highlights`, `auction_summary`, `multiSourceClusterIds` 소비 |
| **`monthly_market_snapshots`** | **7건** | **`c9391c31`에서 Dead-End 해소**: `tx_count`/`txCount` 양방향 파서 + `macro_series` + `rental_series` + `top_events` 실소비 개통 |
| **`collector_health_logs`** | **7건** | **[잔여] 100% Write-Only** (관리자 대시보드·Slack/이메일 알람 소비자 미연결) |

### 2.4 [잔여] 권역 분류체계 불일치(5종 충돌)
코드베이스에 여전히 **5개의 상이한 권역 키 체계**가 공존하며 Phase 2 단일 SSOT 통합이 필요하다:
1. `collector-regions.ts` (8키): `gbd(강남+서초)`, `seongsu(성동+광진)`, `mapo_yongsan(마포+용산)`, `cbd(종로+중구)`, `ybd(영등포)`, `songpa_gangdong(송파+강동)`, `bundang_pangyo(분당)`, `seoul_other(14구)`
2. `broker-preferences.ts` (8키): **용산을 `cbd("종로·중구·용산")`에 편입**, `mapo` 단독 분리, `west_gyeonggi` 추가(수집기 미지원)
3. `monthly-stats-charts.ts` (**5키 전용**): `gbd`, `seongsu`(광진 제외), `ybd`, `mapo_yongsan`, `cbd` → **송파·강동·분당/판교 선택 시 `gbd`로 강제 치환됨**
4. `pulse-generator.ts` (8 구형 키) / 5. `gov-premium-apis.ts` (3키 하드코딩)

### 2.5 저작권 방화벽(`licenseKind` · `fact_atoms` · Verbatim Gate) 감사 상태
- **✅ 프로덕션 생성/발행 경로 봉쇄 완료 (`c9391c31`)**:
  - `publish-rights-gate.ts:169` `filterPoolForExternalLlmInput`: `licenseKind` 부재(`null`) 시 자동 분류(`classifyNewsLicenseKind`) 후 비공공 기사는 `publisher_link_only`로 **Fail-Closed 강등**, 원문 `summary`/`body`/`content`/`excerpt` 삭제 및 `factMemo`만 전달(`llmFactOnly: true`).
  - `publish-rights-gate.ts:358,395` `evaluateUnifiedPublishGate`: `rawSourceExcerpt` 및 `input.sourceExcerpts` 대비 **10어절 이상 연속 원문 복제(`findVerbatimCopyOverlap`) 검출 시 HTTP 422 하드블록**.
  - `ai-news-cluster/route.ts:179,259,273` & `weekly-generator.ts:1086,1124`: Zod 메타 보존 + `ensureFactAtomsOnPool` + Fail-Closed + 출력/폴백 직복제 시 `buildSafeFactAtomFallbackBrief` 치환.
  - `news-channels/route.ts`: 실시간 수집 기사에 `licenseKind`/`factAtoms`/`sourceTier`/`eventClusterId`/`regions`/`completenessScore` 부여 및 DB 영속화(42703 폴백 포함).
- **🟡 잔여 과제 (Phase 2)**:
  - 수집 크롤러(`crawlCreNews` 내부 `scoreNewsChunk`)가 언론사 스니펫을 `luna` LLM에 평가용으로 전달하는 단계는 규칙/제목 기반 1차 스코어링으로 축소 권장.
  - 근본적으로 94.6% 언론사 스니펫 의존도를 낮추기 위한 중앙부처 KOGL-1 직수집과 다중 출처 `EventDossier` 합성이 필요.

---

## 3. Stage 2 & 3 정밀 감사 — 선별 · AI 생성 · 검증 (Production vs v7 Parity)

### 3.1 LLM 모델 라우팅 및 추론 토큰 예산 (`src/ai/`)
- **모델 티어 (`src/ai/model-selector.ts`)**: `sol` → `gpt-5.6-sol`, `terra` → `gpt-6.1-terra`, `luna` → `gpt-5.6-luna`.
- **`c9391c31` 개선 (`src/ai/providers/openai.ts:29-61`)**:
  - `requestedTokens <= 600` 소형 호출(제목 교정·짧은 수리 등)의 추론 예산을 기존 일괄 `3,072`에서 **`[1024..2048]`(재시도 `[2048..4096]`)**로 하향 조정.
  - **[잔여 구조 제약]**: 3개 모델 모두 Reasoning 모델(`isReasoningModel = true`)로 판별되어 `temperature` 파라미터가 모델 API 사양상 제외됨. 비추론 경량 모델 하이브리드 라우팅과 Studio 다중 호출(5~18회)의 1~2회 통합은 Phase 2 과제.

### 3.2 프로덕션 생성 경로 전수표 (Post-`c9391c31`)

| 생성 경로 | 트리거 / 파일 | `c9391c31` 적용 내용 | 잔여 한계 |
| :--- | :--- | :--- | :--- |
| **1. Broker Studio (인터랙티브 2단계)** | `ai-news-cluster` + `ai-draft` + `ai-comment` (`src/app/api/broker/studio/*`) | - `ai-news-cluster`: 최근 3호 `eventClusterId` 제외 + 68점 편집장 컷 + Fail-Closed + 10어절 직복제 차단 + Fact-Atom 안전 폴백<br>- `ai-draft`: `cadence==="monthly"` 차트 격리 + `loadCadenceDigestContext` + 공공데이터 포함 층화 풀 + `isLowSampleMonthlyTx`<br>- `ai-comment`: `finalizeNewsletterDealCommentSSOT` **9개 풀옵션** 완비 | Studio UI가 2단계(이슈 선별→표지/브리핑 생성)로 분리돼 TF8(108KB)+Self-Critic 다중 호출 구조 잔존; `runUnifiedNewsroomEdition` 카나리 전환 필요 |
| **2. Cron 주간 / 수동 Editions** | `GET /api/cron/weekly-magazine`, `POST /api/magazine/editions` → `weekly-generator.ts` (`generateCadenceMagazine`) | - `daily`/`weekly`/`monthly`/`special` **전 주기 분기**(`content.kind`, 주기명, `edition_type`)<br>- `loadCadenceDigestContextFromDb` 소비 + `ensureFactAtomsOnPool` + Fail-Closed + `buildSafeFactAtomFallbackBrief` | 여전히 10건 기반 구형 프롬프트 + 이슈 카드 LLM 리라이팅 미수행; Phase 2A에서 `runUnifiedNewsroomEdition`으로 전면 교체 예정 |
| **3. 수동 일간 (레거시)** | `POST /api/magazine/[brokerId]` | - **`evaluateUnifiedPublishGate` (422 하드블록) + `projectPublicEditionContent`** 배선 완료 | 구형 인라인 프롬프트 잔존 (Phase 2A 통합 폐기 대상) |
| **4. 간편 / 긴급 호외** | `simple-edition-generator.ts`, `special-edition-generator.ts` | - 기존 QG + UnifiedPublishGate 유지 | 공통 엔진 합류 대상 |
| **5. [신설] 단일 통합 뉴스룸 엔진** | `src/domain/magazine/newsroom-engine.ts` (`runUnifiedNewsroomEdition`) | - 일반화 v7 Holistic Desk(`magazine-newsroom-v7.ts`, 홀드아웃 고유 수치 0건) + 68점 컷 + Fail-Closed + `lintNewsletterRecordV2`(L0 14규칙) + 최대 1회 Pinpoint 교정 + 10어절 직복제 방어 **프로덕션 도메인 서비스로 구축 완료** | Feature-Flag 카나리(`MAGAZINE_UNIFIED_NEWSROOM_ENABLED`)를 통해 `weekly-generator`·`ai-draft`·일간/월간 크론으로 단계적 트래픽 전환 예정 |

### 3.3 v5/v6/v7 핵심 혁신 → 프로덕션 반영 패리티 매트릭스 (Post-`c9391c31`)

| v5/v6/v7 핵심 모듈 | `99cd62d4` (전) | `c9391c31` (후) | 코드 근거 (검증 완료) |
| :--- | :---: | :---: | :--- |
| `public-data-stories.ts` (R-ONE·ECOS KOGL-1 카드) | ❌ QA 전용 | **✅ LIVE 프로덕션** | `external-news-loader.ts:383` (`includePublicDataStories !== false` 기본 활성) |
| `findVerbatimCopyOverlap` (저작권 10어절 복제 차단) | ❌ QA 전용 | **✅ LIVE 프로덕션** | `publish-rights-gate.ts:358,395` (422 하드블록) + `ai-news-cluster/route.ts:273` + `newsroom-engine.ts:510` |
| `excludeEventClusterIds` (교차 호 중복 제거) | ❌ QA 전용 | **✅ LIVE 프로덕션** | `newsroom-engine.ts:107` `loadBrokerRecentEventClusterIds` → `ai-news-cluster/route.ts:170` |
| `filterPoolForExternalLlmInput` (Fail-Closed 방화벽) | ❌ Fail-Open | **✅ LIVE Fail-Closed** | `publish-rights-gate.ts:169` + `ai-news-cluster` + `weekly-generator` + `newsroom-engine` |
| `finalizeNewsletterDealCommentSSOT` (매물 브릿지) | ⚠️ 5옵션 누락 | **✅ LIVE 9개 풀옵션** | `ai-comment-schema.ts` + `ai-comment/route.ts` 전 옵션 배선 완료 |
| `loadCadenceDigestContext` (주간/월간 롤업 소비) | ❌ 월간 100% 고장 | **✅ LIVE 양방향 복구** | `external-news-loader.ts:549-650` (`tx_count`/`txCount` + `macro_series` + `rental_series` + `weekly_market_digests` 확장) → `ai-news-cluster`/`ai-draft`/`weekly-generator` |
| `magazine-newsroom-v7.ts` (일반화 Holistic Desk) | ❌ QA 전용·과적합 | **🟡 모듈 이관·일반화 완료** | 홀드아웃 수치 하드코딩 제거 완료, `newsroom-engine.ts:285`에 통합 완료 (실트래픽 카나리 전환은 Phase 2A) |
| `live-pipeline-v2-linter.ts` (L0 14종 P0 게이트) | ❌ QA 전용 | **🟡 `newsroom-engine` 통합** | `newsroom-engine.ts:429`에 상시 배선 완료 (기존 Studio TF8/크론 카나리 전환 시 자동 전면 적용) |

### 3.4 [잔여] 편집·합성 구조 한계
- **단건 1:1 리라이팅 한계**: `issue-clustering.ts`가 동일 사건 복수 기사를 묶어도 현재는 대표 1개 기사의 요약/Fact-Atom 중심이라, 다중 언론·리포트·공공데이터를 교차 종합하는 `EventDossier` 합성이 아직 구현되지 않았다.
- **`culture_lifestyle` 68점 게이트 아사**: 전체 기사 2.8%에 불과한 `culture_lifestyle` 채널에 부동산 수익성 중심 `moneyImpact` 68점 컷을 동일 적용해 주간호 5채널 풀세트 구성이 자주 4채널로 축소된다.
- **SQL RPC 정렬 밀어내기**: `get_stratified_news_pool`의 외부 정렬이 지역 매칭 `real_estate`를 우선해 전국 단위 `economy_finance`/`tax_wealth` 쿼터를 압박한다.

---

## 4. Stage 4 정밀 감사 — 지면 렌더링 · 에디터 UX · 발송 · 컴플라이언스 · 분석

### 4.1 4대 출력 지면 정합성 매트릭스 (Post-`c9391c31`)

| 항목 | ① 에디터 미리보기 (`NewsletterPreviewCard`) | ② 고객 공개 웹 뷰어 (`/magazine/[brokerId]/[date]`) | ③ 발송 이메일 HTML (`email-template.tsx` + `send-batch.ts`) | ④ 카카오 / OG 공유 이미지 (`og-image-render.tsx`) |
| :--- | :--- | :--- | :--- | :--- |
| **테마·레이아웃** | 라이트 페이퍼 (`#F5F5F7`/`#FFFFFF`) | 라이트 페이퍼 (`max-w 720px`) | 600px 테이블 기반 라이트 | 다크 슬레이트 Satori PNG (`og`/`story`/`card`) |
| **시니어 큰글씨** | **21px** (`data-font-scale="xlarge"`) | **✅ 21px 통일** (`globals.css` 교정 완료) | **[잔여] 미지원** (고정 12~23px) | 미지원 |
| **타이포/줄바꿈** | `KoreanSafeText` 전 구간 적용 | **✅ 보강**: 커버 `h1` `[text-wrap:balance]`, 매물 `investmentPoint` `KoreanSafeText` + `line-clamp-2` | **[잔여]** `KoreanSafeText` 동등 인라인 `nowrap` 미적용 | `latinSafe` 처리 |
| **월간 차트 2선** | 2선 상시 펼침 · **✅ `reb_core3` 프리셋 복구** · 일간/주간 오염 차단 | **✅ `audienceRole` 전달 완료** (`MonthlyGlassStatCard`) | **✅ P0 복구**: `series` 표 · `readingGuide` 완전 수화 (`send-batch.ts:271,574`) (**[잔여]** 정적 차트 PNG 미임베드) | **[잔여]** 차트 0건 |
| **월간 대시보드** | **[잔여] 미렌더** (에디터 내 편집/미리보기 불가) | 자동 생성·노출 | **✅ P0 복구**: `monthlyDashboard.checklistRows` 수화 및 렌더 개통 | 미렌더 |
| **뉴스·매물·세무** | **✅ `audienceRole`·`toneAck` 배선 완료** | **✅ `audienceRole` `NewsSection` 전달 완료** | **✅ P0 복구**: `topNews[].publishedAtYmd`, `taxClinic`, `issueSerialNumber`, `showMarketTempBadge` 수화 | **✅ P1 복구**: `buildOgImageUrl` & `[date]/image` **`&edition=<id>`** 지원(복수호 충돌 해결) |
| **법정 표기** | **✅ `brokerRegNumber`·`brokerOfficeAddress` 전달 완료** (`NewsletterPreviewSlot`) | 법정 푸터 완비 | **✅ P0 복구**: `(광고)` · RFC 8058 · **KISA `consentDate` 전달** (`send-batch.ts:861`) | — |

### 4.2 발송 큐 · 컴플라이언스 · Resend 웹훅 분석 (Post-`c9391c31`)
- **✅ 컴플라이언스 P0 3종 전면 복구 (`c9391c31`)**:
  1. **`CADENCE_DOWNGRADED`("월 1회만 받기")**: `extractPreferredCadenceFromProfile()`(`send-batch.ts:76`)로 `interest_profile.preferredCadence`를 읽어 `sendGate()`에 실제 `cadence`와 함께 주입(`send-batch.ts:1048`, `distribute-queue.ts:787`). Postgres `magazine_dispatch_logs.kind IN ('weekly', 'flash')` CHECK 제약은 안전하게 보존.
  2. **`ALREADY_SENT_TODAY`(KST 1일 1회 상한)**: `loadSentTodaySubscriberIds()`(`send-batch.ts:89`)가 `[KST 00:00, 익일 00:00)` 범위로 기발송 구독자를 배치 조회(단, 2년 법정 재확인 `reconfirm:` 및 `edition_id IS NULL`, 동일 `editionId` 멀티채널 발송은 제외)해 `sent_today_kst`를 동기·비동기 양쪽에 주입.
  3. **KISA `consentDate`**: `send-batch.ts:861`에서 `t.sub.marketing_consent_at`을 템플릿에 전달.
- **✅ 비동기 워커 개인화 복구 (`distribute-queue.ts:856-905`)**: 50명 초과·예약 발송 시에도 `segmentInsertsBySubId`(`personalizedInsert`)를 생성·주입해 동기 경로와 100% 동등화.
- **✅ Resend 웹훅 트래킹 & 분석 복구 (`webhooks/resend/route.ts`, `analytics/route.ts`)**:
  - `webhooks/resend/route.ts:483,490,652`에서 `broker_user_id`를 함께 조회해 slug 행 매칭 실패를 영구 해소.
  - `webhooks/resend/route.ts:542`: **실제 사람 클릭(`email.clicked`)만 `visitor_id = "v2_email_<subPrefix>"`**로 기록하고 Apple MPP 가능성이 있는 `email.opened`는 기존 `email_<subPrefix>`로 격리 유지 → 기존 `analytics/route.ts`와 `subscriber-temperature.ts`의 `.like('visitor_id', 'v2_%')` 계약을 깨뜨리지 않으면서 실제 이메일 클릭을 대시보드와 리드 온도 점수에 100% 반영.
  - `analytics/route.ts`: `DISPATCH_COLS_EXT`에 `delivered_at, clicked_at, click_count`를 추가해 `deliveryReceipts`에 `deliveredAt`, `clickedAt`, `clickCount` 노출.
- **🟡 잔여 과제 (Phase 3)**:
  - **발송 처리량 병목**: `distribute-queue.ts`가 여전히 500ms 순차 발송(~80~90통/5분, 시간당 ~1,000통) → **Resend Batch API (`/emails/batch`, 100통/요청)** 전환 필요.
  - **원장 주기 세분화**: `magazine_dispatch_logs.kind` Postgres CHECK 제약(`'weekly'|'flash'`)을 추후 마이그레이션으로 `'daily'|'weekly'|'monthly'|'special'` 확장 검토.
  - **에디터 잔여 카피**: `confirm`/`unsubscribe` 라우트와 일부 패널의 `"주간 매거진"` 고정 문구 주기 동적화, 미리보기↔웹뷰어 단일 컴포넌트 통합(`monthlyDashboard` 미리보기 포함).

---

## 5. 검증 현황 & 외부 LLM 집중 자문 질문 (Phase 2/3 Frontier)

### 5.1 `c9391c31` 자동화 검증 결과 & QA 하네스 현황
- **정적 타입 검증**: `npx tsc --noEmit` — **0 errors (exit 0)**.
- **단위·통합 회귀 테스트**: 5대 트랙 신규 회귀 스위트(`newsletter-audit-5tracks-remediation.test.ts` 12케이스) 포함 핵심 영향 범위 **17개 스위트 / 246/246 테스트 100% PASS** (`editions-authz`, `intent-analytics-authz`, `temperature-parity`, `send-distribute`, `send-gate`, `qr-share-urls`, `broker-magazine-route`, `og-image-data`, `og-image-part3`, `ai-comment`, `weekly-generator`, `wave73b-consent-webhook-routes`, `repokit-acceptance-t01-t18`, `live-pipeline-v2-l0-linter`, `collector-cadence-overhaul`, `newsletter-statutory-queue`).
- **Rule 71 격리 프로덕션 빌드**: `scripts/release/worktree-build.ps1 -Ref HEAD` — `next build` (Next.js 16.2.6 Turbopack) **컴파일 및 프로덕션 빌드 PASS (`BUILD_EXIT=0`)**.
- **QA 3대 프론티어 위원회 기준선**: L0 14종 게이트(`live-pipeline-v2-linter.ts`) P0=0 · L2 390px/21px DOM 감사 14/14 P0/P1=0 · 3대 LLM 위원회 `v7 R3` 3.95/5.00(79점, `NL-GEN2-D2` 4.50/90점).

### 5.2 외부 LLM 리뷰어에게 요청하는 핵심 자문 질문 (Phase 2/3 설계용)
> *(1차 감사의 P0 결함 5대 트랙은 `c9391c31`로 모두 해소되었으므로, 아래 4개 차세대 구조 의사결정에 집중 자문을 요청한다.)*

1. **Interactive Studio(2단계 UX) ↔ Single Holistic Engine(`runUnifiedNewsroomEdition`) 카나리 전환 설계**: 중개사가 에디터에서 이슈를 수동 교체·삭제할 수 있는 자유도를 유지하면서도, 기존 TF8(108KB)+Self-Critic(5~18회 호출)을 `newsroom-engine.ts`의 1~2회 호출 구조로 안전하게 통합하는 최적의 API/UX 패턴은 무엇인가?
2. **94.6% 언론사 스니펫 환경에서의 다중 출처 `EventDossier` 합성 & KOGL-1 30% 확대 전략**: Fail-Closed 방화벽과 10어절 직복제 422 게이트가 가동 중인 상태에서, 단건 Fact-Atom 요약을 넘어 복수 매체·리포트·공공 통계를 교차 종합하는 `EventDossier` 스키마와 중앙부처 1차 피드 확보 전략은?
3. **한국 CRE 물리 제약(30일 실거래 신고시차 · 월 `<3건` 저표본 · 분기 R-ONE) 하의 주기별 킬러 포맷**: 일간(48h 속보)·주간(7일 테마 흐름)·월간(6M 시계열+QoQ 결산)이 서로 중복되지 않고 100~400억 자산가·건물주의 오픈·회신을 극대화하는 콘텐츠/데이터 설계는?
4. **대규모 B2B2C 발송·이메일 시각화 아키텍처**: Resend Batch API(100통/배치) + 커서 기반 자동 생성 크론 + 이메일 정적 차트 PNG(HTML 표 폴백 병행) + 시니어 21px 이메일 모드를 최소 운영 복잡도로 구축하는 권장 아키텍처는?

---

## 6. 핵심 모듈 레퍼런스 인덱스 (Post-`c9391c31`)

| 레이어 | 핵심 파일 경로 | 책임 범위 |
| :--- | :--- | :--- |
| **수집·롤업 크론** | `src/app/api/cron/{news-ingest,molit-tx-sync,macro-stats-sync,weekly-digest-rollup,monthly-snapshot-rollup,morning-briefing,weekly-magazine}/route.ts`, `vercel.json` | 외부 수집, 실거래/거시(R-ONE 6Q) 동기화, 주간/월간(`0 0 1,15,28`) 롤업, 주간 자동생성 |
| **외부 수집·ETL** | `src/domain/external/{market-crawlers,naver-search,molit-tx-etl,macro-stats-sync,cadence-rollup,fact-card-extractor,collector-regions,gov-premium-apis}.ts` | RSS/Naver/Google(.go.kr 가드)/BigKinds/MOLIT/ECOS/R-ONE 6Q/SEMAS 수집·롤업·권역 매핑 |
| **선별·저작권·공공카드** | `src/domain/magazine/{external-news-loader,news-channels,issue-clustering,newsworthiness-gate,fact-atoms,publish-rights-gate,public-data-stories,broker-preferences}.ts` | 층화 로더+공공 오리지널 카드(`LIVE`), 롤업 양방향 소비, 68점 게이트, Fail-Closed 방화벽 & 10어절 422 게이트 |
| **통합 뉴스룸·AI·검증** | **`src/domain/magazine/newsroom-engine.ts`**, `src/ai/prompts/{magazine-newsroom-v7,magazine-taskflow}.ts`, `src/ai/providers/openai.ts`, `src/domain/magazine/{edition-pipeline-v3,weekly-generator,simple-edition-generator,special-edition-generator,deal-bridge-composer}.ts`, `src/lib/qa/live-pipeline-v2-linter.ts` | 단일 통합 엔진(`runUnifiedNewsroomEdition`), 일반화 v7 프롬프트, 소형 추론 토큰 캡, 전주기 `weekly-generator`, DealBridge 9옵션 SSOT, L0 14종 린터 |
| **스튜디오·발행 API** | `src/app/api/broker/studio/{ai-news-cluster,ai-draft,ai-comment}/route.ts`, `src/app/api/broker/magazine/{news-channels,monthly-stats,distribute}/route.ts`, `src/app/api/magazine/{issues,editions,editions/[id]/publish,[brokerId]}/route.ts` | 에디터 인터랙티브 생성(중복 배제·주기 격리·직복제 차단), 월간 차트 수화, 발행/스타일 메모리/게이트 진입점 |
| **렌더링·이메일·OG** | `src/app/(broker)/broker/magazine-editor/**`, `src/app/(magazine)/magazine/[brokerId]/[date]/**`, `src/components/magazine/{AxiosGlassIssueCard,MonthlyGlassStatCard,viewer-sections}.tsx`, `src/components/common/KoreanSafeText.tsx`, `src/domain/magazine/email-template.tsx`, `src/lib/magazine/{share-urls,og-image-render}.tsx` | 4대 지면(미리보기·웹뷰어 21px 통일·완전 수화 이메일·`&edition=` OG), `reb_core3`, `audienceRole`/`toneAck` |
| **발송·컴플라이언스·분석** | `src/domain/magazine/{send-batch,distribute-queue,send-gate,consent-service,send-providers}.ts`, `src/app/api/webhooks/resend/route.ts`, `src/app/api/broker/magazine/analytics/route.ts` | `SKIP LOCKED` 큐 + 비동기 개인화, `CADENCE_DOWNGRADED`/`ALREADY_SENT_TODAY`/`consentDate` 복구, Resend `broker_user_id` & `v2_email_*` 클릭 분석 |
| **회귀 검증 테스트** | **`src/tests/unit/magazine/newsletter-audit-5tracks-remediation.test.ts`** 외 16개 코어 스위트 | 5대 보완 트랙(Fail-Closed·10어절 422·`reb_core3`·월간 이메일 수화·컴플라이언스 3종·`v2_email_*` 클릭) 246/246 자동 회귀 검증 |
