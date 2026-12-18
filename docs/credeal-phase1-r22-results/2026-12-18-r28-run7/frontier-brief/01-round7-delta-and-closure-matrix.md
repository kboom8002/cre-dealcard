# CRE DealCard Round 7 (v10.6.2 → v10.6.4) Delta & Closure Matrix

- **Audited Production Commit**: `964b77d9` (v10.6.4 — includes `14e7d4d1` v10.6.2, `088e0d56` v10.6.3, and `964b77d9` v10.6.4; Round 6 baseline: `60fdb64e`)
- **Live Pilot Executed At**: 2026-12-18 10:18:17 KST
- **Trajectory (Round 1 → Round 6 → Round 7)**:
  - Round 1 (`f883219d`): 3-Model Mean `2.87 / 5.00` (Gemini `2.90`, ChatGPT `3.00`, Claude `2.71`)
  - Round 2 (`b014d952`): 3-Model Mean `3.97 / 5.00` (**Gemini `4.65 PASS`**, ChatGPT `3.70`, Claude `3.56`)
  - Round 3 (`2b5c1345`): 3-Model Mean `4.15 / 5.00` (**Gemini `4.70 PASS`**, ChatGPT `4.08`, Claude `3.67`)
  - Round 4 (`a06d8ddf`): 3-Model Mean `4.16 / 5.00` (**Gemini `4.70 PASS`**, ChatGPT `3.98`, Claude `3.81`)
  - Round 5 (`de1b88a4`): 3-Model Mean `4.37 / 5.00` (**Gemini `4.75 PASS`**, **ChatGPT `4.63 PASS`**, Claude `3.73`)
  - Round 6 (`60fdb64e`): 3-Model Mean `4.33 / 5.00` (**Gemini `4.80 PASS`**, **ChatGPT `4.53 PASS`**, Claude `3.67 FAIL`)
  - Round 7 (`964b77d9`): Verified combinations rose **`121 / 144` (`84%`)** with `invS0=0`, `invS1=0`, `overBudget=0`, `offRegion=0`, `NBSP=363/363 (100%)`, `outboundCustomerMessagesSent=0`, `이투데이 10년 3.25%` bond-close hallucination purged, Monthly Chart 1 & 2 standardized, and fresh Dec 16 regional CRE press activated in `R7-1` (`아주경제`) & `R7-3` (`땅집고 디비리츠`).
- **Pre-Deploy Automated Verification (`964b77d9`)**:
  - **Vitest**: **9 suites passed (79 / 79 tests)** including `r28-v106-whitebox-gates.test.ts` (7/7) and `r23-v101-whitebox-gates.test.ts` (14/14).
  - **TypeScript**: `npx tsc --noEmit` zero errors outside transient `.next/e2e-*`.
  - **Repo Kit Checks**: `check-pack.cjs` (`C1=0`), `check-r2.cjs` (`C2=0`), `check-r22.cjs` (`C3=0`).
  - **Isolated Worktree Build**: `scripts/release/worktree-build.ps1` (`BUILD_EXIT=0`, sentinels `pino=True`, `sharp=True`, `jsdom=True`).
  - **Live Origin HTTP**: `https://www.credeal.net` returned `HTTP 200`.

---

## 1. Round 6 Council & Early-Pilot Defects → Round 7 (v10.6.2–v10.6.4) Closure Matrix

