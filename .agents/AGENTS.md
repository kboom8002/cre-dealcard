# CRE DealCard Agent Rules

> **최우선 규칙**: [00-domain-constitution](rules/00-domain-constitution.md)(불변 도메인 헌법)이 아래 모든 모듈보다 우선합니다. 하위 규칙이 헌법과 충돌하면 헌법을 따르고, 충돌 사실을 보고하세요. 헌법 조항과 품질 게이트 기준은 대표 승인 없이 바꾸지 않습니다.

## CI/CD Deployment Rules
- Vercel 자동 배포: `git push origin main`
- **2계층 릴리즈 게이트 (헌법 §8 · 대표 승인 완료)**:
  1. **Track Inner-Loop (`--cycle=c1|c2|c3`)** — 사이클 내 반복 수정 배치 배포 시(공통 코어 미변경):
     - **C1 (T1 딜카드 · T2 IM)**: `npm run release:gate:c1` → `npm run release:gate:c1:live` → push/배포 → `npm run release:verify:c1` (`im-parity-http` + `exact-replay --only=stage0,stage1,stage2,stage3`, 뉴스레터·인박스 생략)
     - **C2 (T5 UI/UX · T6 구조)**: `npm run release:gate:c2` → `npm run release:gate:c2:live` → push/배포 → `npm run release:verify:c2` (`qa:essentialism:pack` 24셀)
     - **C3 (T3 뉴스레터·시장동향 · T4 소통)**: `npm run release:gate:c3` → `npm run release:gate:c3:live` → push/배포 → `npm run release:verify:c3` (`live-0to1 --only=stage_a,stage_b,stage_d,stage_e` + `exact-replay --only=stage0,stage1,stage4`)
  2. **Cycle Graduation / Core Gate (`--cycle=full`, 기본값)** — ① 사이클 졸업·`MAINTENANCE` 동결 직전 1회, ② 공통 코어 경로(`src/lib/workspace/`, `src/domain/editorial/`, `src/middleware.ts`, `src/proxy.ts`, `supabase/migrations/`, `scripts/release/`, `package.json`, `next.config.*`, `.agents/rules/00-domain-constitution.md`) 변경 시 필수:
     - **배포 전**: `npm run release:gate`(tsc → 초에센셜리즘 감사 → 뉴스레터 편집 게이트 → 헌법·핵심 회귀 테스트 전수 → build) 통과 후, `npm run release:gate:live`(시장 신선도 → 8권역 시장동향 → 뉴스레터 실물 → IM 파리티 DB) 통과
     - **배포 직후**: `npm run release:verify:prod`(IM 실서버 HTTP 파리티 → 무샌드박스 0→1 4-Door E2E, 일회용 `@credeal.test` 계정·잔여 행 0건)
- 게이트가 실패하면 게이트를 약하게 고치지 말고 산출물을 고칩니다.
- `npx vercel --prod` 대안 가능
- 정본 QA 스크립트 목록은 [scripts/qa/README.md](../scripts/qa/README.md)를 따르며, `scripts/qa/_archive/`의 스크립트는 실행하지 않습니다.

## Rule 모듈 인덱스
상태: `현행` = 그대로 적용 · `부분 대체` = 일부 조항이 헌법으로 대체됨(해당 조항에 표시) · `역사 기록` = 특정 시점 교훈, 현행 코드와 다르면 코드·헌법 우선

