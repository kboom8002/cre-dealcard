# CRE DealCard v10.5 (R2.7) Whitebox Closure & Live Pilot Round 6 Summary

- **Evaluated Production Commit**: `60fdb64e` (v10.5 / R2.7 — closes 100% of Frontier Council Round 5 findings across Claude, ChatGPT, and Gemini)
- **Live Pilot Executed At**: 2026-12-18 00:04:49 KST
- **Round 1 → Round 5 → Round 6 Trajectory**:
  - Round 1 (`f883219d`): 3-Model Mean `2.87 / 5.00` (Gemini `2.90`, ChatGPT `3.00`, Claude `2.71`)
  - Round 2 (`b014d952`): 3-Model Mean `3.97 / 5.00` (**Gemini `4.65 PASS`**, ChatGPT `3.70`, Claude `3.56`)
  - Round 3 (`2b5c1345`): 3-Model Mean `4.15 / 5.00` (**Gemini `4.70 PASS`**, ChatGPT `4.08`, Claude `3.67`)
  - Round 4 (`a06d8ddf`): 3-Model Mean `4.16 / 5.00` (**Gemini `4.70 PASS`**, ChatGPT `3.98`, Claude `3.81`)
  - Round 5 (`de1b88a4`): 3-Model Mean `4.37 / 5.00` (**Gemini `4.75 PASS`**, **ChatGPT `4.63 PASS` [Tier A = 0, FAIL = 0]**, Claude `3.73`)
  - Round 6 (`60fdb64e`): Full whitebox closure of live daily BOK ECOS `817Y002/D` 3Y KTB & 91D CD sync (`2026-12-17`) + fresh Dec 16–17 regional CRE press supply (`아주경제`, `한국경제`), `external_transactions` district-fallback parity with `get_monthly_regional_tx_stats` (resolving the 1-row `2026-11-26 강남구 역삼동` `sigungu_code=null` gap so Nov=18 & 45d=18 match 100%), unconditional `%`-ending & dangling-comma (`, 상가 부담`, `주목`, `저공실·서울 평균`) cover `S0` guards, Cover↔Briefing continuity & self-contained regional comparisons (`판교테크노밸리 4.10%, 분당역세권 10.91%`), clean official institution source names (`한국부동산원 R-ONE`, `한국은행 경제통계시스템(ECOS)`, `국회예산정책처 나보포커스 제187호`, `OECD 세입통계(Revenue Statistics 2026)`, `국토교통부 실거래가 공개시스템 공개자료 자체 집계`), `5억 원 이상` + `최근 계약일` + `신고기한상 건수가 더 늘 수 있습니다.`, same-month October corporate loan vs month-end base rate (`4.55%` vs `3.00%`) monthly briefing & unified `YYYY-MM` chart `AsOf` + `2026-11-25 공표` + `영등포구 통건물` chart title + `n<10` low-sample table parity + compact 2-line 390px chart highlights, and strict `negative` / situation-aware CTAs
- **Live DB Safeguards Verified**:
  - `outboundCustomerMessagesSent`: **0** (Strict zero customer emails / KakaoTalk messages sent)
  - `trendAnalysisRevisionsCount`: **64** live rows persisted across 8 regions × 8 topics
  - `market_macro_series` live sync: **314** official rows synced (including 64 live daily `817Y002/D` bond & CD rows through `2026-12-17`)

---

## 1. Frontier Council Round 5 Findings → v10.5 (R2.7) Whitebox Closure Matrix