| ID | Round 6 / Pilot Finding (Gemini / ChatGPT / Claude / Telemetry) | Root Cause & Implemented Fix (`14e7d4d1`, `088e0d56`, `964b77d9`) | Status |
|:---|:---|:---|:---|
| **R6-1 (Tier A / Pilot)** | `이투데이 [채권마감]` (`국고채 10년 연 3.25%`) — 10Y KTB daily close hallucinated as `3.25%` while 3Y ECOS was `3.510%` | Blocked `[채권마감]` / `국고채 10년.*3.25%` across `staleIds`, `freshGatePassed`, `validateAtomAllVariants`, and `selectRegionAtoms`; +400 priority for official ECOS `pub-bok-daily-ktb3y` on `daily`/`weekly` | **CLOSED** |
| **R6-2 (ChatGPT / Claude)** | `R-ONE 0.60%` owner briefing missing `표본 조사치` nuance & `11.37%p` comparison | `factLine` locked to R-ONE 3Q (`0.60%` vs `11.97%`); `briefing[0]` uses `경기 평균보다 11.37%p 낮습니다.` and `owner` CTA explicitly states `표본 조사치라 주변 공실부터 적극 비교해 보시길 권합니다.` | **CLOSED** |
| **R6-3 (Claude / ChatGPT)** | Meaningless cover tails (`, 방어`, `, 운영 기준`, `서울과 격차`, `9.28% 부담`) & weak `보합`/`성수 1억5975만원` covers | Added `INV-16` S0 patterns & `repairVagueCoverTail` + `normalizeEnsembleHeadline` closing covers cleanly (`압구정 중대형 상가 공실 4.87% 양호`, `분당역세권 중대형 상가 0.60% 저공실`, `성수 중대형 상가 공실 4.37%, 대지값 부담`, `청담 중대형 상가 공실 26.40% 압구정 상회`, `영등포구 통건물 6건, 전월보다 1건 감소`) | **CLOSED** |
| **R6-4 (Claude)** | Compliance risk CTA (`세원` / `조율해 두시면` / `이자 절감을 보시길`) | Replaced `세원` with `과세 기준` across all 150 deterministic templates; fixed voice ending bank so tax clauses never rewrite to `조율해 두시면`; changed `economy_finance` owner positive advice to `대환 우대 조건과 이자 절감을 보실 때입니다.` | **CLOSED** |
| **R6-5 (Claude)** | Stale cached OECD `2.4%` / NABO / MOLIT `11/2~12/17` & `11월(잠정) 18건` vs `45일` mismatch + `6건 중 풍납동` denominator error | Purged stale cached atoms unconditionally; unified `.limit(5000)` window parity; guarded `(?:전체\|총)? 6건 중 풍납동` in `INV-01` S0 and `normalizeBriefingBulletForV104` (`R7-4` clean) | **CLOSED** |
| **R6-6 (Claude / ChatGPT / Gemini)** | Monthly Charts 1 & 2 (`영등포구 통건물`, `평당가` vs `연면적 평당가 중앙값`, `26.05` vs `5월~10월`, Chart 2 authority/ECOS alignment, `만기 전 ... 미리`, `26.40%` `5.4배`) | Standardized Chart 1 (`연면적 평당가 중앙값`), Chart 2 labels (`5월`~`10월`), Chart 2 `subtitle` & `authorityLabel` to `한국은행 경제통계시스템(ECOS)` + `한국은행 월말 기준금리`, removed duplicate `월말 기준` & double adverb `만기 전 ... 미리`, verified in `R7-5` & `R7-6` | **CLOSED** |
| **R6-7 (Pilot v10.6.3)** | `pub-bok-daily-ktb3y` 67c + 29c = `97c` rejected 7 `owner_positive` ensembles including `Sample-R7-2` | Shortened `pub-bok-daily-ktb3y` `factLine` to 65c (`11일 3.555%`) + all 6 actions `<=26c` (total `92c`) + `POSITIVE_SHORT_ADVICE_BY_CHANNEL.owner.economy_finance` `<=26c`; `Sample-R7-2` verified cleanly (`92c`) | **CLOSED** |
| **R6-8 (Fresh Press)** | Fresh Dec 16 regional CRE press (`아주경제`, `땅집고 디비리츠`) skipped by `THIN_LINK_CARD_SKIPPED` & `L0-NL-09` trailing currency | Used pre-rights `rawSummaryByItemKey` strictly locally for `validateClaimTupleIntegrity`, press deterministic overrides, and `findVerbatimCopyOverlap` (never sent to LLM); added trailing `최고` to `강남업무권역 3.3㎡당 4,152만 원 최고`; activated `아주경제` in `R7-1` & `땅집고 디비리츠` in `R7-3` | **CLOSED** |
| **R7-Backlog (Minor)** | `한국경제` (`e877a162`, `15조9000억원`) deterministic override used `15.9조` in title, rejected by `INV-01` (`미검증 금액 '15.9조'`) so `R7-2` fell back cleanly to R-ONE `4.10%/10.91%` | Post-Round 7 1-line fix queued: write `15조 9천억` or add `X조 Y,000억 ↔ X.Y조` unit alias normalization in `INV-01` | **BACKLOG (Non-blocking)** |

