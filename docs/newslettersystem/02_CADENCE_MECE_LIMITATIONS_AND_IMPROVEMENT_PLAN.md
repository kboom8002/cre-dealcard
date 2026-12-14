# CRE DealCard 일간·주간·월간 뉴스레터 한계점 MECE 분석 및 근본 개선 방안 (Post-Track 2 v2.1)

> **문서 성격**: [01_NEWSLETTER_PIPELINE_AUDIT_FOR_EXTERNAL_LLM.md](./01_NEWSLETTER_PIPELINE_AUDIT_FOR_EXTERNAL_LLM.md)의 **1차 5대 보완(`c9391c31`) + 2차 패키지 A~D(`6b4c15bc`) + 운영 실측 핫픽스(`8f754f51`) + Track 2 마무리(`54f99cdd`) 기준** 감사 결과를 바탕으로, **일간(Daily)·주간(Weekly)·월간(Monthly)** 뉴스레터의 20개 MECE 한계점 해소 결과와 차세대 스케일 로드맵을 정리한 기준 문서.
> - **기준 시점**: `2026-12-14` (`main` 커밋 `54f99cdd` 기준 · `npx tsc --noEmit` 0 errors · Track 2 + 회귀 Vitest 254/254 PASS · 운영 Supabase DDL 2건 적용 + Vercel Production 카나리 ON)
> - **MECE 스코어카드 진화**:
>   - 1차 감사(`99cd62d4`): ✅ 완료 0 · 🟡 부분 해소 0 · 🔴 미해소 **20**
>   - 1차 보완(`c9391c31`): ✅ 완료 7 · 🟡 부분 해소 9 · 🔴 미해소 **4**
>   - 2차 고도화(`6b4c15bc`): ✅ 완료 13 · 🟡 부분 해소 7 · 🔴 미착수 **0**
>   - **운영 실측 + Track 2 (`8f754f51` + `54f99cdd`)**: **✅ 완전 해소 15 · 🟡 차세대 스케일/퇴역 잔여 5 · 🔴 미착수 0**

---

## 0. MECE 분석 프레임워크 (2차원 직교 분해)

모든 한계점과 해결책을 **수직 5개 파이프라인 축(Axis A~E)** × **수평 4개 주기 스코프(공통 X · 일간 D · 주간 W · 월간 M)**로 직교 분해한다.

| 수직 축 (Pipeline Layer) | 배타적 책임 경계 | 핵심 질문 |
| :--- | :--- | :--- |
| **Axis A. 데이터 공급 · 신선도 · 권역/채널** | 크론 수집, 공공 API, DB 스키마, 권역/채널 분류, 롤업·TTL | 일간·주간·월간 원재료가 전 권역·5채널에 제때 쌓이는가? |
| **Axis B. 저작권 방화벽 · 팩트 구조화 · 합성** | `licenseKind`, `fact_atoms`, 다중 출처 `EventDossier`, 복제 차단, 공공 오리지널화 | 저작권 침해 0%를 지키면서 단건 요약이 아닌 종합 팩트를 공급하는가? |
| **Axis C. AI 편집 · 주기 차별화 · 품질 검증** | 프롬프트, 모델 라우팅, 단일 엔진 카나리, L0 검증, Pinpoint 교정 | 일간/주간/월간이 서로 복붙되지 않고 1~2회 호출로 A급 문체를 내는가? |
| **Axis D. 멀티서피스 지면 렌더링 · 에디터 UX** | 미리보기·웹뷰어·이메일 HTML·OG/카카오, 시니어 큰글씨, 차트/UX | 4개 지면이 동일한 데이터·품질·시인성으로 고객에게 도달하는가? |
| **Axis E. 발송 · 컴플라이언스 · 관측/피드백** | Resend Batch 20x, KISA/DOI/수신주기, 웹훅 분석, 헬스 경보 | 법적 위반 0%로 대규모 발송하고 수집·발송 이상을 즉시 감지하는가? |

---

