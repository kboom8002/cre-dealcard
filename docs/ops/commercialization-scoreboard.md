# CREDEAL 상용화 6대 트랙 스코어보드

> **정본 기준선**: `fdfb0739` (`origin/main` · Vercel `dpl_FTZWoJtJ19cP1zu6Vhq7yw5EX95Z` · `https://www.credeal.net` · `2026-12-31 KST`)  
> **연계 문서**: [improvement-log.md](./improvement-log.md) · [track-audit-rubrics.md](./track-audit-rubrics.md) · [cycle-plans-c1-c3.md](./cycle-plans-c1-c3.md)

---

## 1. 운영 가드레일 (5대 원칙)

1. **Launch-While-Improving (병행 출시·개선)**  
   Hard Gate(블라인드 무누출 · 산술 정직성 · 법정 표시 · HTTP 500 0건)는 `fdfb0739` 기준으로 이미 **PASS** 상태다. 3인 현업 중개인 파일럿을 중단하지 않고 병행하며, 사이클별로 Craft 점수만 외과적으로 끌어올린다.
2. **2계층 평가 & 가중치 (`60% 현업 중개인 : 40% 프론티어 LLM`)**
   - **Hard Gate (이진 `PASS` / `FAIL`)**: 블라인드 누출 0건 · 수익률/면적 산술 일치 · 법정 표시 5/5 · HTTP 500 0건 · 데이터 유실 0건. 단 1건이라도 `FAIL`이면 즉시 `NO_GO`.
   - **Craft Score (`1.0 ~ 5.0`, 비보상적 최소값 관리)**:
     `Weighted Craft = (Human Broker × 0.6) + (Frontier LLM × 0.4)`  
     (단, T6 코드 아키텍처 트랙은 정적/타입/빌드 객관 지표 + LLM 코드 감사로 판정)
3. **동결 규칙 (`Freeze → MAINTENANCE`)**  
   아래 3조건을 동시에 충족한 트랙은 `MAINTENANCE` 상태로 동결한다. 동결 이후에는 실사용자 결함 신고가 없는 한 **AI 재감사를 중단**한다.
   - `Hard Gate == PASS`
   - `Weighted Craft ≥ 4.2 / 5.0`
   - `중개인 무수정 발송률(Send-As-Is) ≥ 80%`
4. **면역 규칙 (No Unprotected Closure)**  
   [improvement-log.md](./improvement-log.md)의 모든 항목은 영구 잠금 장치(엄격 TypeScript 타입 · Vitest 회귀 단언 · `essentialism-audit-gate.mts` 정적 룰 중 1개 이상) 없이 `CLOSED` 처리할 수 없다.
5. **소배치 규칙 (Small Batch Discipline)**  
   1사이클은 1~2개 연계 트랙만 다루며, 1커밋당 핵심 수정 범위는 **3~8개 파일 이내**로 제한한다. 기능 수정과 순수 구조 리팩터링은 별도 커밋으로 분리한다.

---

## 2. 6대 트랙 현황 스코어보드 (Baseline: `fdfb0739` / `2026-12-31 KST`)

