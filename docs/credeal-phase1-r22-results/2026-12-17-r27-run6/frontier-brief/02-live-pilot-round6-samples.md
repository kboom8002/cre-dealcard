# Live Pilot Round 6 — 6 Balanced Verified Samples (`60fdb64e`)

- **Total Verified Ensembles in Run 6**: **122 / 144** (Programmatic contract audit: `0` cover overflows, `0` briefing >44 overflows, `0` card >96 overflows, `0` INV-S0, `0` INV-S1, `0` 3x exact % repeats across all 122 rows, `0` INV-REG-01 off-region leaks, `0` split currency, `0` R2.2 blocks, `366/366` DB briefing NBSP persistence)
- **Character Count Convention**: Computed programmatically via `countNfcCodepoints()` (Unicode NFC codepoints including spaces; `NBSP=true` confirms trailing orphan-wrap guard `\u00A0` is active directly in stored DB copy for both Web and Email renderers).
- **Zero-PII Guarantee**: Contains only generalized regional macro/news/chart ensembles without any broker/client personal identifiers.

---

## Sample-R6-1: `daily` · `gbd` · `buyer` · `positive` (Verified)
- **Batch Run ID**: `6b6957d7-62b0-4900-b841-6e8895553dcc` | **Verified At**: 2026-12-17 23:43:54 KST | **S0 / S1**: `0 / 0`

### Cover Headline
- **Text** (22 NFC <= 23): **압구정 중대형 상가 공실 4.87% 양호**

### Briefing (3 Lines × <= 44 NFC)
- **[1]** (42 NFC <= 44, NBSP=true): 압구정 중대형 상가 공실률은 청담(26.40%)보다 21.53%p 낮습니다.
- **[2]** (41 NFC <= 44, NBSP=true): 12월 17일 국고채 3년물 금리는 연 3.510%로 전주보다 내렸습니다.
- **[3]** (39 NFC <= 44, NBSP=true): 강남·서초 5억 원 이상 통건물 계약은 최근 45일 잠정 18건입니다.

### Issue Cards (3 Cards)
#### Card 1 [commercial_trend / mint]
- **Title** (19 NFC <= 44): 압구정·청담 중대형 상가 공실 격차
- **Brief** (90 NFC <= 96, NBSP=true): 한국부동산원의 2026년 3분기 중대형 상가 공실률은 압구정 4.87%, 청담 26.40%입니다. 관심 건물의 낮은 공실과 임대 조건을 함께 살펴보시길 권합니다.
- **Sources**: 한국부동산원 R-ONE | **PublishedAt**: 2026-10-29

#### Card 2 [real_estate / sky]
- **Title** (23 NFC <= 44): 강남·서초 통건물 45일 계약 잠정 18건
- **Brief** (85 NFC <= 96, NBSP=true): 국토부 자체 집계(11/3~12/17) 강남·서초 5억 원 이상 통건물은 잠정 18건(직전 45일 29건)입니다. 신고기한상 건수가 더 늘 수 있습니다.
- **Sources**: 국토교통부 실거래가 공개시스템 공개자료 자체 집계 | **PublishedAt**: 2026-12-17

#### Card 3 [economy_finance / amber]
- **Title** (16 NFC <= 44): 국고채 3년물 금리 주간 하락
- **Brief** (94 NFC <= 96, NBSP=true): 한국은행 집계 12월 17일 국고채 3년물 금리는 연 3.510%로 11일(연 3.555%)보다 내렸습니다. 고정·변동 인수 대출 금리를 유리하게 비교해 보실 때입니다.
- **Sources**: 한국은행 경제통계시스템(ECOS) | **PublishedAt**: 2026-12-17


<details>
<summary>Verified Grounding Facts Context (Sample-R6-1)</summary>

```text
[이슈#1 (commercial_trend)] 압구정·청담 중대형 상가 공실 격차
사실: 한국부동산원의 2026년 3분기 중대형 상가 공실률은 압구정 4.87%, 청담 26.40%입니다.
지역:gbd

[이슈#2 (real_estate)] 강남·서초 통건물 45일 계약 잠정 18건
사실: 국토부 자체 집계(11/3~12/17) 강남·서초 5억 원 이상 통건물은 잠정 18건(직전 45일 29건)입니다.
지역:gbd

[이슈#3 (economy_finance)] 국고채 3년물 금리 주간 하락
사실: 한국은행 집계 12월 17일 국고채 3년물 금리는 연 3.510%로 11일(연 3.555%)보다 내렸습니다.
지역:all
```

</details>

---

## Sample-R6-2: `daily` · `bundang` · `owner` · `positive` (Verified)
- **Batch Run ID**: `c19f8e4d-ff81-42ea-aadb-adb7694b8d82` | **Verified At**: 2026-12-18 00:01:29 KST | **S0 / S1**: `0 / 0`

### Cover Headline
- **Text** (22 NFC <= 23): **분당역세권 중대형 상가 0.60% 저공실**

### Briefing (3 Lines × <= 44 NFC)
- **[1]** (41 NFC <= 44, NBSP=true): 분당역세권 중대형 상가 공실률은 경기 평균(11.97%)을 크게 밑돕니다.
- **[2]** (41 NFC <= 44, NBSP=true): 12월 17일 국고채 3년물 금리는 연 3.510%로 전주보다 내렸습니다.
- **[3]** (44 NFC <= 44, NBSP=true): 2024년 한국 상속·증여세 비중은 2.4%로 OECD 38개국 중 1위입니다.

### Issue Cards (3 Cards)
#### Card 1 [commercial_trend / mint]
- **Title** (21 NFC <= 44): 분당역세권·경기 중대형 상가 공실 비교
- **Brief** (92 NFC <= 96, NBSP=true): 한국부동산원의 2026년 3분기 중대형 상가 공실률은 분당역세권 0.60%, 경기 중대형 평균 11.97%입니다. 표본 상권임을 감안해 임대 조건을 맞추실 때입니다.
- **Sources**: 한국부동산원 R-ONE | **PublishedAt**: 2026-10-29

#### Card 2 [economy_finance / amber]
- **Title** (16 NFC <= 44): 국고채 3년물 금리 주간 하락
- **Brief** (92 NFC <= 96, NBSP=true): 한국은행 집계 12월 17일 국고채 3년물 금리는 연 3.510%로 11일(연 3.555%)보다 내렸습니다. 은행별 대환 우대 조건으로 이자 절감을 보시길 권합니다.
- **Sources**: 한국은행 경제통계시스템(ECOS) | **PublishedAt**: 2026-12-17

