# CRE DealCard 일간·주간·월간 뉴스레터 한계점 MECE 분석 및 근본 개선 방안 (Post-Remediation)

> **문서 성격**: [01_NEWSLETTER_PIPELINE_AUDIT_FOR_EXTERNAL_LLM.md](./01_NEWSLETTER_PIPELINE_AUDIT_FOR_EXTERNAL_LLM.md)의 **5대 보완 트랙 구현 이후(`c9391c31`)** 코드·실DB 정밀 감사 결과를 바탕으로, **일간(Daily)·주간(Weekly)·월간(Monthly)** 뉴스레터 생성·렌더링·발송의 **해소된 항목과 잔여 한계점**을 **MECE(상호 배타적·전체 포괄적)**하게 재분해하고, **Phase 2/3 차세대 개선 아이디어 및 실행 로드맵**을 정의한 설계 문서.
> - **기준 시점**: `2026-12-14` (`main` 커밋 `c9391c31` 기준 · 1차 감사 `99cd62d4` 대비 5대 P0/P1 보완 트랙 40개 파일 구현 및 246/246 회귀 검증 완료)
> - **Post-Remediation MECE 스코어카드**: 기존 적발된 20개 MECE 한계(`L-X1~5`, `L-D1~5`, `L-W1~5`, `L-M1~5`) 중 **✅ 완전 해소 7건 · 🟡 핵심 P0 해소/구조 과제 잔여 9건 · 🔴 미착수 구조/스케일 한계 4건** (법적 컴플라이언스·저작권 Fail-Open·월간 이메일 데이터 유실 P0 결함은 **0건**으로 해소 완료).

---

## 0. MECE 분석 프레임워크 (2차원 직교 분해)

중복 지적과 사각지대를 동시에 없애기 위해 모든 한계점과 해결 아이디어를 **수직 5개 파이프라인 축(Axis A~E)** × **수평 4개 주기 스코프(공통 X · 일간 D · 주간 W · 월간 M)**로 직교 분해한다.

| 수직 축 (Pipeline Layer) | 배타적 책임 경계 | 핵심 질문 |
| :--- | :--- | :--- |
| **Axis A. 데이터 공급 · 신선도 · 권역/채널** | 크론 수집, 공공 API, DB 스키마, 권역/채널 분류, 롤업 적재 | 일간·주간·월간에 맞는 원재료가 제때, 전 권역·5채널에 충분히 쌓이는가? |
| **Axis B. 저작권 방화벽 · 팩트 구조화 · 합성** | `licenseKind`, `fact_atoms`, 다중 출처 병합, 복제 차단, 공공 오리지널화 | 저작권 침해 0%를 지키면서 단건 요약이 아닌 종합 팩트를 공급하는가? |
| **Axis C. AI 편집 · 주기 차별화 · 품질 검증** | 프롬프트, 모델 라우팅, 주기별 포맷, L0/L1 검증, Pinpoint 교정 | 일간/주간/월간이 서로 복붙되지 않고 1~2회 호출로 A급 문체를 내는가? |
| **Axis D. 멀티서피스 지면 렌더링 · 에디터 UX** | 미리보기·웹뷰어·이메일 HTML·OG/카카오, 시니어 큰글씨, 차트/UX | 4개 지면이 동일한 데이터·품질·시인성으로 고객에게 도달하는가? |
| **Axis E. 발송 · 컴플라이언스 · 관측/피드백** | 발송 큐/배치, KISA/DOI/수신주기, 웹훅 분석, 크론/품질 모니터링 | 법적 위반 0%로 대규모 발송하고, 오픈·클릭·회신이 다음 호 품질로 환류되는가? |

---

## 1. 일간 / 주간 / 월간 뉴스레터 한계점 MECE 현행화 분해 (Post-`c9391c31`)

### 1.1 횡단(Cross-Cadence) 구조적 한계 (`L-X1 ~ L-X5`)

