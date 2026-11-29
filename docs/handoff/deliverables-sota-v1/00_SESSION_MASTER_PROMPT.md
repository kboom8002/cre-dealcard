# 차기 세션 마스터프롬프트 — 4대 워크스페이스 산출물 콘텐츠 & 디자인 SOTA 고도화

> **구분 안내**:
> - 중개인이 조작하는 **작업공간(저작 툴) UI/UX** 고도화 세션 → `docs/handoff/ux-4doors-v3/00_SESSION_MASTER_PROMPT.md` 사용
> - 고객이 최종 수신하는 **4대 산출물(부동산뉴스 · 블라인드 딜카드 · 모바일/PPTX IM · 고객 소통 발송물)의 콘텐츠 및 디자인 품질** SOTA 고도화 세션 → **본 문서의 프롬프트 사용**

새 대화를 여신 뒤, 원하시는 진행 방식에 맞춰 **옵션 A (원스톱 진단·구현·골든검증)**, **옵션 B (`/plan`·`/boost` 설계 승인 후 병렬 실행)**, **옵션 C (산출물 1종 집중 조각)** 중 하나를 복사해 붙여넣으세요.

---

## 옵션 A. [권장] 4대 산출물 콘텐츠 · 디자인 SOTA 원스톱 고도화 마스터프롬프트 (복붙용)

```text
cre-dealcard 4대 워크스페이스가 생성하여 실제 고객에게 전달하는 4대 산출물(① 📰 부동산뉴스 웹·OG·이메일, ② 📄 블라인드 딜카드 카톡 OG·웹 티저·요약문, ③ 📊 모바일 IM 웹 및 16:9 Basic/Pro PPTX·PDF, ④ 💬 고객 소통 승인·제안 발송물 및 공인중개사 법정 시그니처)의 콘텐츠 설득력과 비주얼 디자인 품격을 한국 상업용 부동산 시장과 타깃 매수자(자산가·건물주, 사옥 수요 법인 대표·CFO, 밸류애드·신축 디벨로퍼) 눈높이에 맞춰 국내 최상위 자문사·PB 리포트 수준(SOTA)으로 고도화해줘.

[1단계: 컨텍스트 복원 — 첫 턴에 아래 지식 소스 5종을 병렬로 먼저 읽을 것]
- @[docs/handoff/deliverables-sota-v1/01_KOREAN_CRE_CONTENT_AND_DESIGN_CANON.md]
- @[docs/handoff/deliverables-sota-v1/02_4DELIVERABLES_UPGRADE_BACKLOG.md]
- @[docs/handoff/deliverables-sota-v1/03_DELIVERABLE_KNOWLEDGE_SOURCE_MAP.md]
- @[.agents/rules/01-cre-lexicon.md]
- @[.agents/rules/07-basic-im-ssot.md]

[2단계: 산출물별 콘텐츠 & 비주얼 디자인 고도화 핵심 목표 (DC-SOTA-01 ~ 05)]
1. 한국 CRE 타깃 매수자 맞춤 콘텐츠 깊이 (Rule 1 준수: 페르소나 직접 호명 절대 금지):
   - 근거 없는 분양 찌라시/AI 상투어('최적의 입지', '우량 자산', '시너지 극대화')를 전면 퇴출하고, [검증된 공부·임대차·실거래 수치 앵커 → 입지·상권·공법 인과 해석 → 매수 유형별(임대수익/사옥/신축·개발) 실질 효익] 3단 논증으로 프롬프트와 결정론 포맷터를 정교화할 것.
   - 부동산뉴스는 '금리·실거래 팩트 → 건물주·매수자 행동 함의(So What) → 엄선 블라인드 매물 연결'이 매끄러운 프라이빗 웰스 레터 품질로 끌어올리고, 딜카드는 100% 블라인드 보안 속에 매수자가 클릭할 수밖에 없는 물리적 킬러 팩트 3줄을 완결 체언형으로 구성할 것.
2. 기관급 비주얼 디자인 & 타이포그래피 디테일:
   - 모든 산출물의 금액·면적(㎡·평 병기)·수익률·층별 임대차 표에 고정폭 숫자 정렬(tabular-nums)과 한국어 어절 줄바꿈(keep-all + 긴 주소/법령 안전 개행)을 완비할 것.
   - 카톡 말풍선 OG 썸네일(딜카드·부동산뉴스)의 모바일 0.5초 시인성, 모바일 IM 웹(/im-lite) 표·지적도·사진 갤러리 가독성, 16:9 PPTX 슬라이드(imlib.ts, A01~A27)의 여백·스탯 동적 스케일링·10열 렌트롤+스태킹 조형미를 극대화할 것.
   - 전 산출물 하단의 공인중개사 법정 5항목 표기를 격식 있는 '어드바이저 시그니처 카드' 디자인으로 통일할 것.

[3단계: 절대 불변 가드레일 & 검증 게이트]
- 모의/더미 수치 날조 금지(Rule 34), 블라인드 티저 지번·건물명 유출 0건, IM 실제 임차인 상호 정직 표기(렌트롤 외 상호 날조 금지, Rule D1), Basic IM 표준 9면 시퀀스(Rule 47), Sharp 정수 좌표 및 SVG 내 CJK 한글 금지(Rule 61, 66), 도메인 면적·수익률 단일 해석기(Rule 74~76)를 엄격히 준수할 것.
- src/ai/prompts/* 수정 시 npm run golden:prompt-hash:update를 실행하고, PowerShell 규칙('&&' 금지, git add -A 금지)에 따라 아래 검증 게이트를 모두 통과한 뒤 실제 렌더링 전후 캡처(모바일 웹 · OG 이미지 · PPTX 슬라이드) 비교와 함께 보고해줘:
  1) npm run golden:fast
  2) npx vitest run src/tests/golden/newsletter-content-oracle.test.ts src/tests/golden/fact-oracle.test.ts src/tests/deal-card/blind-guard.test.ts src/tests/unit/text-budget.test.ts
  3) npm run preflight ; npx tsc --noEmit ; npm run build
  4) npm run test:ux-golden
```

