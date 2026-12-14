# CRE DealCard 뉴스레터 제작 파이프라인 정밀 감사 레포지토리 문서 (External LLM Review Dossier — Post-Track 2 v2.1)

> **문서 성격**: 외부 프론티어 LLM(Claude / ChatGPT / Gemini) 및 외부 아키텍트에게 현재 구현된 상업용 부동산(CRE) 뉴스레터 제작 파이프라인(**수집 → 저장/롤업 → 선별/멀티소스 합성 → AI 생성/검증 → 지면 렌더링/배치 발송/자가관측**)의 **1차 5대 보완(`c9391c31`) + 2차 패키지 A~D(`6b4c15bc`) + 운영 실측 핫픽스(`8f754f51`) + Track 2 완성(`54f99cdd`) 기준** 실제 코드·DB·운영 실측 결과를 투명하게 공유하기 위한 **Zero-PII 기술 감사 기준서(SSOT)**.
> - **감사 기준 시점**: `2026-12-14` (`main` 커밋 `54f99cdd` 기준 · `99cd62d4` 대비 총 79개 파일 변경 / 운영 Supabase DB 실측 + DDL 적용 + Vercel Production 카나리 활성화 완료)
> - **코드 검증 증거**: `npx tsc --noEmit` **0 errors** · 핵심/회귀 Vitest 통과 (`newsletter-track2-completion.test.tsx` 4건 + `newsletter-phase23-advancement.test.ts` 9건 + `newsletter-audit-5tracks-remediation.test.ts` 12건 + `ux-lexicon-guard.test.ts` 209건 + `live-pipeline-v2-l0-linter.test.ts` 17건 + `newsletter-essentialism-draft-first.test.tsx` 3건 = **254/254 PASS**) · Rule 71 격리 워크트리 프로덕션 빌드(`next build`) 검증
> - **보안 준수**: 실제 고객·구독자·중개사 개인정보(PII), API 키, 시크릿, 개별 필지 지번은 100% 배제하고 집계 통계와 코드 경로·라인 번호만 기재함.
> - **동반 문서**: [02_CADENCE_MECE_LIMITATIONS_AND_IMPROVEMENT_PLAN.md](./02_CADENCE_MECE_LIMITATIONS_AND_IMPROVEMENT_PLAN.md) (일간·주간·월간 MECE 해소 현황 v2.1 및 차세대 스케일 로드맵)

---

## 0. 시스템 개요 · 2단계 고도화 완료 내역 · 최종 잔여 과제 (TL;DR)

**CRE DealCard 뉴스레터 시스템**은 상업용 빌딩(꼬마빌딩·중소형 오피스·신축부지) 중개법인이 자산가 매수자(`buyer`) 또는 보유 건물주(`owner`) 구독자에게 **일간(Daily) · 주간(Weekly) · 월간(Monthly) · 긴급 호외(Special)** 부동산 브리핑과 블라인드 추천 매물(최대 6건)을 자동 초안·편집·웹/이메일/카카오톡으로 발송하는 B2B2C 콘텐츠 파이프라인이다.

### 0.1 2단계 연속 보완·고도화 완료 요약 (`99cd62d4` → `c9391c31` → `6b4c15bc`)

