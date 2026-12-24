# CRE DealCard Agent Rules

## CI/CD Deployment Rules
- Vercel 자동 배포: `git push origin main`
- 배포 전 `npm run build` 로컬 검증 필수
- `npx vercel --prod` 대안 가능

## Rule 모듈 인덱스
| 모듈 | Rules | 적용 대상 |
|:---|:---|:---|
| [01-cre-lexicon](rules/01-cre-lexicon.md) | 1~4 | 용어/페르소나/비중복 렌더링 |
| [02-pipeline-engineering](rules/02-pipeline-engineering.md) | 5~10 | 게이트/단언/임계값/면수 |
| [03-im-core-domain](rules/03-im-core-domain.md) | 11~16 | im-core 도메인 계층 |
| [04-production-web](rules/04-production-web.md) | 17~25 | 타임아웃/해시/사진/Playwright |
| [05-posture-isolation](rules/05-posture-isolation.md) | 26~30 | 포스처별 격리/게이트 |
| [06-preflight-audit](rules/06-preflight-audit.md) | 31~46 | 파싱/면적/더미/문구/Sharp/API/렌더러/검증선행/Allowlist |
| [07-basic-im-ssot](rules/07-basic-im-ssot.md) | 45~47, 61~70 | Basic IM 표준/지적도/공시지가/Sharp CJK/스태킹/렌트롤 |
| [08-e2e-golden-test](rules/08-e2e-golden-test.md) | 41~44, 48~60 | 골든 E2E/감사/RCA |
| [09-subagent-hygiene](rules/09-subagent-hygiene.md) | 41~42 | 서브에이전트 위생/대형파일 금지 |
| [10-powershell-git](rules/10-powershell-git.md) | 43~45 | PowerShell Git 규칙 |
| [11-prompt-hygiene-cost](rules/11-prompt-hygiene-cost.md) | 46~48 | 프롬프트 위생/바이너리 제거/비용 실측 |
| [12-im-commercial-testing](rules/12-im-commercial-testing.md) | 71~79 | 워크트리 안전 빌드/PS 도구 요령/오라클 운영·키 약화 금지/단일 면적 해석기/점유 SSOT/공식 법정한도/병합 순서/시각 회귀 |
| [13-frontier-council](rules/13-frontier-council.md) | 80~84 | 3대 프론티어 위원회 가상 반출 게이트/구현자 배제/권위 상한/마스터 가중치 보정 |
| [14-web-5space-mobile-ux](rules/14-web-5space-mobile-ux.md) | 85~90 | 5대 공간 횡단 수정/상용 무균실(개발자 UI 금지)/iOS 시니어 기하/실DB 페이로드 보호/UAT 가이드 동기화 |
| [15-newsletter-v115-ssot](rules/15-newsletter-v115-ssot.md) | 91~94 | v11.5 단일 파이프라인/발송 안전 잠금/실거래·금리·세목 정직성/브리핑 자동 도출·온도·말투 연동 |
| [16-recovery-ux-and-empirical-ppgt](rules/16-recovery-ux-and-empirical-ppgt.md) | 95~100 | 422 원클릭 정직 복구/upsertWorkspaceItem 스냅샷 보존/route.ts 순수 export/PPGT 무파괴 동반 확장/jsdom 테스트 경계/UAT HTML 캡처 표준 |
| [17-im-ssot-and-honest-verification](rules/17-im-ssot-and-honest-verification.md) | 101~107 | IM 5대 필드 단일 정규화기 SSOT/형제 경로 전수 대조/실계정 DB 실물 게이트(`qa:im:live-parity`)/관측 경계 정직 보고/차트-KPI 기간·부호 정합/렌트롤 1급 전세/공간 항상성·비침습 미리보기·AI 시그니처 |
| [18-live-0to1-and-blind-boundary-guards](rules/18-live-0to1-and-blind-boundary-guards.md) | 108~112 | React 19 0건 계정 동기 Ref/IM AI 이중 지번 차단/PPTX A06 거리 접미사 보존·0소수점 오탐 금지/딜카드 수익률 수식어 필수/무샌드박스 0→1 4-Door 실운영 게이트(`qa:live:0to1`) |
| [19-hyper-essentialism-governance](rules/19-hyper-essentialism-governance.md) | 113~116 | 초에센셜리즘 화면 예산/1-Drawer-at-a-Time/다크 에어락·10초 취소/390×844·21px 시니어 거버넌스 게이트 |

> **Note to Agents**: This hub replaces the monolithic AGENTS.md. When you need specific rules, use the `view_file` tool to read the appropriate module in `.agents/rules/`.
