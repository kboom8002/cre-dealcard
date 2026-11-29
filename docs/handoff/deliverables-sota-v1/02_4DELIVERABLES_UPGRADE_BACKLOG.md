# 4대 워크스페이스 산출물 콘텐츠 · 디자인 SOTA 고도화 백로그 (`DC-SOTA-01 ~ 05`)

> **기준 시점**: 커밋 `b2181834`
> **대상**: 중개인이 사용하는 에디터 내부 UI가 아니라, **최종 발행되어 고객(매수자·건물주·법인 대표·구독자)의 카카오톡·모바일 웹·이메일·회의실 스크린에 올라가는 4대 산출물 자체**의 콘텐츠 깊이와 시각적 완성도 고도화 과제입니다.

---

## 산출물 고도화 5대 트랙 요약

| 트랙 ID | 대상 산출물 | 고객 수신 채널 (Surfaces) | 핵심 콘텐츠 & 디자인 고도화 목표 |
|:---|:---|:---|:---|
| **`DC-SOTA-01`** | **① 부동산뉴스 (매거진)** | `/magazine/[slug]/[date]` 웹<br>카톡 OG 썸네일 · 이메일 HTML · 카톡 발송문 | PB 웰스 레터급 시황 인사이트(`Fact → So What → 매물 연결`), 일간·주간·월간 시각 리듬 차별화, 에디토리얼 타이포그래피 & 차트 품격 개선 |
| **`DC-SOTA-02`** | **② 블라인드 딜카드** | 카톡 OG 썸네일(`/api/og/deal/…`)<br>공개 웹(`/dc/[id]`) · 카톡 요약문 | 블라인드 100% 유지 하에 매수 유형(`수익형/사옥형/개발형`)별 킬러 팩트 3줄 정밀화, 카톡 말풍선 0.5초 시인성 & `/dc/[id]` 프레스티지 티저 디자인 |
| **`DC-SOTA-03`** | **③ IM 투자설명서** | 모바일 IM(`/im-lite/[id]`)<br>Pro IM(`/im-pro/[id]`)<br>16:9 PPTX(Basic 9면 / Pro) & PDF | 기관급 3단 투자 논증(공부 수치 앵커 → 입지·공법 해석 → 수익/활용 효익), 모바일 표·갤러리·지적도 가독성 및 PPTX 슬라이드 조판 디테일 극대화 |
| **`DC-SOTA-04`** | **④ 고객 소통 발송물 & 명함 인장** | 카톡 승인·제안 메시지<br>제안 이메일 HTML<br>전 산출물 하단 법정 명함 푸터 | VIP·법인 비서실 발송용 정중하고 간결한 상황별 메시지 문체 정제, 전 산출물 공통 '공인중개사 어드바이저 시그니처 카드' 디자인 품격 통일 |
| **`DC-SOTA-05`** | **⑤ 22종 쇼케이스 & 골든 판정** | `/qa-showcase` · `/qa-broker/showcase`<br>`CRE-PPGT-100` & `Ring 2 Judge` | 22종 대표 산출물(`NL 6 + DC 8 + IM 8`) 재생성·시각 대조, `CRE-PPGT-100` 비보상 점수(`>= 90`, `floorRisk = 0`) 및 PPTX 시각/기하 무결성 입증 |

---

## 트랙별 세부 진단 및 고도화 포인트