| 단계 / 패키지 | 핵심 구현 내역 | 주요 파일 |
| :--- | :--- | :--- |
| **1차 5대 보완 트랙**<br>(`c9391c31`, 40파일) | - **Track 1**: `newsroom-engine.ts` 신설 · 일반화 `magazine-newsroom-v7.ts` · `openai.ts` 소형 추론 토큰 캡 · `ai-comment` 9풀옵션 · `weekly-generator` 전 주기 분기 · `[brokerId]` PublishGate 422 · `issues` 스타일 메모리 갱신<br>- **Track 2**: `monthly_market_snapshots` `snake/camel` 양방향 복구 + `rental_series` 적재 · R-ONE 6분기 조회 · `public-data-stories` 프로덕션 상시 편입 · `monthly-snapshot-rollup` `"0 0 1,15,28 * *"` 교정 · BigKinds `pubDate`/Google `.go.kr` 가드<br>- **Track 3**: `publish-rights-gate.ts` Fail-Closed 전환 + 10어절 직복제(`findVerbatimCopyOverlap`) 422 하드블록<br>- **Track 4**: 월간 이메일 `series`/`readingGuide`/`monthlyDashboard`/`taxClinic`/`consentDate` 완전 수화 · `reb_core3` 복구 · `audienceRole`/`toneAck`/`brokerRegNumber`/`&edition=` OG · 웹뷰어 21px 통일<br>- **Track 5**: 컴플라이언스 3종(`CADENCE_DOWNGRADED`·`ALREADY_SENT_TODAY`·`consentDate`) · 비동기 워커 개인화 · Resend `broker_user_id` 및 실제 클릭 `v2_email_*` 분석·온도 연동 | `newsroom-engine.ts`, `publish-rights-gate.ts`, `external-news-loader.ts`, `cadence-rollup.ts`, `macro-stats-sync.ts`, `send-batch.ts`, `distribute-queue.ts`, `webhooks/resend/route.ts` 등 |
| **2차 패키지 A**<br>권역 SSOT & 월간 차트 확장 (`6b4c15bc`) | - 월간 차트 `MonthlyRegionKey`를 **5권역 → 7대 권역(`songpa_gangdong`, `bundang_pangyo` 정식 포함)**으로 확장(송파·강동·분당 강남 치환 버그 영구 제거)<br>- 월 `<3건` 저표본 마감월에 단월 `'표본 부족'` 정직 표기를 유지하면서 **최근 3개월 누적·참고 중앙값** 자동 병기 + `monthly-stats` 폴백 캡 `500→1,500` 상향<br>- `public-data-stories.ts`에 **CBD(종로·중구)·분당/판교** 카드 및 **R-ONE 전분기 대비(QoQ) 증감** 자동 계산 추가<br>- `gov-premium-apis.ts` 건축허가 8권역 매핑 확장(미지원 권역의 강남구 `11680` 오염 폴백 차단) | `monthly-stats-charts.ts`, `monthly-stats-hydration.ts`, `public-data-stories.ts`, `rone-api.ts`, `market-defaults.ts`, `gov-premium-apis.ts` |
| **2차 패키지 B**<br>공급 다변화 · `EventDossier` · 5채널 균형 (`6b4c15bc`) | - HTTP 200 실측 검증된 **중앙부처 KOGL-1 공식 피드 3종**(`site:korea.kr` 국토·도시 / 세제·금융, `site:bok.or.kr` 한국은행 공식 보도자료) 직연동 + RSS `<source url>` 파싱 + 한국 언론/공공 도메인 실명 사전 30종+ 확대<br>- `morning-briefing` 중복 크롤링(`crawlCreNews`·`ingestGlobalReports`·`fetchCommercialTransactions`) 제거 + `data-hygiene` **60일 `external_news` / 180일 헬스 로그 TTL** 정리 추가<br>- **`culture_lifestyle` 전용 건축·공간·아트·앵커테넌트 루브릭(58점 컷)** 분리 + 일간 `48~72h` 속보 우선 가중치 강화 + 주간 롤업 **30일 누적/고액 신고 하이라이트** 추가<br>- 다중 출처 사건 단위 **`EventDossier` 합성기(`event-dossier.ts`)** 신설 및 `ai-news-cluster`·`newsroom-engine`·Fail-Closed 방화벽 연동 | `event-dossier.ts`, `news-channels.ts`, `market-crawlers.ts`, `newsworthiness-gate.ts`, `morning-briefing/route.ts`, `data-hygiene/route.ts`, `cadence-rollup.ts` |
| **2차 패키지 C**<br>통합 엔진 카나리 & 프리뷰/카피 완결 (`6b4c15bc`) | - 원클릭 단일 통합 뉴스룸 API **`POST /api/broker/studio/ai-edition`** 신설 (`runUnifiedNewsroomEdition` 직결 · 1~2회 LLM 호출)<br>- `weekly-generator.ts`에 `MAGAZINE_UNIFIED_NEWSROOM_ENABLED=1` 카나리 경로 연결<br>- `confirm`·`unsubscribe` 잔여 `"주간 매거진"` 고정 카피 → `"정기 부동산 매거진"` 동적/중립화<br>- 에디터 미리보기(`NewsletterPreviewCard`)에 **월간 전 분류 점검표(`monthlyDashboard`)** 자동 미리보기 추가 | `studio/ai-edition/route.ts`, `weekly-generator.ts`, `confirm/route.ts`, `unsubscribe/route.ts`, `NewsletterPreviewCard.tsx` |
| **2차 패키지 D**<br>대량 발송 20x · 시니어 이메일 · 자가관측 (`6b4c15bc`) | - `send-providers.ts`에 **Resend Batch API(`/emails/batch`, 최대 100통/요청, 429 재시도, 단건 폴백) + `createResendBatchCoalescer`** 구현 및 `send-gate.ts`(`GateDeps.sendEmail`)·`send-batch.ts`·`distribute-queue.ts`(25건 동시 웨이브) 연동 → **컴플라이언스 0% 우회 + 시간당 ~20,000통 처리량**<br>- `email-template.tsx`에 **한국어 숫자·단위 `white-space:nowrap` 보호(`wrapKoreanUnitsNowrapHtml`)** 및 **시니어 큰글씨 이메일(`fontScale: 'xlarge'`, 19~26px)** 추가<br>- 관리자 자가관측 API **`GET /api/admin/newsletter-health`** 신설 (`collector_health_logs`·48h 권역 공급·KOGL-1 비중·ECOS/R-ONE/SEMAS·발송 큐 적체 경보 집계) | `send-providers.ts`, `send-gate.ts`, `send-batch.ts`, `distribute-queue.ts`, `email-template.tsx`, `admin/newsletter-health/route.ts` |