#### Card 3 [tax_wealth / peach]
- **Title** (20 NFC <= 44): 한국 상속·증여세 비중 OECD 1위
- **Brief** (94 NFC <= 96, NBSP=true): OECD 통계로 본 2024년 한국 총조세 대비 상속·증여세 비중은 2.4%로 38개국 중 1위입니다. 보유 빌딩 승계 분할과 감정평가 기준을 조율해 두시면 유리합니다.
- **Sources**: OECD 세입통계(Revenue Statistics 2026) | **PublishedAt**: 2026-12-10


<details>
<summary>Verified Grounding Facts Context (Sample-R6-2)</summary>

```text
[이슈#1 (commercial_trend)] 분당역세권·경기 중대형 상가 공실 비교
사실: 한국부동산원의 2026년 3분기 중대형 상가 공실률은 분당역세권 0.60%, 경기 중대형 평균 11.97%입니다.
지역:bundang_pangyo

[이슈#2 (economy_finance)] 국고채 3년물 금리 주간 하락
사실: 한국은행 집계 12월 17일 국고채 3년물 금리는 연 3.510%로 11일(연 3.555%)보다 내렸습니다.
지역:all

[이슈#3 (tax_wealth)] 한국 상속·증여세 비중 OECD 1위
사실: OECD 통계로 본 2024년 한국 총조세 대비 상속·증여세 비중은 2.4%로 38개국 중 1위입니다.
지역:all
```

</details>

---

## Sample-R6-3: `weekly` · `seongsu` · `buyer` · `neutral` (Verified)
- **Batch Run ID**: `c26d8f0d-bde9-48b6-aca1-1c097a6833a8` | **Verified At**: 2026-12-17 23:49:41 KST | **S0 / S1**: `0 / 0`

### Cover Headline
- **Text** (26 NFC <= 26): **성수 중대형 상가 공실 4.37%, 서울과 격차**

### Briefing (3 Lines × <= 44 NFC)
- **[1]** (38 NFC <= 44, NBSP=true): 성수 중대형 상가 공실률은 서울 평균(9.90%)의 절반 이하입니다.
- **[2]** (40 NFC <= 44, NBSP=true): 성동구 5억 원 이상 통건물 계약은 최근 45일 국토부 잠정 4건입니다.
- **[3]** (41 NFC <= 44, NBSP=true): 12월 17일 국고채 3년물 금리는 연 3.510%로 전주보다 내렸습니다.

### Issue Cards (4 Cards)
#### Card 1 [commercial_trend / mint]
- **Title** (22 NFC <= 44): 성수(뚝섬)·서울 중대형 상가 공실 비교
- **Brief** (92 NFC <= 96, NBSP=true): 한국부동산원의 2026년 3분기 중대형 상가 공실률은 성수(뚝섬) 4.37%, 서울 중대형 평균 9.90%입니다. 블록별 임차 수요와 실질 임대료를 살피실 때입니다.
- **Sources**: 한국부동산원 R-ONE | **PublishedAt**: 2026-10-29

#### Card 2 [real_estate / sky]
- **Title** (20 NFC <= 44): 성동구 통건물 45일 계약 잠정 4건
- **Brief** (81 NFC <= 96, NBSP=true): 국토부 자체 집계(11/3~12/17) 성동구 5억 원 이상 통건물은 잠정 4건(직전 45일 3건)입니다. 신고기한상 건수가 더 늘 수 있습니다.
- **Sources**: 국토교통부 실거래가 공개시스템 공개자료 자체 집계 | **PublishedAt**: 2026-12-17

#### Card 3 [economy_finance / amber]
- **Title** (16 NFC <= 44): 국고채 3년물 금리 주간 하락
- **Brief** (94 NFC <= 96, NBSP=true): 한국은행 집계 12월 17일 국고채 3년물 금리는 연 3.510%로 11일(연 3.555%)보다 내렸습니다. 은행별 대출 한도와 금리를 사전에 확인해 보시면 좋겠습니다.
- **Sources**: 한국은행 경제통계시스템(ECOS) | **PublishedAt**: 2026-12-17

#### Card 4 [tax_wealth / peach]
- **Title** (17 NFC <= 44): 개정세법 5년 세수·종부세 추계
- **Brief** (95 NFC <= 96, NBSP=true): 국회예산정책처는 5년간 세수 11조 7,427억 원 순증(주택 등 종부세 약 10.5조 원)을 추계했습니다. 관심 건물 토지의 별도합산 과세 여부를 확인해 두셔야 합니다.
- **Sources**: 국회예산정책처 나보포커스 제187호 | **PublishedAt**: 2026-12-08


<details>
<summary>Verified Grounding Facts Context (Sample-R6-3)</summary>

```text
[이슈#1 (commercial_trend)] 성수(뚝섬)·서울 중대형 상가 공실 비교
사실: 한국부동산원의 2026년 3분기 중대형 상가 공실률은 성수(뚝섬) 4.37%, 서울 중대형 평균 9.90%입니다.
지역:seongsu

[이슈#2 (real_estate)] 성동구 통건물 45일 계약 잠정 4건
사실: 국토부 자체 집계(11/3~12/17) 성동구 5억 원 이상 통건물은 잠정 4건(직전 45일 3건)입니다.
지역:seongsu

[이슈#3 (economy_finance)] 국고채 3년물 금리 주간 하락
사실: 한국은행 집계 12월 17일 국고채 3년물 금리는 연 3.510%로 11일(연 3.555%)보다 내렸습니다.
지역:all

[이슈#4 (tax_wealth)] 개정세법 5년 세수·종부세 추계
사실: 국회예산정책처는 5년간 세수 11조 7,427억 원 순증(주택 등 종부세 약 10.5조 원)을 추계했습니다.
지역:all
```

</details>

---

## Sample-R6-4: `weekly` · `songpa` · `owner` · `negative` (Verified)
- **Batch Run ID**: `644a825e-6328-4046-88b7-a2c1aeff7ca9` | **Verified At**: 2026-12-17 23:52:23 KST | **S0 / S1**: `0 / 0`

### Cover Headline
- **Text** (25 NFC <= 26): **잠실·송파 중대형 상가 공실 16.05% 집계**

### Briefing (3 Lines × <= 44 NFC)
- **[1]** (44 NFC <= 44, NBSP=true): 잠실·송파 중대형 상가 공실률은 서울 평균(9.90%)을 6.15%p 웃돕니다.
- **[2]** (44 NFC <= 44, NBSP=true): 서울시는 12월 9일 풍납동 최고 33층 공동주택안 등 6건을 수정가결했습니다.
- **[3]** (41 NFC <= 44, NBSP=true): 12월 17일 국고채 3년물 금리는 연 3.510%로 전주보다 내렸습니다.