| ID | 축 | 상태 | 한계점 명칭 | `c9391c31` 보완 내역 | 잔여 한계 및 근본 원인 (Phase 2/3 대상) |
| :--- | :---: | :---: | :--- | :--- | :--- |
| **`L-X1`** | **A** | **🔴 잔여** | **5대 권역 분류체계 충돌 & 공공/뉴스 공급 불균형** | BigKinds `pubDate`/`provider` 복구, Google `.go.kr` 가드, `news-channels` 메타 영속화 | `collector-regions`(8키)·`broker-preferences`(용산=`cbd`)·`monthly-stats-charts`(5키, **송파/강동/분당→`gbd` 강제 치환**)·`pulse-generator`·`gov-premium-apis`(3키) 충돌 잔존. 실DB 뉴스 중 `ybd` 8건·`bundang_pangyo` 6건·`tax_wealth` 5.6%·`culture_lifestyle` 2.8% 편중, 30일 초과 노후 행 31.5%(TTL 부재). |
| **`L-X2`** | **B** | **🟡 부분 해소** | **저작권 방화벽(해소) vs 94.6% 언론사 스니펫 편중(잔여)** | **P0 봉쇄 완료**: Fail-Closed 전환(`publish-rights-gate.ts:169`), 10어절 직복제 422 게이트(`:358,395`), `ai-news-cluster` Zod 보존+안전 폴백, `weekly-generator` Fail-Closed 적용 | 실DB `external_news`의 **94.6%(370/391)**가 `publisher_link_only` 스니펫이며 51.4%(201건)는 원 언론사명 미식별(`네이버뉴스`/`경제·업계 보도`). 수집 단계 `scoreNewsChunk` LLM 스니펫 평가 축소 필요. |
| **`L-X3`** | **C** | **🟡 부분 해소** | **단일 Holistic 엔진 구축(해소) vs 카나리 전면 전환·추론모델 제약(잔여)** | `newsroom-engine.ts` 신설, `magazine-newsroom-v7.ts` 과적합 제거, `public-data-stories`·`excludeEventClusterIds`·DealBridge 9풀옵션 프로덕션 반영, `openai.ts` 소형 호출 예산 `[1024..2048]` 캡 | Studio 2단계(`ai-news-cluster`+`ai-draft`, TF8 108KB+Self-Critic)와 `weekly-generator`가 아직 `runUnifiedNewsroomEdition`으로 전면 스위치되지 않음(Phase 2A 카나리 대상). Reasoning 모델 `temperature` 미지원 제약 잔존. |
| **`L-X4`** | **D** | **🟡 부분 해소** | **4대 지면 핵심 패리티(해소) vs 컴포넌트 통합·시니어 이메일(잔여)** | 뷰어 **21px 통일**, `audienceRole`·`toneAck`·`brokerRegNumber`/`officeAddress`·`&edition=` OG·매물 `KoreanSafeText`+`line-clamp-2` 완료 | 에디터 미리보기(`NewsletterPreviewCard`)와 웹뷰어(`magazine-view`)가 별도 렌더러 유지(미리보기 내 `monthlyDashboard` 미노출). 이메일 `KoreanSafeText`·시니어 21px 모드 및 OG 다크/무차트 격차 잔존. |
| **`L-X5`** | **E** | **✅ 완료** *(관측 잔여)* | **컴플라이언스 3대 단절 & Resend 웹훅(해소) / 수집기 알람(잔여)** | **P0 3종+웹훅 완료**: `CADENCE_DOWNGRADED`, `ALREADY_SENT_TODAY`, KISA `consentDate`, `broker_user_id` 조회, `v2_email_*` 클릭→분석/온도 연동, `deliveredAt`/`clickedAt` 노출 | 법적·웹훅 단절 0건. 단, **`collector_health_logs`(7행)는 여전히 100% Write-Only**로 수집 장애/L0 드리프트 자동 경보가 미연결. |

---

### 1.2 일간(Daily) 뉴스레터 고유 한계 MECE (`L-D1 ~ L-D5`)

| ID | 축 | 상태 | 일간 고유 한계점 | `c9391c31` 보완 내역 | 잔여 한계 및 근본 원인 |
| :--- | :---: | :---: | :--- | :--- | :--- |
| **`L-D1`** | **A** | **🟡 부분 해소** | **35일 풀 누수(해소) vs 7일 신선도 창·중복 수집(잔여)** | 에디터 `useNewsletterCurationAndCharts`가 `?cadence=${cadence}` 명시 전달, `news-channels`가 `cadence` 기반 필터링 | 일간 신선도 상한이 여전히 **7일**(`news-channels.ts:31`)로 `48~72h` 속보 기준 미도달. `morning-briefing` 크론이 `news-ingest`/`molit-tx-sync`와 수집 중복 실행. |
| **`L-D2`** | **B** | **🔴 잔여** | **초단기 중앙부처 KOGL-1 1차 소스 0개** | `public-data-stories`가 프로덕션 풀에 자동 공급 개통(ECOS/R-ONE) | 중앙부처(국토부·한은·국세청·금융위·기재부) 공식 보도자료 RSS/API가 **0개**(서울시 5개 RSS만 존재) → 24~48h 일간 속보가 여전히 언론사 2차 보도에 의존. |
| **`L-D3`** | **C** | **🟡 부분 해소** | **월간차트 오염·중복·게이트(해소) vs 자동 일간 크론 부재(잔여)** | `ai-draft`·에디터 월간차트 `cadence==="monthly"` 격리, `loadBrokerRecentEventClusterIds` 교차 호 중복 배제, `[brokerId]` `UnifiedPublishGate` 422 배선, `weekly-generator` `daily` 분기 | `morning-briefing` 08:00 크론이 일간 초안(`needs_review`)을 자동 생성하지 않으며, 레거시 `[brokerId]`는 구형 프롬프트 잔존(`newsroom-engine` 통합 필요). |
| **`L-D4`** | **D** | **🟡 부분 해소** | **일간 전용 "60초 스캔" UX & 주간 카피 잔존** | 에디터/API/뷰어 주기 분기 및 `audienceRole` 일관화 완료 | 일간호(2~3건·30초 속독) 전용 초경량 카드 레이아웃이 주간호와 동일하며, `confirm`/`unsubscribe` 라우트와 일부 패널의 `"주간 매거진"`·`"이번 주 시황"` 고정 카피 잔존. |
| **`L-D5`** | **E** | **✅ 완료** | **일간 발송 피로도·수신하향·당일중복 가드** | `CADENCE_DOWNGRADED`("월 1회만 받기" 차단) + `ALREADY_SENT_TODAY`(KST 1일 1회 차단, 법정 `reconfirm:` 제외) 동기/비동기 양쪽 배선 완료 | **핵심 법적·UX 차단 완료**. (선택적 Phase 3: Postgres `magazine_dispatch_logs.kind` CHECK 제약을 `'daily'|'weekly'|'monthly'|'special'`로 세분화 마이그레이션) |