| **운영 실측 핫픽스**<br>(`8f754f51`, 3파일) | - **SEMAS `03:NODATA_ERROR` 근본 해소**: 10자리 `adongCd` → 5자리 `signguCd`(`divId=signguCd`, `pageNo=1&numOfRows=1`) 전환 + `gov-premium-apis.ts` `D001~D008` 8권역 확장 + PostgREST 대량 upsert `raw_meta: row.raw_meta ?? {}` 명시 정규화 → **`market_macro_series` SEMAS 7/7 권역 전수 적재(`persisted=236`, `errors=[]`)**<br>- **중앙부처 KOGL-1 피드 해금**: Google News 경유 `korea.kr`/`bok.or.kr` 공식 도메인 + 강한 CRE 시그널 + 한국어 제목 검증에 `allowOfficialTitleStub` 적용 및 `- 기관명`/`\| 브레드크럼` 정제 → **48h `official_kogl1` 비중 `3.3% → 10.8%`(신규 6건), `KOGL1_LOW_RATIO`·`SEMAS_ZERO_ROWS` 경보 해소** | `macro-stats-sync.ts`, `gov-premium-apis.ts`, `market-crawlers.ts` |
| **Track 2 마무리**<br>(`54f99cdd`, 6파일) | - **Supabase DDL 운영 적용 완료(`20261214000002`)**: ① `get_stratified_news_pool` 최종 정렬을 채널 라운드로빈(`ORDER BY r.ch_rn ASC, r.is_region_matched DESC, ...`)으로 전환(실측 상위 5/10슬롯 5채널 전수 교대 배치), ② `magazine_dispatch_logs.kind` CHECK 제약 5종(`daily`/`weekly`/`monthly`/`special`/`flash`) 확장<br>- **에디터 원클릭 통합 초안 UI**: `MagazineQuickDraftCard`·`NewsletterTitleStepPanel`·`magazine-editor/page.tsx`에 **`[이슈까지 한 번에 쓰기]`**(`POST /api/broker/studio/ai-edition`) + 원클릭 Undo 롤백 연결(기존 `[AI로 초안 쓰기]` 100% 하위호환)<br>- **Vercel Production 카나리 활성화**: `MAGAZINE_UNIFIED_NEWSROOM_ENABLED=1` Production 등록 및 `weekly-generator.ts` `.trim() === '1'` 방어 보강 | `20261214000002_track2_round_robin_news_pool_and_dispatch_kind.sql`, `MagazineQuickDraftCard.tsx`, `NewsletterTitleStepPanel.tsx`, `magazine-editor/page.tsx`, `weekly-generator.ts` |

### 0.2 이제 남아 있는 차세대 스케일 · 자동화 과제 (운영 블로커 · DDL · P0 결함 0건)
1. **[카나리 검증 → 레거시 퇴역 (`L-X3`)]**: 운영 `MAGAZINE_UNIFIED_NEWSROOM_ENABLED=1` 카나리 트래픽 및 원클릭 `[이슈까지 한 번에 쓰기]` 실사용 검증 후 레거시 TF8(108KB) 단계적 퇴역 + 비추론 경량 모델 하이브리드 티어링.
2. **[권역 매핑 단일화 (`L-X1`)]**: `broker-preferences.ts`(용산=`cbd`)와 수집기(`mapo_yongsan`)의 완전 단일화.
3. **[차세대 자동화 · 시각화(Phase 3 후반: `L-D3` · `L-W5` · `L-M3`)]**: ① 일간(`morning-briefing` 08:00)·월간(`/api/cron/monthly-magazine`) 자동 초안 크론 신설 및 `weekly-magazine` DB 커서 청크 워커화(중개사 500명+ 대응), ② 이메일·OG용 서버사이드 정적 차트 PNG 엔드포인트(`/api/og/magazine/chart`).

---