### Issue Cards (4 Cards)
#### Card 1 [real_estate / sky]
- **Title** (23 NFC <= 44): 송파 풍납동 최고 33층 공동주택 수정가결
- **Brief** (88 NFC <= 96, NBSP=true): 서울시는 12월 9일 심의에서 풍납동 최고 33층 공동주택 계획안 등 6건을 수정가결했습니다. 정비 기간 상권 동선과 배후 세대 유입을 함께 따지실 때입니다.
- **Sources**: 매일일보 | **PublishedAt**: 2026-12-10

#### Card 2 [commercial_trend / mint]
- **Title** (18 NFC <= 44): 잠실·송파 중대형 상가 공실 격차
- **Brief** (93 NFC <= 96, NBSP=true): 한국부동산원의 2026년 3분기 중대형 상가 공실률은 잠실·송파 16.05%, 서울 중대형 평균 9.90%입니다. 저층부 업종의 영업 지속성을 살피는 편이 안전합니다.
- **Sources**: 한국부동산원 R-ONE | **PublishedAt**: 2026-10-29

#### Card 3 [economy_finance / amber]
- **Title** (16 NFC <= 44): 국고채 3년물 금리 주간 하락
- **Brief** (91 NFC <= 96, NBSP=true): 한국은행 집계 12월 17일 국고채 3년물 금리는 연 3.510%로 11일(연 3.555%)보다 내렸습니다. 순임대수입 대비 이자 완충력을 점검해 보시길 권합니다.
- **Sources**: 한국은행 경제통계시스템(ECOS) | **PublishedAt**: 2026-12-17

#### Card 4 [tax_wealth / peach]
- **Title** (20 NFC <= 44): 한국 상속·증여세 비중 OECD 1위
- **Brief** (87 NFC <= 96, NBSP=true): OECD 통계로 본 2024년 한국 총조세 대비 상속·증여세 비중은 2.4%로 38개국 중 1위입니다. 공시지가와 보유·승계 세원을 살피는 일이 먼저입니다.
- **Sources**: OECD 세입통계(Revenue Statistics 2026) | **PublishedAt**: 2026-12-10


<details>
<summary>Verified Grounding Facts Context (Sample-R6-4)</summary>

```text
[이슈#1 (real_estate)] 송파 풍납동 최고 33층 공동주택 수정가결
사실: 서울시는 12월 9일 심의에서 풍납동 최고 33층 공동주택 계획안 등 6건을 수정가결했습니다.
지역:songpa_gangdong

[이슈#2 (commercial_trend)] 잠실·송파 중대형 상가 공실 격차
사실: 한국부동산원의 2026년 3분기 중대형 상가 공실률은 잠실·송파 16.05%, 서울 중대형 평균 9.90%입니다.
지역:songpa_gangdong

[이슈#3 (economy_finance)] 국고채 3년물 금리 주간 하락
사실: 한국은행 집계 12월 17일 국고채 3년물 금리는 연 3.510%로 11일(연 3.555%)보다 내렸습니다.
지역:all

[이슈#4 (tax_wealth)] 한국 상속·증여세 비중 OECD 1위
사실: OECD 통계로 본 2024년 한국 총조세 대비 상속·증여세 비중은 2.4%로 38개국 중 1위입니다.
지역:all
```

</details>

---

## Sample-R6-5: `monthly` · `gbd` · `buyer` · `negative` (Verified)
- **Batch Run ID**: `4fa26529-9412-4eae-b32e-05262265b3fc` | **Verified At**: 2026-12-17 23:54:48 KST | **S0 / S1**: `0 / 0`

### Cover Headline
- **Text** (26 NFC <= 26): **청담 중대형 상가 공실 26.40%, 권역 격차**

### Briefing (3 Lines × <= 44 NFC)
- **[1]** (41 NFC <= 44, NBSP=true): 강남·서초 5억 원 이상 통건물 10월 거래는 23건(전월 19건)입니다.
- **[2]** (41 NFC <= 44, NBSP=true): 10월 기업대출금리는 잠정 연 4.55%(동월 기준 연 3.00%)입니다.
- **[3]** (37 NFC <= 44, NBSP=true): 3분기 압구정 중대형 상가 공실률은 4.87%로 청담보다 낮습니다.

### Issue Cards (4 Cards)
#### Card 1 [commercial_trend / mint]
- **Title** (19 NFC <= 44): 압구정·청담 중대형 상가 공실 격차
- **Brief** (96 NFC <= 96, NBSP=true): 한국부동산원의 2026년 3분기 중대형 상가 공실률은 압구정 4.87%, 청담 26.40%입니다. 관심 건물의 공실 기간을 감안해 임대 조건을 면밀히 확인해 두셔야 합니다.
- **Sources**: 한국부동산원 R-ONE | **PublishedAt**: 2026-10-29

#### Card 2 [real_estate / sky]
- **Title** (16 NFC <= 44): 강남 오피스 상권별 공실 격차
- **Brief** (88 NFC <= 96, NBSP=true): 한국부동산원의 2026년 3분기 오피스 공실률은 테헤란로 3.90%, 논현·도산대로 9.28%입니다. 인근 실거래 단가와 매입가를 보수적으로 따지실 때입니다.
- **Sources**: 한국부동산원 R-ONE | **PublishedAt**: 2026-10-29

#### Card 3 [tax_wealth / peach]
- **Title** (17 NFC <= 44): 개정세법 5년 세수·종부세 추계
- **Brief** (89 NFC <= 96, NBSP=true): 국회예산정책처는 5년간 세수 11조 7,427억 원 순증(주택 등 종부세 약 10.5조 원)을 추계했습니다. 관심 건물 부속토지 과세를 살피는 편이 안전합니다.
- **Sources**: 국회예산정책처 나보포커스 제187호 | **PublishedAt**: 2026-12-08

#### Card 4 [economy_finance / amber]
- **Title** (23 NFC <= 44): 기준금리 0.25%p 인상, 연 3.25%
- **Brief** (85 NFC <= 96, NBSP=true): 한국은행은 11월 26일 기준금리를 연 3.00%에서 연 3.25%로 0.25%p 인상했습니다. 순임대수입 대비 월 이자 한도를 계산해 보시길 권합니다.
- **Sources**: 한국은행 경제통계시스템(ECOS) | **PublishedAt**: 2026-11-26

