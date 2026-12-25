<!-- BEGIN:cre-korean-editorial-ssot-rules -->
# 한국 중소형 빌딩(30억~300억) 편집·어휘·필터 단일 SSoT 규칙 (2026-12-25)

> **기준 문서**: [00-domain-constitution.md](00-domain-constitution.md)(v1.1 최우선) · [docs/korean-cre-editorial-standard-v1.md](../../docs/korean-cre-editorial-standard-v1.md)(Claude·Gemini·ChatGPT 49건 실존 한국 CRE 문건 3/3 합의 표준)
> **단일 코드 SSoT**: `src/domain/editorial/` (`cre-news-relevance-ssot.ts`, `cre-editorial-lexicon-ssot.ts`, `index.ts`)

### 117. 4대 산출물 3자 합의 편집 불변식 (8 Invariants)
- **부동산뉴스(v12)**: 적격 CRE 기사 수에 맞춘 가변 편성(일간 `1~3장`, 주간·월간 `1~4장`, 브리핑 `1~3줄`)을 원칙으로 하며 억지 슬롯 패딩을 금지한다. 표지·카드 제목 끝 추상 명사 종결(`…의 간극/대조/시험/변수/잣대/비교선/현장 검증`), `표지 == 1번 카드` 제목 복창, 본문 내 `~보도됐습니다` 전달투 및 언론사 주어 호명, 자가부정 면피(`별개입니다`), 만능 상투어(`~에 반영할 수 있습니다`)는 Gate G11에서 `BLOCK`한다.
- **시장동향(v2.1)**: 확정 30일 무거래(`no_data`) 권역은 우측 서랍에서 빈 단가 중복 카드를 숨기고(3카드), 카톡 브리프를 `1) [공실·임대] → 2) [금리·자금] → 3) [거래] 확정 30일 동안 집계된 통건물 거래 없음` 순차 번호로 구성한다(`2)` 시작 금지, 수집 지연 `delayed`와 엄격 분리). 유효 표본 `<5건`은 중앙값 대신 범위(`1건` 단일, `2~4건` 범위+건수, `5+건` 중앙값+건수)로 표기하며, R-ONE 공실 계열(`오피스` vs `중대형 상가`)을 명시하고 `평당가 ... /평` 중복 단위를 금지한다.
- **블라인드 딜카드(v2)**: 다층 계약 월세를 정밀 합산하되 묶음 층(`4~5층`)은 1회만 합산하고 전세는 월세로 환산하지 않는다. 동 단위 카드에서는 원문 역명·도보 분(`당산역 도보 4분`)과 주차 대수 구간을 우선 보존하며, `잔금 시 전층 명도`를 완료형(`전층 명도 완료`)으로 왜곡하지 않는다.
- **제안서 Basic IM(Web + PPTX)**: 만능 상투어(`주요 도로 인접 입지`, `사옥·가치개선 활용 검토 가능`)를 금지하고 수익형·사옥형·신축부지형 3대 유형 논리를 완전 분리한다. 건물명이 없는 `development` 매물 표지는 `[구·동] 역세권 코너 신축부지`(`신축부지`)로 명명하며(`근생빌딩` 오분류 금지), 대지 평당가는 단일 산식(`computeCanonicalLandPricePerPyeongManwon`)으로 표지·본문 간 1만 원 오차도 허용하지 않는다.

### 118. 필터·포매터·금지어 정규식 단일 코드 SSoT 의무 (No Copy-Paste Regex)
- 비관련 기사 하드 차단(노사·임금, 저축은행 중금리·서민 신용, 순수 1주택/아파트 종부세, 미 PCE·한은 RP매각 등 해외/단기유동성 단신, 비수도권 지엽 상가), 화폐 표기(`0.xx억` 차단·천 단위 콤마), AI 냄새·상투어 차단 정규식은 개별 라우트·도메인·QA 스크립트에 복제 선언하지 않고 반드시 `src/domain/editorial/` 단일 모듈에서 `import`한다.
- 뉴스 수집(`news-channels.ts`), 뉴스레터 배치(`v11-live-batch.ts`), 시장동향 관련 뉴스(`unified-market-snapshot.ts`), 라이브 감사(`newsletter-live-audit.mts`) 4개 경로는 동일한 `cre-news-relevance-ssot.ts` 판정기를 공유해야 한다.

### 119. 수익률 명칭(헌법 §2)과 외부 리포트 약어 풀이 경계
- 딜카드·제안서(IM)의 자체 산출 수익률 명칭은 헌법 §2에 따라 `총수익률` · `실투자 수익률` · `렌트프리 반영 수익률` 3종만 허용한다(`연 순수익률`·`연 임대수익률` 금지).
- 부동산뉴스에서 외부 언론·리서치 원문에 등장하는 영문 `Cap Rate` 용어를 독자용으로 첫 등장 풀이할 때만 한국 감정평가 표준 역어인 **`자본환원율(Cap Rate)`**을 사용한다.

### 120. 규칙-코드 동치 회귀 게이트
- `src/tests/qa/editorial-ssot-consistency.test.ts`와 `src/tests/qa/korean-cre-editorial-standard.test.ts`를 `npm run release:gate` 핵심 스위트에 상시 포함하여, 4개 소비 경로의 필터 판정 동치와 문서-코드 정합성을 매 배포마다 검증한다.
<!-- END:cre-korean-editorial-ssot-rules -->