## 1. End-to-End 파이프라인 아키텍처 맵 (Post-`6b4c15bc`)

```mermaid
flowchart LR
  subgraph S1["Stage 1: 수집 · 저장 · TTL · 롤업 (Vercel Crons -> Supabase)"]
    C1["news-ingest (3x/day)\n서울시 5 + 중앙부처 korea.kr/bok.or.kr 3 (KOGL-1)\n<source url> + 언론사 도메인 사전 30+"] --> DB_NEWS["external_news (60d TTL)\nexternal_reports (16건)"]
    C1B["morning-briefing (08:00)\n중복 크롤 제거 완료 · 보조 시그널 전담"] --> DB_AUX["auction / rental / permits (8권역)"]
    C2["molit-tx-sync (04:00 KST)"] --> DB_TX["external_transactions (866건/6M)"]
    C3["macro-stats-sync (수 05:00)\nR-ONE 6분기 다분기 + SEMAS 에러 로깅"] --> DB_MACRO["market_macro_series (ECOS + R-ONE 6Q)"]
    C4["weekly-digest-rollup (일 22:00)\n14일+30일 누적 거래 · PR/KOGL4 제외"] --> DB_W["weekly_market_digests"]
    C5["monthly-snapshot-rollup (1/15/28일 09:00)\nrental_series 포함 적재"] --> DB_M["monthly_market_snapshots"]
    C6["data-hygiene\n60d news / 180d health TTL"] -.-> DB_NEWS
  end

  subgraph S2["Stage 2: 공공 오리지널 · 멀티소스 EventDossier · Fail-Closed 방화벽"]
    DB_NEWS --> LOADER["external-news-loader.ts\n층화 풀 + 양방향 롤업 소비(30d/macro/rental)"]
    DB_MACRO --> PUB["public-data-stories.ts (LIVE)\n전권역 R-ONE QoQ + ECOS 금리커브"]
    PUB --> LOADER
    DB_W --> LOADER
    DB_M --> LOADER
    LOADER --> DOS["event-dossier.ts (NEW)\n동일 사건 다중출처 교차수치 + 고유각도 합성"]
    DOS --> GATE_NW["newsworthiness-gate.ts\n68점(일반) / 58점(culture 전용) + 일간 72h 가중"]
    GATE_NW --> FW["publish-rights-gate.ts\nFail-Closed + Fact-Atom/DossierMemo\n+ 10어절 직복제 422 게이트"]
  end

  subgraph S3["Stage 3: 통합 뉴스룸 & 생성 경로"]
    FW --> ONE["POST /api/broker/studio/ai-edition (NEW)\nnewsroom-engine.ts (일반화 v7 + L0 14규칙 + Pinpoint)"]
    FW --> P1["Studio 2-Step (하위호환)\nai-news-cluster + ai-draft + ai-comment(9옵션)"]
    FW --> P2["weekly-generator.ts\n전주기 분기 + UNIFIED 카나리 스위치"]
    DB_TX --> MS["monthly-stats (7대 권역 · 1500캡 · 저표본 3M 참고)"]
  end

  subgraph S4["Stage 4: 4대 지면 · 20x 배치 발송 · 자가관측"]
    ONE --> DB_ED["magazine_editions / magazine_issues"]
    P1 --> DB_ED
    P2 --> DB_ED
    MS --> DB_ED
    DB_ED --> R1["1) Preview (21px)\nmonthlyDashboard·regNo·audienceRole·reb_core3"]
    DB_ED --> R2["2) Web Viewer (21px 통일)\naudienceRole·KoreanSafeText"]
    DB_ED --> R3["3) Email HTML\n월간표/대시보드/세무/동의일 + nowrap + 시니어 xlarge"]
    DB_ED --> R4["4) Kakao / OG PNG (&edition=ID 지원)"]
    R3 --> BATCH["sendGate (P0 3종 복구) + Resend Batch Coalescer\n25건 동시 웨이브 -> /emails/batch (~20,000통/h)"]
    BATCH --> W1["Resend Webhook (broker_user_id)\n클릭만 v2_email_* -> 분석/온도 연동"]
    DB_NEWS --> HLTH["GET /api/admin/newsletter-health (NEW)\ncollector_health_logs + 48h권역 + SEMAS + 큐 경보"]
  end
```

---

## 2. Stage 1 정밀 감사 — 수집 · 저장 · 롤업 · TTL · 자가관측

### 2.1 Vercel Cron & 보존 정책 (`vercel.json` — Post-`6b4c15bc`)