### Monthly Statistical Charts (2 charts)
#### Chart 1: 강남·서초 통건물 실거래·평당가 (`molit_tx_price_trend`)
- **Subtitle**: 강남·서초 · 막대: 거래건수(건) · 하단: 연면적 평당가 중앙값(만원/평)
- **AsOf**: 2026-10 마감 (2026-11 잠정) | **SourceMode**: `public_db` | **Placeholder**: `false`
- **Highlight**: 10월 마감 (연면적 중앙값) = 23건 · 평당 5,210만 원 (전월비 +4건 · 11월(잠정) 18건)
- **Implication**: 강남·서초 일반 통건물(5억 이상) 실거래가 10월 마감 기준 23건 체결되었습니다. 연면적 평당가 중앙값(대지 평당가와 구분)은 9월 4,364만 원에서 10월 5,210만 원으로 집계됐습니다. 거래 건물의 입지·규모 구성에 따라 월별 중앙값이 달라질 수 있으며, 3건 미만 월은 중앙값을 표시하지 않습니다.
- **Authority**: 국토교통부 실거래가 공개시스템 공개자료 자체 집계 (강남구·서초구 일반 통건물 · 5억 원 이상 · 해제·지분 제외 · 연면적 평당가 중앙값 · 3건 미만 미산출)

| Period | Primary (건) | Secondary (만원/평) | Low Sample |
|:---|:---|:---|:---|
| 6월 | 25건 | 4,454만 | - |
| 7월 | 18건 | 5,156만 | - |
| 8월 | 26건 | 4,822만 | - |
| 9월 | 19건 | 4,364만 | - |
| 10월 | 23건 | 5,210만 | - |
| 11월(잠정) | 18건 | 4,979만 | - |

#### Chart 2: 기업대출금리·동월 기준금리 추이 (`bok_loan_rate_cap_spread`)
- **Subtitle**: 예금은행 신규 기업대출금리(출처 한국은행 ECOS, 연 %) 6개월 공식 추이
- **AsOf**: 2026-10 잠정 (2026-11-25 공표) | **SourceMode**: `public_db` | **Placeholder**: `false`
- **Highlight**: 10월 기업대출(잠정) · 월말 기준 = 대출 연 4.55% · 월말 기준 연 3.00% (전월비 +0.06%p · 기준비 +1.55%p · 11.26 연 3.25% 반영 전)
- **Implication**: 예금은행 신규 기업대출금리(잠정)가 26.05 연 4.13%에서 26.10 연 4.55%로 0.42%p 올라, 10월 당시 한국은행 기준금리(연 3.00%)보다 1.55%p 높았습니다. 이후 인상된 기준금리(연 3.25%)는 해당 월 대출금리에 아직 반영 전이므로, 매입 검토 시 운영비를 뺀 순임대수입으로 대출 이자를 감당할 수 있는지 실제 대출 견적으로 확인해 보시길 권합니다.
- **Authority**: 한국은행 ECOS 예금은행 기업대출금리(2026-10 잠정치 · 2026-11-25 공표) | 한은 월말 기준금리(2026-10 연 3.00% · 이후 인상 연 3.25% 반영 전)

| Period | Primary (%) | Secondary (동월 월말 기준금리) | Low Sample |
|:---|:---|:---|:---|
| 26.05 | 연 4.13% | 월말 기준 연 2.50% | - |
| 26.06 | 연 4.27% | 월말 기준 연 2.50% | - |
| 26.07 | 연 4.20% | 월말 기준 연 2.75% | - |
| 26.08 | 연 4.30% | 월말 기준 연 3.00% | - |
| 26.09 | 연 4.49% | 월말 기준 연 3.00% | - |
| 26.10 | 연 4.55% | 월말 기준 연 3.00% | - |

<details>
<summary>Verified Grounding Facts Context (Sample-R6-5)</summary>

```text
[이슈#1 (commercial_trend)] 압구정·청담 중대형 상가 공실 격차
사실: 한국부동산원의 2026년 3분기 중대형 상가 공실률은 압구정 4.87%, 청담 26.40%입니다.
지역:gbd

[이슈#2 (real_estate)] 강남 오피스 상권별 공실 격차
사실: 한국부동산원의 2026년 3분기 오피스 공실률은 테헤란로 3.90%, 논현·도산대로 9.28%입니다.
지역:gbd

[이슈#3 (tax_wealth)] 개정세법 5년 세수·종부세 추계
사실: 국회예산정책처는 5년간 세수 11조 7,427억 원 순증(주택 등 종부세 약 10.5조 원)을 추계했습니다.
지역:all

[이슈#4 (economy_finance)] 기준금리 0.25%p 인상, 연 3.25%
사실: 한국은행은 11월 26일 기준금리를 연 3.00%에서 연 3.25%로 0.25%p 인상했습니다.
지역:all
[차트:강남·서초 통건물 실거래·평당가] 강남·서초 · 막대: 거래건수(건) · 하단: 연면적 평당가 중앙값(만원/평) 10월 마감 (연면적 중앙값)=23건 · 평당 5,210만 원 (전월비 +4건 · 11월(잠정) 18건)  {"label":"6월","primaryValue":25,"secondaryValue":4454,"displayPrimary":"25건","displaySecondary":"4,454만"} {"label":"7월","primaryValue":18,"secondaryValue":5156,"displayPrimary":"18건","displaySecondary":"5,156만"} {"label":"8월","primaryValue":26,"secondaryValue":4822,"displayPrimary":"26건","displaySecondary":"4,822만"} {"label":"9월","primaryValue":19,"secondaryValue":4364,"displayPrimary":"19건","displaySecondary":"4,364만"} {"label":"10월","primaryValue":23,"secondaryValue":5210,"displayPrimary":"23건","displaySecondary":"5,210만"} {"label":"11월(잠정)","primaryValue":18,"secondaryValue":4979,"displayPrimary":"18건","displaySecondary":"4,979만"}
[차트:기업대출금리·동월 기준금리 추이] 예금은행 신규 기업대출금리(출처 한국은행 ECOS, 연 %) 6개월 공식 추이 10월 기업대출(잠정) · 월말 기준=대출 연 4.55% · 월말 기준 연 3.00% (전월비 +0.06%p · 기준비 +1.55%p · 11.26 연 3.25% 반영 전) 동월 한은 기준금리 계단선 (연 2.50→3.00%) {"label":"26.05","primaryValue":4.13,"secondaryValue":2.5,"displayPrimary":"연 4.13%","displaySecondary":"월말 기준 연 2.50%"} {"label":"26.06","primaryValue":4.27,"secondaryValue":2.5,"displayPrimary":"연 4.27%","displaySecondary":"월말 기준 연 2.50%"} {"label":"26.07","primaryValue":4.2,"secondaryValue":2.75,"displayPrimary":"연 4.20%","displaySecondary":"월말 기준 연 2.75%"} {"label":"26.08","primaryValue":4.3,"secondaryValue":3,"displayPrimary":"연 4.30%","displaySecondary":"월말 기준 연 3.00%"} {"label":"26.09","primaryValue":4.49,"secondaryValue":3,"displayPrimary":"연 4.49%","displaySecondary":"월말 기준 연 3.00%"} {"label":"26.10","primaryValue":4.55,"secondaryValue":3,"displayPrimary":"연 4.55%","displaySecondary":"월말 기준 연 3.00%"}
```

