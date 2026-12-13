/**
 * @file src/lib/qa/live-v2-gen2-snapshot.ts
 * @description Live Pipeline v2 Cold Holdout(미지 14종) 정식 스냅샷 SSOT (자동 생성 — 수동 편집 금지).
 */
import type { Live14CaseShowcaseDataset } from "./live-14case-showcase-types";

export const LIVE_V2_GEN2_SHOWCASE_DATASET: Live14CaseShowcaseDataset = {
  "generatedAt": "2026-12-13T11:27:08.065Z",
  "generatorCommand": "npx tsx scripts/qa/generate-live-v2-holdout-showcase.ts",
  "modelSlug": "gpt-6.1-terra",
  "liveNewsFetchedCount": 74,
  "naverApiCount": 14,
  "rssCount": 6,
  "dbPoolCount": 54,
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
      "issueDate": "2026-12-13",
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
          "id": "14195d1e-9e54-4439-a4a7-bfd41794adaf",
          "title": "쿠시먼앤드웨이크필드, 수서 로즈데일빌딩 2700억원 매각 자문 완료",
          "summary": "쿠시먼앤드웨이크필드가 서울 강남구 수서동 로즈데일빌딩 매각 자문을 완료했습니다. 스틱얼터너티브자산운용이 약 2700억원에 인수했으며, 2019년 인트러스투자운용 인수 후 7년 만입니다.",
          "source": "매일경제 부동산",
          "url": "https://www.mk.co.kr/news/realestate/12230124",
          "publishedAt": "2026-12-09T08:21:59+00:00",
          "channel": "real_estate",
          "fetchOrigin": "supabase_db"
        },
        {
          "id": "live-OtMSEF--8DzKbhDV",
          "title": "수서 로즈데일빌딩 오피스·상가 2700억원에 팔렸다",
          "summary": "서울 강남구 수서동 로즈데일빌딩의 오피스·상가 부문이 약 2700억원에 새 주인을 찾았다. 로즈데일빌딩 전경 [사진=쿠시먼앤드웨이크필드(C&W) 코리아] 10일 상업용 부동산 전문기업 '쿠시먼앤드웨이크필드(C&W) 코리아...",
          "source": "뉴스핌",
          "url": "https://www.newspim.com/news/view/20261210001248",
          "publishedAt": "2026-12-10T09:15:00.000Z",
          "channel": "real_estate",
          "fetchOrigin": "naver_api"
        },
        {
          "id": "live-wyj4yJ0R0shTPD_9",
          "title": "美 추가 긴축…보험사 자본·수익성 셈법 복잡해진다",
          "summary": "고금리 장기화에 따른 대체투자 자산의 건전성 악화 가능성도 배제하기 어렵다. 미국 상업용 부동산 시장의... 기조가 한국은행의 통화정책에 영향을 미치고 국내 시장금리 상승으로 이어질 경우 기업대출과 부동산...",
          "source": "경제·업계 보도",
          "url": "http://www.fins.co.kr/news/articleView.html?idxno=110884",
          "publishedAt": "2026-12-09T20:00:00.000Z",
          "channel": "economy_finance",
          "fetchOrigin": "naver_api"
        },
        {
          "id": "967693ef-7d4c-4ac0-a2eb-77c48c3a39ff",
          "title": "한국, 높은 취득·상속세에 재산 세수 비중 OECD 1위",
          "summary": "한국은 OECD 회원국 중 전체 세수에서 재산 관련 세금이 차지하는 비중이 3년 연속 가장 높았습니다. 재산 관련 세금에는 취득세·증권거래세 등 거래세와 상속·증여세가 포함됐습니다.",
          "source": "매일경제 경제",
          "url": "https://www.mk.co.kr/news/economy/12233054",
          "publishedAt": "2026-12-13T08:33:14+00:00",
          "channel": "tax_wealth",
          "fetchOrigin": "supabase_db"
        },
        {
          "id": "1b0e9709-9904-41f6-8acf-cd73d90a1900",
          "title": "“큰손들 뭉칫돈 몰렸다”…서울 오피스 한 달 새 2.3조 거래",
          "summary": "지난 10월 서울 오피스 시장에서 2조3000억원이 넘는 거래가 이뤄졌습니다. 거래대금의 90% 이상은 도심과 강남권역에 집중됐고, 300억원 이상 대형 거래가 대부분을 차지했습니다.",
          "source": "매일경제 부동산",
          "url": "https://www.mk.co.kr/news/realestate/12227507",
          "publishedAt": "2026-12-07T01:06:25+00:00",
          "channel": "real_estate",
          "fetchOrigin": "supabase_db"
        },
        {
          "id": "4522e5ee-e8db-4839-8ebe-fa4e6f84b641",
          "title": "압구정 12%·역삼 9% 뚝…\"사두면 오른다\" 빌딩 투자공식 깨졌다",
          "summary": "압구정은 12%, 역삼은 9% 하락하며 ‘사두면 오른다’는 빌딩 투자공식이 깨졌습니다. 강남역 매출의 65.7%, 외국인 매출의 80.1%는 의료·뷰티 부문이었습니다.",
          "source": "한국경제",
          "url": "https://www.hankyung.com/article/2026120623941",
          "publishedAt": "2026-12-06T08:40:00+00:00",
          "channel": "real_estate",
          "fetchOrigin": "supabase_db"
        }
      ],
      "monthlyCharts": [],
      "headline": "로즈데일빌딩 오피스·상가 부문 2,700억 매각",
      "briefingBody": "• 로즈데일빌딩 오피스·상가 부문은 약 2,700억 원에 팔렸습니다.\n• 고금리가 장기화하면 보험사 대체투자 건전성이 악화할 수 있습니다.\n• 한국의 전체 세수 중 재산 관련 세금 비중은 3년 연속 OECD 1위였습니다.",
      "unitIssues": [
        {
          "id": "14195d1e-9e54-4439-a4a7-bfd41794adaf",
          "title": "수서 로즈데일빌딩 오피스·상가 부문 2,700억 원에 매각",
          "brief": "서울 강남구 수서동 로즈데일빌딩 오피스·상가 부문을 스틱얼터너티브자산운용이 약 2,700억 원에 인수했습니다. 쿠시먼앤드웨이크필드가 매각 자문을 맡았습니다.",
          "memoTone": "sky",
          "channel": "real_estate",
          "topic": "transaction",
          "sentiment": "bullish",
          "sources": [
            "매일경제 부동산",
            "뉴스핌"
          ],
          "url": "https://www.mk.co.kr/news/realestate/12230124",
          "publishedAt": "2026-12-09T08:21:59+00:00",
          "publishedAtYmd": "2026-12-09",
          "articleCount": 2
        },
        {
          "id": "live-wyj4yJ0R0shTPD_9",
          "title": "미국 추가 긴축에 보험사 자본·수익성 셈법 복잡",
          "brief": "미국 추가 긴축에 보험사의 자본과 수익성 관리가 복잡해졌습니다. 고금리가 장기화하면 대체투자 자산의 건전성이 악화할 가능성도 있습니다.",
          "memoTone": "amber",
          "channel": "economy_finance",
          "topic": "finance",
          "sentiment": "bearish",
          "sources": [
            "경제·업계 보도"
          ],
          "url": "http://www.fins.co.kr/news/articleView.html?idxno=110884",
          "publishedAt": "2026-12-09T20:00:00.000Z",
          "publishedAtYmd": "2026-12-09",
          "articleCount": 1
        },
        {
          "id": "967693ef-7d4c-4ac0-a2eb-77c48c3a39ff",
          "title": "한국 재산 관련 세금 비중 3년 연속 OECD 1위",
          "brief": "한국은 전체 세수에서 재산 관련 세금이 차지하는 비중이 3년 연속 OECD 회원국 중 가장 높았습니다. 여기에는 취득세와 상속·증여세, 증권거래세가 포함됩니다.",
          "memoTone": "peach",
          "channel": "tax_wealth",
          "topic": "tax",
          "sentiment": "bearish",
          "sources": [
            "매일경제 경제"
          ],
          "url": "https://www.mk.co.kr/news/economy/12233054",
          "publishedAt": "2026-12-13T08:33:14+00:00",
          "publishedAtYmd": "2026-12-13",
          "articleCount": 1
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
        "DC-GEN2-01": "대치동 임대형 빌딩으로 자주식 주차 5대 이상을 갖췄습니다. 1층 리테일 매장과 상층부 학원·의원이 입주한 지상층은 만실이며 현재 월 임대료는 3,400만원대입니다.",
        "DC-GEN2-03": "20m 대로변의 4~7층은 잔금일 명도 조건으로 사옥 활용을 검토할 수 있습니다. 현재 월 임대료는 2,400만원대입니다."
      },
      "clusterUsedFallback": false,
      "modelSlug": "gpt-6.1-terra",
      "latencyMs": 46680,
      "warnings": [],
      "oracles": [
        {
          "id": "NL-OR-01",
          "label": "실수집 뉴스 + 실 LLM 클러스터링 직출 · 채널 비중복",
          "passed": true,
          "detail": "gpt-6.1-terra 실시간 생성 · 이슈 3건(2~3건 가변허용) (46680ms)",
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
      "issueDate": "2026-12-13",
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
          "id": "b3fbef4d-c834-434f-836e-399683e875d0",
          "title": "업무·상업시설 경매 첫 1만건 돌파···투자 여건 악화 '심화'",
          "summary": "업무·상업시설 경매가 처음으로 1만건을 넘어 투자 여건 악화가 심화됐습니다. 한국부동산원에 따르면 전국 일반 상가 공실률은 13.7%였고, 임대가격지수는 상가가 0.02% 하락한 반면 오피스는 0.16% 상승했습니다.",
          "source": "경제·업계 보도",
          "url": "http://www.finomy.com/news/articleView.html?idxno=269253",
          "publishedAt": "2026-12-08T06:48:00+00:00",
          "channel": "real_estate",
          "fetchOrigin": "supabase_db"
        },
        {
          "id": "880dac3f-5814-41cd-b556-50ea66140cb7",
          "title": "연준 금리 올리자 리츠주 흔들…배당 매력까지 약해지나",
          "summary": "연준의 금리 인상에 리츠주가 흔들리며 배당 매력 약화 가능성이 제기됐습니다. 리츠는 부동산을 매입·개발해 임대수익과 자산운용 수익 등을 배당하며, 상업용 부동산 공실률도 투자심리에 영향을 미칩니다.",
          "source": "경제·업계 보도",
          "url": "https://www.pinpointnews.co.kr/news/articleView.html?idxno=513045",
          "publishedAt": "2026-12-10T07:18:00+00:00",
          "channel": "economy_finance",
          "fetchOrigin": "supabase_db"
        },
        {
          "id": "5b7687ea-100f-4a4a-899c-d14070ff1e87",
          "title": "성수동 '무신사 메가스토어' 5개 층 공사…쿠시먼, 예산 10% 아꼈다",
          "summary": "쿠시먼앤드웨이크필드 코리아는 무신사 메가스토어 성수의 프로젝트관리를 맡아 설계변경 검토 등을 통해 예산 대비 10% 비용을 절감했다고 10일 밝혔습니다. 지난 4월 개점한 매장은 지하 1층~지상 4층, 연면적 약 6611㎡ 규모입니다.",
          "source": "아시아경제 부동산",
          "url": "https://view.asiae.co.kr/article/2026121016312988755",
          "publishedAt": "2026-12-10T07:55:15+00:00",
          "channel": "commercial_trend",
          "fetchOrigin": "supabase_db"
        },
        {
          "id": "c5d5f83f-67b4-4378-8aa8-8e9177f58fae",
          "title": "10월 서울 오피스빌딩 거래액 12배 뛰어...대형 거래 영향",
          "summary": "10월 서울 오피스빌딩 거래액이 대형 거래 영향으로 전월보다 12배 뛰었습니다. 4230억원에 매각된 삼성동 브이플렉스가 거래액의 48%를 차지했고, 삼성물산은 압구정 하이마트를 2000억원에 매입했습니다.",
          "source": "매일경제 부동산",
          "url": "https://www.mk.co.kr/news/realestate/12230794",
          "publishedAt": "2026-12-10T01:55:34+00:00",
          "channel": "real_estate",
          "fetchOrigin": "supabase_db"
        },
        {
          "id": "6b98ed2f-c80e-4186-89c0-7d51f549df3b",
          "title": "신사역에 120m 빌딩…풍납동엔 33층 아파트",
          "summary": "신사역에는 120m 빌딩이, 풍납동에는 33층 아파트가 들어설 계획입니다. 서울시는 역세권 개발로 약 1572억원의 현금 공공기여를 확보할 계획이며, 지난 9일 제21차 도시·건축공동위원회를 열어 관련 안건 6건을 다뤘습니다.",
          "source": "매일일보",
          "url": "https://www.m-i.kr/news/articleView.html?idxno=2029733",
          "publishedAt": "2026-12-10T09:38:00+00:00",
          "channel": "real_estate",
          "fetchOrigin": "supabase_db"
        },
        {
          "id": "1c1c9680-a168-4a6e-969d-4b355750f0a1",
          "title": "휴먼타운 2.0 특별건축구역(중구 신당동 432-173) 관련 서류",
          "summary": "중구 신당동 432-173 일대 약 5만1,448㎡가 휴먼타운 2.0 특별건축구역으로 지정됐습니다. 조경·건폐율·용적률 등이 조건부 완화되며, 지정 후 3년간 성과를 모니터링해 지속 여부를 결정합니다.",
          "source": "서울시 도시계획 공식",
          "url": "https://news.seoul.go.kr/citybuild/archives/544593",
          "publishedAt": "2026-12-10T02:13:09+00:00",
          "channel": "real_estate",
          "fetchOrigin": "supabase_db"
        }
      ],
      "monthlyCharts": [],
      "headline": "업무·상업시설 경매 첫 1만 건 돌파",
      "briefingBody": "• 전국 일반 상가 공실률은 13.7%로 집계됐습니다.\n• 연준 금리 인상에 리츠주 배당 매력 약화가 우려됩니다.\n• 쿠시먼은 성수 무신사 메가스토어 조성비를 예산 대비 10% 절감했다고 밝혔습니다.",
      "unitIssues": [
        {
          "id": "b3fbef4d-c834-434f-836e-399683e875d0",
          "title": "업무·상업시설 경매 건수 처음 1만 건 돌파",
          "brief": "업무·상업시설 경매 건수가 처음으로 1만 건을 넘었습니다. 한국부동산원 집계 전국 일반 상가 공실률은 13.7%로, 임대수입 부담도 있습니다.",
          "memoTone": "sky",
          "channel": "real_estate",
          "topic": "auction",
          "sentiment": "bearish",
          "sources": [
            "경제·업계 보도"
          ],
          "url": "http://www.finomy.com/news/articleView.html?idxno=269253",
          "publishedAt": "2026-12-08T06:48:00+00:00",
          "publishedAtYmd": "2026-12-08",
          "articleCount": 1
        },
        {
          "id": "880dac3f-5814-41cd-b556-50ea66140cb7",
          "title": "연준 금리 인상에 리츠주 흔들, 배당 매력 약화 우려",
          "brief": "연준의 금리 인상에 리츠주가 흔들리며 배당 매력 약화 가능성이 제기됐습니다. 상업용 부동산 공실률도 리츠 투자심리에 영향을 미칩니다.",
          "memoTone": "amber",
          "channel": "economy_finance",
          "topic": "finance",
          "sentiment": "bearish",
          "sources": [
            "경제·업계 보도"
          ],
          "url": "https://www.pinpointnews.co.kr/news/articleView.html?idxno=513045",
          "publishedAt": "2026-12-10T07:18:00+00:00",
          "publishedAtYmd": "2026-12-10",
          "articleCount": 1
        },
        {
          "id": "5b7687ea-100f-4a4a-899c-d14070ff1e87",
          "title": "성수 무신사 매장 조성 비용 예산 대비 10% 절감",
          "brief": "쿠시먼은 성수 무신사 메가스토어의 매장 조성 비용을 예산 대비 10% 절감했다고 밝혔습니다. 설계변경을 검토했으며 매장은 지하 1층부터 지상 4층까지입니다.",
          "memoTone": "mint",
          "channel": "commercial_trend",
          "topic": "commercial_trend",
          "sentiment": "bullish",
          "sources": [
            "아시아경제 부동산"
          ],
          "url": "https://view.asiae.co.kr/article/2026121016312988755",
          "publishedAt": "2026-12-10T07:55:15+00:00",
          "publishedAtYmd": "2026-12-10",
          "articleCount": 1
        }
      ],
      "selectedDeals": [],
      "dealComments": {},
      "clusterUsedFallback": false,
      "modelSlug": "gpt-6.1-terra",
      "latencyMs": 30641,
      "warnings": [],
      "oracles": [
        {
          "id": "NL-OR-01",
          "label": "실수집 뉴스 + 실 LLM 클러스터링 직출 · 채널 비중복",
          "passed": true,
          "detail": "gpt-6.1-terra 실시간 생성 · 이슈 3건(2~3건 가변허용) (30641ms)",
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
      "issueDate": "2026-12-13",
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
          "id": "2d46737f-b283-4e4b-91c5-324185ef01ad",
          "title": "서울 여의도 삼부, 최고 59층 한강변 복합단지로 재탄생",
          "summary": "서울 영등포구 여의도 삼부아파트가 최고 59층, 1735가구 규모의 한강변 주거단지로 재탄생한다. 서울시는 제15차 신속통합기획 수권분과위원회에서 여의도 삼부아파트 재건축사업 정비계획 결정 변경 및 지구단위계획 결정 변경안을 수정가결했다고 13일 밝혔다. 삼부아파트는 한강과 금융중심지 사이, 지하철 5호선 여의나루역에 인접한 도심 주거지로 1975년 준공 이후 50년이 넘은 노후 단지다. 이번 결정으로 부지 대부분이 제3종일반주거지역에서 일반상업지역으로 변경돼 주거와 업무·상업 기능이 어우러진 복합단지로 탈바꿈한다. 단지 저층부는",
          "source": "아시아경제 부동산",
          "url": "https://view.asiae.co.kr/article/2026121215485263813",
          "publishedAt": "2026-12-13T02:15:00+00:00",
          "channel": "real_estate",
          "fetchOrigin": "supabase_db"
        },
        {
          "id": "73b451f6-b7e6-4724-878e-b673274289b5",
          "title": "금리 인상에 갈린 서울 빌딩 시장…‘꼬마빌딩’ 지고 ‘중대형’ 떴다",
          "summary": "한국은행의 기준금리 인상으로 대출 의존도가 높은 개인투자자가 많은 서울 꼬마빌딩 시장이 직격탄을 맞았습니다. 6일 빌딩온부동산중개가 국토교통부 실거래가 자료를 분석한 결과, 꼬마빌딩은 지고 중대형 빌딩은 떴습니다.",
          "source": "디지털타임스",
          "url": "https://www.dt.co.kr/article/12099097?ref=naver",
          "publishedAt": "2026-12-06T04:53:00+00:00",
          "channel": "economy_finance",
          "fetchOrigin": "supabase_db"
        },
        {
          "id": "0c77e8d1-cbe8-4299-96e9-33d023947caf",
          "title": "실거주 중심 세제개편에…“5년간 세수 11조7427억원 늘어”",
          "summary": "국회예산정책처는 개정세법에 따라 내년부터 5년간 세수가 11조7427억원 늘어날 것으로 추계했습니다. 종부세는 10.5조원 증가하지만 소득세·법인세는 6조원 감소할 것으로 전망했습니다.",
          "source": "매일경제 경제",
          "url": "https://www.mk.co.kr/news/economy/12228951",
          "publishedAt": "2026-12-08T07:06:57+00:00",
          "channel": "tax_wealth",
          "fetchOrigin": "supabase_db"
        },
        {
          "id": "450a353b-67f7-4a34-aa4e-bebd71781684",
          "title": "해체 앞둔 ‘58년 부잣집’ 깜짝공개…2주간 수천 명 몰려 확인한 것은 [슬기로운 소비생활]",
          "summary": "시한부라 더 아름다운 공간의 체험 마케팅광화문 정부청사와 오피스가 가까운 서울 경희궁길(내수동 110번지) 골목 안에 숨어있는 한 주택에 방문객들이 삼삼오오 모여들었다. 무려 58..",
          "source": "매일경제 문화·라이프",
          "url": "https://www.mk.co.kr/news/culture/12224398",
          "publishedAt": "2026-12-02T23:01:09.261554+00:00",
          "channel": "culture_lifestyle",
          "fetchOrigin": "supabase_db"
        },
        {
          "id": "4235a326-59b7-4dd6-86c0-78d2f7eb6642",
          "title": "런던베이글 제친 옷가게…'쇼핑 상권'된 북촌·서촌, 역대 최대 매출",
          "summary": "서울 종로구 북촌·서촌이 음식점·카페 중심에서 패션·뷰티 등 쇼핑 상권으로 탈바꿈했습니다. 쿠시먼앤드웨이크필드 코리아는 두 지역이 관광객 증가로 올해 9월까지 나란히 역대 최고 매출을 올렸다고 밝혔습니다.",
          "source": "아시아경제 부동산",
          "url": "https://view.asiae.co.kr/article/2026120823402351381",
          "publishedAt": "2026-12-08T21:00:00+00:00",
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
          "channel": "real_estate",
          "fetchOrigin": "supabase_db"
        },
        {
          "id": "6b98ed2f-c80e-4186-89c0-7d51f549df3b",
          "title": "신사역에 120m 빌딩…풍납동엔 33층 아파트",
          "summary": "신사역에는 120m 빌딩이, 풍납동에는 33층 아파트가 들어설 계획입니다. 서울시는 역세권 개발로 약 1572억원의 현금 공공기여를 확보할 계획이며, 지난 9일 제21차 도시·건축공동위원회를 열어 관련 안건 6건을 다뤘습니다.",
          "source": "매일일보",
          "url": "https://www.m-i.kr/news/articleView.html?idxno=2029733",
          "publishedAt": "2026-12-10T09:38:00+00:00",
          "channel": "real_estate",
          "fetchOrigin": "supabase_db"
        },
        {
          "id": "1c1c9680-a168-4a6e-969d-4b355750f0a1",
          "title": "휴먼타운 2.0 특별건축구역(중구 신당동 432-173) 관련 서류",
          "summary": "중구 신당동 432-173 일대 약 5만1,448㎡가 휴먼타운 2.0 특별건축구역으로 지정됐습니다. 조경·건폐율·용적률 등이 조건부 완화되며, 지정 후 3년간 성과를 모니터링해 지속 여부를 결정합니다.",
          "source": "서울시 도시계획 공식",
          "url": "https://news.seoul.go.kr/citybuild/archives/544593",
          "publishedAt": "2026-12-10T02:13:09+00:00",
          "channel": "real_estate",
          "fetchOrigin": "supabase_db"
        }
      ],
      "monthlyCharts": [],
      "headline": "여의도 삼부 최고 59층 재건축안 수정가결",
      "briefingBody": "• 여의도 삼부는 최고 59층 복합단지로 계획됐습니다.\n• 서울 꼬마빌딩은 약세, 중대형은 상대적 강세를 보였습니다.\n• 내년부터 5년간 세수는 11조7,427억 원 늘 전망입니다.",
      "unitIssues": [
        {
          "id": "2d46737f-b283-4e4b-91c5-324185ef01ad",
          "title": "최고 59층 여의도 삼부, 한강변 복합단지로 재건축",
          "brief": "서울시는 여의도 삼부를 최고 59층으로 재건축하는 정비계획 변경안을 수정가결했습니다. 부지 대부분이 일반상업지역으로 바뀌어 주거·업무·상업 기능이 어우러질 예정입니다.",
          "memoTone": "sky",
          "channel": "real_estate",
          "topic": "transaction",
          "sentiment": "neutral",
          "sources": [
            "아시아경제 부동산"
          ],
          "url": "https://view.asiae.co.kr/article/2026121215485263813",
          "publishedAt": "2026-12-13T02:15:00+00:00",
          "publishedAtYmd": "2026-12-13",
          "articleCount": 1
        },
        {
          "id": "73b451f6-b7e6-4724-878e-b673274289b5",
          "title": "서울 꼬마빌딩은 약세, 중대형은 상대적 강세",
          "brief": "빌딩온부동산중개가 국토교통부 실거래가를 분석한 결과 서울 꼬마빌딩은 약세, 중대형 빌딩은 상대적 강세를 보였습니다. 기준금리 인상으로 꼬마빌딩 시장은 타격을 받았습니다.",
          "memoTone": "amber",
          "channel": "economy_finance",
          "topic": "market_trend",
          "sentiment": "bearish",
          "sources": [
            "디지털타임스"
          ],
          "url": "https://www.dt.co.kr/article/12099097?ref=naver",
          "publishedAt": "2026-12-06T04:53:00+00:00",
          "publishedAtYmd": "2026-12-06",
          "articleCount": 1
        },
        {
          "id": "0c77e8d1-cbe8-4299-96e9-33d023947caf",
          "title": "국회예산정책처, 내년부터 5년간 세수 11조7,427억 원 증가 추계",
          "brief": "국회예산정책처는 개정세법에 따라 내년부터 5년간 세수가 11조7,427억 원 늘 것으로 추계했습니다. 종부세는 10.5조원 늘고 소득세·법인세는 6조원 줄 전망입니다.",
          "memoTone": "peach",
          "channel": "tax_wealth",
          "topic": "tax",
          "sentiment": "bearish",
          "sources": [
            "매일경제 경제"
          ],
          "url": "https://www.mk.co.kr/news/economy/12228951",
          "publishedAt": "2026-12-08T07:06:57+00:00",
          "publishedAtYmd": "2026-12-08",
          "articleCount": 1
        },
        {
          "id": "450a353b-67f7-4a34-aa4e-bebd71781684",
          "title": "해체 앞둔 58년 된 경희궁길 주택 공개",
          "brief": "서울 경희궁길에서 해체를 앞둔 58년 된 주택이 공개됐습니다. 2주간 수천 명이 찾으며 공간 체험에 대한 관심을 보였습니다.",
          "memoTone": "lavender",
          "channel": "culture_lifestyle",
          "topic": "culture",
          "sentiment": "bullish",
          "sources": [
            "매일경제 문화·라이프"
          ],
          "url": "https://www.mk.co.kr/news/culture/12224398",
          "publishedAt": "2026-12-02T23:01:09.261554+00:00",
          "publishedAtYmd": "2026-12-02",
          "articleCount": 1
        },
        {
          "id": "4235a326-59b7-4dd6-86c0-78d2f7eb6642",
          "title": "북촌·서촌, 올해 9월까지 역대 최고 매출",
          "brief": "쿠시먼앤드웨이크필드 코리아에 따르면 북촌·서촌은 올해 9월까지 역대 최고 매출을 기록했습니다. 두 지역은 음식점·카페 중심에서 패션·뷰티 등 쇼핑 상권으로 바뀌었습니다.",
          "memoTone": "mint",
          "channel": "commercial_trend",
          "topic": "commercial_trend",
          "sentiment": "bullish",
          "sources": [
            "아시아경제 부동산"
          ],
          "url": "https://view.asiae.co.kr/article/2026120823402351381",
          "publishedAt": "2026-12-08T21:00:00+00:00",
          "publishedAtYmd": "2026-12-08",
          "articleCount": 1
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
          "title": "문정동 대형 브랜드 임대형 빌딩",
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
        "DC-GEN2-05": "한남동에서 지하철역 도보 5분 거리의 사옥형 빌딩으로 자주식 주차 5대 이상을 갖췄습니다. 전 층 명도 완료로 잔금 후 즉시 입주할 수 있습니다.",
        "DC-GEN2-06": "대로변 코너 빌딩으로 1층에 금융기관이 입점하고 상층부에 전문직 법인이 입주해 있습니다. 현재 월 임대료는 4,900만원대입니다.",
        "DC-GEN2-07": "2020년대 로비를 리모델링한 여의도권 대로변 오피스로 지상층에 금융사와 대기업 계열사가 입주해 있습니다. 현재 월 임대료는 1억원대이며 주차는 30대 이상입니다."
      },
      "clusterUsedFallback": false,
      "modelSlug": "gpt-6.1-terra",
      "latencyMs": 50605,
      "warnings": [
        "이슈 #2: 카드 글자 수 예산(제목 44자·해설 96자)을 넘어 완결된 문장으로 압축했습니다."
      ],
      "oracles": [
        {
          "id": "NL-OR-01",
          "label": "실수집 뉴스 + 실 LLM 클러스터링 직출 · 채널 비중복",
          "passed": true,
          "detail": "gpt-6.1-terra 실시간 생성 · 이슈 5건(3~5건 가변허용) (50605ms)",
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
      "issueDate": "2026-12-13",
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
          "id": "880dac3f-5814-41cd-b556-50ea66140cb7",
          "title": "연준 금리 올리자 리츠주 흔들…배당 매력까지 약해지나",
          "summary": "연준의 금리 인상에 리츠주가 흔들리며 배당 매력 약화 가능성이 제기됐습니다. 리츠는 부동산을 매입·개발해 임대수익과 자산운용 수익 등을 배당하며, 상업용 부동산 공실률도 투자심리에 영향을 미칩니다.",
          "source": "경제·업계 보도",
          "url": "https://www.pinpointnews.co.kr/news/articleView.html?idxno=513045",
          "publishedAt": "2026-12-10T07:18:00+00:00",
          "channel": "economy_finance",
          "fetchOrigin": "supabase_db"
        },
        {
          "id": "967693ef-7d4c-4ac0-a2eb-77c48c3a39ff",
          "title": "한국, 높은 취득·상속세에 재산 세수 비중 OECD 1위",
          "summary": "한국은 OECD 회원국 중 전체 세수에서 재산 관련 세금이 차지하는 비중이 3년 연속 가장 높았습니다. 재산 관련 세금에는 취득세·증권거래세 등 거래세와 상속·증여세가 포함됐습니다.",
          "source": "매일경제 경제",
          "url": "https://www.mk.co.kr/news/economy/12233054",
          "publishedAt": "2026-12-13T08:33:14+00:00",
          "channel": "tax_wealth",
          "fetchOrigin": "supabase_db"
        },
        {
          "id": "1c6dc45b-520d-42a7-912b-a147c181c8cc",
          "title": "서울 성수동에 11층 IT 업무시설 들어선다…용적률 560% 적용",
          "summary": "서울 성동구 성수동2가에 지상 11층 IT 업무시설이 들어섭니다. 서울시는 1289㎡ 부지의 계획 변경안을 조건부 가결했으며, 용적률 560%가 적용됩니다.",
          "source": "파이낸셜뉴스 부동산",
          "url": "https://www.fnnews.com/news/202612040924108159",
          "publishedAt": "2026-12-04T23:01:33.689173+00:00",
          "channel": "real_estate",
          "fetchOrigin": "supabase_db"
        },
        {
          "id": "5b7687ea-100f-4a4a-899c-d14070ff1e87",
          "title": "성수동 '무신사 메가스토어' 5개 층 공사…쿠시먼, 예산 10% 아꼈다",
          "summary": "쿠시먼앤드웨이크필드 코리아는 무신사 메가스토어 성수의 프로젝트관리를 맡아 설계변경 검토 등을 통해 예산 대비 10% 비용을 절감했다고 10일 밝혔습니다. 지난 4월 개점한 매장은 지하 1층~지상 4층, 연면적 약 6611㎡ 규모입니다.",
          "source": "아시아경제 부동산",
          "url": "https://view.asiae.co.kr/article/2026121016312988755",
          "publishedAt": "2026-12-10T07:55:15+00:00",
          "channel": "commercial_trend",
          "fetchOrigin": "supabase_db"
        },
        {
          "id": "c5d5f83f-67b4-4378-8aa8-8e9177f58fae",
          "title": "10월 서울 오피스빌딩 거래액 12배 뛰어...대형 거래 영향",
          "summary": "10월 서울 오피스빌딩 거래액이 대형 거래 영향으로 전월보다 12배 뛰었습니다. 4230억원에 매각된 삼성동 브이플렉스가 거래액의 48%를 차지했고, 삼성물산은 압구정 하이마트를 2000억원에 매입했습니다.",
          "source": "매일경제 부동산",
          "url": "https://www.mk.co.kr/news/realestate/12230794",
          "publishedAt": "2026-12-10T01:55:34+00:00",
          "channel": "real_estate",
          "fetchOrigin": "supabase_db"
        },
        {
          "id": "f7a7e6fa-e34c-4e56-930d-e824c7430b99",
          "title": "블리츠운용, 용산 전자상가 2600억 본PF 마무리…프라임 오피스 착공",
          "summary": "블리츠운용이 용산 전자상가 개발사업의 2600억원 규모 본PF를 마무리하고 프라임 오피스 착공에 나섰습니다. 금융주관은 NH, 시공은 KCC가 맡았습니다.",
          "source": "매일경제 부동산",
          "url": "https://www.mk.co.kr/news/realestate/12225309",
          "publishedAt": "2026-12-03T23:01:15.246664+00:00",
          "channel": "real_estate",
          "fetchOrigin": "supabase_db"
        },
        {
          "id": "1c1c9680-a168-4a6e-969d-4b355750f0a1",
          "title": "휴먼타운 2.0 특별건축구역(중구 신당동 432-173) 관련 서류",
          "summary": "중구 신당동 432-173 일대 약 5만1,448㎡가 휴먼타운 2.0 특별건축구역으로 지정됐습니다. 조경·건폐율·용적률 등이 조건부 완화되며, 지정 후 3년간 성과를 모니터링해 지속 여부를 결정합니다.",
          "source": "서울시 도시계획 공식",
          "url": "https://news.seoul.go.kr/citybuild/archives/544593",
          "publishedAt": "2026-12-10T02:13:09+00:00",
          "channel": "real_estate",
          "fetchOrigin": "supabase_db"
        },
        {
          "id": "c95b14a6-9ed1-4fa8-af13-e5acfd5e8a17",
          "title": "휴먼타운2.0 특별건축구역(신영동) 관련 서류",
          "summary": "자료는 서울 종로구 신영동 특별건축구역의 위치와 지정 배경, 개발 계획을 담았습니다. 특례적용계획서와 디자인 가이드라인을 참고해 자치구 심의를 신청하라는 안내와 관련 서류가 포함됐습니다.",
          "source": "서울시 도시계획 공식",
          "url": "https://news.seoul.go.kr/citybuild/archives/544556",
          "publishedAt": "2026-12-09T05:50:00+00:00",
          "channel": "real_estate",
          "fetchOrigin": "supabase_db"
        }
      ],
      "monthlyCharts": [],
      "headline": "연준 금리 인상에 리츠 배당 매력 약화 우려",
      "briefingBody": "• 미 연준의 금리 인상에 리츠주가 흔들렸습니다.\n• 한국의 재산 관련 세수 비중은 OECD 3년 연속 1위였습니다.\n• 성수동2가 IT 업무시설에 용적률 560%가 적용됩니다.",
      "unitIssues": [
        {
          "id": "880dac3f-5814-41cd-b556-50ea66140cb7",
          "title": "연준 금리 인상에 리츠주 흔들·배당 매력 약화 우려",
          "brief": "미국 연준의 금리 인상에 리츠주가 흔들리며 배당 매력 약화 가능성이 제기됐습니다. 상업용 부동산 공실률도 리츠 투자심리에 영향을 미칩니다.",
          "memoTone": "amber",
          "channel": "economy_finance",
          "topic": "finance",
          "sentiment": "bearish",
          "sources": [
            "경제·업계 보도"
          ],
          "url": "https://www.pinpointnews.co.kr/news/articleView.html?idxno=513045",
          "publishedAt": "2026-12-10T07:18:00+00:00",
          "publishedAtYmd": "2026-12-10",
          "articleCount": 1
        },
        {
          "id": "967693ef-7d4c-4ac0-a2eb-77c48c3a39ff",
          "title": "한국 재산 관련 세수 비중 OECD 3년 연속 1위",
          "brief": "한국은 전체 세수에서 재산 관련 세금이 차지하는 비중이 OECD 회원국 중 3년 연속 가장 높았습니다. 재산 관련 세금에는 취득세 등 거래세와 상속·증여세가 포함됩니다.",
          "memoTone": "peach",
          "channel": "tax_wealth",
          "topic": "tax",
          "sentiment": "bearish",
          "sources": [
            "매일경제 경제"
          ],
          "url": "https://www.mk.co.kr/news/economy/12233054",
          "publishedAt": "2026-12-13T08:33:14+00:00",
          "publishedAtYmd": "2026-12-13",
          "articleCount": 1
        },
        {
          "id": "1c6dc45b-520d-42a7-912b-a147c181c8cc",
          "title": "성수동 지상 11층 IT 업무시설, 용적률 560% 적용",
          "brief": "서울 성수동2가에 용적률 560%를 적용한 지상 11층 IT 업무시설이 들어섭니다. 서울시는 1,289㎡ 부지의 계획 변경안을 조건부 가결했습니다.",
          "memoTone": "sky",
          "channel": "real_estate",
          "topic": "development",
          "sentiment": "bullish",
          "sources": [
            "파이낸셜뉴스 부동산"
          ],
          "url": "https://www.fnnews.com/news/202612040924108159",
          "publishedAt": "2026-12-04T23:01:33.689173+00:00",
          "publishedAtYmd": "2026-12-04",
          "articleCount": 1
        },
        {
          "id": "5b7687ea-100f-4a4a-899c-d14070ff1e87",
          "title": "무신사 메가스토어 성수, 매장 조성 비용 예산 대비 10% 절감",
          "brief": "쿠시먼은 무신사 메가스토어 성수의 매장 조성 비용을 예산 대비 10% 절감했다고 밝혔습니다. 설계변경 등을 검토했으며 매장은 지하 1층부터 지상 4층까지입니다.",
          "memoTone": "mint",
          "channel": "commercial_trend",
          "topic": "commercial_trend",
          "sentiment": "bullish",
          "sources": [
            "아시아경제 부동산"
          ],
          "url": "https://view.asiae.co.kr/article/2026121016312988755",
          "publishedAt": "2026-12-10T07:55:15+00:00",
          "publishedAtYmd": "2026-12-10",
          "articleCount": 1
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
        "DC-GEN2-02": "서교동 임대빌딩은 외관을 개선했으며 2층은 공실입니다. 현재 월 임대료는 2,100만원대로, 공실 기간의 이자와 관리비 부담을 감안하셔야 합니다."
      },
      "clusterUsedFallback": false,
      "modelSlug": "gpt-6.1-terra",
      "latencyMs": 28065,
      "warnings": [],
      "oracles": [
        {
          "id": "NL-OR-01",
          "label": "실수집 뉴스 + 실 LLM 클러스터링 직출 · 채널 비중복",
          "passed": true,
          "detail": "gpt-6.1-terra 실시간 생성 · 이슈 4건(3~5건 가변허용) (28065ms)",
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
      "issueDate": "2026-12-13",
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
          "id": "1c1c9680-a168-4a6e-969d-4b355750f0a1",
          "title": "휴먼타운 2.0 특별건축구역(중구 신당동 432-173) 관련 서류",
          "summary": "중구 신당동 432-173 일대 약 5만1,448㎡가 휴먼타운 2.0 특별건축구역으로 지정됐습니다. 조경·건폐율·용적률 등이 조건부 완화되며, 지정 후 3년간 성과를 모니터링해 지속 여부를 결정합니다.",
          "source": "서울시 도시계획 공식",
          "url": "https://news.seoul.go.kr/citybuild/archives/544593",
          "publishedAt": "2026-12-10T02:13:09+00:00",
          "channel": "real_estate",
          "fetchOrigin": "supabase_db"
        },
        {
          "id": "b8b46a7e-dc53-4f81-b8fd-116bd229143f",
          "title": "한은 금통위원 “높은 불확실성 아래 양날의 검”…점도표 개선 필요성 검토",
          "summary": "한국은행 금융통화위원회가 기준금리 전망치를 공개하는 점도표 제도의 개선 필요성을 검토하고 있다. 경제 불확실성이 커진 상황에서 점도표가 시장 기대를 안정시키는 역할을 할 수 있지만..",
          "source": "매일경제 경제",
          "url": "https://www.mk.co.kr/news/economy/12227864",
          "publishedAt": "2026-12-07T06:56:38+00:00",
          "channel": "economy_finance",
          "fetchOrigin": "supabase_db"
        },
        {
          "id": "live-RywELe9Q6kiHhhGH",
          "title": "'선 해외·후 국내' …K패션·뷰티 달리진 영토 확장법",
          "summary": "지난해 서울 삼청동에 첫 플래그십 스토어를 연 데 이어 올리브영 주요 관광 상권 매장과 면세점 입점을... 오프라인 리테일로 유통망을 확장했다. 국내에서도 올리브영 온라인몰 입점과 성수동 팝업스토어 운영 등을...",
          "source": "뉴스웨이",
          "url": "https://www.newsway.co.kr/news/view?ud=2026112610581749766",
          "publishedAt": "2026-11-26T07:24:00.000Z",
          "channel": "commercial_trend",
          "fetchOrigin": "naver_api"
        },
        {
          "id": "report-f2121abc-6843-42b6-ad00-852fbe82aa54",
          "title": "‘스테이트타워 남산’ 매각, KIC 지방이전이 변수로 [시그널]",
          "summary": "스테이트타워 남산 매각, KIC 지방이전이 변수",
          "source": "서울경제",
          "url": "https://n.news.naver.com/mnews/article/011/0004686572?sid=101",
          "publishedAt": "2026-11-26T09:00:00+09:00",
          "channel": "real_estate",
          "fetchOrigin": "supabase_db"
        },
        {
          "id": "347019c7-9403-40c5-b771-4223752898bd",
          "title": "상업용 부동산 강남 불패신화 균열…중소형 빌딩 매매가 2년새 13% 뚝",
          "summary": "서울 중소형 빌딩 매매가가 2년 새 13% 하락해 강남 불패 신화에 균열이 생겼습니다. 연면적 1만㎡ 이하 빌딩은 대형 프라임 오피스와 달리 ‘꼬마빌딩’으로 불립니다.",
          "source": "서울경제",
          "url": "https://www.sedaily.com/article/20115110?ref=naver",
          "publishedAt": "2026-11-16T20:50:00+00:00",
          "channel": "real_estate",
          "fetchOrigin": "supabase_db"
        },
        {
          "id": "6b98ed2f-c80e-4186-89c0-7d51f549df3b",
          "title": "신사역에 120m 빌딩…풍납동엔 33층 아파트",
          "summary": "신사역에는 120m 빌딩이, 풍납동에는 33층 아파트가 들어설 계획입니다. 서울시는 역세권 개발로 약 1572억원의 현금 공공기여를 확보할 계획이며, 지난 9일 제21차 도시·건축공동위원회를 열어 관련 안건 6건을 다뤘습니다.",
          "source": "매일일보",
          "url": "https://www.m-i.kr/news/articleView.html?idxno=2029733",
          "publishedAt": "2026-12-10T09:38:00+00:00",
          "channel": "real_estate",
          "fetchOrigin": "supabase_db"
        },
        {
          "id": "c95b14a6-9ed1-4fa8-af13-e5acfd5e8a17",
          "title": "휴먼타운2.0 특별건축구역(신영동) 관련 서류",
          "summary": "자료는 서울 종로구 신영동 특별건축구역의 위치와 지정 배경, 개발 계획을 담았습니다. 특례적용계획서와 디자인 가이드라인을 참고해 자치구 심의를 신청하라는 안내와 관련 서류가 포함됐습니다.",
          "source": "서울시 도시계획 공식",
          "url": "https://news.seoul.go.kr/citybuild/archives/544556",
          "publishedAt": "2026-12-09T05:50:00+00:00",
          "channel": "real_estate",
          "fetchOrigin": "supabase_db"
        },
        {
          "id": "033b959e-d9a1-456c-b670-7cae44ad4a15",
          "title": "휴먼타운 2.0 특별건축구역(망우동 127-37번지 일대) 관련 서류",
          "summary": "망우동 127-37번지 일대가 휴먼타운 2.0 특별건축구역으로 지정됐습니다. 조경·건폐율·용적률·공지 완화 특례가 적용되며, 3년 운영 후 평가를 거쳐 지속 여부를 결정합니다.",
          "source": "서울시 도시계획 공식",
          "url": "https://news.seoul.go.kr/citybuild/archives/544580",
          "publishedAt": "2026-12-10T01:47:06+00:00",
          "channel": "real_estate",
          "fetchOrigin": "supabase_db"
        }
      ],
      "monthlyCharts": [
        {
          "id": "ybd-molit_tx_price_trend",
          "regionKey": "ybd",
          "regionLabel": "영등포구(여의도 포함)",
          "chartType": "molit_tx_price_trend",
          "title": "영등포구(여의도 포함) 통건물 월별 실거래량 · 연면적 평당가 중앙값",
          "subtitle": "막대: 월 거래건수(건) · 하단: 연면적 평당가 중앙값(만원/평)",
          "authorityLabel": "국토교통부 실거래가 공개시스템 (통건물 연면적 평당가 중앙값 · 3건 미만 미산출)",
          "asOf": "2026-10 마감 · 2026-11 신고 집계 중",
          "unit": "건",
          "secondaryUnit": "만원/평",
          "highlightMetric": {
            "label": "최근 마감월(10월) 실거래 요약",
            "value": "6건 · 연면적 평당 2,528만 원(중앙값)",
            "deltaText": "전월(9월) 대비 -1건 · 11월(잠정) 4건 집계 중",
            "tone": "neutral"
          },
          "series": [
            {
              "label": "6월",
              "primaryValue": 9,
              "secondaryValue": 6132,
              "displayPrimary": "9건",
              "displaySecondary": "6,132만"
            },
            {
              "label": "7월",
              "primaryValue": 11,
              "secondaryValue": 8461,
              "displayPrimary": "11건",
              "displaySecondary": "8,461만"
            },
            {
              "label": "8월",
              "primaryValue": 6,
              "secondaryValue": 3106,
              "displayPrimary": "6건",
              "displaySecondary": "3,106만"
            },
            {
              "label": "9월",
              "primaryValue": 7,
              "secondaryValue": 3638,
              "displayPrimary": "7건",
              "displaySecondary": "3,638만"
            },
            {
              "label": "10월",
              "primaryValue": 6,
              "secondaryValue": 2528,
              "displayPrimary": "6건",
              "displaySecondary": "2,528만"
            },
            {
              "label": "11월(잠정)",
              "primaryValue": 4,
              "secondaryValue": 2165,
              "displayPrimary": "4건",
              "displaySecondary": "2,165만"
            }
          ],
          "buyerImplication": "영등포·여의도 통건물 실거래가 10월 마감 기준 6건 체결되었습니다. 표본이 적어 거래 건물의 입지·규모에 따라 월별 중앙값 변동이 클 수 있으며, 3건 미만 월은 중앙값을 표시하지 않습니다.",
          "isPlaceholder": false,
          "sourceMode": "public_db",
          "completenessStatus": "complete",
          "isProvisional": true
        },
        {
          "id": "ybd-bok_loan_rate_cap_spread",
          "regionKey": "ybd",
          "regionLabel": "여의도권(YBD)",
          "chartType": "bok_loan_rate_cap_spread",
          "title": "기업 신규 대출금리 추이 vs 영등포·여의도 참고 수익률",
          "subtitle": "한국은행 예금은행 기업대출금리(신규취급액, 전국 연 %) 공식 추이와 당사 권역 참고 수익률(총임대료 기준) 비교",
          "authorityLabel": "기업대출금리: 한국은행 ECOS 예금은행 신규취급액(26.10 공식) | 참고 수익률: 당사 권역 예시(총임대료 기준 · 공식 통계 아님)",
          "asOf": "26.10",
          "unit": "%",
          "highlightMetric": {
            "label": "전국 기업 신규 대출금리(26.10) · 영등포·여의도 참고 수익률",
            "value": "대출금리 연 4.55% · 참고 수익률 연 4.30%",
            "deltaText": "기업대출금리가 참고 수익률보다 0.25%p 높음 (총임대료 기준·동봉 매물과 무관)",
            "tone": "neutral"
          },
          "series": [
            {
              "label": "26.05",
              "primaryValue": 4.13,
              "displayPrimary": "연 4.13%"
            },
            {
              "label": "26.06",
              "primaryValue": 4.27,
              "displayPrimary": "연 4.27%"
            },
            {
              "label": "26.07",
              "primaryValue": 4.2,
              "displayPrimary": "연 4.20%"
            },
            {
              "label": "26.08",
              "primaryValue": 4.3,
              "displayPrimary": "연 4.30%"
            },
            {
              "label": "26.09",
              "primaryValue": 4.49,
              "displayPrimary": "연 4.49%"
            },
            {
              "label": "26.10",
              "primaryValue": 4.55,
              "displayPrimary": "연 4.55%"
            }
          ],
          "referenceLine": {
            "label": "영등포·여의도 권역 참고 기대수익률 (당사 예시 · 총임대료 기준)",
            "value": 4.3,
            "displayValue": "연 4.30%"
          },
          "buyerImplication": "당사 참고 예시 기준 오피스 수익률(연 4.3%, 총임대료 기준·공실/운영비 미차감)이 대출금리(연 4.55%)보다 0.25%p 낮습니다. 실제 시장 평균이나 개별 매물 수익률이 아니므로 금융기관 견적과 매물 실사로 확인하시기 바랍니다.",
          "isPlaceholder": false,
          "sourceMode": "public_db"
        }
      ],
      "headline": "중구 약 5만 1,448㎡ 특별건축구역 지정",
      "briefingBody": "• 신당동 지정 구역의 건폐율·용적률은 조건부 완화됩니다.\n• 금통위가 점도표 개선을 검토하나 양면성도 지적됐습니다.\n• K패션·뷰티 브랜드는 삼청동과 성수동에 매장을 넓혔습니다.",
      "unitIssues": [
        {
          "id": "1c1c9680-a168-4a6e-969d-4b355750f0a1",
          "title": "신당동 5만 1,448㎡ 휴먼타운 2.0 특별건축구역 지정",
          "brief": "중구 신당동 432-173 일대 약 5만 1,448㎡가 휴먼타운 2.0 특별건축구역으로 지정됐습니다. 건폐율·용적률 등은 조건부 완화됩니다.",
          "memoTone": "sky",
          "channel": "real_estate",
          "topic": "policy",
          "sentiment": "bullish",
          "sources": [
            "서울시 도시계획 공식"
          ],
          "url": "https://news.seoul.go.kr/citybuild/archives/544593",
          "publishedAt": "2026-12-10T02:13:09+00:00",
          "publishedAtYmd": "2026-12-10",
          "articleCount": 1
        },
        {
          "id": "b8b46a7e-dc53-4f81-b8fd-116bd229143f",
          "title": "한국은행 금통위, 기준금리 전망 점도표 개선 검토",
          "brief": "한국은행 금융통화위원회가 기준금리 전망치를 공개하는 점도표의 개선 필요성을 검토합니다. 시장 기대를 안정시킬 수 있지만 불확실성 속 양면성도 지적됐습니다.",
          "memoTone": "amber",
          "channel": "economy_finance",
          "topic": "finance",
          "sentiment": "neutral",
          "sources": [
            "매일경제 경제"
          ],
          "url": "https://www.mk.co.kr/news/economy/12227864",
          "publishedAt": "2026-12-07T06:56:38+00:00",
          "publishedAtYmd": "2026-12-07",
          "articleCount": 1
        },
        {
          "id": "live-RywELe9Q6kiHhhGH",
          "title": "K패션·뷰티, 삼청동·성수동으로 국내 매장 확대",
          "brief": "K패션·뷰티 브랜드들이 삼청동 플래그십과 성수동 팝업스토어 등으로 국내 시장을 넓혔습니다. 올리브영 주요 관광 상권 매장과 면세점 입점도 국내 유통망의 일부입니다.",
          "memoTone": "mint",
          "channel": "commercial_trend",
          "topic": "commercial_trend",
          "sentiment": "neutral",
          "sources": [
            "뉴스웨이"
          ],
          "url": "https://www.newsway.co.kr/news/view?ud=2026112610581749766",
          "publishedAt": "2026-11-26T07:24:00.000Z",
          "publishedAtYmd": "2026-11-26",
          "articleCount": 1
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
          "title": "문정동 대형 브랜드 임대형 빌딩",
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
        "DC-GEN2-07": "2020년대 로비를 리모델링한 여의도권 대로변 오피스로 지상층에 금융사와 대기업 계열사가 입주해 있습니다. 현재 월 임대료는 1억원대이며, 상세 자료는 CA 체결 후 제공합니다.",
        "DC-GEN2-06": "대로변 코너에 1층 금융기관이 입점한 임대형 빌딩입니다. 상층부에는 전문직 법인이 입주해 있으며 현재 월 임대료는 4,900만원대입니다."
      },
      "clusterUsedFallback": false,
      "modelSlug": "gpt-6.1-terra",
      "latencyMs": 45684,
      "warnings": [
        "이슈 #1: 카드 글자 수 예산(제목 44자·해설 96자)을 넘어 완결된 문장으로 압축했습니다."
      ],
      "oracles": [
        {
          "id": "NL-OR-01",
          "label": "실수집 뉴스 + 실 LLM 클러스터링 직출 · 채널 비중복",
          "passed": true,
          "detail": "gpt-6.1-terra 실시간 생성 · 이슈 3건(3~5건 가변허용) (45684ms)",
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
      "issueDate": "2026-12-13",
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
          "id": "880dac3f-5814-41cd-b556-50ea66140cb7",
          "title": "연준 금리 올리자 리츠주 흔들…배당 매력까지 약해지나",
          "summary": "연준의 금리 인상에 리츠주가 흔들리며 배당 매력 약화 가능성이 제기됐습니다. 리츠는 부동산을 매입·개발해 임대수익과 자산운용 수익 등을 배당하며, 상업용 부동산 공실률도 투자심리에 영향을 미칩니다.",
          "source": "경제·업계 보도",
          "url": "https://www.pinpointnews.co.kr/news/articleView.html?idxno=513045",
          "publishedAt": "2026-12-10T07:18:00+00:00",
          "channel": "economy_finance",
          "fetchOrigin": "supabase_db"
        },
        {
          "id": "967693ef-7d4c-4ac0-a2eb-77c48c3a39ff",
          "title": "한국, 높은 취득·상속세에 재산 세수 비중 OECD 1위",
          "summary": "한국은 OECD 회원국 중 전체 세수에서 재산 관련 세금이 차지하는 비중이 3년 연속 가장 높았습니다. 재산 관련 세금에는 취득세·증권거래세 등 거래세와 상속·증여세가 포함됐습니다.",
          "source": "매일경제 경제",
          "url": "https://www.mk.co.kr/news/economy/12233054",
          "publishedAt": "2026-12-13T08:33:14+00:00",
          "channel": "tax_wealth",
          "fetchOrigin": "supabase_db"
        },
        {
          "id": "1c6dc45b-520d-42a7-912b-a147c181c8cc",
          "title": "서울 성수동에 11층 IT 업무시설 들어선다…용적률 560% 적용",
          "summary": "서울 성동구 성수동2가에 지상 11층 IT 업무시설이 들어섭니다. 서울시는 1289㎡ 부지의 계획 변경안을 조건부 가결했으며, 용적률 560%가 적용됩니다.",
          "source": "파이낸셜뉴스 부동산",
          "url": "https://www.fnnews.com/news/202612040924108159",
          "publishedAt": "2026-12-04T23:01:33.689173+00:00",
          "channel": "real_estate",
          "fetchOrigin": "supabase_db"
        },
        {
          "id": "450a353b-67f7-4a34-aa4e-bebd71781684",
          "title": "해체 앞둔 ‘58년 부잣집’ 깜짝공개…2주간 수천 명 몰려 확인한 것은 [슬기로운 소비생활]",
          "summary": "시한부라 더 아름다운 공간의 체험 마케팅광화문 정부청사와 오피스가 가까운 서울 경희궁길(내수동 110번지) 골목 안에 숨어있는 한 주택에 방문객들이 삼삼오오 모여들었다. 무려 58..",
          "source": "매일경제 문화·라이프",
          "url": "https://www.mk.co.kr/news/culture/12224398",
          "publishedAt": "2026-12-02T23:01:09.261554+00:00",
          "channel": "culture_lifestyle",
          "fetchOrigin": "supabase_db"
        },
        {
          "id": "5b7687ea-100f-4a4a-899c-d14070ff1e87",
          "title": "성수동 '무신사 메가스토어' 5개 층 공사…쿠시먼, 예산 10% 아꼈다",
          "summary": "쿠시먼앤드웨이크필드 코리아는 무신사 메가스토어 성수의 프로젝트관리를 맡아 설계변경 검토 등을 통해 예산 대비 10% 비용을 절감했다고 10일 밝혔습니다. 지난 4월 개점한 매장은 지하 1층~지상 4층, 연면적 약 6611㎡ 규모입니다.",
          "source": "아시아경제 부동산",
          "url": "https://view.asiae.co.kr/article/2026121016312988755",
          "publishedAt": "2026-12-10T07:55:15+00:00",
          "channel": "commercial_trend",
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
          "fetchOrigin": "supabase_db"
        },
        {
          "id": "347019c7-9403-40c5-b771-4223752898bd",
          "title": "상업용 부동산 강남 불패신화 균열…중소형 빌딩 매매가 2년새 13% 뚝",
          "summary": "서울 중소형 빌딩 매매가가 2년 새 13% 하락해 강남 불패 신화에 균열이 생겼습니다. 연면적 1만㎡ 이하 빌딩은 대형 프라임 오피스와 달리 ‘꼬마빌딩’으로 불립니다.",
          "source": "서울경제",
          "url": "https://www.sedaily.com/article/20115110?ref=naver",
          "publishedAt": "2026-11-16T20:50:00+00:00",
          "channel": "real_estate",
          "fetchOrigin": "supabase_db"
        },
        {
          "id": "1b0e9709-9904-41f6-8acf-cd73d90a1900",
          "title": "“큰손들 뭉칫돈 몰렸다”…서울 오피스 한 달 새 2.3조 거래",
          "summary": "지난 10월 서울 오피스 시장에서 2조3000억원이 넘는 거래가 이뤄졌습니다. 거래대금의 90% 이상은 도심과 강남권역에 집중됐고, 300억원 이상 대형 거래가 대부분을 차지했습니다.",
          "source": "매일경제 부동산",
          "url": "https://www.mk.co.kr/news/realestate/12227507",
          "publishedAt": "2026-12-07T01:06:25+00:00",
          "channel": "real_estate",
          "fetchOrigin": "supabase_db"
        }
      ],
      "monthlyCharts": [
        {
          "id": "seongsu-molit_tx_price_trend",
          "regionKey": "seongsu",
          "regionLabel": "성수·성동 권역",
          "chartType": "molit_tx_price_trend",
          "title": "성수·성동 통건물 월별 실거래량 · 연면적 평당가 중앙값",
          "subtitle": "막대: 월 거래건수(건) · 하단: 연면적 평당가 중앙값(만원/평)",
          "authorityLabel": "국토교통부 실거래가 공개시스템 (통건물 연면적 평당가 중앙값 · 3건 미만 미산출)",
          "asOf": "2026-10 마감 · 2026-11 신고 집계 중",
          "unit": "건",
          "secondaryUnit": "만원/평",
          "highlightMetric": {
            "label": "최근 마감월(10월) 실거래 요약",
            "value": "4건 · 연면적 평당 3,529만 원(중앙값)",
            "deltaText": "전월(9월) 대비 -12건 · 11월(잠정) 7건 집계 중",
            "tone": "neutral"
          },
          "series": [
            {
              "label": "6월",
              "primaryValue": 23,
              "secondaryValue": 3878,
              "displayPrimary": "23건",
              "displaySecondary": "3,878만"
            },
            {
              "label": "7월",
              "primaryValue": 13,
              "secondaryValue": 8178,
              "displayPrimary": "13건",
              "displaySecondary": "8,178만"
            },
            {
              "label": "8월",
              "primaryValue": 17,
              "secondaryValue": 4433,
              "displayPrimary": "17건",
              "displaySecondary": "4,433만"
            },
            {
              "label": "9월",
              "primaryValue": 16,
              "secondaryValue": 3578,
              "displayPrimary": "16건",
              "displaySecondary": "3,578만"
            },
            {
              "label": "10월",
              "primaryValue": 4,
              "secondaryValue": 3529,
              "displayPrimary": "4건",
              "displaySecondary": "3,529만"
            },
            {
              "label": "11월(잠정)",
              "primaryValue": 7,
              "secondaryValue": 3892,
              "displayPrimary": "7건",
              "displaySecondary": "3,892만"
            }
          ],
          "buyerImplication": "성수·성동 통건물 실거래가 10월 마감 기준 4건 체결되었습니다. 표본이 적어 거래 건물의 입지·규모에 따라 월별 중앙값 변동이 클 수 있으며, 3건 미만 월은 중앙값을 표시하지 않습니다.",
          "isPlaceholder": false,
          "sourceMode": "public_db",
          "completenessStatus": "complete",
          "isProvisional": true
        },
        {
          "id": "seongsu-bok_loan_rate_cap_spread",
          "regionKey": "seongsu",
          "regionLabel": "성수·성동 권역",
          "chartType": "bok_loan_rate_cap_spread",
          "title": "기업 신규 대출금리 추이 vs 성수·성동 참고 수익률",
          "subtitle": "한국은행 예금은행 기업대출금리(신규취급액, 전국 연 %) 공식 추이와 당사 권역 참고 수익률(총임대료 기준) 비교",
          "authorityLabel": "기업대출금리: 한국은행 ECOS 예금은행 신규취급액(26.10 공식) | 참고 수익률: 당사 권역 예시(총임대료 기준 · 공식 통계 아님)",
          "asOf": "26.10",
          "unit": "%",
          "highlightMetric": {
            "label": "전국 기업 신규 대출금리(26.10) · 성수·성동 참고 수익률",
            "value": "대출금리 연 4.55% · 참고 수익률 연 4.20%",
            "deltaText": "기업대출금리가 참고 수익률보다 0.35%p 높음 (총임대료 기준·동봉 매물과 무관)",
            "tone": "neutral"
          },
          "series": [
            {
              "label": "26.05",
              "primaryValue": 4.13,
              "displayPrimary": "연 4.13%"
            },
            {
              "label": "26.06",
              "primaryValue": 4.27,
              "displayPrimary": "연 4.27%"
            },
            {
              "label": "26.07",
              "primaryValue": 4.2,
              "displayPrimary": "연 4.20%"
            },
            {
              "label": "26.08",
              "primaryValue": 4.3,
              "displayPrimary": "연 4.30%"
            },
            {
              "label": "26.09",
              "primaryValue": 4.49,
              "displayPrimary": "연 4.49%"
            },
            {
              "label": "26.10",
              "primaryValue": 4.55,
              "displayPrimary": "연 4.55%"
            }
          ],
          "referenceLine": {
            "label": "성수·성동 권역 참고 기대수익률 (당사 예시 · 총임대료 기준)",
            "value": 4.2,
            "displayValue": "연 4.20%"
          },
          "buyerImplication": "당사 참고 예시 기준 권역 수익률(연 4.2%, 총임대료 기준·공실/운영비 미차감)이 기업대출금리(연 4.55%)보다 0.35%p 낮습니다. 보유 건물의 실제 임대수입에서 공실 손실과 운영비를 차감한 뒤 대출 재약정 금리와 이자 부담을 기준으로 확인하시기 바랍니다.",
          "isPlaceholder": false,
          "sourceMode": "public_db"
        }
      ],
      "headline": "연준 금리 인상의 여파",
      "briefingBody": "• 연준 금리 인상에 리츠주가 흔들렸습니다.\n• 한국 재산 관련 세수 비중은 OECD 3년 연속 1위였습니다.\n• 성수동2가 IT 업무시설 계획에 용적률 560%가 적용됩니다.",
      "unitIssues": [
        {
          "id": "880dac3f-5814-41cd-b556-50ea66140cb7",
          "title": "연준 금리 인상에 리츠주 흔들, 배당 매력 약화 우려",
          "brief": "연준의 금리 인상에 리츠주가 흔들리며 배당 매력이 약해질 가능성이 제기됐습니다. 상업용 부동산 공실률도 리츠 투자심리에 영향을 미칩니다.",
          "memoTone": "amber",
          "channel": "economy_finance",
          "topic": "finance",
          "sentiment": "bearish",
          "sources": [
            "경제·업계 보도"
          ],
          "url": "https://www.pinpointnews.co.kr/news/articleView.html?idxno=513045",
          "publishedAt": "2026-12-10T07:18:00+00:00",
          "publishedAtYmd": "2026-12-10",
          "articleCount": 1
        },
        {
          "id": "967693ef-7d4c-4ac0-a2eb-77c48c3a39ff",
          "title": "한국 재산 관련 세수 비중 OECD 3년 연속 1위",
          "brief": "한국의 전체 세수 중 재산 관련 세금 비중이 OECD 회원국에서 3년 연속 가장 높았습니다. 재산 관련 세금에는 취득세·증권거래세 같은 거래세와 상속·증여세가 포함됩니다.",
          "memoTone": "peach",
          "channel": "tax_wealth",
          "topic": "tax",
          "sentiment": "bearish",
          "sources": [
            "매일경제 경제"
          ],
          "url": "https://www.mk.co.kr/news/economy/12233054",
          "publishedAt": "2026-12-13T08:33:14+00:00",
          "publishedAtYmd": "2026-12-13",
          "articleCount": 1
        },
        {
          "id": "1c6dc45b-520d-42a7-912b-a147c181c8cc",
          "title": "성수동2가 지상 11층 IT 업무시설, 용적률 560%",
          "brief": "서울시가 성수동2가 지상 11층 IT 업무시설 계획 변경안을 조건부 가결했습니다. 1,289㎡ 부지에 용적률 560%가 적용됩니다.",
          "memoTone": "sky",
          "channel": "real_estate",
          "topic": "development",
          "sentiment": "bullish",
          "sources": [
            "파이낸셜뉴스 부동산"
          ],
          "url": "https://www.fnnews.com/news/202612040924108159",
          "publishedAt": "2026-12-04T23:01:33.689173+00:00",
          "publishedAtYmd": "2026-12-04",
          "articleCount": 1
        },
        {
          "id": "450a353b-67f7-4a34-aa4e-bebd71781684",
          "title": "경희궁길 58년 된 주택 공개, 2주간 수천 명 방문",
          "brief": "서울 경희궁길의 58년 된 주택이 해체를 앞두고 공개돼 2주간 수천 명이 찾았습니다. 광화문 정부청사와 오피스가 가까운 골목에서 공간 체험 마케팅을 선보였습니다.",
          "memoTone": "lavender",
          "channel": "culture_lifestyle",
          "topic": "culture",
          "sentiment": "bullish",
          "sources": [
            "매일경제 문화·라이프"
          ],
          "url": "https://www.mk.co.kr/news/culture/12224398",
          "publishedAt": "2026-12-02T23:01:09.261554+00:00",
          "publishedAtYmd": "2026-12-02",
          "articleCount": 1
        },
        {
          "id": "5b7687ea-100f-4a4a-899c-d14070ff1e87",
          "title": "쿠시먼, 무신사 성수 매장 조성 비용 예산 대비 10% 절감",
          "brief": "쿠시먼은 무신사 메가스토어 성수의 매장 조성 비용을 예산 대비 10% 절감했다고 밝혔습니다. 설계변경을 검토했으며 매장은 지하 1층부터 지상 4층까지입니다.",
          "memoTone": "mint",
          "channel": "commercial_trend",
          "topic": "commercial_trend",
          "sentiment": "bullish",
          "sources": [
            "아시아경제 부동산"
          ],
          "url": "https://view.asiae.co.kr/article/2026121016312988755",
          "publishedAt": "2026-12-10T07:55:15+00:00",
          "publishedAtYmd": "2026-12-10",
          "articleCount": 1
        }
      ],
      "selectedDeals": [
        {
          "id": "DC-GEN2-04",
          "title": "성수동1가 명도협의 완료 신축부지",
          "address": "성동구 성수동1가",
          "areaSignal": "성동구 성수동1가",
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
        "DC-GEN2-04": "지하철역 도보 4분의 성수동1가 신축부지는 양면 도로 코너의 정방형 대지입니다. 인근 보유 건물의 신축 사업성 비교 사례이며, 준공업지역 용적률 400% 적용은 필지 조건 확인이 필요합니다.",
        "DC-GEN2-01": "대치동 임대 빌딩은 1층 리테일 매장과 상층부 학원·의원이 입주한 지상층이 만실이며 현재 월 임대료는 3,400만원대입니다."
      },
      "clusterUsedFallback": false,
      "modelSlug": "gpt-6.1-terra",
      "latencyMs": 45535,
      "warnings": [
        "글자 수 한도(24자)를 넘어 완결된 문장으로 축약했습니다."
      ],
      "oracles": [
        {
          "id": "NL-OR-01",
          "label": "실수집 뉴스 + 실 LLM 클러스터링 직출 · 채널 비중복",
          "passed": true,
          "detail": "gpt-6.1-terra 실시간 생성 · 이슈 5건(3~5건 가변허용) (45535ms)",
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