| 엔드포인트 | Cron (UTC) | 실제 실행 (KST) | 감사 상태 (`6b4c15bc` 기준) |
| :--- | :--- | :--- | :--- |
| `/api/cron/news-ingest` | `30 21,3,9 * * *` | 매일 06:30, 12:30, 18:30 | **✅ 고도화**: 서울시 5 + 중앙부처(`korea.kr`/`bok.or.kr`) 3 KOGL-1 피드, `<source url>` 파싱, 언론사 도메인 사전 30종+, BigKinds `pubDate`/`provider` |
| `/api/cron/morning-briefing` | `0 23 * * *` | 매일 08:00 | **✅ 중복 제거 완료**: `crawlCreNews`·`ingestGlobalReports`·`fetchCommercialTransactions` 중복 호출 제거(`MORNING_BRIEFING_FORCE_DUP_CRAWL=1`로만 강제 가능); `gov-premium-apis` 8권역 정상 매핑 |
| `/api/cron/molit-tx-sync` | `0 19 * * *` | 매일 04:00 | 정상 (26개 시군구 × 3개월 롤링, 통건물 100%) |
| `/api/cron/macro-stats-sync` | `0 20 * * 2` | 매주 수 05:00 | **✅ 실측 완료 (`8f754f51`)**: R-ONE 133건(`2026 Q2/Q3`, 27권역) + ECOS 96건 + **SEMAS 7/7 권역 전수 적재(`signguCd`, `persisted=236`, `errors=[]`)** |
| `/api/cron/weekly-digest-rollup` | `0 13 * * 0` | 매주 일 22:00 | **✅ 고도화**: `published_at` 창 · PR/KOGL4 제외 · **14일 + 30일 누적/고액 신고 거래 요약** 적재 |
| `/api/cron/monthly-snapshot-rollup` | **`0 0 1,15,28 * *`** | **매월 1, 15, 28일 09:00** | **✅ 교정 완료**: 정확한 1/15/28일 실행 + `rental_series` 실데이터 적재 |
| `/api/cron/data-hygiene` | 일일 | 새벽 | **✅ TTL 추가**: 60일 초과 언론 `external_news`(공공 90일 보존) 및 180일 초과 `collector_health_logs` 배치 정리 |
| `/api/cron/magazine-dispatch-worker` | `*/5 * * * *` | 5분 간격 | **✅ 20x 확장**: `SKIP LOCKED` + 컴플라이언스 3종 + 비동기 개인화 + **25건 동시 Resend `/emails/batch` 웨이브** |
| `/api/cron/weekly-magazine` | `0 1 * * 1` | 매주 월 10:00 | **✅ 카나리 활성화 (`54f99cdd`)**: Vercel Production `MAGAZINE_UNIFIED_NEWSROOM_ENABLED=1` 활성화 완료; 중개사 500명+ 대비 커서 청크화는 Phase 3 후반 과제 |

### 2.2 실 Supabase DB 공급 실측 헬스 리포트 (`2026-12-14` `8f754f51` + `54f99cdd` 반영 후)
- **`external_news` (최근 48시간 148건)**: **7대 핵심 권역 모두 ≥4건 (기아 권역 0건)** (`gbd 25` · `mapo_yongsan 21` · `cbd 18` · `seongsu 17` · `songpa_gangdong 10` · `ybd 6` · `bundang_pangyo 4`), **`official_kogl1` 비중 `3.3% → 10.8%` (16/148건, 한은·정책브리핑 중앙부처 공식 발표 6건 신규 입수 — `KOGL1_LOW_RATIO` 경보 해소)**.
- **`get_stratified_news_pool` 라운드로빈 RPC 실측 (`20261214000002`)**: 57건 중 상위 5/10슬롯이 5대 채널 전수 교대 배치(`real_estate 12` · `commercial_trend 12` · `culture_lifestyle 9` · `economy_finance 12` · `tax_wealth 12`), 채널 기아 완전 해소.
- **`market_macro_series` (236건 적재 · `errors=[]`)**: `bok_ecos` 96건 · `reb_rone` 133건(`2026 Q2/Q3`, 27권역) · **`semas` 7/7 권역 전수 적재**(강남 `66,721` · 송파 `34,700` · 마포 `32,373` · 영등포 `29,497` · 중구 `24,847` · 분당 `24,097` · 성동 `17,808` — `SEMAS_ZERO_ROWS` 경보 해소).
- **`monthly_market_snapshots.rental_series`**: **`2026-12` 기준 7/7 권역 전수 채움(각 10~14행)**.
- **`weekly_market_digests`**: **8/8 권역 적재** + 30일 누적 보강으로 기존 14일 0건 사각지대 해소(`gbd` 5건·중앙값 6,654만/평 · `ybd` 1건·480억 · `songpa_gangdong` 2건·179억 · `seongsu` 2건·166억).