</details>

---

## Sample-R6-6: `monthly` · `ybd` · `owner` · `neutral` (Verified)
- **Batch Run ID**: `49dfb43e-457b-4cf7-949a-29bc187328b8` | **Verified At**: 2026-12-17 23:54:16 KST | **S0 / S1**: `0 / 0`

### Cover Headline
- **Text** (26 NFC <= 26): **당산역 중대형 상가 공실 7.92%의 운영 기준**

### Briefing (3 Lines × <= 44 NFC)
- **[1]** (38 NFC <= 44, NBSP=true): 영등포구 5억 원 이상 통건물 10월 거래는 6건(전월 7건)입니다.
- **[2]** (41 NFC <= 44, NBSP=true): 10월 기업대출금리는 잠정 연 4.55%(동월 기준 연 3.00%)입니다.
- **[3]** (40 NFC <= 44, NBSP=true): 3분기 영등포역 중대형 상가 공실률은 17.45%로 당산역보다 높습니다.

### Issue Cards (4 Cards)
#### Card 1 [commercial_trend / mint]
- **Title** (22 NFC <= 44): 영등포구 당산·영등포역 중대형 상가 공실
- **Brief** (95 NFC <= 96, NBSP=true): 한국부동산원의 2026년 3분기 중대형 상가 공실률은 당산역 7.92%, 영등포역 17.45%입니다. 보유 건물의 임대차 만기와 임대 조건을 차분히 확인해 두셔야 합니다.
- **Sources**: 한국부동산원 R-ONE | **PublishedAt**: 2026-10-29

#### Card 2 [real_estate / sky]
- **Title** (17 NFC <= 44): 여의도·서울 오피스 공실률 비교
- **Brief** (95 NFC <= 96, NBSP=true): 한국부동산원의 2026년 3분기 오피스 공실률은 여의도 1.19%, 서울 오피스 평균 5.38%입니다. 낮은 공실 여건을 반영해 재계약 임대 조건을 조율해 보실 때입니다.
- **Sources**: 한국부동산원 R-ONE | **PublishedAt**: 2026-10-29

#### Card 3 [tax_wealth / peach]
- **Title** (20 NFC <= 44): 한국 상속·증여세 비중 OECD 1위
- **Brief** (85 NFC <= 96, NBSP=true): OECD 통계로 본 2024년 한국 총조세 대비 상속·증여세 비중은 2.4%로 38개국 중 1위입니다. 보유·승계별 과세와 세후 수지를 보시길 권합니다.
- **Sources**: OECD 세입통계(Revenue Statistics 2026) | **PublishedAt**: 2026-12-10

#### Card 4 [economy_finance / amber]
- **Title** (23 NFC <= 44): 기준금리 0.25%p 인상, 연 3.25%
- **Brief** (95 NFC <= 96, NBSP=true): 한국은행은 11월 26일 기준금리를 연 3.00%에서 연 3.25%로 0.25%p 인상했습니다. 만기 도래 대출의 고정·변동 대환 조건을 사전에 확인해 보시면 좋겠습니다.
- **Sources**: 한국은행 경제통계시스템(ECOS) | **PublishedAt**: 2026-11-26

### Monthly Statistical Charts (2 charts)
#### Chart 1: 영등포구 통건물 실거래·평당가 (`molit_tx_price_trend`)
- **Subtitle**: 영등포구(여의도 포함) · 막대: 거래건수(건) · 하단: 연면적 평당가 중앙값(만원/평)
- **AsOf**: 2026-10 마감 (2026-11 잠정) | **SourceMode**: `public_db` | **Placeholder**: `false`
- **Highlight**: 10월 마감 (연면적 중앙값) = 6건 · 평당 2,528만 원 (전월비 -1건 · 11월(잠정) 4건)
- **Implication**: 영등포구(여의도 포함) 일반 통건물(5억 이상) 실거래가 10월 마감 기준 6건 체결되었습니다. 연면적 평당가 중앙값(대지 평당가와 구분)은 9월 3,638만 원에서 10월 2,528만 원으로 집계됐습니다. 최근 마감월(10월) 거래 표본이 10건 미만으로 적어 개별 거래 건물의 규모·입지에 따른 중앙값 진폭이 크므로 단기 시세 급변으로 해석하지 마시고, 3건 미만 월은 중앙값을 표시하지 않습니다.
- **Authority**: 국토교통부 실거래가 공개시스템 공개자료 자체 집계 (영등포구 일반 통건물 · 5억 원 이상 · 해제·지분 제외 · 연면적 평당가 중앙값 · 3건 미만 미산출)

| Period | Primary (건) | Secondary (만원/평) | Low Sample |
|:---|:---|:---|:---|
| 6월 | 10건 | 5,141만 | - |
| 7월 | 12건 | 7,200만 | - |
| 8월 | 6건 | 3,106만 | △ 소표본 변동 주의 (n=6<10) |
| 9월 | 7건 | 3,638만 | △ 소표본 변동 주의 (n=7<10) |
| 10월 | 6건 | 2,528만 | △ 소표본 변동 주의 (n=6<10) |
| 11월(잠정) | 4건 | 2,165만 | △ 소표본 변동 주의 (n=4<10) |

#### Chart 2: 기업대출금리·동월 기준금리 추이 (`bok_loan_rate_cap_spread`)
- **Subtitle**: 예금은행 신규 기업대출금리(출처 한국은행 ECOS, 연 %) 6개월 공식 추이
- **AsOf**: 2026-10 잠정 (2026-11-25 공표) | **SourceMode**: `public_db` | **Placeholder**: `false`
- **Highlight**: 10월 기업대출(잠정) · 월말 기준 = 대출 연 4.55% · 월말 기준 연 3.00% (전월비 +0.06%p · 기준비 +1.55%p · 11.26 연 3.25% 반영 전)
- **Implication**: 예금은행 신규 기업대출금리(잠정)가 26.05 연 4.13%에서 26.10 연 4.55%로 0.42%p 올라, 10월 당시 한국은행 기준금리(연 3.00%)보다 1.55%p 높았습니다. 이후 인상된 기준금리(연 3.25%)는 해당 월 대출금리에 아직 반영 전이므로, 대출 만기 전 금융사별 대환 금리와 고정·변동 비중, 일부 상환 여부를 미리 비교해 보시길 권합니다.
- **Authority**: 한국은행 ECOS 예금은행 기업대출금리(2026-10 잠정치 · 2026-11-25 공표) | 한은 월말 기준금리(2026-10 연 3.00% · 이후 인상 연 3.25% 반영 전)

