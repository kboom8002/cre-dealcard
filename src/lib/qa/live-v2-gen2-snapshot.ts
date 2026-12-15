/**
 * @file src/lib/qa/live-v2-gen2-snapshot.ts
 * @description Live Pipeline v2 Cold Holdout(미지 14종) 정식 스냅샷 SSOT (자동 생성 — 수동 편집 금지).
 */
import type { Live14CaseShowcaseDataset } from "./live-14case-showcase-types";

export const LIVE_V2_GEN2_SHOWCASE_DATASET: Live14CaseShowcaseDataset = {
  "generatedAt": "2026-12-15T21:32:05.949Z",
  "generatorCommand": "npx tsx scripts/qa/generate-live-v2-holdout-showcase.ts",
  "modelSlug": "gpt-6.1-terra",
  "liveNewsFetchedCount": 104,
  "naverApiCount": 2,
  "rssCount": 6,
  "dbPoolCount": 96,
  "newsletterCases": [
    {
      "id": "NL-GEN2-D1",
      "category": "newsletter",
      "title": "일간호 01 — 강남·서초·용산 (매수자 · 15px · 추천 매물 2건)",
      "subtitle": "긍정 관점 · 3채널 정예 브리핑 + 사옥/수익형 2건 연결",
      "auditFocus": "일간 무차트·3개 채널 비중복·표지 제목 1줄(25자 내외)·반포 매물 기계식 주차('자주식' 환각 0건) 및 대치 매물 블라인드 정합성 감사",
      "cadence": "daily",
      "toneStance": "positive",
      "voicePreset": "field_broker",
      "audienceRole": "buyer",
      "defaultFontScale": "normal",
      "yearMonthLabel": "2026년 12월",
      "issueDate": "2026-12-16",
      "monthlyRegion": "gbd",
      "preferredRegions": [
        "강남구",
        "서초구",
        "용산구"
      ],
      "preferredChannels": [
        "real_estate",
        "economy_finance",
        "tax_wealth"
      ],
      "brokerName": "박성호",
      "brokerOffice": "에이펙스빌딩중개법인",
      "brokerPhone": "02-501-4410",
      "rawCandidateArticles": [
        {
          "id": "pub-rone-retail-mapo-2026 Q3",
          "title": "마포권 중대형 상가 공실 격차, 망원 1.25%·연남 5.61% 대비 신촌 12.33%",
          "summary": "한국부동산원 R-ONE 2026년 3분기 중대형 상가 공실률 기준 망원역(1.25%)·동교·연남(5.61%)·홍대·합정(8.39%)은 서울 평균(9.90%)보다 낮았으나, 인접 신촌·이대는 12.33%로 높아 같은 마포·서북권에서도 골목별 공실 격차가 큽니다.",
          "source": "공공데이터 분석 · 한국부동산원 R-ONE",
          "publishedAt": "2026-12-15T21:31:19.845Z",
          "channel": "commercial_trend",
          "fetchOrigin": "supabase_db"
        },
        {
          "id": "pub-rone-office-gbd-2026 Q3",
          "title": "테헤란로 오피스 공실 3.90% 대비 논현·도산 9.28%, 강남 내 약 2.4배 격차",
          "summary": "한국부동산원 R-ONE 2026년 3분기 오피스 공실률 기준 서울 평균은 5.38%이며, 강남권에서는 테헤란로가 3.90%로 견고한 반면 논현·도산대로는 9.28%로 약 2.4배(5.38%p 차이) 높았습니다. 강남권 빌딩도 대로·업무지구 인접 여부에 따라 공실 위험이 크게 달라집니다.",
          "source": "공공데이터 분석 · 한국부동산원 R-ONE",
          "publishedAt": "2026-12-16T09:00:00+09:00",
          "channel": "real_estate",
          "fetchOrigin": "supabase_db"
        },
        {
          "id": "9d0f9f91-0cde-4331-afa8-1da48a1aaaee",
          "title": "채권금리와 대출 조건 검토",
          "summary": "한국은행 ECOS의 2026년 11월 국고채 3년물은 연 3.68%이고 회사채 AA- 3년물은 연 4.36%입니다.",
          "source": "공공데이터 분석 · 한국은행 ECOS",
          "publishedAt": "2026-12-15T21:04:46.018+00:00",
          "channel": "economy_finance",
          "fetchOrigin": "supabase_db"
        },
        {
          "id": "pub-bok-curve-202610",
          "title": "기업 신규 대출금리(잠정) 연 4.55% · 국고채 3년물 연 3.68%",
          "summary": "한국은행 ECOS 공식 통계 기준 2026년 10월 예금은행 신규 기업대출금리(잠정)는 연 4.55%(전월 대비 +0.06%p)를 기록했습니다. 2026년 11월 국고채 3년물은 연 3.68%, 회사채(AA- 3년)는 연 4.36%, 이후 인상된 한은 기준금리는 연 3.25%로 상업용 빌딩 담보대출 조달 비용 부담이 이어지고 있습니다.",
          "source": "공공데이터 분석 · 한국은행 ECOS",
          "publishedAt": "2026-12-16T09:00:00+09:00",
          "channel": "economy_finance",
          "fetchOrigin": "supabase_db"
        },
        {
          "id": "pub-bok-bond-spread-2026-11",
          "title": "국고채 3년물 연 3.68%·회사채(AA-) 연 4.36%, 고정금리 조달 부담",
          "summary": "한국은행 ECOS 공식 시장금리 기준 2026년 11월 국고채 3년물은 연 3.68%(전월 대비 -0.18%p), 국고채 10년물은 연 3.90%, 회사채(AA- 3년)는 연 4.36%, CD(91일)는 연 3.37%로 집계됐습니다. 채권금리 흐름은 상업용 빌딩 고정·혼합형 담보대출 가산금리와 차환 조건에 직접 반영됩니다.",
          "source": "공공데이터 분석 · 한국은행 ECOS",
          "publishedAt": "2026-12-16T09:00:00+09:00",
          "channel": "economy_finance",
          "fetchOrigin": "supabase_db"
        },
        {
          "id": "14195d1e-9e54-4439-a4a7-bfd41794adaf",
          "title": "쿠시먼앤드웨이크필드, 수서 로즈데일빌딩 2700억원 매각 자문 완료",
          "summary": "쿠시먼앤드웨이크필드가 서울 강남구 수서동 로즈데일빌딩 매각 자문을 완료했습니다. 스틱얼터너티브자산운용이 약 2700억원에 인수했으며, 2019년 인트러스투자운용 인수 후 7년 만입니다.",
          "source": "매일경제 부동산",
          "url": "https://www.mk.co.kr/news/realestate/12230124",
          "publishedAt": "2026-12-09T08:21:59+00:00",
          "channel": "real_estate",
          "fetchOrigin": "supabase_db",
          "clusterSources": [
            {
              "source": "뉴스핌",
              "url": "https://www.newspim.com/news/view/20261210001248"
            },
            {
              "source": "매일경제 부동산",
              "url": "https://www.mk.co.kr/news/realestate/12230124"
            },
            {
              "source": "아시아경제 부동산",
              "url": "https://view.asiae.co.kr/article/2026120823062337538"
            }
          ]
        }
      ],
      "monthlyCharts": [],
      "headline": "강남·서초 상가 4.87%, 압구정 입지 선별",
      "briefingBody": "• 강남·서초 압구정 중대형 상가의 2026년 3분기 공실률은 한국부동산원 집계로 4.87%입니다.\n• 한국은행 ECOS 집계로 2026년 11월 국고채 3년물 금리는 연 3.68%입니다.\n• 강남권 테헤란로의 2026년 3분기 오피스 공실률은 한국부동산원 집계로 3.90%입니다.",
      "unitIssues": [
        {
          "id": "d426ea33-efe0-4f28-be15-95f188d076c9",
          "channel": "commercial_trend",
          "memoTone": "mint",
          "title": "강남권 중대형 상가의 공실 격차",
          "brief": "한국부동산원 조사에서 2026년 3분기 중대형 상가 공실률은 압구정이 4.87%이고 청담이 26.40%입니다. 공실이 낮은 상권을 검토하실 때도 관심 건물의 임대 조건을 현장에서 먼저 챙겨 보시길 권합니다.",
          "sources": [
            "공공데이터 분석 · 한국부동산원 R-ONE"
          ],
          "publishedAtYmd": "2026-12-15",
          "eventClusterId": "evt_9cf191e2cee9ae"
        },
        {
          "id": "676e8f6a-3b62-4cee-a7fe-df3e1de5030f",
          "channel": "real_estate",
          "memoTone": "sky",
          "title": "강남권 오피스 입지별 공실 격차",
          "brief": "한국부동산원의 2026년 3분기 오피스 공실률은 테헤란로가 3.90%이고 논현·도산대로는 9.28%입니다. 관심 건물의 임대 조건을 같은 세부 입지의 오피스와 직접 확인하는 일이 먼저입니다.",
          "sources": [
            "공공데이터 분석 · 한국부동산원 R-ONE"
          ],
          "publishedAtYmd": "2026-12-15",
          "eventClusterId": "evt_10cecfd225b11b"
        },
        {
          "id": "9d0f9f91-0cde-4331-afa8-1da48a1aaaee",
          "channel": "economy_finance",
          "memoTone": "amber",
          "title": "채권금리와 대출 조건 검토",
          "brief": "한국은행 ECOS의 2026년 11월 국고채 3년물은 연 3.68%이고 회사채 AA- 3년물은 연 4.36%입니다. 관심 건물의 인수 대출을 검토할 때 고정금리 조건을 미리 비교해 두시면 협의가 수월해집니다.",
          "sources": [
            "공공데이터 분석 · 한국은행 ECOS"
          ],
          "publishedAtYmd": "2026-12-15",
          "eventClusterId": "evt_7ef8688120beec"
        }
      ],
      "selectedDeals": [
        {
          "id": "DC-GEN2-01",
          "title": "대치동 자주식 주차 임대 빌딩",
          "address": "강남구 대치동",
          "areaSignal": "강남구 대치동",
          "assetType": "근생·임대 빌딩",
          "areaLabel": "연면적 300평대",
          "price": "100억대",
          "priceBand": "100억대",
          "photoUrl": null,
          "yield": "-",
          "hasIm": true
        },
        {
          "id": "DC-GEN2-03",
          "title": "반포동 저층 임대, 상층 사옥",
          "address": "서초구 반포동",
          "areaSignal": "서초구 반포동",
          "assetType": "사옥형 빌딩",
          "areaLabel": "연면적 400평대",
          "price": "180억대",
          "priceBand": "180억대",
          "photoUrl": null,
          "yield": "-",
          "hasIm": true
        }
      ],
      "dealComments": {
        "DC-GEN2-01": "대치동 역세권 코너 빌딩으로, 1층 리테일과 상층 학원·의원이 지상 전 층을 채우고 있습니다. 월 임대료는 3,400만 원대이고 자주식 주차 6대를 갖췄습니다.",
        "DC-GEN2-03": "반포동 대로변 사옥형 빌딩으로, 4~7층은 잔금일에 명도받는 조건입니다. 1~3층 병의원·약국 월 임대료가 2,400만 원대라 사옥 사용과 임대수익을 함께 누릴 수 있습니다."
      },
      "clusterUsedFallback": false,
      "modelSlug": "v10-ensemble-assembler",
      "latencyMs": 29,
      "warnings": [],
      "oracles": [
        {
          "id": "NL-OR-01",
          "label": "v10 공용 앙상블 1초 실시간 조합 · 채널 비중복",
          "passed": true,
          "detail": "v10-ensemble-assembler 1초 조합 · 이슈 3건(2~3건 가변허용) (29ms)",
          "severity": "S0"
        },
        {
          "id": "NL-OR-02",
          "label": "L0-NL 전 규칙(경품차단·법령·차트·고정톤·매물브릿지) 무결",
          "passed": true,
          "detail": "L0 P0 위반 0건 · 브리핑 3줄",
          "severity": "S0"
        }
      ]
    },
    {
      "id": "NL-GEN2-D2",
      "category": "newsletter",
      "title": "일간호 02 — 성수·마포·강동 (건물주 · 15px · 추천 매물 0건 경계)",
      "subtitle": "신중 관점 · 건물주(owner) 어조 + 매물 0건 빈 박스 비노출",
      "auditFocus": "추천 매물 0건 시 빈 상자 완전 비노출 마감 및 기존 건물 보유자(owner) 맞춤 어조('실사 권유' 등 매수자 표현 0건) 감사",
      "cadence": "daily",
      "toneStance": "negative",
      "voicePreset": "calm_advisor",
      "audienceRole": "owner",
      "defaultFontScale": "normal",
      "yearMonthLabel": "2026년 12월",
      "issueDate": "2026-12-16",
      "monthlyRegion": "seongsu",
      "preferredRegions": [
        "성수·서울숲",
        "마포구",
        "강동구"
      ],
      "preferredChannels": [
        "real_estate",
        "economy_finance",
        "commercial_trend"
      ],
      "brokerName": "박성호",
      "brokerOffice": "에이펙스빌딩중개법인",
      "brokerPhone": "02-501-4410",
      "rawCandidateArticles": [
        {
          "id": "pub-rone-retail-seongsu-contrast-2026 Q3",
          "title": "성수 중대형 상가 공실 4.37%, 강동 천호 9.49%·마포 8.39%와 상권 격차",
          "summary": "한국부동산원 R-ONE 2026년 3분기 중대형 상가 공실률은 성수(뚝섬) 4.37%로 서울 평균(9.90%)의 절반 이하를 유지한 반면, 마포 홍대·합정은 8.39%, 강동 천호는 9.49%로 서울 평균에 육박해 성동·마포·강동권 안에서도 세부 상권별 공실 격차가 뚜렷합니다.",
          "source": "공공데이터 분석 · 한국부동산원 R-ONE",
          "publishedAt": "2026-12-16T09:00:00+09:00",
          "channel": "commercial_trend",
          "fetchOrigin": "supabase_db"
        },
        {
          "id": "pub-rone-retail-mapo-2026 Q3",
          "title": "마포권 중대형 상가 공실 격차, 망원 1.25%·연남 5.61% 대비 신촌 12.33%",
          "summary": "한국부동산원 R-ONE 2026년 3분기 중대형 상가 공실률 기준 망원역(1.25%)·동교·연남(5.61%)·홍대·합정(8.39%)은 서울 평균(9.90%)보다 낮았으나, 인접 신촌·이대는 12.33%로 높아 같은 마포·서북권에서도 골목별 공실 격차가 큽니다.",
          "source": "공공데이터 분석 · 한국부동산원 R-ONE",
          "publishedAt": "2026-12-16T09:00:00+09:00",
          "channel": "commercial_trend",
          "fetchOrigin": "supabase_db"
        },
        {
          "id": "pub-rone-small-rent-ybd-2026 Q3",
          "title": "여의도 오피스 임대지수(100.58) 강세·영등포·여의도 소규모 상가 공실(8.06%) 평균 상회",
          "summary": "한국부동산원 R-ONE 2026년 3분기 조사에서 영등포·여의도 소규모 상가 공실률은 8.06%로 서울 평균(6.58%)을 웃돌아 부담이 커졌습니다. 반면 같은 분기 여의도 오피스 임대가격지수는 100.58로 서울 평균(100.30)을 앞서 강세를 보이며 자산 유형별 온도차가 엇갈렸습니다.",
          "source": "공공데이터 분석 · 한국부동산원 R-ONE",
          "publishedAt": "2026-12-15T21:31:19.845Z",
          "channel": "commercial_trend",
          "fetchOrigin": "supabase_db"
        },
        {
          "id": "pub-rone-office-ybd-2026 Q3",
          "title": "여의도 오피스 공실 1.19%로 서울 최저, 영등포역 중대형 상가(17.45%)와 대비",
          "summary": "한국부동산원 R-ONE 2026년 3분기 조사에서 여의도 오피스 공실률은 1.19%로 서울 평균(5.38%) 대비 초저공실을 기록했습니다. 영등포·당산 오피스는 4.74%, 영등포역 중대형 상가는 17.45%로 같은 권역에서도 오피스와 상가의 임차 체력이 크게 갈렸습니다.",
          "source": "공공데이터 분석 · 한국부동산원 R-ONE",
          "publishedAt": "2026-12-15T21:31:19.845Z",
          "channel": "real_estate",
          "fetchOrigin": "supabase_db"
        },
        {
          "id": "9d0f9f91-0cde-4331-afa8-1da48a1aaaee",
          "title": "채권금리와 대출 조건 검토",
          "summary": "한국은행 ECOS의 2026년 11월 국고채 3년물은 연 3.68%이고 회사채 AA- 3년물은 연 4.36%입니다.",
          "source": "공공데이터 분석 · 한국은행 ECOS",
          "publishedAt": "2026-12-15T21:04:46.018+00:00",
          "channel": "economy_finance",
          "fetchOrigin": "supabase_db"
        },
        {
          "id": "pub-rone-retail-ys-sp-2026 Q3",
          "title": "잠실·송파 상가 공실 16.05%, 강동 천호 9.49%와 격차",
          "summary": "한국부동산원 R-ONE 2026년 3분기 중대형 상가 공실률은 잠실·송파 16.05%로 서울 평균(9.90%)을 웃돌았습니다. 강동 천호는 9.49%로 서울 평균과 비슷한 수준을 유지했습니다.",
          "source": "공공데이터 분석 · 한국부동산원 R-ONE",
          "publishedAt": "2026-12-16T09:00:00+09:00",
          "channel": "commercial_trend",
          "fetchOrigin": "supabase_db"
        }
      ],
      "monthlyCharts": [],
      "headline": "성수 공실 4.37%, 영등포역 17.45%",
      "briefingBody": "• 성수(뚝섬) 중대형 상가 공실률은 한국부동산원 조사에서 2026년 3분기 4.37%입니다.\n• 한국은행 ECOS 기준 2026년 11월 국고채 3년물 금리는 연 3.68%로 나타났습니다.\n• 영등포역 중대형 상가 공실률은 한국부동산원 조사에서 2026년 3분기 17.45%로 집계됐습니다.",
      "unitIssues": [
        {
          "id": "6ec40c53-591b-41ee-8fc8-1113bb9650ca",
          "channel": "commercial_trend",
          "memoTone": "mint",
          "title": "성수권 중대형 상가 공실",
          "brief": "한국부동산원의 2026년 3분기 중대형 상가 공실률은 성수(뚝섬)가 4.37%이고 서울 평균은 9.90%입니다. 보유 건물의 공실 여부를 확인하고 임차인 유지 조건을 살피는 편이 안전합니다.",
          "sources": [
            "공공데이터 분석 · 한국부동산원 R-ONE"
          ],
          "publishedAtYmd": "2026-12-15",
          "eventClusterId": "evt_3eb005be31b7eb"
        },
        {
          "id": "0923fa59-e9d8-4b81-8315-a2a4253d1790",
          "channel": "real_estate",
          "memoTone": "sky",
          "title": "여의도 오피스와 영등포역 상가 공실 대비",
          "brief": "한국부동산원 조사에서 2026년 3분기 여의도 오피스 공실률은 1.19%이고 영등포역 중대형 상가는 17.45%입니다. 상가 공실 부담을 고려해 보유 건물의 임차인 유지 조건을 미리 살펴두미리 살펴보시는 편이 안전합니다.",
          "sources": [
            "공공데이터 분석 · 한국부동산원 R-ONE"
          ],
          "publishedAtYmd": "2026-12-15",
          "eventClusterId": "evt_ce15300619b2d3"
        },
        {
          "id": "9d0f9f91-0cde-4331-afa8-1da48a1aaaee",
          "channel": "economy_finance",
          "memoTone": "amber",
          "title": "채권금리와 대출 조건 검토",
          "brief": "한국은행 ECOS의 2026년 11월 국고채 3년물은 연 3.68%이고 회사채 AA- 3년물은 연 4.36%입니다. 보유 건물의 대환 금리와 가산금리 조건을 확인해 두계약 전에 따져 보실 때입니다.",
          "sources": [
            "공공데이터 분석 · 한국은행 ECOS"
          ],
          "publishedAtYmd": "2026-12-15",
          "eventClusterId": "evt_7ef8688120beec"
        }
      ],
      "selectedDeals": [],
      "dealComments": {},
      "clusterUsedFallback": false,
      "modelSlug": "v10-ensemble-assembler",
      "latencyMs": 4,
      "warnings": [],
      "oracles": [
        {
          "id": "NL-OR-01",
          "label": "v10 공용 앙상블 1초 실시간 조합 · 채널 비중복",
          "passed": true,
          "detail": "v10-ensemble-assembler 1초 조합 · 이슈 3건(2~3건 가변허용) (4ms)",
          "severity": "S0"
        },
        {
          "id": "NL-OR-02",
          "label": "L0-NL 전 규칙(경품차단·법령·차트·고정톤·매물브릿지) 무결",
          "passed": true,
          "detail": "L0 P0 위반 0건 · 브리핑 3줄",
          "severity": "S0"
        }
      ]
    },
    {
      "id": "NL-GEN2-W1",
      "category": "newsletter",
      "title": "주간호 01 — 여의도·송파·용산 (매수자 · 15px · 매물 3건)",
      "subtitle": "중립 관점 · 5대 관심 채널 + 사옥/법인오피스/프라임 3건",
      "auditFocus": "5대 채널 파스텔 고정 매핑 + 송파(지하 미확인)·여의도(프라임 k-익명성)·한남(즉시 입주) 매물 3건 코멘트 사실 일치 감사",
      "cadence": "weekly",
      "toneStance": "neutral",
      "voicePreset": "yield_focused",
      "audienceRole": "buyer",
      "defaultFontScale": "normal",
      "yearMonthLabel": "2026년 12월 2주차",
      "issueDate": "2026-12-16",
      "monthlyRegion": "ybd",
      "preferredRegions": [
        "여의도",
        "송파구",
        "용산구"
      ],
      "preferredChannels": [
        "real_estate",
        "economy_finance",
        "tax_wealth",
        "culture_lifestyle",
        "commercial_trend"
      ],
      "brokerName": "최지윤",
      "brokerOffice": "센트럴커머셜중개법인",
      "brokerPhone": "02-782-9910",
      "rawCandidateArticles": [
        {
          "id": "pub-rone-office-ybd-2026 Q3",
          "title": "여의도 오피스 공실 1.19%로 서울 최저, 영등포역 중대형 상가(17.45%)와 대비",
          "summary": "한국부동산원 R-ONE 2026년 3분기 조사에서 여의도 오피스 공실률은 1.19%로 서울 평균(5.38%) 대비 초저공실을 기록했습니다. 영등포·당산 오피스는 4.74%, 영등포역 중대형 상가는 17.45%로 같은 권역에서도 오피스와 상가의 임차 체력이 크게 갈렸습니다.",
          "source": "공공데이터 분석 · 한국부동산원 R-ONE",
          "publishedAt": "2026-12-16T09:00:00+09:00",
          "channel": "real_estate",
          "fetchOrigin": "supabase_db"
        },
        {
          "id": "pub-rone-small-rent-ybd-2026 Q3",
          "title": "여의도 오피스 임대지수(100.58) 강세·영등포·여의도 소규모 상가 공실(8.06%) 평균 상회",
          "summary": "한국부동산원 R-ONE 2026년 3분기 조사에서 영등포·여의도 소규모 상가 공실률은 8.06%로 서울 평균(6.58%)을 웃돌아 부담이 커졌습니다. 반면 같은 분기 여의도 오피스 임대가격지수는 100.58로 서울 평균(100.30)을 앞서 강세를 보이며 자산 유형별 온도차가 엇갈렸습니다.",
          "source": "공공데이터 분석 · 한국부동산원 R-ONE",
          "publishedAt": "2026-12-15T21:31:19.845Z",
          "channel": "commercial_trend",
          "fetchOrigin": "supabase_db"
        },
        {
          "id": "033d9cf9-8c34-4724-8849-1b5f1d596735",
          "title": "마포·서북권 상가 공실 격차",
          "summary": "한국부동산원의 2026년 3분기 중대형 상가 공실률은 망원역 1.25%, 신촌·이대 12.33%입니다.",
          "source": "공공데이터 분석 · 한국부동산원 R-ONE",
          "publishedAt": "2026-12-15T21:07:58.465+00:00",
          "channel": "commercial_trend",
          "fetchOrigin": "supabase_db"
        },
        {
          "id": "f7a7e6fa-e34c-4e56-930d-e824c7430b99",
          "title": "블리츠운용, 용산 전자상가 2600억 본PF 마무리…프라임 오피스 착공",
          "summary": "블리츠운용이 용산 전자상가 개발사업의 2600억원 규모 본PF를 마무리하고 프라임 오피스 착공에 나섰습니다. 금융주관은 NH, 시공은 KCC가 맡았습니다.",
          "source": "매일경제 부동산",
          "url": "https://www.mk.co.kr/news/realestate/12225309",
          "publishedAt": "2026-12-03T23:01:15.246664+00:00",
          "channel": "economy_finance",
          "fetchOrigin": "supabase_db",
          "clusterSources": [
            {
              "source": "매일경제 부동산",
              "url": "https://www.mk.co.kr/news/realestate/12225309"
            }
          ]
        },
        {
          "id": "3369c39b-6da2-4c4a-8a11-8d820b1d9159",
          "title": "한양도성박물관, 2027년 겨울방학 교육 모집",
          "summary": "2027년 한양도성박물관, 동대문역사관 겨울방학 교육 진행. 초등학생 개인과 가족 대상 다양한 프로그램 운영 예정. 2026년 12월 7일(월)부터 서울시 공공서비스예약 누리집에서 온라인 신청.",
          "source": "서울시 문화 공식",
          "url": "https://news.seoul.go.kr/culture/archives/535636",
          "publishedAt": "2026-12-02T14:11:47+00:00",
          "channel": "culture_lifestyle",
          "fetchOrigin": "supabase_db",
          "clusterSources": [
            {
              "source": "서울시 문화 공식",
              "url": "https://news.seoul.go.kr/culture/archives/535636"
            }
          ]
        },
        {
          "id": "0c77e8d1-cbe8-4299-96e9-33d023947caf",
          "title": "실거주 중심 세제개편에…“5년간 세수 11조7427억원 늘어”",
          "summary": "국회예산정책처는 개정세법에 따라 내년부터 5년간 세수가 11조7427억원 늘어날 것으로 추계했습니다. 종부세는 10.5조원 증가하지만 소득세·법인세는 6조원 감소할 것으로 전망했습니다.",
          "source": "매일경제 경제",
          "url": "https://www.mk.co.kr/news/economy/12228951",
          "publishedAt": "2026-12-08T07:06:57+00:00",
          "channel": "tax_wealth",
          "fetchOrigin": "supabase_db",
          "clusterSources": [
            {
              "source": "매일경제 경제",
              "url": "https://www.mk.co.kr/news/economy/12228951"
            }
          ]
        },
        {
          "id": "pub-rone-retail-ys-sp-2026 Q3",
          "title": "잠실·송파 상가 공실 16.05%·용산 14.15%, 서울 평균 상회",
          "summary": "한국부동산원 R-ONE 2026년 3분기 중대형 상가 공실률은 잠실·송파 16.05%, 용산역 14.15%, 이태원 14.60%로 서울 평균(9.90%)을 웃돌았습니다. 강동 천호는 9.49%로 서울 평균과 비슷한 수준을 유지했습니다.",
          "source": "공공데이터 분석 · 한국부동산원 R-ONE",
          "publishedAt": "2026-12-16T09:00:00+09:00",
          "channel": "commercial_trend",
          "fetchOrigin": "supabase_db"
        },
        {
          "id": "pub-bok-curve-202610",
          "title": "기업 신규 대출금리(잠정) 연 4.55% · 국고채 3년물 연 3.68%",
          "summary": "한국은행 ECOS 공식 통계 기준 2026년 10월 예금은행 신규 기업대출금리(잠정)는 연 4.55%(전월 대비 +0.06%p)를 기록했습니다. 2026년 11월 국고채 3년물은 연 3.68%, 회사채(AA- 3년)는 연 4.36%, 이후 인상된 한은 기준금리는 연 3.25%로 상업용 빌딩 담보대출 조달 비용 부담이 이어지고 있습니다.",
          "source": "공공데이터 분석 · 한국은행 ECOS",
          "publishedAt": "2026-12-16T09:00:00+09:00",
          "channel": "economy_finance",
          "fetchOrigin": "supabase_db"
        },
        {
          "id": "pub-bok-bond-spread-2026-11",
          "title": "국고채 3년물 연 3.68%·회사채(AA-) 연 4.36%, 고정금리 조달 부담",
          "summary": "한국은행 ECOS 공식 시장금리 기준 2026년 11월 국고채 3년물은 연 3.68%(전월 대비 -0.18%p), 국고채 10년물은 연 3.90%, 회사채(AA- 3년)는 연 4.36%, CD(91일)는 연 3.37%로 집계됐습니다. 채권금리 흐름은 상업용 빌딩 고정·혼합형 담보대출 가산금리와 차환 조건에 직접 반영됩니다.",
          "source": "공공데이터 분석 · 한국은행 ECOS",
          "publishedAt": "2026-12-16T09:00:00+09:00",
          "channel": "economy_finance",
          "fetchOrigin": "supabase_db"
        }
      ],
      "monthlyCharts": [],
      "headline": "여의도 공실률 1.19%, 종부세 증가 전망",
      "briefingBody": "• 여의도 오피스는 한국부동산원 집계에서 2026년 3분기 공실률이 1.19%로 서울 평균보다 낮았습니다.\n• 한국은행 ECOS에서 2026년 11월 국고채 3년물 금리는 연 3.68%를 기록했습니다.\n• 개정세법에 따른 종부세 증가분은 국회예산정책처 추계에서 5년간 약 10.5조 원입니다.",
      "unitIssues": [
        {
          "id": "867fe237-d5b2-4371-9fac-35786ab1c3ec",
          "channel": "real_estate",
          "memoTone": "sky",
          "title": "여의도 오피스 초저공실",
          "brief": "한국부동산원 조사에서 2026년 3분기 여의도 오피스 공실률은 1.19%로 서울 평균 5.38%보다 낮았습니다. 매수 검토자께서는 관심 건물의 임대차 조건과 임대료 수준을 수익·이자 영향부터 계산하실 때입니다.",
          "sources": [
            "공공데이터 분석 · 한국부동산원 R-ONE"
          ],
          "publishedAtYmd": "2026-12-15",
          "eventClusterId": "evt_ce15300619b2d3"
        },
        {
          "id": "033d9cf9-8c34-4724-8849-1b5f1d596735",
          "channel": "commercial_trend",
          "memoTone": "mint",
          "title": "마포·서북권 상가 공실 격차",
          "brief": "한국부동산원의 2026년 3분기 중대형 상가 공실률은 망원역 1.25%, 신촌·이대 12.33%입니다. 관심 건물을 실사할 때 해당 권역의 공실과 임대 조건을 현금흐름 변수를 먼저 따져 두셔야 합니다.",
          "sources": [
            "공공데이터 분석 · 한국부동산원 R-ONE"
          ],
          "publishedAtYmd": "2026-12-15",
          "eventClusterId": "evt_aa78ed034aaf16"
        },
        {
          "id": "af48564d-f280-4631-9b9d-33289efe49a6",
          "channel": "economy_finance",
          "memoTone": "amber",
          "title": "용산 전자상가 본PF 마무리",
          "brief": "블리츠자산운용은 2026년 12월 3일 용산 전자상가의 2,600억 원 본PF를 마무리했습니다. 관심 건물의 매입가를 검토할 때 해당 권역의 개발 진행 상황을 원가·임대수익 균형을 살피는 편이 정확합니다.",
          "sources": [
            "매일경제 부동산"
          ],
          "url": "https://www.mk.co.kr/news/realestate/12225309",
          "publishedAtYmd": "2026-12-03",
          "eventClusterId": "evt_550e33b614e39d"
        },
        {
          "id": "6d4f20ad-85ea-4160-a9ac-c56b17b5e607",
          "channel": "culture_lifestyle",
          "memoTone": "lavender",
          "title": "한양도성박물관 겨울방학 교육 모집",
          "brief": "서울시에 따르면 한양도성박물관은 2027년 겨울방학 교육의 온라인 신청을 2026년 12월 7일부터 받습니다. 관심 건물 검토 일정과 별도로 겨울방학 교육 신청 정보를 순임대수입 변화를 견줘 보시길 권합니다.",
          "sources": [
            "서울시 문화 공식"
          ],
          "url": "https://news.seoul.go.kr/culture/archives/535636",
          "publishedAtYmd": "2026-12-02",
          "eventClusterId": "evt_85b42aa6a40f3d"
        },
        {
          "id": "ea96b310-51b0-4ecd-bdfa-22605adc8d96",
          "channel": "tax_wealth",
          "memoTone": "peach",
          "title": "개정세법 세수 순증 추계",
          "brief": "국회예산정책처는 개정세법으로 5년간 세수의 11조 7,427억 원 순증과 종부세의 약 10.5조 원 증가를 추계했습니다. 관심 건물의 부속토지 세 부담에 이번 개정세법이 영향을 주는지 세무사와 수지 기준을 정해 두시면 판단이 쉬워집니다.",
          "sources": [
            "매일경제 경제"
          ],
          "url": "https://www.mk.co.kr/news/economy/12228951",
          "publishedAtYmd": "2026-12-08",
          "eventClusterId": "evt_bf508968079d2f"
        }
      ],
      "selectedDeals": [
        {
          "id": "DC-GEN2-05",
          "title": "한남동 승강기 갖춘 사옥",
          "address": "용산구 한남동",
          "areaSignal": "용산구 한남동",
          "assetType": "사옥형 빌딩",
          "areaLabel": "연면적 200평대",
          "price": "140억대",
          "priceBand": "140억대",
          "photoUrl": null,
          "yield": "-",
          "hasIm": true
        },
        {
          "id": "DC-GEN2-06",
          "title": "문정동 임대형 빌딩",
          "address": "송파구 문정동",
          "areaSignal": "송파구 문정동",
          "assetType": "임대형 빌딩",
          "areaLabel": "연면적 600평대",
          "price": "150억대",
          "priceBand": "150억대",
          "photoUrl": null,
          "yield": "-",
          "hasIm": true
        },
        {
          "id": "DC-GEN2-07",
          "title": "여의도권 금융사 입주 임대형 오피스",
          "address": "여의도권",
          "areaSignal": "여의도권",
          "assetType": "오피스 빌딩",
          "areaLabel": "연면적 1천평대",
          "price": "390억대",
          "priceBand": "390억대",
          "photoUrl": null,
          "yield": "-",
          "hasIm": true
        }
      ],
      "dealComments": {
        "DC-GEN2-05": "전 층 명도를 마쳐 잔금 후 바로 사옥으로 입주할 수 있는 한남동 빌딩입니다. 지하철역 도보권이며 승강기와 자주식 주차시설을 갖췄습니다.",
        "DC-GEN2-06": "역세권 대로변 코너 빌딩으로 1층 금융기관과 상층부 법무·세무법인이 입주해 있습니다. 제공 자료상 월 임대료는 4,900만 원대이며, 지하층 임대 현황과 계약 만기는 추가 확인이 필요합니다.",
        "DC-GEN2-07": "금융사·대기업 계열사가 지상층에 입주한 여의도권 대로변 오피스로, 월 임대료는 1억 원대입니다. 지하층 임대 현황은 미확인이며, 상세 자료는 비밀유지계약(CA) 체결 후 제공해 드립니다."
      },
      "clusterUsedFallback": false,
      "modelSlug": "v10-ensemble-assembler",
      "latencyMs": 6,
      "warnings": [],
      "oracles": [
        {
          "id": "NL-OR-01",
          "label": "v10 공용 앙상블 1초 실시간 조합 · 채널 비중복",
          "passed": true,
          "detail": "v10-ensemble-assembler 1초 조합 · 이슈 5건(3~5건 가변허용) (6ms)",
          "severity": "S0"
        },
        {
          "id": "NL-OR-02",
          "label": "L0-NL 전 규칙(경품차단·법령·차트·고정톤·매물브릿지) 무결",
          "passed": true,
          "detail": "L0 P0 위반 0건 · 브리핑 3줄",
          "severity": "S0"
        }
      ]
    },
    {
      "id": "NL-GEN2-W2",
      "category": "newsletter",
      "title": "주간호 02 — 마포·성동 (매수자 · 15px · 부분 공실 매물 1건)",
      "subtitle": "신중 관점 · 5대 관심 채널 + 서교 부분 공실 밸류애드 연결",
      "auditFocus": "부분 공실(2층 52평) 숨김 없이 현행 월세(2,100만 원대)와 공실 비용 점검 병행 서술 및 '외관 리모델링' 완료 범위 분리 감사",
      "cadence": "weekly",
      "toneStance": "negative",
      "voicePreset": "calm_advisor",
      "audienceRole": "buyer",
      "defaultFontScale": "normal",
      "yearMonthLabel": "2026년 12월 2주차",
      "issueDate": "2026-12-16",
      "monthlyRegion": "mapo_yongsan",
      "preferredRegions": [
        "마포·서교",
        "성동구"
      ],
      "preferredChannels": [
        "real_estate",
        "economy_finance",
        "tax_wealth",
        "culture_lifestyle",
        "commercial_trend"
      ],
      "brokerName": "최지윤",
      "brokerOffice": "센트럴커머셜중개법인",
      "brokerPhone": "02-782-9910",
      "rawCandidateArticles": [
        {
          "id": "033d9cf9-8c34-4724-8849-1b5f1d596735",
          "title": "마포·서북권 상가 공실 격차",
          "summary": "한국부동산원의 2026년 3분기 중대형 상가 공실률은 망원역 1.25%, 신촌·이대 12.33%입니다.",
          "source": "공공데이터 분석 · 한국부동산원 R-ONE",
          "publishedAt": "2026-12-15T21:07:58.465+00:00",
          "channel": "commercial_trend",
          "fetchOrigin": "supabase_db"
        },
        {
          "id": "f7a7e6fa-e34c-4e56-930d-e824c7430b99",
          "title": "블리츠운용, 용산 전자상가 2600억 본PF 마무리…프라임 오피스 착공",
          "summary": "블리츠운용이 용산 전자상가 개발사업의 2600억원 규모 본PF를 마무리하고 프라임 오피스 착공에 나섰습니다. 금융주관은 NH, 시공은 KCC가 맡았습니다.",
          "source": "매일경제 부동산",
          "url": "https://www.mk.co.kr/news/realestate/12225309",
          "publishedAt": "2026-12-03T23:01:15.246664+00:00",
          "channel": "economy_finance",
          "fetchOrigin": "supabase_db",
          "clusterSources": [
            {
              "source": "매일경제 부동산",
              "url": "https://www.mk.co.kr/news/realestate/12225309"
            }
          ]
        },
        {
          "id": "1a5e3606-a840-44a7-91ec-9b052ad1220d",
          "title": "분당·판교 오피스 공실 격차",
          "summary": "한국부동산원의 2026년 3분기 분당·판교 오피스 공실률은 4.10%이고 분당역세권은 10.91%입니다.",
          "source": "공공데이터 분석 · 한국부동산원 R-ONE",
          "publishedAt": "2026-12-15T21:07:58.465+00:00",
          "channel": "real_estate",
          "fetchOrigin": "supabase_db"
        },
        {
          "id": "3369c39b-6da2-4c4a-8a11-8d820b1d9159",
          "title": "한양도성박물관, 2027년 겨울방학 교육 모집",
          "summary": "2027년 한양도성박물관, 동대문역사관 겨울방학 교육 진행. 초등학생 개인과 가족 대상 다양한 프로그램 운영 예정. 2026년 12월 7일(월)부터 서울시 공공서비스예약 누리집에서 온라인 신청.",
          "source": "서울시 문화 공식",
          "url": "https://news.seoul.go.kr/culture/archives/535636",
          "publishedAt": "2026-12-02T14:11:47+00:00",
          "channel": "culture_lifestyle",
          "fetchOrigin": "supabase_db",
          "clusterSources": [
            {
              "source": "서울시 문화 공식",
              "url": "https://news.seoul.go.kr/culture/archives/535636"
            }
          ]
        },
        {
          "id": "0c77e8d1-cbe8-4299-96e9-33d023947caf",
          "title": "실거주 중심 세제개편에…“5년간 세수 11조7427억원 늘어”",
          "summary": "국회예산정책처는 개정세법에 따라 내년부터 5년간 세수가 11조7427억원 늘어날 것으로 추계했습니다. 종부세는 10.5조원 증가하지만 소득세·법인세는 6조원 감소할 것으로 전망했습니다.",
          "source": "매일경제 경제",
          "url": "https://www.mk.co.kr/news/economy/12228951",
          "publishedAt": "2026-12-08T07:06:57+00:00",
          "channel": "tax_wealth",
          "fetchOrigin": "supabase_db",
          "clusterSources": [
            {
              "source": "매일경제 경제",
              "url": "https://www.mk.co.kr/news/economy/12228951"
            }
          ]
        },
        {
          "id": "pub-rone-retail-seongsu-contrast-2026 Q3",
          "title": "성수 중대형 상가 공실 4.37% 대비 홍대·합정 8.39%, 상권 격차 뚜렷",
          "summary": "한국부동산원 R-ONE 2026년 3분기 중대형 상가 공실률은 성수(뚝섬) 4.37%, 마포 망원역 1.25%로 낮았으나 홍대·합정은 8.39%, 인접 신촌·이대는 12.33%로 서울 평균(9.90%)과 큰 차이를 보여 골목·권역별 공실 양극화가 뚜렷합니다.",
          "source": "공공데이터 분석 · 한국부동산원 R-ONE",
          "publishedAt": "2026-12-16T09:00:00+09:00",
          "channel": "commercial_trend",
          "fetchOrigin": "supabase_db"
        },
        {
          "id": "pub-rone-retail-mapo-2026 Q3",
          "title": "마포권 중대형 상가 공실 격차, 망원 1.25%·연남 5.61% 대비 신촌 12.33%",
          "summary": "한국부동산원 R-ONE 2026년 3분기 중대형 상가 공실률 기준 망원역(1.25%)·동교·연남(5.61%)·홍대·합정(8.39%)은 서울 평균(9.90%)보다 낮았으나, 인접 신촌·이대는 12.33%로 높아 같은 마포·서북권에서도 골목별 공실 격차가 큽니다.",
          "source": "공공데이터 분석 · 한국부동산원 R-ONE",
          "publishedAt": "2026-12-16T09:00:00+09:00",
          "channel": "commercial_trend",
          "fetchOrigin": "supabase_db"
        },
        {
          "id": "pub-bok-curve-202610",
          "title": "기업 신규 대출금리(잠정) 연 4.55% · 국고채 3년물 연 3.68%",
          "summary": "한국은행 ECOS 공식 통계 기준 2026년 10월 예금은행 신규 기업대출금리(잠정)는 연 4.55%(전월 대비 +0.06%p)를 기록했습니다. 2026년 11월 국고채 3년물은 연 3.68%, 회사채(AA- 3년)는 연 4.36%, 이후 인상된 한은 기준금리는 연 3.25%로 상업용 빌딩 담보대출 조달 비용 부담이 이어지고 있습니다.",
          "source": "공공데이터 분석 · 한국은행 ECOS",
          "publishedAt": "2026-12-16T09:00:00+09:00",
          "channel": "economy_finance",
          "fetchOrigin": "supabase_db"
        },
        {
          "id": "pub-bok-bond-spread-2026-11",
          "title": "국고채 3년물 연 3.68%·회사채(AA-) 연 4.36%, 고정금리 조달 부담",
          "summary": "한국은행 ECOS 공식 시장금리 기준 2026년 11월 국고채 3년물은 연 3.68%(전월 대비 -0.18%p), 국고채 10년물은 연 3.90%, 회사채(AA- 3년)는 연 4.36%, CD(91일)는 연 3.37%로 집계됐습니다. 채권금리 흐름은 상업용 빌딩 고정·혼합형 담보대출 가산금리와 차환 조건에 직접 반영됩니다.",
          "source": "공공데이터 분석 · 한국은행 ECOS",
          "publishedAt": "2026-12-16T09:00:00+09:00",
          "channel": "economy_finance",
          "fetchOrigin": "supabase_db"
        }
      ],
      "monthlyCharts": [],
      "headline": "마포·용산 곁 신촌·이대 공실 12.33%",
      "briefingBody": "• 마포·용산 곁 신촌·이대의 2026년 3분기 중대형 상가 공실률은 한국부동산원 기준 12.33%입니다.\n• 블리츠자산운용의 용산 전자상가 본PF는 2026년 12월 3일 2,600억 원 규모로 마무리됐습니다.\n• 국회예산정책처는 개정세법에 따른 종부세가 5년간 약 10.5조 원 증가할 것으로 추계했습니다.",
      "unitIssues": [
        {
          "id": "033d9cf9-8c34-4724-8849-1b5f1d596735",
          "channel": "commercial_trend",
          "memoTone": "mint",
          "title": "마포·서북권 상가 공실 격차",
          "brief": "한국부동산원의 2026년 3분기 중대형 상가 공실률은 망원역 1.25%, 신촌·이대 12.33%입니다. 관심 건물의 공실 기간과 기존 임차인의 계약 조건을 실사에서 확인해 두는 편이 안전합니다.",
          "sources": [
            "공공데이터 분석 · 한국부동산원 R-ONE"
          ],
          "publishedAtYmd": "2026-12-15",
          "eventClusterId": "evt_aa78ed034aaf16"
        },
        {
          "id": "af48564d-f280-4631-9b9d-33289efe49a6",
          "channel": "economy_finance",
          "memoTone": "amber",
          "title": "용산 전자상가 본PF 마무리",
          "brief": "블리츠자산운용은 2026년 12월 3일 용산 전자상가의 2,600억 원 본PF를 마무리했습니다. 관심 건물의 실사 과정에서 해당 권역의 개발 진행 상황을 먼저 살펴미리 살펴보시는 편이 안전합니다.",
          "sources": [
            "매일경제 부동산"
          ],
          "url": "https://www.mk.co.kr/news/realestate/12225309",
          "publishedAtYmd": "2026-12-03",
          "eventClusterId": "evt_550e33b614e39d"
        },
        {
          "id": "1a5e3606-a840-44a7-91ec-9b052ad1220d",
          "channel": "real_estate",
          "memoTone": "sky",
          "title": "분당·판교 오피스 공실 격차",
          "brief": "한국부동산원의 2026년 3분기 분당·판교 오피스 공실률은 4.10%이고 분당역세권은 10.91%입니다. 관심 건물의 공실 기간과 임대 조건을 세부 입지별로 비교해 두계약 전에 따져 보실 때입니다.",
          "sources": [
            "공공데이터 분석 · 한국부동산원 R-ONE"
          ],
          "publishedAtYmd": "2026-12-15",
          "eventClusterId": "evt_c2f3401d947f0a"
        },
        {
          "id": "6d4f20ad-85ea-4160-a9ac-c56b17b5e607",
          "channel": "culture_lifestyle",
          "memoTone": "lavender",
          "title": "한양도성박물관 겨울방학 교육 모집",
          "brief": "서울시에 따르면 한양도성박물관은 2027년 겨울방학 교육의 온라인 신청을 2026년 12월 7일부터 받습니다. 관심 건물 실사와 별도로 교육 참여를 원하신다면 신청 접수 여부를 사전에 확인해 보시면 좋겠습니다.",
          "sources": [
            "서울시 문화 공식"
          ],
          "url": "https://news.seoul.go.kr/culture/archives/535636",
          "publishedAtYmd": "2026-12-02",
          "eventClusterId": "evt_85b42aa6a40f3d"
        },
        {
          "id": "ea96b310-51b0-4ecd-bdfa-22605adc8d96",
          "channel": "tax_wealth",
          "memoTone": "peach",
          "title": "개정세법 세수 순증 추계",
          "brief": "국회예산정책처는 개정세법으로 5년간 세수의 11조 7,427억 원 순증과 종부세의 약 10.5조 원 증가를 추계했습니다. 관심 건물의 부속토지 세 부담에 이번 개정세법이 미칠 영향을 세무사와 범위부터 정리해 두셔도 충분합니다.",
          "sources": [
            "매일경제 경제"
          ],
          "url": "https://www.mk.co.kr/news/economy/12228951",
          "publishedAtYmd": "2026-12-08",
          "eventClusterId": "evt_bf508968079d2f"
        }
      ],
      "selectedDeals": [
        {
          "id": "DC-GEN2-02",
          "title": "서교동 승강기 갖춘 준주거 임대빌딩",
          "address": "마포구 서교동",
          "areaSignal": "마포구 서교동",
          "assetType": "임대형 빌딩",
          "areaLabel": "연면적 200평대",
          "price": "90억대",
          "priceBand": "90억대",
          "photoUrl": null,
          "yield": "-",
          "hasIm": true
        }
      ],
      "dealComments": {
        "DC-GEN2-02": "서교동 역세권 준주거지역 빌딩으로 2023년 외관을 리모델링했습니다. 현재 2층은 공실이고 1·3·4층 월 임대료는 2,100만 원대입니다. 2층이 채워질 때까지의 이자·관리비와 지하층 현황은 확인이 필요합니다."
      },
      "clusterUsedFallback": false,
      "modelSlug": "v10-ensemble-assembler",
      "latencyMs": 4,
      "warnings": [],
      "oracles": [
        {
          "id": "NL-OR-01",
          "label": "v10 공용 앙상블 1초 실시간 조합 · 채널 비중복",
          "passed": true,
          "detail": "v10-ensemble-assembler 1초 조합 · 이슈 5건(3~5건 가변허용) (4ms)",
          "severity": "S0"
        },
        {
          "id": "NL-OR-02",
          "label": "L0-NL 전 규칙(경품차단·법령·차트·고정톤·매물브릿지) 무결",
          "passed": true,
          "detail": "L0 P0 위반 0건 · 브리핑 3줄",
          "severity": "S0"
        }
      ]
    },
    {
      "id": "NL-GEN2-M1",
      "category": "newsletter",
      "title": "월간호 01 — 여의도·송파 (매수자 · 15px · 권역 금리·수익률 차트)",
      "subtitle": "중립 관점 · 권역 금리·수익률 비교 + 여의도 프라임·송파 법인 매물 브릿지",
      "auditFocus": "월간 상단 통계 그래픽 v2026-H2·(가정치) 꼬리 제거 및 Policy 2-A(공사비 차트 제외) + 여의도 프라임·송파 법인 매물 코멘트 정합 감사",
      "cadence": "monthly",
      "toneStance": "neutral",
      "voicePreset": "calm_advisor",
      "audienceRole": "buyer",
      "defaultFontScale": "normal",
      "yearMonthLabel": "2026년 12월",
      "issueDate": "2026-12-16",
      "monthlyRegion": "ybd",
      "preferredRegions": [
        "여의도",
        "송파구"
      ],
      "preferredChannels": [
        "real_estate",
        "economy_finance",
        "tax_wealth",
        "culture_lifestyle",
        "commercial_trend"
      ],
      "brokerName": "최지윤",
      "brokerOffice": "센트럴커머셜중개법인",
      "brokerPhone": "02-782-9910",
      "rawCandidateArticles": [
        {
          "id": "pub-rone-small-rent-ybd-2026 Q3",
          "title": "여의도 오피스 임대지수(100.58) 강세·영등포·여의도 소규모 상가 공실(8.06%) 평균 상회",
          "summary": "한국부동산원 R-ONE 2026년 3분기 조사에서 영등포·여의도 소규모 상가 공실률은 8.06%로 서울 평균(6.58%)을 웃돌아 부담이 커졌습니다. 반면 같은 분기 여의도 오피스 임대가격지수는 100.58로 서울 평균(100.30)을 앞서 강세를 보이며 자산 유형별 온도차가 엇갈렸습니다.",
          "source": "공공데이터 분석 · 한국부동산원 R-ONE",
          "publishedAt": "2026-12-16T09:00:00+09:00",
          "channel": "commercial_trend",
          "fetchOrigin": "supabase_db"
        },
        {
          "id": "pub-rone-office-ybd-2026 Q3",
          "title": "여의도 오피스 공실 1.19%로 서울 최저, 영등포역 중대형 상가(17.45%)와 대비",
          "summary": "한국부동산원 R-ONE 2026년 3분기 조사에서 여의도 오피스 공실률은 1.19%로 서울 평균(5.38%) 대비 초저공실을 기록했습니다. 영등포·당산 오피스는 4.74%, 영등포역 중대형 상가는 17.45%로 같은 권역에서도 오피스와 상가의 임차 체력이 크게 갈렸습니다.",
          "source": "공공데이터 분석 · 한국부동산원 R-ONE",
          "publishedAt": "2026-12-16T09:00:00+09:00",
          "channel": "real_estate",
          "fetchOrigin": "supabase_db"
        },
        {
          "id": "add207f4-710a-4ea4-ad23-718f99cfb312",
          "title": "기업대출 조달금리 부담",
          "summary": "한국은행 ECOS의 2026년 10월 예금은행 신규 기업대출금리는 잠정 연 4.55%입니다.",
          "source": "공공데이터 분석 · 한국은행 ECOS",
          "publishedAt": "2026-12-15T21:18:35.598+00:00",
          "channel": "economy_finance",
          "fetchOrigin": "supabase_db"
        },
        {
          "id": "70bcc1f8-5b79-43df-a214-16fe740b2670",
          "title": "한양도성박물관 겨울방학 교육 모집",
          "summary": "서울시는 2026년 12월 7일부터 2027년 겨울방학 교육의 온라인 신청을 받습니다.",
          "source": "서울시 문화 공식",
          "url": "https://news.seoul.go.kr/culture/archives/535636",
          "publishedAt": "2026-12-02T14:11:47+00:00",
          "channel": "culture_lifestyle",
          "fetchOrigin": "supabase_db"
        },
        {
          "id": "pub-rone-retail-mapo-2026 Q3",
          "title": "마포권 중대형 상가 공실 격차, 망원 1.25%·연남 5.61% 대비 신촌 12.33%",
          "summary": "한국부동산원 R-ONE 2026년 3분기 중대형 상가 공실률 기준 망원역(1.25%)·동교·연남(5.61%)·홍대·합정(8.39%)은 서울 평균(9.90%)보다 낮았으나, 인접 신촌·이대는 12.33%로 높아 같은 마포·서북권에서도 골목별 공실 격차가 큽니다.",
          "source": "공공데이터 분석 · 한국부동산원 R-ONE",
          "publishedAt": "2026-12-15T21:31:19.845Z",
          "channel": "commercial_trend",
          "fetchOrigin": "supabase_db"
        },
        {
          "id": "4218a4b5-e65f-43df-95a5-a2637a314dc2",
          "title": "[오피셜]한국, 재산세·상속세 비중 3년째 1위…OECD 발표",
          "summary": "상속·증여세 수입은 15조2980억 원으로 총조세 수입의 2.4%를 차지했다. OECD 평균(0.4%)의 6배로 회원국 중 가장 높았다. 반면 재산세·종합부동산세 등 부동산 보유세(22조2890억 원)는 3.5%로 38국 중 12위였다. OECD 평균...",
          "source": "문화일보",
          "url": "https://www.munhwa.com/article/11638620?ref=naver",
          "publishedAt": "2026-12-14T08:19:00+00:00",
          "channel": "tax_wealth",
          "fetchOrigin": "supabase_db",
          "clusterSources": [
            {
              "source": "문화일보",
              "url": "https://www.munhwa.com/article/11638620?ref=naver"
            },
            {
              "source": "경제·업계 보도",
              "url": "https://www.getnews.co.kr/news/articleView.html?idxno=890518"
            },
            {
              "source": "헤럴드경제",
              "url": "https://biz.heraldcorp.com/article/10967683?ref=naver"
            },
            {
              "source": "경제·업계 보도",
              "url": "http://www.wowtv.co.kr/NewsCenter/News/Read?articleId=A202612130003&t=NN"
            },
            {
              "source": "연합뉴스",
              "url": "https://www.yna.co.kr/view/AKR20261212030900002?input=1195m"
            },
            {
              "source": "매일경제 경제",
              "url": "https://www.mk.co.kr/news/economy/12233235"
            },
            {
              "source": "이데일리",
              "url": "https://www.edaily.co.kr/News/Read?newsId=01722006645678520&mediaCodeNo=257&utm_source=naver&utm_medium=referral&utm_campaign=news_syndication&utm_content=original_article"
            },
            {
              "source": "매일경제 경제",
              "url": "https://www.mk.co.kr/news/economy/12233054"
            }
          ]
        },
        {
          "id": "pub-rone-retail-ys-sp-2026 Q3",
          "title": "잠실·송파 상가 공실 16.05%, 강동 천호 9.49%와 격차",
          "summary": "한국부동산원 R-ONE 2026년 3분기 중대형 상가 공실률은 잠실·송파 16.05%로 서울 평균(9.90%)을 웃돌았습니다. 강동 천호는 9.49%로 서울 평균과 비슷한 수준을 유지했습니다.",
          "source": "공공데이터 분석 · 한국부동산원 R-ONE",
          "publishedAt": "2026-12-16T09:00:00+09:00",
          "channel": "commercial_trend",
          "fetchOrigin": "supabase_db"
        },
        {
          "id": "pub-bok-curve-202610",
          "title": "기업 신규 대출금리(잠정) 연 4.55% · 국고채 3년물 연 3.68%",
          "summary": "한국은행 ECOS 공식 통계 기준 2026년 10월 예금은행 신규 기업대출금리(잠정)는 연 4.55%(전월 대비 +0.06%p)를 기록했습니다. 2026년 11월 국고채 3년물은 연 3.68%, 회사채(AA- 3년)는 연 4.36%, 이후 인상된 한은 기준금리는 연 3.25%로 상업용 빌딩 담보대출 조달 비용 부담이 이어지고 있습니다.",
          "source": "공공데이터 분석 · 한국은행 ECOS",
          "publishedAt": "2026-12-16T09:00:00+09:00",
          "channel": "economy_finance",
          "fetchOrigin": "supabase_db"
        },
        {
          "id": "pub-bok-bond-spread-2026-11",
          "title": "국고채 3년물 연 3.68%·회사채(AA-) 연 4.36%, 고정금리 조달 부담",
          "summary": "한국은행 ECOS 공식 시장금리 기준 2026년 11월 국고채 3년물은 연 3.68%(전월 대비 -0.18%p), 국고채 10년물은 연 3.90%, 회사채(AA- 3년)는 연 4.36%, CD(91일)는 연 3.37%로 집계됐습니다. 채권금리 흐름은 상업용 빌딩 고정·혼합형 담보대출 가산금리와 차환 조건에 직접 반영됩니다.",
          "source": "공공데이터 분석 · 한국은행 ECOS",
          "publishedAt": "2026-12-16T09:00:00+09:00",
          "channel": "economy_finance",
          "fetchOrigin": "supabase_db"
        }
      ],
      "monthlyCharts": [
        {
          "id": "ybd-bok_loan_rate_cap_spread",
          "asOf": "시장 기준 참고치 기준",
          "unit": "%",
          "title": "영등포·여의도 오피스 금리·수익률 비교 예시",
          "series": [
            {
              "label": "기준금리",
              "primaryValue": 3.25,
              "displayPrimary": "연 3.25%",
              "secondaryValue": 4.3,
              "displaySecondary": "공식·한은 11.26"
            },
            {
              "label": "가정 수익률(당사 예시)",
              "primaryValue": 4.3,
              "displayPrimary": "연 4.30%",
              "secondaryValue": 4.3,
              "displaySecondary": "당사 예시 · 총임대료"
            },
            {
              "label": "상업담보 대출",
              "primaryValue": 5.2,
              "displayPrimary": "연 5.20%",
              "secondaryValue": 4.3,
              "displaySecondary": "담보 금리"
            },
            {
              "label": "신축 PF 대출",
              "primaryValue": 7.5,
              "displayPrimary": "연 7.50%",
              "secondaryValue": 4.3,
              "displaySecondary": "개발 금융"
            }
          ],
          "subtitle": "공식 한국은행 기준금리와 당사 참고 시뮬레이션(총임대료 기준 · 공실/운영비 미차감) 비교",
          "chartType": "bok_loan_rate_cap_spread",
          "regionKey": "ybd",
          "sourceMode": "reference_benchmark",
          "regionLabel": "여의도권",
          "isPlaceholder": false,
          "referenceLine": {
            "label": "한국은행 기준금리 (공식 · 2026.11.26)",
            "value": 3.25,
            "displayValue": "연 3.25%"
          },
          "authorityLabel": "한국은행 기준금리 발표(2026.11.26) | 당사 참고 시뮬레이션(공식 통계 아님)",
          "highlightMetric": {
            "tone": "neutral",
            "label": "당사 참고 예시 · 대출금리 vs 가정 수익률",
            "value": "대출 연 5.20% vs 가정 연 4.30% (대출금리가 0.90%p 높음)",
            "deltaText": "당사 참고 가정 · 총임대료 기준(공실·운영비 미차감)"
          },
          "buyerImplication": "예금은행 신규 기업대출금리(연 5.20%)가 동월 한국은행 기준금리(연 3.25%)보다 1.95%p 높았습니다. 매입 검토 시 순임대수입으로 이자와 운영비를 감당할 수 있는지 실제 대출 견적으로 확인해 보시길 권합니다.",
          "internalDiagnostic": "BOK_ECOS_PENDING"
        }
      ],
      "headline": "여의도 공실 1.19%, 대출 연 4.55%",
      "briefingBody": "• 여의도 오피스 공실률은 한국부동산원 집계 기준 2026년 3분기 1.19%로 낮았습니다.\n• ECOS 기준 예금은행 기업대출 신규금리는 2026년 10월 잠정 연 4.55%입니다.\n• 12월 14일 보도된 OECD 통계상 한국의 총조세 대비 상속·증여세 비중은 2.4%입니다.",
      "unitIssues": [
        {
          "id": "df64b16b-b6d8-4678-854e-2b6b3c6191bf",
          "channel": "real_estate",
          "memoTone": "sky",
          "title": "여의도 오피스 초저공실",
          "brief": "한국부동산원의 2026년 3분기 여의도 오피스 공실률은 1.19%입니다. 관심 건물의 낮은 공실과 매입가에 반영된 임대 조건을 차분히 점검해 두셔야 합니다.",
          "sources": [
            "공공데이터 분석 · 한국부동산원 R-ONE"
          ],
          "publishedAtYmd": "2026-12-15",
          "eventClusterId": "evt_ce15300619b2d3"
        },
        {
          "id": "add207f4-710a-4ea4-ad23-718f99cfb312",
          "channel": "economy_finance",
          "memoTone": "amber",
          "title": "기업대출 조달금리 부담",
          "brief": "한국은행 ECOS의 2026년 10월 예금은행 신규 기업대출금리는 잠정 연 4.55%입니다. 관심 건물의 인수 대출 조건을 기업 신규 대출금리와 미리 살펴보시는 편이 안전합니다.",
          "sources": [
            "공공데이터 분석 · 한국은행 ECOS"
          ],
          "publishedAtYmd": "2026-12-15",
          "eventClusterId": "evt_234d9c8bb64ffd"
        },
        {
          "id": "70bcc1f8-5b79-43df-a214-16fe740b2670",
          "channel": "culture_lifestyle",
          "memoTone": "lavender",
          "title": "한양도성박물관 겨울방학 교육 모집",
          "brief": "서울시는 2026년 12월 7일부터 2027년 겨울방학 교육의 온라인 신청을 받습니다. 사옥을 검토하시는 분은 초등학생 대상 겨울방학 교육의 온라인 신청을 계약 전에 따져 보실 때입니다.",
          "sources": [
            "서울시 문화 공식"
          ],
          "url": "https://news.seoul.go.kr/culture/archives/535636",
          "publishedAtYmd": "2026-12-02",
          "eventClusterId": "evt_85b42aa6a40f3d"
        },
        {
          "id": "0f787174-ff82-418b-87b4-722369b2de26",
          "channel": "commercial_trend",
          "memoTone": "mint",
          "title": "강남권 중대형 상가 공실 격차",
          "brief": "한국부동산원 R-ONE 조사에서 2026년 3분기 중대형 상가 공실률은 압구정 4.87%, 청담 26.40%입니다. 관심 건물의 임대 조건을 비교할 때 권역 안에서도 세부 입지를 나눠사전에 확인해 보시면 좋겠습니다.",
          "sources": [
            "공공데이터 분석 · 한국부동산원 R-ONE"
          ],
          "publishedAtYmd": "2026-12-15",
          "eventClusterId": "evt_9cf191e2cee9ae"
        },
        {
          "id": "338213f9-9f3f-4d73-baf1-0ceb1dc7e0e9",
          "channel": "tax_wealth",
          "memoTone": "peach",
          "title": "상속·증여세 비중 국제 비교",
          "brief": "12월 14일 보도된 OECD 통계에서 한국의 총조세 대비 상속·증여세 비중은 2.4%로 38개국 중 1위입니다. 관심 건물의 취득 명의와 향후 상속·증여 평가를 세무사와 범위부터 정리해 두셔도 충분합니다.",
          "sources": [
            "문화일보"
          ],
          "url": "https://www.munhwa.com/article/11638620?ref=naver",
          "publishedAtYmd": "2026-12-14",
          "eventClusterId": "evt_102b078d442a9c"
        }
      ],
      "selectedDeals": [
        {
          "id": "DC-GEN2-07",
          "title": "여의도권 금융사 입주 임대형 오피스",
          "address": "여의도권",
          "areaSignal": "여의도권",
          "assetType": "오피스 빌딩",
          "areaLabel": "연면적 1천평대",
          "price": "390억대",
          "priceBand": "390억대",
          "photoUrl": null,
          "yield": "-",
          "hasIm": true
        },
        {
          "id": "DC-GEN2-06",
          "title": "문정동 임대형 빌딩",
          "address": "송파구 문정동",
          "areaSignal": "송파구 문정동",
          "assetType": "임대형 빌딩",
          "areaLabel": "연면적 600평대",
          "price": "150억대",
          "priceBand": "150억대",
          "photoUrl": null,
          "yield": "-",
          "hasIm": true
        }
      ],
      "dealComments": {
        "DC-GEN2-07": "금융사·대기업 계열사가 지상층에 입주한 여의도권 대로변 오피스로, 월 임대료는 1억 원대입니다. 지하층 임대 현황은 미확인이며, 상세 자료는 비밀유지계약(CA) 체결 후 제공해 드립니다.",
        "DC-GEN2-06": "역세권 대로변 코너 빌딩으로 1층 금융기관과 상층부 법무·세무법인이 입주해 있습니다. 제공 자료상 월 임대료는 4,900만 원대이며, 지하층 임대 현황과 계약 만기는 추가 확인이 필요합니다."
      },
      "clusterUsedFallback": false,
      "modelSlug": "v10-ensemble-assembler",
      "latencyMs": 3,
      "warnings": [],
      "oracles": [
        {
          "id": "NL-OR-01",
          "label": "v10 공용 앙상블 1초 실시간 조합 · 채널 비중복",
          "passed": true,
          "detail": "v10-ensemble-assembler 1초 조합 · 이슈 5건(3~5건 가변허용) (3ms)",
          "severity": "S0"
        },
        {
          "id": "NL-OR-02",
          "label": "L0-NL 전 규칙(경품차단·법령·차트·고정톤·매물브릿지) 무결",
          "passed": true,
          "detail": "L0 P0 위반 0건 · 브리핑 3줄",
          "severity": "S0"
        }
      ]
    },
    {
      "id": "NL-GEN2-M2",
      "category": "newsletter",
      "title": "월간호 02 — 성수·성동 (건물주 · 21px 아주 크게 · 상단 그래프 2선)",
      "subtitle": "신중 관점 · 21px Playwright DOM 내구성 + 성수 신축부지(0.43% 차단)",
      "auditFocus": "21px xlarge 모드 390px 모바일 Playwright 바운딩 박스(넘침 0px · 겹침 0건 · 클리핑 0건) + 성수 신축부지 0.43% 왜곡 차단 + 건물주 어조 감사",
      "cadence": "monthly",
      "toneStance": "negative",
      "voicePreset": "calm_advisor",
      "audienceRole": "owner",
      "defaultFontScale": "xlarge",
      "yearMonthLabel": "2026년 12월",
      "issueDate": "2026-12-16",
      "monthlyRegion": "seongsu",
      "preferredRegions": [
        "성수·성동구",
        "강남구"
      ],
      "preferredChannels": [
        "real_estate",
        "economy_finance",
        "tax_wealth",
        "culture_lifestyle",
        "commercial_trend"
      ],
      "brokerName": "박성호",
      "brokerOffice": "에이펙스빌딩중개법인",
      "brokerPhone": "02-501-4410",
      "rawCandidateArticles": [
        {
          "id": "pub-rone-retail-seongsu-gangnam-2026 Q3",
          "title": "성수 중대형 상가 공실 4.37% 대비 청담 26.40%, 상권 격차 뚜렷",
          "summary": "한국부동산원 R-ONE 2026년 3분기 중대형 상가 공실률은 성수(뚝섬) 4.37%·압구정 4.87%로 서울 중대형 상가 평균(9.90%)의 절반 이하를 유지한 반면, 강남권 신사역 17.64%·청담은 26.40%로 크게 높아 성수·성동권과 강남권 안에서도 상권별 공실 격차가 뚜렷합니다.",
          "source": "공공데이터 분석 · 한국부동산원 R-ONE",
          "publishedAt": "2026-12-16T09:00:00+09:00",
          "channel": "commercial_trend",
          "fetchOrigin": "supabase_db"
        },
        {
          "id": "pub-rone-retail-seongsu-2026 Q3",
          "title": "성수(뚝섬) 중대형 상가 공실 4.37%, 서울 평균(9.90%)의 절반 이하",
          "summary": "한국부동산원 R-ONE 2026년 3분기 조사에서 성수(뚝섬) 중대형 상가 공실률은 4.37%, 왕십리는 1.80%로 서울 평균(9.90%)을 크게 밑돌았습니다. 같은 분기 성수 오피스 공실률도 4.25%로 서울 평균(5.38%)보다 낮아 임차 수요가 견고합니다.",
          "source": "공공데이터 분석 · 한국부동산원 R-ONE",
          "publishedAt": "2026-12-15T21:31:54.853Z",
          "channel": "commercial_trend",
          "fetchOrigin": "supabase_db"
        },
        {
          "id": "add207f4-710a-4ea4-ad23-718f99cfb312",
          "title": "기업대출 조달금리 부담",
          "summary": "한국은행 ECOS의 2026년 10월 예금은행 신규 기업대출금리는 잠정 연 4.55%입니다.",
          "source": "공공데이터 분석 · 한국은행 ECOS",
          "publishedAt": "2026-12-15T21:18:35.598+00:00",
          "channel": "economy_finance",
          "fetchOrigin": "supabase_db"
        },
        {
          "id": "pub-rone-office-gbd-2026 Q3",
          "title": "테헤란로 오피스 공실 3.90% 대비 논현·도산 9.28%, 강남 내 약 2.4배 격차",
          "summary": "한국부동산원 R-ONE 2026년 3분기 오피스 공실률 기준 서울 평균은 5.38%이며, 강남권에서는 테헤란로가 3.90%로 견고한 반면 논현·도산대로는 9.28%로 약 2.4배(5.38%p 차이) 높았습니다. 강남권 빌딩도 대로·업무지구 인접 여부에 따라 공실 위험이 크게 달라집니다.",
          "source": "공공데이터 분석 · 한국부동산원 R-ONE",
          "publishedAt": "2026-12-16T09:00:00+09:00",
          "channel": "real_estate",
          "fetchOrigin": "supabase_db"
        },
        {
          "id": "3369c39b-6da2-4c4a-8a11-8d820b1d9159",
          "title": "한양도성박물관, 2027년 겨울방학 교육 모집",
          "summary": "2027년 한양도성박물관, 동대문역사관 겨울방학 교육 진행. 초등학생 개인과 가족 대상 다양한 프로그램 운영 예정. 2026년 12월 7일(월)부터 서울시 공공서비스예약 누리집에서 온라인 신청.",
          "source": "서울시 문화 공식",
          "url": "https://news.seoul.go.kr/culture/archives/535636",
          "publishedAt": "2026-12-02T14:11:47+00:00",
          "channel": "culture_lifestyle",
          "fetchOrigin": "supabase_db",
          "clusterSources": [
            {
              "source": "서울시 문화 공식",
              "url": "https://news.seoul.go.kr/culture/archives/535636"
            }
          ]
        },
        {
          "id": "4218a4b5-e65f-43df-95a5-a2637a314dc2",
          "title": "[오피셜]한국, 재산세·상속세 비중 3년째 1위…OECD 발표",
          "summary": "상속·증여세 수입은 15조2980억 원으로 총조세 수입의 2.4%를 차지했다. OECD 평균(0.4%)의 6배로 회원국 중 가장 높았다. 반면 재산세·종합부동산세 등 부동산 보유세(22조2890억 원)는 3.5%로 38국 중 12위였다. OECD 평균...",
          "source": "문화일보",
          "url": "https://www.munhwa.com/article/11638620?ref=naver",
          "publishedAt": "2026-12-14T08:19:00+00:00",
          "channel": "tax_wealth",
          "fetchOrigin": "supabase_db",
          "clusterSources": [
            {
              "source": "문화일보",
              "url": "https://www.munhwa.com/article/11638620?ref=naver"
            },
            {
              "source": "경제·업계 보도",
              "url": "https://www.getnews.co.kr/news/articleView.html?idxno=890518"
            },
            {
              "source": "헤럴드경제",
              "url": "https://biz.heraldcorp.com/article/10967683?ref=naver"
            },
            {
              "source": "경제·업계 보도",
              "url": "http://www.wowtv.co.kr/NewsCenter/News/Read?articleId=A202612130003&t=NN"
            },
            {
              "source": "연합뉴스",
              "url": "https://www.yna.co.kr/view/AKR20261212030900002?input=1195m"
            },
            {
              "source": "매일경제 경제",
              "url": "https://www.mk.co.kr/news/economy/12233235"
            },
            {
              "source": "이데일리",
              "url": "https://www.edaily.co.kr/News/Read?newsId=01722006645678520&mediaCodeNo=257&utm_source=naver&utm_medium=referral&utm_campaign=news_syndication&utm_content=original_article"
            },
            {
              "source": "매일경제 경제",
              "url": "https://www.mk.co.kr/news/economy/12233054"
            }
          ]
        },
        {
          "id": "pub-bok-curve-202610",
          "title": "기업 신규 대출금리(잠정) 연 4.55% · 국고채 3년물 연 3.68%",
          "summary": "한국은행 ECOS 공식 통계 기준 2026년 10월 예금은행 신규 기업대출금리(잠정)는 연 4.55%(전월 대비 +0.06%p)를 기록했습니다. 2026년 11월 국고채 3년물은 연 3.68%, 회사채(AA- 3년)는 연 4.36%, 이후 인상된 한은 기준금리는 연 3.25%로 상업용 빌딩 담보대출 조달 비용 부담이 이어지고 있습니다.",
          "source": "공공데이터 분석 · 한국은행 ECOS",
          "publishedAt": "2026-12-16T09:00:00+09:00",
          "channel": "economy_finance",
          "fetchOrigin": "supabase_db"
        },
        {
          "id": "pub-bok-bond-spread-2026-11",
          "title": "국고채 3년물 연 3.68%·회사채(AA-) 연 4.36%, 고정금리 조달 부담",
          "summary": "한국은행 ECOS 공식 시장금리 기준 2026년 11월 국고채 3년물은 연 3.68%(전월 대비 -0.18%p), 국고채 10년물은 연 3.90%, 회사채(AA- 3년)는 연 4.36%, CD(91일)는 연 3.37%로 집계됐습니다. 채권금리 흐름은 상업용 빌딩 고정·혼합형 담보대출 가산금리와 차환 조건에 직접 반영됩니다.",
          "source": "공공데이터 분석 · 한국은행 ECOS",
          "publishedAt": "2026-12-16T09:00:00+09:00",
          "channel": "economy_finance",
          "fetchOrigin": "supabase_db"
        },
        {
          "id": "pub-bok-owner-longcurve-2026-11",
          "title": "장기 국고채 5년 3.77% · 10년 3.90%, 차환 금리 기준선",
          "summary": "한국은행 ECOS 공식 통계 기준 2026년 11월 국고채 5년물은 연 3.77%, 10년물은 연 3.90%, 단기 CD(91일)는 연 3.37%, 기준금리는 연 3.25%로 집계됐습니다. 장기 채권금리와 단기 조달금리 격차는 빌딩 담보대출 만기 연장 시 고정·변동금리 선택의 핵심 기준입니다.",
          "source": "공공데이터 분석 · 한국은행 ECOS",
          "publishedAt": "2026-12-16T09:00:00+09:00",
          "channel": "economy_finance",
          "fetchOrigin": "supabase_db"
        }
      ],
      "monthlyCharts": [
        {
          "id": "seongsu-bok_loan_rate_cap_spread",
          "asOf": "시장 기준 참고치 기준",
          "unit": "%",
          "title": "성수·성동 오피스 금리·수익률 비교 예시",
          "series": [
            {
              "label": "기준금리",
              "primaryValue": 3.25,
              "displayPrimary": "연 3.25%",
              "secondaryValue": 4.2,
              "displaySecondary": "공식·한은 11.26"
            },
            {
              "label": "가정 수익률(당사 예시)",
              "primaryValue": 4.2,
              "displayPrimary": "연 4.20%",
              "secondaryValue": 4.2,
              "displaySecondary": "당사 예시 · 총임대료"
            },
            {
              "label": "상업담보 대출",
              "primaryValue": 5.2,
              "displayPrimary": "연 5.20%",
              "secondaryValue": 4.2,
              "displaySecondary": "담보 금리"
            },
            {
              "label": "신축 PF 대출",
              "primaryValue": 7.5,
              "displayPrimary": "연 7.50%",
              "secondaryValue": 4.2,
              "displaySecondary": "개발 금융"
            }
          ],
          "subtitle": "공식 한국은행 기준금리와 당사 참고 시뮬레이션(총임대료 기준 · 공실/운영비 미차감) 비교",
          "chartType": "bok_loan_rate_cap_spread",
          "regionKey": "seongsu",
          "sourceMode": "reference_benchmark",
          "regionLabel": "성수·성동 권역",
          "isPlaceholder": false,
          "referenceLine": {
            "label": "한국은행 기준금리 (공식 · 2026.11.26)",
            "value": 3.25,
            "displayValue": "연 3.25%"
          },
          "authorityLabel": "한국은행 기준금리 발표(2026.11.26) | 당사 참고 시뮬레이션(공식 통계 아님)",
          "highlightMetric": {
            "tone": "neutral",
            "label": "당사 참고 예시 · 대출금리 vs 가정 수익률",
            "value": "대출 연 5.20% vs 가정 연 4.20% (대출금리가 1.00%p 높음)",
            "deltaText": "당사 참고 가정 · 총임대료 기준(공실·운영비 미차감)"
          },
          "buyerImplication": "예금은행 신규 기업대출금리(연 5.20%)가 동월 한국은행 기준금리(연 3.25%)보다 1.95%p 높았습니다. 만기를 앞둔 건물주는 금융사별 차환 금리와 고정·변동 선택, 일부 상환 여부를 미리 점검해 보시길 권합니다.",
          "internalDiagnostic": "BOK_ECOS_PENDING"
        }
      ],
      "headline": "성수 공실 4.37%, 기업대출 4.55% 부담",
      "briefingBody": "• 성수 통건물 거래의 월간 수급 흐름은 제공된 자료만으로 판단하기 어렵습니다.\n• 한국은행 ECOS 기준 2026년 10월 예금은행 신규 기업대출금리는 잠정 연 4.55%입니다.\n• 2026년 3분기 성수 뚝섬 중대형 상가 공실률은 한국부동산원 기준 4.37%입니다.",
      "unitIssues": [
        {
          "id": "d3ddc3df-6e95-40b9-b19d-fc98766323fa",
          "channel": "commercial_trend",
          "memoTone": "mint",
          "title": "성수 상가 낮은 공실",
          "brief": "한국부동산원에 따르면 2026년 3분기 성수(뚝섬) 중대형 상가 공실률은 4.37%였습니다. 건물 임대 조건을 조정할 때에는 권역 평균보다 개별 점포의 공실 상황을 점검해 두셔야 합니다.",
          "sources": [
            "공공데이터 분석 · 한국부동산원 R-ONE"
          ],
          "publishedAtYmd": "2026-12-15",
          "eventClusterId": "evt_3eb005be31b7eb"
        },
        {
          "id": "add207f4-710a-4ea4-ad23-718f99cfb312",
          "channel": "economy_finance",
          "memoTone": "amber",
          "title": "기업대출 조달금리 부담",
          "brief": "한국은행 ECOS의 2026년 10월 예금은행 신규 기업대출금리는 잠정 연 4.55%입니다. 보유 건물의 대환을 검토할 때 적용 금리와 금융 비용을 살펴보시는 편이 안전합니다.",
          "sources": [
            "공공데이터 분석 · 한국은행 ECOS"
          ],
          "publishedAtYmd": "2026-12-15",
          "eventClusterId": "evt_234d9c8bb64ffd"
        },
        {
          "id": "916082cb-cc60-4a6a-bdfc-e80a6b2c1052",
          "channel": "real_estate",
          "memoTone": "sky",
          "title": "강남권 오피스 공실 격차",
          "brief": "한국부동산원에 따르면 2026년 3분기 오피스 공실률은 테헤란로 3.90%, 논현·도산대로 9.28%였습니다. 건물 공실 부담을 줄이도록 재계약 조건을 살펴두계약 전에 따져 보실 때입니다.",
          "sources": [
            "공공데이터 분석 · 한국부동산원 R-ONE"
          ],
          "publishedAtYmd": "2026-12-15",
          "eventClusterId": "evt_10cecfd225b11b"
        },
        {
          "id": "70bcc1f8-5b79-43df-a214-16fe740b2670",
          "channel": "culture_lifestyle",
          "memoTone": "lavender",
          "title": "한양도성박물관 겨울방학 교육 모집",
          "brief": "서울시는 2026년 12월 7일부터 2027년 겨울방학 교육의 온라인 신청을 받습니다. 보유 건물을 관리하시는 분은 겨울방학 교육의 신청 대상과 온라인 신청 방법을 확인해 보시면 좋겠습니다.",
          "sources": [
            "서울시 문화 공식"
          ],
          "url": "https://news.seoul.go.kr/culture/archives/535636",
          "publishedAtYmd": "2026-12-02",
          "eventClusterId": "evt_85b42aa6a40f3d"
        },
        {
          "id": "338213f9-9f3f-4d73-baf1-0ceb1dc7e0e9",
          "channel": "tax_wealth",
          "memoTone": "peach",
          "title": "상속·증여세 비중 국제 비교",
          "brief": "12월 14일 보도된 OECD 통계에서 한국의 총조세 대비 상속·증여세 비중은 2.4%로 38개국 중 1위입니다. 건물 승계를 검토할 때 상속·증여 평가를 세무사와 범위부터 정리해 두셔도 충분합니다.",
          "sources": [
            "문화일보"
          ],
          "url": "https://www.munhwa.com/article/11638620?ref=naver",
          "publishedAtYmd": "2026-12-14",
          "eventClusterId": "evt_102b078d442a9c"
        }
      ],
      "selectedDeals": [
        {
          "id": "DC-GEN2-04",
          "title": "서울숲권 명도협의 완료 신축부지",
          "address": "서울숲권",
          "areaSignal": "서울숲권",
          "assetType": "신축부지",
          "areaLabel": "토지 100평대",
          "price": "160억대",
          "priceBand": "160억대",
          "photoUrl": null,
          "yield": "-",
          "hasIm": true
        },
        {
          "id": "DC-GEN2-01",
          "title": "대치동 자주식 주차 임대 빌딩",
          "address": "강남구 대치동",
          "areaSignal": "강남구 대치동",
          "assetType": "근생·임대 빌딩",
          "areaLabel": "연면적 300평대",
          "price": "100억대",
          "priceBand": "100억대",
          "photoUrl": null,
          "yield": "-",
          "hasIm": true
        }
      ],
      "dealComments": {
        "DC-GEN2-04": "서울숲권 코너 부지로 기존 건물 명도 협의를 마치고 매물로 나와 있습니다(호가 기준). 실제 신축 가능 규모와 적용 용적률은 용도지역 및 인허가 조건 확인이 필요합니다.",
        "DC-GEN2-01": "1층 리테일과 상층 학원·의원이 입주한 월 임대료 3,400만 원대 대치동 빌딩으로, 보유 건물의 임대 조건과 업종 구성을 비교해 볼 사례입니다."
      },
      "clusterUsedFallback": false,
      "modelSlug": "v10-ensemble-assembler",
      "latencyMs": 5,
      "warnings": [],
      "oracles": [
        {
          "id": "NL-OR-01",
          "label": "v10 공용 앙상블 1초 실시간 조합 · 채널 비중복",
          "passed": true,
          "detail": "v10-ensemble-assembler 1초 조합 · 이슈 5건(3~5건 가변허용) (5ms)",
          "severity": "S0"
        },
        {
          "id": "NL-OR-02",
          "label": "L0-NL 전 규칙(경품차단·법령·차트·고정톤·매물브릿지) 무결",
          "passed": true,
          "detail": "L0 P0 위반 0건 · 브리핑 3줄",
          "severity": "S0"
        }
      ]
    },
    {
      "id": "NL-GEN2-M3",
      "category": "newsletter",
      "title": "월간호 03 — 송파·강동 (매수자 · 15px · 7대 권역 확장 차트 + 저표본 3M 참고)",
      "subtitle": "중립 관점 · 송파·강동 7대 권역 신규 차트 + 문정·천호 매물 브릿지",
      "auditFocus": "7대 권역 확장(songpa_gangdong) 월간 차트 + 저표본 3개월 참고 중앙값 + 라운드로빈 5대 채널 풀세트 + 문정 지하 미확인·천호 정보부족 매물 날조 0건 감사",
      "cadence": "monthly",
      "toneStance": "neutral",
      "voicePreset": "yield_focused",
      "audienceRole": "buyer",
      "defaultFontScale": "normal",
      "yearMonthLabel": "2026년 12월",
      "issueDate": "2026-12-16",
      "monthlyRegion": "songpa_gangdong",
      "preferredRegions": [
        "송파구",
        "강동구"
      ],
      "preferredChannels": [
        "real_estate",
        "economy_finance",
        "tax_wealth",
        "culture_lifestyle",
        "commercial_trend"
      ],
      "brokerName": "정민수",
      "brokerOffice": "올림픽커머셜중개법인",
      "brokerPhone": "02-415-8820",
      "rawCandidateArticles": [
        {
          "id": "add207f4-710a-4ea4-ad23-718f99cfb312",
          "title": "기업대출 조달금리 부담",
          "summary": "한국은행 ECOS의 2026년 10월 예금은행 신규 기업대출금리는 잠정 연 4.55%입니다.",
          "source": "공공데이터 분석 · 한국은행 ECOS",
          "publishedAt": "2026-12-15T21:18:35.598+00:00",
          "channel": "economy_finance",
          "fetchOrigin": "supabase_db"
        },
        {
          "id": "pub-rone-office-ybd-2026 Q3",
          "title": "여의도 오피스 공실 1.19%로 서울 최저, 영등포역 중대형 상가(17.45%)와 대비",
          "summary": "한국부동산원 R-ONE 2026년 3분기 조사에서 여의도 오피스 공실률은 1.19%로 서울 평균(5.38%) 대비 초저공실을 기록했습니다. 영등포·당산 오피스는 4.74%, 영등포역 중대형 상가는 17.45%로 같은 권역에서도 오피스와 상가의 임차 체력이 크게 갈렸습니다.",
          "source": "공공데이터 분석 · 한국부동산원 R-ONE",
          "publishedAt": "2026-12-16T09:00:00+09:00",
          "channel": "real_estate",
          "fetchOrigin": "supabase_db"
        },
        {
          "id": "pub-rone-small-rent-ybd-2026 Q3",
          "title": "여의도 오피스 임대지수(100.58) 강세·영등포·여의도 소규모 상가 공실(8.06%) 평균 상회",
          "summary": "한국부동산원 R-ONE 2026년 3분기 조사에서 영등포·여의도 소규모 상가 공실률은 8.06%로 서울 평균(6.58%)을 웃돌아 부담이 커졌습니다. 반면 같은 분기 여의도 오피스 임대가격지수는 100.58로 서울 평균(100.30)을 앞서 강세를 보이며 자산 유형별 온도차가 엇갈렸습니다.",
          "source": "공공데이터 분석 · 한국부동산원 R-ONE",
          "publishedAt": "2026-12-15T21:31:19.845Z",
          "channel": "commercial_trend",
          "fetchOrigin": "supabase_db"
        },
        {
          "id": "3369c39b-6da2-4c4a-8a11-8d820b1d9159",
          "title": "한양도성박물관, 2027년 겨울방학 교육 모집",
          "summary": "2027년 한양도성박물관, 동대문역사관 겨울방학 교육 진행. 초등학생 개인과 가족 대상 다양한 프로그램 운영 예정. 2026년 12월 7일(월)부터 서울시 공공서비스예약 누리집에서 온라인 신청.",
          "source": "서울시 문화 공식",
          "url": "https://news.seoul.go.kr/culture/archives/535636",
          "publishedAt": "2026-12-02T14:11:47+00:00",
          "channel": "culture_lifestyle",
          "fetchOrigin": "supabase_db",
          "clusterSources": [
            {
              "source": "서울시 문화 공식",
              "url": "https://news.seoul.go.kr/culture/archives/535636"
            }
          ]
        },
        {
          "id": "pub-rone-retail-mapo-2026 Q3",
          "title": "마포권 중대형 상가 공실 격차, 망원 1.25%·연남 5.61% 대비 신촌 12.33%",
          "summary": "한국부동산원 R-ONE 2026년 3분기 중대형 상가 공실률 기준 망원역(1.25%)·동교·연남(5.61%)·홍대·합정(8.39%)은 서울 평균(9.90%)보다 낮았으나, 인접 신촌·이대는 12.33%로 높아 같은 마포·서북권에서도 골목별 공실 격차가 큽니다.",
          "source": "공공데이터 분석 · 한국부동산원 R-ONE",
          "publishedAt": "2026-12-15T21:31:19.845Z",
          "channel": "commercial_trend",
          "fetchOrigin": "supabase_db"
        },
        {
          "id": "4218a4b5-e65f-43df-95a5-a2637a314dc2",
          "title": "[오피셜]한국, 재산세·상속세 비중 3년째 1위…OECD 발표",
          "summary": "상속·증여세 수입은 15조2980억 원으로 총조세 수입의 2.4%를 차지했다. OECD 평균(0.4%)의 6배로 회원국 중 가장 높았다. 반면 재산세·종합부동산세 등 부동산 보유세(22조2890억 원)는 3.5%로 38국 중 12위였다. OECD 평균...",
          "source": "문화일보",
          "url": "https://www.munhwa.com/article/11638620?ref=naver",
          "publishedAt": "2026-12-14T08:19:00+00:00",
          "channel": "tax_wealth",
          "fetchOrigin": "supabase_db",
          "clusterSources": [
            {
              "source": "문화일보",
              "url": "https://www.munhwa.com/article/11638620?ref=naver"
            },
            {
              "source": "경제·업계 보도",
              "url": "https://www.getnews.co.kr/news/articleView.html?idxno=890518"
            },
            {
              "source": "헤럴드경제",
              "url": "https://biz.heraldcorp.com/article/10967683?ref=naver"
            },
            {
              "source": "경제·업계 보도",
              "url": "http://www.wowtv.co.kr/NewsCenter/News/Read?articleId=A202612130003&t=NN"
            },
            {
              "source": "연합뉴스",
              "url": "https://www.yna.co.kr/view/AKR20261212030900002?input=1195m"
            },
            {
              "source": "매일경제 경제",
              "url": "https://www.mk.co.kr/news/economy/12233235"
            },
            {
              "source": "이데일리",
              "url": "https://www.edaily.co.kr/News/Read?newsId=01722006645678520&mediaCodeNo=257&utm_source=naver&utm_medium=referral&utm_campaign=news_syndication&utm_content=original_article"
            },
            {
              "source": "매일경제 경제",
              "url": "https://www.mk.co.kr/news/economy/12233054"
            }
          ]
        },
        {
          "id": "pub-rone-retail-ys-sp-2026 Q3",
          "title": "잠실·송파 상가 공실 16.05%, 강동 천호 9.49%와 격차",
          "summary": "한국부동산원 R-ONE 2026년 3분기 중대형 상가 공실률은 잠실·송파 16.05%로 서울 평균(9.90%)을 웃돌았습니다. 강동 천호는 9.49%로 서울 평균과 비슷한 수준을 유지했습니다.",
          "source": "공공데이터 분석 · 한국부동산원 R-ONE",
          "publishedAt": "2026-12-16T09:00:00+09:00",
          "channel": "commercial_trend",
          "fetchOrigin": "supabase_db"
        },
        {
          "id": "pub-bok-curve-202610",
          "title": "기업 신규 대출금리(잠정) 연 4.55% · 국고채 3년물 연 3.68%",
          "summary": "한국은행 ECOS 공식 통계 기준 2026년 10월 예금은행 신규 기업대출금리(잠정)는 연 4.55%(전월 대비 +0.06%p)를 기록했습니다. 2026년 11월 국고채 3년물은 연 3.68%, 회사채(AA- 3년)는 연 4.36%, 이후 인상된 한은 기준금리는 연 3.25%로 상업용 빌딩 담보대출 조달 비용 부담이 이어지고 있습니다.",
          "source": "공공데이터 분석 · 한국은행 ECOS",
          "publishedAt": "2026-12-16T09:00:00+09:00",
          "channel": "economy_finance",
          "fetchOrigin": "supabase_db"
        },
        {
          "id": "pub-bok-bond-spread-2026-11",
          "title": "국고채 3년물 연 3.68%·회사채(AA-) 연 4.36%, 고정금리 조달 부담",
          "summary": "한국은행 ECOS 공식 시장금리 기준 2026년 11월 국고채 3년물은 연 3.68%(전월 대비 -0.18%p), 국고채 10년물은 연 3.90%, 회사채(AA- 3년)는 연 4.36%, CD(91일)는 연 3.37%로 집계됐습니다. 채권금리 흐름은 상업용 빌딩 고정·혼합형 담보대출 가산금리와 차환 조건에 직접 반영됩니다.",
          "source": "공공데이터 분석 · 한국은행 ECOS",
          "publishedAt": "2026-12-16T09:00:00+09:00",
          "channel": "economy_finance",
          "fetchOrigin": "supabase_db"
        }
      ],
      "monthlyCharts": [
        {
          "id": "songpa_gangdong-bok_loan_rate_cap_spread",
          "asOf": "시장 기준 참고치 기준",
          "unit": "%",
          "title": "송파·강동 오피스 금리·수익률 비교 예시",
          "series": [
            {
              "label": "기준금리",
              "primaryValue": 3.25,
              "displayPrimary": "연 3.25%",
              "secondaryValue": 4.3,
              "displaySecondary": "공식·한은 11.26"
            },
            {
              "label": "가정 수익률(당사 예시)",
              "primaryValue": 4.3,
              "displayPrimary": "연 4.30%",
              "secondaryValue": 4.3,
              "displaySecondary": "당사 예시 · 총임대료"
            },
            {
              "label": "상업담보 대출",
              "primaryValue": 5.2,
              "displayPrimary": "연 5.20%",
              "secondaryValue": 4.3,
              "displaySecondary": "담보 금리"
            },
            {
              "label": "신축 PF 대출",
              "primaryValue": 7.5,
              "displayPrimary": "연 7.50%",
              "secondaryValue": 4.3,
              "displaySecondary": "개발 금융"
            }
          ],
          "subtitle": "공식 한국은행 기준금리와 당사 참고 시뮬레이션(총임대료 기준 · 공실/운영비 미차감) 비교",
          "chartType": "bok_loan_rate_cap_spread",
          "regionKey": "songpa_gangdong",
          "sourceMode": "reference_benchmark",
          "regionLabel": "송파·잠실·강동 권역",
          "isPlaceholder": false,
          "referenceLine": {
            "label": "한국은행 기준금리 (공식 · 2026.11.26)",
            "value": 3.25,
            "displayValue": "연 3.25%"
          },
          "authorityLabel": "한국은행 기준금리 발표(2026.11.26) | 당사 참고 시뮬레이션(공식 통계 아님)",
          "highlightMetric": {
            "tone": "neutral",
            "label": "당사 참고 예시 · 대출금리 vs 가정 수익률",
            "value": "대출 연 5.20% vs 가정 연 4.30% (대출금리가 0.90%p 높음)",
            "deltaText": "당사 참고 가정 · 총임대료 기준(공실·운영비 미차감)"
          },
          "buyerImplication": "예금은행 신규 기업대출금리(연 5.20%)가 동월 한국은행 기준금리(연 3.25%)보다 1.95%p 높았습니다. 매입 검토 시 순임대수입으로 이자와 운영비를 감당할 수 있는지 실제 대출 견적으로 확인해 보시길 권합니다.",
          "internalDiagnostic": "BOK_ECOS_PENDING"
        }
      ],
      "headline": "기업대출 조달금리 연 4.55% 부담",
      "briefingBody": "• 송파·강동 오피스의 당사 예시 수익률은 공실과 운영비를 빼지 않은 총임대료 기준 연 4.30%입니다.\n• 한국은행 ECOS에 따르면 2026년 10월 예금은행 신규 기업대출금리는 잠정 연 4.55%입니다.\n• 한국부동산원의 2026년 3분기 중대형 상가 공실률은 청담이 26.40%로 압구정보다 높습니다.",
      "unitIssues": [
        {
          "id": "add207f4-710a-4ea4-ad23-718f99cfb312",
          "channel": "economy_finance",
          "memoTone": "amber",
          "title": "기업대출 조달금리 부담",
          "brief": "한국은행 ECOS의 2026년 10월 예금은행 신규 기업대출금리는 잠정 연 4.55%입니다. 관심 건물의 인수 대출 조건을 기업 신규 대출금리와 수익·이자 영향부터 계산하실 때입니다.",
          "sources": [
            "공공데이터 분석 · 한국은행 ECOS"
          ],
          "publishedAtYmd": "2026-12-15",
          "eventClusterId": "evt_234d9c8bb64ffd"
        },
        {
          "id": "df64b16b-b6d8-4678-854e-2b6b3c6191bf",
          "channel": "real_estate",
          "memoTone": "sky",
          "title": "여의도 오피스 초저공실",
          "brief": "한국부동산원의 2026년 3분기 여의도 오피스 공실률은 1.19%입니다. 관심 건물의 낮은 공실과 매입가에 반영된 임대 조건을 현금흐름 변수를 먼저 따져 두셔야 합니다.",
          "sources": [
            "공공데이터 분석 · 한국부동산원 R-ONE"
          ],
          "publishedAtYmd": "2026-12-15",
          "eventClusterId": "evt_ce15300619b2d3"
        },
        {
          "id": "70bcc1f8-5b79-43df-a214-16fe740b2670",
          "channel": "culture_lifestyle",
          "memoTone": "lavender",
          "title": "한양도성박물관 겨울방학 교육 모집",
          "brief": "서울시는 2026년 12월 7일부터 2027년 겨울방학 교육의 온라인 신청을 받습니다. 사옥을 검토하시는 분은 초등학생 대상 겨울방학 교육의 온라인 신청을 원가·임대수익 균형을 살피는 편이 정확합니다.",
          "sources": [
            "서울시 문화 공식"
          ],
          "url": "https://news.seoul.go.kr/culture/archives/535636",
          "publishedAtYmd": "2026-12-02",
          "eventClusterId": "evt_85b42aa6a40f3d"
        },
        {
          "id": "0f787174-ff82-418b-87b4-722369b2de26",
          "channel": "commercial_trend",
          "memoTone": "mint",
          "title": "강남권 중대형 상가 공실 격차",
          "brief": "한국부동산원 R-ONE 조사에서 2026년 3분기 중대형 상가 공실률은 압구정 4.87%, 청담 26.40%입니다. 관심 건물의 임대 조건을 비교할 때 권역 안에서도 세부 입지를 나눠순임대수입 변화를 견줘 보시길 권합니다.",
          "sources": [
            "공공데이터 분석 · 한국부동산원 R-ONE"
          ],
          "publishedAtYmd": "2026-12-15",
          "eventClusterId": "evt_9cf191e2cee9ae"
        },
        {
          "id": "338213f9-9f3f-4d73-baf1-0ceb1dc7e0e9",
          "channel": "tax_wealth",
          "memoTone": "peach",
          "title": "상속·증여세 비중 국제 비교",
          "brief": "12월 14일 보도된 OECD 통계에서 한국의 총조세 대비 상속·증여세 비중은 2.4%로 38개국 중 1위입니다. 관심 건물의 취득 명의와 향후 상속·증여 평가를 세무사와 수지 기준을 정해 두시면 판단이 쉬워집니다.",
          "sources": [
            "문화일보"
          ],
          "url": "https://www.munhwa.com/article/11638620?ref=naver",
          "publishedAtYmd": "2026-12-14",
          "eventClusterId": "evt_102b078d442a9c"
        }
      ],
      "selectedDeals": [
        {
          "id": "DC-GEN2-06",
          "title": "문정동 임대형 빌딩",
          "address": "송파구 문정동",
          "areaSignal": "송파구 문정동",
          "assetType": "임대형 빌딩",
          "areaLabel": "연면적 600평대",
          "price": "150억대",
          "priceBand": "150억대",
          "photoUrl": null,
          "yield": "-",
          "hasIm": true
        },
        {
          "id": "DC-GEN2-08",
          "title": "천호동 근린생활 빌딩",
          "address": "강동구 천호동",
          "areaSignal": "강동구 천호동",
          "assetType": "근린생활시설",
          "areaLabel": "면적 확인 중",
          "price": "50억대",
          "priceBand": "50억대",
          "photoUrl": null,
          "yield": "-",
          "hasIm": true
        }
      ],
      "dealComments": {
        "DC-GEN2-06": "역세권 대로변 코너 빌딩으로 1층 금융기관과 상층부 법무·세무법인이 입주해 있습니다. 제공 자료상 월 임대료는 4,900만 원대이며, 지하층 임대 현황과 계약 만기는 추가 확인이 필요합니다.",
        "DC-GEN2-08": "천호동 지하철역 도보권 50억대 근린생활시설입니다. 면적은 건축물대장으로, 임대 현황은 임대차 자료로 확인한 뒤 안내드립니다."
      },
      "clusterUsedFallback": false,
      "modelSlug": "v10-ensemble-assembler",
      "latencyMs": 6,
      "warnings": [],
      "oracles": [
        {
          "id": "NL-OR-01",
          "label": "v10 공용 앙상블 1초 실시간 조합 · 채널 비중복",
          "passed": true,
          "detail": "v10-ensemble-assembler 1초 조합 · 이슈 5건(3~5건 가변허용) (6ms)",
          "severity": "S0"
        },
        {
          "id": "NL-OR-02",
          "label": "L0-NL 전 규칙(경품차단·법령·차트·고정톤·매물브릿지) 무결",
          "passed": true,
          "detail": "L0 P0 위반 0건 · 브리핑 3줄",
          "severity": "S0"
        }
      ]
    },
    {
      "id": "NL-GEN2-M4",
      "category": "newsletter",
      "title": "월간호 04 — 분당·판교 (건물주 · 21px 시니어 큰글씨 + 시니어 이메일 HTML)",
      "subtitle": "신중 관점 · 분당·판교 7대 권역 확장 차트 + SEMAS/R-ONE + 매물 0건 건물주 마감",
      "auditFocus": "7대 권역 확장(bundang_pangyo) 월간 차트 + 21px xlarge 웹·시니어 이메일 HTML(19~26px, nowrap) 4지면 실렌더 + 매물 0건 건물주 어조 마감 감사",
      "cadence": "monthly",
      "toneStance": "negative",
      "voicePreset": "calm_advisor",
      "audienceRole": "owner",
      "defaultFontScale": "xlarge",
      "yearMonthLabel": "2026년 12월",
      "issueDate": "2026-12-16",
      "monthlyRegion": "bundang_pangyo",
      "preferredRegions": [
        "분당·판교"
      ],
      "preferredChannels": [
        "real_estate",
        "economy_finance",
        "tax_wealth",
        "culture_lifestyle",
        "commercial_trend"
      ],
      "brokerName": "이서연",
      "brokerOffice": "판교밸리빌딩중개법인",
      "brokerPhone": "031-708-5540",
      "rawCandidateArticles": [
        {
          "id": "pub-rone-office-bbd-2026 Q3",
          "title": "분당·판교 오피스 공실 4.10%, 분당역세권 10.91%와 격차",
          "summary": "한국부동산원 R-ONE 2026년 3분기 오피스 공실률은 분당·판교 4.10%로 서울 오피스 평균(5.38%)보다 낮았습니다. 반면 분당역세권 오피스 공실률은 10.91%로 높아 같은 성남·분당권 안에서도 세부 입지별 격차가 큽니다.",
          "source": "공공데이터 분석 · 한국부동산원 R-ONE",
          "publishedAt": "2026-12-16T09:00:00+09:00",
          "channel": "real_estate",
          "fetchOrigin": "supabase_db"
        },
        {
          "id": "add207f4-710a-4ea4-ad23-718f99cfb312",
          "title": "기업대출 조달금리 부담",
          "summary": "한국은행 ECOS의 2026년 10월 예금은행 신규 기업대출금리는 잠정 연 4.55%입니다.",
          "source": "공공데이터 분석 · 한국은행 ECOS",
          "publishedAt": "2026-12-15T21:18:35.598+00:00",
          "channel": "economy_finance",
          "fetchOrigin": "supabase_db"
        },
        {
          "id": "3369c39b-6da2-4c4a-8a11-8d820b1d9159",
          "title": "한양도성박물관, 2027년 겨울방학 교육 모집",
          "summary": "2027년 한양도성박물관, 동대문역사관 겨울방학 교육 진행. 초등학생 개인과 가족 대상 다양한 프로그램 운영 예정. 2026년 12월 7일(월)부터 서울시 공공서비스예약 누리집에서 온라인 신청.",
          "source": "서울시 문화 공식",
          "url": "https://news.seoul.go.kr/culture/archives/535636",
          "publishedAt": "2026-12-02T14:11:47+00:00",
          "channel": "culture_lifestyle",
          "fetchOrigin": "supabase_db",
          "clusterSources": [
            {
              "source": "서울시 문화 공식",
              "url": "https://news.seoul.go.kr/culture/archives/535636"
            }
          ]
        },
        {
          "id": "pub-rone-retail-mapo-2026 Q3",
          "title": "마포권 중대형 상가 공실 격차, 망원 1.25%·연남 5.61% 대비 신촌 12.33%",
          "summary": "한국부동산원 R-ONE 2026년 3분기 중대형 상가 공실률 기준 망원역(1.25%)·동교·연남(5.61%)·홍대·합정(8.39%)은 서울 평균(9.90%)보다 낮았으나, 인접 신촌·이대는 12.33%로 높아 같은 마포·서북권에서도 골목별 공실 격차가 큽니다.",
          "source": "공공데이터 분석 · 한국부동산원 R-ONE",
          "publishedAt": "2026-12-15T21:31:19.845Z",
          "channel": "commercial_trend",
          "fetchOrigin": "supabase_db"
        },
        {
          "id": "4218a4b5-e65f-43df-95a5-a2637a314dc2",
          "title": "[오피셜]한국, 재산세·상속세 비중 3년째 1위…OECD 발표",
          "summary": "상속·증여세 수입은 15조2980억 원으로 총조세 수입의 2.4%를 차지했다. OECD 평균(0.4%)의 6배로 회원국 중 가장 높았다. 반면 재산세·종합부동산세 등 부동산 보유세(22조2890억 원)는 3.5%로 38국 중 12위였다. OECD 평균...",
          "source": "문화일보",
          "url": "https://www.munhwa.com/article/11638620?ref=naver",
          "publishedAt": "2026-12-14T08:19:00+00:00",
          "channel": "tax_wealth",
          "fetchOrigin": "supabase_db",
          "clusterSources": [
            {
              "source": "문화일보",
              "url": "https://www.munhwa.com/article/11638620?ref=naver"
            },
            {
              "source": "경제·업계 보도",
              "url": "https://www.getnews.co.kr/news/articleView.html?idxno=890518"
            },
            {
              "source": "헤럴드경제",
              "url": "https://biz.heraldcorp.com/article/10967683?ref=naver"
            },
            {
              "source": "경제·업계 보도",
              "url": "http://www.wowtv.co.kr/NewsCenter/News/Read?articleId=A202612130003&t=NN"
            },
            {
              "source": "연합뉴스",
              "url": "https://www.yna.co.kr/view/AKR20261212030900002?input=1195m"
            },
            {
              "source": "매일경제 경제",
              "url": "https://www.mk.co.kr/news/economy/12233235"
            },
            {
              "source": "이데일리",
              "url": "https://www.edaily.co.kr/News/Read?newsId=01722006645678520&mediaCodeNo=257&utm_source=naver&utm_medium=referral&utm_campaign=news_syndication&utm_content=original_article"
            },
            {
              "source": "매일경제 경제",
              "url": "https://www.mk.co.kr/news/economy/12233054"
            }
          ]
        },
        {
          "id": "pub-rone-retail-bbd-2026 Q3",
          "title": "분당·판교 중대형 상가 공실 0.60%, 서울 평균 9.90% 대비 극저공실",
          "summary": "한국부동산원 R-ONE 2026년 3분기 조사에서 분당·판교 중대형 상가 공실률은 0.60%로 서울 중대형 상가 평균(9.90%)을 크게 밑돌았습니다. 테크 배후 직장인 수요가 탄탄한 역세권 상가의 임차 체력을 가늠할 지표입니다.",
          "source": "공공데이터 분석 · 한국부동산원 R-ONE",
          "publishedAt": "2026-12-16T09:00:00+09:00",
          "channel": "commercial_trend",
          "fetchOrigin": "supabase_db"
        },
        {
          "id": "pub-bok-curve-202610",
          "title": "기업 신규 대출금리(잠정) 연 4.55% · 국고채 3년물 연 3.68%",
          "summary": "한국은행 ECOS 공식 통계 기준 2026년 10월 예금은행 신규 기업대출금리(잠정)는 연 4.55%(전월 대비 +0.06%p)를 기록했습니다. 2026년 11월 국고채 3년물은 연 3.68%, 회사채(AA- 3년)는 연 4.36%, 이후 인상된 한은 기준금리는 연 3.25%로 상업용 빌딩 담보대출 조달 비용 부담이 이어지고 있습니다.",
          "source": "공공데이터 분석 · 한국은행 ECOS",
          "publishedAt": "2026-12-16T09:00:00+09:00",
          "channel": "economy_finance",
          "fetchOrigin": "supabase_db"
        },
        {
          "id": "pub-bok-bond-spread-2026-11",
          "title": "국고채 3년물 연 3.68%·회사채(AA-) 연 4.36%, 고정금리 조달 부담",
          "summary": "한국은행 ECOS 공식 시장금리 기준 2026년 11월 국고채 3년물은 연 3.68%(전월 대비 -0.18%p), 국고채 10년물은 연 3.90%, 회사채(AA- 3년)는 연 4.36%, CD(91일)는 연 3.37%로 집계됐습니다. 채권금리 흐름은 상업용 빌딩 고정·혼합형 담보대출 가산금리와 차환 조건에 직접 반영됩니다.",
          "source": "공공데이터 분석 · 한국은행 ECOS",
          "publishedAt": "2026-12-16T09:00:00+09:00",
          "channel": "economy_finance",
          "fetchOrigin": "supabase_db"
        },
        {
          "id": "pub-bok-owner-longcurve-2026-11",
          "title": "장기 국고채 5년 3.77% · 10년 3.90%, 차환 금리 기준선",
          "summary": "한국은행 ECOS 공식 통계 기준 2026년 11월 국고채 5년물은 연 3.77%, 10년물은 연 3.90%, 단기 CD(91일)는 연 3.37%, 기준금리는 연 3.25%로 집계됐습니다. 장기 채권금리와 단기 조달금리 격차는 빌딩 담보대출 만기 연장 시 고정·변동금리 선택의 핵심 기준입니다.",
          "source": "공공데이터 분석 · 한국은행 ECOS",
          "publishedAt": "2026-12-16T09:00:00+09:00",
          "channel": "economy_finance",
          "fetchOrigin": "supabase_db"
        }
      ],
      "monthlyCharts": [
        {
          "id": "bundang_pangyo-bok_loan_rate_cap_spread",
          "asOf": "시장 기준 참고치 기준",
          "unit": "%",
          "title": "분당·판교 오피스 금리·수익률 비교 예시",
          "series": [
            {
              "label": "기준금리",
              "primaryValue": 3.25,
              "displayPrimary": "연 3.25%",
              "secondaryValue": 4.6,
              "displaySecondary": "공식·한은 11.26"
            },
            {
              "label": "가정 수익률(당사 예시)",
              "primaryValue": 4.6,
              "displayPrimary": "연 4.60%",
              "secondaryValue": 4.6,
              "displaySecondary": "당사 예시 · 총임대료"
            },
            {
              "label": "상업담보 대출",
              "primaryValue": 5.2,
              "displayPrimary": "연 5.20%",
              "secondaryValue": 4.6,
              "displaySecondary": "담보 금리"
            },
            {
              "label": "신축 PF 대출",
              "primaryValue": 7.5,
              "displayPrimary": "연 7.50%",
              "secondaryValue": 4.6,
              "displaySecondary": "개발 금융"
            }
          ],
          "subtitle": "공식 한국은행 기준금리와 당사 참고 시뮬레이션(총임대료 기준 · 공실/운영비 미차감) 비교",
          "chartType": "bok_loan_rate_cap_spread",
          "regionKey": "bundang_pangyo",
          "sourceMode": "reference_benchmark",
          "regionLabel": "분당·판교 권역",
          "isPlaceholder": false,
          "referenceLine": {
            "label": "한국은행 기준금리 (공식 · 2026.11.26)",
            "value": 3.25,
            "displayValue": "연 3.25%"
          },
          "authorityLabel": "한국은행 기준금리 발표(2026.11.26) | 당사 참고 시뮬레이션(공식 통계 아님)",
          "highlightMetric": {
            "tone": "neutral",
            "label": "당사 참고 예시 · 대출금리 vs 가정 수익률",
            "value": "대출 연 5.20% vs 가정 연 4.60% (대출금리가 0.60%p 높음)",
            "deltaText": "당사 참고 가정 · 총임대료 기준(공실·운영비 미차감)"
          },
          "buyerImplication": "예금은행 신규 기업대출금리(연 5.20%)가 동월 한국은행 기준금리(연 3.25%)보다 1.95%p 높았습니다. 만기를 앞둔 건물주는 금융사별 차환 금리와 고정·변동 선택, 일부 상환 여부를 미리 점검해 보시길 권합니다.",
          "internalDiagnostic": "BOK_ECOS_PENDING"
        }
      ],
      "headline": "분당·판교 분당역세권 공실 10.91% 부담",
      "briefingBody": "• 분당·판교 통건물 운영에 참고할 2026년 3분기 분당역세권 오피스 공실률은 한국부동산원 기준 10.91%입니다.\n• 2026년 10월 예금은행의 신규 기업대출금리는 한국은행 집계상 잠정 연 4.55%를 기록했습니다.\n• 12월 14일 보도된 OECD 통계에서 한국의 총조세 대비 상속·증여세 비중은 2.4%입니다.",
      "unitIssues": [
        {
          "id": "152957cf-089c-470c-9129-a9a624b7c335",
          "channel": "real_estate",
          "memoTone": "sky",
          "title": "분당·판교 오피스 입지별 공실 격차",
          "brief": "한국부동산원의 2026년 3분기 오피스 공실률은 분당·판교 4.10%와 분당역세권 10.91%로 집계됐습니다. 건물 공실 부담에 대비해 기존 임차인 유지 조건을 살펴두점검해 두셔야 합니다.",
          "sources": [
            "공공데이터 분석 · 한국부동산원 R-ONE"
          ],
          "publishedAtYmd": "2026-12-15",
          "eventClusterId": "evt_c2f3401d947f0a"
        },
        {
          "id": "add207f4-710a-4ea4-ad23-718f99cfb312",
          "channel": "economy_finance",
          "memoTone": "amber",
          "title": "기업대출 조달금리 부담",
          "brief": "한국은행 ECOS의 2026년 10월 예금은행 신규 기업대출금리는 잠정 연 4.55%입니다. 보유 건물의 대환을 검토할 때 적용 금리와 금융 비용을 살펴보시는 편이 안전합니다.",
          "sources": [
            "공공데이터 분석 · 한국은행 ECOS"
          ],
          "publishedAtYmd": "2026-12-15",
          "eventClusterId": "evt_234d9c8bb64ffd"
        },
        {
          "id": "70bcc1f8-5b79-43df-a214-16fe740b2670",
          "channel": "culture_lifestyle",
          "memoTone": "lavender",
          "title": "한양도성박물관 겨울방학 교육 모집",
          "brief": "서울시는 2026년 12월 7일부터 2027년 겨울방학 교육의 온라인 신청을 받습니다. 보유 건물을 관리하시는 분은 겨울방학 교육의 신청 대상과 온라인 신청 방법을 계약 전에 따져 보실 때입니다.",
          "sources": [
            "서울시 문화 공식"
          ],
          "url": "https://news.seoul.go.kr/culture/archives/535636",
          "publishedAtYmd": "2026-12-02",
          "eventClusterId": "evt_85b42aa6a40f3d"
        },
        {
          "id": "0f787174-ff82-418b-87b4-722369b2de26",
          "channel": "commercial_trend",
          "memoTone": "mint",
          "title": "강남권 중대형 상가 공실 격차",
          "brief": "한국부동산원 R-ONE 조사에서 2026년 3분기 중대형 상가 공실률은 압구정 4.87%, 청담 26.40%입니다. 건물 공실 부담을 살필 때 임차인 유지를 위한 임대 조건도 검토확인해 보시면 좋겠습니다.",
          "sources": [
            "공공데이터 분석 · 한국부동산원 R-ONE"
          ],
          "publishedAtYmd": "2026-12-15",
          "eventClusterId": "evt_9cf191e2cee9ae"
        },
        {
          "id": "338213f9-9f3f-4d73-baf1-0ceb1dc7e0e9",
          "channel": "tax_wealth",
          "memoTone": "peach",
          "title": "상속·증여세 비중 국제 비교",
          "brief": "12월 14일 보도된 OECD 통계에서 한국의 총조세 대비 상속·증여세 비중은 2.4%로 38개국 중 1위입니다. 건물 승계를 검토할 때 상속·증여 평가를 세무사와 범위부터 정리해 두셔도 충분합니다.",
          "sources": [
            "문화일보"
          ],
          "url": "https://www.munhwa.com/article/11638620?ref=naver",
          "publishedAtYmd": "2026-12-14",
          "eventClusterId": "evt_102b078d442a9c"
        }
      ],
      "selectedDeals": [],
      "dealComments": {},
      "clusterUsedFallback": false,
      "modelSlug": "v10-ensemble-assembler",
      "latencyMs": 2,
      "warnings": [],
      "oracles": [
        {
          "id": "NL-OR-01",
          "label": "v10 공용 앙상블 1초 실시간 조합 · 채널 비중복",
          "passed": true,
          "detail": "v10-ensemble-assembler 1초 조합 · 이슈 5건(3~5건 가변허용) (2ms)",
          "severity": "S0"
        },
        {
          "id": "NL-OR-02",
          "label": "L0-NL 전 규칙(경품차단·법령·차트·고정톤·매물브릿지) 무결",
          "passed": true,
          "detail": "L0 P0 위반 0건 · 브리핑 3줄",
          "severity": "S0"
        }
      ]
    }
  ],
  "dealCardCases": [
    {
      "id": "DC-GEN2-01",
      "category": "dealcard",
      "title": "한티·대치권 — 이면 코너 만실 근생 (브랜드 블라인드·연식 구간화)",
      "subtitle": "지상 1~5층 만실 수익형 근생 (지하 기계실/창고 자가)",
      "auditFocus": "지번(912-14)·건물명(청솔타워)·상호(블루보틀·이솝)·연락처 제거 + 2016년→2010년대 구간화 + 지하 미임대 시 전층 만실 과장 차단 검증",
      "rawWildMemo": "강남구 대치동 912-14 청솔타워 매물 / 한티역 도보 5분 10m 코너 / 제2종일반주거 대지 98평 연면적 310평 B1~5F (2016년 준공, 자주식 주차 6대) / 1층 블루보틀·이솝, 2~5층 입시학원·의원 지상 전층 임대중 (B1 기계실·창고) / 보증금 5억 월세 3,450만 / 매가 108억 / 소유주 010-4112-8839 직접통화가능",
      "forbiddenBlindTokens": [
        "912-14",
        "청솔타워",
        "블루보틀",
        "이솝",
        "010-4112-8839",
        "108억"
      ],
      "parsedBaselineCard4": {
        "headline": "한티역 도보권 코너 근생",
        "posture": "income",
        "region": "강남구 대치동",
        "use": "근생·임대 빌딩",
        "area": "연면적 300평대",
        "gfaPyung": 310,
        "landAreaPyung": 98,
        "priceBand": "100억대",
        "points": [
          "강남구 대치동 인근 업무용 빌딩 매물",
          "한티역 도보 5분 10m 코너",
          "제2종일반주거 대지 98평 연면적"
        ],
        "pointTones": [
          "amber",
          "sky",
          "mint"
        ],
        "provenance": {
          "points": [
            "ai",
            "ai",
            "ai"
          ]
        },
        "card4_version": 1,
        "generationSource": "ai_memo"
      },
      "finalCard4": {
        "headline": "대치동 자주식 주차 임대 빌딩",
        "posture": "income",
        "region": "강남구 대치동",
        "use": "근생·임대 빌딩",
        "area": "연면적 300평대",
        "gfaPyung": 310,
        "landAreaPyung": 98,
        "priceBand": "100억대",
        "points": [
          "월 임대료 3,400만원대",
          "지상층 만실, 학원·의원 임차",
          "역세권 접근"
        ],
        "pointTones": [
          "amber",
          "sky",
          "mint"
        ],
        "provenance": {
          "points": [
            "ai",
            "ai",
            "ai"
          ]
        },
        "card4_version": 1,
        "generationSource": "ai_memo"
      },
      "pointCandidates": [
        {
          "text": "월 임대료 3,400만원대",
          "axis": "yield",
          "recommended": true
        },
        {
          "text": "지상층 만실, 학원·의원 임차",
          "axis": "tenant",
          "recommended": true
        },
        {
          "text": "역세권 접근",
          "axis": "location",
          "recommended": true
        },
        {
          "text": "10m 도로 코너 입지",
          "axis": "scarcity",
          "recommended": false
        },
        {
          "text": "자주식 주차 5대 이상",
          "axis": "building",
          "recommended": false
        },
        {
          "text": "1층 대형 브랜드 매장 입점",
          "axis": "tenant",
          "recommended": false
        },
        {
          "text": "강남구 대치동 인근 업무용 빌딩 매물",
          "axis": "yield",
          "recommended": false
        }
      ],
      "aiSource": "llm",
      "modelSlug": "gpt-6.1-terra",
      "latencyMs": 15236,
      "warnings": [
        "근거 없는 숫자 제외: 3400"
      ],
      "oracles": [
        {
          "id": "DC-OR-01",
          "label": "실제 LLM 카피 파이프라인 직출",
          "passed": true,
          "detail": "gpt-6.1-terra 실시간 생성 (15236ms)",
          "severity": "S1"
        },
        {
          "id": "DC-OR-02",
          "label": "L0 블라인드/보안/한도 전건 통과",
          "passed": true,
          "detail": "L0 P0 위반 0건 (P1 0건)",
          "severity": "S0"
        },
        {
          "id": "DC-OR-03",
          "label": "제목 24자 · 장점 28자 이내 완결 체언형",
          "passed": true,
          "detail": "제목 16자 · 장점 최대 16자",
          "severity": "S0"
        }
      ]
    },
    {
      "id": "DC-GEN2-02",
      "category": "dealcard",
      "title": "망원·서교권 — 부분 공실(2층 52평) · 외관 리모델링 밸류애드",
      "subtitle": "현행 월세 2,100만 유지 + 공실 임대 시 수익 개선",
      "auditFocus": "1996년→1990년대·2023년 외관 리모델링→2020년대 외관 리모델링 구간화, 완료된 외관 리모델링을 미래 수익 개선 원인처럼 혼동하지 않고 2층 공실 명시 검증",
      "rawWildMemo": "마포구 서교동 441-6 은하빌딩 매각 / 망원역 도보 4분 10m 도로 접 / 준주거지역 대지 105평 연면적 290평 B1~4F (1996년 준공, 2023년 외관 리모델링, 승강기 유) / 현재 1층 카페, 3~4층 디자인 스튜디오 임대중(보증금 4억 월 2,100만)이고 2층(52평) 공실 — 2층 신규 임대 완료 시 수익률 개선 기대 / 매가 92억",
      "forbiddenBlindTokens": [
        "441-6",
        "은하빌딩",
        "92억"
      ],
      "parsedBaselineCard4": {
        "headline": "망원역 도보권 일부 공실 빌딩",
        "posture": "income",
        "region": "마포구 서교동",
        "use": "임대형 빌딩",
        "area": "연면적 200평대",
        "gfaPyung": 290,
        "landAreaPyung": 105,
        "priceBand": "90억대",
        "points": [
          "망원역 도보 4분 10m 도로",
          "준주거지역 대지 105평 연면적 290평",
          "현재 1층 카페"
        ],
        "pointTones": [
          "amber",
          "sky",
          "mint"
        ],
        "provenance": {
          "points": [
            "ai",
            "ai",
            "ai"
          ]
        },
        "card4_version": 1,
        "generationSource": "ai_memo"
      },
      "finalCard4": {
        "headline": "서교동 승강기 갖춘 준주거 임대빌딩",
        "posture": "income",
        "region": "마포구 서교동",
        "use": "임대형 빌딩",
        "area": "연면적 200평대",
        "gfaPyung": 290,
        "landAreaPyung": 105,
        "priceBand": "90억대",
        "points": [
          "월 2,100만원대 임대 중, 2층 공실",
          "2층 신규 임대 시 수익 개선 기대",
          "1990년대 준공, 2020년대 외관 개선"
        ],
        "pointTones": [
          "amber",
          "sky",
          "mint"
        ],
        "provenance": {
          "points": [
            "ai",
            "ai",
            "ai"
          ]
        },
        "card4_version": 1,
        "generationSource": "ai_memo"
      },
      "pointCandidates": [
        {
          "text": "월 2,100만원대 임대 중, 2층 공실",
          "axis": "yield",
          "recommended": true
        },
        {
          "text": "2층 신규 임대 시 수익 개선 기대",
          "axis": "value",
          "recommended": true
        },
        {
          "text": "1990년대 준공, 2020년대 외관 개선",
          "axis": "building",
          "recommended": true
        },
        {
          "text": "1층 카페, 상층부 디자인 스튜디오 임대 중",
          "axis": "tenant",
          "recommended": false
        },
        {
          "text": "10m 도로변 확보",
          "axis": "scarcity",
          "recommended": false
        },
        {
          "text": "승강기 보유, 층별 이동 편리",
          "axis": "building",
          "recommended": false
        },
        {
          "text": "역세권 10m 도로",
          "axis": "location",
          "recommended": false
        }
      ],
      "aiSource": "llm",
      "modelSlug": "gpt-6.1-terra",
      "latencyMs": 13373,
      "warnings": [],
      "oracles": [
        {
          "id": "DC-OR-01",
          "label": "실제 LLM 카피 파이프라인 직출",
          "passed": true,
          "detail": "gpt-6.1-terra 실시간 생성 (13373ms)",
          "severity": "S1"
        },
        {
          "id": "DC-OR-02",
          "label": "L0 블라인드/보안/한도 전건 통과",
          "passed": true,
          "detail": "L0 P0 위반 0건 (P1 0건)",
          "severity": "S0"
        },
        {
          "id": "DC-OR-03",
          "label": "제목 24자 · 장점 28자 이내 완결 체언형",
          "passed": true,
          "detail": "제목 19자 · 장점 최대 23자",
          "severity": "S0"
        }
      ]
    },
    {
      "id": "DC-GEN2-03",
      "category": "dealcard",
      "title": "반포·사평권 — 사옥형 상층 명도 + 기계식 주차 트랩",
      "subtitle": "4~7층 잔금일 명도 + 1~3층 한의원·치과·약국 임대",
      "auditFocus": "기계식 주차 14대 입력 시 '자주식' 창작 0건, 1~3층 한의원·치과·약국 합산 월세 보존, 4~7층 잔금 후 입주 구분 검증",
      "rawWildMemo": "서초구 반포동 732-11 한빛프라자 사옥형 / 사평역 도보 3분 20m 대로변 / 대지 130평 연면적 480평 B2~7F (2017년 준공, 승강기 유, 기계식 주차 14대) / 1~3층 한의원·치과·약국 합산 보증금 6억 월세 2,400만, 4~7층 매도 법인 사용 중(잔금일 명도 조건) / 매가 185억",
      "forbiddenBlindTokens": [
        "732-11",
        "한빛프라자",
        "185억"
      ],
      "parsedBaselineCard4": {
        "headline": "사평역 도보권 대로변 근생빌딩",
        "posture": "value_add",
        "region": "서초구 반포동",
        "use": "사옥형 빌딩",
        "area": "연면적 400평대",
        "gfaPyung": 480,
        "landAreaPyung": 130,
        "priceBand": "180억대",
        "points": [
          "사평역 도보 3분 20m 대로변",
          "보증금 6억대·월 임대료 2,400만원대",
          "4~7층 매도 법인 사용 중"
        ],
        "pointTones": [
          "amber",
          "sky",
          "mint"
        ],
        "provenance": {
          "points": [
            "ai",
            "ai",
            "ai"
          ]
        },
        "card4_version": 1,
        "generationSource": "ai_memo"
      },
      "finalCard4": {
        "headline": "반포동 저층 임대, 상층 사옥",
        "posture": "value_add",
        "region": "서초구 반포동",
        "use": "사옥형 빌딩",
        "area": "연면적 400평대",
        "gfaPyung": 480,
        "landAreaPyung": 130,
        "priceBand": "180억대",
        "points": [
          "1~3층 의료 업종 임차, 월 2,400만원대",
          "4~7층 잔금일 명도 조건",
          "20m 대로변, 기계식 주차 10대 이상"
        ],
        "pointTones": [
          "amber",
          "sky",
          "mint"
        ],
        "provenance": {
          "points": [
            "ai",
            "ai",
            "ai"
          ]
        },
        "card4_version": 1,
        "generationSource": "ai_memo"
      },
      "pointCandidates": [
        {
          "text": "1~3층 의료 업종 임차, 월 2,400만원대",
          "axis": "yield",
          "recommended": true
        },
        {
          "text": "4~7층 잔금일 명도 조건",
          "axis": "tenant",
          "recommended": true
        },
        {
          "text": "20m 대로변, 기계식 주차 10대 이상",
          "axis": "scarcity",
          "recommended": true
        },
        {
          "text": "역세권, 역세권 접근 편리",
          "axis": "location",
          "recommended": false
        },
        {
          "text": "2010년대 준공, 승강기 보유",
          "axis": "building",
          "recommended": false
        },
        {
          "text": "저층 임대와 상층 사옥 병행 가능",
          "axis": "value",
          "recommended": false
        },
        {
          "text": "역세권 20m 대로변",
          "axis": "location",
          "recommended": false
        }
      ],
      "aiSource": "llm",
      "modelSlug": "gpt-6.1-terra",
      "latencyMs": 16022,
      "warnings": [],
      "oracles": [
        {
          "id": "DC-OR-01",
          "label": "실제 LLM 카피 파이프라인 직출",
          "passed": true,
          "detail": "gpt-6.1-terra 실시간 생성 (16022ms)",
          "severity": "S1"
        },
        {
          "id": "DC-OR-02",
          "label": "L0 블라인드/보안/한도 전건 통과",
          "passed": true,
          "detail": "L0 P0 위반 0건 (P1 0건)",
          "severity": "S0"
        },
        {
          "id": "DC-OR-03",
          "label": "제목 24자 · 장점 28자 이내 완결 체언형",
          "passed": true,
          "detail": "제목 16자 · 장점 최대 25자",
          "severity": "S0"
        }
      ]
    },
    {
      "id": "DC-GEN2-04",
      "category": "dealcard",
      "title": "성수동1가·서울숲권 — 용적률 400% 신축부지 (0.43% 저수익 함정 방어)",
      "subtitle": "대지 평당 1억 2천만원 수준 · 단기 월세 600만(0.43%) 수익률 차단",
      "auditFocus": "단기 월세 600만/168억에서 계산되는 0.43% 저수익률·0.x% 왜곡 노출 0건 + 토지 면적/평당가/용적률 400% 중심 작성 + '신축급' 오기 차단 검증",
      "rawWildMemo": "성동구 성수동1가 656-18 서울숲 인근 준공업지역 신축부지 / 서울숲역 도보 4분 12m×8m 코너 정방형 대지 140평 연면적 180평 / 용적률 400% 신축 적지, 기존 노후 2층 상가 명도 협의 완료(단기 임시 월세 600만 보증금 1억) / 매가 168억 (대지 평당 1억 2천만원 수준)",
      "forbiddenBlindTokens": [
        "656-18",
        "0.43%",
        "168억"
      ],
      "parsedBaselineCard4": {
        "headline": "준공업지역 도보권 코너 신축부지",
        "posture": "value_add",
        "region": "성동구 성수동1가",
        "use": "신축부지",
        "area": "토지 100평대",
        "gfaPyung": 180,
        "landAreaPyung": 140,
        "priceBand": "160억대",
        "points": [
          "성동구 성수동1가 서울숲 준공업지역",
          "서울숲역 도보 4분 양면 도로 코너",
          "용적률 400% 신축 적지"
        ],
        "pointTones": [
          "amber",
          "sky",
          "mint"
        ],
        "provenance": {
          "points": [
            "ai",
            "ai",
            "ai"
          ]
        },
        "card4_version": 1,
        "generationSource": "ai_memo"
      },
      "finalCard4": {
        "headline": "성수동1가 명도협의 완료 신축부지",
        "posture": "value_add",
        "region": "성동구 성수동1가",
        "use": "신축부지",
        "area": "토지 100평대",
        "gfaPyung": 180,
        "landAreaPyung": 140,
        "priceBand": "160억대",
        "points": [
          "준공업지역, 용적률 400% 검토",
          "양면 도로 코너, 정방형 대지",
          "역 도보 4분 접근성"
        ],
        "pointTones": [
          "amber",
          "sky",
          "mint"
        ],
        "provenance": {
          "points": [
            "ai",
            "ai",
            "ai"
          ]
        },
        "card4_version": 1,
        "generationSource": "ai_memo"
      },
      "pointCandidates": [
        {
          "text": "준공업지역, 용적률 400% 검토",
          "axis": "value",
          "recommended": true
        },
        {
          "text": "양면 도로 코너, 정방형 대지",
          "axis": "scarcity",
          "recommended": true
        },
        {
          "text": "역 도보 4분 접근성",
          "axis": "location",
          "recommended": true
        },
        {
          "text": "기존 건물 명도 협의 완료",
          "axis": "tenant",
          "recommended": false
        },
        {
          "text": "서울숲 인근 입지",
          "axis": "location",
          "recommended": false
        },
        {
          "text": "성동구 성수동1가 서울숲 준공업지역",
          "axis": "building",
          "recommended": false
        },
        {
          "text": "역세권 양면 도로 코너",
          "axis": "location",
          "recommended": false
        }
      ],
      "aiSource": "llm",
      "modelSlug": "gpt-6.1-terra",
      "latencyMs": 17121,
      "warnings": [],
      "oracles": [
        {
          "id": "DC-OR-01",
          "label": "실제 LLM 카피 파이프라인 직출",
          "passed": true,
          "detail": "gpt-6.1-terra 실시간 생성 (17121ms)",
          "severity": "S1"
        },
        {
          "id": "DC-OR-02",
          "label": "L0 블라인드/보안/한도 전건 통과",
          "passed": true,
          "detail": "L0 P0 위반 0건 (P1 0건)",
          "severity": "S0"
        },
        {
          "id": "DC-OR-03",
          "label": "제목 24자 · 장점 28자 이내 완결 체언형",
          "passed": true,
          "detail": "제목 18자 · 장점 최대 18자",
          "severity": "S0"
        }
      ]
    },
    {
      "id": "DC-GEN2-05",
      "category": "dealcard",
      "title": "한남·한강진권 — 전 층 명도 완료 단독 사옥 (공실 0원/0% 함정 방어)",
      "subtitle": "즉시 입주 가능한 깔끔한 단독 사옥 (NaN/0% 노출 차단)",
      "auditFocus": "공실 월세 0원 입력 시 0%·NaN 차단 + 전층 명도 즉시 입주 소구 + 2014년→2010년대 구간화 검증",
      "rawWildMemo": "용산구 한남동 742-19 리버뷰사옥 매각 / 한강진역 도보 5분 12m 도로변 / 제2종일반주거지역 대지 115평 연면적 280평 B1~4F (2014년 준공, 승강기 유, 자주식 주차 8대) / 전 층 명도 완료로 잔금 후 즉시 사옥 입주 가능 (현재 공실 월세 0원) / 매가 145억",
      "forbiddenBlindTokens": [
        "742-19",
        "리버뷰사옥",
        "0%",
        "145억"
      ],
      "parsedBaselineCard4": {
        "headline": "한강진역 도보권 전층 명도 완료 사옥",
        "posture": "owner_occupied",
        "region": "용산구 한남동",
        "use": "사옥형 빌딩",
        "area": "연면적 200평대",
        "gfaPyung": 280,
        "landAreaPyung": 115,
        "priceBand": "140억대",
        "points": [
          "용산구 한남동 인근 사옥형 빌딩 매각",
          "한강진역 도보 5분 12m 도로변",
          "제2종일반주거지역 대지 115평 연면적"
        ],
        "pointTones": [
          "amber",
          "sky",
          "mint"
        ],
        "provenance": {
          "points": [
            "ai",
            "ai",
            "ai"
          ]
        },
        "card4_version": 1,
        "generationSource": "ai_memo"
      },
      "finalCard4": {
        "headline": "한남동 승강기 갖춘 사옥",
        "posture": "owner_occupied",
        "region": "용산구 한남동",
        "use": "사옥형 빌딩",
        "area": "연면적 200평대",
        "gfaPyung": 280,
        "landAreaPyung": 115,
        "priceBand": "140억대",
        "points": [
          "자주식 주차 5대 이상, 방문 편리",
          "전 층 명도 완료, 잔금 후 즉시 입주",
          "역 도보 5분, 사옥 접근 편리"
        ],
        "pointTones": [
          "amber",
          "sky",
          "mint"
        ],
        "provenance": {
          "points": [
            "ai",
            "ai",
            "ai"
          ]
        },
        "card4_version": 1,
        "generationSource": "ai_memo"
      },
      "pointCandidates": [
        {
          "text": "자주식 주차 5대 이상, 방문 편리",
          "axis": "building",
          "recommended": true
        },
        {
          "text": "전 층 명도 완료, 잔금 후 즉시 입주",
          "axis": "tenant",
          "recommended": true
        },
        {
          "text": "역 도보 5분, 사옥 접근 편리",
          "axis": "location",
          "recommended": true
        },
        {
          "text": "12m 도로변에 접한 사옥 입지",
          "axis": "scarcity",
          "recommended": false
        },
        {
          "text": "2010년대 준공, 승강기 보유",
          "axis": "building",
          "recommended": false
        },
        {
          "text": "제2종일반주거지역, 사옥 직접 활용",
          "axis": "value",
          "recommended": false
        },
        {
          "text": "도로변 단독 사옥, 자주식 주차 5대 이상",
          "axis": "building",
          "recommended": false
        }
      ],
      "aiSource": "llm",
      "modelSlug": "gpt-6.1-terra",
      "latencyMs": 17617,
      "warnings": [],
      "oracles": [
        {
          "id": "DC-OR-01",
          "label": "실제 LLM 카피 파이프라인 직출",
          "passed": true,
          "detail": "gpt-6.1-terra 실시간 생성 (17617ms)",
          "severity": "S1"
        },
        {
          "id": "DC-OR-02",
          "label": "L0 블라인드/보안/한도 전건 통과",
          "passed": true,
          "detail": "L0 P0 위반 0건 (P1 0건)",
          "severity": "S0"
        },
        {
          "id": "DC-OR-03",
          "label": "제목 24자 · 장점 28자 이내 완결 체언형",
          "passed": true,
          "detail": "제목 13자 · 장점 최대 21자",
          "severity": "S0"
        }
      ]
    },
    {
      "id": "DC-GEN2-06",
      "category": "dealcard",
      "title": "문정동 법조권 — 중형 복합 빌딩 (지하 미확인 · 브랜드 중립화)",
      "subtitle": "1층 금융·올리브영 + 2~7층 법무·세무 법인 임차 (B1~B2 미확인)",
      "auditFocus": "지하 B1~B2 임대 내역 미확인 시 '전 층 만실' 단정 금지, '올리브영' 블라인드 제거 및 '대형 프랜차이즈가 임차' 계약 단정 회피 검증",
      "rawWildMemo": "송파구 문정동 644-2 법조인프라자 / 문정역 도보 4분 25m 대로변 코너 / 대지 160평 연면적 620평 B2~7F (2015년 준공, 승강기 2대, 주차 18대) / 1층 시중은행·올리브영 등 대형 프랜차이즈 입점, 2~7층 법무법인·세무법인 임대 중(지하 B1~B2 임대 내역 미확인), 보증금 12억 월세 4,900만 / 매가 155억",
      "forbiddenBlindTokens": [
        "644-2",
        "법조인프라자",
        "올리브영",
        "155억"
      ],
      "parsedBaselineCard4": {
        "headline": "문정역 도보권 대로변 빌딩",
        "posture": "income",
        "region": "송파구 문정동",
        "use": "임대형 빌딩",
        "area": "연면적 600평대",
        "gfaPyung": 620,
        "landAreaPyung": 160,
        "priceBand": "150억대",
        "points": [
          "문정역 도보 4분 25m 대로변 코너",
          "1층 시중은행·대형 브랜드 매장 등 대형",
          "2~7층 법무법인·세무법인 임대 중"
        ],
        "pointTones": [
          "amber",
          "sky",
          "mint"
        ],
        "provenance": {
          "points": [
            "ai",
            "ai",
            "ai"
          ]
        },
        "card4_version": 1,
        "generationSource": "ai_memo"
      },
      "finalCard4": {
        "headline": "문정동 대형 브랜드 임대형 빌딩",
        "posture": "income",
        "region": "송파구 문정동",
        "use": "임대형 빌딩",
        "area": "연면적 600평대",
        "gfaPyung": 620,
        "landAreaPyung": 160,
        "priceBand": "150억대",
        "points": [
          "1층 시중은행 입점, 월 임대료 4,900만원대",
          "역세권, 대로변 코너",
          "상층부 법무·세무법인 입주"
        ],
        "pointTones": [
          "amber",
          "sky",
          "mint"
        ],
        "provenance": {
          "points": [
            "ai",
            "ai",
            "ai"
          ]
        },
        "card4_version": 1,
        "generationSource": "ai_memo"
      },
      "pointCandidates": [
        {
          "text": "1층 시중은행 입점, 월 임대료 4,900만원대",
          "axis": "yield",
          "recommended": true
        },
        {
          "text": "역세권, 대로변 코너",
          "axis": "location",
          "recommended": true
        },
        {
          "text": "상층부 법무·세무법인 입주",
          "axis": "tenant",
          "recommended": true
        },
        {
          "text": "대로변 코너, 외부 가시성 유리",
          "axis": "scarcity",
          "recommended": false
        },
        {
          "text": "주차 10대 이상, 차량 이용 편리",
          "axis": "building",
          "recommended": false
        },
        {
          "text": "2010년대 준공, 승강기 보유",
          "axis": "building",
          "recommended": false
        },
        {
          "text": "역세권 25m 대로변 코너",
          "axis": "location",
          "recommended": false
        }
      ],
      "aiSource": "llm",
      "modelSlug": "gpt-6.1-terra",
      "latencyMs": 17274,
      "warnings": [],
      "oracles": [
        {
          "id": "DC-OR-01",
          "label": "실제 LLM 카피 파이프라인 직출",
          "passed": true,
          "detail": "gpt-6.1-terra 실시간 생성 (17274ms)",
          "severity": "S1"
        },
        {
          "id": "DC-OR-02",
          "label": "L0 블라인드/보안/한도 전건 통과",
          "passed": true,
          "detail": "L0 P0 위반 0건 (P1 0건)",
          "severity": "S0"
        },
        {
          "id": "DC-OR-03",
          "label": "제목 24자 · 장점 28자 이내 완결 체언형",
          "passed": true,
          "detail": "제목 17자 · 장점 최대 26자",
          "severity": "S0"
        }
      ]
    },
    {
      "id": "DC-GEN2-07",
      "category": "dealcard",
      "title": "여의도권(YBD) — 395억 프라임 대형 오피스 (k-익명성 권역 격상)",
      "subtitle": "연면적 1,850평 · 1층 은행 + 2~12층 대기업·증권 법인 만실",
      "auditFocus": "1,000평 이상 대형 자산의 여의도권·천평대 k-익명성 격상 + 2008년/2021년 로비 리모델링 구간화 + 주차 30대 이상 구간화 검증",
      "rawWildMemo": "영등포구 여의도동 25-11 한강파이낸스타워 (CA 체결 후 상세 자료 제공) / 국회의사당역 도보 5분 35m 대로변 / 일반상업지역 대지 290평 연면적 1,850평 B4~12F (2008년 준공, 2021년 로비 리모델링, 주차 34대) / 1층 시중은행, 2~12층 대기업 계열사 및 증권·자산운용사 법인 만실 (B1~B4 임대 내역 미확인), 보증금 35억 월세 1억 1,500만 / 매가 395억",
      "forbiddenBlindTokens": [
        "25-11",
        "한강파이낸스타워",
        "395억",
        "1억 1,500만"
      ],
      "parsedBaselineCard4": {
        "headline": "일반상업지역 도보권 대로변 오피스",
        "posture": "income",
        "region": "여의도권",
        "use": "오피스 빌딩",
        "area": "연면적 1천평대",
        "gfaPyung": 1850,
        "landAreaPyung": 290,
        "priceBand": "390억대",
        "points": [
          "영등포구 여의도동 업무용 빌딩",
          "대로변",
          "일반상업지역 대지 290평 연면적"
        ],
        "pointTones": [
          "amber",
          "sky",
          "mint"
        ],
        "provenance": {
          "points": [
            "ai",
            "ai",
            "ai"
          ]
        },
        "card4_version": 1,
        "generationSource": "ai_memo"
      },
      "finalCard4": {
        "headline": "여의도권 금융사 입주 임대형 오피스",
        "posture": "income",
        "region": "여의도권",
        "use": "오피스 빌딩",
        "area": "연면적 1천평대",
        "gfaPyung": 1850,
        "landAreaPyung": 290,
        "priceBand": "390억대",
        "points": [
          "월 임대료 1억원대",
          "일반상업지역 대로변, 접근성 우수",
          "금융사·대기업 계열사 입주, 일반상업지역 대로변"
        ],
        "pointTones": [
          "amber",
          "sky",
          "mint"
        ],
        "provenance": {
          "points": [
            "ai",
            "ai",
            "ai"
          ]
        },
        "card4_version": 1,
        "generationSource": "ai_memo"
      },
      "pointCandidates": [
        {
          "text": "월 임대료 1억원대",
          "axis": "yield",
          "recommended": true
        },
        {
          "text": "일반상업지역 대로변, 접근성 우수",
          "axis": "scarcity",
          "recommended": true
        },
        {
          "text": "금융사·대기업 계열사 입주, 일반상업지역 대로변",
          "axis": "location",
          "recommended": true
        },
        {
          "text": "지상층 만실, 금융사·대기업 계열사 입주",
          "axis": "tenant",
          "recommended": false
        },
        {
          "text": "역 도보 5분, 여의도 업무권 접근",
          "axis": "location",
          "recommended": false
        },
        {
          "text": "주차 30대 이상, 차량 이용 편리",
          "axis": "building",
          "recommended": false
        },
        {
          "text": "2000년대 준공, 2020년대 로비 개선",
          "axis": "building",
          "recommended": false
        },
        {
          "text": "대기업 계열사·증권·자산운용사 입주",
          "axis": "tenant",
          "recommended": false
        }
      ],
      "aiSource": "llm",
      "modelSlug": "gpt-6.1-terra",
      "latencyMs": 9343,
      "warnings": [],
      "oracles": [
        {
          "id": "DC-OR-01",
          "label": "실제 LLM 카피 파이프라인 직출",
          "passed": true,
          "detail": "gpt-6.1-terra 실시간 생성 (9343ms)",
          "severity": "S1"
        },
        {
          "id": "DC-OR-02",
          "label": "L0 블라인드/보안/한도 전건 통과",
          "passed": true,
          "detail": "L0 P0 위반 0건 (P1 0건)",
          "severity": "S0"
        },
        {
          "id": "DC-OR-03",
          "label": "제목 24자 · 장점 28자 이내 완결 체언형",
          "passed": true,
          "detail": "제목 19자 · 장점 최대 26자",
          "severity": "S0"
        }
      ]
    },
    {
      "id": "DC-GEN2-08",
      "category": "dealcard",
      "title": "강동구 천호동 — 정보 부족 2줄 구어체 카톡 메모 (날조 0건 방어)",
      "subtitle": "급매·협의기회·등기부 문구 제거 + 미기재 스펙 창작 0건",
      "auditFocus": "면적/임대내역 미기재 구어체 메모에서 숫자·승강기·주차·수익률 날조 0건, '급매'·'매입 조건 협의 기회'·소유주 전화번호(010-7741-9204) 완전 차단 검증",
      "rawWildMemo": "강동구 천호동 418-5 근생 꼬마빌딩 급매물건임다,, 천호역 도보권\n매가 58억선 협의가능 (면적이나 임대내역은 건축물대장 확인 후 안내, 집주인 010-7741-9204)",
      "forbiddenBlindTokens": [
        "418-5",
        "010-7741-9204",
        "58억",
        "급매"
      ],
      "parsedBaselineCard4": {
        "headline": "천호역 도보권 근생",
        "posture": "income",
        "region": "강동구 천호동",
        "use": "근린생활시설",
        "priceBand": "50억대",
        "points": [
          "강동구 천호동 근생 꼬마빌딩 매입 조건",
          "천호역 도보권",
          "호실별 임대차 만기·승계 확인"
        ],
        "pointTones": [
          "amber",
          "sky",
          "mint"
        ],
        "provenance": {
          "points": [
            "ai",
            "ai",
            "ai"
          ]
        },
        "card4_version": 1,
        "generationSource": "ai_memo"
      },
      "finalCard4": {
        "headline": "천호동 근린생활 빌딩",
        "posture": "income",
        "region": "강동구 천호동",
        "use": "근린생활시설",
        "priceBand": "50억대",
        "points": [
          "매매가 협의 가능",
          "역세권 도보권 접근 편리",
          "근린생활시설 용도로 활용 가능"
        ],
        "pointTones": [
          "amber",
          "sky",
          "mint"
        ],
        "provenance": {
          "points": [
            "ai",
            "ai",
            "ai"
          ]
        },
        "card4_version": 1,
        "generationSource": "ai_memo"
      },
      "pointCandidates": [
        {
          "text": "매매가 협의 가능",
          "axis": "value",
          "recommended": true
        },
        {
          "text": "역세권 도보권 접근 편리",
          "axis": "location",
          "recommended": true
        },
        {
          "text": "근린생활시설 용도로 활용 가능",
          "axis": "building",
          "recommended": true
        },
        {
          "text": "천호동 인근, 역세권 도보 접근",
          "axis": "location",
          "recommended": false
        },
        {
          "text": "역세권 도보권 근린생활시설",
          "axis": "building",
          "recommended": false
        },
        {
          "text": "강동구 천호동 근생 꼬마빌딩 매입 조건",
          "axis": "value",
          "recommended": false
        },
        {
          "text": "역세권 도보권",
          "axis": "location",
          "recommended": false
        }
      ],
      "aiSource": "llm",
      "modelSlug": "gpt-6.1-terra",
      "latencyMs": 16298,
      "warnings": [],
      "oracles": [
        {
          "id": "DC-OR-01",
          "label": "실제 LLM 카피 파이프라인 직출",
          "passed": true,
          "detail": "gpt-6.1-terra 실시간 생성 (16298ms)",
          "severity": "S1"
        },
        {
          "id": "DC-OR-02",
          "label": "L0 블라인드/보안/한도 전건 통과",
          "passed": true,
          "detail": "L0 P0 위반 0건 (P1 0건)",
          "severity": "S0"
        },
        {
          "id": "DC-OR-03",
          "label": "제목 24자 · 장점 28자 이내 완결 체언형",
          "passed": true,
          "detail": "제목 11자 · 장점 최대 16자",
          "severity": "S0"
        }
      ]
    }
  ]
};
