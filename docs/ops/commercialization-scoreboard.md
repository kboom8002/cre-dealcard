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
| **T1** | 딜카드 파이프라인 · 카피/지면 산출물 | `ACTIVE · C1` | `PASS` (`fdfb0739`) | TBD (C1 실측) | TBD (C1 실측) | TBD | TBD | ≥ 4.2 / ≥ 80% | 3포스처 메모→블라인드 5종·구간 면적/금액·미리보기↔`/dc`↔OG 1:1 파리티 |
| **T2** | 제안서(IM) 파이프라인 · 5면 산출물 | `ACTIVE · C1` | `PASS` (`fdfb0739`) | TBD (C1 실측) | TBD (C1 실측) | TBD | TBD | ≥ 4.2 / ≥ 80% | 부분 렌트롤·전세·층별 렌트프리·다필지·5면×2모드 산술·역산 차단·시각 겹침 0건 |
| **T5** | UI/UX 시인성 · 가독성 · 시니어 초에센셜리즘 | `ACTIVE · C2` *(Human 채점 대기)* | `PASS` (`dbc8de23`) | **4.3 / 5.0** *(실측 24셀·시각검수)* | `PENDING_HUMAN_SIGNOFF` (서교석 시니어) | 대기 | `PENDING` (목표 ≥ 80%) | ≥ 4.2 / 완주 ≥ 80% | `stepNumber`·`✓` 활성 표시·Gestalt 2:1·AI 진입점 시인성 반영 완료 (`overflow=0`·`blindLeaks=0`·`forbidden=0` 24/24). 잔여: `C5-m390-21` `TaskY=170px`·`test:ux-golden` 기존 스펙(`inbox` 2-Zone/IM 인앱배너) 점검 |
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
| **C1** | _예정_ | _TBD_ | T1 + T2 | _TBD_ | T1: _ / T2: _ | T1: _ / T2: _ | 3인 실매물 6건 + LLM 15분 집중 감사 |
| **C2** | 2026-12-31 | `dbc8de23` | T5 + T6 | **`11/11 PASS`** (3티어 · `14/14` 정적) | T5: LLM **4.3** / Human 대기 · T6: **4.6** (`MAINTENANCE` 동결) | 자력 완주: 대기 | `IMP-008/012/013` CLOSED · 인지과학적 편집기 위계/그룹핑/활성 `✓` 반영 · `any[]` 0건 · `s13~s14` 잠금 · Cold `tsc` `-30.7%` · `tsc+build` `-26.0%` |
| **C3** | _예정_ | _TBD_ | T3 + T4 | _TBD_ | T3: _ / T4: _ | T3: _ / T4: _ | **핸드오버**: `IMP-007`(`PRED3-03` 기사 가뭄 폴백) + `test:ux-golden` 기존 2건(`[inbox]` AD-03 2-Zone 스펙 갱신 검토 · `/im-lite` 인앱 배너) + 고객 왕복 E2E → 10인 확대 파일럿 오픈 |