| Period | Primary (%) | Secondary (동월 월말 기준금리) | Low Sample |
|:---|:---|:---|:---|
| 26.05 | 연 4.13% | 월말 기준 연 2.50% | - |
| 26.06 | 연 4.27% | 월말 기준 연 2.50% | - |
| 26.07 | 연 4.20% | 월말 기준 연 2.75% | - |
| 26.08 | 연 4.30% | 월말 기준 연 3.00% | - |
| 26.09 | 연 4.49% | 월말 기준 연 3.00% | - |
| 26.10 | 연 4.55% | 월말 기준 연 3.00% | - |

<details>
<summary>Verified Grounding Facts Context (Sample-R6-6)</summary>

```text
[이슈#1 (commercial_trend)] 영등포구 당산·영등포역 중대형 상가 공실
사실: 한국부동산원의 2026년 3분기 중대형 상가 공실률은 당산역 7.92%, 영등포역 17.45%입니다.
지역:ybd

[이슈#2 (real_estate)] 여의도·서울 오피스 공실률 비교
사실: 한국부동산원의 2026년 3분기 오피스 공실률은 여의도 1.19%, 서울 오피스 평균 5.38%입니다.
지역:ybd

[이슈#3 (tax_wealth)] 한국 상속·증여세 비중 OECD 1위
사실: OECD 통계로 본 2024년 한국 총조세 대비 상속·증여세 비중은 2.4%로 38개국 중 1위입니다.
지역:all

[이슈#4 (economy_finance)] 기준금리 0.25%p 인상, 연 3.25%
사실: 한국은행은 11월 26일 기준금리를 연 3.00%에서 연 3.25%로 0.25%p 인상했습니다.
지역:all
[차트:영등포구 통건물 실거래·평당가] 영등포구(여의도 포함) · 막대: 거래건수(건) · 하단: 연면적 평당가 중앙값(만원/평) 10월 마감 (연면적 중앙값)=6건 · 평당 2,528만 원 (전월비 -1건 · 11월(잠정) 4건)  {"label":"6월","primaryValue":10,"secondaryValue":5141,"displayPrimary":"10건","displaySecondary":"5,141만"} {"label":"7월","primaryValue":12,"secondaryValue":7200,"displayPrimary":"12건","displaySecondary":"7,200만"} {"label":"8월","primaryValue":6,"secondaryValue":3106,"displayPrimary":"6건","displaySecondary":"3,106만"} {"label":"9월","primaryValue":7,"secondaryValue":3638,"displayPrimary":"7건","displaySecondary":"3,638만"} {"label":"10월","primaryValue":6,"secondaryValue":2528,"displayPrimary":"6건","displaySecondary":"2,528만"} {"label":"11월(잠정)","primaryValue":4,"secondaryValue":2165,"displayPrimary":"4건","displaySecondary":"2,165만"}
[차트:기업대출금리·동월 기준금리 추이] 예금은행 신규 기업대출금리(출처 한국은행 ECOS, 연 %) 6개월 공식 추이 10월 기업대출(잠정) · 월말 기준=대출 연 4.55% · 월말 기준 연 3.00% (전월비 +0.06%p · 기준비 +1.55%p · 11.26 연 3.25% 반영 전) 동월 한은 기준금리 계단선 (연 2.50→3.00%) {"label":"26.05","primaryValue":4.13,"secondaryValue":2.5,"displayPrimary":"연 4.13%","displaySecondary":"월말 기준 연 2.50%"} {"label":"26.06","primaryValue":4.27,"secondaryValue":2.5,"displayPrimary":"연 4.27%","displaySecondary":"월말 기준 연 2.50%"} {"label":"26.07","primaryValue":4.2,"secondaryValue":2.75,"displayPrimary":"연 4.20%","displaySecondary":"월말 기준 연 2.75%"} {"label":"26.08","primaryValue":4.3,"secondaryValue":3,"displayPrimary":"연 4.30%","displaySecondary":"월말 기준 연 3.00%"} {"label":"26.09","primaryValue":4.49,"secondaryValue":3,"displayPrimary":"연 4.49%","displaySecondary":"월말 기준 연 3.00%"} {"label":"26.10","primaryValue":4.55,"secondaryValue":3,"displayPrimary":"연 4.55%","displaySecondary":"월말 기준 연 3.00%"}
```

</details>

---

## Appendix: Complete Programmatic Verification Table (All 122 Verified Ensembles)