---

### 1.3 주간(Weekly) 뉴스레터 고유 한계 MECE (`L-W1 ~ L-W5`)

| ID | 축 | 상태 | 주간 고유 한계점 | `c9391c31` 보완 내역 | 잔여 한계 및 근본 원인 |
| :--- | :---: | :---: | :--- | :--- | :--- |
| **`L-W1`** | **A** | **🟡 부분 해소** | **주간 롤업 소비(해소) vs 14일 실거래 신고시차 0건(잔여)** | `weekly_market_digests`의 `top_events`, `research_highlights`, `auction_summary`, `multiSourceClusterIds`를 `ai-news-cluster`/`ai-draft`/`weekly-generator`가 소비 개통; `published_at` 창·PR 제외 교정 | 실거래 30일 신고시차 때문에 14일 주간 롤업(`W50-2026`)이 **7개 권역 중 4곳(`mapo_yongsan`, `ybd`, `songpa_gangdong`, `bundang_pangyo`)에서 0건** — 마감월+30일 누적/고액 신고 하이라이트로 지표 재설계 필요. |
| **`L-W2`** | **B** | **🔴 잔여** | **단건 1:1 요약 구조 — 7일 다중 보도 "흐름·전환점" 합성 불가** | `ai-news-cluster`·`weekly-generator`에 Fail-Closed Fact-Atom 및 `multiSourceClusterIds` 힌트 연동 | 동일 사건 복수 기사가 묶여도 LLM에 대표 1건 중심 입력만 전달됨 → 사건 단위 다중 출처 합집합(`EventDossier`: 교차확인 수치 + 매체별 고유 각도) 미구현. |
| **`L-W3`** | **C** | **🟡 부분 해소** | **`culture_lifestyle` 아사 · RPC 쿼터 밀어내기 · 크론 리라이팅 미수행** | `weekly-generator`에 가변 슬롯·Fail-Closed·롤업 컨텍스트 연동 완료 | ① `culture_lifestyle`(공급 2.8%)이 68점 수익성 게이트를 통과 못해 5채널 붕괴. ② `get_stratified_news_pool` 외부 정렬이 `economy_finance`/`tax_wealth`를 밀어냄. ③ `weekly-generator` 이슈 카드는 여전히 결정론적 조합(Phase 2A `runUnifiedNewsroomEdition` 스위치로 해소). |
| **`L-W4`** | **D** | **✅ 완료** *(경미 잔여)* | **매물 코멘트 절삭 해소 / 발행일 스냅·이메일 매물 3건 제한** | 웹뷰어 매물 `investmentPoint` `line-clamp-1` → `KoreanSafeText` + `line-clamp-2` 개선, `issues` 발행 시 스타일 메모리 갱신 통일 | 첫 발행 시 초안 날짜 `todayKst()` 스냅 드리프트(`issues/route.ts:288-303`) 및 이메일 매물 3건 상한 정책 검토만 경미 잔여. |
| **`L-W5`** | **E** | **🟡 부분 해소** | **비동기 개인화(해소) vs 월요일 크론 50~80명 타임아웃 천장(잔여)** | `distribute-queue.ts:856-905` 비동기 워커에 `segmentInsertsBySubId`(`personalizedInsert`) 주입 완료 | `/api/cron/weekly-magazine`이 동시성 3·270초 컷으로 **50~80명 초과 중개사를 커서 없이 스킵**하는 확장성 천장 잔존. |

---

### 1.4 월간(Monthly) 뉴스레터 고유 한계 MECE (`L-M1 ~ L-M5`)

