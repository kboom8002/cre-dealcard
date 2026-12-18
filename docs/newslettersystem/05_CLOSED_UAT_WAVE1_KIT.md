# CREDEAL 부동산 뉴스레터 1차 Closed UAT(Wave 1) 실행 키트

**문서 버전**: v1.0 (`e62901ac` 기준 사전 리허설 반영)
**작성일**: 2026-12-18 (KST)
**선행 문서**:
- [상용화 UAT 준비 상태 및 계획](./03_COMMERCIAL_UAT_READINESS_AND_PLAN.md)
- [사전 리허설 골든 테스트 계획](./04_PRE_UAT_GOLDEN_REHEARSAL_PLAN.md)

---

## 1. 확정된 1차 Closed UAT 운영 범위 및 정책

| 결정 항목 | 확정 내용 | 근거·구현 위치 |
|:---|:---|:---|
| **Wave 1 권역** | 검증률 상위 5대 권역 우선 개시: **`gbd`(강남·서초 18/18), `bundang`(분당·판교 18/18), `mapo`(마포·홍대·합정 18/18), `ybd`(여의도·영등포 18/18), `seoul_all`(서울 공통 18/18)** — 실DB **90/90 (100%)** | `g1-run-record.json` (`wave1Verified: 90/90`) |
| **Wave 2 보류 권역** | `seongsu`(18/18), `cbd`(17/18, 일간 `owner/negative` 미커버), `songpa`(16/18, 일간 `owner/positive`·`owner/negative` 미커버) → 공개 UAT 승격 시 편입 | 전체 DB `141/144` 검증 완료 |
| **미커버 조합 정책 (옵션 3)** | 타 권역(`seoul_all`)·직전 기간 폴백 금지. 스튜디오 기존 원고(`unitIssues`)를 덮어쓰지 않고 `blockedReason: "NO_VERIFIED_ENSEMBLE"`와 함께 **같은 권역·같은 기간의 검증된 대체 관점(alternatives)** 만 경고 배너로 제안 | `v10-alternative-combos.ts`, `assemble-edition/route.ts`, `edition-helpers.ts`, `useNewsletterCurationAndCharts.ts` |
| **2단계 UAT 일정** | G0/G1 사전 리허설 완료 → **1차 Closed UAT (중개인 1인 + 테스터 1인, 2~3일)** → 승격 게이트 충족 시 **공개 UAT (중개인 6~8인 + 독자 12~16인, 2주)** | Rule 81 준수 (LLM·개발자는 사람 참가자로 불인정) |
| **외부 고객 발송** | 리허설 기준 **`outboundCustomerMessagesSent = 0`**, Closed UAT 중에도 사전 등록된 시험 수신함(중개인 1인·테스터 1인)으로만 제한 | `send-gate.ts` + 시험 수신함 Allowlist |

---

## 2. 사전 리허설(G0·G1) 및 회귀 검증 실측 요약 (2026-12-18)

### 2.1 G0 오프라인 골든 리허설 (`g0-run-record.json`)
- **판정**: **`HOLD`** (`overallNote`: 기계 판정 위반 0건, 후보 정답 원천 대조 사람 서명이 남아 있어 `HOLD`)
- **기저 Build / 동결 해시**: `build: e62901ac`, `frozenHash: 052e218bbbe17d29feff8f4eb4c7fdc521305483c0ba95611fbc75d1d3277722`
- **실측 지표**:
  - 기저 검사: **42건 중 0건 실패** (`V-NL-01`~`V-NL-05`)
  - 변이(오류) 주입 탐지: **14/14건 제품 게이트 탐지** (`missedByProductGate: []`, `g0OnlyDetected: []`)
  - 실DB 검증본 전수 불변식 스캔: **121건 중 S0/S1 위반 0건** (`verified121S0S1Hits: 0`)
  - 저작권 원문 직인용/전제 방지: **`copyrightPass: true`**
- **리허설 중 발견·수정 완료한 결함**:
  - `src/lib/qa/v9-symmetric-invariants.ts`: `INV-01` 소수점 `조` ↔ `조 원` 표기 변형(`15.9조` ↔ `15조 9,000억`/`15조9천억`), 분할 통화(`1억 원, 5975만 원`) 및 `만원/억원` 무근거 수치 탐지 보강; `INV-10` `negative` 관점 카드의 회유·안심 종결(`충분합니다|좋겠습니다|유리합니다`) S1 차단 추가.