| 트랙 | 범위 | 상태 · 배정 사이클 | Hard Gate | LLM Craft (40%) | Human Craft (60%) | Weighted Craft | Send-As-Is | 목표 기준 | 핵심 점검 초점 |
|:---|:---|:---|:---:|:---:|:---:|:---:|:---:|:---:|:---|
| **T1** | 딜카드 파이프라인 · 카피/지면 산출물 | `ACTIVE · C1` *(Wave 15 R10 봉인 완료 · R11 졸업 감사 대기)* | `REMEDIATED` (Wave 15 `IMP-064` 봉인) | **3.85 / 5.0** *(R1 `2.70` → R6 `4.00` → R8 `2.80` → R9 `3.90` → R10 `06e779e0`: Claude **`3.9 PASS`** / ChatGPT `3.8` · **5연속 공개 누출 0건 · Parity `4.35`**)* | 4.0+ 돌파 후 3인 파일럿 개시 | TBD | TBD | ≥ 4.2 / ≥ 80% | Wave 15(`IMP-064`: `가람빛요가`/`온누리봄치과`/`루미엘사옥`·무번호 도로 배제·단일 Tier-3 중복 제거·`인허가가 미확정`·`2028년 2월까지` 보존·`·` 절 단위 드롭·`걸어서 6분`·`?new=1` 플래시 차단) 봉인 → R11 졸업 감사 대기 |
| **T2** | 제안서(IM) 파이프라인 · 5면 산출물 | `ACTIVE · C1` *(Wave 16A/16B R10 봉인 완료 · R11 졸업 감사 대기)* | `REMEDIATED` (Wave 16 `IMP-065` 봉인) | **3.10 / 5.0** *(R1 `3.00` → R6 `3.70` → R8 `3.10` → R9 `3.60` → R10 `06e779e0`: Claude `3.3` / ChatGPT `2.9`)* | 4.0+ 돌파 후 3인 파일럿 개시 | TBD | TBD | ≥ 4.2 / ≥ 80% | Wave 16A/16B(`IMP-065`: 편집기 2년차 `steadyStateYieldPct`·사옥형 Slide 2 3종 수익률·임대수익형 우선·다필지 메모 충돌 봉인·`12m·6m 도로(중로각지)`·`handleOpenStudio` 승인본 무변조·건물 관리비 5면·`자가사용` 분모/표기·Web IM 03 교통 섀도잉 제거·Studio 미조회 헤더/중복 지번/로딩 배지) 봉인 → R11 졸업 감사 대기 |
| **T5** | UI/UX 시인성 · 가독성 · 시니어 초에센셜리즘 | **`MAINTENANCE`** *(C2 동결 · 대표 승인)* | `PASS` (`3d28deba` · `IMP-059`) | **4.3 / 5.0** *(24셀·19셀 시각팩)* | `R1 3.0 → R2 3.25 → R4 ChatGPT 4.25 → R5 Claude 4.50` *(fix 0)* | R1 `3.52` → R2 `3.67` → R4 `4.27` → R5 **`4.42`** (`v6` + C1 핸드오프 마감) | `PENDING` (3인 파일럿 병행 · 목표 ≥ 80%) | ≥ 4.2 / 완주 ≥ 80% | `IMP-018/029/030/032/059` 전건 배포·검증·동결 완료: **`test:ux-golden` 3/3 PASS**(`AD-03` `[inbox]` 2-Zone + `G-UX-05`) · **`pack 24/24`** · **`visual-pack 19/19`**(`V2-2 overlap=0px`, `StickyH=70~78px`, `webImStickyOver92Hits=0`) · `essentialism 14/14` · `editorNotices`/`reidentificationRisk`/`allowedSlots`/`dealNote`/IM `reservePoints` 연결 완료 |
| **T6** | 코드 아키텍처 · 파이프라인 최적화 | **`MAINTENANCE`** *(C2 동결)* | `PASS` (`dbc8de23`) | **4.6 / 5.0** *(객관 지표 PASS)* | N/A (엔지니어링 지표) | **4.6** | N/A | 핵심 `any[]` 0건 · `s13~s14` PASS | `IMP-008` `any[]` 0건 · `s13~s14` **`14/14 PASS`** · 거대 4파일 순수 추출(4커밋+단위 테스트 4종) · Cold `tsc` `83.59s→57.95s`(`-30.7%`) · `release:gate` `tsc+build` `344.7s→255.2s`(`-26.0%` vs `fdfb0739`) |
| **T3** | 부동산뉴스 · 시장동향 파이프라인 · 산출물 | `QUEUED · C3` | `PASS` (`fdfb0739`) | TBD (C3 실측) | TBD (C3 실측) | TBD | TBD | ≥ 4.2 / ≥ 80% | 비활성 자치구 기사 가뭄 폴백(`PRED3-03`) · 저작권/출처 방화벽 · 시장동향 1-클릭 삽입 |
| **T4** | 고객 소통 · 승인 · 열람 왕복 파이프라인 | `QUEUED · C3` | `PASS` (`fdfb0739`) | TBD (C3 실측) | TBD (C3 실측) | TBD | TBD | ≥ 4.2 / ≥ 80% | 문의→Inbox 2-Zone→10초 승인 유예/취소→토큰 열람→무토큰 차단→후속 응대 무마찰 |