| ID | 축 | 상태 | 월간 고유 한계점 | `c9391c31` 보완 내역 | 잔여 한계 및 근본 원인 |
| :--- | :---: | :---: | :--- | :--- | :--- |
| **`L-M1`** | **A** | **🟡 부분 해소** | **스냅샷·R-ONE 6Q·크론일시(해소) vs 저표본·SEMAS 0행·500행 캡(잔여)** | `monthly_market_snapshots` `tx_count`/`txCount` 양방향 복구 + `rental_series` 적재, R-ONE 최근 6분기 다분기 조회 구현, 크론 `0 0 1,15,28 * *`(1/15/28일 09:00 KST) 교정 | ① 성동/송파/용산 등 통건물 **월 `<3건` 저표본** 빈발(분기/권역군 보조지표 필요). ② `semas` 실DB 0행(키/API 실진단 필요). ③ `monthly-stats` 500행 폴백 캡 및 `molit-tx-sync` 13개월 초기 백필 미완료. |
| **`L-M2`** | **B** | **✅ 완료** *(확장 여지)* | **공공 1차 시계열 프로덕션 연동** | `buildPublicDataCreStories`를 `external-news-loader.ts:383` 프로덕션 공통 로더에 상시 편입, `monthly_market_snapshots` `macro_series`+`rental_series` 소비 개통 | 핵심 공공 시계열 프로덕션 직공급 개통 완료. (Phase 2 확장: `tax_wealth` 세법 기준표 카드 + 송파/강동/분당/용산 전 권역 R-ONE 오리지널 스토리 추가) |
| **`L-M3`** | **C** | **🟡 부분 해소** | **`monthly→weekly` 오호출(해소) vs 전용 월간 크론·5권역 차트 제한(잔여)** | `weekly-generator`(`generateCadenceMagazine`)가 `edition_type="monthly"` 시 `content.kind="monthly"`·월간 타이틀·월간 롤업으로 정상 생성; `ai-draft`에 `isLowSampleMonthlyTx` 추가 | ① 자동 월간 생성 크론(`/api/cron/monthly-magazine`) 미신설. ② `monthly-stats-charts.ts`가 5권역 한정이라 송파·강동·분당 월간호가 강남 차트를 수신. |
| **`L-M4`** | **D** | **✅ 완료** *(시각화 고도화 잔여)* | **월간 이메일 핵심 데이터 유실 & `reb_core3` 손상 전면 복구** | `send-batch.ts:271,574,1082` `series` 표·`readingGuide`·`monthlyDashboard.checklistRows`·`taxClinic`·`publishedAtYmd`·`issueSerialNumber` 완전 수화; `normalizeMonthlyPairId` `"reb_core3"` 복구 | **P0 월간 이메일 데이터 유실 0건**. (Phase 3 고도화: 이메일·OG 정적 차트 PNG 엔드포인트, 에디터 미리보기 내 `monthlyDashboard` 노출, 6열 막대 라벨 12px+ 상향) |
| **`L-M5`** | **E** | **🔴 잔여** | **월간 대량 발송 1,000통/h 병목 & 21px 시니어 이메일 부재** | 비동기 워커 컴플라이언스·개인화 동등화 완료 | Resend Batch API 미적용으로 500ms 순차 발송(~80~90통/5분, 구독자 5,000명 발송에 ~5시간 소요). 시니어 건물주용 21px 이메일 템플릿 미지원. |

---

### 1.5 3주기 × 5축 MECE 총괄 히트맵 매트릭스 (Post-`c9391c31`)

> 범례: **✅ 완료** (P0/핵심 해소) · **🟡 부분 해소** (P0 해소, 구조/공급 잔여) · **🔴 잔여** (Phase 2/3 핵심 과제)

| 파이프라인 축 | 공통 (X) | 일간 (Daily) | 주간 (Weekly) | 월간 (Monthly) |
| :--- | :---: | :---: | :---: | :---: |
| **A. 공급·신선도·권역** | 🔴 `L-X1` 5권역 충돌 · 공급 편중 · TTL 부재 | 🟡 `L-D1` 7일 창 · 중복 수집 *(35일 누수 ✅)* | 🟡 `L-W1` 14일 거래 0건 *(주간롤업 ✅)* | 🟡 `L-M1` 저표본 · SEMAS 0행 *(스냅샷·6Q·크론 ✅)* |
| **B. 저작권·팩트·합성** | 🟡 `L-X2` 94.6% 언론사 편중 *(Fail-Closed·422 ✅)* | 🔴 `L-D2` 중앙부처 KOGL-1 RSS 0개 | 🔴 `L-W2` 단건 1:1 요약(`EventDossier` 부재) | ✅ `L-M2` 공공시계열 프로덕션 편입 *(전권역 확장 여지)* |
| **C. 편집·생성·검증** | 🟡 `L-X3` `newsroom-engine` 카나리 전환 대기 *(엔진·토큰캡 ✅)* | 🟡 `L-D3` 자동 일간 크론 부재 *(차트격리·중복배제·게이트 ✅)* | 🟡 `L-W3` `culture` 아사 · RPC 정렬 · 크론 LLM 리라이팅 | 🟡 `L-M3` 5권역 차트 제한 · 월간 크론 부재 *(`monthly` 분기 ✅)* |
| **D. 지면·UX·멀티서피스** | 🟡 `L-X4` 프리뷰↔뷰어 단일화 *(21px·`audienceRole`·OG ✅)* | 🟡 `L-D4` 60초 포맷 · 잔여 주간 카피 | ✅ `L-W4` 코멘트 절삭·스타일메모리 해소 | ✅ `L-M4` 이메일 `series`/대시보드/`reb_core3` 복구 *(PNG Phase 3)* |
| **E. 발송·컴플라이언스·관측** | ✅ `L-X5` 법적 3종·웹훅 복구 *(헬스 알람 Phase 3)* | ✅ `L-D5` 수신하향·당일중복 가드 복구 | 🟡 `L-W5` 월요일 크론 50~80명 천장 *(비동기 개인화 ✅)* | 🔴 `L-M5` 1,000통/h 병목(Batch 미적용) · 시니어 이메일 |

---

## 2. MECE 해결 아이디어 카탈로그 (완료 항목 vs Phase 2/3 설계)