## 1. 일간 / 주간 / 월간 뉴스레터 한계점 MECE 최종 현황 (Post-`6b4c15bc`)

### 1.1 횡단(Cross-Cadence) 항목 (`L-X1 ~ L-X5`)

| ID | 축 | 상태 | 항목명 | 완료된 구현 (`c9391c31` + `6b4c15bc`) | 최종 잔여 과제 (운영/DDL/Phase 3 후반) |
| :--- | :---: | :---: | :--- | :--- | :--- |
| **`L-X1`** | **A** | **🟡 부분 해소** | 권역 체계 & TTL · 공급 균형 | **월간 차트 7권역 확장(`songpa_gangdong`·`bundang_pangyo`)**, `gov-premium-apis` 8권역 오염 차단, `data-hygiene` 60일/180일 TTL, 언론사 도메인 사전 30+ | `broker-preferences.ts`(용산=`cbd`)의 완전 단일화 및 배포 후 실DB 권역별 유입 균형 관측(`/api/admin/newsletter-health`) |
| **`L-X2`** | **B** | **✅ 완료** | 저작권 Fail-Closed & 다중 출처 합성 | Fail-Closed 방화벽 · 10어절 422 하드블록 · 중앙부처 KOGL-1 3종 피드 · `<source url>` 실명화 · **`EventDossier` 다중 출처 합성기** 완료 | *(선택 최적화)* 수집 시 `scoreNewsChunk` LLM 스니펫 평가 축소 |
| **`L-X3`** | **C** | **🟡 부분 해소** | 단일 Holistic 엔진 & 추론 비용 | `newsroom-engine.ts` · 일반화 v7 · 소형 추론 토큰 캡 · DealBridge 9풀옵션 · **`ai-edition` API + 에디터 `[이슈까지 한 번에 쓰기]` UI + Vercel Production `MAGAZINE_UNIFIED_NEWSROOM_ENABLED=1` 카나리 ON (`54f99cdd`)** | 카나리 운영 트래픽 검증 후 레거시 TF8(108KB) 퇴역 + 비추론 고속 모델 티어 분리 |
| **`L-X4`** | **D** | **✅ 완료** | 4대 지면 패리티 & 에디터 배선 | 21px 통일 · `audienceRole`/`toneAck`/`brokerRegNumber`/`&edition=` OG · **에디터 `monthlyDashboard` 미리보기** · **이메일 `nowrap` + 시니어 `xlarge`** 완료 | *(Phase 3 후반)* 이메일·OG 정적 차트 PNG 엔드포인트(`/api/og/magazine/chart`) |
| **`L-X5`** | **E** | **✅ 완료** | 컴플라이언스 · 웹훅 · 자가관측 | `CADENCE_DOWNGRADED`·`ALREADY_SENT_TODAY`·`consentDate` · Resend `broker_user_id`/`v2_email_*` 클릭 · **`GET /api/admin/newsletter-health` 경보 API** 완료 | *(선택 확장)* 관리자 헬스 API의 Slack/이메일 푸시 웹훅 연결 |

### 1.2 일간(Daily) 항목 (`L-D1 ~ L-D5`)

