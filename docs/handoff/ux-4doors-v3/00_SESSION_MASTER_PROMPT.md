# 차기 세션 마스터프롬프트 (4대 공간 인지과학 · UX 라이팅 · 미니멀 에센셜리즘 고도화)

새 대화를 여신 뒤, 목적에 따라 아래 **옵션 A (바로 실행형 — 권장)** 또는 **옵션 B (`/plan` 설계 승인 후 실행형)** 중 하나를 그대로 복사해 첫 메시지로 붙여넣으시면 됩니다.

---

## 옵션 A. [권장] 원스톱 진단·설계·구현·골든검증 마스터프롬프트 (복붙용)

```text
cre-dealcard의 4대 핵심 작업공간(📰 부동산뉴스 · 📄 딜카드 · 📊 IM · 💬 고객 소통)과 공통 3열 셸(WorkspaceShell · WorkspaceList · BrokerHome4Doors)의 UI/UX를 더욱 ① 인지과학적(Cognitive Ergonomics), ② 한국어 UX 라이팅적(UX Writing), ③ Minimal Essential(그렉 맥커운식 뺄셈의 미학)하게 고도화 개선해줘.

[1단계: 컨텍스트 복원 — 첫 턴에 아래 지식 소스 5종을 병렬로 먼저 읽을 것]
- @[docs/handoff/ux-4doors-v3/01_COGNITIVE_UXWRITING_ESSENTIALISM_RUBRIC.md]
- @[docs/handoff/ux-4doors-v3/02_4DOORS_CURRENT_AUDIT_AND_BACKLOG.md]
- @[docs/handoff/ux-4doors-v3/03_KNOWLEDGE_SOURCE_FILE_MAP.md]
- @[docs/finaltest/UI_UX_PRINCIPLES_AND_3COL_ESSENTIALISM_GUIDE.md]
- @[.agents/rules/01-cre-lexicon.md]

[2단계: 4대 공간 정밀 대조 및 고도화 실행 목표 (CW-01 ~ CW-06)]
1. 인지과학 인체공학 (Cognitive Ergonomics):
   - 목록 원본 데이터가 0건일 때 불필요한 검색창·정렬·필터·[간단히|자세히] 툴바를 조건부 은닉(Progressive Disclosure)해 초심자 시선 분산을 차단할 것(단, 검색어 필터링 결과 0건일 때는 검색 초기화 유지).
   - 각 열의 첫 화면(Above-the-Fold) 청크를 4개 이하로 정돈하고, 3중 중첩 보더(Box-in-Box-in-Box)를 평탄화하며, 56px 유일 주 행동(Sole Primary CTA) 위계를 엄격히 지킬 것.
2. 한국어 CRE UX 라이팅 (UX Writing):
   - src/lib/ux/lexicon.ts(TERMS)를 단일 진실 공급원으로 삼아 4대 공간 간 미세 용어 편차(예: 딜카드 '매물 유형' vs IM '어떤 매물인가요?', '예시 채우기' vs '예시 넣기', '링크 닫기' vs '보낸 링크 잠그기', '사용법' vs '도움말' 등)를 전수 통일할 것.
   - 제목 바로 아래에서 제목 단어를 동어반복하는 에코(Echo) 캡션과 추상 한자어 명사 버튼을 제거하고, 중개인 작업공간(실무 동료체)과 고객 수신 화면(절제된 VIP 브리핑체, Rule 1 페르소나 직접 호명 금지)의 화법을 명확히 분리할 것.
3. Minimal Essential 뺄셈 (De-cluttering):
   - 클릭되지 않는 자기과시형 장식 배지(예: 딜카드 메모 헤더의 'AI 메모 생성', 딜카드·IM 3열 상단의 중복 '● 실시간 미리보기' 단독 박스 등)와 동일 시야 내 중복 버튼(예: 소통함 0건 화면의 상·하단 이중 '+ 고객 등록')을 과감히 덜어낼 것.
   - 4대 공간 모두 데스크톱(1400×880) 3열 상단 크롬 높이를 슬림하게 압축해 스크롤 없이 첫 화면에서 결과물 프리뷰 카드 전체가 시원하게 보이도록 개선할 것.

[3단계: 절대 불변 가드레일 & 완료 게이트]
- 기능(Capability) 손실 0건, 기존 data-testid 및 PreviewEditableUnit 셀렉터(validateEditorUnitTargets) 무결성 100% 보존.
- 터치 타깃은 rem(h-11) 대신 반드시 고정 px(min-w-[44px] min-h-[44px])을 유지하고, WCAG AA/AAA 명도비(#0055D4, #047857 등) 및 globals.css !important 래칫(<=82)을 절대 악화시키지 말 것.
- PowerShell 규칙(.agents/rules/10-powershell-git.md: '&&' 금지, git add -A 금지)을 준수하고, 구현 후 반드시 아래 5대 게이트를 모두 통과시킨 뒤 Before/After 개선 요약과 함께 보고해줘:
  1) npm run golden:fast
  2) npx vitest run src/tests/workspace/ux-lexicon-guard.test.ts src/tests/workspace/ux-foundation.test.ts
  3) npm run preflight ; npx tsc --noEmit ; npm run build
  4) npm run test:ux-golden
  5) (선택) 변경된 주요 화면(딜카드·IM·소통함·뉴스레터) 실브라우저 캡처 육안 검수
```