### Axis A. 데이터 공급 · 신선도 · 권역 SSOT 고도화 (`S-A1 ~ S-A5`)
- **`S-A1` [단일 9권역 SSOT 통합 & 월간 차트 확장 → `L-X1`, `L-M3` 해소 — Phase 2A]**
  - `collector-regions.ts`의 권역 체계를 `mapo`·`yongsan` 분리 포함 **9대 표준 권역**(`gbd`, `seongsu`, `mapo`, `yongsan`, `cbd`, `ybd`, `songpa_gangdong`, `bundang_pangyo`, `seoul_other`) 단일 SSOT로 승격하고, `broker-preferences.ts`·`monthly-stats-charts.ts`·`pulse-generator.ts`·`gov-premium-apis.ts`가 동일 매핑을 import하도록 통합.
  - `monthly-stats-charts.ts`를 5권역 → **8~9권역 전체**로 확장해 송파·강동·분당 브로커의 강남 차트 치환 오류를 영구 제거.
- **`S-A2` [중앙부처 KOGL-1 직연동 · SEMAS 복구 · MOLIT 13개월 → `L-D2`, `L-M1` 해소 — Phase 2B]**
  - *(✅ R-ONE 최근 6분기 다분기 조회 및 SEMAS 에러 로깅은 `c9391c31` 완료)*
  - 국토교통부·한국은행·국세청·금융위원회·기획재정부 공식 보도자료/고시 RSS·OpenAPI를 `OFFICIAL_PUBLIC_RSS_FEEDS`에 추가해 `official_kogl1` 비중을 **3.3% → 25~35%**로 확대.
  - 운영 환경 SEMAS 키·응답 스키마 실진단으로 0행 해소; `molit-tx-sync` 초기 1회 13개월 백필 + `monthly-stats` 500행 폴백 캡 제거(RPC 단일 의존).
- **`S-A3` [크론 중복 제거 · TTL 정리 → `L-D1`, `L-X1` 해소 — Phase 2A]**
  - *(✅ `monthly-snapshot-rollup` UTC→KST `0 0 1,15,28 * *` 교정은 `c9391c31` 완료)*
  - `morning-briefing`에서 중복된 `crawlCreNews`·`fetchCommercialTransactions` 제거(이미 04:00·06:30 크론이 수행).
  - `data-hygiene`에 60일 초과 `external_news` 및 180일 초과 롤업/헬스 로그 아카이브·TTL 정리 추가.
- **`S-A4` [SQL RPC 라운드로빈 쿼터 & 일간 48~72h 창 → `L-D1`, `L-W3` 해소 — Phase 2A]**
  - *(✅ 에디터 `?cadence=` 전파는 `c9391c31` 완료)*
  - `get_stratified_news_pool` 외부 정렬을 `ORDER BY ch_rn ASC, is_region_matched DESC`로 변경해 전국 `economy_finance`/`tax_wealth` 보호.
  - 일간 신선도 창을 영업일 2일 기준 **`48~72시간`**으로 엄격화.
- **`S-A5` [롤업 스키마 복구(✅) & 주간 실거래 신고시차 지표 재설계 → `L-W1` 해소 — Phase 2B]**
  - *(✅ `monthly_market_snapshots` `snake/camel` 양방향 복구 및 `rental_series` 적재는 `c9391c31` 완료)*
  - `weekly_market_digests`의 14일 실거래 카운트(4개 권역 0건)를 **"최근 마감월 확정 요약 + 직전 30일 누적 신고분(잠정 표기) + 고액/특이 신고 거래 하이라이트"**로 재설계.

### Axis B. 저작권 방화벽(✅) & 멀티소스 `EventDossier` 합성 (`S-B1 ~ S-B4`)
- **`S-B1` [방화벽 Fail-Closed 전환 & 전 경로 봉쇄 → `L-X2` 해소 — ✅ `c9391c31` 구현 완료]**
  - *(잔여 Phase 2B 최적화: 수집 단계 `scoreNewsChunk`의 LLM 스니펫 평가 → 제목/메타/정규식 1차 스코어링 전환으로 외부 LLM 노출·비용 추가 축소)*
- **`S-B2` [Event-Level Multi-Source Fact Synthesis (`EventDossier`) → `L-W2`, `L-X2` 해소 — Phase 2B]**
  - 동일 `event_cluster_id`로 묶인 2~5개 기사의 `fact_atoms`를 사건 단위 합집합 `EventDossier`로 병합:
    - `confirmedMetrics`: 2개 이상 출처 교차 검증 수치(우선 채택)
    - `uniqueAngles`: 매체별 추가 수치·주체·배경·반론(단건 요약 대비 정보 밀도 2~3배)
    - `sourceAttribution`: URL 도메인→언론사 사전 매핑으로 미식별 출처(`네이버뉴스`/`경제·업계 보도`) 51.4% → **10% 미만**으로 축소
  - `SCOPE_PATTERNS`를 한국 CRE 범용 9슬롯 팩트 추출기(주체·금액·면적·비율·기간·분모·인허가단계·지역·비교기준)로 일반화.
- **`S-B3` [`public-data-stories.ts` 프로덕션 편입(✅) & 5채널·9권역 확장 → `L-M2`, `L-D2` 해소 — Phase 2B]**
  - *(✅ `external-news-loader.ts:383` 프로덕션 상시 편입은 `c9391c31` 완료)*
  - 국세청/기재부 세법 기준표 기반 `tax_wealth` 자체 팩트 카드와 `cbd`·`bundang_pangyo`·`songpa_gangdong`·`yongsan` 전 권역 R-ONE/MOLIT 오리지널 스토리 추가.