### 2.2 G1 스테이징 DB 조립·정책 리허설 (`g1-run-record.json`)
- **판정**: **`HOLD`** (대기 사유: 실수신함 4종 도착·예약·취소·수신거부 실측 및 중개인 1인 + 테스터 1인 무힌트 과업 실측)
- **대상 기간**: `daily: 2026-12-18`, `weekly: W51-2026`, `monthly: 2026-11`
- **실측 지표**:
  - Wave 1 커버리지: **`90/90 (100%)`** (`gbd 18`, `bundang 18`, `mapo 18`, `ybd 18`, `seoul_all 18`)
  - 100회 실시간 조립 성능: **`p50 = 1.073ms`, `p95 = 3.626ms` (< 1,000ms), `max = 41.965ms`**, **`maxLlmCalls = 0`**
  - 승인 계약(`evaluateNewEditionApprovalContract`) 통과: **`8/8 (100%)`**
  - 옵션 3 실DB 검증: DB 미존재 조합(`daily/songpa/owner/positive`, `daily/songpa/owner/negative`, `daily/cbd/owner/negative`)에서 `strictEnsembleNull: true` 확인 및 동일 권역·기간 대체 조합 정상 제안 (`option3AllValid: true`)
  - 교차 권역·교차 기간 오염 차단: **`mismatchBlocksPass: true`**
  - 외부 발송: **`outboundCustomerMessagesSent = 0`**
- **리허설 중 발견·수정 완료한 결함**:
  - `src/domain/magazine/v10-realtime-assembler.ts`: 스냅샷 폴백(`unitIssues.length === 0` 또는 `s0Count > 0`) 경로에서 `field_broker`/`yield_focused` 말투 적용 시 `fitAdviceToRemainingBudget(..., maxTotalChars: 96)`이 생략돼 98~102자로 초과하던 결함을 `styleSnapshotIssueWithBudget` 헬퍼 도입으로 수정(수정 전 `5/8` → 수정 후 `8/8` 통과).

### 2.3 화이트박스·배달(Delivery)·Repo Kit 검증
- **Vitest**: **16개 파일 / 229 tests passed (0 failed)** (`src/tests/r22/**`, `v9-editorial-invariant-suite.test.ts`, `v10-ensemble-batch-and-assembler.test.ts`, `live-pipeline-v2-l0-linter.test.ts`, `monthly-charts-and-inbox-tiers.test.tsx`, `email-template.test.ts`, `send-distribute.test.ts`, `send-gate.test.ts`, `send-sid-link.test.ts`, `unsubscribe-route.test.ts`, `wave73b-dispatch-worker.test.ts`).
- **R2.2 Repo Kit 무결성**: `check-pack.cjs`, `check-r2.cjs`, `check-r22.cjs` 모두 `PASS` (`tests/all-acceptance.json`의 `108 NOT_RUN` 제품 케이스 중 실수신함·사람 검수 영역은 아래 1차 Closed UAT에서 실측).

### 2.4 현재 남아 있는 `HOLD` 항목 (Closed UAT에서 해소)
1. **`[HOLD-1]` 원천 문서 사람 대조 서명**: §4.2의 `GR-01`~`GR-06` 근거 원문과 출력 수치 일치 여부 서명 (`sourceVerified: false` → `true`).
2. **`[HOLD-2]` 시험 수신함 4종 실측**: Gmail(PC/모바일), 네이버 메일, Outlook, Apple Mail(iOS)에서 발송·도착·렌더링·원클릭 수신거부(`POST /unsubscribe`)·리드 링크(`slk.*`) 실측.
3. **`[HOLD-3]` 중개인 1인 + 테스터 1인 무힌트 과업 실측**: 운영자 개입·조작 힌트 없이 아래 과업지 수행 및 시간·오류율·선호도 기록.

---

## 3. 참가자용 무힌트 과업지 (진행자 안내 금지)

> 진행 규칙: 참가자에게 버튼 위치·입력값·기대 결과를 미리 알려주지 않습니다. 막힐 경우 화면 문구만 다시 읽어보도록 안내하고, 막힌 지점과 소요 시간을 기록합니다.

### 3.1 중개인 1인 과업지 (목표: 1호 조립·편집·승인·시험발송 ≤ 5분)