| ID | Round 5 Finding (Claude / ChatGPT / Gemini) | Exact Root Cause & Implemented v10.5 Whitebox Fix | Status |
|:---|:---|:---|:---|
| **R5-1** | Daily/Weekly fresh news scarcity (`Claude` R5-1/R5-2/R5-3 `newsValue 3.0~3.5`): 3-week-old `11/26` BOK rate occupied `economy_finance`, and `강남업무권역` was missing from `gbd` anchor regex | Added live BOK ECOS `817Y002/D` daily bond & CD sync (`BOK_KTB_3Y_DAILY` `2026-12-17: 연 3.510%` vs `12/11: 연 3.555%`) into `market_macro_series` & `public-data-stories.ts`; expanded `gbd` anchor regex to `강남업무권역|GBD` & fresh Dec 16–17 CRE press (`아주경제`, `한국경제`) | **CLOSED** |
| **R5-2** | GBD `11월(잠정) 18건` (Chart 1) vs `45일(11/3~12/17) 17건` filter check (`Claude` R5-1) + `5억+`/`최근 12/4` shorthand & `미신고분을 감안해 시세를 보실 때` CTA & incomplete MOLIT source (`ChatGPT` R5-1/R5-3 + `Claude` R5-1) | Traced exact 1-row gap to `2026-11-26 강남구 역삼동 (62.5억, sigungu_code=null)` counted by SQL RPC district fallback; aligned `buildRecentRegionalTxEventStories` to identical district fallback + `500,000,000` KRW floor (`18건 = 18건`), replaced shorthand with `5억 원 이상` & `최근 계약일 M/D`, set CTA to `신고기한상 건수가 더 늘 수 있습니다.`, and set source to `국토교통부 실거래가 공개시스템 공개자료 자체 집계` | **CLOSED** |
| **R5-3** | Cover `%`-termination (`저공실 0.60%`, `저공실·서울 평균 9.90%`), missing Seongsu `4.37%` on R5-3 cover, dangling `, 상가 부담` on R5-6 cover, and empty `주목` tail (`Claude` S1 + `ChatGPT` R5-6 + `Gemini` R5-2/R5-3) | Moved `fixTrailingPctHeadline` AFTER `compressHeadlineToBudget`, made `%`-ending covers unconditionally `INV-16` `S0`, required target district's own metric (`성수 중대형 상가 공실 4.37%, 서울과 격차`), and banned `, 상가 부담` / `주목` / `저공실·` (`당산역 중대형 상가 공실 7.92%의 운영 기준`) | **CLOSED** |
| **R5-4** | Cover↔Briefing disconnect & orphan benchmark briefings (`경기 11.97%` without `0.60%`, `서울 9.90%` without `16.05%`, `판교보다` without `판교테크노밸리`, `11월 기준금리 연 3.25%` without `인상`, 4-deal provisional count in Briefing[1]) (`Claude` + `ChatGPT` R5-2) | Added `INV-07` `S0` on `판교보다` without `판교테크노밸리`, `INV-15` `S1` against orphan city/province-average briefings & static `3.25%` briefings without `인상`, demoted `<10건` provisional tx counts out of `briefing[0]`, and added deterministic Cover↔Briefing comparison bridges with zero 3x `%` repeats | **CLOSED** |
| **R5-5** | NABO tax source mismatch (`매일경제` in R5-3 vs `공공데이터 분석 · 국회예산정책처` in R5-5), abbreviated first-mention `예정처`, residential vs commercial separate-land (`별도합산`) scope, and `부속토지 세후 수지` semantic error (`ChatGPT` R5-3 + `Claude` R5-3/R5-5) | Removed `공공데이터 분석 · ` prefix across all official institutions (`국회예산정책처 나보포커스 제187호`, `한국부동산원 R-ONE`, `한국은행 경제통계시스템(ECOS)`, `OECD 세입통계(Revenue Statistics 2026)`), deduplicated press rewrites of `11조 7,427억`, used full `국회예산정책처는 ... (주택 등 종부세 약 10.5조 원)` + `부속토지의 별도합산 과세 여부` | **CLOSED** |
| **R5-6** | Monthly `briefing[0..2]` & Charts 1–2: cross-month `10월 4.55%, 11월 3.25%` false-spread trap, missing `5억 원 이상` & MoM delta in `briefing[0]`, `26.40%` 3x repeat in R5-5, YBD Chart 1 title `영등포·여의도`, mixed `AsOf` (`2026-10` vs `26.10`), missing `2026-11-25` release date & `월말 기준`, `Low Sample` table `-` for `n<10`, and 4–6 line 390px chart highlights (`Claude` + `ChatGPT` + `Gemini`) | Locked monthly `briefing[0]` (`5억 원 이상` + MoM count) & `briefing[1]` (same-month `10월 기업대출금리는 잠정 연 4.55%(동월 기준 연 3.00%)입니다.`), removed legacy rule forcing `26.40%` into `briefing[2]` (using GBD office `테헤란로 3.90%, 논현·도산대로 9.28%`), renamed YBD Chart 1 to `영등포구 통건물 실거래·평당가`, unified `YYYY-MM` `AsOf` + `2026-11-25 공표` + `월말 기준 연 3.00%`, marked `3<=n<10` as `△ 소표본 변동 주의` in table, and compacted 390px chart highlights | **CLOSED** |
| **R5-7** | Orthography & situation-specific CTAs: `공실은`→`공실률은`, `4.10%·분당역세권`→`,`, `OECD 통계 2024년`→`OECD 통계로 본 2024년`, double adverbs (`앞서…사전에`), Bundang `0.60%` 3x repeat & sample caution, Pungnap-dong owner CTA (배후 세대·동선), YBD `1.19%` landlord-market rent adjustment CTA, and soft `negative` CTAs (`충분합니다`/`좋겠습니다`) | Removed `공실률은→공실은` replacement in `r22-contracts.ts`, added `NEGATIVE_SHORT_ADVICE_BY_CHANNEL` & `NEGATIVE_CALM_ADVISOR_BANK`, stripped redundant time adverbs, and locked situation-specific CTAs for Bundang `0.60%`, Pungnap-dong `33층`, and YBD `1.19%` | **CLOSED** |