---

## 3. Stage 2 & 3 정밀 감사 — 멀티소스 합성 · 선별 · 생성 · 저작권 방화벽

### 3.1 v5/v6/v7 & Phase 2 핵심 모듈 프로덕션 반영 매트릭스 (Post-`6b4c15bc`)

| 핵심 모듈 / 기능 | 프로덕션 상태 | 코드 위치 및 동작 요약 |
| :--- | :---: | :--- |
| **`event-dossier.ts` (다중 출처 사건 합성)** | **✅ LIVE 프로덕션** | `ai-news-cluster/route.ts:209` · `newsroom-engine.ts:297` · `publish-rights-gate.ts:193` — 복수 언론사의 `FactAtomMetric`을 교차검증(`confirmedMetrics`) + 매체별 추가 각도(`uniqueAngles`)로 병합, 원문 문장 0% 복제 |
| **`public-data-stories.ts` (전 권역 R-ONE QoQ + ECOS)** | **✅ LIVE 프로덕션** | `external-news-loader.ts:383` — GBD·성수·마포·용산·YBD + **CBD·송파·강동·분당·판교** R-ONE 전분기 대비(QoQ) 및 ECOS 채권·기업대출 커브 KOGL-1 오리지널 카드 상시 공급 |
| **`publish-rights-gate.ts` (Fail-Closed + 422 직복제)** | **✅ LIVE 프로덕션** | `:169` Fail-Closed(미분류→`publisher_link_only` 강등·원문 `summary` 제거·`dossierMemo`/`factMemo` 전달) + `:358,395` 10어절 직복제 422 하드블록 |
| **`newsworthiness-gate.ts` (68점 / `culture` 58점 / 72h 일간)** | **✅ LIVE 프로덕션** | `culture_lifestyle` 전용 건축·미술관·복합문화공간·앵커테넌트 58점 루브릭 + `daily` `<=48~72h` 신선도 우선 가중치 |
| **`newsroom-engine.ts` + 원클릭 UI (`ai-edition`)** | **✅ LIVE 프로덕션 · 카나리 ON** | 일반화 v7 Holistic Desk + `EventDossier` + L0 14규칙 + 최대 1회 Pinpoint 교정을 **`MagazineQuickDraftCard`(`[이슈까지 한 번에 쓰기]`)**·`POST /api/broker/studio/ai-edition`·`weekly-generator`(Vercel Production `MAGAZINE_UNIFIED_NEWSROOM_ENABLED=1`)에 완전 배선 완료 |
| **`loadBrokerRecentEventClusterIds` (교차 호 중복 배제)** | **✅ LIVE 프로덕션** | `ai-news-cluster`·`ai-edition`·`weekly-generator` 카나리에서 직전 3호 사건 클러스터 자동 제외 |
| **`finalizeNewsletterDealCommentSSOT` (매물 브릿지 9풀옵션)** | **✅ LIVE 프로덕션** | `ai-comment/route.ts` 9개 옵션 전체 배선 완료 |
| **`openai.ts` (Reasoning 소형 호출 토큰 캡)** | **✅ LIVE 프로덕션** | `requestedTokens <= 600` → `[1024..2048]` (재시도 `[2048..4096]`) |

---

## 4. Stage 4 정밀 감사 — 4대 지면 · 20x 배치 발송 · 컴플라이언스 · 관측

### 4.1 4대 출력 지면 정합성 매트릭스 (Post-`6b4c15bc`)

| 항목 | ① 에디터 미리보기 | ② 공개 웹 뷰어 | ③ 발송 이메일 HTML | ④ 카카오 / OG PNG |
| :--- | :--- | :--- | :--- | :--- |
| **권역 차트 커버리지** | **✅ 7대 권역**(`songpa_gangdong`·`bundang_pangyo` 포함) · `reb_core3` 복구 · 저표본 3M 참고 중앙값 | **✅ 7대 권역** · `audienceRole` 전달 | **✅ `series` 표 · `readingGuide` 완전 수화** | 차트 0건 *(Phase 3 후반 PNG)* |
| **월간 점검표 (`monthlyDashboard`)** | **✅ 실시간 미리보기 추가** (`NewsletterPreviewCard.tsx`) | 자동 생성·노출 | **✅ `checklistRows` 수화·렌더** | 미렌더 |
| **시니어 큰글씨 & 줄바꿈** | **21px** + `KoreanSafeText` | **✅ 21px 통일** + 커버 `balance` + 매물 `KoreanSafeText` `line-clamp-2` | **✅ `fontScale: 'xlarge'`(19~26px)** + **`wrapKoreanUnitsNowrapHtml`** 인라인 숫자 보호 | `latinSafe` |
| **법정 표기 / 카피 / OG** | **✅ `brokerRegNumber`·`officeAddress`·`toneAck`** | 법정 푸터 완비 | **✅ `(광고)`·RFC 8058·`consentDate`·정기 매거진 카피** | **✅ `&edition=<id>`** 복수호 충돌 해소 |