| 번호 | 과업 (참가자에게 그대로 전달하는 한 문장) | 기록할 관찰 항목 |
|:---:|:---|:---|
| **B-1** | "이번 주 고객에게 보낼 관심 권역(`강남·서초`, `분당·판교`, `마포·홍대`, `여의도·영등포`, `서울 공통` 중 하나)을 골라 일간호 뉴스레터 초안을 불러오세요." | 첫 선택부터 초안 표시까지 소요 시간, 오류 여부 |
| **B-2** | "고객 눈높이에 맞게 말투나 큰글씨 보기 옵션을 한 번 바꿔보고, 마음에 드는 제목이나 코멘트를 한 곳 손질해 승인 가능한 상태로 만드세요." | 말투/큰글씨 변경 즉시 반영 여부, 승인 차단 발생 여부 |
| **B-3** | "잠실·송파 권역의 건물주 관점(긍정 또는 보수)처럼 아직 준비되지 않은 조합을 한 번 불러와 화면에 나오는 안내대로 처리해 보세요." | 기존 작성 중인 원고가 사라지지 않고 유지되는지, 안내 문구를 보고 다른 관점으로 전환할 수 있는지 |
| **B-4** | "본인(또는 배정된 테스터)의 시험 수신함으로 발송 예약을 걸었다가 바로 취소한 뒤, 즉시 시험 발송 1건만 보내 보세요." | 예약·취소·즉시 발송 동작 및 실제 시험 수신함 외 고객 발송 `0건` 유지 |
| **B-5** | "미리보기 화면에서 모바일 폭이 깨지지 않는지 확인하고, 본문 내 매물 링크를 눌러 연결 상태를 확인하세요." | 390px/큰글씨 줄바꿈 깨짐 여부, 리드 추적 링크(`slk.*`) 정상 이동 |

### 3.2 테스터 1인(수신자) 과업지

| 번호 | 과업 (참가자에게 그대로 전달하는 한 문장) | 기록할 관찰 항목 |
|:---:|:---|:---|
| **R-1** | "받은 메일함에서 뉴스레터를 열어 5초 안에 오늘 핵심 내용이 무엇인지 말해 주세요." | 표지·브리핑 3줄 가독성, 5초 내 핵심 파악 성공 여부 |
| **R-2** | "모바일(390px) 화면과 큰글씨 설정에서 제목·수치·차트·매물 카드가 잘리거나 겹치는 곳이 있는지 훑어보세요." | Gmail·네이버·Outlook·iOS 중 사용 환경, 시각 깨짐(`0건` 기준) |
| **R-3** | "뉴스레터에 나온 숫자와 아래 출처 표기를 보고, 실제 고객에게 보내도 믿을 만한 내용인지 표시해 주세요." | 사실성·신뢰도(1~5점), 어색한 표현·과장 여부 |
| **R-4** | "추천 매물(또는 관심 자산) 링크를 하나 눌러 상세 페이지까지 자연스럽게 넘어가는지 확인하세요." | 랜딩 페이지 정상 표시, 404/권한 오류 없음 |
| **R-5** | "메일 맨 아래의 '수신거부'를 눌러 해지한 뒤, 추가 시험 발송 시 실제로 메일이 오지 않는지 확인하세요." | 원클릭 수신거부 성공 여부, 재발송 차단 확인 |

---

## 4. 진행자 채점표 및 GR-01~GR-06 원천 대조 서명표

### 4.1 진행자 실측 채점표

| 지표 | 목표 기준 (Wave 1 → 공개 UAT) | 중개인 1인 실측 | 테스터 1인 실측 | 판정 (`PASS`/`FAIL`) |
|:---|:---|:---:|:---:|:---:|
| 1호 생성~편집~승인 소요 시간 | **≤ 5분** (초안 조립 p95 < 1초) | ___분 ___초 | - | [ ] |
| 치명 결함 (S0 사실/법률·권역 혼입) | **0건** | ___건 | ___건 | [ ] |
| 1줄·카드 깨짐/유실 (`390px`·`21px`) | **0건** | ___건 | ___건 | [ ] |
| 미커버 조합(옵션 3) 원고 보존률 | **100%** (원고 유실 0건) | ___% | - | [ ] |
| 시험 수신함 도착 · 수신거부 차단 | **도착 100% / 차단 100%** | - | [ ] 도착 / [ ] 차단 | [ ] |
| 발행 가치/선호도 (5점 척도) | **≥ 4.0 / 5.0 (70% 이상 호감)** | ___ / 5.0 | ___ / 5.0 | [ ] |

### 4.2 GR-01~GR-06 후보 정답 원천 문서 대조 서명표 (`HOLD-1` 해소용)

> 사용법: `docs/credeal-phase1-r22-results/2026-12-18-golden-rehearsal-g0/frozen-editions.json`을 열어 각 사례의 숫자와 출처를 아래 1차 원천과 직접 대조한 뒤 서명합니다.