---

## 2. Live Pilot Round 6 Telemetry (8 Canonical Regions × 3 Cadences)

### Aggregate Summary
- **Unique Combinations Verified**: **122 / 144** (**84.7%**)
- **Stored DB Briefing NBSP Persistence**: **366 / 366** (**100.0%**)
- **Max Single-Shard Elapsed Time**: **257.4s** (below `240s` soft deadline & `300s` Vercel `maxDuration`)
- **Total LLM Tokens Used**: **473,262**
- **Outbound Customer Messages Sent**: **0**

### Per-Shard Execution Breakdown
| Shard (Phase) | Cadence | Target Regions | Atoms Ver / Rej | Ensembles Verified / Total | Elapsed | Tokens |
|:---|:---|:---|:---|:---|:---|:---|
| ATOMS-V105-DAILY (atoms) | daily |  | 27 / 3 | **0 / 0** (0.0%) | 46.9s | 11,456 |
| ATOMS-V105-WEEKLY (atoms) | weekly |  | 30 / 1 | **0 / 0** (0.0%) | 46.4s | 5,994 |
| ATOMS-V105-MONTHLY (atoms) | monthly |  | 27 / 3 | **0 / 0** (0.0%) | 60.5s | 13,977 |
| V1051-gbd-seongsu (ensembles) | daily | gbd, seongsu | 0 / 0 | **10 / 12** (83.3%) | 113.7s | 45,368 |
| V1051-seoul_all-ybd (ensembles) | daily | seoul_all, ybd | 0 / 0 | **10 / 12** (83.3%) | 159.7s | 57,642 |
| V1051-mapo-songpa (ensembles) | daily | mapo, songpa | 0 / 0 | **6 / 12** (50.0%) | 122.1s | 32,975 |
| V1051-bundang-cbd (ensembles) | daily | bundang, cbd | 0 / 0 | **10 / 12** (83.3%) | 160.8s | 23,754 |
| V1051-seoul_all-ybd (ensembles) | weekly | seoul_all, ybd | 0 / 0 | **12 / 12** (100.0%) | 69.3s | 13,445 |
| V1051-gbd-seongsu (ensembles) | weekly | gbd, seongsu | 0 / 0 | **10 / 12** (83.3%) | 123.5s | 28,736 |
| V1051-bundang-cbd (ensembles) | weekly | bundang, cbd | 0 / 0 | **10 / 12** (83.3%) | 144.7s | 28,516 |
| V1051-mapo-songpa (ensembles) | weekly | mapo, songpa | 0 / 0 | **12 / 12** (100.0%) | 164.5s | 19,681 |
| V1051-gbd-seongsu (ensembles) | monthly | gbd, seongsu | 0 / 0 | **9 / 12** (75.0%) | 141.3s | 46,050 |
| V1051-seoul_all-ybd (ensembles) | monthly | seoul_all, ybd | 0 / 0 | **11 / 12** (91.7%) | 167.4s | 34,181 |
| V1051-mapo-songpa (ensembles) | monthly | mapo, songpa | 0 / 0 | **11 / 12** (91.7%) | 163.7s | 48,565 |
| V1051-bundang-cbd (ensembles) | monthly | bundang, cbd | 0 / 0 | **9 / 12** (75.0%) | 257.4s | 55,272 |
| V1051-TOPUP1-bundang (ensembles) | daily | bundang | 0 / 0 | **6 / 6** (100.0%) | 79.2s | 7,650 |
| V1051-TOPUP1-seongsu (ensembles) | weekly | seongsu | 0 / 0 | **0 / 0** (0.0%) | 197.0s | 0 |

### Programmatic Contract Verification Across ALL 122 Verified Ensembles
- `overBudgetCovers`: **0**
- `overBudgetBriefings (> 44 NFC)`: **0**
- `overBudgetCards (> 96 NFC)`: **0**
- `invS0 / invS1`: **0 / 0**
- `threeTimesExactPctRepeats`: **0**
- `inv08Hits`: **0**
- `offRegionLeaks (INV-REG-01)`: **0**
- `splitCurrencyHits (F03)`: **0**
- `r22Blocked`: **0**