- **`S-B4` [프로덕션 퍼블리시 10어절 직복제 422 게이트 → `L-X2` 해소 — ✅ `c9391c31` 구현 완료]**

### Axis C. 단일 `NewsroomEngine` 카나리 전환 & 주기별 전문화 (`S-C1 ~ S-C5`)
- **`S-C1` [`runUnifiedNewsroomEdition` 프로덕션 전면 카나리 전환 → `L-X3`, `L-D3`, `L-W3` 해소 — Phase 2A]**
  - *(✅ `src/domain/magazine/newsroom-engine.ts` 신설, `magazine-newsroom-v7.ts` 과적합 제거, DealBridge 9풀옵션은 `c9391c31` 완료)*
  - **2단계 전환 전략**:
    1. `weekly-generator.ts` 및 신규 일간/월간 자동 크론에서 `MAGAZINE_UNIFIED_NEWSROOM_ENABLED=1` 플래그로 `runUnifiedNewsroomEdition()` 우선 전환(1회 Holistic + 최대 1회 Pinpoint 교정, L0 14규칙 상시 통과).
    2. Studio 인터랙티브 UX는 "원클릭 통합 초안(`POST /api/broker/studio/ai-edition` → `runUnifiedNewsroomEdition`)"을 기본 경로로 신설하고, 중개사가 개별 이슈를 교체한 뒤 표지만 다시 맞출 때만 경량 재조립 호출을 수행해 **호당 LLM 호출 5~18회 → 1~2회, 지연 ~75초 → 12~20초**로 감축 후 레거시 TF8(108KB) 및 `[brokerId]` 인라인 프롬프트 폐기.
- **`S-C2` [주기별 차별화 콘텐츠 아키텍처 & 일간/월간 자동 크론 신설 → `L-D3`, `L-W1/W2`, `L-M3` 해소 — Phase 2B]**

| 설계 요소 | 일간 (Daily: "출근길 60초 모닝 브리프") | 주간 (Weekly: "이번 주 빌딩 시장 핵심 축") | 월간 (Monthly: "권역 공공데이터 결산호") |
| :--- | :--- | :--- | :--- |
| **핵심 독자 가치** | 48~72h 속보·인허가·금리 변동의 즉각 영향 | 7일간 복수 보도를 종합한 **자금·인허가·상권 테마 흐름**(`EventDossier`) + 리서치/경매 | 공식 공공데이터(**MOLIT 6M + R-ONE 6Q QoQ/YoY + ECOS 금리**) 기반 권역 결산·전략 |
| **원재료 입력** | 48~72h 뉴스 + 중앙부처/서울시 KOGL-1 고시 (월간 차트 차단 ✅) | `weekly_market_digests` 100% 소비 + `EventDossier` + 마감월/30일 거래 | `monthly_market_snapshots` + 2선 차트 시계열 + `isLowSampleMonthlyTx` + R-ONE 6Q 오리지널 카드 |
| **지면 구성** | 1줄 표지 + 3줄 브리핑 + 핵심 이슈 **2~3건** + 매물 0~2건 | 표지 + 3줄 브리핑 + 5채널 이슈 **3~5건**(`culture` 전용 루브릭) + 매물 1~3건 | 수치 표지 + 3줄 브리핑 + **통계 2선 + 월간 점검표** + 이슈 **3~4건** + 매물 1~3건 |
| **자동 크론 연계** | `morning-briefing` 08:00 크론 중복 수집 제거 후 **일간 초안(`needs_review`) 자동 생성**으로 역할 전환 | `weekly-magazine` 월 10:00 크론 → `runUnifiedNewsroomEdition` + **커서 청크 워커** | 신규 `monthly-magazine` 크론(매월 1·16일 07:00 KST) → `runUnifiedNewsroomEdition(cadence='monthly')` |

- **`S-C3` [교차 호 중복 제거(`loadBrokerRecentEventClusterIds`) & 스타일 메모리 양쪽 갱신 → `L-D3` 해소 — ✅ `c9391c31` 구현 완료]**
- **`S-C4` [Reasoning vs 비추론 모델 하이브리드 라우팅 → `L-X3` 해소 — Phase 2A]**
  - *(✅ 소형 호출(`<=600tok`) 추론 토큰 캡 `[1024..2048]`은 `c9391c31` 완료)*
  - Pinpoint 부분 교정·단문 카피·수집 스코어링에 비추론 고속 모델 티어(`temperature` 정상 지원)를 분리 배정해 지연·비용 추가 50% 절감.
- **`S-C5` [`culture_lifestyle` 전용 평가 루브릭 분리 → `L-W3` 해소 — Phase 2A]**
  - `newsworthiness-gate.ts`에서 `culture_lifestyle` 채널에 자산가 라이프·건축·아트·도시 공간 앵커 가치 루브릭(컷오프 58점)을 별도 적용해 주간호 5채널 풀세트 다양성 회복.