### 1. `DC-SOTA-01` — `📰 부동산뉴스` (일간 · 주간 · 월간 에디션)
- **콘텐츠 고도화 포인트**:
  - `src/ai/prompts/magazine-taskflow.ts`, `src/domain/magazine/issue-clustering.ts`, `weekly-generator.ts`, `monthly-stats-hydration.ts`:
    1. **시장 팩트 → 건물주·매수자 행동 함의(So What) 직결**: 단순 뉴스 요약이 아니라 *"시중은행 상가담보 금리가 4% 초반에 안착하면서, 강남·마포권 연 3.8~4.3%대 코너 근생의 대출 레버리지 매수 문의가 되살아나고 있습니다"* 처럼 현장 중개사만의 통찰이 살아나도록 프롬프트 Few-Shot 및 결정론 포맷터 정교화.
    2. **발행 주기별 정체성 선명화**: 일간(30초 핵심 시황 3줄 + 속보 2건) · 주간(권역 거래 흐름 + 핵심 이슈 심층 해설) · 월간(한국부동산원 R-ONE·실거래 지표 그래픽 2종 + 월간 시장 총평).
    3. **관망·하락장(`cautious`/`neutral`) 신뢰 어조**: 억지 낙관론 대신 리스크 요인과 선별 매수 기준(대지 가치·우량 임차 중심)을 차분히 짚어 자산가의 신뢰를 얻는 어조 강화.
- **디자인 고도화 포인트**:
  - `src/app/(magazine)/magazine/[brokerId]/[date]/magazine-view.tsx`, `src/lib/magazine/og-image-render.tsx`, `src/domain/magazine/email-template.tsx`:
    1. 모바일 첫 화면 마스트헤드(발행인 프로필 · 발행일 · 대표 헤드라인 · 3줄 핵심 요약 박스)의 여백·자간·숫자 하이라이트를 프라이빗 뱅킹 레터 수준으로 정제.
    2. 본문 내 삽입되는 추천 블라인드 매물 카드(`magazine-teaser-cards.ts`)와 기사 영역 사이의 시각적 호흡 및 클릭 유도 버튼 품격 개선.
    3. 카톡 공유 시 뜨는 매거진 OG 이미지(`og-image-render.tsx`)의 가독성과 브랜드 인장 정돈.

---

### 2. `DC-SOTA-02` — `📄 블라인드 딜카드` (카톡 OG · `/dc/[id]` · 카톡 복사문)
- **콘텐츠 고도화 포인트**:
  - `src/ai/prompts/broker-deal-card.ts`, `src/lib/deal-card/{copy-limits.ts,field-strength-tags.ts,memo-pairing.ts,canonical-summary.ts}`:
    1. **3대 매물 유형(`income` / `owner_occupied` / `value_add`)별 킬러 셀링포인트 정교화**:
       - `임대수익용`: 만실 여부, 우량 임차 업종(메디컬·프랜차이즈·오피스), 연 수익률/월세 규모, 코너·역세권 수요 지속성.
       - `사옥용`: 즉시 입주(명도) 가능 층·면적, 역 도보 시간, 자주식 주차 대수, 대로변 가시성(간판권)·층고.
       - `신축·개발용`: 대지면적·용도지역, 법정 용적률 대비 잔여 증축 여력, 접도 폭(코너/양면 도로), 인근 신축 사례 대비 토지 단가 매력.
    2. **추상어 필터링 & 완결 체언형 리듬**: *"투자가치 우수"*, *"접근성 양호"* 같은 밋밋한 문구를 구체적 물리 특성 문구로 치환하고, 3줄 장점의 길이 균형(각 줄 18~28자 내외 한 호흡)을 맞춤.
- **디자인 고도화 포인트**:
  - `src/app/api/og/deal/[id]/{route,card/route,kakao/route,kakao-v2/route}.tsx`, `src/components/broker/deal-card/LiveDealCardPreviewCard.tsx`, `src/app/(public)/dc/[id]/page.tsx`:
    1. 카톡 OG 이미지 4사분면(`지역` · `용도` · `연면적/토지면적` · `가격대`) 타이포그래피 선명도 및 긴 법정동/용도명 자동 스케일링 점검.
    2. `/dc/[id]` 공개 티저 웹페이지의 상단 히어로 다크 카드, 핵심 강점 태그, 검증 배지(`건축물대장 확인` 등), 하단 `[상세 제안서(IM) 요청]` 전환 영역의 고급감 및 신뢰감 강화.

---