| Case ID | 조합 (`cadence/region/role/stance`) | 기준 기간 | 1차 대조 원천 (`g0-run-record.json` 기준) | 대조 결과 | 확인자 · 서명 일시 |
|:---:|:---|:---:|:---|:---:|:---|
| **GR-01** | `daily/gbd/buyer/positive` | `2026-12-18` | 아주경제 2026-12-16 · 한국은행 ECOS 817Y002 2026-12-17/12-11 · 한국부동산원 R-ONE 2026년 3분기 | [ ] 일치 / [ ] 불일치 | |
| **GR-02** | `daily/bundang/owner/positive` | `2026-12-18` | 한국부동산원 R-ONE 2026년 3분기 · 한국은행 ECOS 817Y002 | [ ] 일치 / [ ] 불일치 | |
| **GR-03** | `weekly/seongsu/buyer/neutral` | `W51-2026` | 땅집고(디비리츠) 2026-12-16 · 한국부동산원 R-ONE 2026년 3분기 · 국회예산정책처 나보포커스 제187호 | [ ] 일치 / [ ] 불일치 | |
| **GR-04** | `weekly/songpa/owner/negative` | `W51-2026` | 매일일보 2026-12-10(서울시 12-09 심의) · 한국부동산원 R-ONE 2026년 3분기 · OECD Revenue Statistics 2026 | [ ] 일치 / [ ] 불일치 | |
| **GR-05** | `monthly/gbd/buyer/negative` | `2026-11` | 국토교통부 실거래 공개자료(자체 집계) · 한국은행 ECOS 기업대출금리·기준금리 · 한국부동산원 R-ONE 2026년 3분기 | [ ] 일치 / [ ] 불일치 | |
| **GR-06** | `monthly/ybd/owner/neutral` | `2026-11` | 국토교통부 실거래 공개자료(자체 집계) · 한국은행 ECOS · 한국부동산원 R-ONE 2026년 3분기 | [ ] 일치 / [ ] 불일치 | |

---

## 5. Closed UAT 3일간 크론 및 배치 운영 점검표

| 일차 | 확인 항목 | 확인 방법 · 합격선 | 결과 |
|:---:|:---|:---|:---:|
| **Day 1** | 일간 앙상블 자동 배치 완료 & Wave 1 5권역(30조합) `verified` 유지 | `newsletter-golden-rehearsal-g1.ts` 또는 DB 조회 (`gbd/bundang/mapo/ybd/seoul_all` 100%) | [ ] |
| **Day 1** | 시험 수신함 Allowlist 격리 (실고객 `outboundCustomerMessagesSent = 0`) | 발송 로그(`magazine_dispatch_logs`) 대상자 2인 외 `0건` 확인 | [ ] |
| **Day 2** | 2일차 일간 크론 신선 기사(`72h` 이내) 반영 및 S0/S1 회귀 `0건` | `v9-symmetric-invariants` / DB `s0_violations = 0` 확인 | [ ] |
| **Day 2** | 중개인 1인 + 테스터 1인 무힌트 과업(B-1~B-5, R-1~R-5) 실측 완료 | 채점표·원천 서명표 작성 완료 | [ ] |
| **Day 3** | 주간(`W51`)/월간(`2026-11`) 차트 무결성 및 Wave 2(`songpa`/`cbd` 미커버 3건) 보완 여부 점검 | `monthlyCharts` 2종 실측치 정상 + 잔여 결함 P0/P1 조치 | [ ] |

---

## 6. 공개 UAT 승격 게이트 (Wave 1 → Public UAT)

아래 **5가지 조건을 모두 `PASS`** 해야만 2단계 공개 UAT(중개인 6~8인 + 독자 12~16인, 2주)로 승격합니다.

1. **치명 결함 `0건`**: 3일간 S0(수치 왜곡·오귀속·법적 단정·권역 혼입) 및 S1 계약 위반 `0건`.
2. **원천 서명 `6/6` 완료**: §4.2의 `GR-01`~`GR-06` 전원 사람 대조 서명 완료(`sourceVerified = true`).
3. **시험 수신함 4종 `100%`**: Gmail·네이버·Outlook·iOS Mail 중 가용 시험 수신함 전수 도착, 390px/21px 깨짐 0건, 예약/취소/수신거부(`POST /unsubscribe` + 재발송 차단) 100% 동작.
4. **중개인 소요 시간 `≤ 5분`**: 중개인 1인의 1호 조립·편집·승인·시험 발송 전 과정 `≤ 5분` 달성 및 옵션 3 동작 시 기존 원고 유실 `0건`.
5. **독립 사람 판정 원칙(Rule 81)**: LLM·구현자 자가 채점이 아닌 실제 중개인 1인 + 테스터 1인의 서명 기록이 존재할 것.