### Axis D. 멀티서피스 지면 완성 & 저표본 보강 (`S-D1 ~ S-D4`)
- **`S-D1` [이메일 핵심 데이터 수화(✅) + 정적 차트 PNG & 21px 시니어 이메일 → `L-M4`, `L-M5`, `L-X4` 해소 — Phase 3]**
  - *(✅ `series`·`readingGuide`·`monthlyDashboard`·`taxClinic`·`publishedAtYmd`·`issueSerialNumber`·`consentDate` 수화는 `c9391c31` 완료)*
  - 서버사이드 정적 차트 PNG 엔드포인트(`/api/og/magazine/chart`, Satori/Sharp)로 이메일·OG에도 웹과 동일한 막대/추이 그래프 임베드(이미지 차단 클라이언트용 HTML `<table>` 폴백 병행).
  - 이메일용 숫자·단위 `white-space:nowrap` 보호 유틸 및 수신자 프로필 기반 **시니어 큰글씨 이메일(18~20px 본문)** 추가.
- **`S-D2` [Editor Preview ↔ Public Web Viewer 단일 컴포넌트 통합 → `L-X4`, `L-M4` 해소 — Phase 3]**
  - *(✅ 웹뷰어 `21px` 통일·`audienceRole`·`brokerRegNumber`/`officeAddress`·`KoreanSafeText` 보강은 `c9391c31` 완료)*
  - `NewsletterPreviewCard`와 `magazine-view.tsx` 공통 섹션(`monthlyDashboard` 포함)을 단일 공유 컴포넌트로 통합해 에디터에서도 월간 대시보드를 실시간 미리보기/편집 가능하게 개선.
- **`S-D3` [에디터 상태·배선·OG 결함 패치(✅) + 잔여 카피 주기 동적화 → `L-D4`, `L-W4` 해소 — Phase 2A]**
  - *(✅ `reb_core3`, `audienceRole`, `toneAck`, `monthlyStatsSummary` 격리, `?cadence=`, `&edition=` OG는 `c9391c31` 완료)*
  - `confirm`/`unsubscribe`/`NewsletterContentStepPanel`의 잔여 `"주간 매거진"`·`"이번 주 시황"` 고정 문구를 `cadence` 동적 라벨로 치환; 주간 초안 첫 발행 시 `todayKst()` 스냅 드리프트 보정.
- **`S-D4` [저표본 월간 권역 보강 뷰 → `L-M1` 해소 — Phase 2B]**
  - 마감월 거래 `<3건`인 권역(성동·송파·용산 등)에 중앙값 미산출 정직 표기를 유지하면서 **최근 3개월(분기) 합산 평당가 중앙값** 또는 **인접 권역군 참고 중앙값**을 보조 행으로 병기해 월간호 효용 보존.

### Axis E. 발송 스케일링 · 컴플라이언스(✅) · 자가관측 (`S-E1 ~ S-E4`)
- **`S-E1` [컴플라이언스 P0 3종 복구 → `L-X5`, `L-D5` 해소 — ✅ `c9391c31` 구현 완료]**
- **`S-E2` [Resend Batch API 20x 확장 & 커서 기반 크론 워커 → `L-W5`, `L-M5` 해소 — Phase 3]**
  - *(✅ 비동기 워커 `personalizedInsert` 복구는 `c9391c31` 완료)*
  - `distribute-queue.ts`의 500ms 순차 발송을 **Resend Batch API (`/emails/batch`, 최대 100통/요청)**로 전환해 처리량을 **~1,000통/h → 20,000~50,000통/h**로 확장.
  - `/api/cron/weekly-magazine`(및 신규 일간/월간 크론)을 DB 커서/큐 기반 5분 단위 워커로 전환해 중개사 500명+ 규모에서도 타임아웃 스킵 0건 보장.
- **`S-E3` [Resend 웹훅 트래킹(`broker_user_id` + `v2_email_*` 클릭) 복구 → `L-X5` 해소 — ✅ `c9391c31` 구현 완료]**
- **`S-E4` [`collector_health_logs` 자가관측 대시보드 & L0 드리프트 경보 → `L-X5` 해소 — Phase 3]**
  - ① 권역별 48h 신규 기사 `<2건`, ② SEMAS 0건 또는 R-ONE/ECOS 최신 분기 지연, ③ `L0 P0` 핀포인트 재시도율 `>15%`, ④ 발송 큐 적체 `>15분` 발생 시 관리자 대시보드 및 Slack/이메일 자동 경보.

---

## 3. 업데이트된 실행 로드맵 (Completed vs Next-Frontier Phases)