---

## 2. Live Pilot Round 7 Telemetry (`964b77d9`)

- **Unique Combinations Verified**: **121 / 144** (**84%**) — progression `70.8% → 78.5% → 84.0%`
- **Stored DB Briefing NBSP Persistence**: **363 / 363** (**100.0%**)
- **Max Single-Shard Elapsed Time**: **214.3s**
- **Total LLM Tokens Used**: **464,293**
- **Outbound Customer Messages Sent**: **0**

| Shard (Phase) | Cadence | Target Regions | Atoms Ver / Rej | Ensembles Verified / Total | Elapsed | Tokens |
|:---|:---|:---|:---|:---|:---|:---|
| ATOMS-V105-DAILY (atoms) | daily |  | 29 / 3 | **0 / 0** (0.0%) | 36.9s | 12,326 |
| ATOMS-V105-WEEKLY (atoms) | weekly |  | 29 / 3 | **0 / 0** (0.0%) | 56.9s | 12,364 |
| ATOMS-V105-MONTHLY (atoms) | monthly |  | 29 / 3 | **0 / 0** (0.0%) | 50.9s | 13,303 |
| V1051-seoul_all-ybd (ensembles) | daily | seoul_all, ybd | 0 / 0 | **12 / 12** (100.0%) | 95.8s | 29,869 |
| V1051-gbd-seongsu (ensembles) | daily | gbd, seongsu | 0 / 0 | **8 / 12** (66.7%) | 214.3s | 41,394 |
| V1051-mapo-songpa (ensembles) | daily | mapo, songpa | 0 / 0 | **6 / 12** (50.0%) | 70.6s | 29,779 |
| V1051-bundang-cbd (ensembles) | daily | bundang, cbd | 0 / 0 | **6 / 12** (50.0%) | 96.7s | 44,728 |
| V1051-seoul_all-ybd (ensembles) | weekly | seoul_all, ybd | 0 / 0 | **11 / 12** (91.7%) | 77.8s | 18,569 |
| V1051-gbd-seongsu (ensembles) | weekly | gbd, seongsu | 0 / 0 | **12 / 12** (100.0%) | 85.1s | 34,580 |
| V1051-bundang-cbd (ensembles) | weekly | bundang, cbd | 0 / 0 | **12 / 12** (100.0%) | 54.5s | 22,294 |
| V1051-mapo-songpa (ensembles) | weekly | mapo, songpa | 0 / 0 | **12 / 12** (100.0%) | 61.8s | 18,100 |
| V1051-seoul_all-ybd (ensembles) | monthly | seoul_all, ybd | 0 / 0 | **11 / 12** (91.7%) | 70.0s | 42,367 |
| V1051-gbd-seongsu (ensembles) | monthly | gbd, seongsu | 0 / 0 | **9 / 12** (75.0%) | 95.6s | 54,303 |
| V1051-bundang-cbd (ensembles) | monthly | bundang, cbd | 0 / 0 | **10 / 12** (83.3%) | 97.1s | 57,824 |
| V1051-mapo-songpa (ensembles) | monthly | mapo, songpa | 0 / 0 | **12 / 12** (100.0%) | 97.6s | 32,493 |

### Programmatic Contract Verification Across All 121 Verified Ensembles
- `overBudgetCovers`: **0** (daily max `22` <= 23, weekly/monthly max `26` <= 26)
- `overBudgetBriefings (> 44 NFC)`: **0** (max `44`)
- `overBudgetCards (> 96 NFC)`: **0** (max `96`)
- `invS0 / invS1`: **0 / 0**
- `threeTimesExactPctRepeats`: **2** (observed only on 2 `weekly/seoul_all` combos; **0** across all 6 target samples `Sample-R7-1`~`R7-6`)
- `inv08Hits`: **0**
- `offRegionLeaks (INV-REG-01)`: **0**
- `splitCurrencyHits (F03)`: **0**
- `r22Blocked`: **0**
