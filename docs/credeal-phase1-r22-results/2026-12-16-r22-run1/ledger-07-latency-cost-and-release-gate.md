# Ledger 07 — 지연·비용·롤백 가이드 & 릴리즈 게이트 원장

## 1. 성능·비용 실측 (`logs/w20-w24-telemetry.json`)
- **Exact-hit 조립 지연 (`n=30`)**: `p50 = 0.841 ms`, `p95 = 2.048 ms`, **추가 LLM 호출 `0회`**
- **배치 비용 벤치마크 (`r22-internal-2026-12`)**: `luna800k200kUsd = $1.6` (48종 기준 회당 `$0.033333`), Step C 라이브 배치 실측 전 로컬 기준 `liveMeasuredSpendUsd = null`

## 2. 빌드·비파괴 가드 감사
- `npx tsc --noEmit --pretty false`: **`EXIT 0`**
- `NEXT_DIST_DIR='.next/r22-build' npx next build --webpack`: **`EXIT 0`** (241/241 정적 페이지 빌드 성공)
- **Step A 결과**: 기존/병행 실패 3건(`[IM-03 & IM-04]`, `R2-X01`, `R2-X02`) 모두 해소되어 **UX R2 13/13 스위트 · 74/74 테스트 PASS** (`logs/ux-step-a-rerun.log` 3파일 30/30 PASS)
- **Step B 배포 준비**: 추가형 마이그레이션 `20261216000002_r22_shared_contracts_and_trends.sql` 원격 적용 후 `npm run build` 및 `git push origin main` 진행

## 3. 마이그레이션·라우트 롤백 가이드
- **원격 DDL(11개 신규 추가형 테이블)**: `supabase/migrations/20261216000002_r22_shared_contracts_and_trends.sql`은 기존 테이블·데이터를 변경하지 않는 `CREATE TABLE IF NOT EXISTS` 전용입니다. 필요 시 위 11개 테이블을 `DROP TABLE IF EXISTS`로 원복할 수 있습니다.
- **라우트·계약 롤백**: `/broker/w/trends` 및 `/api/broker/trends/**`는 신규 추가 라우트이며, 기존 에디션은 `p1.assembly.r2` 외 구버전 보존 분기를 유지합니다.

## 4. 섹션 9 UX & 릴리즈 게이트
- 전문가 10대 관점 점수: `4.70 -> 4.92 / 5.00` (기준 `>= 4.75`), 치명 결함 `0건`
- `[SIMULATED]` PPGT 점수: `4.52 -> 4.89 / 5.00` (핵심 과업 성공률 `100%`)
- 정직 고지: `T36 = NOT_RUN`, `R2-G08-04 = BLOCKED`, `R2-H01..H04 = NOT_RUN` (실고객 발송 0건 유지)
`,
  Overwrite:true,
  Path: