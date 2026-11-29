# 4대 워크스페이스 산출물 콘텐츠 · 디자인 지식 소스 파일 지도 (Tier 0 ~ Tier 4)

> **활용법**: 차기 세션에서 산출물(부동산뉴스 · 딜카드 · IM · 고객 소통 발송물)의 콘텐츠 프롬프트, 결정론 포맷터, 비주얼 렌더러(웹/OG/PPTX/이메일)를 고도화할 때 에이전트가 정확히 필요한 파일만 로드할 수 있도록 계층화한 SSOT 파일 맵입니다.

---

## Tier 0. 세션 시작 첫 턴 필독 도메인 규칙 & 디자인 헌법 (병렬 Read 대상)

| 순서 | 파일 경로 | 핵심 역할 및 절대 불변식 |
|:---:|:---|:---|
| 1 | `.agents/rules/01-cre-lexicon.md` | **Rule 1~5 & D1**: 페르소나 직접 표기 금지, 한국 CRE 표준 용어(`연 순수익률 (Cap Rate)` 등), 좌우 슬라이드 비중복, Basic/Pro IM 용어 계층, 임차인명 실명(IM) vs 업종 마스킹(티저) |
| 2 | `.agents/rules/03-im-core-domain.md` | **Rule 11~16**: `MobileIMSectionType` 3곳 연쇄 수정 의무, `im-core` 순수 도메인 방향성, `DISPLAY_LABEL_MAP` 8종 출처 배지, `runApprovalGate` 우회 금지 |
| 3 | `.agents/rules/07-basic-im-ssot.md` | **Rule 45~47, 61~70**: Basic IM 표준 9면 시퀀스 고정, Sharp 정수 좌표 & SVG 내 CJK 한글 금지(Tofu 방지), 스탯 카드 동적 스케일링, 물건 개요 11대 제원, `A27` 토지이용계획+지적도 통합, 10열 렌트롤+스태킹 비율 |
| 4 | `docs/handoff/deliverables-sota-v1/01_KOREAN_CRE_CONTENT_AND_DESIGN_CANON.md` | 한국 CRE 4대 매수자 아키타입별 3초 의사결정 기준, 콘텐츠 6대 철칙, 비주얼 디자인 6대 규범 |
| 5 | `docs/handoff/deliverables-sota-v1/02_4DELIVERABLES_UPGRADE_BACKLOG.md` | 4대 산출물별 구체적 콘텐츠·디자인 고도화 과제(`DC-SOTA-01 ~ 05`) |

---

## Tier 1. 공용 콘텐츠 가드레일 · 금액/면적 · 품질 오라클 코어 (전 산출물 공통)

프롬프트나 템플릿을 수정하기 전에 반드시 확인해야 하는 결정론적 가드레일과 채점 엔진입니다.

| 영역 | 핵심 파일 경로 | 주의사항 |
|:---|:---|:---|
| **어휘·문장·조사 오라클** | `src/lib/ux/lexicon.ts`<br>`src/lib/qa/ux-writing-and-content-oracle.ts` | 금지어, 괄호 조사(`을(를)`), 받침 불일치 조사, 말줄임표 절단, Poison 토큰(`NaN`, `undefined`, `[임차인A]`) 실시간 탐지 |
| **블라인드 방역 · 가격대 · 체언 교정** | `src/lib/deal-card/blind-guard.ts`<br>`src/lib/deal-card/price-band.ts`<br>`src/lib/deal-card/copy-limits.ts` | 상세 지번·건물명 유출 차단(법정동 `동4가` 숫자는 보존), 소수점 억 금지, 최소 5% 가격 밴드, 완결 체언형 문장 정리 |
| **단일 면적 · 임대차 · 법정 한도 SSOT** | `src/domain/building/mobile-im/resolve-total-area.ts`<br>`src/domain/building/mobile-im/lease-math.ts`<br>`src/domain/building/mobile-im/lease-vacancy.ts`<br>`src/domain/building/mobile-im/legal-limits.ts`<br>`src/lib/qa/unit-denominator-and-surface-oracle.ts` | **Rule 74~76**: 면적·자가사용 분모·법정 건폐율/용적률 계산을 별도 인라인 수식으로 재작성 금지(반드시 도메인 SSOT 호출) |
| **4대 산출물 PPGT 페르소나 & 100점 루브릭** | `src/lib/qa/unified-cre-rubric.ts`<br>`src/lib/qa/newsletter-ppgt-personas.ts`<br>`src/lib/qa/dealcard-ppgt-personas.ts`<br>`src/lib/qa/im-ppgt-personas.ts`<br>`src/lib/qa/inbox-ppgt-personas.ts` | 4대 서브시스템별 마이크로 타깃 페르소나 가중치 및 비보상(`floorRisk`) 과락 조건 정의 |
| **프롬프트 해시 관리 (Rule 18)** | `src/ai/prompts/*` 수정 시 | 프롬프트 문자열 변경 후 반드시 `npm run golden:prompt-hash:update` 실행하여 골든 해시 동기화 |

---

## Tier 2. 4대 산출물별 콘텐츠 생성기 & 비주얼 렌더러 정밀 경로 (Wave 분할 경계)

병렬 서브에이전트(`invoke_subagent`) 작업 시 아래 4개 산출물 트랙별로 담당 파일을 분리하면 충돌 없이 동시 고도화가 가능합니다.

### 트랙 1 — `📰 부동산뉴스 (Newsletter)` 산출물 (`DC-SOTA-01`)
- **AI 프롬프트 & 시황 클러스터링/생성**:
  - `src/ai/prompts/magazine-taskflow.ts`
  - `src/domain/magazine/issue-clustering.ts`
  - `src/domain/magazine/weekly-generator.ts`
  - `src/domain/magazine/monthly-stats-hydration.ts`, `monthly-stats-charts.ts`
  - `src/domain/magazine/magazine-teaser-cards.ts`, `deal-adapter.ts`
  - `src/domain/magazine/quality-gate.ts`, `src/lib/magazine/llm-guard.ts`
- **비주얼 디자인 렌더러 (웹 · OG · 이메일 · 카톡문)**:
  - 모바일/웹 리더 뷰: `src/app/(magazine)/magazine/[brokerId]/[date]/magazine-view.tsx`, `src/lib/magazine/view-helpers.ts`
  - 카톡 OG 이미지: `src/lib/magazine/og-image-render.tsx`, `og-image-data.ts`, `src/app/api/og/magazine/route.tsx`
  - 이메일 HTML & 카톡 텍스트: `src/domain/magazine/email-template.tsx`, `src/domain/magazine/templates/kakao-text.ts`, `src/lib/magazine/kakao-greeting.ts`

### 트랙 2 — `📄 블라인드 딜카드 (DealCard)` 산출물 (`DC-SOTA-02`)
- **AI 프롬프트 & 카피/태그 구조화**:
  - `src/ai/prompts/broker-deal-card.ts`, `src/ai/agents/broker-deal-card.ts`, `src/ai/schemas/broker-deal-card.ts`
  - `src/lib/deal-card/card4-schema.ts`, `field-strength-tags.ts`, `memo-pairing.ts`, `canonical-summary.ts`, `publish-content-gate.ts`
- **비주얼 디자인 렌더러 (카톡 OG · 공개 티저 웹 · 미리보기 카드)**:
  - 카톡 OG 썸네일: `src/app/api/og/deal/[id]/route.tsx`, `card/route.tsx`, `kakao/route.tsx`, `kakao-v2/route.tsx`
  - 공개 티저 웹 랜딩: `src/app/(public)/dc/[id]/page.tsx`, `GateRequestForm.tsx`
  - 카드 컴포넌트 & 법정 명함: `src/components/broker/deal-card/LiveDealCardPreviewCard.tsx`, `BlindDealCardPreview.tsx`, `src/lib/deal-card/verified-broker-profile.ts`

### 트랙 3 — `📊 IM 투자설명서 (Mobile Web & PPTX/PDF)` 산출물 (`DC-SOTA-03`)
- **AI 내러티브 프롬프트 & 투자 카피라이팅**:
  - `src/domain/building/mobile-im/narrative-prompt.ts`, `posture-prompts.ts`, `investor-copywriting.ts`, `broker-sales-tone-lexicon.ts`
  - `src/domain/building/mobile-im/im-section-generator.ts`, `premium-template-engine.ts`, `cre-quality-gate.ts`
- **모바일/웹 IM 디자인 렌더러**:
  - Basic/승인 모바일 뷰어: `src/app/(public)/im-lite/[buildingId]/mobile-im-viewer.tsx`, `hero-card.tsx`, `price-trend-chart.tsx`, `leverage-chart.tsx`, `dcf-heatmap.tsx`
  - 하위 섹션/갤러리/액션바: `src/app/(public)/im-lite/[buildingId]/components/{section-card,photo-gallery,kakao-static-map,floating-action-bar,im-inquiry-bottom-sheet}.tsx`
  - Pro IM 웹 뷰어: `src/app/(public)/im-pro/[grantId]/page.tsx`
