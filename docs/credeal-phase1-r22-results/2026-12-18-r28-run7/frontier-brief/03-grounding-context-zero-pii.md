# Live Pilot Round 7 — Verified Grounding Contexts (Zero-PII, `964b77d9`)

Each section reproduces the exact verified `grounding_context` persisted alongside `Sample-R7-1` through `Sample-R7-6` (plus Monthly Chart 1 & Chart 2 grounding metadata).

---

## Sample-R7-1 (`daily` · `gbd` · `buyer` · `positive`)

```text
[이슈#1 (real_estate)] 강남업무권역 3.3㎡당 4,152만 원 최고
사실: 올해 1~3분기 오피스 평균 거래가는 강남업무권역 3.3㎡당 4,152만 원(서울 3,227만 원)입니다.
지역:gbd

[이슈#2 (economy_finance)] 국고채 3년물 금리 주간 하락
사실: 한국은행 ECOS 기준 12월 17일 국고채 3년물은 연 3.510%로 전주 말(11일 3.555%)보다 내렸습니다.
지역:all

[이슈#3 (commercial_trend)] 압구정·청담 중대형 상가 공실 격차
사실: 한국부동산원의 2026년 3분기 중대형 상가 공실률은 압구정 4.87%, 청담 26.40%입니다.
지역:gbd
```

---

## Sample-R7-2 (`daily` · `bundang` · `owner` · `positive`)

```text
[이슈#1 (economy_finance)] 국고채 3년물 금리 주간 하락
사실: 한국은행 ECOS 기준 12월 17일 국고채 3년물은 연 3.510%로 전주 말(11일 3.555%)보다 내렸습니다.
지역:all

[이슈#2 (commercial_trend)] 분당역세권·경기 중대형 상가 공실 비교
사실: 한국부동산원의 2026년 3분기 중대형 상가 공실률은 분당역세권 0.60%, 경기 중대형 평균 11.97%입니다.
지역:bundang_pangyo

[이슈#3 (real_estate)] 판교테크노밸리·분당역세권 오피스 공실
사실: 한국부동산원의 2026년 3분기 오피스 공실률은 판교테크노밸리 4.10%, 분당역세권 10.91%입니다.
지역:bundang_pangyo
```

---

## Sample-R7-3 (`weekly` · `seongsu` · `buyer` · `neutral`)

```text
[이슈#1 (real_estate)] 성수동1가 상업·업무용 대지 평당가
사실: 디비리츠 집계 최근 1년 성수동1가 상업·업무용 매매가 중앙값은 대지 3.3㎡당 1억 5,975만 원입니다.
지역:seongsu

[이슈#2 (economy_finance)] 국고채 3년물 금리 주간 하락
사실: 한국은행 ECOS 기준 12월 17일 국고채 3년물은 연 3.510%로 전주 말(11일 3.555%)보다 내렸습니다.
지역:all

[이슈#3 (commercial_trend)] 성수(뚝섬)·서울 중대형 상가 공실 비교
사실: 한국부동산원의 2026년 3분기 중대형 상가 공실률은 성수(뚝섬) 4.37%, 서울 중대형 평균 9.90%입니다.
지역:seongsu

[이슈#4 (tax_wealth)] 개정세법 5년 세수·종부세 추계
사실: 국회예산정책처는 2027~2031년 세수 11조 7,427억 원 순증(이 중 종부세 약 10.5조 원)을 추계했습니다.
지역:all
```

---

## Sample-R7-4 (`weekly` · `songpa` · `owner` · `negative`)