### 3. `DC-SOTA-03` — `📊 IM 투자설명서` (모바일 IM 웹 · 16:9 Basic/Pro PPTX & PDF)
- **콘텐츠 고도화 포인트**:
  - `src/domain/building/mobile-im/{narrative-prompt.ts,posture-prompts.ts,investor-copywriting.ts,broker-sales-tone-lexicon.ts,premium-template-engine.ts}`:
    1. **기관급 투자 하이라이트(Executive Summary) 3단 구조화**: 각 투자 포인트가 `[핵심 강점 한 줄 정의] + [검증 수치·공부 근거] + [매수자 기대 효과]`로 빈틈없이 맞물리도록 다듬기.
    2. **입지·상권(`location`) & 토지·공법(`land`) 서술 고도화**: 단순 반경 나열이 아니라 주동선·배후 오피스/주거 수요·도로 접면의 상업적 가치와 용도지역별 건축 활용성을 한국 CRE 실무 언어로 해설.
    3. **수익률·임대차(`yieldFormula` / `rentRollStacking`) 해석 정교화**: 현행 임대차와 안정화(만실/임대료 현실화) 시나리오의 전제 조건을 과장 없이 명료하게 제시.
- **디자인 고도화 포인트**:
  - **모바일 IM 웹 (`src/app/(public)/im-lite/[buildingId]/mobile-im-viewer.tsx`, `hero-card.tsx`, `components/{section-card,photo-gallery,floating-action-bar}.tsx`)**:
    1. 표지 히어로 카드·핵심 지표 그리드·섹션 카드 헤더·프로베넌스 배지(`DISPLAY_LABEL_MAP`)·층별 임대차 표·사진 갤러리의 시각적 일체감 및 `tabular-nums` 숫자 정렬 완성.
  - **16:9 PPTX / PDF (`src/domain/building/mobile-im/pptx/{imlib.ts,deck-sequencer.ts,pro-deck-sequencer.ts,text-budget.ts}`, `archetypes/a01~a27`)**:
    1. Basic IM 표준 9면(Rule 47: `A01 표지 → A02 요약 → A04 건물개요 → A06 입지 → A27 토지이용계획·지적도 → A24 렌트롤+스태킹 → A23 수익률 → A14 현장사진 → A10 문의·유의사항`)과 Pro IM 심층 슬라이드의 타이포그래피 비례, 표 셀 패딩, 범례/각주 정돈, 사진 크롭 품격 점검.

---

### 4. `DC-SOTA-04` — `💬 고객 소통 발송물 & 공인중개사 시그니처`
- **콘텐츠 & 디자인 고도화 포인트**:
  - `src/domain/inbox/inbox-outbound.ts`, `src/lib/inbox/inbox-actions-outbound.ts`, `src/lib/deal-card/verified-broker-profile.ts`:
    1. VIP 개인 매수인·법인 담당자에게 카톡/이메일로 전달되는 **승인 안내문·추천 매물 동봉 메시지**의 예우감과 간결성 고도화(군더더기 인사치레 축소, 핵심 매물 요약 + 전용 보안 링크 유효 안내 명확화).
    2. 4대 산출물 하단 공통 **공인중개사 법정 표기 블록**을 단순 텍스트 나열이 아닌 정돈된 **어드바이저 시그니처 카드(상호 · 대표 공인중개사 · 등록번호 · 소재지 · 직통 연락처)** 로 디자인 통일.

---

### 5. `DC-SOTA-05` — 22종 산출물 쇼룸 동기화 & 3-Ring 골든 판정
- `src/lib/qa/output-showcase-scenarios.ts` & `/qa-broker/showcase` 22종 시나리오에서 개선된 콘텐츠·디자인이 일관되게 렌더링되는지 검증.
- `CRE-PPGT-100`(`unified-cre-rubric.ts`) 및 `ux-writing-and-content-oracle.ts` 기준 **과락(`floorRisk`) `0건`**, 어휘·조사·절단 위반 **`0건`**, PPTX 레이아웃 기하 감사(`pptx-geometry-audit.ts`) 위반 **`0건`** 달성.
