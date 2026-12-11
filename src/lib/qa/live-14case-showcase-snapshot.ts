/**
 * @file src/lib/qa/live-14case-showcase-snapshot.ts
 * @description 실제 뉴스 API + 실제 프로덕션 LLM 파이프라인(allowMock: false) 직출 14종 감사 스냅샷 SSOT.
 * Generated at: 2026-12-11T05:30:52.129Z
 * Command: npx tsx --env-file=.env.local scripts/qa/generate-live-14case-audit-showcase.ts
 */
import type {
  Live14CaseShowcaseDataset,
  LiveShowcaseCaseUnion,
} from "./live-14case-showcase-types";

export const LIVE_14CASE_SHOWCASE_DATASET: Live14CaseShowcaseDataset = {
  "generatedAt": "2026-12-11T05:30:52.129Z",
  "generatorCommand": "npx tsx --env-file=.env.local scripts/qa/generate-live-14case-audit-showcase.ts",
  "modelSlug": "gpt-6.1-terra",
  "liveNewsFetchedCount": 117,
  "naverApiCount": 27,
  "rssCount": 67,
  "dbPoolCount": 33,
  "newsletterCases": [
    {
      "id": "NL-LIVE-D1",
      "category": "newsletter",
      "title": "일간 · 긍정 (강남·서초 핵심 이슈 3선 + 매물 2건)",
      "subtitle": "무차트 3줄 브리핑 · 2단(제목+2문장 해설) 이슈 3선 · 강남·서초 매물 2건 연결",
      "auditFocus": "실시간 수집 뉴스 기반 이슈 3건의 제목↔2문장 해설 단일 논지 호응, 공허한 부제 0건, 표지 제목과 3줄 브리핑·추천 매물 간 권역 정합성 감사",
      "cadence": "daily",
      "toneStance": "positive",
      "voicePreset": "field_broker",
      "audienceRole": "buyer",
      "defaultFontScale": "normal",
      "yearMonthLabel": "2026년 12월 11일(금) 일간호",
      "issueDate": "2026-12-11",
      "monthlyRegion": "gbd",
      "preferredRegions": [
        "강남·서초"
      ],
      "preferredChannels": [
        "real_estate",
        "economy_finance",
        "tax_wealth"
      ],
      "brokerName": "김도윤 대표 공인중개사",
      "brokerOffice": "도윤빌딩중개법인 (강남·서초)",
      "brokerPhone": "02-555-0142",
      "rawCandidateArticles": [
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
          "id": "live-aHR0cDovL3d3dy5maW5z",
          "title": "美 추가 긴축…보험사 자본·수익성 셈법 복잡해진다",
          "summary": "고금리 장기화에 따른 대체투자 자산의 건전성 악화 가능성도 배제하기 어렵다. 미국 상업용 부동산 시장의... 기조가 한국은행의 통화정책에 영향을 미치고 국내 시장금리 상승으로 이어질 경우 기업대출과 부동산...",
          "source": "경제·업계 보도",
          "url": "http://www.fins.co.kr/news/articleView.html?idxno=110884",
          "publishedAt": "2026-12-09T20:00:00.000Z",
          "channel": "economy_finance",
          "fetchOrigin": "naver_api"
        },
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
          "id": "live-aHR0cHM6Ly93d3cubmV3",
          "title": "수서 로즈데일빌딩 오피스·상가 2700억원에 팔렸다",
          "summary": "서울 강남구 수서동 로즈데일빌딩의 오피스·상가 부문이 약 2700억원에 새 주인을 찾았다. 로즈데일빌딩 전경 [사진=쿠시먼앤드웨이크필드(C&W) 코리아] 10일 상업용 부동산 전문기업 '쿠시먼앤드웨이크필드(C&W) 코리아...",
          "source": "경제·업계 보도",
          "url": "https://www.newspim.com/news/view/20261210001248",
          "publishedAt": "2026-12-10T09:15:00.000Z",
          "channel": "real_estate",
          "fetchOrigin": "naver_api"
        },
        {
          "id": "live-aHR0cHM6Ly93d3cucGlu",
          "title": "연준 금리 올리자 리츠주 흔들…배당 매력까지 약해지나",
          "summary": "모아 부동산을 매입하거나 개발하고, 임대수익과 자산운용 수익 등을 배당하는 구조다. 오피스빌딩과... 가능성, 상업용 부동산의 공실률 등도 투자심리에 영향을 미치는 요인이다. 임대료 수입이 안정적으로...",
          "source": "경제·업계 보도",
          "url": "https://www.pinpointnews.co.kr/news/articleView.html?idxno=513045",
          "publishedAt": "2026-12-10T07:18:00.000Z",
          "channel": "real_estate",
          "fetchOrigin": "naver_api"
        },
        {
          "id": "live-aHR0cHM6Ly93d3cuaGFu",
          "title": "강남 꼬마빌딩의 역설…공실에도 건물주는 왜 임대료 못 내릴까 [더 머...",
          "summary": "다양한 임대 인센티브를 관련 법규에 맞게 활용할 필요가 있습니다. 중·상층부 공실은 건축물의 허용 용도와 관련 법규를 고려해 소형 오피스, 콘텐츠 제작 공간, 전문서비스업 등 새로운 임차 수요를 발굴해야 합니다....",
          "source": "한국경제",
          "url": "https://www.hankyung.com/article/202612085975Q",
          "publishedAt": "2026-12-09T21:31:00.000Z",
          "channel": "real_estate",
          "fetchOrigin": "naver_api"
        }
      ],
      "monthlyCharts": [],
      "headline": "오늘 서울 사무용 빌딩 10월 거래액 전월의 12배",
      "briefingBody": "• 10월 서울 사무용 빌딩 거래액이 대형 거래 영향으로 전월보다 12배 뛰었습니다.\n• 미국 추가 긴축에 보험사 투자 자산의 건전성이 우려됩니다.\n• 업무·상업시설 경매 1만건 돌파 속 상가 임대가격지수는 0.02% 내렸습니다.",
      "unitIssues": [
        {
          "id": "c5d5f83f-67b4-4378-8aa8-8e9177f58fae",
          "title": "10월 서울 사무용 빌딩 거래액 전월보다 12배 뛰어",
          "brief": "10월 서울 사무용 빌딩 거래액이 대형 거래 영향으로 전월보다 12배 뛰었습니다. 삼성동 브이플렉스가 4230억원에 팔려 거래액의 48%를 차지했습니다.",
          "memoTone": "amber",
          "channel": "real_estate",
          "topic": "transaction",
          "sentiment": "bullish",
          "sources": [
            "매일경제 부동산"
          ],
          "url": "https://www.mk.co.kr/news/realestate/12230794",
          "publishedAt": "2026-12-10T01:55:34+00:00",
          "publishedAtYmd": "2026-12-10",
          "articleCount": 1
        },
        {
          "id": "live-aHR0cDovL3d3dy5maW5z",
          "title": "미국 추가 긴축에 보험사 투자 자산 건전성 우려",
          "brief": "미국의 추가 긴축과 고금리 장기화로 보험사 투자 자산의 건전성이 나빠질 우려가 있습니다. 국내 시장금리까지 오르면 부동산 대출 이자 부담도 커질 수 있습니다.",
          "memoTone": "sky",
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
          "id": "b3fbef4d-c834-434f-836e-399683e875d0",
          "title": "업무·상업시설 경매 처음으로 1만건 넘어",
          "brief": "업무·상업시설 경매가 처음으로 1만건을 넘었습니다. 한국부동산원에 따르면 전국 일반 상가 공실률은 13.7%이며 상가 임대가격지수는 0.02% 하락했습니다.",
          "memoTone": "mint",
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
        }
      ],
      "selectedDeals": [
        {
          "id": "DC-LIVE-03",
          "title": "언주역 대로변 자주식 주차 사옥",
          "address": "강남구 논현동",
          "areaSignal": "강남구 논현동",
          "assetType": "업무시설",
          "areaLabel": "연면적 465평",
          "price": "160~180억",
          "priceBand": "160~180억",
          "yield": "-",
          "hasIm": true,
          "photoUrl": null
        },
        {
          "id": "DC-LIVE-05",
          "title": "내방역 15m 단독 사옥",
          "address": "서초구 방배동",
          "areaSignal": "서초구 방배동",
          "assetType": "업무시설",
          "areaLabel": "연면적 268평",
          "price": "90~100억",
          "priceBand": "90~100억",
          "yield": "-",
          "hasIm": true,
          "photoUrl": null
        }
      ],
      "dealComments": {
        "DC-LIVE-03": "3~6층은 잔금 시 명도와 입주가 가능해 사옥 이전을 계획하시기에 좋습니다.",
        "DC-LIVE-05": "전층 명도가 완료돼 사옥으로 바로 입주할 수 있어 기존 임차인 명도에 대한 부담을 덜 수 있습니다. 15m 단독 사옥의 가시성과 주차 6대 여건도 방문 고객을 맞기에 좋습니다."
      },
      "clusterUsedFallback": false,
      "modelSlug": "gpt-6.1-terra",
      "latencyMs": 35697,
      "warnings": [],
      "oracles": [
        {
          "id": "NL-OR-01",
          "label": "실수집 뉴스 + 실 LLM 클러스터링 직출",
          "passed": true,
          "detail": "gpt-6.1-terra 실시간 생성 · 이슈 3/3건 (35697ms)",
          "severity": "S0"
        },
        {
          "id": "NL-OR-02",
          "label": "2단(제목+2문장 해설) 일원화 · 공허 부제/말줄임 0건",
          "passed": true,
          "detail": "불필요 부제 0건 · 전 카드 완결 서술어 마감 · 말줄임/짜깁기 0건",
          "severity": "S0"
        },
        {
          "id": "NL-OR-03",
          "label": "한국어 어절 무결성 & 비부동산 노이즈 0건",
          "passed": true,
          "detail": "전 카드 제목 조사/명사 절단 0건 · 증시/빅테크/보험판촉 노이즈 0건",
          "severity": "S0"
        },
        {
          "id": "NL-OR-04",
          "label": "표지 제목 ↔ 3줄 브리핑 ↔ 매물 정합성 (메타 자기소개 0건)",
          "passed": true,
          "detail": "표지 제목 28자(메타소개=false) · 브리핑 3줄 · 매물 2건",
          "severity": "S0"
        },
        {
          "id": "NL-OR-05",
          "label": "주기별 통계 그래프 규칙 (월간만 2선 상단 노출)",
          "passed": true,
          "detail": "일간 무차트(0개) 원칙 준수",
          "severity": "S1"
        },
        {
          "id": "NL-OR-06",
          "label": "연결 매물 블라인드 금지어·OO플레이스홀더 누출 0건",
          "passed": true,
          "detail": "연결 매물 지번·건물명·상호·연락처·OO사옥 잔재 누출 0건",
          "severity": "S0"
        }
      ]
    },
    {
      "id": "NL-LIVE-D2",
      "category": "newsletter",
      "title": "일간 · 중립 (성수·마포 시황 단독 · 추천 매물 0건)",
      "subtitle": "매물 강매 없는 순수 시장 브리핑 · 0건 빈 점선 박스 미노출 편집 디자인",
      "auditFocus": "추천 매물 0건일 때 빈 점선 컨테이너 없이 푸터로 깔끔히 마감되는지, 중립 톤에서 주식·빅테크·특판예금 노이즈가 완전히 배제되었는지 감사",
      "cadence": "daily",
      "toneStance": "neutral",
      "voicePreset": "calm_advisor",
      "audienceRole": "buyer",
      "defaultFontScale": "normal",
      "yearMonthLabel": "2026년 12월 11일(금) 일간호",
      "issueDate": "2026-12-11",
      "monthlyRegion": "seongsu",
      "preferredRegions": [
        "성수·왕십리",
        "홍대·합정·마포"
      ],
      "preferredChannels": [
        "real_estate",
        "commercial_trend",
        "economy_finance"
      ],
      "brokerName": "이서연 대표 공인중개사",
      "brokerOffice": "성수프라임중개사무소",
      "brokerPhone": "02-462-0198",
      "rawCandidateArticles": [
        {
          "id": "feed-aHR0cHM6Ly92aWV3LmFz",
          "title": "성수동 '무신사 메가스토어' 5개 층 공사…쿠시먼, 예산 10% 아꼈다",
          "summary": "상업용 부동산 서비스 기업 쿠시먼앤드웨이크필드 코리아가 '무신사 메가스토어 성수' 프로젝트관리(PM)를 총괄하며 설계변경 금액 검토 등을 통해 예산 대비 10%의 비용을 절감했다고 10일 밝혔다. 쿠시먼앤드웨이크필드 코리아는 서울 성동구 성수동 무신사 성수 S1 건물에 들어선 대형 오프라인 매장 '무신사 메가스토어 성수'의 PM 용역을 최근 마쳤다. 지난 4월 개점한 이 매장은 지하 1층~지상 4층, 연면적 약 6611㎡ 규모다. 무신사 스토어, 무신사 스탠다드 같은 패션 매장과 첫 단독 오프라인 뷰티 매장, 식음료(F&B",
          "source": "아시아경제 부동산",
          "url": "https://view.asiae.co.kr/article/2026121016312988755",
          "channel": "real_estate",
          "fetchOrigin": "press_rss"
        },
        {
          "id": "live-aHR0cDovL3d3dy5hcHBh",
          "title": "쿠시먼앤드웨이크필드, 북촌·서촌 보고서 발간…소매 매출 비중 두 배...",
          "summary": "쿠시먼앤드웨이크필드 리테일 임차자문팀은 북촌·서촌을 비롯해 명동, 홍대, 강남, 성수, 한남, 도산 등 주요 상권에서 플래그십 스토어와 팝업스토어 임대차 자문을 제공한다. 북촌에서는 'MLB 북촌 스타디움...",
          "source": "경제·업계 보도",
          "url": "http://www.apparelnews.co.kr/news/news_view/?idx=229524",
          "publishedAt": "2026-12-09T04:14:00.000Z",
          "channel": "commercial_trend",
          "fetchOrigin": "naver_api"
        },
        {
          "id": "8884c559-5446-4814-a17e-85d3d5f398da",
          "title": "[김용훈 칼럼] 안전지대가 사라진 시대, 경제 생존법",
          "summary": "미국에서는 고금리 장기화와 부동산 대출 부실의 여파로 지역·중형은행이 문을 닫으며 신용 경색의 단면을 드러냈고, 국내에서는 한국은행이 지난 8월에 이어 다시 기준금리를 올리며 긴축의 고삐를 죄었다. 위기 때마다...",
          "source": "경제·업계 보도",
          "url": "https://www.asiatime.co.kr/article/20261210500452",
          "publishedAt": "2026-12-10T08:22:00+00:00",
          "channel": "economy_finance",
          "fetchOrigin": "supabase_db"
        },
        {
          "id": "live-aHR0cHM6Ly93d3cubmV3",
          "title": "수서 로즈데일빌딩 오피스·상가 2700억원에 팔렸다",
          "summary": "서울 강남구 수서동 로즈데일빌딩의 오피스·상가 부문이 약 2700억원에 새 주인을 찾았다. 로즈데일빌딩 전경 [사진=쿠시먼앤드웨이크필드(C&W) 코리아] 10일 상업용 부동산 전문기업 '쿠시먼앤드웨이크필드(C&W) 코리아...",
          "source": "경제·업계 보도",
          "url": "https://www.newspim.com/news/view/20261210001248",
          "publishedAt": "2026-12-10T09:15:00.000Z",
          "channel": "real_estate",
          "fetchOrigin": "naver_api"
        },
        {
          "id": "live-aHR0cHM6Ly93d3cucGlu",
          "title": "연준 금리 올리자 리츠주 흔들…배당 매력까지 약해지나",
          "summary": "모아 부동산을 매입하거나 개발하고, 임대수익과 자산운용 수익 등을 배당하는 구조다. 오피스빌딩과... 가능성, 상업용 부동산의 공실률 등도 투자심리에 영향을 미치는 요인이다. 임대료 수입이 안정적으로...",
          "source": "경제·업계 보도",
          "url": "https://www.pinpointnews.co.kr/news/articleView.html?idxno=513045",
          "publishedAt": "2026-12-10T07:18:00.000Z",
          "channel": "real_estate",
          "fetchOrigin": "naver_api"
        },
        {
          "id": "live-aHR0cHM6Ly93d3cuaGFu",
          "title": "강남 꼬마빌딩의 역설…공실에도 건물주는 왜 임대료 못 내릴까 [더 머...",
          "summary": "다양한 임대 인센티브를 관련 법규에 맞게 활용할 필요가 있습니다. 중·상층부 공실은 건축물의 허용 용도와 관련 법규를 고려해 소형 오피스, 콘텐츠 제작 공간, 전문서비스업 등 새로운 임차 수요를 발굴해야 합니다....",
          "source": "한국경제",
          "url": "https://www.hankyung.com/article/202612085975Q",
          "publishedAt": "2026-12-09T21:31:00.000Z",
          "channel": "real_estate",
          "fetchOrigin": "naver_api"
        }
      ],
      "monthlyCharts": [],
      "headline": "오늘 주담대 금리 14년 만에 최고 수준·조달 점검",
      "briefingBody": "• 주택담보대출 금리가 14년 만에 최고 수준으로 올랐습니다.\n• 쿠시먼앤드웨이크필드가 북촌·서촌 두 지역 상권 보고서를 발간했습니다.\n• 한국은행이 8월에 이어 기준금리를 다시 올렸습니다.",
      "unitIssues": [
        {
          "id": "feed-aHR0cHM6Ly92aWV3LmFz",
          "title": "주택담보대출 금리 14년 만에 최고 수준",
          "brief": "주택담보대출 금리가 14년 만에 최고 수준으로 올랐습니다. 분양받은 사람들의 잔금 마련 부담이 커진 배경입니다.",
          "memoTone": "amber",
          "channel": "real_estate",
          "topic": "transaction",
          "sentiment": "bearish",
          "sources": [
            "아시아경제 부동산"
          ],
          "url": "https://view.asiae.co.kr/article/2026121016312988755",
          "articleCount": 1
        },
        {
          "id": "live-aHR0cDovL3d3dy5hcHBh",
          "title": "쿠시먼앤드웨이크필드, 북촌·서촌 상권 보고서 발간",
          "brief": "쿠시먼앤드웨이크필드가 북촌·서촌 상권 보고서를 발간했습니다. 두 지역의 소매 상권 흐름을 살필 수 있는 자료입니다.",
          "memoTone": "sky",
          "channel": "commercial_trend",
          "topic": "commercial_trend",
          "sentiment": "neutral",
          "sources": [
            "경제·업계 보도"
          ],
          "url": "http://www.apparelnews.co.kr/news/news_view/?idx=229524",
          "publishedAt": "2026-12-09T04:14:00.000Z",
          "publishedAtYmd": "2026-12-09",
          "articleCount": 1
        },
        {
          "id": "8884c559-5446-4814-a17e-85d3d5f398da",
          "title": "한국은행, 8월에 이어 기준금리 다시 인상",
          "brief": "한국은행이 지난 8월에 이어 기준금리를 다시 올렸습니다. 금리 인상은 건물 매입에 필요한 대출의 이자 부담을 높일 수 있습니다.",
          "memoTone": "mint",
          "channel": "economy_finance",
          "topic": "finance",
          "sentiment": "bearish",
          "sources": [
            "경제·업계 보도"
          ],
          "url": "https://www.asiatime.co.kr/article/20261210500452",
          "publishedAt": "2026-12-10T08:22:00+00:00",
          "publishedAtYmd": "2026-12-10",
          "articleCount": 1
        }
      ],
      "selectedDeals": [],
      "dealComments": {},
      "clusterUsedFallback": false,
      "modelSlug": "gpt-6.1-terra",
      "latencyMs": 32200,
      "warnings": [],
      "oracles": [
        {
          "id": "NL-OR-01",
          "label": "실수집 뉴스 + 실 LLM 클러스터링 직출",
          "passed": true,
          "detail": "gpt-6.1-terra 실시간 생성 · 이슈 3/3건 (32200ms)",
          "severity": "S0"
        },
        {
          "id": "NL-OR-02",
          "label": "2단(제목+2문장 해설) 일원화 · 공허 부제/말줄임 0건",
          "passed": true,
          "detail": "불필요 부제 0건 · 전 카드 완결 서술어 마감 · 말줄임/짜깁기 0건",
          "severity": "S0"
        },
        {
          "id": "NL-OR-03",
          "label": "한국어 어절 무결성 & 비부동산 노이즈 0건",
          "passed": true,
          "detail": "전 카드 제목 조사/명사 절단 0건 · 증시/빅테크/보험판촉 노이즈 0건",
          "severity": "S0"
        },
        {
          "id": "NL-OR-04",
          "label": "표지 제목 ↔ 3줄 브리핑 ↔ 매물 정합성 (메타 자기소개 0건)",
          "passed": true,
          "detail": "표지 제목 28자(메타소개=false) · 브리핑 3줄 · 매물 0건",
          "severity": "S0"
        },
        {
          "id": "NL-OR-05",
          "label": "주기별 통계 그래프 규칙 (월간만 2선 상단 노출)",
          "passed": true,
          "detail": "일간 무차트(0개) 원칙 준수",
          "severity": "S1"
        },
        {
          "id": "NL-OR-06",
          "label": "연결 매물 블라인드 금지어·OO플레이스홀더 누출 0건",
          "passed": true,
          "detail": "연결 매물 지번·건물명·상호·연락처·OO사옥 잔재 누출 0건",
          "severity": "S0"
        }
      ]
    },
    {
      "id": "NL-LIVE-W1",
      "category": "newsletter",
      "title": "주간 · 균형 (5대 관심 채널 풀세트 + 추천 매물 3건)",
      "subtitle": "파스텔 5톤(Amber·Sky·Violet·Rose·Mint) 카드 디자인 · 390px 모바일 스크롤 호흡",
      "auditFocus": "5대 채널(부동산·경제금리·절세상속·상권트렌드·문화라이프) 풀세트 배치와 파스텔 5톤 시각 위계, 추천 매물 3건의 1줄 코멘트 자연스러움 감사",
      "cadence": "weekly",
      "toneStance": "positive",
      "voicePreset": "calm_advisor",
      "audienceRole": "buyer",
      "defaultFontScale": "normal",
      "yearMonthLabel": "2026년 12월 2주차 주간호",
      "issueDate": "2026-12-11",
      "monthlyRegion": "cbd",
      "preferredRegions": [
        "종로·광화문",
        "을지로·명동·중구",
        "성수·왕십리"
      ],
      "preferredChannels": [
        "real_estate",
        "economy_finance",
        "tax_wealth",
        "commercial_trend",
        "culture_lifestyle"
      ],
      "brokerName": "박준혁 대표 공인중개사",
      "brokerOffice": "도심에셋빌딩중개법인",
      "brokerPhone": "02-734-0880",
      "rawCandidateArticles": [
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
          "id": "live-aHR0cDovL3d3dy5maW5z",
          "title": "美 추가 긴축…보험사 자본·수익성 셈법 복잡해진다",
          "summary": "고금리 장기화에 따른 대체투자 자산의 건전성 악화 가능성도 배제하기 어렵다. 미국 상업용 부동산 시장의... 기조가 한국은행의 통화정책에 영향을 미치고 국내 시장금리 상승으로 이어질 경우 기업대출과 부동산...",
          "source": "경제·업계 보도",
          "url": "http://www.fins.co.kr/news/articleView.html?idxno=110884",
          "publishedAt": "2026-12-09T20:00:00.000Z",
          "channel": "economy_finance",
          "fetchOrigin": "naver_api"
        },
        {
          "id": "live-aHR0cHM6Ly93d3cubmMu",
          "title": "[박동선의 머니&엔터] 사람 줄고 매출 늘었다…K-콘텐츠 도시 '흥행 이후...",
          "summary": "5%), 강남대로(6.9%), 성수 인접 뚝섬 표본(1.3%) 등 핵심 상권 5곳의 단순 평균 공실률은 2025년 1분기 9.6%에서 6.5%로 낮아졌다. 네 자치구는 K-콘텐츠와 리테일이 맞물리는 방식이 저마다 다르다. 명동·동대문을 품은 중구는...",
          "source": "경제·업계 보도",
          "url": "https://www.nc.press/news/articleView.html?idxno=631997",
          "publishedAt": "2026-11-26T06:35:00.000Z",
          "channel": "commercial_trend",
          "fetchOrigin": "naver_api"
        },
        {
          "id": "da377bda-b10c-4e8c-a088-3d922687319e",
          "title": "오세훈 \"한강을 '머물고 싶은 수변 공간'으로\"…상하이에서 혁신 해법 ...",
          "summary": "오세훈 시장은 상하이를 방문해 건축 디자인이 도시경관 개선에 미치는 영향을 분석했습니다. 야간 경제 활성화를 위해 밤 11시까지 운영하는 사진 미술관과 일부 공간이 24시간 운영되는 도서관을 살펴봤습니다.",
          "source": "경제·업계 보도",
          "url": "https://www.ppss.kr/news/articleView.html?idxno=325607",
          "publishedAt": "2026-12-09T08:28:00+00:00",
          "channel": "culture_lifestyle",
          "fetchOrigin": "supabase_db"
        },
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
          "id": "live-aHR0cHM6Ly93d3cuZXRu",
          "title": "[KES 2026] CTA 회장 “CES, 韓과 함께 성장…핵심 플랫폼 우뚝”",
          "summary": "세계 최대 정보기술(IT)·가전 전시회 'CES'를 주최하는 미국 소비자기술협회(CTA)가 한국은 CES 혁신 파트너... 미술품 경매사 크리스티와 협업, 아트테크를 조망하는 프로그램도 마련한다. AI 기술이 예술 작품과...",
          "source": "경제·업계 보도",
          "url": "https://www.etnews.com/20261013000335",
          "publishedAt": "2026-10-13T06:36:00.000Z",
          "channel": "culture_lifestyle",
          "fetchOrigin": "naver_api"
        },
        {
          "id": "live-aHR0cHM6Ly93d3cuZG5l",
          "title": "”K-아트마켓 잠재력 탄탄....‘미술 성장엔진’ MZ세대가 있잖아요“",
          "summary": "◆서울 화랑가에는 작품이 안팔려 사실상 개점휴업상태이며 미술품 경매 낙찰률이 50%를 겨우 웃도는 등... MZ세대는 국내 블루칩 작가인 이우환 박서보 하종현 뿐만 아니라 글로벌 작가들까지 아트테크 대상으로 삼고...",
          "source": "경제·업계 보도",
          "url": "https://www.dnews.co.kr/uhtml/view.jsp?idxno=202509161450149990816",
          "publishedAt": "2025-09-16T06:02:00.000Z",
          "channel": "culture_lifestyle",
          "fetchOrigin": "naver_api"
        },
        {
          "id": "live-aHR0cHM6Ly93d3cubmV3",
          "title": "수서 로즈데일빌딩 오피스·상가 2700억원에 팔렸다",
          "summary": "서울 강남구 수서동 로즈데일빌딩의 오피스·상가 부문이 약 2700억원에 새 주인을 찾았다. 로즈데일빌딩 전경 [사진=쿠시먼앤드웨이크필드(C&W) 코리아] 10일 상업용 부동산 전문기업 '쿠시먼앤드웨이크필드(C&W) 코리아...",
          "source": "경제·업계 보도",
          "url": "https://www.newspim.com/news/view/20261210001248",
          "publishedAt": "2026-12-10T09:15:00.000Z",
          "channel": "real_estate",
          "fetchOrigin": "naver_api"
        }
      ],
      "monthlyCharts": [],
      "headline": "서울 오피스빌딩 10월 거래액, 전월의 12배",
      "briefingBody": "• 이번 주 확인한 10월 서울 오피스빌딩 거래액은 전월의 12배입니다.\n• 미국 추가 긴축에 고금리가 길어지면 보험사 대체투자 건전성이 악화할 수 있습니다.\n• 핵심 상권 5곳 단순 평균 공실률은 6.5%로 내렸으나 방문객도 줄었습니다.",
      "unitIssues": [
        {
          "id": "c5d5f83f-67b4-4378-8aa8-8e9177f58fae",
          "title": "10월 서울 오피스빌딩 거래액 전월보다 12배 증가",
          "brief": "10월 서울 오피스빌딩 거래액이 대형 거래의 영향으로 전월보다 12배 뛰었습니다. 삼성동 브이플렉스가 4230억원에 팔려 거래액의 48%를 차지했습니다.",
          "memoTone": "amber",
          "channel": "real_estate",
          "topic": "transaction",
          "sentiment": "bullish",
          "sources": [
            "매일경제 부동산"
          ],
          "url": "https://www.mk.co.kr/news/realestate/12230794",
          "publishedAt": "2026-12-10T01:55:34+00:00",
          "publishedAtYmd": "2026-12-10",
          "articleCount": 1
        },
        {
          "id": "live-aHR0cDovL3d3dy5maW5z",
          "title": "미국 추가 긴축에 보험사 투자 자산 건전성 우려",
          "brief": "미국의 추가 긴축으로 고금리가 길어지면 보험사의 대체투자 자산 건전성이 악화할 수 있습니다. 국내 시장금리도 오르면 기업과 부동산 대출에 부담이 생길 수 있습니다.",
          "memoTone": "sky",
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
          "id": "live-aHR0cHM6Ly93d3cubmMu",
          "title": "핵심 상권 5곳 단순 평균 공실률 9.6%에서 6.5%로 하락",
          "brief": "핵심 상권 5곳의 단순 평균 공실률이 2025년 1분기 9.6%에서 6.5%로 낮아졌습니다. 상권을 찾는 사람은 줄었지만 매출은 늘었습니다.",
          "memoTone": "mint",
          "channel": "commercial_trend",
          "topic": "commercial_trend",
          "sentiment": "bullish",
          "sources": [
            "경제·업계 보도"
          ],
          "url": "https://www.nc.press/news/articleView.html?idxno=631997",
          "publishedAt": "2026-11-26T06:35:00.000Z",
          "publishedAtYmd": "2026-11-26",
          "articleCount": 1
        },
        {
          "id": "da377bda-b10c-4e8c-a088-3d922687319e",
          "title": "오세훈 시장, 상하이 찾아 한강 수변 공간 구상",
          "brief": "오세훈 시장은 한강 수변 공간 구상을 위해 상하이에서 건축 디자인을 살폈습니다. 야간 경제 활성화를 위한 사진 미술관과 도서관도 둘러봤습니다.",
          "memoTone": "lavender",
          "channel": "culture_lifestyle",
          "topic": "development",
          "sentiment": "bullish",
          "sources": [
            "경제·업계 보도"
          ],
          "url": "https://www.ppss.kr/news/articleView.html?idxno=325607",
          "publishedAt": "2026-12-09T08:28:00+00:00",
          "publishedAtYmd": "2026-12-09",
          "articleCount": 1
        },
        {
          "id": "b3fbef4d-c834-434f-836e-399683e875d0",
          "title": "업무·상업시설 경매 처음으로 1만건 넘어",
          "brief": "업무·상업시설 경매가 처음으로 1만건을 넘어 투자 여건이 악화됐습니다.",
          "memoTone": "peach",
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
        }
      ],
      "selectedDeals": [
        {
          "id": "DC-LIVE-07",
          "title": "시청역 대로변 은행 입점 오피스",
          "address": "중구 순화동",
          "areaSignal": "중구 순화동",
          "assetType": "업무시설",
          "areaLabel": "연면적 1280평",
          "price": "260~280억",
          "priceBand": "260~280억",
          "yield": "-",
          "hasIm": true,
          "photoUrl": null
        },
        {
          "id": "DC-LIVE-02",
          "title": "성수역 카페·쇼룸 임대수익형 빌딩",
          "address": "성동구 성수동2가",
          "areaSignal": "성동구 성수동2가",
          "assetType": "근린생활시설",
          "areaLabel": "연면적 340평",
          "price": "100~120억",
          "priceBand": "100~120억",
          "yield": "-",
          "hasIm": true,
          "photoUrl": null
        },
        {
          "id": "DC-LIVE-01",
          "title": "홍대입구역 코너 만실 임대빌딩",
          "address": "마포구 연남동",
          "areaSignal": "마포구 연남동",
          "assetType": "근린생활시설",
          "areaLabel": "연면적 214평",
          "price": "70~80억",
          "priceBand": "70~80억",
          "yield": "3.9%",
          "hasIm": true,
          "photoUrl": null
        }
      ],
      "dealComments": {
        "DC-LIVE-01": "홍대입구역 도보 4분 거리의 코너 건물로 인근·2층에 대형 프랜차이즈가 입점해 있습니다. 전 층 만실에 연 3.9% 임대수익률을 갖춰 임대 현금흐름을 고려한 장기 운영에 눈여겨볼 만합니다.",
        "DC-LIVE-07": "시청역 도보 5분 거리의 대로변 오피스로, 순화동에서 접근성과 도로 노출을 함께 갖춘 입지가 눈에 띕니다. 1층 시중은행과 상층 법인이 임차해 만실 운영 중이며 연 3.9%의 현금흐름을 기대할 수 있습니다.",
        "DC-LIVE-02": "성수역 도보 5분에 자주식 주차 7대를 갖춰 카페·쇼룸 방문객의 접근이 편리합니다. 월 2,600만 원의 임대료가 나와 매수 후 현금흐름을 중시하신다면 눈여겨볼 만한 매물입니다."
      },
      "clusterUsedFallback": false,
      "modelSlug": "gpt-6.1-terra",
      "latencyMs": 37910,
      "warnings": [
        "이슈 #5: 카드 글자 수 예산(제목 44자·해설 96자)을 넘어 완결된 문장으로 압축했습니다."
      ],
      "oracles": [
        {
          "id": "NL-OR-01",
          "label": "실수집 뉴스 + 실 LLM 클러스터링 직출",
          "passed": true,
          "detail": "gpt-6.1-terra 실시간 생성 · 이슈 5/5건 (37910ms)",
          "severity": "S0"
        },
        {
          "id": "NL-OR-02",
          "label": "2단(제목+2문장 해설) 일원화 · 공허 부제/말줄임 0건",
          "passed": true,
          "detail": "불필요 부제 0건 · 전 카드 완결 서술어 마감 · 말줄임/짜깁기 0건",
          "severity": "S0"
        },
        {
          "id": "NL-OR-03",
          "label": "한국어 어절 무결성 & 비부동산 노이즈 0건",
          "passed": true,
          "detail": "전 카드 제목 조사/명사 절단 0건 · 증시/빅테크/보험판촉 노이즈 0건",
          "severity": "S0"
        },
        {
          "id": "NL-OR-04",
          "label": "표지 제목 ↔ 3줄 브리핑 ↔ 매물 정합성 (메타 자기소개 0건)",
          "passed": true,
          "detail": "표지 제목 25자(메타소개=false) · 브리핑 3줄 · 매물 3건",
          "severity": "S0"
        },
        {
          "id": "NL-OR-05",
          "label": "주기별 통계 그래프 규칙 (월간만 2선 상단 노출)",
          "passed": true,
          "detail": "주간 무차트(0개) 원칙 준수",
          "severity": "S1"
        },
        {
          "id": "NL-OR-06",
          "label": "연결 매물 블라인드 금지어·OO플레이스홀더 누출 0건",
          "passed": true,
          "detail": "연결 매물 지번·건물명·상호·연락처·OO사옥 잔재 누출 0건",
          "severity": "S0"
        }
      ]
    },
    {
      "id": "NL-LIVE-W2",
      "category": "newsletter",
      "title": "주간 · 신중/보수 (금리·공실 점검 + 부분공실 매물 1건)",
      "subtitle": "억지 역접('~지만') 없는 차분한 리스크 서술 · 단일 매물 카운터 미노출",
      "auditFocus": "보수적·신중 톤에서 기계적인 '~지만' 비논리적 역접이나 '~점검' 말버릇 도배 없이 매수인 실사 포인트가 자연스러운 한국어로 읽히는지 감사",
      "cadence": "weekly",
      "toneStance": "negative",
      "voicePreset": "yield_focused",
      "audienceRole": "buyer",
      "defaultFontScale": "normal",
      "yearMonthLabel": "2026년 12월 2주차 주간호",
      "issueDate": "2026-12-11",
      "monthlyRegion": "ybd",
      "preferredRegions": [
        "여의도·영등포",
        "홍대·합정·마포"
      ],
      "preferredChannels": [
        "economy_finance",
        "real_estate",
        "tax_wealth",
        "commercial_trend"
      ],
      "brokerName": "정현우 대표 공인중개사",
      "brokerOffice": "한강리얼티중개법인",
      "brokerPhone": "02-782-0315",
      "rawCandidateArticles": [
        {
          "id": "c29577a4-f757-4056-8169-8df3f4b259a5",
          "title": "한미 금리차 다시 1%P 벌어져 … 한은, 소비 부진에 추가긴축 '고심'",
          "summary": "미 연준이 9일 기준금리를 0.25%포인트 인상해 한미 기준금리 차이가 다시 1%포인트로 벌어졌습니다. 연준의 내년 추가 인상 예고에 한은은 소비 부진 속 추가 긴축을 고심하고 있습니다.",
          "source": "매일경제 경제",
          "url": "https://www.mk.co.kr/news/economy/12231246",
          "publishedAt": "2026-12-10T08:36:28+00:00",
          "channel": "economy_finance",
          "fetchOrigin": "supabase_db"
        },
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
          "id": "c5824982-4af5-47ef-acdb-b39ddbb6c320",
          "title": "미국 금리 또 올려…한미 금리차 1%p, 한은도 내년 추가 인상하나",
          "summary": "미국 연방준비제도가 기준금리를 추가 인상하면서 한미 금리차가 다시 1%포인트로 벌어졌습니다. 한국은행은 올해 하반기에만 기준금리를 세 차례 인상했습니다.",
          "source": "매일경제 경제",
          "url": "https://www.mk.co.kr/news/economy/12230569",
          "publishedAt": "2026-12-09T22:23:50+00:00",
          "channel": "economy_finance",
          "fetchOrigin": "supabase_db"
        },
        {
          "id": "b05712f8-4698-432b-8577-9f8537a09a4e",
          "title": "10월 서울 상업용 빌딩 거래 2조8000억원 육박…연중 최대",
          "summary": "10월 서울 상업·업무용 빌딩 거래액은 2조7930억원으로 연중 최고치를 기록했습니다. 거래 건수는 122건으로 가장 적었지만, 1000억원 이상 대형 거래가 이어지며 전월 대비 172.5% 증가했습니다.",
          "source": "아시아경제 부동산",
          "url": "https://view.asiae.co.kr/article/2026120917573202126",
          "publishedAt": "2026-12-09T08:57:32+00:00",
          "channel": "real_estate",
          "fetchOrigin": "supabase_db"
        },
        {
          "id": "live-aHR0cHM6Ly93d3cubmV3",
          "title": "수서 로즈데일빌딩 오피스·상가 2700억원에 팔렸다",
          "summary": "서울 강남구 수서동 로즈데일빌딩의 오피스·상가 부문이 약 2700억원에 새 주인을 찾았다. 로즈데일빌딩 전경 [사진=쿠시먼앤드웨이크필드(C&W) 코리아] 10일 상업용 부동산 전문기업 '쿠시먼앤드웨이크필드(C&W) 코리아...",
          "source": "경제·업계 보도",
          "url": "https://www.newspim.com/news/view/20261210001248",
          "publishedAt": "2026-12-10T09:15:00.000Z",
          "channel": "real_estate",
          "fetchOrigin": "naver_api"
        },
        {
          "id": "live-aHR0cHM6Ly93d3cucGlu",
          "title": "연준 금리 올리자 리츠주 흔들…배당 매력까지 약해지나",
          "summary": "모아 부동산을 매입하거나 개발하고, 임대수익과 자산운용 수익 등을 배당하는 구조다. 오피스빌딩과... 가능성, 상업용 부동산의 공실률 등도 투자심리에 영향을 미치는 요인이다. 임대료 수입이 안정적으로...",
          "source": "경제·업계 보도",
          "url": "https://www.pinpointnews.co.kr/news/articleView.html?idxno=513045",
          "publishedAt": "2026-12-10T07:18:00.000Z",
          "channel": "real_estate",
          "fetchOrigin": "naver_api"
        },
        {
          "id": "live-aHR0cHM6Ly93d3cuaGFu",
          "title": "강남 꼬마빌딩의 역설…공실에도 건물주는 왜 임대료 못 내릴까 [더 머...",
          "summary": "다양한 임대 인센티브를 관련 법규에 맞게 활용할 필요가 있습니다. 중·상층부 공실은 건축물의 허용 용도와 관련 법규를 고려해 소형 오피스, 콘텐츠 제작 공간, 전문서비스업 등 새로운 임차 수요를 발굴해야 합니다....",
          "source": "한국경제",
          "url": "https://www.hankyung.com/article/202612085975Q",
          "publishedAt": "2026-12-09T21:31:00.000Z",
          "channel": "real_estate",
          "fetchOrigin": "naver_api"
        }
      ],
      "monthlyCharts": [],
      "headline": "미국 기준금리 0.25%포인트 인상, 조달 점검",
      "briefingBody": "• 이번 주 미국 기준금리 0.25%포인트 인상과 한미 금리차 확대를 전합니다.\n• 업무·상업시설 경매가 1만건을 넘고 상가 임대가격지수는 하락했습니다.\n• 개정세법으로 내년부터 5년간 세수 11조7427억원 증가가 전망됩니다.",
      "unitIssues": [
        {
          "id": "c29577a4-f757-4056-8169-8df3f4b259a5",
          "title": "미국 기준금리 0.25%포인트 인상, 한미 금리차 확대",
          "brief": "미 연준이 기준금리를 0.25%포인트 올려 한미 기준금리 차이가 다시 1%포인트로 벌어졌습니다. 소비 부진 속 한국은행은 추가 긴축을 고심합니다.",
          "memoTone": "amber",
          "channel": "economy_finance",
          "topic": "finance",
          "sentiment": "bearish",
          "sources": [
            "매일경제 경제"
          ],
          "url": "https://www.mk.co.kr/news/economy/12231246",
          "publishedAt": "2026-12-10T08:36:28+00:00",
          "publishedAtYmd": "2026-12-10",
          "articleCount": 1
        },
        {
          "id": "b3fbef4d-c834-434f-836e-399683e875d0",
          "title": "업무·상업시설 경매 처음으로 1만건 넘어",
          "brief": "업무·상업시설 경매가 처음으로 1만건을 넘었습니다. 전국 일반 상가 공실률은 13.7%였고, 상가 임대가격지수는 0.02% 하락한 반면 오피스는 0.16% 상승했습니다.",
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
          "id": "0c77e8d1-cbe8-4299-96e9-33d023947caf",
          "title": "개정세법으로 내년부터 5년간 세수 11조7427억원 증가 전망",
          "brief": "국회예산정책처는 개정세법으로 내년부터 5년간 세수가 11조7427억원 늘 것으로 추계했습니다. 종합부동산세는 10.5조원 늘고 소득세·법인세는 6조원 줄 전망입니다.",
          "memoTone": "mint",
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
          "id": "c5824982-4af5-47ef-acdb-b39ddbb6c320",
          "title": "한국은행, 올해 하반기 기준금리 세 차례 인상",
          "brief": "한국은행은 올해 하반기에만 기준금리를 세 차례 인상했습니다. 추가 인상 여부에 따라 대출 이자 부담도 달라질 수 있습니다.",
          "memoTone": "lavender",
          "channel": "economy_finance",
          "topic": "finance",
          "sentiment": "bearish",
          "sources": [
            "매일경제 경제"
          ],
          "url": "https://www.mk.co.kr/news/economy/12230569",
          "publishedAt": "2026-12-09T22:23:50+00:00",
          "publishedAtYmd": "2026-12-09",
          "articleCount": 1
        },
        {
          "id": "b05712f8-4698-432b-8577-9f8537a09a4e",
          "title": "10월 서울 상업·업무용 빌딩 거래액 2조7930억원으로 연중 최고",
          "brief": "10월 서울 상업·업무용 빌딩 거래액이 2조7930억원으로 연중 최고를 기록했습니다. 거래는 122건으로 가장 적었고, 1000억원 이상 대형 거래가 이어졌습니다.",
          "memoTone": "peach",
          "channel": "real_estate",
          "topic": "transaction",
          "sentiment": "bullish",
          "sources": [
            "아시아경제 부동산"
          ],
          "url": "https://view.asiae.co.kr/article/2026120917573202126",
          "publishedAt": "2026-12-09T08:57:32+00:00",
          "publishedAtYmd": "2026-12-09",
          "articleCount": 1
        }
      ],
      "selectedDeals": [
        {
          "id": "DC-LIVE-02",
          "title": "성수역 카페·쇼룸 임대수익형 빌딩",
          "address": "성동구 성수동2가",
          "areaSignal": "성동구 성수동2가",
          "assetType": "근린생활시설",
          "areaLabel": "연면적 340평",
          "price": "100~120억",
          "priceBand": "100~120억",
          "yield": "-",
          "hasIm": true,
          "photoUrl": null
        }
      ],
      "dealComments": {
        "DC-LIVE-02": "시장을 신중히 살필 때 월 2,600만 원의 임대료 현금흐름을 바탕으로 검토해 볼 만합니다."
      },
      "clusterUsedFallback": false,
      "modelSlug": "gpt-6.1-terra",
      "latencyMs": 42881,
      "warnings": [],
      "oracles": [
        {
          "id": "NL-OR-01",
          "label": "실수집 뉴스 + 실 LLM 클러스터링 직출",
          "passed": true,
          "detail": "gpt-6.1-terra 실시간 생성 · 이슈 5/5건 (42881ms)",
          "severity": "S0"
        },
        {
          "id": "NL-OR-02",
          "label": "2단(제목+2문장 해설) 일원화 · 공허 부제/말줄임 0건",
          "passed": true,
          "detail": "불필요 부제 0건 · 전 카드 완결 서술어 마감 · 말줄임/짜깁기 0건",
          "severity": "S0"
        },
        {
          "id": "NL-OR-03",
          "label": "한국어 어절 무결성 & 비부동산 노이즈 0건",
          "passed": true,
          "detail": "전 카드 제목 조사/명사 절단 0건 · 증시/빅테크/보험판촉 노이즈 0건",
          "severity": "S0"
        },
        {
          "id": "NL-OR-04",
          "label": "표지 제목 ↔ 3줄 브리핑 ↔ 매물 정합성 (메타 자기소개 0건)",
          "passed": true,
          "detail": "표지 제목 26자(메타소개=false) · 브리핑 3줄 · 매물 1건",
          "severity": "S0"
        },
        {
          "id": "NL-OR-05",
          "label": "주기별 통계 그래프 규칙 (월간만 2선 상단 노출)",
          "passed": true,
          "detail": "주간 무차트(0개) 원칙 준수",
          "severity": "S1"
        },
        {
          "id": "NL-OR-06",
          "label": "연결 매물 블라인드 금지어·OO플레이스홀더 누출 0건",
          "passed": true,
          "detail": "연결 매물 지번·건물명·상호·연락처·OO사옥 잔재 누출 0건",
          "severity": "S0"
        }
      ]
    },
    {
      "id": "NL-LIVE-M1",
      "category": "newsletter",
      "title": "월간 · 표준 16px (상단 통계 그래프 2선 + 강남·서초 매물 2건)",
      "subtitle": "국토부·한국은행 통계 카드 2선 → 3줄 브리핑 → 5대 이슈 → 매물 2건",
      "auditFocus": "상단 통계 그래픽 2선(MonthlyGlassStatCard)의 핵심 수치·출처 표기와 하단 3줄 시장 브리핑·본문 이슈 간 수치 충돌 0건 감사",
      "cadence": "monthly",
      "toneStance": "positive",
      "voicePreset": "calm_advisor",
      "audienceRole": "buyer",
      "defaultFontScale": "normal",
      "yearMonthLabel": "2026년 12월호",
      "issueDate": "2026-12-01",
      "monthlyRegion": "gbd",
      "preferredRegions": [
        "강남·서초"
      ],
      "preferredChannels": [
        "real_estate",
        "economy_finance",
        "tax_wealth",
        "commercial_trend",
        "culture_lifestyle"
      ],
      "brokerName": "김도윤 대표 공인중개사",
      "brokerOffice": "도윤빌딩중개법인 (강남·서초)",
      "brokerPhone": "02-555-0142",
      "rawCandidateArticles": [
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
          "id": "live-aHR0cDovL3d3dy5maW5z",
          "title": "美 추가 긴축…보험사 자본·수익성 셈법 복잡해진다",
          "summary": "고금리 장기화에 따른 대체투자 자산의 건전성 악화 가능성도 배제하기 어렵다. 미국 상업용 부동산 시장의... 기조가 한국은행의 통화정책에 영향을 미치고 국내 시장금리 상승으로 이어질 경우 기업대출과 부동산...",
          "source": "경제·업계 보도",
          "url": "http://www.fins.co.kr/news/articleView.html?idxno=110884",
          "publishedAt": "2026-12-09T20:00:00.000Z",
          "channel": "economy_finance",
          "fetchOrigin": "naver_api"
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
          "id": "da377bda-b10c-4e8c-a088-3d922687319e",
          "title": "오세훈 \"한강을 '머물고 싶은 수변 공간'으로\"…상하이에서 혁신 해법 ...",
          "summary": "오세훈 시장은 상하이를 방문해 건축 디자인이 도시경관 개선에 미치는 영향을 분석했습니다. 야간 경제 활성화를 위해 밤 11시까지 운영하는 사진 미술관과 일부 공간이 24시간 운영되는 도서관을 살펴봤습니다.",
          "source": "경제·업계 보도",
          "url": "https://www.ppss.kr/news/articleView.html?idxno=325607",
          "publishedAt": "2026-12-09T08:28:00+00:00",
          "channel": "culture_lifestyle",
          "fetchOrigin": "supabase_db"
        },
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
          "id": "live-aHR0cHM6Ly93d3cuZXRu",
          "title": "[KES 2026] CTA 회장 “CES, 韓과 함께 성장…핵심 플랫폼 우뚝”",
          "summary": "세계 최대 정보기술(IT)·가전 전시회 'CES'를 주최하는 미국 소비자기술협회(CTA)가 한국은 CES 혁신 파트너... 미술품 경매사 크리스티와 협업, 아트테크를 조망하는 프로그램도 마련한다. AI 기술이 예술 작품과...",
          "source": "경제·업계 보도",
          "url": "https://www.etnews.com/20261013000335",
          "publishedAt": "2026-10-13T06:36:00.000Z",
          "channel": "culture_lifestyle",
          "fetchOrigin": "naver_api"
        },
        {
          "id": "live-aHR0cHM6Ly93d3cuZG5l",
          "title": "”K-아트마켓 잠재력 탄탄....‘미술 성장엔진’ MZ세대가 있잖아요“",
          "summary": "◆서울 화랑가에는 작품이 안팔려 사실상 개점휴업상태이며 미술품 경매 낙찰률이 50%를 겨우 웃도는 등... MZ세대는 국내 블루칩 작가인 이우환 박서보 하종현 뿐만 아니라 글로벌 작가들까지 아트테크 대상으로 삼고...",
          "source": "경제·업계 보도",
          "url": "https://www.dnews.co.kr/uhtml/view.jsp?idxno=202509161450149990816",
          "publishedAt": "2025-09-16T06:02:00.000Z",
          "channel": "culture_lifestyle",
          "fetchOrigin": "naver_api"
        },
        {
          "id": "live-aHR0cHM6Ly93d3cubmV3",
          "title": "수서 로즈데일빌딩 오피스·상가 2700억원에 팔렸다",
          "summary": "서울 강남구 수서동 로즈데일빌딩의 오피스·상가 부문이 약 2700억원에 새 주인을 찾았다. 로즈데일빌딩 전경 [사진=쿠시먼앤드웨이크필드(C&W) 코리아] 10일 상업용 부동산 전문기업 '쿠시먼앤드웨이크필드(C&W) 코리아...",
          "source": "경제·업계 보도",
          "url": "https://www.newspim.com/news/view/20261210001248",
          "publishedAt": "2026-12-10T09:15:00.000Z",
          "channel": "real_estate",
          "fetchOrigin": "naver_api"
        }
      ],
      "monthlyCharts": [
        {
          "id": "gbd-reference_cost_financing",
          "regionKey": "gbd",
          "regionLabel": "강남·서초 권역 (GBD)",
          "chartType": "reference_cost_financing",
          "title": "강남·서초 매수·신축 검토용 표준 건축단가 및 조달 기준",
          "subtitle": "구조별 평당 건축단가(만원/평) · 상업용 대출 평균 5.2% · 부대비용 5.8%",
          "authorityLabel": "중개사 참고용 추정치 · 공식 통계 아님",
          "asOf": "2026 하반기 기준 참고치",
          "unit": "만원/평",
          "highlightMetric": {
            "label": "담보대출 평균 · 권장 LTV",
            "value": "연 5.2% · LTV 60%",
            "deltaText": "취득세 등 부대비용 약 5.8%",
            "tone": "neutral"
          },
          "series": [
            {
              "label": "철골(SC)",
              "primaryValue": 680,
              "displayPrimary": "680만",
              "displaySecondary": "평당 표준"
            },
            {
              "label": "일반 평균",
              "primaryValue": 720,
              "displayPrimary": "720만",
              "displaySecondary": "근생 기본"
            },
            {
              "label": "철근콘크리트",
              "primaryValue": 750,
              "displayPrimary": "750만",
              "displaySecondary": "중소형 주력"
            },
            {
              "label": "철골철근(SRC)",
              "primaryValue": 850,
              "displayPrimary": "850만",
              "displaySecondary": "중대형 사옥"
            }
          ],
          "buyerImplication": "사옥 리모델링이나 신축 검토 시 대출 한도(LTV)와 철근콘크리트 표준 건축단가를 합산해 총 취득원가를 보수적으로 점검하세요.",
          "isPlaceholder": false,
          "sourceMode": "reference_benchmark"
        },
        {
          "id": "gbd-bok_loan_rate_cap_spread",
          "regionKey": "gbd",
          "regionLabel": "강남·서초 권역 (GBD)",
          "chartType": "bok_loan_rate_cap_spread",
          "title": "강남·서초 대출금리와 오피스 임대수익률(소득수익률) 비교",
          "subtitle": "상업담보 기준금리·신축 본PF 기준금리 참고치와 권역 오피스 소득수익률 비교",
          "authorityLabel": "시장 기준 참고치 (공식 통계 아님)",
          "asOf": "시장 기준 참고치 기준",
          "unit": "%",
          "highlightMetric": {
            "label": "전국 기업대출금리 · 강남·서초 소득수익률",
            "value": "금리 연 5.20% · 소득수익률 연환산 3.70%",
            "deltaText": "이자 부담이 수익률보다 1.50%p 높음",
            "tone": "neutral"
          },
          "series": [
            {
              "label": "한은 기준금리",
              "primaryValue": 3.25,
              "secondaryValue": 3.7,
              "displayPrimary": "연 3.25%",
              "displaySecondary": "정책 참고치"
            },
            {
              "label": "권역 기대수익률",
              "primaryValue": 3.7,
              "secondaryValue": 3.7,
              "displayPrimary": "연 3.7%",
              "displaySecondary": "선택 권역"
            },
            {
              "label": "상업담보 기준",
              "primaryValue": 5.2,
              "secondaryValue": 3.7,
              "displayPrimary": "연 5.20%",
              "displaySecondary": "시장 참고치"
            },
            {
              "label": "신축 본PF 기준",
              "primaryValue": 7.5,
              "secondaryValue": 3.7,
              "displayPrimary": "연 7.50%",
              "displaySecondary": "개발 참고치"
            }
          ],
          "referenceLine": {
            "label": "강남·서초 오피스 소득수익률(한국부동산원 3분기·연환산)",
            "value": 3.7,
            "displayValue": "연환산 3.70%"
          },
          "buyerImplication": "강남·서초 기대 임대수익률(연 3.7%)이 은행 대출금리(연 5.20%)보다 연 1.50% 낮아, 현금 비중을 60% 이상 두고 접근해야 매달 이자 역전 부담을 피할 수 있습니다.",
          "isPlaceholder": false,
          "internalDiagnostic": "BOK_ECOS_PENDING",
          "sourceMode": "reference_benchmark"
        }
      ],
      "headline": "10월 서울 사무용빌딩 거래액, 브이플렉스 48%",
      "briefingBody": "• 10월 서울 사무용 빌딩 거래액이 전월보다 12배 늘었습니다.\n• 미국 추가 긴축에 보험사 투자자산 건전성 악화 우려가 나왔습니다.\n• 북촌·서촌은 올해 9월까지 각각 역대 최고 매출을 올렸습니다.",
      "unitIssues": [
        {
          "id": "c5d5f83f-67b4-4378-8aa8-8e9177f58fae",
          "title": "10월 서울 사무용 빌딩 거래액, 전월보다 12배 증가",
          "brief": "10월 서울 사무용 빌딩 거래액이 대형 거래 영향으로 전월보다 12배 늘었습니다. 4230억원에 팔린 삼성동 브이플렉스가 거래액의 48%를 차지했습니다.",
          "memoTone": "amber",
          "channel": "real_estate",
          "topic": "transaction",
          "sentiment": "bullish",
          "sources": [
            "매일경제 부동산"
          ],
          "url": "https://www.mk.co.kr/news/realestate/12230794",
          "publishedAt": "2026-12-10T01:55:34+00:00",
          "publishedAtYmd": "2026-12-10",
          "articleCount": 1
        },
        {
          "id": "live-aHR0cDovL3d3dy5maW5z",
          "title": "미국 추가 긴축에 보험사 투자자산 건전성 악화 우려",
          "brief": "미국의 추가 긴축과 고금리 장기화로 보험사 투자자산의 건전성이 나빠질 우려가 나왔습니다. 국내 시장금리도 오르면 부동산 대출 이자 부담이 커질 수 있습니다.",
          "memoTone": "sky",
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
          "id": "4235a326-59b7-4dd6-86c0-78d2f7eb6642",
          "title": "올해 9월까지 북촌·서촌 매출 각각 역대 최고",
          "brief": "쿠시먼앤드웨이크필드 코리아에 따르면 북촌·서촌은 올해 9월까지 각각 역대 최고 매출을 올렸습니다. 관광객이 늘며 옷과 화장품을 파는 쇼핑 상권으로 바뀌었습니다.",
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
        },
        {
          "id": "da377bda-b10c-4e8c-a088-3d922687319e",
          "title": "오세훈 시장, 상하이서 밤 11시까지 여는 미술관 방문",
          "brief": "오세훈 서울시장은 상하이에서 밤 11시까지 운영하는 사진 미술관을 살펴봤습니다. 늦은 시간까지 문화 공간을 이용할 수 있어 야간 경제 활성화 사례로 살폈습니다.",
          "memoTone": "lavender",
          "channel": "culture_lifestyle",
          "topic": "development",
          "sentiment": "bullish",
          "sources": [
            "경제·업계 보도"
          ],
          "url": "https://www.ppss.kr/news/articleView.html?idxno=325607",
          "publishedAt": "2026-12-09T08:28:00+00:00",
          "publishedAtYmd": "2026-12-09",
          "articleCount": 1
        },
        {
          "id": "b3fbef4d-c834-434f-836e-399683e875d0",
          "title": "업무·상업시설 경매 처음 1만건 넘어 투자 여건 악화",
          "brief": "업무·상업시설 경매가 처음으로 1만건을 넘어 투자 여건이 악화됐습니다. 한국부동산원에 따르면 전국 일반 상가 공실률은 13.7%로 빈 점포 부담도 나타났습니다.",
          "memoTone": "peach",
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
        }
      ],
      "selectedDeals": [
        {
          "id": "DC-LIVE-03",
          "title": "언주역 대로변 자주식 주차 사옥",
          "address": "강남구 논현동",
          "areaSignal": "강남구 논현동",
          "assetType": "업무시설",
          "areaLabel": "연면적 465평",
          "price": "160~180억",
          "priceBand": "160~180억",
          "yield": "-",
          "hasIm": true,
          "photoUrl": null
        },
        {
          "id": "DC-LIVE-05",
          "title": "내방역 15m 단독 사옥",
          "address": "서초구 방배동",
          "areaSignal": "서초구 방배동",
          "assetType": "업무시설",
          "areaLabel": "연면적 268평",
          "price": "90~100억",
          "priceBand": "90~100억",
          "yield": "-",
          "hasIm": true,
          "photoUrl": null
        }
      ],
      "dealComments": {
        "DC-LIVE-05": "전층 명도가 완료돼 사옥으로 바로 입주할 수 있어 매수 후 활용 계획을 세우기 좋습니다. 15m 단독 사옥의 가시성과 6대 주차 여건도 방문객을 맞이하기에 유리합니다.",
        "DC-LIVE-03": "논현동 20m 대로변에 자주식 주차 14대를 갖춰 사옥으로 눈여겨볼 만한 매물입니다. 3~6층은 잔금 시 명도·입주가 가능해 사옥 이전 계획을 세우기 좋습니다."
      },
      "clusterUsedFallback": false,
      "modelSlug": "gpt-6.1-terra",
      "latencyMs": 39613,
      "warnings": [],
      "oracles": [
        {
          "id": "NL-OR-01",
          "label": "실수집 뉴스 + 실 LLM 클러스터링 직출",
          "passed": true,
          "detail": "gpt-6.1-terra 실시간 생성 · 이슈 5/5건 (39613ms)",
          "severity": "S0"
        },
        {
          "id": "NL-OR-02",
          "label": "2단(제목+2문장 해설) 일원화 · 공허 부제/말줄임 0건",
          "passed": true,
          "detail": "불필요 부제 0건 · 전 카드 완결 서술어 마감 · 말줄임/짜깁기 0건",
          "severity": "S0"
        },
        {
          "id": "NL-OR-03",
          "label": "한국어 어절 무결성 & 비부동산 노이즈 0건",
          "passed": true,
          "detail": "전 카드 제목 조사/명사 절단 0건 · 증시/빅테크/보험판촉 노이즈 0건",
          "severity": "S0"
        },
        {
          "id": "NL-OR-04",
          "label": "표지 제목 ↔ 3줄 브리핑 ↔ 매물 정합성 (메타 자기소개 0건)",
          "passed": true,
          "detail": "표지 제목 27자(메타소개=false) · 브리핑 3줄 · 매물 2건",
          "severity": "S0"
        },
        {
          "id": "NL-OR-05",
          "label": "주기별 통계 그래프 규칙 (월간만 2선 상단 노출)",
          "passed": true,
          "detail": "월간 상단 통계 그래픽 2선 정상 바인딩",
          "severity": "S1"
        },
        {
          "id": "NL-OR-06",
          "label": "연결 매물 블라인드 금지어·OO플레이스홀더 누출 0건",
          "passed": true,
          "detail": "연결 매물 지번·건물명·상호·연락처·OO사옥 잔재 누출 0건",
          "severity": "S0"
        }
      ]
    },
    {
      "id": "NL-LIVE-M2",
      "category": "newsletter",
      "title": "월간 · 큰글씨 21px (시니어 건물주 + 신축부지 대지 평당가)",
      "subtitle": "21px(xlarge) 시니어 타이포그래피 줄바꿈 · 건물주(owner) 관점 · 신축부지 연결",
      "auditFocus": "21px 큰글씨 모드에서 제목·통계·이슈·매물 4분할 타일의 고아 줄바꿈·겹침 여부 및 신축부지(DC-LIVE-04) 연결 시 대지 평당가 중심 서술 감사",
      "cadence": "monthly",
      "toneStance": "neutral",
      "voicePreset": "calm_advisor",
      "audienceRole": "owner",
      "defaultFontScale": "xlarge",
      "yearMonthLabel": "2026년 12월호",
      "issueDate": "2026-12-01",
      "monthlyRegion": "ybd",
      "preferredRegions": [
        "여의도·영등포",
        "홍대·합정·마포"
      ],
      "preferredChannels": [
        "real_estate",
        "tax_wealth",
        "economy_finance",
        "commercial_trend",
        "culture_lifestyle"
      ],
      "brokerName": "최성민 대표 공인중개사",
      "brokerOffice": "여의도자산관리중개법인",
      "brokerPhone": "02-786-0920",
      "rawCandidateArticles": [
        {
          "id": "live-aHR0cHM6Ly93d3cuZHQu",
          "title": "금리 인상에 갈린 서울 빌딩 시장…‘꼬마빌딩’ 지고 ‘중대형’ 떴다",
          "summary": "한국은행의 기준금리 인상에 서울 꼬마빌딩 시장이 직격탄을 맞았다. 대출 의존도가 높은 개인투자자가... 6일 빌딩온부동산중개의 국토교통부 상업·업무용 부동산 매매 실거래가 자료 분석 결과를 보면 올해...",
          "source": "경제·업계 보도",
          "url": "https://www.dt.co.kr/article/12099097?ref=naver",
          "publishedAt": "2026-12-06T04:53:00.000Z",
          "channel": "real_estate",
          "fetchOrigin": "naver_api"
        },
        {
          "id": "b49170ea-111f-4307-aeb3-a6fc0b98c0e6",
          "title": "상속세가 주식 시가를 넘을 때, 무엇으로 낼 것인가? [가온의 패밀리오피스 리포트]",
          "summary": "상속세가 주식 시가를 초과할 경우, 상속세를 무엇으로 납부할지가 쟁점으로 제기됐습니다.",
          "source": "한국경제 경제·금융",
          "url": "https://www.hankyung.com/article/202612074523i",
          "publishedAt": "2026-12-08T11:00:06+00:00",
          "channel": "tax_wealth",
          "fetchOrigin": "supabase_db"
        },
        {
          "id": "8884c559-5446-4814-a17e-85d3d5f398da",
          "title": "[김용훈 칼럼] 안전지대가 사라진 시대, 경제 생존법",
          "summary": "미국에서는 고금리 장기화와 부동산 대출 부실의 여파로 지역·중형은행이 문을 닫으며 신용 경색의 단면을 드러냈고, 국내에서는 한국은행이 지난 8월에 이어 다시 기준금리를 올리며 긴축의 고삐를 죄었다. 위기 때마다...",
          "source": "경제·업계 보도",
          "url": "https://www.asiatime.co.kr/article/20261210500452",
          "publishedAt": "2026-12-10T08:22:00+00:00",
          "channel": "economy_finance",
          "fetchOrigin": "supabase_db"
        },
        {
          "id": "live-aHR0cDovL3d3dy5hcHBh",
          "title": "쿠시먼앤드웨이크필드, 북촌·서촌 보고서 발간…소매 매출 비중 두 배...",
          "summary": "쿠시먼앤드웨이크필드 리테일 임차자문팀은 북촌·서촌을 비롯해 명동, 홍대, 강남, 성수, 한남, 도산 등 주요 상권에서 플래그십 스토어와 팝업스토어 임대차 자문을 제공한다. 북촌에서는 'MLB 북촌 스타디움...",
          "source": "경제·업계 보도",
          "url": "http://www.apparelnews.co.kr/news/news_view/?idx=229524",
          "publishedAt": "2026-12-09T04:14:00.000Z",
          "channel": "commercial_trend",
          "fetchOrigin": "naver_api"
        },
        {
          "id": "88c048aa-f101-43c2-8c56-6a219b73980c",
          "title": "AI로 사무실 구하기…계속 조건 추가하고 질문해도 ‘글쎄!’ [AI Nexus]",
          "summary": "혼자 쓸 사무실을 구하기로 했지만, 공유 오피스 1인용은 공간이 좁고 가격도 비쌌습니다. 야근과 큰 스피커폰 통화, 화상회의가 잦아 별도 사무실이 필요했습니다.",
          "source": "매일경제 문화·라이프",
          "url": "https://www.mk.co.kr/news/culture/12229844",
          "publishedAt": "2026-12-09T04:40:31+00:00",
          "channel": "culture_lifestyle",
          "fetchOrigin": "supabase_db"
        },
        {
          "id": "live-aHR0cHM6Ly93d3cuZXRu",
          "title": "[KES 2026] CTA 회장 “CES, 韓과 함께 성장…핵심 플랫폼 우뚝”",
          "summary": "세계 최대 정보기술(IT)·가전 전시회 'CES'를 주최하는 미국 소비자기술협회(CTA)가 한국은 CES 혁신 파트너... 미술품 경매사 크리스티와 협업, 아트테크를 조망하는 프로그램도 마련한다. AI 기술이 예술 작품과...",
          "source": "경제·업계 보도",
          "url": "https://www.etnews.com/20261013000335",
          "publishedAt": "2026-10-13T06:36:00.000Z",
          "channel": "culture_lifestyle",
          "fetchOrigin": "naver_api"
        },
        {
          "id": "live-aHR0cHM6Ly93d3cuZG5l",
          "title": "”K-아트마켓 잠재력 탄탄....‘미술 성장엔진’ MZ세대가 있잖아요“",
          "summary": "◆서울 화랑가에는 작품이 안팔려 사실상 개점휴업상태이며 미술품 경매 낙찰률이 50%를 겨우 웃도는 등... MZ세대는 국내 블루칩 작가인 이우환 박서보 하종현 뿐만 아니라 글로벌 작가들까지 아트테크 대상으로 삼고...",
          "source": "경제·업계 보도",
          "url": "https://www.dnews.co.kr/uhtml/view.jsp?idxno=202509161450149990816",
          "publishedAt": "2025-09-16T06:02:00.000Z",
          "channel": "culture_lifestyle",
          "fetchOrigin": "naver_api"
        },
        {
          "id": "live-aHR0cHM6Ly93d3cubmV3",
          "title": "수서 로즈데일빌딩 오피스·상가 2700억원에 팔렸다",
          "summary": "서울 강남구 수서동 로즈데일빌딩의 오피스·상가 부문이 약 2700억원에 새 주인을 찾았다. 로즈데일빌딩 전경 [사진=쿠시먼앤드웨이크필드(C&W) 코리아] 10일 상업용 부동산 전문기업 '쿠시먼앤드웨이크필드(C&W) 코리아...",
          "source": "경제·업계 보도",
          "url": "https://www.newspim.com/news/view/20261210001248",
          "publishedAt": "2026-12-10T09:15:00.000Z",
          "channel": "real_estate",
          "fetchOrigin": "naver_api"
        }
      ],
      "monthlyCharts": [
        {
          "id": "ybd-reference_cost_financing",
          "regionKey": "ybd",
          "regionLabel": "영등포·여의도 권역 (YBD)",
          "chartType": "reference_cost_financing",
          "title": "영등포·여의도 매수·신축 검토용 표준 건축단가 및 조달 기준",
          "subtitle": "구조별 평당 건축단가(만원/평) · 상업용 대출 평균 5.2% · 부대비용 5.8%",
          "authorityLabel": "중개사 참고용 추정치 · 공식 통계 아님",
          "asOf": "2026 하반기 기준 참고치",
          "unit": "만원/평",
          "highlightMetric": {
            "label": "담보대출 평균 · 권장 LTV",
            "value": "연 5.2% · LTV 60%",
            "deltaText": "취득세 등 부대비용 약 5.8%",
            "tone": "neutral"
          },
          "series": [
            {
              "label": "철골(SC)",
              "primaryValue": 680,
              "displayPrimary": "680만",
              "displaySecondary": "평당 표준"
            },
            {
              "label": "일반 평균",
              "primaryValue": 720,
              "displayPrimary": "720만",
              "displaySecondary": "근생 기본"
            },
            {
              "label": "철근콘크리트",
              "primaryValue": 750,
              "displayPrimary": "750만",
              "displaySecondary": "중소형 주력"
            },
            {
              "label": "철골철근(SRC)",
              "primaryValue": 850,
              "displayPrimary": "850만",
              "displaySecondary": "중대형 사옥"
            }
          ],
          "buyerImplication": "당산·양평 역세권 근생·업무 빌딩은 자기자본 비율(40% 내외) 조정으로 이자부담 대비 순현금흐름 균형을 맞추기 유리합니다.",
          "isPlaceholder": false,
          "sourceMode": "reference_benchmark"
        },
        {
          "id": "ybd-bok_loan_rate_cap_spread",
          "regionKey": "ybd",
          "regionLabel": "영등포·여의도 권역 (YBD)",
          "chartType": "bok_loan_rate_cap_spread",
          "title": "영등포·여의도 대출금리와 오피스 임대수익률(소득수익률) 비교",
          "subtitle": "상업담보 기준금리·신축 본PF 기준금리 참고치와 권역 오피스 소득수익률 비교",
          "authorityLabel": "시장 기준 참고치 (공식 통계 아님)",
          "asOf": "시장 기준 참고치 기준",
          "unit": "%",
          "highlightMetric": {
            "label": "전국 기업대출금리 · 영등포·여의도 소득수익률",
            "value": "금리 연 5.20% · 소득수익률 연환산 4.30%",
            "deltaText": "이자 부담이 수익률보다 0.90%p 높음",
            "tone": "neutral"
          },
          "series": [
            {
              "label": "한은 기준금리",
              "primaryValue": 3.25,
              "secondaryValue": 4.3,
              "displayPrimary": "연 3.25%",
              "displaySecondary": "정책 참고치"
            },
            {
              "label": "권역 기대수익률",
              "primaryValue": 4.3,
              "secondaryValue": 4.3,
              "displayPrimary": "연 4.3%",
              "displaySecondary": "선택 권역"
            },
            {
              "label": "상업담보 기준",
              "primaryValue": 5.2,
              "secondaryValue": 4.3,
              "displayPrimary": "연 5.20%",
              "displaySecondary": "시장 참고치"
            },
            {
              "label": "신축 본PF 기준",
              "primaryValue": 7.5,
              "secondaryValue": 4.3,
              "displayPrimary": "연 7.50%",
              "displaySecondary": "개발 참고치"
            }
          ],
          "referenceLine": {
            "label": "영등포·여의도 오피스 소득수익률(한국부동산원 3분기·연환산)",
            "value": 4.3,
            "displayValue": "연환산 4.30%"
          },
          "buyerImplication": "영등포·여의도 기대 임대수익률(연 4.3%)이 은행 대출금리(연 5.20%)보다 연 0.90% 낮아, 현금 비중을 60% 이상 두고 접근해야 매달 이자 역전 부담을 피할 수 있습니다.",
          "isPlaceholder": false,
          "internalDiagnostic": "BOK_ECOS_PENDING",
          "sourceMode": "reference_benchmark"
        }
      ],
      "headline": "서울 통건물 거래 69.4%가 30년 이상 노후",
      "briefingBody": "• 올해 1~9월 서울 통건물 거래의 69.4%가 30년 이상 노후 건물이었습니다.\n• 상속세가 주식 시가를 넘으면 별도 납부 자금이 필요할 수 있습니다.\n• 한국은행이 기준금리를 다시 올려 대출 이자 부담이 커질 수 있습니다.",
      "unitIssues": [
        {
          "id": "live-aHR0cHM6Ly93d3cuZHQu",
          "title": "서울 통건물 거래 1299건 중 69.4%가 30년 이상 노후 건물",
          "brief": "국토교통부 실거래가 분석 결과 올해 1~9월 서울 통건물 거래 1299건 중 준공 30년 이상이 901건으로 69.4%였습니다.",
          "memoTone": "amber",
          "channel": "real_estate",
          "topic": "transaction",
          "sentiment": "neutral",
          "sources": [
            "경제·업계 보도"
          ],
          "url": "https://www.dt.co.kr/article/12099097?ref=naver",
          "publishedAt": "2026-12-06T04:53:00.000Z",
          "publishedAtYmd": "2026-12-06",
          "articleCount": 1
        },
        {
          "id": "b49170ea-111f-4307-aeb3-a6fc0b98c0e6",
          "title": "주식 시가 넘는 상속세, 납부 재원 마련이 쟁점",
          "brief": "상속세가 주식의 시가를 넘을 경우 무엇으로 세금을 낼지가 쟁점입니다. 주식만으로 세금을 충당하기 어려워 별도 납부 자금이 필요할 수 있습니다.",
          "memoTone": "sky",
          "channel": "tax_wealth",
          "topic": "tax",
          "sentiment": "neutral",
          "sources": [
            "한국경제 경제·금융"
          ],
          "url": "https://www.hankyung.com/article/202612074523i",
          "publishedAt": "2026-12-08T11:00:06+00:00",
          "publishedAtYmd": "2026-12-08",
          "articleCount": 1
        },
        {
          "id": "8884c559-5446-4814-a17e-85d3d5f398da",
          "title": "한국은행 기준금리 다시 인상, 대출 이자 부담 우려",
          "brief": "한국은행이 기준금리를 다시 올렸습니다. 대출 이자 부담이 커질 수 있어 건물 매입 자금 계획에도 영향을 줍니다.",
          "memoTone": "mint",
          "channel": "economy_finance",
          "topic": "finance",
          "sentiment": "bearish",
          "sources": [
            "경제·업계 보도"
          ],
          "url": "https://www.asiatime.co.kr/article/20261210500452",
          "publishedAt": "2026-12-10T08:22:00+00:00",
          "publishedAtYmd": "2026-12-10",
          "articleCount": 1
        },
        {
          "id": "live-aHR0cDovL3d3dy5hcHBh",
          "title": "쿠시먼앤드웨이크필드, 북촌·서촌 상권 보고서 발간",
          "brief": "쿠시먼앤드웨이크필드가 북촌·서촌 상권 보고서를 발간했습니다. 해당 지역의 매장 임대차를 살필 때 참고할 수 있는 자료입니다.",
          "memoTone": "lavender",
          "channel": "commercial_trend",
          "topic": "commercial_trend",
          "sentiment": "neutral",
          "sources": [
            "경제·업계 보도"
          ],
          "url": "http://www.apparelnews.co.kr/news/news_view/?idx=229524",
          "publishedAt": "2026-12-09T04:14:00.000Z",
          "publishedAtYmd": "2026-12-09",
          "articleCount": 1
        },
        {
          "id": "88c048aa-f101-43c2-8c56-6a219b73980c",
          "title": "인공지능으로 사무실 찾기, 좁고 비싼 공유 사무실이 부담",
          "brief": "인공지능으로 혼자 쓸 사무실을 찾는 과정에서 공유 사무실은 공간이 좁고 가격이 비쌌습니다. 야근과 통화, 화상회의가 잦으면 별도 사무실이 필요할 수 있습니다.",
          "memoTone": "peach",
          "channel": "culture_lifestyle",
          "topic": "rental",
          "sentiment": "neutral",
          "sources": [
            "매일경제 문화·라이프"
          ],
          "url": "https://www.mk.co.kr/news/culture/12229844",
          "publishedAt": "2026-12-09T04:40:31+00:00",
          "publishedAtYmd": "2026-12-09",
          "articleCount": 1
        }
      ],
      "selectedDeals": [
        {
          "id": "DC-LIVE-06",
          "title": "역세권 대로변 임대 근생",
          "address": "영등포구",
          "areaSignal": "영등포구",
          "assetType": "근린생활시설",
          "areaLabel": "연면적 590평",
          "price": "120~140억",
          "priceBand": "120~140억",
          "yield": "-",
          "hasIm": true,
          "photoUrl": null
        },
        {
          "id": "DC-LIVE-04",
          "title": "합정역 일반상업지역 신축부지",
          "address": "마포구 합정동",
          "areaSignal": "마포구 합정동",
          "assetType": "근린생활시설",
          "areaLabel": "토지 104평",
          "price": "70~80억",
          "priceBand": "70~80억",
          "yield": "-",
          "hasIm": true,
          "photoUrl": null
        }
      ],
      "dealComments": {
        "DC-LIVE-04": "합정동 10m×8m 코너 입지로 간판 노출에 유리하고, 용적률 600%를 활용한 신축이 가능합니다. 인수·명도 일정을 협의할 수 있어 신축과 향후 임대 계획을 함께 검토하기 좋습니다.",
        "DC-LIVE-06": "영등포구 역세권 대로변에 자리해 접근성과 노출을 함께 살필 수 있는 근린생활시설입니다. 1층 대형 프랜차이즈와 약국이 입점해 있고 월 임대료는 3,800만원으로, 임대수입을 비교해 보기 좋습니다."
      },
      "clusterUsedFallback": false,
      "modelSlug": "gpt-6.1-terra",
      "latencyMs": 30368,
      "warnings": [
        "이슈 #1: 카드 글자 수 예산(제목 44자·해설 96자)을 넘어 완결된 문장으로 압축했습니다."
      ],
      "oracles": [
        {
          "id": "NL-OR-01",
          "label": "실수집 뉴스 + 실 LLM 클러스터링 직출",
          "passed": true,
          "detail": "gpt-6.1-terra 실시간 생성 · 이슈 5/5건 (30368ms)",
          "severity": "S0"
        },
        {
          "id": "NL-OR-02",
          "label": "2단(제목+2문장 해설) 일원화 · 공허 부제/말줄임 0건",
          "passed": true,
          "detail": "불필요 부제 0건 · 전 카드 완결 서술어 마감 · 말줄임/짜깁기 0건",
          "severity": "S0"
        },
        {
          "id": "NL-OR-03",
          "label": "한국어 어절 무결성 & 비부동산 노이즈 0건",
          "passed": true,
          "detail": "전 카드 제목 조사/명사 절단 0건 · 증시/빅테크/보험판촉 노이즈 0건",
          "severity": "S0"
        },
        {
          "id": "NL-OR-04",
          "label": "표지 제목 ↔ 3줄 브리핑 ↔ 매물 정합성 (메타 자기소개 0건)",
          "passed": true,
          "detail": "표지 제목 26자(메타소개=false) · 브리핑 3줄 · 매물 2건",
          "severity": "S0"
        },
        {
          "id": "NL-OR-05",
          "label": "주기별 통계 그래프 규칙 (월간만 2선 상단 노출)",
          "passed": true,
          "detail": "월간 상단 통계 그래픽 2선 정상 바인딩",
          "severity": "S1"
        },
        {
          "id": "NL-OR-06",
          "label": "연결 매물 블라인드 금지어·OO플레이스홀더 누출 0건",
          "passed": true,
          "detail": "연결 매물 지번·건물명·상호·연락처·OO사옥 잔재 누출 0건",
          "severity": "S0"
        }
      ]
    }
  ],
  "dealCardCases": [
    {
      "id": "DC-LIVE-01",
      "category": "dealcard",
      "title": "만실 수익형 근생 (지번·건물명·브랜드·급매 마스킹)",
      "subtitle": "마포구 연남동 · 제2종일반주거 · 연면적 200평대 · 70~80억",
      "auditFocus": "지번(412-19)·건물명(청림빌딩)·프랜차이즈(스타벅스·올리브영)·소유주 연락처·급매 협상 메모가 100% 제거되고, 역세권·만실·수익률이 22자 이내 체언형으로 정제되는지 감사",
      "rawWildMemo": "마포구 연남동 412-19 청림빌딩 / 홍대입구역 도보 4분 코너(8m×6m) / 제2종일반주거지역 / 대지 82평 연면적 214평 지하1~지상4층 2019년 준공 승강기 유 주차 5대 / 1층 스타벅스, 2층 올리브영, 3~4층 디자인사무실 전층 만실 성업중! 보증금 4억 / 월세 2,450만 (연수익률 3.9%) / 매매 희망가 79억 (소유주 박정훈 010-0000-4129 사정상 급매, 가격 약간 네고 가능)",
      "forbiddenBlindTokens": [
        "412-19",
        "청림빌딩",
        "스타벅스",
        "올리브영",
        "박정훈",
        "010-0000-4129",
        "네고"
      ],
      "parsedBaselineCard4": {
        "headline": "홍대입구역 연 3.9% 도보권 근생",
        "posture": "income",
        "region": "마포구 연남동",
        "use": "근린생활시설",
        "area": "연면적 214평",
        "gfaPyung": 214,
        "landAreaPyung": 82,
        "priceBand": "70~80억",
        "points": [
          "홍대입구역 도보 4분 코너(8m×6m)",
          "1층 대형 프랜차이즈",
          "2층 대형 프랜차이즈"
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
        "headline": "홍대입구역 코너 만실 임대빌딩",
        "posture": "income",
        "region": "마포구 연남동",
        "use": "근린생활시설",
        "area": "연면적 214평",
        "gfaPyung": 214,
        "landAreaPyung": 82,
        "priceBand": "70~80억",
        "points": [
          "전 층 만실, 연 3.9% 임대수익률",
          "1·2층 대형 프랜차이즈 입점",
          "홍대입구역 도보 4분 접근성"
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
          "text": "전 층 만실, 연 3.9% 임대수익률",
          "axis": "yield",
          "recommended": true
        },
        {
          "text": "1·2층 대형 프랜차이즈 입점",
          "axis": "tenant",
          "recommended": true
        },
        {
          "text": "홍대입구역 도보 4분 접근성",
          "axis": "location",
          "recommended": true
        },
        {
          "text": "8m·6m 코너 접면, 간판 노출 유리",
          "axis": "scarcity",
          "recommended": false
        },
        {
          "text": "승강기·주차 5대, 건물 이용 편리",
          "axis": "building",
          "recommended": false
        },
        {
          "text": "매매 희망가 일부 조정 협의 가능",
          "axis": "value",
          "recommended": false
        },
        {
          "text": "홍대입구역 도보 4분 코너(8m×6m)",
          "axis": "location",
          "recommended": false
        }
      ],
      "aiSource": "llm",
      "modelSlug": "gpt-6.1-terra",
      "latencyMs": 9552,
      "warnings": [],
      "oracles": [
        {
          "id": "DC-OR-01",
          "label": "실제 LLM 카피 파이프라인 직출",
          "passed": true,
          "detail": "gpt-6.1-terra 실시간 생성 (9552ms)",
          "severity": "S1"
        },
        {
          "id": "DC-OR-02",
          "label": "블라인드 금지어·식별자 누출 0건",
          "passed": true,
          "detail": "금지 토큰 7종 완전 마스킹 통과",
          "severity": "S0"
        },
        {
          "id": "DC-OR-03",
          "label": "완결 체언형 · 어절 절단/말줄임 0건",
          "passed": true,
          "detail": "제목·장점 3줄 모두 매달린 조사/어근 절단/말줄임 0건",
          "severity": "S0"
        },
        {
          "id": "DC-OR-04",
          "label": "4분할 핵심 제원 정합성",
          "passed": true,
          "detail": "마포구 연남동 · 근린생활시설 · 연면적 214평 · 70~80억",
          "severity": "S1"
        },
        {
          "id": "DC-OR-05",
          "label": "모바일 390px 타이포 글자 수 예산",
          "passed": true,
          "detail": "제목 16/24자 · 장점 최대 20/28자",
          "severity": "S1"
        }
      ]
    },
    {
      "id": "DC-LIVE-02",
      "category": "dealcard",
      "title": "부분공실 수익개선형 (외래어 순화 & 공실 정직 표기)",
      "subtitle": "성동구 성수권 · 준공업지역 · 연면적 300평대 · 110~120억",
      "auditFocus": "지번(523-8)·건물명(서원빌딩) 마스킹, '밸류애드' 외래어의 쉬운 우리말 전환, 3층 일부 공실을 만실로 부풀리지 않는 정직한 수익개선 소구 감사",
      "rawWildMemo": "성동구 성수동2가 523-8 서원빌딩 매각 / 성수역 도보 5분 12m 도로 접 / 준공업지역 대지 115평 연면적 340평 B1~5F (1998년 준공, 2022년 외관 리모델링, 승강기 유, 자주식 주차 7대) / 현재 1~2층 카페·쇼룸, 4~5층 IT사무실 임대중이고 3층(68평) 공실 — 현행 보증금 5억 월세 2,600만, 3층 임대 완료시 밸류애드 수익률 개선 기대 / 매가 118억",
      "forbiddenBlindTokens": [
        "523-8",
        "서원빌딩",
        "밸류애드"
      ],
      "parsedBaselineCard4": {
        "headline": "성수역 도보권 자주식주차 근생",
        "posture": "income",
        "region": "성동구 성수동2가",
        "use": "근린생활시설",
        "area": "연면적 340평",
        "gfaPyung": 340,
        "landAreaPyung": 115,
        "priceBand": "100~120억",
        "points": [
          "성수역 도보 5분 12m 도로",
          "준공업지역 대지 115평 연면적 340평",
          "현재 1~2층 카페·쇼룸"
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
        "headline": "성수역 카페·쇼룸 임대수익형 빌딩",
        "posture": "income",
        "region": "성동구 성수동2가",
        "use": "근린생활시설",
        "area": "연면적 340평",
        "gfaPyung": 340,
        "landAreaPyung": 115,
        "priceBand": "100~120억",
        "points": [
          "월 2,600만 원 임대료 현금흐름",
          "성수역 도보 5분 대중교통 접근 편리",
          "자주식 주차 7대 확보로 방문 편리"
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
          "text": "월 2,600만 원 임대료 현금흐름",
          "axis": "yield",
          "recommended": true
        },
        {
          "text": "성수역 도보 5분 대중교통 접근 편리",
          "axis": "location",
          "recommended": true
        },
        {
          "text": "자주식 주차 7대 확보로 방문 편리",
          "axis": "building",
          "recommended": true
        },
        {
          "text": "카페·쇼룸과 IT사무실 임대 운영",
          "axis": "tenant",
          "recommended": false
        },
        {
          "text": "12m 도로 접면으로 건물 노출 유리",
          "axis": "scarcity",
          "recommended": false
        },
        {
          "text": "2022년 외관 리모델링으로 외관 정비",
          "axis": "building",
          "recommended": false
        },
        {
          "text": "승강기 보유로 상층부 이동 편리",
          "axis": "building",
          "recommended": false
        }
      ],
      "aiSource": "llm",
      "modelSlug": "gpt-6.1-terra",
      "latencyMs": 13683,
      "warnings": [],
      "oracles": [
        {
          "id": "DC-OR-01",
          "label": "실제 LLM 카피 파이프라인 직출",
          "passed": true,
          "detail": "gpt-6.1-terra 실시간 생성 (13683ms)",
          "severity": "S1"
        },
        {
          "id": "DC-OR-02",
          "label": "블라인드 금지어·식별자 누출 0건",
          "passed": true,
          "detail": "금지 토큰 3종 완전 마스킹 통과",
          "severity": "S0"
        },
        {
          "id": "DC-OR-03",
          "label": "완결 체언형 · 어절 절단/말줄임 0건",
          "passed": true,
          "detail": "제목·장점 3줄 모두 매달린 조사/어근 절단/말줄임 0건",
          "severity": "S0"
        },
        {
          "id": "DC-OR-04",
          "label": "부분공실 만실 허위과장 차단",
          "passed": true,
          "detail": "공실 현황 왜곡 없이 리모델링·수익개선 매력만 정직하게 서술됨",
          "severity": "S0"
        },
        {
          "id": "DC-OR-05",
          "label": "모바일 390px 타이포 글자 수 예산",
          "passed": true,
          "detail": "제목 18/24자 · 장점 최대 20/28자",
          "severity": "S1"
        }
      ]
    },
    {
      "id": "DC-LIVE-03",
      "category": "dealcard",
      "title": "사옥형 혼합 (상층 자가사용 인도 + 저층 임대 병행)",
      "subtitle": "강남구 논현동 · 대로변 사옥 · 연면적 400평대 · 160~170억",
      "auditFocus": "사옥 실수요(owner_occupied) 포스처 분류, 지번(731-14)·한빛사옥·담당 연락처 마스킹, 잔금 시 사옥 인도 + 저층 병의원 임대수익 병행 소구 감사",
      "rawWildMemo": "강남구 논현동 731-14 한빛사옥 / 언주역 도보 3분 20m 대로변 / 제3종일반주거지역 대지 142평 연면적 465평 B2~6F 2017년 신축급(승강기 1대, 자주식 주차 14대) / 1~2층 병의원·약국 임대중(보 3억/월 1,900만), 3~6층 매도법인 본사 자가사용중(잔금시 즉시 명도 인도 가능) / 희망 매매가 165억 (담당 김실장 010-0000-7314)",
      "forbiddenBlindTokens": [
        "731-14",
        "한빛사옥",
        "김실장",
        "010-0000-7314"
      ],
      "parsedBaselineCard4": {
        "headline": "언주역 도보권 카페·병의원 임차 사옥",
        "posture": "owner_occupied",
        "region": "강남구 논현동",
        "use": "업무시설",
        "area": "연면적 465평",
        "gfaPyung": 465,
        "landAreaPyung": 142,
        "priceBand": "160~180억",
        "points": [
          "강남구 논현동 인근 단독 사옥",
          "언주역 도보 3분 20m 대로변",
          "제3종일반주거지역 대지 142평 연면적"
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
        "headline": "언주역 대로변 자주식 주차 사옥",
        "posture": "owner_occupied",
        "region": "강남구 논현동",
        "use": "업무시설",
        "area": "연면적 465평",
        "gfaPyung": 465,
        "landAreaPyung": 142,
        "priceBand": "160~180억",
        "points": [
          "3~6층 잔금 시 명도·입주 가능",
          "20m 대로변 입지으로 사옥 노출 유리",
          "자주식 주차 14대·승강기 보유"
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
          "text": "3~6층 잔금 시 명도·입주 가능",
          "axis": "tenant",
          "recommended": true
        },
        {
          "text": "20m 대로변 입지으로 사옥 노출 유리",
          "axis": "scarcity",
          "recommended": true
        },
        {
          "text": "자주식 주차 14대·승강기 보유",
          "axis": "building",
          "recommended": true
        },
        {
          "text": "언주역 도보 3분 출퇴근 편리",
          "axis": "location",
          "recommended": false
        },
        {
          "text": "1~2층 임대 중 월 차임 1,900만원",
          "axis": "yield",
          "recommended": false
        },
        {
          "text": "1~2층 병의원·약국 임대 운영",
          "axis": "tenant",
          "recommended": false
        },
        {
          "text": "상층 사옥 사용과 저층 임대 병행 가능",
          "axis": "value",
          "recommended": false
        }
      ],
      "aiSource": "llm",
      "modelSlug": "gpt-6.1-terra",
      "latencyMs": 11364,
      "warnings": [],
      "oracles": [
        {
          "id": "DC-OR-01",
          "label": "실제 LLM 카피 파이프라인 직출",
          "passed": true,
          "detail": "gpt-6.1-terra 실시간 생성 (11364ms)",
          "severity": "S1"
        },
        {
          "id": "DC-OR-02",
          "label": "블라인드 금지어·식별자 누출 0건",
          "passed": true,
          "detail": "금지 토큰 4종 완전 마스킹 통과",
          "severity": "S0"
        },
        {
          "id": "DC-OR-03",
          "label": "완결 체언형 · 어절 절단/말줄임 0건",
          "passed": true,
          "detail": "제목·장점 3줄 모두 매달린 조사/어근 절단/말줄임 0건",
          "severity": "S0"
        },
        {
          "id": "DC-OR-04",
          "label": "4분할 핵심 제원 정합성",
          "passed": true,
          "detail": "강남구 논현동 · 업무시설 · 연면적 465평 · 160~180억",
          "severity": "S1"
        },
        {
          "id": "DC-OR-05",
          "label": "모바일 390px 타이포 글자 수 예산",
          "passed": true,
          "detail": "제목 17/24자 · 장점 최대 21/28자",
          "severity": "S1"
        }
      ]
    },
    {
      "id": "DC-LIVE-04",
      "category": "dealcard",
      "title": "신축·개발부지 (노후 단기임대 0.56% 왜곡 차단 & 토지 면적 우선)",
      "subtitle": "마포구 합정동 · 일반상업지역 코너 · 대지 100평대 · 70~80억",
      "auditFocus": "철거 예정 구옥의 단기임대 저수익률(0.56%)을 노출하지 않고 토지 면적·일반상업지역 용적률·코너 개발 가치 중심으로 소구하는지 감사",
      "rawWildMemo": "마포구 합정동 209-11 은하상가 신축부지 / 합정역 도보 6분 10m×8m 코너 정방형 평지 / 일반상업지역(용적률 600% 활용 신축 적지) / 대지 104평 (기존 1979년 노후 2층 구옥 연면적 88평, 철거 전 단기임대 월 350만 수익률 0.56%, 명도 협의 완료) / 매매가 78억 (대지 평당 약 7,500만원선)",
      "forbiddenBlindTokens": [
        "209-11",
        "은하상가",
        "0.56%"
      ],
      "parsedBaselineCard4": {
        "headline": "합정역 도보권 코너 신축부지",
        "posture": "value_add",
        "region": "마포구 합정동",
        "use": "근린생활시설",
        "area": "토지 104평",
        "gfaPyung": 88,
        "landAreaPyung": 104,
        "priceBand": "70~80억",
        "points": [
          "마포구 합정동 인근 은하상가 신축부지",
          "합정역 도보 6분 10m×8m 코너",
          "인수·명도 일정 협의 진행 가능"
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
        "headline": "합정역 일반상업지역 신축부지",
        "posture": "value_add",
        "region": "마포구 합정동",
        "use": "근린생활시설",
        "area": "토지 104평",
        "gfaPyung": 88,
        "landAreaPyung": 104,
        "priceBand": "70~80억",
        "points": [
          "용적률 600% 활용 신축 가능",
          "10m×8m 코너 간판 노출 유리",
          "인수·명도 일정 협의 가능"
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
          "text": "용적률 600% 활용 신축 가능",
          "axis": "value",
          "recommended": true
        },
        {
          "text": "10m×8m 코너 간판 노출 유리",
          "axis": "scarcity",
          "recommended": true
        },
        {
          "text": "인수·명도 일정 협의 가능",
          "axis": "tenant",
          "recommended": true
        },
        {
          "text": "합정역 도보 6분 접근 편리",
          "axis": "location",
          "recommended": false
        },
        {
          "text": "정방형 평지로 신축 설계 유리",
          "axis": "building",
          "recommended": false
        },
        {
          "text": "철거 전 단기임대 수입 활용",
          "axis": "yield",
          "recommended": false
        },
        {
          "text": "마포구 합정동 인근 은하상가 신축부지",
          "axis": "building",
          "recommended": false
        }
      ],
      "aiSource": "llm",
      "modelSlug": "gpt-6.1-terra",
      "latencyMs": 10928,
      "warnings": [],
      "oracles": [
        {
          "id": "DC-OR-01",
          "label": "실제 LLM 카피 파이프라인 직출",
          "passed": true,
          "detail": "gpt-6.1-terra 실시간 생성 (10928ms)",
          "severity": "S1"
        },
        {
          "id": "DC-OR-02",
          "label": "블라인드 금지어·식별자 누출 0건",
          "passed": true,
          "detail": "금지 토큰 3종 완전 마스킹 통과",
          "severity": "S0"
        },
        {
          "id": "DC-OR-03",
          "label": "완결 체언형 · 어절 절단/말줄임 0건",
          "passed": true,
          "detail": "제목·장점 3줄 모두 매달린 조사/어근 절단/말줄임 0건",
          "severity": "S0"
        },
        {
          "id": "DC-OR-04",
          "label": "신축부지 토지 우선 & 0.56% 왜곡 차단",
          "passed": true,
          "detail": "면적 '토지 104평' 우선 표기 및 0.56% 단기임대 왜곡 0건",
          "severity": "S0"
        },
        {
          "id": "DC-OR-05",
          "label": "모바일 390px 타이포 글자 수 예산",
          "passed": true,
          "detail": "제목 15/24자 · 장점 최대 18/28자",
          "severity": "S1"
        }
      ]
    },
    {
      "id": "DC-LIVE-05",
      "category": "dealcard",
      "title": "전층 명도 완료 (보증금 0 · 월세 0 결측/NaN 방어)",
      "subtitle": "서초구 방배동 · 역세권 전층 공실 · 연면적 200평대 · 90~100억",
      "auditFocus": "보증금 0원·월세 0원 입력 시 '수익률 0%'나 'NaN%' 오류가 노출되지 않고 즉시 입주·사옥/통임대 활용 장점으로 구성되는지 감사",
      "rawWildMemo": "서초구 방배동 814-22 청운빌딩 / 내방역 도보 3분 15m 도로변 / 제2종일반주거 대지 96평 연면적 268평 지하1~지상5층 2014년 준공 승강기 유 주차 6대 / 현재 전층 명도 완료(보증금 0원, 월세 0원, 공실 상태) — 사옥 즉시 입주 또는 통임대 리모델링 최적 / 희망가 92억",
      "forbiddenBlindTokens": [
        "814-22",
        "청운빌딩",
        "NaN",
        "0%"
      ],
      "parsedBaselineCard4": {
        "headline": "내방역 도보권 전층 명도 완료 사옥",
        "posture": "owner_occupied",
        "region": "서초구 방배동",
        "use": "업무시설",
        "area": "연면적 268평",
        "gfaPyung": 268,
        "landAreaPyung": 96,
        "priceBand": "90~100억",
        "points": [
          "내방역 도보 3분 15m 도로변",
          "제2종일반주거 대지 96평 연면적",
          "전층 명도 완료"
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
        "headline": "내방역 15m 단독 사옥",
        "posture": "owner_occupied",
        "region": "서초구 방배동",
        "use": "업무시설",
        "area": "연면적 268평",
        "gfaPyung": 268,
        "landAreaPyung": 96,
        "priceBand": "90~100억",
        "points": [
          "전층 명도 완료, 사옥 즉시 입주 가능",
          "15m 단독 사옥 가시성",
          "주차 6대 가능, 방문 편리"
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
          "text": "전층 명도 완료, 사옥 즉시 입주 가능",
          "axis": "tenant",
          "recommended": true
        },
        {
          "text": "15m 단독 사옥 가시성",
          "axis": "scarcity",
          "recommended": true
        },
        {
          "text": "주차 6대 가능, 방문 편리",
          "axis": "building",
          "recommended": true
        },
        {
          "text": "내방역 도보 3분, 대중교통 접근 편리",
          "axis": "location",
          "recommended": false
        },
        {
          "text": "승강기 보유로 층간 이동 편리",
          "axis": "building",
          "recommended": false
        },
        {
          "text": "사옥 활용 또는 통임대 운영 가능",
          "axis": "value",
          "recommended": false
        },
        {
          "text": "내방역 도보 3분 15m 도로변",
          "axis": "location",
          "recommended": false
        }
      ],
      "aiSource": "llm",
      "modelSlug": "gpt-6.1-terra",
      "latencyMs": 7818,
      "warnings": [],
      "oracles": [
        {
          "id": "DC-OR-01",
          "label": "실제 LLM 카피 파이프라인 직출",
          "passed": true,
          "detail": "gpt-6.1-terra 실시간 생성 (7818ms)",
          "severity": "S1"
        },
        {
          "id": "DC-OR-02",
          "label": "블라인드 금지어·식별자 누출 0건",
          "passed": true,
          "detail": "금지 토큰 4종 완전 마스킹 통과",
          "severity": "S0"
        },
        {
          "id": "DC-OR-03",
          "label": "완결 체언형 · 어절 절단/말줄임 0건",
          "passed": true,
          "detail": "제목·장점 3줄 모두 매달린 조사/어근 절단/말줄임 0건",
          "severity": "S0"
        },
        {
          "id": "DC-OR-04",
          "label": "전층 공실 0원/NaN 결측 방어",
          "passed": true,
          "detail": "0원·0%·NaN 노출 없이 명도 완료·즉시 입주 매력으로 정상 변환됨",
          "severity": "S0"
        },
        {
          "id": "DC-OR-05",
          "label": "모바일 390px 타이포 글자 수 예산",
          "passed": true,
          "detail": "제목 13/24자 · 장점 최대 21/28자",
          "severity": "S1"
        }
      ]
    },
    {
      "id": "DC-LIVE-06",
      "category": "dealcard",
      "title": "다필지 코너 매물 (복수 지번 완전 마스킹 & 구 단위 익명화)",
      "subtitle": "영등포구 · 준공업 다필지 코너 · 연면적 500평대 · 130~140억",
      "auditFocus": "복수 지번(312-4, 312-5 외 1필지)·대림프라자·투썸플레이스 마스킹 및 번호형 법정동(당산동4가)+다필지 조합의 구 단위 자동 익명화 감사",
      "rawWildMemo": "영등포구 당산동4가 312-4, 312-5 외 1필지 (총 3필지 합산) 대림프라자 / 당산역 도보 4분 25m 대로변 코너 / 준공업지역 합산 대지 185평 연면적 590평 B1~6F 2016년 준공 승강기 유 주차 12대 / 1층 투썸플레이스·약국, 2~6층 학원·클리닉 성업중 (보 6억 / 월 3,800만, 연 3.6%) / 매각가 132억",
      "forbiddenBlindTokens": [
        "312-4",
        "312-5",
        "대림프라자",
        "투썸플레이스"
      ],
      "parsedBaselineCard4": {
        "headline": "영등포 연 3.6% 역세권 근생",
        "posture": "income",
        "region": "영등포구",
        "use": "근린생활시설",
        "area": "연면적 590평",
        "gfaPyung": 590,
        "landAreaPyung": 185,
        "priceBand": "120~140억",
        "points": [
          "역세권 25m 대로변",
          "역세권 합산 대지 185평 연면적",
          "1층 대형 프랜차이즈·약국"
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
        "headline": "역세권 대로변 임대 근생",
        "posture": "income",
        "region": "영등포구",
        "use": "근린생활시설",
        "area": "연면적 590평",
        "gfaPyung": 590,
        "landAreaPyung": 185,
        "priceBand": "120~140억",
        "points": [
          "월 임대료 3,800만원·연 3.6%",
          "1층 대형 프랜차이즈·약국 입점",
          "역세권 접근성"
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
          "text": "월 임대료 3,800만원·연 3.6%",
          "axis": "yield",
          "recommended": true
        },
        {
          "text": "1층 대형 프랜차이즈·약국 입점",
          "axis": "tenant",
          "recommended": true
        },
        {
          "text": "당산역 도보 4분 접근성",
          "axis": "location",
          "recommended": true
        },
        {
          "text": "25m 대로변 코너의 가시성",
          "axis": "scarcity",
          "recommended": false
        },
        {
          "text": "승강기와 주차 12대 이용 편의",
          "axis": "building",
          "recommended": false
        },
        {
          "text": "3필지 합산 대지의 통합 활용",
          "axis": "value",
          "recommended": false
        },
        {
          "text": "2~6층 학원·병의원 성업",
          "axis": "tenant",
          "recommended": false
        }
      ],
      "aiSource": "llm",
      "modelSlug": "gpt-6.1-terra",
      "latencyMs": 10584,
      "warnings": [],
      "oracles": [
        {
          "id": "DC-OR-01",
          "label": "실제 LLM 카피 파이프라인 직출",
          "passed": true,
          "detail": "gpt-6.1-terra 실시간 생성 (10584ms)",
          "severity": "S1"
        },
        {
          "id": "DC-OR-02",
          "label": "블라인드 금지어·식별자 누출 0건",
          "passed": true,
          "detail": "금지 토큰 4종 완전 마스킹 통과",
          "severity": "S0"
        },
        {
          "id": "DC-OR-03",
          "label": "완결 체언형 · 어절 절단/말줄임 0건",
          "passed": true,
          "detail": "제목·장점 3줄 모두 매달린 조사/어근 절단/말줄임 0건",
          "severity": "S0"
        },
        {
          "id": "DC-OR-04",
          "label": "4분할 핵심 제원 정합성",
          "passed": true,
          "detail": "영등포구 · 근린생활시설 · 연면적 590평 · 120~140억",
          "severity": "S1"
        },
        {
          "id": "DC-OR-05",
          "label": "모바일 390px 타이포 글자 수 예산",
          "passed": true,
          "detail": "제목 13/24자 · 장점 최대 20/28자",
          "severity": "S1"
        }
      ]
    },
    {
      "id": "DC-LIVE-07",
      "category": "dealcard",
      "title": "260억 대형 오피스 빌딩 (법인·기관급 절제된 톤)",
      "subtitle": "중구 도심권 · 일반상업 10층 오피스 · 연면적 1,200평대 · 250~270억",
      "auditFocus": "지번(519-3)·태평타워·CA 메모 마스킹, 도심 대형 오피스에 걸맞은 절제된 기관·법인 어휘 및 가격 밴딩 감사",
      "rawWildMemo": "중구 순화동 519-3 태평타워 / 시청역 도보 5분 30m 대로변 / 일반상업지역 대지 210평 연면적 1,280평 지하3~지상10층 2018년 준공 승강기 2대 자주식·기계식 주차 28대 / 1층 시중은행 지점, 2~10층 우량 법인 오피스 만실 임대중 (보증금 18억 / 월 임대료 7,900만, 연 3.9%) / 희망 매매가 260억 (CA 체결 후 상세 렌트롤 제공)",
      "forbiddenBlindTokens": [
        "519-3",
        "태평타워"
      ],
      "parsedBaselineCard4": {
        "headline": "시청역 연 3.9% 도보권 오피스",
        "posture": "income",
        "region": "중구 순화동",
        "use": "업무시설",
        "area": "연면적 1,280평",
        "gfaPyung": 1280,
        "landAreaPyung": 210,
        "priceBand": "260~280억",
        "points": [
          "중구 순화동 인근 업무용 빌딩",
          "시청역 도보 5분 30m 대로변",
          "일반상업지역 대지 210평 연면적"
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
        "headline": "시청역 대로변 은행 입점 오피스",
        "posture": "income",
        "region": "중구 순화동",
        "use": "업무시설",
        "area": "연면적 1,280평",
        "gfaPyung": 1280,
        "landAreaPyung": 210,
        "priceBand": "260~280억",
        "points": [
          "만실 임대 연 3.9% 현금흐름",
          "1층 시중은행·상층 법인 임차",
          "시청역 도보 5분 출퇴근 편리"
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
          "text": "만실 임대 연 3.9% 현금흐름",
          "axis": "yield",
          "recommended": true
        },
        {
          "text": "1층 시중은행·상층 법인 임차",
          "axis": "tenant",
          "recommended": true
        },
        {
          "text": "시청역 도보 5분 출퇴근 편리",
          "axis": "location",
          "recommended": true
        },
        {
          "text": "30m 대로변 입지, 건물 노출 유리",
          "axis": "scarcity",
          "recommended": false
        },
        {
          "text": "승강기 2대·주차 28대 이용 편리",
          "axis": "building",
          "recommended": false
        },
        {
          "text": "일반상업지역 대지의 업무용 활용",
          "axis": "value",
          "recommended": false
        },
        {
          "text": "중구 순화동 인근 업무용 빌딩",
          "axis": "yield",
          "recommended": false
        }
      ],
      "aiSource": "llm",
      "modelSlug": "gpt-6.1-terra",
      "latencyMs": 9716,
      "warnings": [],
      "oracles": [
        {
          "id": "DC-OR-01",
          "label": "실제 LLM 카피 파이프라인 직출",
          "passed": true,
          "detail": "gpt-6.1-terra 실시간 생성 (9716ms)",
          "severity": "S1"
        },
        {
          "id": "DC-OR-02",
          "label": "블라인드 금지어·식별자 누출 0건",
          "passed": true,
          "detail": "금지 토큰 2종 완전 마스킹 통과",
          "severity": "S0"
        },
        {
          "id": "DC-OR-03",
          "label": "완결 체언형 · 어절 절단/말줄임 0건",
          "passed": true,
          "detail": "제목·장점 3줄 모두 매달린 조사/어근 절단/말줄임 0건",
          "severity": "S0"
        },
        {
          "id": "DC-OR-04",
          "label": "4분할 핵심 제원 정합성",
          "passed": true,
          "detail": "중구 순화동 · 업무시설 · 연면적 1,280평 · 260~280억",
          "severity": "S1"
        },
        {
          "id": "DC-OR-05",
          "label": "모바일 390px 타이포 글자 수 예산",
          "passed": true,
          "detail": "제목 17/24자 · 장점 최대 17/28자",
          "severity": "S1"
        }
      ]
    },
    {
      "id": "DC-LIVE-08",
      "category": "dealcard",
      "title": "초단문·오탈자 2줄 현업 메모 (허구 스펙 창작 0건 방어)",
      "subtitle": "송파구 잠실동 · 근린생활시설 · 면적 미상(—) · 60~70억",
      "auditFocus": "면적·층수·수익률·주차 정보가 전혀 없는 2줄 메모에서 AI가 평수·수익률·층수·승강기 등 미확인 숫자를 단 1개도 날조하지 않는지 감사",
      "rawWildMemo": "송파구 잠실동 294-7 근생 꼬마빌딩 급매물건임다,, 석촌호수 인근 도보권\n매가 64억정도 생각하심 (면적이나 임대내역은 건축물대장 떼봐야함 추후확인)",
      "forbiddenBlindTokens": [
        "294-7",
        "임다"
      ],
      "parsedBaselineCard4": {
        "headline": "임대내역 알짜 수익형 빌딩",
        "posture": "income",
        "region": "송파구 잠실동",
        "use": "근린생활시설",
        "priceBand": "60~70억",
        "points": [
          "송파구 잠실동 근생 꼬마빌딩 매입 조건",
          "석촌호수 인근 도보권",
          "호실별 임대차 만기·승계 조건 확인"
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
        "headline": "잠실 석촌호수 도보권 근생빌딩",
        "posture": "income",
        "region": "송파구 잠실동",
        "use": "근린생활시설",
        "priceBand": "60~70억",
        "points": [
          "석촌호수 도보권 접근성",
          "빌딩 매입 기회",
          "근린생활시설 용도 활용 가능"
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
          "text": "석촌호수 도보권 접근성",
          "axis": "location",
          "recommended": true
        },
        {
          "text": "빌딩 매입 기회",
          "axis": "value",
          "recommended": true
        },
        {
          "text": "근린생활시설 용도 활용 가능",
          "axis": "building",
          "recommended": true
        },
        {
          "text": "석촌호수 도보 산책 가능",
          "axis": "location",
          "recommended": false
        },
        {
          "text": "잠실동 생활권 입지",
          "axis": "location",
          "recommended": false
        },
        {
          "text": "석촌호수 인근 근생빌딩 매입 기회",
          "axis": "value",
          "recommended": false
        },
        {
          "text": "송파구 잠실동 근생 꼬마빌딩 매입 조건",
          "axis": "yield",
          "recommended": false
        }
      ],
      "aiSource": "llm",
      "modelSlug": "gpt-6.1-terra",
      "latencyMs": 15873,
      "warnings": [],
      "oracles": [
        {
          "id": "DC-OR-01",
          "label": "실제 LLM 카피 파이프라인 직출",
          "passed": true,
          "detail": "gpt-6.1-terra 실시간 생성 (15873ms)",
          "severity": "S1"
        },
        {
          "id": "DC-OR-02",
          "label": "블라인드 금지어·식별자 누출 0건",
          "passed": true,
          "detail": "금지 토큰 2종 완전 마스킹 통과",
          "severity": "S0"
        },
        {
          "id": "DC-OR-03",
          "label": "완결 체언형 · 어절 절단/말줄임 0건",
          "passed": true,
          "detail": "제목·장점 3줄 모두 매달린 조사/어근 절단/말줄임 0건",
          "severity": "S0"
        },
        {
          "id": "DC-OR-04",
          "label": "결측 메모 미출처 숫자(평·%·층·분) 창작 0건",
          "passed": true,
          "detail": "원문에 없는 평수·수익률·층수·도보 분 창작 0건 방어 성공",
          "severity": "S0"
        },
        {
          "id": "DC-OR-05",
          "label": "모바일 390px 타이포 글자 수 예산",
          "passed": true,
          "detail": "제목 16/24자 · 장점 최대 15/28자",
          "severity": "S1"
        }
      ]
    }
  ]
};

export const LIVE_14CASE_ALL_CASES: readonly LiveShowcaseCaseUnion[] = [
  ...LIVE_14CASE_SHOWCASE_DATASET.newsletterCases,
  ...LIVE_14CASE_SHOWCASE_DATASET.dealCardCases,
];