```text
[이슈#1 (economy_finance)] 국고채 3년물 금리 주간 하락
사실: 한국은행 ECOS 기준 12월 17일 국고채 3년물은 연 3.510%로 전주 말(11일 3.555%)보다 내렸습니다.
지역:all

[이슈#2 (real_estate)] 송파 풍납동 최고 33층 공동주택 수정가결
사실: 서울시는 12월 9일 심의에서 풍납동 최고 33층 공동주택 계획안 등 6건을 수정가결했습니다.
지역:songpa_gangdong

[이슈#3 (commercial_trend)] 잠실·송파 중대형 상가 공실 격차
사실: 한국부동산원의 2026년 3분기 중대형 상가 공실률은 잠실·송파 16.05%, 서울 중대형 평균 9.90%입니다.
지역:songpa_gangdong

[이슈#4 (tax_wealth)] 한국 상속·증여세 비중 OECD 1위
사실: OECD 통계로 본 2024년 한국 총조세 대비 상속·증여세 비중은 2.4%로 38개국 중 1위입니다.
지역:all
```

---

## Sample-R7-5 (`monthly` · `gbd` · `buyer` · `negative`)

```text
[이슈#1 (economy_finance)] 기준금리 0.25%p 인상, 연 3.25%
사실: 한국은행은 11월 26일 기준금리를 연 3.00%에서 연 3.25%로 0.25%p 인상했습니다.
지역:all

[이슈#2 (commercial_trend)] 압구정·청담 중대형 상가 공실 격차
사실: 한국부동산원의 2026년 3분기 중대형 상가 공실률은 압구정 4.87%, 청담 26.40%입니다.
지역:gbd

[이슈#3 (real_estate)] 강남 오피스 상권별 공실 격차
사실: 한국부동산원의 2026년 3분기 오피스 공실률은 테헤란로 3.90%, 논현·도산대로 9.28%입니다.
지역:gbd

[이슈#4 (tax_wealth)] 개정세법 5년 세수·종부세 추계
사실: 국회예산정책처는 2027~2031년 세수 11조 7,427억 원 순증(이 중 종부세 약 10.5조 원)을 추계했습니다.
지역:all
[차트:강남·서초 통건물 실거래·평당가] 강남·서초 · 막대: 거래건수(건) · 하단: 연면적 평당가 중앙값(만원/평) 10월 마감 (연면적 평당가 중앙값)=23건 · 평당 5,210만 원 (전월비 +4건 · 11월(잠정) 18건)  {"label":"6월","primaryValue":25,"secondaryValue":4454,"displayPrimary":"25건","displaySecondary":"4,454만"} {"label":"7월","primaryValue":18,"secondaryValue":5156,"displayPrimary":"18건","displaySecondary":"5,156만"} {"label":"8월","primaryValue":26,"secondaryValue":4822,"displayPrimary":"26건","displaySecondary":"4,822만"} {"label":"9월","primaryValue":19,"secondaryValue":4364,"displayPrimary":"19건","displaySecondary":"4,364만"} {"label":"10월","primaryValue":23,"secondaryValue":5210,"displayPrimary":"23건","displaySecondary":"5,210만"} {"label":"11월(잠정)","primaryValue":18,"secondaryValue":4979,"displayPrimary":"18건","displaySecondary":"4,979만"}
[차트:기업대출금리·동월 기준금리 추이] 예금은행 신규 기업대출금리(한국은행 경제통계시스템(ECOS), 연 %) 6개월 공식 추이 10월 기업대출(잠정) · 기준금리=대출 연 4.55% · 기준 연 3.00% (전월비 +0.06%p · 금리차 +1.55%p (11.26 연 3.25% 반영 전)) 동월 한은 기준금리 계단선 (연 2.50→3.00%) {"label":"5월","primaryValue":4.13,"secondaryValue":2.5,"displayPrimary":"연 4.13%","displaySecondary":"월말 기준 연 2.50%"} {"label":"6월","primaryValue":4.27,"secondaryValue":2.5,"displayPrimary":"연 4.27%","displaySecondary":"월말 기준 연 2.50%"} {"label":"7월","primaryValue":4.2,"secondaryValue":2.75,"displayPrimary":"연 4.20%","displaySecondary":"월말 기준 연 2.75%"} {"label":"8월","primaryValue":4.3,"secondaryValue":3,"displayPrimary":"연 4.30%","displaySecondary":"월말 기준 연 3.00%"} {"label":"9월","primaryValue":4.49,"secondaryValue":3,"displayPrimary":"연 4.49%","displaySecondary":"월말 기준 연 3.00%"} {"label":"10월","primaryValue":4.55,"secondaryValue":3,"displayPrimary":"연 4.55%","displaySecondary":"월말 기준 연 3.00%"}
```

