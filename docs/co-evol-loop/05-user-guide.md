# 05. 역할별 실전 사용자 가이드 (User Guide & Playbook — v2.1)

본 문서는 공진화 루프 v2.1을 실제로 사용하는 네 그룹(**베타 참가자 · 기획/검수 진행자 · 총괄 마스터 기획자 · 개발자/코딩 에이전트**)이 각각 무엇을 보고 어떻게 조작하면 되는지 눈높이에 맞춰 안내합니다.

---

## A. 대표공인중개사 · 베타 참가자님 가이드 (소요 시간: 약 5~10분)

1. **전용 안내서 열기 및 목차 이동**
   - 전달받으신 접속 주소(예: `/api/public/testguide-assets/kits/broker?qaKey=...` 또는 `#ch2` 포함 주소)를 누르면 실전 체험 안내서가 열리며, 왼쪽 목차를 누르면 원하는 장으로 즉시 스크롤 이동합니다.
   - 글씨가 작게 느껴지시면 오른쪽 위 **`[보통 | 크게 | 특대]`** 단추에서 **`[특대]`**를 눌러 주세요.
2. **익명 사용성 신호 안내 확인 (선택)**
   - 첫 화면 초록색 안내 상자에 적힌 대로 **성함·매물 내용·직접 적으신 답변 글자는 서버로 자동 전송되지 않습니다.**
   - 단계 완료나 도움말 펼침 여부조차 남기고 싶지 않으시다면 상단 체크박스(**`익명 단계 완료 신호 보내기`**)의 체크를 풀어 끄실 수 있습니다.
3. **먼저 도움말을 펼치지 않고 목표만 따라 해보기**
   - 각 단계의 파란색 **`🎯 목표`** 상자만 읽고 크리딜 화면에서 바로 진행해 보세요.
   - 어디를 눌러야 할지 10초 이상 막히실 때만 **`💡 막히셨나요? 누르실 위치 도움말 펼치기`**를 열어 보시면 됩니다.
   - 매물 주소 조회 시 건축물대장 표제부의 옛 건물명이 현재 간판명과 다르더라도 입력하신 제목을 덮어쓰지 않고 아래 **`[표제부 명칭 적용]`** 보조 칩으로만 안내되니 안심하고 진행하세요.
4. **PPTX 및 고해상도 벡터 PDF 받아 보기 & 확인서 복사**
   - IM 작업실에서 **`[PPTX 받기]`** 와 **`[PDF 저장]`** 을 누르면 동일한 슬라이드 구성과 차트를 갖춘 파일이 내려받아집니다(PDF도 모든 글자 드래그·복사·검색이 가능합니다).
   - 마지막 장에서 **`[📋 완료 확인서 한 번에 복사하기]`** 단추를 눌러 담당자 카카오톡 대화방에 붙여넣기(`Ctrl + V`) 해 주시면 끝납니다.

---

## B. 기획자 · 검수 진행자 가이드 (`QA_TESTER_ACCESS_KEY`, 회차당 약 1.5분)

베타 참가자 체험이 끝난 뒤 **`/testguide?qaKey=<기획자_또는_검수자_키>`**로 접속하여 **`🔄 최소 HITL 자동 진화 루프`** 보드를 확인합니다.

### 1단계: 상단 안전 가드 배지 3초 점검
- **`🔄 실측 신호 동기화`** 단추를 눌러 최신 데이터를 불러옵니다.
- **결정론 `35/35규칙 + v2.1 6센서 · 양음성 쌍 100%`** 및 **`홀드아웃(BRK-UX-06·10): 정상 (5.00)`** 배지를 확인합니다.
- 초기 베타 구간(`N < 20`)에서는 과적합 방지를 위해 **`소표본 비모수 모드 (R² 잠금)`**으로 표시되는 것이 정상입니다.

### 2단계: `Tier 1` 1탭 선택 카드 결정 (최대 3건, 건당 30초)
- **`⚖️ Tier 1 · 기획자 1탭 선택 안건`**에는 문구 표현, 안내 위치, 용어 승격처럼 **사람의 감각으로 방향만 찍어 주면 되는 안건이 최대 3개까지만** 올라옵니다(4위 이하 안건은 다음 회차 대기열에 자동 보관됩니다).
- 각 카드의 **질문**과 **안건 A / 안건 B 보장 문장**을 읽고 아래 세 단추 중 하나만 누르시면 됩니다.
  - **`[✓ 안건 A 채택]`** 또는 **`[✓ 안건 B 채택]`**: 해당 보장 문장이 `/value-spec` 5단 지시서로 확정되어 **PR 초안 준비 큐**로 이동합니다.
  - **`[⏸ 보류(HOLD)]`**: 이번 판본에서는 바꾸지 않고 다음 코호트 데이터를 더 지켜볼 때 누릅니다.

### 3단계: 실행 브리프 복사 전달
- 우측 상단 **`[📋 PR 초안·실행 브리프 복사]`** 단추를 눌러 복사된 마크다운 지시서를 개발팀 또는 코딩 에이전트에게 전달합니다.

---

## C. 총괄 마스터 기획자 가이드 (`QA_ACCESS_KEY` 전용)

총괄 마스터는 Tier 1 권한에 더해 **`Tier 2 · 기획 결손 및 공통 코어 심층 의제`**와 **`p-score.json` 가중치 정본**에 대한 단독 승인 권한을 가집니다.

1. **`Tier 2 (SPEC_DEFICIT)` 안건 처리하기**
   - 보드에 붉은색 **`🏛️ Tier 2 · 기획 결손 및 공통 코어 심층 의제 (🚫 자동 스펙 금지)`** 카드가 떠 있다면, ① 아직 정책이 정해지지 않은 요구(예: 공동중개 다중 사무소 표기)이거나 ② `WorkspaceShell.tsx`·`pptx-renderer.ts` 같은 핵심 공통 파일을 건드리는 안건입니다.
   - 입력칸에 **정책 결정 사유 메모**를 적은 뒤 **`[🏛️ 마스터 방향 확정]`**을 누르면 결정 시각·성함·사유·`p-score.json` SHA-256 해시가 감사 로그(`qa_tier2_governance_audit`)에 영구 기록됩니다.
2. **`P-Score` 가중치·임계값 개정 절차**
   - 누적 세션이 20회차 이상(`N >= 20`) 쌓여 가중치나 상한선을 조정할 때는 [`credeal/ssot/p-score.json`](../../credeal/ssot/p-score.json)만 수정한 뒤 `npx vitest run src/tests/qa/self-evolving-loop.test.tsx` 통과를 확인하고 PR로 반영합니다.

---

## D. 개발자 & AI 코딩 에이전트 실행 플레이북 (v2.1)

### 1. 표준 실브라우저 측정 → 루프 합성 순서
`run-self-evolving-loop.ts`는 `artifacts/qa/ppgt-broker-ux/broker-ux-ppgt-report.json`이 존재하면 그 실측 `armBRuns` 점수를 자동으로 읽어 홀드아웃과 백로그를 판정합니다. 따라서 UI·렌더러 수정 후에는 아래 순서로 실행하십시오.

```powershell
# 1. 프로덕션 번들 빌드 (run-broker-ux-ppgt.ts가 next start 서버를 기동함)
npm run build

# 2. 10대 페르소나 실브라우저 동적 DOM·스크롤·oklch·실공유 IM 측정 ($0 결정론 모드)
npm run ppgt:ux

# 3-A. 로컬 시드 데이터 기반 $0 드라이런
npm run loop:evolve:dry

# 3-B. 특정 베타 코호트 또는 전체 실운영 이벤트(--cohort all) 병합 실행
npm run loop:evolve
npm run loop:evolve -- --cohort all
```

실행 결과 파일:
- `artifacts/qa/ppgt-broker-ux/broker-ux-ppgt-report.{json,md}`: 10대 페르소나 `Arm A` vs `Arm B` 성적표 및 잔존 결함 백로그
- `artifacts/qa/self-evolving/evolution-queue.json`: 구조화된 전체 리포트, `operationalFriction`, 메타 KPI, 큐 목록
- `artifacts/qa/self-evolving/evolution-brief.md`: 섹션 `1-B` 실운영 이상 징후 및 실행 지시서

### 2. `READY_FOR_PR_DRAFT` 수선 및 배포 전 6대 필수 게이트
1. **`SPEC_DEFICIT` 수선 절대 금지**: `valueSpecChain === null` 또는 `autoSpecAllowed === false` 안건은 자동 코드 수정을 금지합니다.
2. **선행 실패 테스트 작성 (`/invariant-build`)**: 수정 전 `failingTestTarget`에 재현 테스트를 먼저 추가해 실패를 확인합니다.
3. **리프 파일 경계 준수 & 키트 미러링**: `sharedBlastRadiusPatterns` 파일을 침범하지 않으며, `docs/*-kit-v2.html` 수정 시 반드시 `credeal/ssot/qa-kits/*-kit-v2.html`과 바이트 단위로 동기화합니다.
4. **배포 전 필수 릴리즈 게이트 (PowerShell 5.1 기준 `;` 사용)**:
   ```powershell
   npx vitest run src/tests/unit/audit-261204-immunity.test.ts src/tests/qa/self-evolving-loop.test.tsx src/tests/workspace/broker-ux-ppgt-loop.test.ts src/tests/e2e/sangdeok-v3-regression.test.ts
   npm run preflight
   npm run typecheck
   npm run golden:fast
   npm run build
   ```

### 3. 부동산 뉴스(매거진) 구성·카피 상용화 골든 스위트 & 공진화 루프 운영 (v2.3)

부동산 뉴스레터는 단순 금칙어 차단을 넘어 **독자 눈높이(전문용어 무장벽 · `[무슨 일 / 매수자에게는 / 확인할 것]` 3칸 PB 자문 구조 · 2026 세무·여신 · 월간 HTML 수치표 및 톤 불변 점검표 · 4대 매수 목적 회신 프롬프트)**와 **중개인 요구(사실 고정형 거래 온도·기조 변별력·수기 입력 100% 보존·1:1 VIP 카톡 복붙팩)**를 결정론적 오라클(`R1-NL-COPY-01~10`, Playbook 23금칙 은유·14 AI 문체 표지 포함)과 슬롯별 무원문 수정률(`qa_byod_anonymized_diff`)로 지속 검증합니다.

```powershell
# 1. 10대 이중 행위자 페르소나(6 중개사 + 4 독자) 채점 및 6대 실전 시나리오 전수 쇼케이스 생성 ($0)
npm run ppgt:newsletter

# 2. 인간 중개인용 인터랙티브 카피 빨간펜 검수 보드 v2.3(HTML 키트 + SSOT 미러) 빌드
npm run ppgt:newsletter:kit

# 3. 오프라인 검수 보드에서 다운로드한 피드백 JSON을 공진화 루프에 즉시 투입
npx tsx scripts/qa/run-self-evolving-loop.ts --fixture credeal-newsletter-copy-feedback.json --dry-run

# 4. 12-카세트 반사실(Counterfactual) + Playbook v0.5(lexicon/rewrites/issues) + Repo Kit(T01~T18) 골든 오라클 일괄 실행
npx vitest run src/tests/golden/newsletter-editorial-craft-oracle.test.ts src/tests/golden/playbook-lexicon-and-rewrites.test.ts src/tests/golden/playbook-tone-and-issues.test.ts src/tests/golden/repokit-acceptance-t01-t18.test.ts
```

- **인간 중개인 휴먼 피드백 수집 보드 (v2.3)**: [`docs/04-newsletter-copy-redpen-kit-v2.html`](../04-newsletter-copy-redpen-kit-v2.html) (웹 서빙: `/api/public/testguide-assets/kits/newsletter-copy?qaKey=...`)를 전달하면 현업 중개인이 **마스터 로드맵(`WP-M1~M7`) 반영 6대 실전·경계 시나리오 × 전 구성 요소(22개 블록)**를 보며 ① 슬롯별 3초 신호등 판정(`PASS`/`EDIT`/`FAIL` + 사유 칩), ② 본문 드래그 빨간펜 구절 교정(`원문 → 현업 표현`), ③ 블라인드 A/B 1탭 투표를 수행하여 온라인(`/api/public/qa-workbench` `newsletter_copy_review_batch`) 또는 JSON 파일로 공진화 루프에 직결할 수 있습니다.

- **Track 1 (Tier 0 / Tier 1 빠른 순환)**: 후처리 포매터([`issue-clustering.ts`](../../src/domain/magazine/issue-clustering.ts)), 매물 브릿지([`deal-bridge-composer.ts`](../../src/domain/magazine/deal-bridge-composer.ts)), 알림톡·이메일 첫 60자 훅([`editorial-copy-contract.ts`](../../src/domain/magazine/editorial-copy-contract.ts))은 프롬프트 해시를 흔들지 않고 즉시 수선·개선됩니다. 중개인 발행 시 슬롯(`headline`, `briefing`, `unit_issue_brief`, `chart_note`, `deal_bridge`) 재수정률이 `40%` 이상 누적되면 구체 문장 예시가 포함된 **Concrete Copy A/B 1-Tap 카드**가 보드에 자동 생성됩니다(원문 텍스트 수집 `0바이트`).
- **Track 2 (Tier 2 Master 승인 + 프롬프트 해시 가드)**: [`magazine-taskflow.ts`](../../src/ai/prompts/magazine-taskflow.ts)는 [`credeal/ssot/p-score.json`](../../credeal/ssot/p-score.json)의 `sharedBlastRadiusPatterns`에 등록되어 있으므로, 원천 프롬프트 수정이 필요할 때는 12-카세트 전후 비교표를 확인한 뒤 마스터 승인 하에 `npm run golden:prompt-hash:update`를 수행합니다.

---

## E. 자주 묻는 질문 (Troubleshooting FAQ)

- **Q1. `npm run loop:evolve` 실행 시 `HOLDOUT_DRIFT: 봉인 홀드아웃 페르소나(BRK-UX-06 / BRK-UX-10) 점수 저하 또는 과락 발생`으로 멈췄습니다.**
  - 서킷브레이커가 정상 작동한 것입니다. `artifacts/qa/ppgt-broker-ux/broker-ux-ppgt-report.md`를 열어 어느 페르소나에서 감점/과락이 났는지 확인하십시오(예: `44px` 미만 버튼 추가, 공유 링크 시드 만료 등). 원인을 수정한 뒤 `npm run build` → `npm run ppgt:ux` → `npm run loop:evolve` 순서로 다시 실행하면 해제됩니다.
- **Q2. 브리프 `1-B` 섹션에 `BURST-IM-*`이나 `ERR-53FE`가 보이는데 왜 `PR 초안 준비 큐`에는 안 올라갔나요?**
  - `1`개 세션(`n=1`)에서만 발생한 이상 징후이기 때문입니다. 소표본 과적합 방지 규칙(`minSpatialCoLocationSessions: 2`)에 따라 브리프에는 개발자가 즉시 참고할 수 있도록 투명하게 표시하되, 자동 안건 승격은 `2`개 이상의 독립 세션에서 재현될 때 수행됩니다.
- **Q3. 기획자 키(`QA_TESTER_ACCESS_KEY`)로 접속했는데 Tier 2 카드 승인 단추가 비활성화되어 있습니다.**
  - 정상 동작입니다. 기획 결손(`SPEC_DEFICIT`) 및 공통 코어 파급 안건은 총괄 마스터 키(`QA_ACCESS_KEY`)로 접속했을 때만 승인할 수 있습니다.
