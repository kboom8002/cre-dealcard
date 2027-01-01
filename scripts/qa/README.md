# scripts/qa — 정본 QA 스크립트 안내

크리딜 배포·검수에 쓰는 정본 게이트는 아래뿐입니다. 배포 절차는 [.agents/AGENTS.md](../../.agents/AGENTS.md)와 [헌법 §8](../../.agents/rules/00-domain-constitution.md)을 따릅니다.

## 1. 릴리즈 게이트 (먼저 이것만 쓰세요)

| 명령 | 시점 | 묶음 |
|---|---|---|
| `npm run release:gate` | 배포 전 · 졸업/코어 전수(`full`) | tsc → `qa:essentialism:audit` → `qa:newsletter:editorial` → 헌법·핵심 회귀 테스트 전수 → build |
| `npm run release:gate:live` | 배포 전 · 졸업/코어 DB(`full`) | `qa:market:freshness` → `qa:trends:live-audit` → `qa:newsletter:live-audit` → `qa:im:live-parity --skip-live-http` |
| `npm run release:verify:prod` | 배포 직후 · 졸업/코어(`full`) | `qa:im:live-parity` → `qa:live:0to1` |
| `npm run release:gate:c1` / `:c1:live` / `release:verify:c1` | **C1 Inner-Loop** (T1·T2 딜카드/IM) | `tsc`+`essentialism`+C1/헌법 Vitest → `im-parity-db` → `im-parity-http`+`exact-replay(stage0..3)` |
| `npm run release:gate:c2` / `:c2:live` / `release:verify:c2` | **C2 Inner-Loop** (T5·T6 UI/구조) | `tsc`+`essentialism`+C2/헌법 Vitest+`build` → `im-parity-db` → `qa:essentialism:pack(24셀)` |
| `npm run release:gate:c3` / `:c3:live` / `release:verify:c3` | **C3 Inner-Loop** (T3·T4 뉴스/소통) | `tsc`+`essentialism`+`newsletter-editorial`+C3/헌법 Vitest → `market/trends/newsletter-live` → `live-0to1(A,B,D,E)`+`exact-replay(0,1,4)` |

실행기: [scripts/release/release-gate.mts](../release/release-gate.mts) · 프리셋 SSOT: [scripts/release/release-gate-presets.ts](../release/release-gate-presets.ts) (`--cycle=full|c1|c2|c3`, `--with-build`, `--strict-core`, `--list`, `--from=<id>`, `--only=<id>`, 기록은 `.data/release-gate/`).

## 2. 개별 정본 게이트

| 스크립트 | npm 명령 | 용도 |
|---|---|---|
| `essentialism-audit-gate.mts` | `qa:essentialism:audit` | 초에센셜리즘 정적 감사 (4-Door·14px·단일 CTA) |
| `newsletter-editorial-gate.mts` | `qa:newsletter:editorial` | 뉴스레터 금액 표기·로봇 문체·8권역 시장동향 스윕 |
| `newsletter-live-audit.mts` | `qa:newsletter:live-audit` | 운영 v11.5 정본 앙상블 실물 감사 (`--regenerate`는 재생성, `--crawl-news`는 전문 수집) |
| `blind-newsroom-turing-gate.mts` | `qa:newsletter:turing` | 실존 한국 경제지 CRE 기사 15편 대 운영 R6 카드 15편 블라인드 뉴스룸 튜링 게이트 |
| `market-freshness-gate.mts` | `qa:market:freshness` | 뉴스·실거래·금리·R-ONE 신선도 |
| `trends-live-audit.mts` | `qa:trends:live-audit` | 8권역 시장동향 실물 감사 (`--backfill-sigungu` 백필) |
| `live-0to1-4door-e2e.mts` | `qa:live:0to1` | 배포 후 무샌드박스 0→1 4-Door E2E |
| `tester-accounts-preflight.mts` | `qa:uat:preflight` | 테스터 실계정 읽기 전용 프리플라이트 스캔 (법정 5/5 · 기준일 이후 기사 혼입 · 렌트롤/면적 정합) |
| `uat-guide-exact-replay-and-5surface-oracle.mts` | `qa:uat:exact-replay` | UAT HTML 점검서 원문 완주 + 5면(딜카드·/dc·Web IM·PPTX·PDF) 숫자 교차 오라클 + 동적 카오스 E2E & 합본 팩 추출 |
| `gold10-board.mts` | `qa:gold10:board` | 골든 10선 실물 품평 보드 생성 (일회용 테스트 계정) |
| `gold10-ingest.mts` | `qa:gold10:ingest` | 품평 결과 JSON → 익명화 기준 픽스처 고정 |
| `flywheel-evolution-digest.mts` | `qa:flywheel:digest` | 비식별 Before→After 수정 원장(`ai_revision_diffs`) 및 `<80%` 확신도 보정·골든 후보 다이제스트 |

`scripts/release/im-live-parity-gate.ts`(`qa:im:live-parity`)도 정본 게이트입니다.

## 3. 그 밖의 스크립트

- 위 목록에 없는 `scripts/qa/*`는 특정 라운드(위원회 팩, PPGT, L9 UAT 등)용 도구입니다. 해당 작업을 명시적으로 이어갈 때만 씁니다.
- 딜카드 3-LLM 모범 레퍼런스 & 루브릭 위원회: `export-dealcard-ref-council-kit.mts`(`npm run qa:dealcard:ref-kit`, `.data/dealcard-ref-council/` 생성) → 외부 3대 LLM 응답 투입 후 `ingest-dealcard-ref-council.mts`(`npm run qa:dealcard:ref-ingest`, `--self-test`, `--promote-ssot`).
- 제안서(IM) 카피 3-LLM 모범 레퍼런스 & 루브릭 위원회: `export-im-ref-council-kit.mts`(`npm run qa:im:ref-kit`, `.data/im-ref-council/` 생성) → 외부 3대 LLM 응답 투입 후 `ingest-im-ref-council.mts`(`npm run qa:im:ref-ingest`, `--self-test`, `--promote-ssot`).
- 유틸리티: `ocr-leak-check.ps1`(이미지 PII 누출 점검), `export-im-pptx-com.ps1`(PPTX → 이미지 변환).
- **`_archive/`의 스크립트는 실행하지 않습니다.** 어떤 npm 명령·CI·규칙에서도 참조되지 않는 지난 라운드 일회성 스크립트이며, 이동하면서 상대 경로 import가 깨져 있습니다(타입 검사 대상에서도 제외).