> **Cycle 2 (`dbc8de23` · Vercel `dpl_4CyXtmJUvMYNJt2D3aZK1RLtkR1n`) 3-Tier 자동 게이트 실측 요약**
> - Tier 1 `npm run release:gate`: **5/5 PASS** (`tsc` **`19.5s`** · `qa:essentialism:audit` **`14/14` `11.2s`** · `qa:newsletter:editorial` `6/6` `8.5s` · 핵심 Vitest `27/27` `40.3s` · `next build` **`235.7s`**; `tsc+build = 255.2s`, `fdfb0739` `344.7s` 대비 **`-26.0%`**)
> - Tier 2 `npm run release:gate:live`: **4/4 PASS** (`qa:market:freshness` `8.1s` · `qa:trends:live-audit` `12.5s` · `qa:newsletter:live-audit` `9.5s` · `qa:im:live-parity --skip-live-http` `37.8s`)
> - Tier 3 `npm run release:verify:prod`: **2/2 PASS** (`qa:im:live-parity` `34.2s` · `qa:live:0to1` `5/5` stages `214.6s`, `pageErrors=0`, `consoleErrors=0`, `badResponses=0`, `residualRows=0`)
> - 라이브 T5 시각 계측 (`qa:essentialism:pack`): `cells=24`, `overflowHits=0`, `blindLeaks=0`, `forbiddenHits=0`, `residualRows=0`
> - `test:ux-golden` (prod): `auth.setup` PASS; `G-UX-01/02`의 4작업실×3뷰포트×`compact`/`xlarge` 넘침·클리핑·`<44px`·WCAG 대비 전건 PASS, 단 기존 스펙의 `[inbox] Column 3 preview dock` 기대치(`AD-03` 2-Zone 전환 미반영) 및 `/im-lite` `inapp-webview-banner` 미노출 2건은 Cycle 2 회귀가 아닌 기존 항목으로 정직 기록 (테스트 미약화)
> - Cold `tsc --noEmit --incremental false --extendedDiagnostics`: `83.59s` (`2df60e56`) / `109.76s` (pre-opt) → **`57.95s`** (`-30.7%` vs `2df60e56`, `-47.2%` vs pre-opt; `Files 3,465→3,254`, `Check 70.36s→47.68s`) / True Warm `tsc`: **`16.39s`** (`Memory 1.35GB→1.28GB`)

---

## 3. 트랙별 자동 정본 게이트 & 플라이휠 계측 매핑

| 트랙 | 자동 정본 게이트 (npm scripts) | 시각 / 실물 팩 · 플라이휠 도구 | 관련 핵심 코드 · DB |
|:---|:---|:---|:---|
| **공통 (전 트랙)** | `npm run release:gate` · `npm run release:gate:live` · `npm run release:verify:prod` | `npm run qa:l9:reset` (클린룸 전후 잔여 행 0건) | `scripts/release/release-gate.mts` |
| **T1 딜카드** | `npm run qa:uat:exact-replay` · `npm run qa:live:0to1` | `npm run qa:deliverables:visual-pack` · `npm run qa:flywheel:digest` | `src/app/(broker)/broker/w/dealcards/page.tsx` |
| **T2 제안서 IM** | `npm run qa:im:live-parity` · `npm run qa:uat:exact-replay` | `npm run qa:deliverables:visual-pack` · `npm run qa:flywheel:digest` | `src/app/(broker)/broker/w/im/page.tsx` · `src/lib/im-lite/` |
| **T3 부동산뉴스 · 시장동향** | `npm run qa:newsletter:editorial` · `npm run qa:newsletter:live-audit` · `npm run qa:newsletter:turing` · `npm run qa:trends:live-audit` · `npm run qa:market:freshness` | `npm run qa:flywheel:digest` (`<80%` 확신도 보정) | `src/domain/editorial/grounding-confidence.ts` · `src/domain/editorial/flywheel-analyzer.ts` |
| **T4 고객 소통** | `npm run qa:live:0to1` | L9 클린룸 왕복 E2E | `src/app/(broker)/broker/w/inbox/page.tsx` |
| **T5 UI/UX 초에센셜리즘** | `npm run qa:essentialism:audit` · `npm run test:ux-golden` | `npm run qa:essentialism:pack` (`390×844 @ 17/21px`) | `scripts/qa/essentialism-audit-gate.mts` |
| **T6 코드 아키텍처 · 최적화** | `npm run typecheck` · `npm run typecheck:scripts` · `npm run release:gate` | `npx tsc --noEmit --extendedDiagnostics` | `src/lib/im-lite/quick-generate/` · `src/domain/building/mobile-im/pptx/binder/` |