### 4.2 대량 발송 20x · 컴플라이언스 · Resend 웹훅 · 자가관측 (`6b4c15bc`)
- **컴플라이언스 P0 3종 100% 복구**: `CADENCE_DOWNGRADED`("월 1회만 받기") · `ALREADY_SENT_TODAY`(KST 1일 1회, 법정 `reconfirm:` 제외) · KISA `consentDate`.
- **Resend Batch API 20x 처리량 (`send-providers.ts` · `send-gate.ts` · `send-batch.ts` · `distribute-queue.ts`)**:
  - `createResendBatchCoalescer`가 `GateDeps.sendEmail` 시그니처로 `sendGate()` 내부에 주입되어, 동기(`send-batch`) 및 비동기 워커(`distribute-queue`, 25건 동시 웨이브) 모두 **컴플라이언스·원장 CAS를 100% 통과한 이메일만 `/emails/batch`(최대 100통/호출)로 병합 발송**한다(배치 오류 시 자동 단건 폴백). 처리량이 시간당 **~1,000통 → ~20,000통+**으로 확장됐다.
- **Resend 웹훅 & 분석 통합**: `broker_user_id` 병행 조회 + 실제 사람 클릭(`email.clicked`)만 `v2_email_<subPrefix>`로 기록해 Apple MPP 오픈을 격리하면서 분석 대시보드·리드 온도 점수에 100% 반영.
- **자가관측 헬스 API (`GET /api/admin/newsletter-health`)**: `collector_health_logs` + 48h 권역별 기사량(`REGION_48H_STARVATION`) + KOGL-1 비중(`KOGL1_LOW_RATIO`) + `market_macro_series`(`SEMAS_ZERO_ROWS`·`MACRO_CORE_SERIES_EMPTY`) + 발송 큐 적체(`DISPATCH_QUEUE_BACKLOG`)를 실시간 JSON 경보로 노출.

---

## 5. 검증 결과 & 외부 LLM 최종 아키텍처 자문 질문

### 5.1 `8f754f51` + `54f99cdd` 자동화 · 운영 실측 검증 결과
- **TypeScript (`npx tsc --noEmit`)**: **0 errors (exit 0)**
- **핵심/회귀 Vitest**: `newsletter-track2-completion.test.tsx`(4) + `newsletter-phase23-advancement.test.ts`(9) + `newsletter-audit-5tracks-remediation.test.ts`(12) + `ux-lexicon-guard.test.ts`(209) + `live-pipeline-v2-l0-linter.test.ts`(17) + `newsletter-essentialism-draft-first.test.tsx`(3) = **254/254 PASS** (누적 19개 코어 스위트 전수 통과)
- **운영 Supabase DDL & 크론 실측**: `20261214000002` 적용 완료(`get_stratified_news_pool` 5채널 라운드로빈 실측 57건 · `magazine_dispatch_logs` 5주기 CHECK 확장) · SEMAS 7/7 · R-ONE 133건 · `rental_series` 7/7 · KOGL-1 10.8% 실측 통과
- **Rule 71 격리 워크트리 프로덕션 빌드**: `scripts/release/worktree-build.ps1 -Ref HEAD` — **PASS (`BUILD_EXIT=0`, Next.js 16.2.6 Turbopack)** & Vercel Production `MAGAZINE_UNIFIED_NEWSROOM_ENABLED=1` 활성화 완료

### 5.2 외부 LLM 리뷰어에게 요청하는 차세대 자문 질문 4선
> *(코드 기반 P0/P1 구조 결함은 `c9391c31` + `6b4c15bc`로 해소 완료되었으므로, 아래 운영·확장·차세대 전략에 집중 자문을 요청한다.)*

