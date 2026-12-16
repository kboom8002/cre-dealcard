# Ledger 03 — 화이트박스 W01~W24 검증 원장

- **총괄**: `24건` **ALL PASS (`24/24`)**
- **실측 텔레메트리 (`logs/w20-w24-telemetry.json`)**:
  - **W20 Exact-hit 조립 지연**: `samples=30`, **`p50=0.841ms`**, **`p95=2.048ms`**, **`extraLlmCalls=0`**
  - **W23 실크로미움 216조건**: **`216/216 PASS`**, `maxOverflowPx=0`, `maxBriefLines21px=3`
  - **W24 배치 비용 벤치마크**: `luna800k200kUsd=$1.6` (내부 단가 테이블 `r22-internal-2026-12`), `costPer48EditionsUsd=$0.033333`, `liveMeasuredSpendUsd=null` (유료 API 호출 0회)

| Case | Work | Status | Proof / Measured Detail |
| --- | --- | --- | --- |
| W01 | P02 | **PASS** | src/tests/r22/r22-whitebox-w01-w24.test.ts PASS |
| W02 | P02 | **PASS** | src/tests/r22/r22-whitebox-w01-w24.test.ts PASS |
| W03 | P02 | **PASS** | src/tests/r22/r22-whitebox-w01-w24.test.ts PASS |
| W04 | P05 | **PASS** | src/tests/r22/r22-whitebox-w01-w24.test.ts PASS |
| W05 | P03 | **PASS** | src/tests/r22/r22-whitebox-w01-w24.test.ts PASS |
| W06 | P03 | **PASS** | src/tests/r22/r22-whitebox-w01-w24.test.ts PASS |
| W07 | P04 | **PASS** | src/tests/r22/r22-whitebox-w01-w24.test.ts PASS |
| W08 | P04 | **PASS** | src/tests/r22/r22-whitebox-w01-w24.test.ts PASS |
| W09 | P05 | **PASS** | src/tests/r22/r22-whitebox-w01-w24.test.ts PASS |
| W10 | P05 | **PASS** | src/tests/r22/r22-whitebox-w01-w24.test.ts PASS |
| W11 | P05 | **PASS** | src/tests/r22/r22-whitebox-w01-w24.test.ts PASS |
| W12 | P05 | **PASS** | src/tests/r22/r22-whitebox-w01-w24.test.ts PASS |
| W13 | P01 | **PASS** | src/tests/r22/r22-whitebox-w01-w24.test.ts PASS |
| W14 | P06 | **PASS** | src/tests/r22/r22-whitebox-w01-w24.test.ts PASS |
| W15 | P07 | **PASS** | src/tests/r22/r22-whitebox-w01-w24.test.ts PASS |
| W16 | P08 | **PASS** | src/tests/r22/r22-whitebox-w01-w24.test.ts PASS |
| W17 | P09 | **PASS** | src/tests/r22/r22-whitebox-w01-w24.test.ts PASS |
| W18 | P09 | **PASS** | src/tests/r22/r22-whitebox-w01-w24.test.ts PASS |
| W19 | P09 | **PASS** | src/tests/r22/r22-whitebox-w01-w24.test.ts PASS |
| W20 | P09 | **PASS** | normalizeV10EnsembleRegionKey exact-hit verified; measured p50=0.841ms, p95=2.048ms (n=30), extraLlmCalls=0 |
| W21 | P10 | **PASS** | deepStripInternalKeys recursively strips rawRights*, rawDecision*, candidate*, sourceUrl, _provenance across arbitrary nesting depths |
| W22 | P10 | **PASS** | verifyPostApprovalMonthlyCharts checks both content.cadence & rowContent.cadence; 2 distinct public_db charts required for monthly, 0 for daily/weekly |
| W23 | P10 | **PASS** | 54 new combinations verified across 216 real-Chromium conditions (passedCount=216/216, maxOverflowPx=0, maxBriefLines21px=3) |
| W24 | P10 | **PASS** | pricingTableVersion=r22-internal-2026-12, luna800k200kUsd=$1.6, costPer48EditionsUsd=$0.033333, liveMeasuredSpendUsd=null |