| Cadence | Region | Role | Stance | Cover NFC | Briefing NFCs (<=44) | Card Brief NFCs (<=96) | INV S0/S1 | R2.2 Gate |
|:---|:---|:---|:---|:---|:---|:---|:---|:---|
| daily | seoul_all | buyer | negative | 19 | 41/40/41 | 89/93/92 | 0/0 | PASS |
| weekly | cbd | buyer | neutral | 24 | 43/41/43 | 85/85/95/89 | 0/0 | PASS |
| monthly | mapo | buyer | positive | 26 | 41/41/38 | 96/94/86/85 | 0/0 | PASS |
| daily | bundang | owner | positive | 22 | 41/41/44 | 92/92/94 | 0/0 | PASS |
| weekly | bundang | buyer | positive | 24 | 41/41/40 | 92/89/91/89 | 0/0 | PASS |
| daily | cbd | owner | positive | 23 | 40/41/34 | 66/80/93 | 0/0 | PASS |
| monthly | seongsu | buyer | positive | 24 | 37/41/38 | 94/92/84/76 | 0/0 | PASS |
| monthly | ybd | owner | neutral | 26 | 38/41/40 | 95/95/85/95 | 0/0 | PASS |
| monthly | bundang | buyer | positive | 25 | 37/41/30 | 92/92/86/85 | 0/0 | PASS |
| daily | gbd | owner | negative | 22 | 43/41/39 | 96/86/91 | 0/0 | PASS |
| weekly | seongsu | owner | neutral | 26 | 38/40/41 | 93/81/95/93 | 0/0 | PASS |
| daily | cbd | buyer | neutral | 22 | 39/41/34 | 72/78/94 | 0/0 | PASS |
| daily | ybd | owner | positive | 22 | 42/41/41 | 87/95/95 | 0/0 | PASS |
| daily | mapo | buyer | positive | 22 | 37/41/39 | 84/86/94 | 0/0 | PASS |
| daily | cbd | owner | negative | 19 | 39/41/34 | 75/81/91 | 0/0 | PASS |
| daily | ybd | owner | neutral | 22 | 42/41/39 | 95/91/95 | 0/0 | PASS |
| weekly | ybd | buyer | negative | 24 | 41/44/41 | 94/86/92/89 | 0/0 | PASS |
| weekly | seoul_all | owner | neutral | 23 | 39/41/44 | 90/93/95/87 | 0/0 | PASS |
| weekly | ybd | buyer | positive | 26 | 41/44/41 | 94/86/94/89 | 0/0 | PASS |
| weekly | gbd | buyer | neutral | 23 | 39/41/40 | 92/94/95/88 | 0/0 | PASS |
| monthly | seoul_all | buyer | negative | 23 | 40/41/32 | 93/82/87/88 | 0/0 | PASS |
| weekly | gbd | buyer | positive | 26 | 42/41/40 | 94/91/91/89 | 0/0 | PASS |
| weekly | gbd | buyer | negative | 26 | 39/41/40 | 90/96/92/89 | 0/0 | PASS |
| weekly | ybd | owner | positive | 26 | 41/44/44 | 94/88/93/95 | 0/0 | PASS |
| weekly | seongsu | buyer | neutral | 26 | 38/40/41 | 92/81/94/95 | 0/0 | PASS |
| weekly | cbd | buyer | positive | 23 | 43/41/43 | 81/85/94/89 | 0/0 | PASS |
| daily | seongsu | buyer | positive | 21 | 41/38/43 | 95/81/94 | 0/0 | PASS |
| weekly | mapo | buyer | positive | 26 | 42/41/41 | 89/86/94/89 | 0/0 | PASS |
| weekly | mapo | buyer | neutral | 24 | 40/41/41 | 92/90/94/89 | 0/0 | PASS |
| daily | cbd | owner | neutral | 22 | 39/41/34 | 72/80/95 | 0/0 | PASS |
| weekly | mapo | owner | positive | 26 | 42/41/44 | 93/96/95/95 | 0/0 | PASS |
| weekly | cbd | owner | positive | 23 | 43/41/44 | 81/85/93/95 | 0/0 | PASS |
| weekly | mapo | owner | neutral | 25 | 40/41/44 | 89/91/93/84 | 0/0 | PASS |
| monthly | gbd | buyer | neutral | 24 | 41/41/40 | 93/91/88/95 | 0/0 | PASS |
| monthly | gbd | owner | negative | 26 | 41/41/37 | 96/86/87/95 | 0/0 | PASS |
| weekly | gbd | owner | negative | 23 | 39/41/44 | 93/86/91/87 | 0/0 | PASS |
| monthly | seoul_all | owner | positive | 22 | 40/41/31 | 89/94/88/88 | 0/0 | PASS |
| daily | seongsu | owner | neutral | 19 | 38/41/43 | 95/81/95 | 0/0 | PASS |
| monthly | gbd | owner | positive | 26 | 41/41/36 | 94/89/89/93 | 0/0 | PASS |
| monthly | ybd | buyer | neutral | 26 | 38/41/40 | 94/96/89/95 | 0/0 | PASS |
| monthly | gbd | buyer | negative | 26 | 41/41/37 | 96/88/89/85 | 0/0 | PASS |
| monthly | bundang | buyer | neutral | 22 | 37/41/38 | 95/94/88/95 | 0/0 | PASS |
| weekly | songpa | owner | negative | 25 | 44/44/41 | 88/93/91/87 | 0/0 | PASS |
| monthly | seoul_all | owner | negative | 26 | 40/41/35 | 95/95/87/88 | 0/0 | PASS |
| monthly | ybd | owner | positive | 19 | 38/41/39 | 87/89/94/93 | 0/0 | PASS |
| monthly | seongsu | buyer | negative | 23 | 37/41/40 | 93/93/85/91 | 0/0 | PASS |
| monthly | ybd | owner | negative | 25 | 38/41/39 | 93/96/84/95 | 0/0 | PASS |
| monthly | seongsu | owner | negative | 23 | 37/41/44 | 95/95/95/91 | 0/0 | PASS |
| weekly | ybd | owner | negative | 24 | 41/44/44 | 94/88/93/87 | 0/0 | PASS |
| monthly | bundang | owner | negative | 23 | 37/41/40 | 88/95/95/96 | 0/0 | PASS |
| monthly | mapo | buyer | negative | 24 | 41/41/40 | 86/90/89/85 | 0/0 | PASS |
| weekly | seongsu | owner | positive | 26 | 38/40/41 | 93/81/92/95 | 0/0 | PASS |
| monthly | mapo | owner | positive | 24 | 41/41/36 | 88/95/94/93 | 0/0 | PASS |
| weekly | bundang | owner | neutral | 26 | 39/41/44 | 93/96/95/93 | 0/0 | PASS |
| monthly | songpa | buyer | negative | 25 | 39/41/44 | 93/94/89/85 | 0/0 | PASS |
| weekly | bundang | owner | negative | 23 | 39/41/44 | 95/88/93/87 | 0/0 | PASS |
| monthly | cbd | buyer | positive | 20 | 41/41/37 | 91/89/86/85 | 0/0 | PASS |
| monthly | songpa | owner | positive | 25 | 39/41/44 | 95/96/94/93 | 0/0 | PASS |
| daily | bundang | buyer | negative | 21 | 37/41/35 | 93/89/89 | 0/0 | PASS |
| daily | seongsu | buyer | neutral | 19 | 38/41/43 | 95/81/95 | 0/0 | PASS |
| daily | bundang | buyer | neutral | 22 | 41/41/35 | 94/89/88 | 0/0 | PASS |
| monthly | cbd | owner | neutral | 25 | 41/41/31 | 93/86/94/95 | 0/0 | PASS |
| monthly | mapo | owner | negative | 24 | 41/41/40 | 88/90/95/96 | 0/0 | PASS |
| daily | gbd | owner | positive | 22 | 42/41/36 | 93/85/93 | 0/0 | PASS |
| daily | seoul_all | buyer | positive | 23 | 40/42/41 | 94/88/86 | 0/0 | PASS |
| monthly | songpa | owner | neutral | 25 | 39/41/44 | 93/91/93/95 | 0/0 | PASS |
| weekly | songpa | buyer | neutral | 23 | 44/41/41 | 93/94/95/95 | 0/0 | PASS |
| daily | seoul_all | buyer | neutral | 23 | 40/42/41 | 90/91/86 | 0/0 | PASS |
| weekly | bundang | buyer | neutral | 26 | 39/41/40 | 94/93/94/89 | 0/0 | PASS |
| daily | gbd | buyer | positive | 22 | 42/41/39 | 90/85/94 | 0/0 | PASS |
| monthly | bundang | owner | neutral | 22 | 37/41/40 | 94/93/94/95 | 0/0 | PASS |
| monthly | cbd | buyer | neutral | 25 | 41/41/40 | 94/86/88/95 | 0/0 | PASS |
| daily | gbd | owner | neutral | 22 | 40/41/36 | 95/85/95 | 0/0 | PASS |
| daily | seoul_all | owner | positive | 23 | 34/42/44 | 93/96/76 | 0/0 | PASS |
| daily | ybd | buyer | neutral | 22 | 42/41/35 | 95/93/95 | 0/0 | PASS |
| daily | mapo | buyer | neutral | 23 | 37/41/39 | 89/96/95 | 0/0 | PASS |
| daily | bundang | owner | negative | 21 | 37/41/44 | 95/91/95 | 0/0 | PASS |
| weekly | songpa | owner | positive | 22 | 44/41/44 | 89/94/95/95 | 0/0 | PASS |
| monthly | cbd | buyer | negative | 22 | 41/41/32 | 85/87/89/85 | 0/0 | PASS |
| daily | mapo | owner | neutral | 23 | 37/41/39 | 89/91/95 | 0/0 | PASS |
| daily | mapo | owner | negative | 22 | 43/41/39 | 92/88/93 | 0/0 | PASS |
| monthly | mapo | owner | neutral | 26 | 41/41/32 | 94/91/94/95 | 0/0 | PASS |
| daily | mapo | buyer | negative | 22 | 43/41/39 | 84/86/92 | 0/0 | PASS |
| daily | mapo | owner | positive | 22 | 37/41/39 | 82/96/95 | 0/0 | PASS |
| monthly | cbd | owner | positive | 23 | 41/41/40 | 87/85/94/93 | 0/0 | PASS |
| monthly | songpa | buyer | positive | 25 | 39/41/43 | 94/83/86/85 | 0/0 | PASS |
| monthly | songpa | buyer | neutral | 25 | 39/41/41 | 92/93/95/95 | 0/0 | PASS |
| monthly | ybd | buyer | negative | 25 | 38/41/39 | 95/89/89/85 | 0/0 | PASS |
| daily | cbd | buyer | positive | 20 | 40/41/34 | 66/81/91 | 0/0 | PASS |
| weekly | ybd | buyer | neutral | 26 | 41/44/41 | 91/96/95/88 | 0/0 | PASS |
| weekly | seoul_all | buyer | positive | 21 | 39/41/39 | 94/88/85/83 | 0/0 | PASS |
| daily | gbd | buyer | neutral | 22 | 42/41/36 | 92/85/95 | 0/0 | PASS |
| weekly | seoul_all | buyer | negative | 24 | 35/41/39 | 89/93/82/85 | 0/0 | PASS |
| monthly | songpa | owner | negative | 25 | 39/41/44 | 95/85/87/95 | 0/0 | PASS |
| weekly | mapo | buyer | negative | 24 | 40/41/41 | 91/86/92/93 | 0/0 | PASS |
| weekly | seoul_all | owner | positive | 21 | 39/41/44 | 93/96/94/83 | 0/0 | PASS |
| weekly | gbd | owner | neutral | 23 | 39/41/44 | 94/89/95/84 | 0/0 | PASS |
| daily | ybd | owner | negative | 23 | 40/41/35 | 96/88/93 | 0/0 | PASS |
| daily | bundang | owner | neutral | 22 | 41/41/44 | 93/90/93 | 0/0 | PASS |
| weekly | mapo | owner | negative | 24 | 40/41/44 | 94/88/91/87 | 0/0 | PASS |
| weekly | seongsu | buyer | positive | 25 | 38/40/41 | 94/81/91/89 | 0/0 | PASS |
| weekly | songpa | owner | neutral | 23 | 44/41/44 | 91/94/95/93 | 0/0 | PASS |
| weekly | bundang | owner | positive | 26 | 41/41/44 | 92/90/95/95 | 0/0 | PASS |
| weekly | cbd | owner | neutral | 24 | 43/41/44 | 85/85/95/84 | 0/0 | PASS |
| weekly | songpa | buyer | positive | 25 | 44/44/41 | 94/92/91/89 | 0/0 | PASS |
| weekly | songpa | buyer | negative | 25 | 44/44/41 | 94/93/92/89 | 0/0 | PASS |
| daily | ybd | buyer | positive | 22 | 42/41/35 | 85/89/91 | 0/0 | PASS |
| weekly | bundang | buyer | negative | 26 | 39/41/40 | 93/90/92/89 | 0/0 | PASS |
| weekly | gbd | owner | positive | 26 | 42/41/44 | 84/85/95/95 | 0/0 | PASS |
| daily | bundang | buyer | positive | 22 | 41/41/35 | 92/91/86 | 0/0 | PASS |
| daily | gbd | buyer | negative | 22 | 43/41/36 | 94/86/92 | 0/0 | PASS |
| daily | ybd | buyer | negative | 23 | 40/41/38 | 96/86/92 | 0/0 | PASS |
| monthly | seoul_all | buyer | positive | 26 | 40/41/31 | 92/84/86/85 | 0/0 | PASS |
| daily | cbd | buyer | negative | 19 | 39/41/34 | 73/78/92 | 0/0 | PASS |
| weekly | seoul_all | buyer | neutral | 23 | 39/41/39 | 90/91/95/87 | 0/0 | PASS |
| weekly | ybd | owner | neutral | 26 | 41/44/44 | 91/94/95/86 | 0/0 | PASS |
| daily | seongsu | owner | positive | 22 | 41/38/43 | 93/81/92 | 0/0 | PASS |
| monthly | ybd | buyer | positive | 19 | 38/41/39 | 84/89/92/85 | 0/0 | PASS |
| weekly | seoul_all | owner | negative | 24 | 35/41/44 | 91/95/85/74 | 0/0 | PASS |
| monthly | gbd | buyer | positive | 24 | 41/41/34 | 91/88/92/85 | 0/0 | PASS |
| monthly | seoul_all | owner | neutral | 23 | 40/41/41 | 93/95/95/86 | 0/0 | PASS |
| monthly | gbd | owner | neutral | 24 | 41/41/34 | 92/91/85/95 | 0/0 | PASS |