---

## Sample-R7-6 (`monthly` · `ybd` · `owner` · `neutral`)

```text
[이슈#1 (economy_finance)] 기준금리 0.25%p 인상, 연 3.25%
사실: 한국은행은 11월 26일 기준금리를 연 3.00%에서 연 3.25%로 0.25%p 인상했습니다.
지역:all

[이슈#2 (commercial_trend)] 영등포구 당산·영등포역 중대형 상가 공실
사실: 한국부동산원의 2026년 3분기 중대형 상가 공실률은 당산역 7.92%, 영등포역 17.45%입니다.
지역:ybd

[이슈#3 (real_estate)] 여의도·서울 오피스 공실률 비교
사실: 한국부동산원의 2026년 3분기 오피스 공실률은 여의도 1.19%, 서울 오피스 평균 5.38%입니다.
지역:ybd

[이슈#4 (tax_wealth)] 한국 상속·증여세 비중 OECD 1위
사실: OECD 통계로 본 2024년 한국 총조세 대비 상속·증여세 비중은 2.4%로 38개국 중 1위입니다.
지역:all
[차트:영등포구 통건물 실거래·평당가] 영등포구(여의도 포함) · 막대: 거래건수(건) · 하단: 연면적 평당가 중앙값(만원/평) 10월 마감 (연면적 평당가 중앙값)=6건 · 평당 2,528만 원 (전월비 -1건 · 11월(잠정) 4건)  {"label":"6월","primaryValue":10,"secondaryValue":5141,"displayPrimary":"10건","displaySecondary":"5,141만"} {"label":"7월","primaryValue":12,"secondaryValue":7200,"displayPrimary":"12건","displaySecondary":"7,200만"} {"label":"8월","primaryValue":6,"secondaryValue":3106,"displayPrimary":"6건","displaySecondary":"3,106만"} {"label":"9월","primaryValue":7,"secondaryValue":3638,"displayPrimary":"7건","displaySecondary":"3,638만"} {"label":"10월","primaryValue":6,"secondaryValue":2528,"displayPrimary":"6건","displaySecondary":"2,528만"} {"label":"11월(잠정)","primaryValue":4,"secondaryValue":2165,"displayPrimary":"4건","displaySecondary":"2,165만"}
[차트:기업대출금리·동월 기준금리 추이] 예금은행 신규 기업대출금리(한국은행 경제통계시스템(ECOS), 연 %) 6개월 공식 추이 10월 기업대출(잠정) · 기준금리=대출 연 4.55% · 기준 연 3.00% (전월비 +0.06%p · 금리차 +1.55%p (11.26 연 3.25% 반영 전)) 동월 한은 기준금리 계단선 (연 2.50→3.00%) {"label":"5월","primaryValue":4.13,"secondaryValue":2.5,"displayPrimary":"연 4.13%","displaySecondary":"월말 기준 연 2.50%"} {"label":"6월","primaryValue":4.27,"secondaryValue":2.5,"displayPrimary":"연 4.27%","displaySecondary":"월말 기준 연 2.50%"} {"label":"7월","primaryValue":4.2,"secondaryValue":2.75,"displayPrimary":"연 4.20%","displaySecondary":"월말 기준 연 2.75%"} {"label":"8월","primaryValue":4.3,"secondaryValue":3,"displayPrimary":"연 4.30%","displaySecondary":"월말 기준 연 3.00%"} {"label":"9월","primaryValue":4.49,"secondaryValue":3,"displayPrimary":"연 4.49%","displaySecondary":"월말 기준 연 3.00%"} {"label":"10월","primaryValue":4.55,"secondaryValue":3,"displayPrimary":"연 4.55%","displaySecondary":"월말 기준 연 3.00%"}
```