| Phase | 상태 / 기간 | 포함 항목 (Solution ID) | 핵심 기대 효과 & 완료 기준 (DoD) |
| :--- | :---: | :--- | :--- |
| **Phase 0 & 1A**<br>*(긴급 P0 봉쇄 · 엔진/데이터 기반 복구)* | **✅ 완료**<br>*(`c9391c31`)* | `S-E1`(컴플라이언스 3종), `S-E3`(Resend 웹훅/클릭), `S-B1`/`S-B4`(Fail-Closed·10어절 422), `S-D1`/`S-D3`(이메일 완전 수화·`reb_core3`·`audienceRole`·`&edition=`·21px), `S-A5`(월간/주간 롤업·R-ONE 6Q·크론 1/15/28일), `S-B3`(`public-data-stories` 편입), `S-C3`(교차 호 중복 배제), `newsroom-engine.ts` 신설 | `tsc --noEmit` 0 errors · 17개 스위트 **246/246 PASS** · Rule 71 격리 `next build` PASS · 법적/저작권/월간이메일 P0 **0건** |
| **Phase 2A**<br>*(카나리 통합 · 권역 SSOT · 쿼터)* | **다음 (1주)** | `S-C1`(Feature-Flag 카나리로 `weekly-generator`→Studio 순 `runUnifiedNewsroomEdition` 전환), `S-A1`(단일 9권역 SSOT + 8~9권역 월간차트), `S-A3`(중복 수집 제거·60일 TTL), `S-A4`(일간 48~72h 창·라운드로빈 RPC), `S-C4`(비추론 고속 모델 티어 분리), `S-C5`(`culture_lifestyle` 전용 루브릭), `S-D3`(잔여 주간 카피 동적화) | 프로덕션 호당 LLM 호출 **5~18회→1~2회**, 송파·강동·분당 차트 정상화, 주간 5채널 풀세트 복원, 프로덕션 품질 = v7 QA 수준(85~90점+) 일치 |
| **Phase 2B**<br>*(공급원 다변화 · `EventDossier` · 주기 크론)* | **2~3주** | `S-A2`(중앙부처 KOGL-1 RSS·SEMAS 복구·MOLIT 13M·500행 캡 제거), `S-B2`(다중 출처 `EventDossier` 합성·언론사명 식별 90%+), `S-B3`(`tax_wealth`·전권역 공공카드), `S-C2`(일간·월간 자동 크론 신설), `S-A5`/`S-D4`(주간 30일 신고지표·월간 저표본 분기 보조행) | `official_kogl1` 비중 **3.3%→25~35%**, 단건 요약 탈피(다중 출처 교차 종합), 일간/주간/월간 3주기 완전 차별화 및 자동 초안 파이프라인 가동 |
| **Phase 3**<br>*(멀티서피스 완성 · 배치 스케일 · 관측)* | **3~5주** | `S-D1`(이메일 정적 차트 PNG + HTML 표 폴백 · 시니어 21px 이메일), `S-D2`(미리보기↔웹뷰어 단일 컴포넌트 + `monthlyDashboard` 미리보기), `S-E2`(Resend Batch API 20x + 커서 기반 크론 워커), `S-E4`(`collector_health_logs` 관측·경보) | 4대 지면 100% 시각 패리티, 발송 처리량 **20,000통+/h**, 중개사 500명+ 무중단 크론, 수집·L0 드리프트 실시간 감지 |

---

## 4. 외부 LLM 아키텍처 리뷰용 핵심 의사결정 질문 6선 (Post-`c9391c31`)

두 문서(`01_NEWSLETTER_PIPELINE_AUDIT_FOR_EXTERNAL_LLM.md` + 본 문서)를 외부 LLM에 전달할 때, 아래 6개 질문을 함께 제시하면 **이미 해결된 버그 논의 없이** 곧바로 Phase 2/3 최상위 설계 피드백을 얻을 수 있다.

1. **2단계 인터랙티브 Studio ↔ 1회 Holistic `runUnifiedNewsroomEdition` 전환 UX/API 설계**: 중개사가 이슈 카드를 교체·삭제하는 편집 자유도를 해치지 않으면서 기존 TF8(108KB)+Self-Critic(5~18회 호출)을 1~2회 통합 호출로 수렴하는 최적의 Shadow/Canary 전환 구조는 무엇인가?
2. **저작권 안전 다중 출처 `EventDossier` 합성 스키마**: Fail-Closed 방화벽과 10어절 직복제 422 게이트가 가동 중인 상태에서, 언론사 스니펫 94.6% 비중의 현실을 딛고 단건 요약이 아닌 A급 경제지 수준의 사건 종합 브리핑을 만드는 최소 복잡도 JSON 스키마와 프롬프트 구조는?
3. **한국 CRE 물리 제약 속 일간·주간·월간 킬러 포맷**: MOLIT 30일 신고시차, 구별 월 `<3건` 저표본, R-ONE 분기 주기라는 제약 아래 100~400억 자산가·건물주가 매번 열어보게 만드는 일간(48h)·주간(7일)·월간(결산) 차별화 지표 조합은?
4. **중앙부처 KOGL-1 1차 소스 확대(3.3% → 30%)와 크롤러 안정성**: 국토부·한국은행·국세청·금융위·기재부·서울시 고시 데이터를 저비용·무장애로 수집해 CRE 중개 실무 팩트로 정규화하는 파이프라인 설계는?
5. **Reasoning vs 비추론 하이브리드 라우팅 & 프롬프트 과적합 영구 방지**: 추론 모델의 토큰 팽창/`temperature` 미지원 제약을 감안할 때, 수집 스코어링·Fact-Atom 추출·Holistic 편집·Pinpoint 수리 4단계의 최적 모델 배분과 **일반화 원칙(Prompt) vs 결정론적 불변식(L0) vs 콜드 홀드아웃(QA)** 경계 관리법은?
6. **고신뢰 이메일 시각화(정적 차트 PNG + 21px 시니어 모드) & 20,000통/h 배치 아키텍처**: Apple Mail·Gmail·Naver Mail·Outlook 혼재 환경에서 월간 2선 차트와 시니어 가독성을 유지하고, Resend Batch API(100통/요청)와 커서 기반 크론 워커로 부분 실패/멱등성을 보장하는 권장 패턴은?