| 모듈 | Rules | 적용 대상 | 상태 |
|:---|:---|:---|:---|
| [00-domain-constitution](rules/00-domain-constitution.md) | §1~§8 | **불변 도메인 헌법**: 공개 경계(딜카드 블라인드·IM 상세 공개)/수익률 이름·분모/금액·면적 표기/확정치 우선/빈칸 정직성/뉴스레터 편집 헌장/화면 감산/사람 결정·기준선 보호 | 현행(최우선) |
| [01-cre-lexicon](rules/01-cre-lexicon.md) | 1~4 | 용어/페르소나/비중복 렌더링 | 부분 대체(Rule 2 수익률 명칭 → 헌법 §2·Rule 119) |
| [02-pipeline-engineering](rules/02-pipeline-engineering.md) | 5~10 | 게이트/단언/임계값/면수 | 현행 |
| [03-im-core-domain](rules/03-im-core-domain.md) | 11~16 | im-core 도메인 계층 | 역사 기록 |
| [04-production-web](rules/04-production-web.md) | 17~25 | 타임아웃/해시/사진/Playwright | 현행 |
| [05-posture-isolation](rules/05-posture-isolation.md) | 26~30 | 포스처별 격리/게이트 | 역사 기록 |
| [06-preflight-audit](rules/06-preflight-audit.md) | 31~46 | 파싱/면적/더미/문구/Sharp/API/렌더러/검증선행/Allowlist | 현행 |
| [07-basic-im-ssot](rules/07-basic-im-ssot.md) | 45~47, 61~70 | Basic IM 표준/지적도/공시지가/Sharp CJK/스태킹/렌트롤 | 현행 |
| [08-e2e-golden-test](rules/08-e2e-golden-test.md) | 41~44, 48~60 | 골든 E2E/감사/RCA | 현행 |
| [09-subagent-hygiene](rules/09-subagent-hygiene.md) | 41~42 | 서브에이전트 위생/대형파일 금지 | 현행 |
| [10-powershell-git](rules/10-powershell-git.md) | 43~45 | PowerShell Git 규칙 | 현행 |
| [11-prompt-hygiene-cost](rules/11-prompt-hygiene-cost.md) | 46~48 | 프롬프트 위생/바이너리 제거/비용 실측 | 현행 |
| [12-im-commercial-testing](rules/12-im-commercial-testing.md) | 71~79 | 워크트리 안전 빌드/PS 도구 요령/오라클 운영·키 약화 금지/단일 면적 해석기/점유 SSOT/공식 법정한도/병합 순서/시각 회귀 | 현행 |
| [13-frontier-council](rules/13-frontier-council.md) | 80~84 | 3대 프론티어 위원회 가상 반출 게이트/구현자 배제/권위 상한/마스터 가중치 보정 | 현행 |
| [14-web-5space-mobile-ux](rules/14-web-5space-mobile-ux.md) | 85~90 | 5대 공간 횡단 수정/상용 무균실(개발자 UI 금지)/iOS 시니어 기하/실DB 페이로드 보호/UAT 가이드 동기화 | 현행 |
| [15-newsletter-v115-ssot](rules/15-newsletter-v115-ssot.md) | 91~94 | v11.5 단일 파이프라인/발송 안전 잠금/실거래·금리·세목 정직성/브리핑 자동 도출·온도·말투 연동 | 부분 대체(Rule 94 브리핑 줄 수 → 헌법 §6·Rule 117) |
| [16-recovery-ux-and-empirical-ppgt](rules/16-recovery-ux-and-empirical-ppgt.md) | 95~100 | 422 원클릭 정직 복구/upsertWorkspaceItem 스냅샷 보존/route.ts 순수 export/PPGT 무파괴 동반 확장/jsdom 테스트 경계/UAT HTML 캡처 표준 | 현행 |
| [17-im-ssot-and-honest-verification](rules/17-im-ssot-and-honest-verification.md) | 101~107 | IM 5대 필드 단일 정규화기 SSOT/형제 경로 전수 대조/실계정 DB 실물 게이트(`qa:im:live-parity`)/관측 경계 정직 보고/차트-KPI 기간·부호 정합/렌트롤 1급 전세/공간 항상성·비침습 미리보기·AI 시그니처 | 부분 대체(102 블라인드 마스킹 항목 → 헌법 §1) |
| [18-live-0to1-and-blind-boundary-guards](rules/18-live-0to1-and-blind-boundary-guards.md) | 108~112 | React 19 0건 계정 동기 Ref/IM AI 서술문 지번 반복 금지/PPTX A06 거리 접미사 보존·0소수점 오탐 금지/딜카드 수익률 수식어 필수/무샌드박스 0→1 4-Door 실운영 게이트(`qa:live:0to1`) | 부분 대체(109·110 적용 범위 → 헌법 §1) |
| [19-hyper-essentialism-governance](rules/19-hyper-essentialism-governance.md) | 113~116 | 초에센셜리즘 화면 예산/1-Drawer-at-a-Time/다크 에어락·10초 취소/390×844·21px 시니어 거버넌스 게이트 | 현행 |
| [20-korean-cre-editorial-ssot](rules/20-korean-cre-editorial-ssot.md) | 117~120 | 3자 합의 한국 CRE 편집 불변식/필터·포매터·어휘 단일 코드 SSoT(`src/domain/editorial/`)/수익률·약어 경계/동치 회귀 게이트 | 현행 |

> **Note to Agents**: This hub replaces the monolithic AGENTS.md. When you need specific rules, use the `view_file` tool to read the appropriate module in `.agents/rules/`. Always read `00-domain-constitution.md` first.