| ID | 축 | 상태 | 항목명 | 완료된 구현 (`c9391c31` + `6b4c15bc`) | 최종 잔여 과제 |
| :--- | :---: | :---: | :--- | :--- | :--- |
| **`L-D1`** | **A** | **✅ 완료** | 일간 신선도 & 중복 수집 제거 | `?cadence=` 전파(35일 누수 해소), **`morning-briefing` 중복 크롤링 제거**, **일간 48~72h 우선 신선도 가중치** 적용 | — |
| **`L-D2`** | **B** | **✅ 완료** | 중앙부처 KOGL-1 1차 소스 | HTTP 200 실측 검증된 `korea.kr`·`bok.or.kr` 공식 피드 3종 직연동 + **`allowOfficialTitleStub` 핫픽스(`8f754f51`) → 48h `official_kogl1` `3.3% → 10.8%`(한은·정책브리핑 신규 6건, `KOGL1_LOW_RATIO` 경보 해소)** | — |
| **`L-D3`** | **C** | **🟡 부분 해소** | 일간 생성 격리·중복배제 vs 자동 크론 | 월간 차트 격리 · 교차 호 중복 배제 · `[brokerId]` 422 게이트 · `ai-edition` 일간 지원 완료 | `morning-briefing` 08:00 크론의 일간 초안(`needs_review`) 자동 생성 확장 |
| **`L-D4`** | **D** | **✅ 완료** | 일간 카피·역할 일관화 | `confirm`/`unsubscribe` `"주간 매거진"` → `"정기 부동산 매거진"` 중립화, `audienceRole` 전 구간 전달 | *(선택 UX)* 일간 전용 초경량 60초 스캔 카드 뷰 |
| **`L-D5`** | **E** | **✅ 완료** | 일간 피로도·하향·당일중복 가드 | `CADENCE_DOWNGRADED` + `ALREADY_SENT_TODAY` 동기/비동기 양쪽 100% 복구 + **`magazine_dispatch_logs.kind` 5주기 CHECK 확장 운영 DDL 적용 완료(`54f99cdd`)** | — |

### 1.3 주간(Weekly) 항목 (`L-W1 ~ L-W5`)

| ID | 축 | 상태 | 항목명 | 완료된 구현 (`c9391c31` + `6b4c15bc`) | 최종 잔여 과제 |
| :--- | :---: | :---: | :--- | :--- | :--- |
| **`L-W1`** | **A** | **✅ 완료** | 주간 롤업 소비 & 30일 신고시차 보완 | `weekly_market_digests` 확장 소비 + **`txCount30d` 누적/고액 신고 하이라이트** 추가(14일 0건 권역 공백 해소) | — |
| **`L-W2`** | **B** | **✅ 완료** | 다중 출처 사건 합성 (`EventDossier`) | **`event-dossier.ts` 신설**: 복수 출처 교차 수치(`confirmedMetrics`) + 매체별 고유 각도(`uniqueAngles`) 합집합 메모를 `ai-news-cluster`·`newsroom-engine`에 상시 주입 | — |
| **`L-W3`** | **C** | **✅ 완료** | 5채널 균형 & 크론 품질 | `culture_lifestyle` 58점 전용 루브릭 + **`get_stratified_news_pool` 라운드로빈(`ch_rn ASC`) 운영 DB 적용 완료(상위 5/10슬롯 5채널 교대 배치 실측)** + **Vercel Production 카나리 ON (`54f99cdd`)** | — |
| **`L-W4`** | **D** | **✅ 완료** | 주간 지면·코멘트·스타일 메모리 | 매물 코멘트 `KoreanSafeText` + `line-clamp-2`, `issues` 스타일 메모리 갱신 통일 | *(경미)* 첫 발행 시 초안 날짜 스냅 드리프트 정책 검토 |
| **`L-W5`** | **E** | **🟡 부분 해소** | 비동기 개인화 & 주간 크론 스케일 | 비동기 워커 `personalizedInsert` + **Resend Batch 20x** 완료 | `/api/cron/weekly-magazine` DB 커서 청크 워커 전환(중개사 500명+ 대비) |

### 1.4 월간(Monthly) 항목 (`L-M1 ~ L-M5`)