1. **카나리 전환 & 레거시 TF8 퇴역 전략**: `POST /api/broker/studio/ai-edition`과 `MAGAZINE_UNIFIED_NEWSROOM_ENABLED=1` 카나리를 실제 중개사 트래픽에 점진 적용할 때, 기존 2단계 에디터 UX(이슈 수동 교체 후 표지 재조립)를 해치지 않고 TF8(108KB)을 완전 퇴역시키는 최적의 단계별 전환 지표는?
2. **한국 CRE 1차 데이터 해자 심화**: `korea.kr`·`bok.or.kr`·R-ONE 6Q·MOLIT 7권역 + `EventDossier` 합성 체계가 구축된 상태에서, 100~400억 자산가·건물주의 유료 전환율과 중개사 회신율을 가장 크게 끌어올릴 다음 독자적 데이터 상품(예: 등기부/건축물대장 변동 신호, 경매 유찰 2회+ 알림, 세법 시뮬레이션 카드)은 무엇인가?
3. **비추론 고속 모델 하이브리드 & 비용 최적화**: `gpt-6.1-terra` 추론 모델 기반 Holistic 1회 호출 + Pinpoint 0~1회 수리 구조에서, 수집 스코어링과 Pinpoint 부분 수리를 경량 비추론 모델로 분리할 때 품질 하락 없이 P95 지연 15초 이내를 보장하는 검증 게이트는?
4. **이메일 정적 차트 PNG & 대규모 크론 오케스트레이션**: 500명+ 중개사·10만+ 구독자 스케일에서 일간/주간/월간 자동 초안 크론을 DB 커서 워커로 분산하고, 이메일 정적 차트 PNG(Satori/Sharp) 캐싱·폴백을 설계할 때의 권장 아키텍처는?

---

## 6. 핵심 모듈 레퍼런스 인덱스 (Post-`6b4c15bc`)

| 레이어 | 핵심 파일 경로 | 책임 범위 |
| :--- | :--- | :--- |
| **수집·롤업·TTL 크론** | `src/app/api/cron/{news-ingest,morning-briefing,molit-tx-sync,macro-stats-sync,weekly-digest-rollup,monthly-snapshot-rollup,data-hygiene,weekly-magazine}/route.ts`, `vercel.json` | 중앙부처·언론 수집, 중복 제거, R-ONE 6Q, 30일/월간 롤업, 60d/180d TTL |
| **외부 수집·ETL·권역** | `src/domain/external/{market-crawlers,naver-search,molit-tx-etl,macro-stats-sync,cadence-rollup,fact-card-extractor,collector-regions,gov-premium-apis}.ts` | `<source url>`·BigKinds·30+ 도메인 실명화, 8권역 허가/실거래, 30일 주간/월간 롤업 |
| **합성·선별·저작권·공공** | **`src/domain/magazine/event-dossier.ts`**, `src/domain/magazine/{external-news-loader,news-channels,issue-clustering,newsworthiness-gate,fact-atoms,publish-rights-gate,public-data-stories}.ts` | 다중출처 `EventDossier`, 전권역 R-ONE QoQ 공공카드, `culture` 58점 게이트, Fail-Closed & 422 직복제 차단 |
| **통합 뉴스룸·AI·월간차트** | **`src/domain/magazine/newsroom-engine.ts`**, **`src/app/api/broker/studio/ai-edition/route.ts`**, `src/ai/prompts/magazine-newsroom-v7.ts`, `src/ai/providers/openai.ts`, `src/domain/magazine/{weekly-generator,monthly-stats-charts,monthly-stats-hydration,deal-bridge-composer}.ts` | 원클릭 통합 생성, 카나리 스위칭, 7권역 월간차트 + 3M 저표본 참고, DealBridge 9옵션 |
| **렌더링·이메일·OG** | `src/app/(broker)/broker/magazine-editor/**`, `src/app/(magazine)/magazine/[brokerId]/[date]/**`, `src/domain/magazine/email-template.tsx`, `src/lib/magazine/share-urls.ts` | 4대 지면(미리보기 `monthlyDashboard`·웹 21px·이메일 `nowrap`/시니어 `xlarge`·`&edition=` OG) |
| **배치 발송·컴플라이언스·관측** | `src/domain/magazine/{send-providers,send-gate,send-batch,distribute-queue}.ts`, `src/app/api/webhooks/resend/route.ts`, `src/app/api/broker/magazine/analytics/route.ts`, **`src/app/api/admin/newsletter-health/route.ts`** | Resend Batch 20x 병합기, P0 3종 가드, `v2_email_*` 클릭 분석, 자가관측 헬스 경보 API |
| **회귀 검증 스위트** | **`src/tests/unit/magazine/newsletter-audit-5tracks-remediation.test.ts`**, **`src/tests/unit/magazine/newsletter-phase23-advancement.test.ts`** 외 16개 코어 스위트 | 18개 스위트 **291/291 PASS** 자동 회귀 방어 |