---

## 옵션 B. `/plan` 또는 `/boost` 선행 설계형 마스터프롬프트 (복붙용)

변경 범위와 문구 치환표를 먼저 눈으로 검토·승인한 뒤 병렬 서브에이전트 Wave로 실행하고 싶으실 때 사용하세요.

```text
/plan @[docs/handoff/ux-4doors-v3/01_COGNITIVE_UXWRITING_ESSENTIALISM_RUBRIC.md] @[docs/handoff/ux-4doors-v3/02_4DOORS_CURRENT_AUDIT_AND_BACKLOG.md] @[docs/handoff/ux-4doors-v3/03_KNOWLEDGE_SOURCE_FILE_MAP.md] 문서를 기반으로, cre-dealcard 4대 핵심 작업공간(부동산뉴스·딜카드·IM·고객 소통)과 공통 셸의 UI/UX를 인지과학·UX라이팅·미니멀 에센셜리즘 관점에서 고도화하는 실행 계획을 수립해줘.

계획서에는 다음 항목을 포함해줘:
1. CW-01(공통 셸·어휘 SSOT) → CW-02(딜카드) · CW-03(IM) · CW-04(고객 소통) · CW-05(부동산뉴스) 파일 충돌 없는 병렬 Wave 분할 구조
2. 4대 공간 전수 조사를 통해 확정한 [Before → After 마이크로카피 치환표] 및 [제거할 시각 소음(배지·중복 문구·중복 버튼·3열 상단 크롬) 목록]
3. 기존 G-UX-01 ~ G-UX-06 불변식 보존 및 신규 G-UX-07(용어 통일·빈 목록 은닉·3열 상단 크롬 높이 예산) 골든 검증 계획
```

---

## 옵션 C. 특정 1개 공간만 깊이 파고들 때 쓰는 핀셋 프롬프트 템플릿

한 세션에 한 공간씩 초정밀 조각(Deep Polish)을 원하실 때 `[대상 공간]`만 바꿔 사용하실 수 있습니다.

```text
@[docs/handoff/ux-4doors-v3/01_COGNITIVE_UXWRITING_ESSENTIALISM_RUBRIC.md] 와 @[docs/handoff/ux-4doors-v3/03_KNOWLEDGE_SOURCE_FILE_MAP.md] 를 기준으로, 오늘은 [📄 딜카드 (/broker/w/dealcards)] 공간 하나만 끝장 수준으로 다듬어줘.
1열 목록(0건/다건), 2열 입력 폼, 3열 미리보기, 그리고 연결된 공개 수신 화면(/dc/[id])까지 모든 레이블·도움말·버튼·배지·여백을 인지과학(4±1 청크, 에코 제거)과 미니멀 에센셜리즘 기준으로 정제하고, 수정 전후 실브라우저 스크린샷 비교(1400×880 normal & xlarge 21px)와 npm run golden:fast + npm run test:ux-golden 통과 결과를 보여줘.
```