| ID | 축 | 상태 | 항목명 | 완료된 구현 (`c9391c31` + `6b4c15bc`) | 최종 잔여 과제 |
| :--- | :---: | :---: | :--- | :--- | :--- |
| **`L-M1`** | **A** | **✅ 완료** | 월간 스냅샷·R-ONE 6Q·SEMAS 7권역 | 스냅샷 `rental_series` 7/7 전수 적재 · R-ONE 133건(`2026 Q2/Q3`, 27권역) · 저표본 3M 참고 · 1,500캡 + **`SEMAS` `signguCd` 5자리 + `raw_meta` 핫픽스(`8f754f51`) → 7/7 권역 전수 적재(`persisted=236`, `SEMAS_ZERO_ROWS` 경보 해소)** | *(선택)* MOLIT 13개월 장기 백필 |
| **`L-M2`** | **B** | **✅ 완료** | 공공 1차 시계열 전 권역 오리지널화 | `public-data-stories` 프로덕션 편입 + **CBD·분당/판교 확장 + R-ONE QoQ 전분기 대비 비교** 완료 | *(선택 확장)* 국세청 세법 기준표 기반 `tax_wealth` 공공 카드 추가 |
| **`L-M3`** | **C** | **🟡 부분 해소** | 월간 전용 분기 & 7권역 차트 | `weekly-generator` `monthly` 분기 정상화 · **월간 차트 7권역 확장** · `isLowSampleMonthlyTx` 배선 완료 | 자동 월간 생성 크론(`/api/cron/monthly-magazine`) 신설 |
| **`L-M4`** | **D** | **✅ 완료** | 월간 3지면(`series`·점검표·`reb_core3`) 정합 | 이메일 `series`/`readingGuide`/`monthlyDashboard`/`taxClinic` 수화 · `reb_core3` 복구 · **에디터 `monthlyDashboard` 미리보기** 완료 | *(Phase 3 후반)* 이메일·OG 정적 차트 PNG 임베드 |
| **`L-M5`** | **E** | **✅ 완료** | 대량 발송 20x & 시니어 이메일 | **Resend Batch API (`/emails/batch`, 25건 동시 웨이브, ~20,000통/h)** + **시니어 큰글씨 이메일(`fontScale: 'xlarge'`, 19~26px)** 완료 | — |

---

### 1.5 3주기 × 5축 MECE 최종 히트맵 매트릭스 (Post-`54f99cdd`)

> 범례: **✅ 완전 해소 (15건)** · **🟡 차세대 스케일/퇴역 잔여 (5건)** · **🔴 미착수 (0건)**

| 파이프라인 축 | 공통 (X) | 일간 (Daily) | 주간 (Weekly) | 월간 (Monthly) |
| :--- | :---: | :---: | :---: | :---: |
| **A. 공급·신선도·권역** | 🟡 `L-X1` *(7권역·기아0건 ✅ / 용산정렬)* | ✅ `L-D1` *(72h·중복제거 완료)* | ✅ `L-W1` *(롤업·30일신고 완료)* | ✅ `L-M1` *(SEMAS 7/7·R-ONE 27권역·rental 7/7 완료)* |
| **B. 저작권·팩트·합성** | ✅ `L-X2` *(Fail-Closed·422·Dossier 완료)* | ✅ `L-D2` *(중앙부처 KOGL-1 10.8% 완료)* | ✅ `L-W2` *(다중출처 EventDossier 완료)* | ✅ `L-M2` *(전권역 R-ONE QoQ 완료)* |
| **C. 편집·생성·검증** | 🟡 `L-X3` *(원클릭UI·카나리ON ✅ / TF8 퇴역)* | 🟡 `L-D3` *(격리·중복배제 ✅ / 자동크론)* | ✅ `L-W3` *(5채널 라운드로빈 DDL·카나리 완료)* | 🟡 `L-M3` *(7권역·monthly분기 ✅ / 월간크론)* |
| **D. 지면·UX·멀티서피스** | ✅ `L-X4` *(4지면·21px·점검표 완료)* | ✅ `L-D4` *(카피·역할 일관화 완료)* | ✅ `L-W4` *(코멘트·스타일메모리 완료)* | ✅ `L-M4` *(이메일수화·점검표·`reb_core3` 완료)* |
| **E. 발송·컴플라이언스·관측** | ✅ `L-X5` *(법적3종·웹훅·헬스API 완료)* | ✅ `L-D5` *(수신하향·당일중복·5주기DDL 완료)* | 🟡 `L-W5` *(개인화·Batch ✅ / 커서크론)* | ✅ `L-M5` *(Batch 20x·시니어이메일 완료)* |

---

## 2. 남은 5개 차세대 스케일 · 자동화 로드맵 (Deploy/DDL 100% 완료)

| 단계 | 상태 / 시점 | 포함 과제 | 완료 기준 (DoD) |
| :--- | :---: | :--- | :--- |
| **Deploy & Verify (`8f754f51`)** | **✅ 완료** | 운영 배포 + 크론 실측 → SEMAS 7/7 권역 전수 적재(`persisted=236`) · R-ONE 133건(`2026 Q2/Q3`) · `rental_series` 7/7 · 48h 7대 권역 기아 0건 · `official_kogl1` **10.8%** 돌파(`SEMAS_ZERO_ROWS`·`KOGL1_LOW_RATIO` 경보 해소) | 운영 실측 PASS |
| **Track 2: Canary & DDL (`54f99cdd`)** | **✅ 완료** | ① Supabase 운영 DDL 2건 적용(`get_stratified_news_pool` 라운드로빈 5채널 실측 + `magazine_dispatch_logs.kind` 5주기 확장), ② 에디터 **`[이슈까지 한 번에 쓰기]`**(`POST /api/broker/studio/ai-edition`) + 원클릭 Undo UI 연결, ③ Vercel Production `MAGAZINE_UNIFIED_NEWSROOM_ENABLED=1` 카나리 활성화 | Track 2 254/254 PASS · 운영 DB 적용 완료 |
| **Co-Evolution v8 R1** | **🚀 착수 중** | 실 Supabase 최신 데이터(SEMAS 7/7 · R-ONE 27권역 · KOGL-1 10.8% · 라운드로빈 · `EventDossier`) 기반 Production-Direct 8종 홀드아웃(송파·분당·시니어 이메일 포함) 3대 프론티어 위원회 감사 | 정족수 평균 85~90점+ 달성 및 레거시 TF8 퇴역 판단 |
| **Scale & Visual (Phase 3 후반)** | **2~4주** | ① 일간(`morning-briefing` 08:00)·월간(`/api/cron/monthly-magazine`) 자동 초안 크론 신설 + `weekly-magazine` DB 커서 워커 전환(중개사 500명+ 무중단), ② 이메일·OG용 서버사이드 정적 차트 PNG(`/api/og/magazine/chart`), ③ 비추론 경량 모델 하이브리드 티어링 + `broker-preferences.ts` 용산 정렬 | 중개사 500명+ 크론 스킵 0건, 이메일/OG 실차트 시각화, 호당 생성 지연 15초 이내 |

---

## 3. 외부 LLM 아키텍처 리뷰용 핵심 질문 4선 (Post-`6b4c15bc`)

1. **`POST /api/broker/studio/ai-edition` 카나리 → 레거시 TF8(108KB) 퇴역 전환 UX**: 중개사의 개별 이슈 수동 교체 자유도를 유지하면서 2단계(`ai-news-cluster` + `ai-draft`)를 1회 통합 생성(`newsroom-engine.ts`)으로 매끄럽게 수렴시키는 최적의 UI/상태 전환 패턴은?
2. **`EventDossier` 합성 품질 극대화**: 다중 출처 교차 수치(`confirmedMetrics`)와 매체별 고유 각도(`uniqueAngles`)가 `dossierMemo`로 투입되는 현재 구조에서, 저작권 0% 복제를 유지하면서 A급 경제지 수준의 서사적 인사이트를 끌어내기 위한 프롬프트·검증 개선 포인트는?
3. **고액 자산가·건물주 전용 독자적 1차 데이터 해자**: `korea.kr`·`bok.or.kr`·R-ONE 6Q·MOLIT 7권역 외에 한국 상업용 빌딩 실무에서 중개사 회신율을 가장 크게 높일 수 있는 다음 1차 공공/데이터 카드 3종은?
4. **이메일 정적 차트 PNG + 500명+ 커서 기반 자동 크론 오케스트레이션**: Vercel Serverless 60~300초 제약 하에서 일간/주간/월간 자동 초안 생성과 정적 차트 PNG 캐싱을 최소 인프라 복잡도로 운영하는 권장 패턴은?