---

## 옵션 B. `/plan` 또는 `/boost` 기반 4대 산출물 병렬 Wave 설계형 마스터프롬프트 (복붙용)

범위가 넓은 4대 산출물을 파일 충돌 없는 병렬 서브에이전트 Wave로 체계적으로 고도화하고 싶으실 때 사용하세요.

```text
/plan @[docs/handoff/deliverables-sota-v1/01_KOREAN_CRE_CONTENT_AND_DESIGN_CANON.md] @[docs/handoff/deliverables-sota-v1/02_4DELIVERABLES_UPGRADE_BACKLOG.md] @[docs/handoff/deliverables-sota-v1/03_DELIVERABLE_KNOWLEDGE_SOURCE_MAP.md] 문서를 기반으로, cre-dealcard 4대 산출물(부동산뉴스 · 블라인드 딜카드 · 모바일/PPTX IM · 고객 소통 발송물)의 콘텐츠 설득력과 비주얼 디자인 품질을 한국 상업용 부동산 시장 및 타깃 고객 눈높이 SOTA 수준으로 고도화하는 실행 계획을 수립해줘.

계획서에는 다음 내용을 반드시 포함해줘:
1. 현행 22종 대표 산출물(/qa-broker/showcase 시나리오) 및 프롬프트·렌더러 실측 감사를 통해 도출한 산출물별 [콘텐츠 약점(AI 상투어·논리 비약) 및 디자인 약점(타이포·여백·표·OG·슬라이드 밀도)] 구체 진단
2. Tier 2 파일 소유권 경계에 따른 병렬 실행 Wave 설계 (Wave 1 공통 어드바이저 시그니처·오라클 → Wave 2A 부동산뉴스 · Wave 2B 딜카드 · Wave 2C 모바일/PPTX IM · Wave 2D 고객 소통 발송물 → Wave 3 쇼케이스·실화면 시각 검증)
3. CRE-PPGT-100(unified-cre-rubric.ts), ux-writing-and-content-oracle.ts, PPTX 기하/텍스트 예산 게이트 및 필요 시 Ring 2(golden:judge) 검증 계획
```

---

## 옵션 C. 특정 산출물 1종만 초정밀 마스터피스 수준으로 깎는 핀셋 프롬프트 템플릿

한 세션에 한 산출물(예: **모바일·PPTX IM** 또는 **부동산뉴스** 또는 **블라인드 딜카드**)만 집중해서 끝장 디테일을 잡고 싶으실 때 `[대상 산출물 트랙]`만 골라 사용하세요.

```text
@[docs/handoff/deliverables-sota-v1/01_KOREAN_CRE_CONTENT_AND_DESIGN_CANON.md] 와 @[docs/handoff/deliverables-sota-v1/03_DELIVERABLE_KNOWLEDGE_SOURCE_MAP.md] 를 기준으로, 이번 세션에서는 [트랙 3 — 📊 IM 투자설명서 (모바일 IM 웹 /im-lite + Basic 9면 & Pro 16:9 PPTX)] 산출물의 콘텐츠와 디자인 품질만 국내 최상위 상업용 부동산 자문사 리포트 수준으로 집중 고도화해줘.

실제 시드 매물(수익형·사옥형·신축개발형)의 모바일 IM 웹 화면과 생성된 PPTX 슬라이드를 직접 렌더링·캡처하여 현재 문장 설득력과 시각 조판 디테일의 아쉬운 점을 먼저 전수 진단한 뒤, 프롬프트·카피라이터·웹 뷰어·PPTX 아키타입을 개선하고 Before/After 시각 캡처와 골든 테스트 통과 결과를 제시해줘.
```