- **16:9 PPTX / PDF 슬라이드 디자인 엔진**:
  - 코어 디자인 시스템 & 물리 예산: `src/domain/building/mobile-im/pptx/imlib.ts`, `text-budget.ts`, `utils/layout-physics.ts`, `utils/image-fit.ts`, `utils/image-optimizer.ts`
  - 시퀀서 & 바인더: `src/domain/building/mobile-im/pptx/deck-sequencer.ts`, `pro-deck-sequencer.ts`, `gallery-planner.ts`, `binder/{core-binders,archetype-builders,posture-builders,rent-roll-table-builder}.ts`
  - 슬라이드 아키타입: `src/domain/building/mobile-im/pptx/archetypes/a01~a27*.ts` (특히 `a02` 요약, `a04` 건물개요, `a06` 입지, `a14` 갤러리, `a23` 수익률, `a24` 렌트롤+스태킹, `a27` 토지이용계획+지적도)

### 트랙 4 — `💬 고객 소통 발송물 & 신뢰 시그니처` (`DC-SOTA-04`)
- 발송 메시지·이메일·알림 어댑터:
  - `src/domain/inbox/inbox-outbound.ts`
  - `src/lib/inbox/inbox-actions-outbound.ts`, `inbox-helpers.ts`
  - `src/lib/notification/message-adapter.ts`, `email-service.ts`
- 공인중개사 검증 프로필·법정 시그니처:
  - `src/lib/deal-card/verified-broker-profile.ts`

---

## Tier 3. 현업 중개인 기준 선택 문항 & 22종 산출물 쇼케이스 레퍼런스

- `src/lib/qa/output-showcase-scenarios.ts` — 뉴스레터 6종(`NL-*`) + 딜카드 8종(`DC-*`) + IM 8종(`IM-*`) 22대 표준 검증 시나리오
- `src/lib/qa/broker-followup-questions.ts` — 현업 중개사 선호 기준 8대 갈림길(문체·블라인드 수위·수익률 병기·사진 보호 등)
- `docs/impipe/basic-im-guide.md` (존재 시) 및 `.agents/rules/07-basic-im-ssot.md` — Basic IM 9면 구성 원칙

---

## Tier 4. 산출물 품질 골든 검증 스위트 & 릴리즈 게이트 (PowerShell 규격)

산출물 콘텐츠·디자인 변경 후 반드시 통과해야 하는 검증 파이프라인입니다.

```powershell
# 1. 프롬프트 파일(src/ai/prompts/*) 수정이 있었다면 해시 동기화
npm run golden:prompt-hash:update

# 2. Ring 1 결정론적 크로스 서피스 · 뉴스레터 · 팩트 · 런타임 어휘 골든 오라클 ($0)
npm run golden:fast ; if ($LASTEXITCODE -ne 0) { exit $LASTEXITCODE }
npx vitest run src/tests/golden/newsletter-content-oracle.test.ts src/tests/golden/fact-oracle.test.ts src/tests/deal-card/blind-guard.test.ts src/tests/deal-card/price-band-ssot.test.ts ; if ($LASTEXITCODE -ne 0) { exit $LASTEXITCODE }

# 3. PPTX 텍스트 예산 · 스태킹 · 갤러리 · 지적도 레이아웃 유닛 검증 ($0)
npx vitest run src/tests/unit/text-budget.test.ts src/tests/unit/imlib-label-ratio.test.ts src/tests/unit/gallery-planner.test.ts src/tests/unit/pro-deck-sequencer.test.ts ; if ($LASTEXITCODE -ne 0) { exit $LASTEXITCODE }

# 4. 프리플라이트 · 타입체크 · 프로덕션 빌드 · 모바일/멀티배율 실브라우저 UX 골든
npm run preflight ; if ($LASTEXITCODE -ne 0) { exit $LASTEXITCODE }
npx tsc --noEmit ; if ($LASTEXITCODE -ne 0) { exit $LASTEXITCODE }
npm run build ; if ($LASTEXITCODE -ne 0) { exit $LASTEXITCODE }
npm run test:ux-golden ; if ($LASTEXITCODE -ne 0) { exit $LASTEXITCODE }

# 5. (프롬프트·문체 대폭 변경 시 선택 실행) Ring 2 Anti-Sycophancy LLM Judge 품질 채점
# npm run golden:judge
```