> **플라이휠 수정 원장 참조**: `supabase/migrations/20261227200000_ai_revision_diffs_flywheel.sql` (`ai_revision_diffs`) · `src/lib/flywheel/client-signal.ts` · `src/lib/flywheel/record-revision-diffs.ts` · `src/lib/flywheel/scrub-revision-diff.ts`

---

## 4. 사이클 스냅샷 히스토리

| 사이클 | 일자 (KST) | 기준 커밋 | 대상 트랙 | Hard Gate | Weighted Craft 요약 | Send-As-Is | 비고 · 결정 |
|:---|:---|:---|:---|:---:|:---|:---:|:---|
| **C0 (Baseline)** | 2026-12-31 | `fdfb0739` | 전 트랙 기준선 | `11/11 PASS` (3티어) | TBD (6트랙 템플릿 도입 시점) | TBD | `c2839274`(R-01~30) + `fdfb0739`(PRED3-01/02/04) 배포 완료, 3인 파일럿 병행 개시 |
| **C1** | 2027-01-01 _(Wave 5A–5C + Wave 6 R2 41건 전수 봉인)_ | `e9db94d9`, `7d8d6826`, `582c6be5`, `Wave 6` | T1 + T2 | **Tier 1/2/3 + C1 Inner-Loop 검증 진행** | T1: R1 **2.70** → R2 **3.55** (ChatGPT `4.1` / Claude `3.0`) / T2: R1 **3.00** → R2 **2.85** (ChatGPT `3.2` / Claude `2.5`) | T1: _ / T2: _ | R2 41건(`IMP-033~038`) 전수 봉인, `CORE_VITEST_FILES` 41→**46종**. 배포 및 R3 재감사·3인 파일럿 회신 후 동결 판정 |
| **C1 (R3→Wave 7)** | 2027-01-01 _(Wave 7 R3 41건 전수 봉인)_ | `576e0d47` → `a3b67ef3` | T1 + T2 | **PASS** (Tier 1 5/5 · Tier 2 1/1 · Tier 3 2/2) | T1: R3 **3.35** (ChatGPT `3.4` / Claude `3.3`) / T2: R3 **3.10** (ChatGPT `3.1` / Claude `3.1`) | T1: _ / T2: _ | R3 41건(`IMP-039~042`) 전수 봉인, `CORE_VITEST_FILES` 46→47종, 배포 `dpl_4GdNjKZGubtMy7RkfQB1uWvUuGrM` **Ready** |
| **C1 (R4→Wave 8 + Case B)** | 2027-01-01 _(R4 32건 + Case B 구조 전환)_ | `a3b67ef3` → `4f6f87b3` | T1 + T2 | **PASS** (Tier 1 5/5 · Tier 2 1/1 · Tier 3 2/2) | T1: R4 **3.90** (ChatGPT **`4.1 PASS`** / Claude `3.7`) / T2: R4 **3.35** (ChatGPT `3.4` / Claude `3.3`) | T1: _ / T2: _ | `IMP-043~048`: Strict JSON LLM 1차 추출 승격 + `ImDisplaySnapshot` 단일 소비 통일. `CORE_VITEST_FILES` 47→48종(344/344 PASS), Vercel prod Ready |
| **C1 (R5→Wave 9)** | 2027-01-01 _(R5 4종 감사·P0 7건 + P1 전수 봉인 + Wave 9.1 `blindSnapshot` 연동)_ | `4f6f87b3` → `b899dcda`, `7ec545c1`, `65db4061`, `aebc7a39`, `4243a8cf`, `d42b2fda` | T1 + T2 | **Tier 1 Full 5/5 PASS · Tier 2 Full 4/4 PASS** *(배포·Tier 3 진행)* | T1: R5 **3.70** (ChatGPT **`3.8 PASS`** / Claude `3.6`) / T2: R5 **2.80** (ChatGPT `2.4` / Claude `3.2`) | T1: _ / T2: _ | Claude R5 리포트 `auditedCommit: a3b67ef3` 표기(실배포 `4f6f87b3`). `IMP-049~052` + `IMP-051b`(`d42b2fda`) 반영, `CORE_VITEST_FILES` 48→**49종**(348/348 PASS, `cycle1-wave9-r5-closure.test.ts`). 불변 계약 유지: 2-decimal 평수(`18,554/18,024/10,952`), `format-area-band.ts`(`165~335㎡`), `land-slide.ts:233`, `value_add='신축·개발용'` |
| **C1 (헌법 v1.2 & 화이트박스 자문 전환)** | 2027-01-01 _(IM 비공개 전면 배제 + Claude/ChatGPT 자문 키트)_ | `8aa42a5f` → `c9ab1cd8`, `94e2c9de` | T1 + T2 | **Tier 1 Full 5/5 PASS · Tier 2 Full 4/4 PASS** *(배포·Tier 3 검증)* | T1: R5 **3.70** / T2: R5 **2.80** → 자문 기반 근본 고도화 후 R6 재감사 | T1: _ / T2: _ | **헌법 §1 변경 승인(v1.2)**: IM `'동까지만 비공개'` 설정 UI·렌더링 전면 배제(`IMP-053`), 30조합→15조합 복잡도 절반 감산 + `qa:c1:whitebox-advisory-kit`(CC-05 0 hits) 생성 |
| **C1 (Phase 1~3 근본 고도화 완결)** | 2027-01-01 _(Claude+ChatGPT 2/2 화이트박스·카피 자문 전수 구현)_ | `c7ebe124`, `d4ffc78a`, `13e66641`, `85dea568`, `7ea134a0`, `09f405d8` | T1 + T2 | **3-Tier Full Gate 11/11 PASS** | T1: R6 **4.00** (ChatGPT **`4.1 PASS`** / Claude **`3.9 PASS`**) / T2: R6 **3.70** (Claude **`3.9 PASS`** / ChatGPT `3.5`) | 3인 BYOD 병행 | `IMP-054` 실서버 검증 결과: **T1 2/2 P0=0건 PASS**, **T2 `+0.90` 도약(Claude `3.9 PASS`)** |
| **C1 (R6→Wave 10 졸업 마감)** | 2027-01-02 _(R6 4종 잔여 결함 전수 봉인)_ | `762ec0d9` (`dpl_68cAf9c32UieDJtTh1cZQ61wMUBP`) | T1 + T2 | **3-Tier Full Gate 11/11 PASS · exact-replay 4/4 · L9 9/9** | T1: R7 **3.75** (Claude **`4.0 PASS`** / ChatGPT `3.5`) / T2: R7 **3.55** (ChatGPT `3.6` / Claude `3.5`) | 3인 BYOD 병행 | `IMP-055` 배포·실측 완료. T1 블라인드 누출 0건·Parity 4.85 달성, 관리비 월세 합산(1건) 및 T2 렌트프리 종료일/혼합 2년차 P0(3건) 도출 → Wave 11 승계 |
| **C1 (R7→Wave 11 졸업 마감)** | 2027-01-02 _(R7 4종 P0 4건 + P1/P2 전수 봉인)_ | `ae0e941d` (`dpl_DYwBXn5yJzZ11VD4o53EHuHMGxTF`) | T1 + T2 | **3-Tier Full Gate 11/11 PASS · exact-replay 4/4 · L9 9/9** | T1: R7 **3.75** / T2: R7 **3.55** → Wave 11 배포 완료 | 3인 BYOD 병행 | `IMP-056` 배포·검증 완료(`CORE_VITEST_FILES` 52종/378건 PASS) |
| **C1 (Wave 11.5 통합 연결 봉인)** | 2027-01-02 _(T1 4자 피치 `946d5753`/`99cd15f4` + T2 3-Wave `591459fb` 교차 실사·연결 봉인)_ | `c1141ed7` (`dpl_3NPY8ocER7X2aVxbqZag8PPy624o`) | T1 + T2 | **3-Tier Full Gate 11/11 PASS · exact-replay 4/4 · L9 9/9** | T1: R8 **2.80** (Claude `3.0` / ChatGPT `2.6` · 공개 누출 0건) / T2: R8 **3.10** (Claude `3.5` / ChatGPT `2.7`) | 3인 BYOD 병행 | `IMP-057`/`IMP-058` 배포·R8 실측: `mark_sent` `dealNote` 증발·구어체 가림·종료일 단독 1회성 RF·Studio 파리티 잔여 적발 → Wave 12 승계 |
| **C1 (R8→Wave 12 졸업 마감)** | 2027-01-02 _(R8 4종 감사 전수 화이트박스 봉인)_ | `3cd455f6` (`dpl_Dc6A6jSqyQe4Zpx8GBateujAfCay`) | T1 + T2 | **3-Tier Full Gate 11/11 PASS · exact-replay 4/4 · L9 9/9** | T1: R9 **`3.90`** (ChatGPT **`4.0`** / Claude `3.8` · 공개 누출 0건 · Parity `4.65`) / T2: R9 **`3.60`** (ChatGPT `3.8` / Claude `3.4` · 유일 공통 P0 1건) | 4.0+ 돌파 후 3인 병행 | `IMP-060`/`IMP-061` 실측: T1 `+1.10`, T2 `+0.50` 수직 반등. 잔여 R9 결함 + 4대 근본 구조 전환 → Wave 13–14 승계 |
| **C1 (R9→Wave 13–14 · 4-Pillar 전환)** | 2027-01-02 _(R9 전수 봉인 + 4-Pillar 엔티티 영속·Critic-Repair·단일 렌더 모델·실LLM 적대 벤치마크)_ | `06e779e0` (`dpl_2B92oFYNQgcBv2K2zNcaftejZEo1`) | T1 + T2 | **3-Tier Full Gate 11/11 · `essentialism 15/15` · exact-replay 4/4 · Pillar 4 실앱 P0=0** | T1: R10 **`3.85`** (Claude **`3.9 PASS`** / ChatGPT `3.8` · **5연속 공개 누출 0건**) / T2: R10 **`3.10`** (Claude `3.3` / ChatGPT `2.9`) | 4.0+ 돌파 후 개시 | `IMP-062`/`IMP-063` 배포·R10 실측: T1 Claude PASS(유일 P0 `가람빛요가`), T2 편집기 2년차 `steadyStateYieldPct`·다필지 메모 충돌·사옥형 수익률·`handleOpenStudio`·관리비 적발 → Wave 15–16 승계 |
| **C1 (R10→Wave 15–16 졸업 마감)** | 2027-01-02 _(R10 T1/T2 26건 전수 외과적 봉인)_ | `c980b103`, `83af178e`, `f0317ebe`, `5abc3b4d`, `4946c8d2` | T1 + T2 | **Full Tier 1 5/5 (`59/59 · 429/429`, `essentialism 15/15`) · Full Tier 2 4/4 PASS** *(배포·Tier 3 진행)* | R11 졸업 감사 대기 (목표 4/4 `PASS` · LLM ≥ 4.0+ → 3인 파일럿 개시) | 4.0+ 돌파 후 개시 | `IMP-064`(Wave 15 T1) + `IMP-065`(Wave 16A–D T2) · `CORE_VITEST_FILES` 58→**59종** 편입 |
| **C2** | 2026-12-31 | `dbc8de23` | T5 + T6 | **`11/11 PASS`** (3티어 · `14/14` 정적) | T5: LLM **4.3** / Human 대기 · T6: **4.6** (`MAINTENANCE` 동결) | 자력 완주: 대기 | `IMP-008/012/013` CLOSED · 인지과학적 편집기 위계/그룹핑/활성 `✓` 반영 · `any[]` 0건 · `s13~s14` 잠금 · Cold `tsc` `-30.7%` · `tsc+build` `-26.0%` |
| **C2 (R2)** | 2027-01-01 | `c7c4d3e4` | T5 (R2 고도화) | Tier 1 **5/5** · Tier 3 **2/2** · `pack` **24/24** *(참고: `newsletter-live` 연초 2027-01-01 롤오버 크론 대기)* | R1 대표 `3.0` / 가중 `3.52` → R2 대표 `3.25` / 가중 `3.67` | 대기 | `IMP-017` 배포(`dpl_DmyByaxW8uK4N1kuhj2cai82itWV`). 소통 `4/4` 향상, 검은 블록 과다 지적 → `IMP-018`으로 승계 |
| **C2 (R3)** | 2027-01-01 | `d9114bf5` | T5 (R3 라이트 시맨틱) | `tsc`·`essentialism 14/14`·`editorial 6/6`·`vitest 30/30`·Tier 3 **2/2**·`pack` **24/24** *(로컬 `next build`는 병렬 세션 미커밋 파일 `memo-rent-roll-parser.ts` 영향, 클라우드 배포 `dpl_7VMVBAFj5aswhhC4weqJKo1AjKBX` **Ready**)* | R2 `3.25` / `3.67` → R3 SPA 재평가 대기 | 대기 | `IMP-018` Zero-Black-Bricks 역할별 라이트 시맨틱 개편 배포 + R3 2× Retina SPA(`t5-editor-ux-eval-spa.html`, `v3`, 8/8 육안검수 완료) |
| **C2 (R4)** | 2027-01-01 | `73623378` | T5 (R4 확대·잘림·정합성 마감) | `essentialism 14/14`·`domain-constitution 12/12`·`wave-e3 5/5`·`r4-rentroll-amounts-paste 5/5`·`inbox-list-simple-view 7/7`·Tier 3 **2/2**·`pack` **24/24** (`overflow=0`, `blueCTA≤1`, `forbidden=[]`, `leaks=[]`, `residualRows=0`, 배포 `dpl_3DgdXsehQx3GVf4jzHgPmoBjUA2r` **Ready**) | Claude AI 대리(R2 `v2` 기준) `3.88` / `4.05` → ChatGPT AI 대리(R4 `v4` 기준) **`4.25` / `4.27`** (`meetsTarget42: true`) | 대기 | `IMP-029`(C1 `IMP-025~028` 중복 ID 정리) `rem` 21px 확대·IM 모바일 2줄 주소·`'자동저장'` 무테두리·`4호실(3실 임대)`·쉼표 오버레이·뉴스 `"발송 화면 열기 →"`·소통 활성 바/배지 정리/2줄 헤더 + `v4` SPA(`1762 KB`) |
| **C2 (R5)** | 2027-01-01 | `e9d48a0b` | T5 (R5 발송요건·범위·전세 마감) | `essentialism 14/14`·`tsc --noEmit` PASS·계약 Vitest(5파일 전건 PASS)·Tier 3 **2/2**·`pack` **24/24** (`overflow=0`, `blueCTA≤1`, `forbidden=[]`, `leaks=[]`, `residualRows=0`, 배포 `dpl_5TB9LF5K6Fh2rwEj4CEEhxYAFxUz` **Ready**) *(로컬 `tsconfig.test.json`은 병렬 노드 RAM 경합으로 취소, 클라우드 프로덕션 빌드 **Ready**)* | ChatGPT R4 `4.25` / **`4.27`** → Claude R5 `v5` **`4.50` / `4.42`** (`fix 0건`, `"테스터 전달 가능"`) | 대기 | `IMP-030` 뉴스 발송요건+바로 입력+발송 열기 도크 동시 노출·`'웹 공개 중 ↗'`, 소통 중지 탭 안내·디밍, IM 열람 범위 캡션, `'총 보증금 (전세 포함)'`·`'전세 3억 5,000만 원 포함'`, 모바일 `395-12` 한 줄 정합·`pb-12` + `v5` SPA(`1820 KB`) |
| **C2 (R6)** | 2027-01-01 | `6fee8e6b` | T5 (R6 테스터 전달 직전 마감) | `essentialism 14/14`·Vitest **5/5(38/38)**·`tsc --noEmit` PASS·Tier 3 **2/2**(`im-parity-http 64.4s`·`live-0to1 5/5 238.6s`)·`pack` **24/24** (`overflow=0`, `blueCTA≤1`, `forbidden=[]`, `leaks=[]`, `residualRows=0`, 배포 `dpl_FWHDeTeRdz813MaSSvpwdYmoLfbC` **Ready**) | Claude `v5` **`4.50` / `4.42`** → 대표·서교석 테스터 `v6` 최종 확인 대기 | 대기 | `IMP-032` 파란 원 흰색 체크, 소통 탭 100% 선명·1문장 안내, 딜카드 모바일 라디오 왼쪽 정렬, 렌트롤 `'10,000'` 크기·기준선 정렬, 소통 모바일 버튼 동일 폭 + 최종 `v6` SPA(`t5-editor-ux-eval-spa.html`, `1820 KB`, Hygiene `CLEAN`, 4/4 뷰포트 PASS, 8/8 육안검수 완료) |
| **C2 (C1-Handoff)** | 2027-01-02 | `3d28deba` | T5 (C1 핸드오프 P1 + Half-Wired 5건 연결) | `essentialism 14/14`·`tsc --noEmit` PASS·`cycle1-wave115-seam-closure 4/4`·`cycle2-t5-c1-handoff-ux 4/4`·`wave2-dealcard-ux-contracts 10/10`·`release:verify:c2` **24/24**·`qa:deliverables:visual-pack` **19셀 전 지표 0건**(`V2-2 overlap=0px`, `StickyH=70~78px`, `webImStickyOver92Hits=0`, `PPTX 파리티 3종 PASS`, `residualRows=0`)·실서버 **`G-UX-05` PASS** (배포 `dpl_5Ydey9y2MMD3yXhb7ECT5KYvAtvz` **Ready**) | Claude `v5` **`4.50` / `4.42`** → 3인 파일럿·대표 최종 확인 대기 | 대기 | `IMP-059` 3배치(`4110f3aa`, `bbd5cc54`, `1f9ade08`, `3d28deba`). 잔여 승인 대기: `P1-3 ①`(`e2e/workspace-ux-physics-and-inapp.auth.spec.ts:394` `[inbox]` 2-Zone 스펙 갱신) 및 `P1-4`(`T5` `MAINTENANCE` 동결) |
| **C2 (Graduation)** | 2027-01-02 | `main` *(C2 졸업 커밋)* | **T5 + T6** | **`test:ux-golden` 3/3 PASS** (`authenticate`·`G-UX-01/02`·`G-UX-05`) · `essentialism 14/14` · `tsc --noEmit` PASS · `release:verify:c2` **24/24** · `visual-pack` **19/19** | T5: Weighted **`4.42`** (`v5` Claude `4.50`, `fix 0`, `v6` 최종 SPA) · T6: **`4.6`** (`any[]` 0건 · `s13~s14` · Cold `tsc -30.7%` · `tsc+build -26.0%`) | 3인 파일럿 병행 | **Cycle 2 (`T5` + `T6`) `MAINTENANCE` 동결 완료** (대표 승인). `P1-3 ①` `AD-03` `[inbox]` 2-Zone 골든 스펙 동기화 완료. C3(`T3 + T4`) 핸드오버 개시 가능 |
| **C3** | _예정_ | _TBD_ | T3 + T4 | _TBD_ | T3: _ / T4: _ | T3: _ / T4: _ | **핸드오버**: `IMP-007`(`PRED3-03` 기사 가뭄 폴백) + 고객 왕복 E2E → 10인 확대 파일럿 오픈 |
