/**
 * @file src/lib/qa/live-14case-showcase-snapshot.ts
 * @description 실제 뉴스 API + 실제 프로덕션 LLM 파이프라인(allowMock: false) 직출 14종 감사 스냅샷 SSOT.
 * Generated at: 2026-12-12T05:13:12.359Z
 * Command: npx tsx --env-file=.env.local scripts/qa/generate-live-14case-audit-showcase.ts
 */
import type {
  Live14CaseShowcaseDataset,
  LiveShowcaseCaseUnion,
} from "./live-14case-showcase-types";

export const LIVE_14CASE_SHOWCASE_DATASET: Live14CaseShowcaseDataset = {
  "generatedAt": "2026-12-12T05:13:12.359Z",
  "generatorCommand": "npx tsx --env-file=.env.local scripts/qa/generate-live-14case-audit-showcase.ts",
  "modelSlug": "gpt-6.1-terra",
  "liveNewsFetchedCount": 57,
  "naverApiCount": 22,
  "rssCount": 13,
  "dbPoolCount": 27,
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
          "id": "live-YPnaLlYXbjm-PnJR",
          "title": "세무법인HKL '稅相 읽기'⑳ '꼬마빌딩' 증여세 폭탄 현실화?…대법원, 과...",
          "summary": "이른바 '꼬마빌딩' 등 비주거용 부동산에 대한 과세관청의 '소급감정(사후 감정평가)'을 통한 시가 과세... 쟁점의 배경 : '시가주의' 원칙과 보충적 평가방법의 틈새 현행 「상속세 및 증여세법(상증세법)」 제60조 제1항은...",
          "source": "경제·업계 보도",
          "url": "http://www.intn.co.kr/news/articleView.html?idxno=2050304",
          "publishedAt": "2026-04-22T00:06:00.000Z",
          "channel": "tax_wealth",
          "fetchOrigin": "naver_api"
        },
        {
          "id": "live-foqAF5ULWlTKCLBD",
          "title": "금리 인상에 갈린 서울 빌딩 시장…‘꼬마빌딩’ 지고 ‘중대형’ 떴다",
          "summary": "한국은행의 기준금리 인상에 서울 꼬마빌딩 시장이 직격탄을 맞았다. 대출 의존도가 높은 개인투자자가... 6일 빌딩온부동산중개의 국토교통부 상업·업무용 부동산 매매 실거래가 자료 분석 결과를 보면 올해...",
          "source": "경제·업계 보도",
          "url": "https://www.dt.co.kr/article/12099097?ref=naver",
          "publishedAt": "2026-12-06T04:53:00.000Z",
          "channel": "real_estate",
          "fetchOrigin": "naver_api"
        },
        {
          "id": "live-6MCjDrGbiJhNzAOt",
          "title": "낡은 빌딩에 뭉칫돈… ‘땅값’ 노린 강남 투자자들",
          "summary": "국토교통부 실거래가를 분석한 결과 올해 1~9월 서울 통건물 거래 1299건 가운데 준공 30년 이상 노후 건물은 901건으로 전체의 69.4%를 차지했다. 통건물은 개별 호실이 아닌 건물 전체를 매매하는 형태로, 꼬마빌딩과...",
          "source": "경제·업계 보도",
          "url": "https://www.dt.co.kr/article/12095988?ref=naver",
          "publishedAt": "2026-11-18T21:12:00.000Z",
          "channel": "real_estate",
          "fetchOrigin": "naver_api"
        },
        {
          "id": "live-uBgngd1CPgsworRU",
          "title": "서초 재건축 12곳 ‘재초환 초비상’…이달 중 국토부 유권해석 분수령",
          "summary": "빌딩 매매가 2년새 13% 급락 핵심 요약: 강남구 중소형 빌딩 3.3㎡당 실거래가가 2024년 4분기... 올해 거래된 강남구 꼬마빌딩 25건 중 호가 대비 평균 13% 낮게 거래됐고, 300억원 이상 중대형 매물은 21.9%까지 가격이...",
          "source": "서울경제",
          "url": "https://www.sedaily.com/article/20115280?ref=naver",
          "publishedAt": "2026-11-17T01:28:00.000Z",
          "channel": "real_estate",
          "fetchOrigin": "naver_api"
        }
      ],
      "monthlyCharts": [],
      "headline": "삼성동 대형 매각, 서울 오피스 약 12배",
      "briefingBody": "• 10월 서울 오피스빌딩 거래액의 48%는 삼성동 브이플렉스 거래였습니다.\n• 미국 추가 긴축 속 보험사 대체투자 자산의 건전성 저하가 우려됩니다.\n• 사후 감정가는 증여 당시 객관적 거래가치를 반영해야 시가로 인정됩니다.",
      "unitIssues": [
        {
          "id": "c5d5f83f-67b4-4378-8aa8-8e9177f58fae",
          "title": "10월 서울 오피스빌딩 거래액, 전월의 약 12배로 증가",
          "brief": "10월 서울 오피스빌딩 거래액이 전월의 약 12배로 늘었습니다. 4,230억 원에 팔린 삼성동 브이플렉스가 거래액의 48%를 차지해 대형 거래 비중이 컸습니다.",
          "memoTone": "sky",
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
          "id": "live-wyj4yJ0R0shTPD_9",
          "title": "미국 추가 긴축에 보험사 투자자산 건전성 우려",
          "brief": "미국의 추가 긴축 속에 고금리가 길어지면 보험사 대체투자 자산의 건전성이 나빠질 우려가 있습니다. 국내 시장금리도 오르면 빌딩 대출 이자 부담이 커질 수 있습니다.",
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
          "id": "live-YPnaLlYXbjm-PnJR",
          "title": "상증세법 제60조, 꼬마빌딩 사후 감정 과세 쟁점",
          "brief": "상증세법 제60조를 둘러싸고 꼬마빌딩의 사후 감정평가에 따른 시가 과세가 쟁점입니다. 사후 감정가가 증여 당시 객관적 거래가치를 반영해야 시가로 인정됩니다.",
          "memoTone": "peach",
          "channel": "tax_wealth",
          "topic": "tax",
          "sentiment": "bearish",
          "sources": [
            "경제·업계 보도"
          ],
          "url": "http://www.intn.co.kr/news/articleView.html?idxno=2050304",
          "publishedAt": "2026-04-22T00:06:00.000Z",
          "publishedAtYmd": "2026-04-22",
          "articleCount": 1
        }
      ],
      "selectedDeals": [
        {
          "id": "DC-LIVE-03",
          "title": "언주역 3분 대로변, 3~6층 잔금 후 입주",
          "address": "강남구 논현동",
          "areaSignal": "강남구 논현동",
          "assetType": "사옥형 빌딩",
          "areaLabel": "연면적 400평대",
          "price": "160억대",
          "priceBand": "160억대",
          "photoUrl": null,
          "yield": "-",
          "hasIm": true
        },
        {
          "id": "DC-LIVE-05",
          "title": "내방역 3분, 전층 명도 완료 사옥",
          "address": "서초구 방배동",
          "areaSignal": "서초구 방배동",
          "assetType": "사옥형 빌딩",
          "areaLabel": "연면적 200평대",
          "price": "90억대",
          "priceBand": "90억대",
          "photoUrl": null,
          "yield": "-",
          "hasIm": true
        }
      ],
      "dealComments": {
        "DC-LIVE-05": "내방역 3분, 15m 도로변으로 사옥 접근성이 좋습니다. 전층 명도 완료로 즉시 입주하거나 통임대를 검토하실 수 있습니다.",
        "DC-LIVE-03": "언주역 3분 20m 대로변 사옥형 매물입니다. 1~2층 병의원·약국이 임차 중이며 임대료는 합산 월 1,900만원대입니다."
      },
      "clusterUsedFallback": false,
      "modelSlug": "gpt-6.1-terra",
      "latencyMs": 44782,
      "warnings": [],
      "oracles": [
        {
          "id": "NL-OR-01",
          "label": "실수집 뉴스 + 실 LLM 클러스터링 직출 · 5채널 비중복",
          "passed": true,
          "detail": "gpt-6.1-terra 실시간 생성 · 이슈 3/3건 · 채널 3종 (44782ms)",
          "severity": "S0"
        },
        {
          "id": "NL-OR-02",
          "label": "2단(제목+2문장 해설) 일원화 · 공허 부제/말줄임 0건",
          "passed": true,
          "detail": "불필요 부제 0건 · 전 카드 2문장 완결 서술어 마감 · 말줄임/짜깁기 0건",
          "severity": "S0"
        },
        {
          "id": "NL-OR-03",
          "label": "한국어 어절 무결성 & 비부동산 노이즈 0건",
          "passed": true,
          "detail": "전 카드 제목 조사/명사 절단 0건 · 증시/빅테크/주담대 노이즈 및 결함어 0건",
          "severity": "S0"
        },
        {
          "id": "NL-OR-04",
          "label": "표지 제목 ↔ 3줄 브리핑 ↔ 매물 정합성 (메타 자기소개 0건)",
          "passed": true,
          "detail": "표지 제목 23자(메타소개=false) · 브리핑 3줄 · 매물 2건",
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
          "id": "feed-6QKFzYijKmnCMWWw",
          "title": "성수동 '무신사 메가스토어' 5개 층 공사…쿠시먼, 예산 10% 아꼈다",
          "summary": "상업용 부동산 서비스 기업 쿠시먼앤드웨이크필드 코리아가 '무신사 메가스토어 성수' 프로젝트관리(PM)를 총괄하며 설계변경 금액 검토 등을 통해 예산 대비 10%의 비용을 절감했다고 10일 밝혔다. 쿠시먼앤드웨이크필드 코리아는 서울 성동구 성수동 무신사 성수 S1 건물에 들어선 대형 오프라인 매장 '무신사 메가스토어 성수'의 PM 용역을 최근 마쳤다. 지난 4월 개점한 이 매장은 지하 1층~지상 4층, 연면적 약 6611㎡ 규모다. 무신사 스토어, 무신사 스탠다드 같은 패션 매장과 첫 단독 오프라인 뷰티 매장, 식음료(F&B",
          "source": "아시아경제 부동산",
          "url": "https://view.asiae.co.kr/article/2026121016312988755",
          "publishedAt": "2026-12-10T07:55:15.000Z",
          "channel": "real_estate",
          "fetchOrigin": "press_rss"
        },
        {
          "id": "feed-ULjL7cv-AWoJOzhV",
          "title": "24시간 활력경제 한눈에!「오늘밤 서울은?」캠페인 참여하세요!",
          "summary": "2026 서울윈터페스티벌·야간명소 안내 '오늘밤 서울은' 캠페인 진행입니다. 12월10~31일 스탬프투어·테마코스·보드게임 참여시 치킨 등 경품 480명 증정입니다.",
          "source": "서울시 경제 공식",
          "url": "https://news.seoul.go.kr/economy/archives/575551",
          "publishedAt": "2026-12-10T02:10:48.000Z",
          "channel": "commercial_trend",
          "fetchOrigin": "press_rss"
        },
        {
          "id": "1b1aa2e3-5d65-4533-aa91-b67a616e3472",
          "title": "[머니톡스] 연준의 '긴축파고'…익숙한 저금리 환경은 잊어라",
          "summary": "저금리 때 발행한 회사채와 부동산 프로젝트파이낸싱(PF), 변동금리 대출이 고금리로 갈아타야 하는 시점이 오면 한계기업과 취약 차주가 먼저 유동성 경색에 직면할 수밖에 없다. 한국은행 역시 연준의 긴축 행보에...",
          "source": "연합뉴스",
          "url": "https://www.yna.co.kr/view/AKR20261210034100546?input=1195m",
          "publishedAt": "2026-12-09T23:30:00+00:00",
          "channel": "economy_finance",
          "fetchOrigin": "supabase_db"
        },
        {
          "id": "live-foqAF5ULWlTKCLBD",
          "title": "금리 인상에 갈린 서울 빌딩 시장…‘꼬마빌딩’ 지고 ‘중대형’ 떴다",
          "summary": "한국은행의 기준금리 인상에 서울 꼬마빌딩 시장이 직격탄을 맞았다. 대출 의존도가 높은 개인투자자가... 6일 빌딩온부동산중개의 국토교통부 상업·업무용 부동산 매매 실거래가 자료 분석 결과를 보면 올해...",
          "source": "경제·업계 보도",
          "url": "https://www.dt.co.kr/article/12099097?ref=naver",
          "publishedAt": "2026-12-06T04:53:00.000Z",
          "channel": "real_estate",
          "fetchOrigin": "naver_api"
        },
        {
          "id": "live-6MCjDrGbiJhNzAOt",
          "title": "낡은 빌딩에 뭉칫돈… ‘땅값’ 노린 강남 투자자들",
          "summary": "국토교통부 실거래가를 분석한 결과 올해 1~9월 서울 통건물 거래 1299건 가운데 준공 30년 이상 노후 건물은 901건으로 전체의 69.4%를 차지했다. 통건물은 개별 호실이 아닌 건물 전체를 매매하는 형태로, 꼬마빌딩과...",
          "source": "경제·업계 보도",
          "url": "https://www.dt.co.kr/article/12095988?ref=naver",
          "publishedAt": "2026-11-18T21:12:00.000Z",
          "channel": "real_estate",
          "fetchOrigin": "naver_api"
        },
        {
          "id": "live-uBgngd1CPgsworRU",
          "title": "서초 재건축 12곳 ‘재초환 초비상’…이달 중 국토부 유권해석 분수령",
          "summary": "빌딩 매매가 2년새 13% 급락 핵심 요약: 강남구 중소형 빌딩 3.3㎡당 실거래가가 2024년 4분기... 올해 거래된 강남구 꼬마빌딩 25건 중 호가 대비 평균 13% 낮게 거래됐고, 300억원 이상 중대형 매물은 21.9%까지 가격이...",
          "source": "서울경제",
          "url": "https://www.sedaily.com/article/20115280?ref=naver",
          "publishedAt": "2026-11-17T01:28:00.000Z",
          "channel": "real_estate",
          "fetchOrigin": "naver_api"
        }
      ],
      "monthlyCharts": [],
      "headline": "쿠시먼 PM 사례, 성수 대형 매장 예산 10% 절감",
      "briefingBody": "• 쿠시먼은 성수 무신사 매장 조성비를 예산 대비 10% 줄였다고 했습니다.\n• 연준 긴축 속 개발 대출과 변동금리 대출의 고금리 차환이 우려됩니다.\n• 서울 야간명소 안내 캠페인은 12월10~31일 진행됩니다.",
      "unitIssues": [
        {
          "id": "feed-6QKFzYijKmnCMWWw",
          "title": "쿠시먼, 성수 무신사 매장 조성 비용 예산 대비 10% 절감",
          "brief": "쿠시먼앤드웨이크필드 코리아는 무신사 메가스토어 성수의 매장 조성 비용을 예산 대비 10% 절감했다고 밝혔습니다. 설계변경 금액 검토가 비용 관리에 쓰였습니다.",
          "memoTone": "sky",
          "channel": "real_estate",
          "topic": "transaction",
          "sentiment": "neutral",
          "sources": [
            "아시아경제 부동산"
          ],
          "url": "https://view.asiae.co.kr/article/2026121016312988755",
          "publishedAt": "2026-12-10T07:55:15.000Z",
          "publishedAtYmd": "2026-12-10",
          "articleCount": 1
        },
        {
          "id": "feed-ULjL7cv-AWoJOzhV",
          "title": "12월10~31일 서울 야간명소 안내 캠페인",
          "brief": "12월10~31일 '오늘밤 서울은' 캠페인이 서울윈터페스티벌과 야간명소를 안내합니다. 야간명소와 테마코스는 주변 상권을 살필 때 참고할 수 있습니다.",
          "memoTone": "mint",
          "channel": "commercial_trend",
          "topic": "commercial_trend",
          "sentiment": "neutral",
          "sources": [
            "서울시 경제 공식"
          ],
          "url": "https://news.seoul.go.kr/economy/archives/575551",
          "publishedAt": "2026-12-10T02:10:48.000Z",
          "publishedAtYmd": "2026-12-10",
          "articleCount": 1
        },
        {
          "id": "1b1aa2e3-5d65-4533-aa91-b67a616e3472",
          "title": "연준 긴축 속 저금리 대출의 고금리 차환 우려",
          "brief": "미국 연준의 긴축 속에 저금리 시절 부동산 개발 사업 대출과 변동금리 대출의 고금리 차환 우려가 제기됐습니다. 취약 차주는 대출 재조달 때 자금 압박을 겪을 수 있습니다.",
          "memoTone": "amber",
          "channel": "economy_finance",
          "topic": "finance",
          "sentiment": "bearish",
          "sources": [
            "연합뉴스"
          ],
          "url": "https://www.yna.co.kr/view/AKR20261210034100546?input=1195m",
          "publishedAt": "2026-12-09T23:30:00+00:00",
          "publishedAtYmd": "2026-12-09",
          "articleCount": 1
        }
      ],
      "selectedDeals": [],
      "dealComments": {},
      "clusterUsedFallback": false,
      "modelSlug": "gpt-6.1-terra",
      "latencyMs": 28985,
      "warnings": [],
      "oracles": [
        {
          "id": "NL-OR-01",
          "label": "실수집 뉴스 + 실 LLM 클러스터링 직출 · 5채널 비중복",
          "passed": true,
          "detail": "gpt-6.1-terra 실시간 생성 · 이슈 3/3건 · 채널 3종 (28985ms)",
          "severity": "S0"
        },
        {
          "id": "NL-OR-02",
          "label": "2단(제목+2문장 해설) 일원화 · 공허 부제/말줄임 0건",
          "passed": true,
          "detail": "불필요 부제 0건 · 전 카드 2문장 완결 서술어 마감 · 말줄임/짜깁기 0건",
          "severity": "S0"
        },
        {
          "id": "NL-OR-03",
          "label": "한국어 어절 무결성 & 비부동산 노이즈 0건",
          "passed": true,
          "detail": "전 카드 제목 조사/명사 절단 0건 · 증시/빅테크/주담대 노이즈 및 결함어 0건",
          "severity": "S0"
        },
        {
          "id": "NL-OR-04",
          "label": "표지 제목 ↔ 3줄 브리핑 ↔ 매물 정합성 (메타 자기소개 0건)",
          "passed": true,
          "detail": "표지 제목 29자(메타소개=false) · 브리핑 3줄 · 매물 0건",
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
        "성수·왕십리",
        "홍대·합정·마포"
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
          "id": "feed-BQ1fqXyVOMHABtFq",
          "title": "휴먼타운 2.0 특별건축구역(중구 신당동 432-173) 관련 서류",
          "summary": "중구 신당동 432-173 일대가 휴먼타운 2.0 특별건축구역으로 지정되었습니다. 면적은 약 5만1,448㎡이며 노후 주거지 개선과 창의적·조화로운 주택 및 경관 조성을 목표로 합니다. 조경, 건폐율, 용적률, 대지안의 공지 등이 조건부 완화되오니 디자인 가이드라인을 참고해 건축위원회 심의를 신청해 주시기 바랍니다. 세부 운영은 지정 후 3년간 성과를 모니터링해 지속 여부를 결정할 예정입니다.",
          "source": "서울시 도시계획 공식",
          "url": "https://news.seoul.go.kr/citybuild/archives/544593",
          "publishedAt": "2026-12-10T02:13:09.000Z",
          "channel": "real_estate",
          "fetchOrigin": "press_rss"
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
          "id": "2d48da79-64d9-42a8-9614-e1307cf26526",
          "title": "쿠시먼앤드웨이크필드, 북촌·서촌 보고서 발간…소매 매출 비중 두 배...",
          "summary": "쿠시먼앤드웨이크필드가 북촌·서촌 보고서를 발간했습니다. 리테일 임차자문팀은 명동·홍대·강남·성수·한남·도산 등 주요 상권에서 플래그십·팝업스토어 임대차 자문을 제공합니다.",
          "source": "경제·업계 보도",
          "url": "http://www.apparelnews.co.kr/news/news_view/?idx=229524",
          "publishedAt": "2026-12-09T04:14:00+00:00",
          "channel": "commercial_trend",
          "fetchOrigin": "supabase_db"
        },
        {
          "id": "023d0967-e1ca-478b-80b5-bff2c69eefda",
          "title": "262억 바스키아부터 완판된 98년생 신인까지 … ‘슈퍼볼급 아트페어’서 팔린 그림들",
          "summary": "⑯ 아트바젤 마이애미비치지난 주말 비가 오는 무더운 플로리다의 해변 도시가 화려한 옷을 입은 아트 피플로 가득 매워졌다. 전미 최대 아트페어이자, ‘슈퍼볼급 아트페어’로 불리는 아..",
          "source": "매일경제 문화·라이프",
          "url": "https://www.mk.co.kr/news/culture/12232076",
          "publishedAt": "2026-12-11T07:07:31+00:00",
          "channel": "culture_lifestyle",
          "fetchOrigin": "supabase_db"
        },
        {
          "id": "live-YPnaLlYXbjm-PnJR",
          "title": "세무법인HKL '稅相 읽기'⑳ '꼬마빌딩' 증여세 폭탄 현실화?…대법원, 과...",
          "summary": "이른바 '꼬마빌딩' 등 비주거용 부동산에 대한 과세관청의 '소급감정(사후 감정평가)'을 통한 시가 과세... 쟁점의 배경 : '시가주의' 원칙과 보충적 평가방법의 틈새 현행 「상속세 및 증여세법(상증세법)」 제60조 제1항은...",
          "source": "경제·업계 보도",
          "url": "http://www.intn.co.kr/news/articleView.html?idxno=2050304",
          "publishedAt": "2026-04-22T00:06:00.000Z",
          "channel": "tax_wealth",
          "fetchOrigin": "naver_api"
        },
        {
          "id": "live-foqAF5ULWlTKCLBD",
          "title": "금리 인상에 갈린 서울 빌딩 시장…‘꼬마빌딩’ 지고 ‘중대형’ 떴다",
          "summary": "한국은행의 기준금리 인상에 서울 꼬마빌딩 시장이 직격탄을 맞았다. 대출 의존도가 높은 개인투자자가... 6일 빌딩온부동산중개의 국토교통부 상업·업무용 부동산 매매 실거래가 자료 분석 결과를 보면 올해...",
          "source": "경제·업계 보도",
          "url": "https://www.dt.co.kr/article/12099097?ref=naver",
          "publishedAt": "2026-12-06T04:53:00.000Z",
          "channel": "real_estate",
          "fetchOrigin": "naver_api"
        },
        {
          "id": "live-6MCjDrGbiJhNzAOt",
          "title": "낡은 빌딩에 뭉칫돈… ‘땅값’ 노린 강남 투자자들",
          "summary": "국토교통부 실거래가를 분석한 결과 올해 1~9월 서울 통건물 거래 1299건 가운데 준공 30년 이상 노후 건물은 901건으로 전체의 69.4%를 차지했다. 통건물은 개별 호실이 아닌 건물 전체를 매매하는 형태로, 꼬마빌딩과...",
          "source": "경제·업계 보도",
          "url": "https://www.dt.co.kr/article/12095988?ref=naver",
          "publishedAt": "2026-11-18T21:12:00.000Z",
          "channel": "real_estate",
          "fetchOrigin": "naver_api"
        },
        {
          "id": "live-uBgngd1CPgsworRU",
          "title": "서초 재건축 12곳 ‘재초환 초비상’…이달 중 국토부 유권해석 분수령",
          "summary": "빌딩 매매가 2년새 13% 급락 핵심 요약: 강남구 중소형 빌딩 3.3㎡당 실거래가가 2024년 4분기... 올해 거래된 강남구 꼬마빌딩 25건 중 호가 대비 평균 13% 낮게 거래됐고, 300억원 이상 중대형 매물은 21.9%까지 가격이...",
          "source": "서울경제",
          "url": "https://www.sedaily.com/article/20115280?ref=naver",
          "publishedAt": "2026-11-17T01:28:00.000Z",
          "channel": "real_estate",
          "fetchOrigin": "naver_api"
        }
      ],
      "monthlyCharts": [],
      "headline": "중구 신당동 약 5만 1,448㎡ 휴먼타운 지정",
      "briefingBody": "• 중구 신당동 휴먼타운 2.0의 건폐율·용적률 완화에는 심의가 따릅니다.\n• 미국 긴축 속 국내 금리가 오르면 부동산 대출 이자 부담이 커질 수 있습니다.\n• 꼬마빌딩 증여 때 사후 감정가가 시가로 인정되면 세금이 달라질 수 있습니다.",
      "unitIssues": [
        {
          "id": "feed-BQ1fqXyVOMHABtFq",
          "title": "중구 신당동 약 5만 1,448㎡ 특별건축구역 지정",
          "brief": "중구 신당동 약 5만 1,448㎡가 노후 주거지 개선용 휴먼타운 2.0 구역으로 지정됐습니다. 건폐율·용적률 완화에는 디자인 가이드라인과 건축위원회 심의가 따릅니다.",
          "memoTone": "sky",
          "channel": "real_estate",
          "topic": "development",
          "sentiment": "bullish",
          "sources": [
            "서울시 도시계획 공식"
          ],
          "url": "https://news.seoul.go.kr/citybuild/archives/544593",
          "publishedAt": "2026-12-10T02:13:09.000Z",
          "publishedAtYmd": "2026-12-10",
          "articleCount": 1
        },
        {
          "id": "live-wyj4yJ0R0shTPD_9",
          "title": "미국 추가 긴축에 보험사 대체투자 건전성 우려",
          "brief": "미국의 추가 긴축 속에 고금리가 장기화하면 보험사 대체투자 자산의 건전성이 악화할 수 있습니다. 국내 시장금리도 오르면 부동산 대출 이자 부담이 커질 수 있습니다.",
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
          "id": "2d48da79-64d9-42a8-9614-e1307cf26526",
          "title": "쿠시먼앤드웨이크필드, 북촌·서촌 소매 보고서 발간",
          "brief": "쿠시먼앤드웨이크필드가 북촌·서촌의 소매 매출 비중을 다룬 보고서를 발간했습니다. 두 지역의 상가를 검토할 때 소매 매출 비중을 살펴볼 수 있습니다.",
          "memoTone": "mint",
          "channel": "commercial_trend",
          "topic": "commercial_trend",
          "sentiment": "bullish",
          "sources": [
            "경제·업계 보도"
          ],
          "url": "http://www.apparelnews.co.kr/news/news_view/?idx=229524",
          "publishedAt": "2026-12-09T04:14:00+00:00",
          "publishedAtYmd": "2026-12-09",
          "articleCount": 1
        },
        {
          "id": "023d0967-e1ca-478b-80b5-bff2c69eefda",
          "title": "아트바젤 마이애미비치서 바스키아 그림 262억에 판매",
          "brief": "아트바젤 마이애미비치에서 바스키아의 그림이 262억에 팔렸습니다. 세계 미술품 시장에서 거래되는 고가 작품의 가격대를 가늠할 수 있습니다.",
          "memoTone": "lavender",
          "channel": "culture_lifestyle",
          "topic": "culture",
          "sentiment": "bullish",
          "sources": [
            "매일경제 문화·라이프"
          ],
          "url": "https://www.mk.co.kr/news/culture/12232076",
          "publishedAt": "2026-12-11T07:07:31+00:00",
          "publishedAtYmd": "2026-12-11",
          "articleCount": 1
        },
        {
          "id": "live-YPnaLlYXbjm-PnJR",
          "title": "상증세법 제60조, 꼬마빌딩 사후 감정가 과세 쟁점",
          "brief": "상증세법 제60조상 시가는 자유로운 거래에서 통상 성립하는 가격입니다. 꼬마빌딩 증여 시 사후 감정가의 시가 인정 여부에 따라 세금이 달라질 수 있습니다.",
          "memoTone": "peach",
          "channel": "tax_wealth",
          "topic": "tax",
          "sentiment": "bearish",
          "sources": [
            "경제·업계 보도"
          ],
          "url": "http://www.intn.co.kr/news/articleView.html?idxno=2050304",
          "publishedAt": "2026-04-22T00:06:00.000Z",
          "publishedAtYmd": "2026-04-22",
          "articleCount": 1
        }
      ],
      "selectedDeals": [
        {
          "id": "DC-LIVE-07",
          "title": "도심권 30m 대로변, 법인 임차 오피스",
          "address": "도심권",
          "areaSignal": "도심권",
          "assetType": "업무시설",
          "areaLabel": "연면적 1천평대",
          "price": "260억대",
          "priceBand": "260억대",
          "photoUrl": null,
          "yield": "-",
          "hasIm": true
        },
        {
          "id": "DC-LIVE-02",
          "title": "성수역 5분, 외관 리모델링 수익개선",
          "address": "성동구 성수동2가",
          "areaSignal": "성동구 성수동2가",
          "assetType": "상가·사무실",
          "areaLabel": "연면적 300평대",
          "price": "110억대",
          "priceBand": "110억대",
          "photoUrl": null,
          "yield": "-",
          "hasIm": true
        },
        {
          "id": "DC-LIVE-01",
          "title": "홍대입구역 4분 코너, 지상 만실 근생",
          "address": "마포구 연남동",
          "areaSignal": "마포구 연남동",
          "assetType": "근린생활시설",
          "areaLabel": "연면적 200평대",
          "price": "70억대",
          "priceBand": "70억대",
          "photoUrl": null,
          "yield": "3.9%",
          "hasIm": true
        }
      ],
      "dealComments": {
        "DC-LIVE-02": "성수역 5분 거리로 3층 공실을 뺀 현재 월 임대료는 2,600만원대입니다. 3층 공실을 추가 임대하면 수익 개선이 기대됩니다.",
        "DC-LIVE-07": "도심권 30m 대로변의 법인 임차 오피스입니다. 2~10층 법인 오피스가 만실이며 보증금 차감 수익률은 연 3.9%입니다.",
        "DC-LIVE-01": "홍대입구역 도보 4분 코너 빌딩으로, 지상 임대층이 만실입니다. 1·2층 대형 프랜차이즈가 임차 중이라 임대 운영을 살펴볼 만합니다."
      },
      "clusterUsedFallback": false,
      "modelSlug": "gpt-6.1-terra",
      "latencyMs": 42451,
      "warnings": [],
      "oracles": [
        {
          "id": "NL-OR-01",
          "label": "실수집 뉴스 + 실 LLM 클러스터링 직출 · 5채널 비중복",
          "passed": true,
          "detail": "gpt-6.1-terra 실시간 생성 · 이슈 5/5건 · 채널 5종 (42451ms)",
          "severity": "S0"
        },
        {
          "id": "NL-OR-02",
          "label": "2단(제목+2문장 해설) 일원화 · 공허 부제/말줄임 0건",
          "passed": true,
          "detail": "불필요 부제 0건 · 전 카드 2문장 완결 서술어 마감 · 말줄임/짜깁기 0건",
          "severity": "S0"
        },
        {
          "id": "NL-OR-03",
          "label": "한국어 어절 무결성 & 비부동산 노이즈 0건",
          "passed": true,
          "detail": "전 카드 제목 조사/명사 절단 0건 · 증시/빅테크/주담대 노이즈 및 결함어 0건",
          "severity": "S0"
        },
        {
          "id": "NL-OR-04",
          "label": "표지 제목 ↔ 3줄 브리핑 ↔ 매물 정합성 (메타 자기소개 0건)",
          "passed": true,
          "detail": "표지 제목 26자(메타소개=false) · 브리핑 3줄 · 매물 3건",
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
      "monthlyRegion": "seongsu",
      "preferredRegions": [
        "성수·왕십리",
        "홍대·합정·마포"
      ],
      "preferredChannels": [
        "economy_finance",
        "real_estate",
        "tax_wealth",
        "commercial_trend",
        "culture_lifestyle"
      ],
      "brokerName": "정현우 대표 공인중개사",
      "brokerOffice": "한강리얼티중개법인",
      "brokerPhone": "02-782-0315",
      "rawCandidateArticles": [
        {
          "id": "57da0287-8244-4a4e-927b-685c6ca9e1c2",
          "title": "美 연준, 만장일치로 금리 0.25%P 인상…한미 금리차 1%P",
          "summary": "미 연준이 만장일치로 금리를 0.25%포인트 인상했습니다. 이에 따라 한미 금리차는 1%포인트로 벌어졌습니다.",
          "source": "서울경제 경제·금융",
          "url": "https://www.sedaily.com/article/20125613",
          "publishedAt": "2026-12-11T05:23:55+00:00",
          "channel": "economy_finance",
          "fetchOrigin": "supabase_db"
        },
        {
          "id": "feed-6QKFzYijKmnCMWWw",
          "title": "성수동 '무신사 메가스토어' 5개 층 공사…쿠시먼, 예산 10% 아꼈다",
          "summary": "상업용 부동산 서비스 기업 쿠시먼앤드웨이크필드 코리아가 '무신사 메가스토어 성수' 프로젝트관리(PM)를 총괄하며 설계변경 금액 검토 등을 통해 예산 대비 10%의 비용을 절감했다고 10일 밝혔다. 쿠시먼앤드웨이크필드 코리아는 서울 성동구 성수동 무신사 성수 S1 건물에 들어선 대형 오프라인 매장 '무신사 메가스토어 성수'의 PM 용역을 최근 마쳤다. 지난 4월 개점한 이 매장은 지하 1층~지상 4층, 연면적 약 6611㎡ 규모다. 무신사 스토어, 무신사 스탠다드 같은 패션 매장과 첫 단독 오프라인 뷰티 매장, 식음료(F&B",
          "source": "아시아경제 부동산",
          "url": "https://view.asiae.co.kr/article/2026121016312988755",
          "publishedAt": "2026-12-10T07:55:15.000Z",
          "channel": "real_estate",
          "fetchOrigin": "press_rss"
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
          "id": "feed-ULjL7cv-AWoJOzhV",
          "title": "24시간 활력경제 한눈에!「오늘밤 서울은?」캠페인 참여하세요!",
          "summary": "2026 서울윈터페스티벌·야간명소 안내 '오늘밤 서울은' 캠페인 진행입니다. 12월10~31일 스탬프투어·테마코스·보드게임 참여시 치킨 등 경품 480명 증정입니다.",
          "source": "서울시 경제 공식",
          "url": "https://news.seoul.go.kr/economy/archives/575551",
          "publishedAt": "2026-12-10T02:10:48.000Z",
          "channel": "commercial_trend",
          "fetchOrigin": "press_rss"
        },
        {
          "id": "023d0967-e1ca-478b-80b5-bff2c69eefda",
          "title": "262억 바스키아부터 완판된 98년생 신인까지 … ‘슈퍼볼급 아트페어’서 팔린 그림들",
          "summary": "⑯ 아트바젤 마이애미비치지난 주말 비가 오는 무더운 플로리다의 해변 도시가 화려한 옷을 입은 아트 피플로 가득 매워졌다. 전미 최대 아트페어이자, ‘슈퍼볼급 아트페어’로 불리는 아..",
          "source": "매일경제 문화·라이프",
          "url": "https://www.mk.co.kr/news/culture/12232076",
          "publishedAt": "2026-12-11T07:07:31+00:00",
          "channel": "culture_lifestyle",
          "fetchOrigin": "supabase_db"
        },
        {
          "id": "live-foqAF5ULWlTKCLBD",
          "title": "금리 인상에 갈린 서울 빌딩 시장…‘꼬마빌딩’ 지고 ‘중대형’ 떴다",
          "summary": "한국은행의 기준금리 인상에 서울 꼬마빌딩 시장이 직격탄을 맞았다. 대출 의존도가 높은 개인투자자가... 6일 빌딩온부동산중개의 국토교통부 상업·업무용 부동산 매매 실거래가 자료 분석 결과를 보면 올해...",
          "source": "경제·업계 보도",
          "url": "https://www.dt.co.kr/article/12099097?ref=naver",
          "publishedAt": "2026-12-06T04:53:00.000Z",
          "channel": "real_estate",
          "fetchOrigin": "naver_api"
        },
        {
          "id": "live-6MCjDrGbiJhNzAOt",
          "title": "낡은 빌딩에 뭉칫돈… ‘땅값’ 노린 강남 투자자들",
          "summary": "국토교통부 실거래가를 분석한 결과 올해 1~9월 서울 통건물 거래 1299건 가운데 준공 30년 이상 노후 건물은 901건으로 전체의 69.4%를 차지했다. 통건물은 개별 호실이 아닌 건물 전체를 매매하는 형태로, 꼬마빌딩과...",
          "source": "경제·업계 보도",
          "url": "https://www.dt.co.kr/article/12095988?ref=naver",
          "publishedAt": "2026-11-18T21:12:00.000Z",
          "channel": "real_estate",
          "fetchOrigin": "naver_api"
        },
        {
          "id": "live-uBgngd1CPgsworRU",
          "title": "서초 재건축 12곳 ‘재초환 초비상’…이달 중 국토부 유권해석 분수령",
          "summary": "빌딩 매매가 2년새 13% 급락 핵심 요약: 강남구 중소형 빌딩 3.3㎡당 실거래가가 2024년 4분기... 올해 거래된 강남구 꼬마빌딩 25건 중 호가 대비 평균 13% 낮게 거래됐고, 300억원 이상 중대형 매물은 21.9%까지 가격이...",
          "source": "서울경제",
          "url": "https://www.sedaily.com/article/20115280?ref=naver",
          "publishedAt": "2026-11-17T01:28:00.000Z",
          "channel": "real_estate",
          "fetchOrigin": "naver_api"
        }
      ],
      "monthlyCharts": [],
      "headline": "미 연준 금리 0.25%포인트 인상, 이자 점검",
      "briefingBody": "• 한미 금리차가 1%포인트로 벌어져 국내 대출 이자 영향을 지켜봐야 합니다.\n• 쿠시먼은 성수 무신사 매장 조성비를 예산 대비 10% 줄였다고 했습니다.\n• 상속세가 주식 시가를 넘으면 납부할 별도 재원이 필요합니다.",
      "unitIssues": [
        {
          "id": "57da0287-8244-4a4e-927b-685c6ca9e1c2",
          "title": "미 연준 금리 0.25%포인트 인상, 한미 금리차 확대",
          "brief": "미 연준이 만장일치로 금리를 0.25%포인트 올려 한미 금리차가 1%포인트로 벌어졌습니다. 국내 대출 이자에 미칠 영향도 지켜봐야 합니다.",
          "memoTone": "amber",
          "channel": "economy_finance",
          "topic": "finance",
          "sentiment": "bearish",
          "sources": [
            "서울경제 경제·금융"
          ],
          "url": "https://www.sedaily.com/article/20125613",
          "publishedAt": "2026-12-11T05:23:55+00:00",
          "publishedAtYmd": "2026-12-11",
          "articleCount": 1
        },
        {
          "id": "feed-6QKFzYijKmnCMWWw",
          "title": "성수 무신사 매장 조성 비용, 예산 대비 10% 절감",
          "brief": "쿠시먼은 성수 무신사 메가스토어의 매장 조성 비용을 예산 대비 10% 줄였다고 밝혔습니다. 설계변경 금액 검토가 매장 비용 관리에 도움이 될 수 있습니다.",
          "memoTone": "sky",
          "channel": "real_estate",
          "topic": "transaction",
          "sentiment": "neutral",
          "sources": [
            "아시아경제 부동산"
          ],
          "url": "https://view.asiae.co.kr/article/2026121016312988755",
          "publishedAt": "2026-12-10T07:55:15.000Z",
          "publishedAtYmd": "2026-12-10",
          "articleCount": 1
        },
        {
          "id": "b49170ea-111f-4307-aeb3-a6fc0b98c0e6",
          "title": "주식 시가 넘는 상속세, 납부 재원이 쟁점",
          "brief": "상속세가 주식 시가를 넘을 때 무엇으로 세금을 낼지가 쟁점으로 제기됐습니다. 주식을 시가에 팔아도 세금을 모두 낼 수 없어 별도 재원이 필요합니다.",
          "memoTone": "peach",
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
          "id": "feed-ULjL7cv-AWoJOzhV",
          "title": "서울윈터페스티벌, 야간명소 안내 캠페인 진행",
          "brief": "서울윈터페스티벌에서 야간명소를 알리는 '오늘밤 서울은' 캠페인을 진행합니다. 야간명소를 둘러볼 때 스탬프투어와 테마코스를 이용할 수 있습니다.",
          "memoTone": "mint",
          "channel": "commercial_trend",
          "topic": "commercial_trend",
          "sentiment": "neutral",
          "sources": [
            "서울시 경제 공식"
          ],
          "url": "https://news.seoul.go.kr/economy/archives/575551",
          "publishedAt": "2026-12-10T02:10:48.000Z",
          "publishedAtYmd": "2026-12-10",
          "articleCount": 1
        },
        {
          "id": "023d0967-e1ca-478b-80b5-bff2c69eefda",
          "title": "아트바젤 마이애미비치, 262억 원 바스키아 작품 판매",
          "brief": "아트바젤 마이애미비치에서 262억 바스키아 작품이 팔렸습니다. 98년생 신인 작품도 완판돼 신인 작가의 작품 판매 사례도 확인됐습니다.",
          "memoTone": "lavender",
          "channel": "culture_lifestyle",
          "topic": "culture",
          "sentiment": "bullish",
          "sources": [
            "매일경제 문화·라이프"
          ],
          "url": "https://www.mk.co.kr/news/culture/12232076",
          "publishedAt": "2026-12-11T07:07:31+00:00",
          "publishedAtYmd": "2026-12-11",
          "articleCount": 1
        }
      ],
      "selectedDeals": [
        {
          "id": "DC-LIVE-02",
          "title": "성수역 5분, 외관 리모델링 수익개선",
          "address": "성동구 성수동2가",
          "areaSignal": "성동구 성수동2가",
          "assetType": "상가·사무실",
          "areaLabel": "연면적 300평대",
          "price": "110억대",
          "priceBand": "110억대",
          "photoUrl": null,
          "yield": "-",
          "hasIm": true
        }
      ],
      "dealComments": {
        "DC-LIVE-02": "성수역 도보 5분 빌딩으로, 3층 공실을 뺀 현재 월 임대료는 2,600만원대입니다. 공실 기간 이자·관리비와 예상 임대료를 먼저 확인하세요."
      },
      "clusterUsedFallback": false,
      "modelSlug": "gpt-6.1-terra",
      "latencyMs": 41997,
      "warnings": [],
      "oracles": [
        {
          "id": "NL-OR-01",
          "label": "실수집 뉴스 + 실 LLM 클러스터링 직출 · 5채널 비중복",
          "passed": true,
          "detail": "gpt-6.1-terra 실시간 생성 · 이슈 5/5건 · 채널 5종 (41997ms)",
          "severity": "S0"
        },
        {
          "id": "NL-OR-02",
          "label": "2단(제목+2문장 해설) 일원화 · 공허 부제/말줄임 0건",
          "passed": true,
          "detail": "불필요 부제 0건 · 전 카드 2문장 완결 서술어 마감 · 말줄임/짜깁기 0건",
          "severity": "S0"
        },
        {
          "id": "NL-OR-03",
          "label": "한국어 어절 무결성 & 비부동산 노이즈 0건",
          "passed": true,
          "detail": "전 카드 제목 조사/명사 절단 0건 · 증시/빅테크/주담대 노이즈 및 결함어 0건",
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
      "title": "월간 · 표준 15px (상단 통계 그래프 2선 + 강남·서초 매물 2건)",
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
          "id": "2d48da79-64d9-42a8-9614-e1307cf26526",
          "title": "쿠시먼앤드웨이크필드, 북촌·서촌 보고서 발간…소매 매출 비중 두 배...",
          "summary": "쿠시먼앤드웨이크필드가 북촌·서촌 보고서를 발간했습니다. 리테일 임차자문팀은 명동·홍대·강남·성수·한남·도산 등 주요 상권에서 플래그십·팝업스토어 임대차 자문을 제공합니다.",
          "source": "경제·업계 보도",
          "url": "http://www.apparelnews.co.kr/news/news_view/?idx=229524",
          "publishedAt": "2026-12-09T04:14:00+00:00",
          "channel": "commercial_trend",
          "fetchOrigin": "supabase_db"
        },
        {
          "id": "023d0967-e1ca-478b-80b5-bff2c69eefda",
          "title": "262억 바스키아부터 완판된 98년생 신인까지 … ‘슈퍼볼급 아트페어’서 팔린 그림들",
          "summary": "⑯ 아트바젤 마이애미비치지난 주말 비가 오는 무더운 플로리다의 해변 도시가 화려한 옷을 입은 아트 피플로 가득 매워졌다. 전미 최대 아트페어이자, ‘슈퍼볼급 아트페어’로 불리는 아..",
          "source": "매일경제 문화·라이프",
          "url": "https://www.mk.co.kr/news/culture/12232076",
          "publishedAt": "2026-12-11T07:07:31+00:00",
          "channel": "culture_lifestyle",
          "fetchOrigin": "supabase_db"
        },
        {
          "id": "live-YPnaLlYXbjm-PnJR",
          "title": "세무법인HKL '稅相 읽기'⑳ '꼬마빌딩' 증여세 폭탄 현실화?…대법원, 과...",
          "summary": "이른바 '꼬마빌딩' 등 비주거용 부동산에 대한 과세관청의 '소급감정(사후 감정평가)'을 통한 시가 과세... 쟁점의 배경 : '시가주의' 원칙과 보충적 평가방법의 틈새 현행 「상속세 및 증여세법(상증세법)」 제60조 제1항은...",
          "source": "경제·업계 보도",
          "url": "http://www.intn.co.kr/news/articleView.html?idxno=2050304",
          "publishedAt": "2026-04-22T00:06:00.000Z",
          "channel": "tax_wealth",
          "fetchOrigin": "naver_api"
        },
        {
          "id": "live-foqAF5ULWlTKCLBD",
          "title": "금리 인상에 갈린 서울 빌딩 시장…‘꼬마빌딩’ 지고 ‘중대형’ 떴다",
          "summary": "한국은행의 기준금리 인상에 서울 꼬마빌딩 시장이 직격탄을 맞았다. 대출 의존도가 높은 개인투자자가... 6일 빌딩온부동산중개의 국토교통부 상업·업무용 부동산 매매 실거래가 자료 분석 결과를 보면 올해...",
          "source": "경제·업계 보도",
          "url": "https://www.dt.co.kr/article/12099097?ref=naver",
          "publishedAt": "2026-12-06T04:53:00.000Z",
          "channel": "real_estate",
          "fetchOrigin": "naver_api"
        },
        {
          "id": "live-6MCjDrGbiJhNzAOt",
          "title": "낡은 빌딩에 뭉칫돈… ‘땅값’ 노린 강남 투자자들",
          "summary": "국토교통부 실거래가를 분석한 결과 올해 1~9월 서울 통건물 거래 1299건 가운데 준공 30년 이상 노후 건물은 901건으로 전체의 69.4%를 차지했다. 통건물은 개별 호실이 아닌 건물 전체를 매매하는 형태로, 꼬마빌딩과...",
          "source": "경제·업계 보도",
          "url": "https://www.dt.co.kr/article/12095988?ref=naver",
          "publishedAt": "2026-11-18T21:12:00.000Z",
          "channel": "real_estate",
          "fetchOrigin": "naver_api"
        },
        {
          "id": "live-uBgngd1CPgsworRU",
          "title": "서초 재건축 12곳 ‘재초환 초비상’…이달 중 국토부 유권해석 분수령",
          "summary": "빌딩 매매가 2년새 13% 급락 핵심 요약: 강남구 중소형 빌딩 3.3㎡당 실거래가가 2024년 4분기... 올해 거래된 강남구 꼬마빌딩 25건 중 호가 대비 평균 13% 낮게 거래됐고, 300억원 이상 중대형 매물은 21.9%까지 가격이...",
          "source": "서울경제",
          "url": "https://www.sedaily.com/article/20115280?ref=naver",
          "publishedAt": "2026-11-17T01:28:00.000Z",
          "channel": "real_estate",
          "fetchOrigin": "naver_api"
        }
      ],
      "monthlyCharts": [
        {
          "id": "gbd-reference_cost_financing",
          "regionKey": "gbd",
          "regionLabel": "서울 공통 참고치",
          "chartType": "reference_cost_financing",
          "title": "서울 신축 공사비 참고치(당사 기준)",
          "subtitle": "구조별 연면적 평당 신축비 참고(골조+기본마감 · 리모델링·실견적 별도)",
          "authorityLabel": "당사 신축비 참고표 v2026-H2 · 공식 통계 아님",
          "asOf": "2026 하반기 참고",
          "unit": "만원/평",
          "highlightMetric": {
            "label": "RC조(중소형 주력) 참고 공사비",
            "value": "RC조 기준 연면적 평당 750만 원",
            "deltaText": "골조+기본마감 기준 · 실견적 별도",
            "tone": "neutral"
          },
          "series": [
            {
              "label": "철골조(S)",
              "primaryValue": 680,
              "displayPrimary": "680만",
              "displaySecondary": "평당 표준"
            },
            {
              "label": "RC조",
              "primaryValue": 750,
              "displayPrimary": "750만",
              "displaySecondary": "중소형 주력"
            },
            {
              "label": "SRC조",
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
          "title": "강남·서초 금리·수익률 비교 참고치",
          "subtitle": "한국은행 기준금리(2026.11.26)·상업담보 예시금리와 권역 예시 임대수익률(보증금 차감 전 참고치) 비교",
          "authorityLabel": "한은 기준금리(26.11.26) · 당사 기준표 v2026-H2",
          "asOf": "시장 기준 참고치 기준",
          "unit": "%",
          "highlightMetric": {
            "label": "예시 대출금리 · 강남·서초 예상 임대수익률",
            "value": "대출금리 연 5.20% · 임대수익률 연 3.70% (가정치)",
            "deltaText": "예시 대출금리가 임대수익률보다 1.50%p 높음 (가정치)",
            "tone": "neutral"
          },
          "series": [
            {
              "label": "기준금리",
              "primaryValue": 3.25,
              "secondaryValue": 3.7,
              "displayPrimary": "연 3.25%",
              "displaySecondary": "한은 11.26 참고치"
            },
            {
              "label": "권역 수익",
              "primaryValue": 3.7,
              "secondaryValue": 3.7,
              "displayPrimary": "연 3.70%",
              "displaySecondary": "가정 수익률"
            },
            {
              "label": "상업담보",
              "primaryValue": 5.2,
              "secondaryValue": 3.7,
              "displayPrimary": "연 5.20%",
              "displaySecondary": "가정 금리"
            },
            {
              "label": "신축 PF",
              "primaryValue": 7.5,
              "secondaryValue": 3.7,
              "displayPrimary": "연 7.50%",
              "displaySecondary": "개발 가정"
            }
          ],
          "referenceLine": {
            "label": "강남·서초 권역 예시 임대수익률(참고 기준치)",
            "value": 3.7,
            "displayValue": "연 3.70%"
          },
          "buyerImplication": "강남·서초 기대 임대수익률(연 3.7%)이 은행 대출금리(연 5.20%)보다 연 1.50% 낮아, 현금 비중을 60% 이상 두고 접근해야 매달 이자 역전 부담을 피할 수 있습니다.",
          "isPlaceholder": false,
          "internalDiagnostic": "BOK_ECOS_PENDING",
          "sourceMode": "reference_benchmark"
        }
      ],
      "headline": "삼성동 대형 매각, 서울 오피스 약 12배",
      "briefingBody": "• 10월 서울 오피스빌딩 거래액의 48%는 브이플렉스 매각분입니다.\n• 미국 고금리 장기화 시 보험사 대체투자 건전성이 악화할 수 있습니다.\n• 상증세법 제60조에 따른 꼬마빌딩 증여세는 사후 감정가의 시가 인정 여부가 쟁점입니다.",
      "unitIssues": [
        {
          "id": "c5d5f83f-67b4-4378-8aa8-8e9177f58fae",
          "title": "10월 서울 오피스빌딩 거래액, 전월의 약 12배로 증가",
          "brief": "10월 서울 오피스빌딩 거래액이 전월의 약 12배로 늘었습니다. 삼성동 브이플렉스 한 건이 4,230억 원에 팔려 거래액의 48%를 차지했습니다.",
          "memoTone": "sky",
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
          "id": "live-wyj4yJ0R0shTPD_9",
          "title": "미국 추가 긴축에 보험사 대체투자 건전성 우려",
          "brief": "미국 추가 긴축으로 고금리가 장기화하면 보험사 대체투자 자산의 건전성이 악화할 수 있습니다. 국내 시장금리까지 오르면 부동산 대출 이자 부담도 커질 수 있습니다.",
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
          "id": "2d48da79-64d9-42a8-9614-e1307cf26526",
          "title": "쿠시먼앤드웨이크필드, 북촌·서촌 소매 매출 보고서 발간",
          "brief": "쿠시먼앤드웨이크필드가 북촌·서촌의 소매 매출 비중을 다룬 보고서를 발간했습니다. 상가 매수자는 두 지역의 소매업 현황을 파악하는 데 활용할 수 있습니다.",
          "memoTone": "mint",
          "channel": "commercial_trend",
          "topic": "commercial_trend",
          "sentiment": "bullish",
          "sources": [
            "경제·업계 보도"
          ],
          "url": "http://www.apparelnews.co.kr/news/news_view/?idx=229524",
          "publishedAt": "2026-12-09T04:14:00+00:00",
          "publishedAtYmd": "2026-12-09",
          "articleCount": 1
        },
        {
          "id": "023d0967-e1ca-478b-80b5-bff2c69eefda",
          "title": "262억원 바스키아 작품과 신인 완판, 아트바젤 판매 사례",
          "brief": "아트바젤 마이애미비치에서 262억원 바스키아 작품과 완판된 신인 작품이 소개됐습니다. 미술품 수집가는 고가 작품과 신인 작품의 판매 사례를 함께 볼 수 있습니다.",
          "memoTone": "lavender",
          "channel": "culture_lifestyle",
          "topic": "culture",
          "sentiment": "bullish",
          "sources": [
            "매일경제 문화·라이프"
          ],
          "url": "https://www.mk.co.kr/news/culture/12232076",
          "publishedAt": "2026-12-11T07:07:31+00:00",
          "publishedAtYmd": "2026-12-11",
          "articleCount": 1
        },
        {
          "id": "live-YPnaLlYXbjm-PnJR",
          "title": "상증세법 제60조 시가 과세, 꼬마빌딩 사후 감정 쟁점",
          "brief": "상증세법 제60조는 정상 거래에서 통상 성립하는 가액을 시가로 인정합니다. 꼬마빌딩 증여세는 사후 감정가의 시가 인정 여부가 쟁점입니다.",
          "memoTone": "peach",
          "channel": "tax_wealth",
          "topic": "tax",
          "sentiment": "bearish",
          "sources": [
            "경제·업계 보도"
          ],
          "url": "http://www.intn.co.kr/news/articleView.html?idxno=2050304",
          "publishedAt": "2026-04-22T00:06:00.000Z",
          "publishedAtYmd": "2026-04-22",
          "articleCount": 1
        }
      ],
      "selectedDeals": [
        {
          "id": "DC-LIVE-03",
          "title": "언주역 3분 대로변, 3~6층 잔금 후 입주",
          "address": "강남구 논현동",
          "areaSignal": "강남구 논현동",
          "assetType": "사옥형 빌딩",
          "areaLabel": "연면적 400평대",
          "price": "160억대",
          "priceBand": "160억대",
          "photoUrl": null,
          "yield": "-",
          "hasIm": true
        },
        {
          "id": "DC-LIVE-05",
          "title": "내방역 3분, 전층 명도 완료 사옥",
          "address": "서초구 방배동",
          "areaSignal": "서초구 방배동",
          "assetType": "사옥형 빌딩",
          "areaLabel": "연면적 200평대",
          "price": "90억대",
          "priceBand": "90억대",
          "photoUrl": null,
          "yield": "-",
          "hasIm": true
        }
      ],
      "dealComments": {
        "DC-LIVE-05": "15m 도로변으로 사옥 노출과 접근성이 좋습니다. 전층 명도 완료로 즉시 입주가 가능하며 통임대 운영도 검토할 수 있습니다.",
        "DC-LIVE-03": "논현동 20m 대로변에 자주식 주차 10대 이상을 갖췄습니다. 잔금 시 3~6층을 사옥으로 쓰면서 저층 임대수입을 유지할 수 있습니다."
      },
      "clusterUsedFallback": false,
      "modelSlug": "gpt-6.1-terra",
      "latencyMs": 44057,
      "warnings": [],
      "oracles": [
        {
          "id": "NL-OR-01",
          "label": "실수집 뉴스 + 실 LLM 클러스터링 직출 · 5채널 비중복",
          "passed": true,
          "detail": "gpt-6.1-terra 실시간 생성 · 이슈 5/5건 · 채널 5종 (44057ms)",
          "severity": "S0"
        },
        {
          "id": "NL-OR-02",
          "label": "2단(제목+2문장 해설) 일원화 · 공허 부제/말줄임 0건",
          "passed": true,
          "detail": "불필요 부제 0건 · 전 카드 2문장 완결 서술어 마감 · 말줄임/짜깁기 0건",
          "severity": "S0"
        },
        {
          "id": "NL-OR-03",
          "label": "한국어 어절 무결성 & 비부동산 노이즈 0건",
          "passed": true,
          "detail": "전 카드 제목 조사/명사 절단 0건 · 증시/빅테크/주담대 노이즈 및 결함어 0건",
          "severity": "S0"
        },
        {
          "id": "NL-OR-04",
          "label": "표지 제목 ↔ 3줄 브리핑 ↔ 매물 정합성 (메타 자기소개 0건)",
          "passed": true,
          "detail": "표지 제목 23자(메타소개=false) · 브리핑 3줄 · 매물 2건",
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
          "id": "live-foqAF5ULWlTKCLBD",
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
          "id": "1b1aa2e3-5d65-4533-aa91-b67a616e3472",
          "title": "[머니톡스] 연준의 '긴축파고'…익숙한 저금리 환경은 잊어라",
          "summary": "저금리 때 발행한 회사채와 부동산 프로젝트파이낸싱(PF), 변동금리 대출이 고금리로 갈아타야 하는 시점이 오면 한계기업과 취약 차주가 먼저 유동성 경색에 직면할 수밖에 없다. 한국은행 역시 연준의 긴축 행보에...",
          "source": "연합뉴스",
          "url": "https://www.yna.co.kr/view/AKR20261210034100546?input=1195m",
          "publishedAt": "2026-12-09T23:30:00+00:00",
          "channel": "economy_finance",
          "fetchOrigin": "supabase_db"
        },
        {
          "id": "2d48da79-64d9-42a8-9614-e1307cf26526",
          "title": "쿠시먼앤드웨이크필드, 북촌·서촌 보고서 발간…소매 매출 비중 두 배...",
          "summary": "쿠시먼앤드웨이크필드가 북촌·서촌 보고서를 발간했습니다. 리테일 임차자문팀은 명동·홍대·강남·성수·한남·도산 등 주요 상권에서 플래그십·팝업스토어 임대차 자문을 제공합니다.",
          "source": "경제·업계 보도",
          "url": "http://www.apparelnews.co.kr/news/news_view/?idx=229524",
          "publishedAt": "2026-12-09T04:14:00+00:00",
          "channel": "commercial_trend",
          "fetchOrigin": "supabase_db"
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
          "id": "live-6MCjDrGbiJhNzAOt",
          "title": "낡은 빌딩에 뭉칫돈… ‘땅값’ 노린 강남 투자자들",
          "summary": "국토교통부 실거래가를 분석한 결과 올해 1~9월 서울 통건물 거래 1299건 가운데 준공 30년 이상 노후 건물은 901건으로 전체의 69.4%를 차지했다. 통건물은 개별 호실이 아닌 건물 전체를 매매하는 형태로, 꼬마빌딩과...",
          "source": "경제·업계 보도",
          "url": "https://www.dt.co.kr/article/12095988?ref=naver",
          "publishedAt": "2026-11-18T21:12:00.000Z",
          "channel": "real_estate",
          "fetchOrigin": "naver_api"
        },
        {
          "id": "live-uBgngd1CPgsworRU",
          "title": "서초 재건축 12곳 ‘재초환 초비상’…이달 중 국토부 유권해석 분수령",
          "summary": "빌딩 매매가 2년새 13% 급락 핵심 요약: 강남구 중소형 빌딩 3.3㎡당 실거래가가 2024년 4분기... 올해 거래된 강남구 꼬마빌딩 25건 중 호가 대비 평균 13% 낮게 거래됐고, 300억원 이상 중대형 매물은 21.9%까지 가격이...",
          "source": "서울경제",
          "url": "https://www.sedaily.com/article/20115280?ref=naver",
          "publishedAt": "2026-11-17T01:28:00.000Z",
          "channel": "real_estate",
          "fetchOrigin": "naver_api"
        },
        {
          "id": "live-Z55GNaJQ9xYGYw7v",
          "title": "美 오피스 침체에도 7000억대 원금 회수…키움운용, 10년 투자 결실",
          "summary": "미국 상업용 부동산 시장 침체로 국내 기관투자자들의 해외 오피스 투자 손실 우려가 이어지는 가운데... 해외 부동산 투자는 코로나19 이후 재택근무 확산과 급격한 금리 인상으로 어려움을 겪어왔다. 오피스 공실...",
          "source": "이데일리",
          "url": "https://www.edaily.co.kr/News/Read?newsId=03102886645677536&mediaCodeNo=257&utm_source=naver&utm_medium=referral&utm_campaign=news_syndication&utm_content=original_article",
          "publishedAt": "2026-12-11T06:22:00.000Z",
          "channel": "real_estate",
          "fetchOrigin": "naver_api"
        }
      ],
      "monthlyCharts": [
        {
          "id": "ybd-reference_cost_financing",
          "regionKey": "ybd",
          "regionLabel": "서울 공통 참고치",
          "chartType": "reference_cost_financing",
          "title": "서울 신축 공사비 참고치(당사 기준)",
          "subtitle": "구조별 연면적 평당 신축비 참고(골조+기본마감 · 리모델링·실견적 별도)",
          "authorityLabel": "당사 신축비 참고표 v2026-H2 · 공식 통계 아님",
          "asOf": "2026 하반기 참고",
          "unit": "만원/평",
          "highlightMetric": {
            "label": "RC조(중소형 주력) 참고 공사비",
            "value": "RC조 기준 연면적 평당 750만 원",
            "deltaText": "골조+기본마감 기준 · 실견적 별도",
            "tone": "neutral"
          },
          "series": [
            {
              "label": "철골조(S)",
              "primaryValue": 680,
              "displayPrimary": "680만",
              "displaySecondary": "평당 표준"
            },
            {
              "label": "RC조",
              "primaryValue": 750,
              "displayPrimary": "750만",
              "displaySecondary": "중소형 주력"
            },
            {
              "label": "SRC조",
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
          "title": "영등포·여의도 금리·수익률 비교 참고치",
          "subtitle": "한국은행 기준금리(2026.11.26)·상업담보 예시금리와 권역 예시 임대수익률(보증금 차감 전 참고치) 비교",
          "authorityLabel": "한은 기준금리(26.11.26) · 당사 기준표 v2026-H2",
          "asOf": "시장 기준 참고치 기준",
          "unit": "%",
          "highlightMetric": {
            "label": "예시 대출금리 · 영등포·여의도 예상 임대수익률",
            "value": "대출금리 연 5.20% · 임대수익률 연 4.30% (가정치)",
            "deltaText": "예시 대출금리가 임대수익률보다 0.90%p 높음 (가정치)",
            "tone": "neutral"
          },
          "series": [
            {
              "label": "기준금리",
              "primaryValue": 3.25,
              "secondaryValue": 4.3,
              "displayPrimary": "연 3.25%",
              "displaySecondary": "한은 11.26 참고치"
            },
            {
              "label": "권역 수익",
              "primaryValue": 4.3,
              "secondaryValue": 4.3,
              "displayPrimary": "연 4.30%",
              "displaySecondary": "가정 수익률"
            },
            {
              "label": "상업담보",
              "primaryValue": 5.2,
              "secondaryValue": 4.3,
              "displayPrimary": "연 5.20%",
              "displaySecondary": "가정 금리"
            },
            {
              "label": "신축 PF",
              "primaryValue": 7.5,
              "secondaryValue": 4.3,
              "displayPrimary": "연 7.50%",
              "displaySecondary": "개발 가정"
            }
          ],
          "referenceLine": {
            "label": "영등포·여의도 권역 예시 임대수익률(참고 기준치)",
            "value": 4.3,
            "displayValue": "연 4.30%"
          },
          "buyerImplication": "영등포·여의도 기대 임대수익률(연 4.3%)이 은행 대출금리(연 5.20%)보다 연 0.90% 낮아, 현금 비중을 60% 이상 두고 접근해야 매달 이자 역전 부담을 피할 수 있습니다.",
          "isPlaceholder": false,
          "internalDiagnostic": "BOK_ECOS_PENDING",
          "sourceMode": "reference_benchmark"
        }
      ],
      "headline": "기준금리 인상 뒤 서울 꼬마빌딩 약세",
      "briefingBody": "• 서울 꼬마빌딩은 중대형 빌딩과 달리 약세를 보였습니다.\n• 연준 긴축 속 개발 대출의 고금리 재조달 부담이 제기됐습니다.\n• 상속세가 주식 시가를 넘을 때 납부 재원이 쟁점입니다.",
      "unitIssues": [
        {
          "id": "live-foqAF5ULWlTKCLBD",
          "title": "빌딩온 분석, 서울 꼬마빌딩 약세, 중대형과 온도차",
          "brief": "빌딩온부동산중개 분석에서 한국은행 기준금리 인상 뒤 서울 꼬마빌딩은 약세, 중대형 빌딩은 상대적 강세를 나타냈습니다. 건물 규모에 따라 매각 여건을 달리 살펴야 합니다.",
          "memoTone": "sky",
          "channel": "real_estate",
          "topic": "transaction",
          "sentiment": "bearish",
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
          "title": "가온 리포트, 주식 시가 넘는 상속세 납부 재원 쟁점",
          "brief": "가온의 패밀리오피스 리포트는 상속세가 주식 시가를 넘을 때 납부 재원이 쟁점이라고 짚었습니다. 건물을 함께 보유한 상속인에게도 세금 납부용 현금 마련이 중요합니다.",
          "memoTone": "peach",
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
          "id": "1b1aa2e3-5d65-4533-aa91-b67a616e3472",
          "title": "연준 긴축 속 저금리 부동산 개발 대출 재조달 부담",
          "brief": "연준의 긴축 속에 저금리 부동산 개발 사업 대출은 고금리 재조달 시 자금난 우려가 제기됐습니다. 건물주는 기존 대출 만기와 이자 부담을 함께 따져볼 수 있습니다.",
          "memoTone": "amber",
          "channel": "economy_finance",
          "topic": "finance",
          "sentiment": "bearish",
          "sources": [
            "연합뉴스"
          ],
          "url": "https://www.yna.co.kr/view/AKR20261210034100546?input=1195m",
          "publishedAt": "2026-12-09T23:30:00+00:00",
          "publishedAtYmd": "2026-12-09",
          "articleCount": 1
        },
        {
          "id": "2d48da79-64d9-42a8-9614-e1307cf26526",
          "title": "쿠시먼앤드웨이크필드, 북촌·서촌 소매 보고서 발간",
          "brief": "쿠시먼앤드웨이크필드가 북촌·서촌의 소매 매출 비중을 다룬 보고서를 발간했습니다. 건물주는 해당 상권의 소매 매출 비중을 임차 업종 구성과 함께 볼 수 있습니다.",
          "memoTone": "mint",
          "channel": "commercial_trend",
          "topic": "commercial_trend",
          "sentiment": "bullish",
          "sources": [
            "경제·업계 보도"
          ],
          "url": "http://www.apparelnews.co.kr/news/news_view/?idx=229524",
          "publishedAt": "2026-12-09T04:14:00+00:00",
          "publishedAtYmd": "2026-12-09",
          "articleCount": 1
        },
        {
          "id": "88c048aa-f101-43c2-8c56-6a219b73980c",
          "title": "AI 사무실 찾기, 좁고 비싼 공유 오피스의 한계",
          "brief": "AI로 사무실을 찾은 사례에서는 공유 오피스가 좁고 비싸 별도 공간이 필요했습니다. 건물주는 소규모 사무실의 크기와 통화·화상회의 여건을 함께 살필 수 있습니다.",
          "memoTone": "lavender",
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
          "title": "영등포 25m 대로변 코너 임대 빌딩",
          "address": "영등포구",
          "areaSignal": "영등포구",
          "assetType": "상가·의원 빌딩",
          "areaLabel": "연면적 500평대",
          "price": "130억대",
          "priceBand": "130억대",
          "photoUrl": null,
          "yield": "-",
          "hasIm": true
        },
        {
          "id": "DC-LIVE-04",
          "title": "합정역 일반상업 부지, 평당 7천만원대",
          "address": "마포구 합정동",
          "areaSignal": "마포구 합정동",
          "assetType": "신축부지",
          "areaLabel": "토지 100평대",
          "price": "70억대",
          "priceBand": "70억대",
          "photoUrl": null,
          "yield": "-",
          "hasIm": true
        }
      ],
      "dealComments": {
        "DC-LIVE-04": "합정동 일반상업지역 부지는 대지 평당 7천만원대이며 명도 협의가 완료됐습니다. 보유 건물 개발 가치의 참고 사례입니다.",
        "DC-LIVE-06": "영등포구 130억대 25m 대로변 코너 빌딩입니다. 보증금 차감 수익률 연 3.6%로 보유 건물과 견줄 참고 사례입니다."
      },
      "clusterUsedFallback": false,
      "modelSlug": "gpt-6.1-terra",
      "latencyMs": 38145,
      "warnings": [],
      "oracles": [
        {
          "id": "NL-OR-01",
          "label": "실수집 뉴스 + 실 LLM 클러스터링 직출 · 5채널 비중복",
          "passed": true,
          "detail": "gpt-6.1-terra 실시간 생성 · 이슈 5/5건 · 채널 5종 (38145ms)",
          "severity": "S0"
        },
        {
          "id": "NL-OR-02",
          "label": "2단(제목+2문장 해설) 일원화 · 공허 부제/말줄임 0건",
          "passed": true,
          "detail": "불필요 부제 0건 · 전 카드 2문장 완결 서술어 마감 · 말줄임/짜깁기 0건",
          "severity": "S0"
        },
        {
          "id": "NL-OR-03",
          "label": "한국어 어절 무결성 & 비부동산 노이즈 0건",
          "passed": true,
          "detail": "전 카드 제목 조사/명사 절단 0건 · 증시/빅테크/주담대 노이즈 및 결함어 0건",
          "severity": "S0"
        },
        {
          "id": "NL-OR-04",
          "label": "표지 제목 ↔ 3줄 브리핑 ↔ 매물 정합성 (메타 자기소개 0건)",
          "passed": true,
          "detail": "표지 제목 20자(메타소개=false) · 브리핑 3줄 · 매물 2건",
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
      "subtitle": "마포구 연남동 · 제2종일반주거 · 연면적 200평대 · 70억대",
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
        "area": "연면적 200평대",
        "gfaPyung": 214,
        "landAreaPyung": 82,
        "priceBand": "70억대",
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
        "headline": "홍대입구역 4분 코너, 지상 만실 근생",
        "posture": "income",
        "region": "마포구 연남동",
        "use": "근린생활시설",
        "area": "연면적 200평대",
        "gfaPyung": 214,
        "landAreaPyung": 82,
        "priceBand": "70억대",
        "points": [
          "보증금 차감 수익률 연 3.9%",
          "지상 임대층 만실, 1·2층 대형 프랜차이즈",
          "승강기 완비, 주차 5대 이상 확보"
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
          "text": "보증금 차감 수익률 연 3.9%",
          "axis": "yield",
          "recommended": true
        },
        {
          "text": "지상 임대층 만실, 1·2층 대형 프랜차이즈",
          "axis": "tenant",
          "recommended": true
        },
        {
          "text": "승강기 완비, 주차 5대 이상 확보",
          "axis": "building",
          "recommended": true
        },
        {
          "text": "홍대입구역 도보 4분, 지하철 접근 편리",
          "axis": "location",
          "recommended": false
        },
        {
          "text": "8m·6m 코너 입지, 도로변 가시성",
          "axis": "scarcity",
          "recommended": false
        },
        {
          "text": "3~4층 디자인사무실 임대 운영",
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
      "latencyMs": 11624,
      "warnings": [],
      "oracles": [
        {
          "id": "DC-OR-01",
          "label": "실제 LLM 카피 파이프라인 직출",
          "passed": true,
          "detail": "gpt-6.1-terra 실시간 생성 (11624ms)",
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
          "detail": "제목·장점 3줄 모두 매달린 조사/어근 절단/말줄임/결함어 0건",
          "severity": "S0"
        },
        {
          "id": "DC-OR-04",
          "label": "4분할 핵심 제원 정합성",
          "passed": true,
          "detail": "마포구 연남동 · 근린생활시설 · 연면적 200평대 · 70억대",
          "severity": "S1"
        },
        {
          "id": "DC-OR-05",
          "label": "모바일 390px 타이포 글자 수 예산",
          "passed": true,
          "detail": "제목 21/24자 · 장점 최대 24/28자",
          "severity": "S1"
        }
      ]
    },
    {
      "id": "DC-LIVE-02",
      "category": "dealcard",
      "title": "부분공실 수익개선형 (외래어 순화 & 공실 정직 표기)",
      "subtitle": "성동구 성수동2가 · 준공업지역 · 연면적 300평대 · 110억대",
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
        "use": "상가·사무실",
        "area": "연면적 300평대",
        "gfaPyung": 340,
        "landAreaPyung": 115,
        "priceBand": "110억대",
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
        "headline": "성수역 5분, 외관 리모델링 수익개선",
        "posture": "income",
        "region": "성동구 성수동2가",
        "use": "상가·사무실",
        "area": "연면적 300평대",
        "gfaPyung": 340,
        "landAreaPyung": 115,
        "priceBand": "110억대",
        "points": [
          "현재 월 임대료 2,600만원대(3층 공실)",
          "3층 공실, 추가 임대 시 수익 개선 기대",
          "1990년대 준공·2020년대 외관 리모델링"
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
          "text": "현재 월 임대료 2,600만원대(3층 공실)",
          "axis": "yield",
          "recommended": true
        },
        {
          "text": "3층 공실, 추가 임대 시 수익 개선 기대",
          "axis": "value",
          "recommended": true
        },
        {
          "text": "1990년대 준공·외관 리모델링",
          "axis": "building",
          "recommended": true
        },
        {
          "text": "성수역 도보 5분, 대중교통 접근 편리",
          "axis": "location",
          "recommended": false
        },
        {
          "text": "12m 도로 접면, 차량 접근 편리",
          "axis": "scarcity",
          "recommended": false
        },
        {
          "text": "승강기 완비, 자주식 주차 5대 이상 확보",
          "axis": "building",
          "recommended": false
        },
        {
          "text": "1~2층 카페·쇼룸 입점",
          "axis": "tenant",
          "recommended": false
        },
        {
          "text": "4~5층 IT 사무실 입점",
          "axis": "tenant",
          "recommended": false
        }
      ],
      "aiSource": "llm",
      "modelSlug": "gpt-6.1-terra",
      "latencyMs": 11137,
      "warnings": [
        "미출처 숫자 자동 제거(2020)"
      ],
      "oracles": [
        {
          "id": "DC-OR-01",
          "label": "실제 LLM 카피 파이프라인 직출",
          "passed": true,
          "detail": "gpt-6.1-terra 실시간 생성 (11137ms)",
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
          "detail": "제목·장점 3줄 모두 매달린 조사/어근 절단/말줄임/결함어 0건",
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
          "detail": "제목 20/24자 · 장점 최대 24/28자",
          "severity": "S1"
        }
      ]
    },
    {
      "id": "DC-LIVE-03",
      "category": "dealcard",
      "title": "사옥형 혼합 (상층 자가사용 인도 + 저층 임대 병행)",
      "subtitle": "강남구 논현동 · 사옥형 빌딩 · 연면적 400평대 · 160억대",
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
        "use": "사옥형 빌딩",
        "area": "연면적 400평대",
        "gfaPyung": 465,
        "landAreaPyung": 142,
        "priceBand": "160억대",
        "points": [
          "강남구 논현동 인근 사옥형 빌딩",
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
        "headline": "언주역 3분 대로변, 3~6층 잔금 후 입주",
        "posture": "owner_occupied",
        "region": "강남구 논현동",
        "use": "사옥형 빌딩",
        "area": "연면적 400평대",
        "gfaPyung": 465,
        "landAreaPyung": 142,
        "priceBand": "160억대",
        "points": [
          "1~2층 병의원·약국 임대료 월 1,900만원대",
          "2010년대 신축급, 20m 대로변 가시성",
          "자주식 주차 10대 이상, 사옥 운영 편리"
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
          "text": "3~6층 잔금 시 명도·인도 가능",
          "axis": "tenant",
          "recommended": true
        },
        {
          "text": "승강기 완비, 자주식 주차 10대 이상 확보",
          "axis": "building",
          "recommended": true
        },
        {
          "text": "1~2층 병의원·약국 월 임대료 1,900만원대",
          "axis": "yield",
          "recommended": true
        },
        {
          "text": "20m 대로변 사옥 가시성 우수",
          "axis": "scarcity",
          "recommended": false
        },
        {
          "text": "언주역 도보 3분, 출퇴근 접근 편리",
          "axis": "location",
          "recommended": false
        },
        {
          "text": "상층 사옥 사용과 저층 임대 병행 가능",
          "axis": "value",
          "recommended": false
        },
        {
          "text": "강남구 논현동 인근 사옥형 빌딩",
          "axis": "value",
          "recommended": false
        }
      ],
      "aiSource": "llm",
      "modelSlug": "gpt-6.1-terra",
      "latencyMs": 17449,
      "warnings": [],
      "oracles": [
        {
          "id": "DC-OR-01",
          "label": "실제 LLM 카피 파이프라인 직출",
          "passed": true,
          "detail": "gpt-6.1-terra 실시간 생성 (17449ms)",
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
          "detail": "제목·장점 3줄 모두 매달린 조사/어근 절단/말줄임/결함어 0건",
          "severity": "S0"
        },
        {
          "id": "DC-OR-04",
          "label": "4분할 핵심 제원 정합성",
          "passed": true,
          "detail": "강남구 논현동 · 사옥형 빌딩 · 연면적 400평대 · 160억대",
          "severity": "S1"
        },
        {
          "id": "DC-OR-05",
          "label": "모바일 390px 타이포 글자 수 예산",
          "passed": true,
          "detail": "제목 24/24자 · 장점 최대 26/28자",
          "severity": "S1"
        }
      ]
    },
    {
      "id": "DC-LIVE-04",
      "category": "dealcard",
      "title": "신축·개발부지 (노후 단기임대 0.56% 왜곡 차단 & 토지 면적 우선)",
      "subtitle": "마포구 합정동 · 일반상업지역 코너 · 토지 100평대 · 70억대",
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
        "use": "신축부지",
        "area": "토지 100평대",
        "gfaPyung": 88,
        "landAreaPyung": 104,
        "priceBand": "70억대",
        "points": [
          "마포구 합정동 인근 은하상가 신축부지",
          "합정역 도보 6분 10m×8m 코너",
          "기존 건물 명도 협의 완료"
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
        "headline": "합정역 일반상업 부지, 평당 7천만원대",
        "posture": "value_add",
        "region": "마포구 합정동",
        "use": "신축부지",
        "area": "토지 100평대",
        "gfaPyung": 88,
        "landAreaPyung": 104,
        "priceBand": "70억대",
        "points": [
          "일반상업지역, 용적률 600% 활용 신축 적지",
          "두 도로 접한 정방형 평지 코너",
          "기존 건물 명도 협의 완료"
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
          "text": "일반상업지역, 용적률 600% 검토 기준",
          "axis": "value",
          "recommended": true
        },
        {
          "text": "10m·8m 도로 코너, 신축 시 노출 유리",
          "axis": "scarcity",
          "recommended": true
        },
        {
          "text": "기존 건물 명도 협의 완료",
          "axis": "tenant",
          "recommended": true
        },
        {
          "text": "합정역 도보 6분 접근성",
          "axis": "location",
          "recommended": false
        },
        {
          "text": "철거 전 단기임대 월 350만원대",
          "axis": "yield",
          "recommended": false
        },
        {
          "text": "정방형 평지, 신축 설계에 유리",
          "axis": "value",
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
      "latencyMs": 9924,
      "warnings": [],
      "oracles": [
        {
          "id": "DC-OR-01",
          "label": "실제 LLM 카피 파이프라인 직출",
          "passed": true,
          "detail": "gpt-6.1-terra 실시간 생성 (9924ms)",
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
          "detail": "제목·장점 3줄 모두 매달린 조사/어근 절단/말줄임/결함어 0건",
          "severity": "S0"
        },
        {
          "id": "DC-OR-04",
          "label": "신축부지 토지 우선 & 0.56% 왜곡 차단",
          "passed": true,
          "detail": "면적 '토지 100평대' 우선 표기 및 0.56% 단기임대 왜곡 0건",
          "severity": "S0"
        },
        {
          "id": "DC-OR-05",
          "label": "모바일 390px 타이포 글자 수 예산",
          "passed": true,
          "detail": "제목 21/24자 · 장점 최대 25/28자",
          "severity": "S1"
        }
      ]
    },
    {
      "id": "DC-LIVE-05",
      "category": "dealcard",
      "title": "전층 명도 완료 (보증금 0 · 월세 0 결측/NaN 방어)",
      "subtitle": "서초구 방배동 · 역세권 전층 공실 · 연면적 200평대 · 90억대",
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
        "use": "사옥형 빌딩",
        "area": "연면적 200평대",
        "gfaPyung": 268,
        "landAreaPyung": 96,
        "priceBand": "90억대",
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
        "headline": "내방역 3분, 전층 명도 완료 사옥",
        "posture": "owner_occupied",
        "region": "서초구 방배동",
        "use": "사옥형 빌딩",
        "area": "연면적 200평대",
        "gfaPyung": 268,
        "landAreaPyung": 96,
        "priceBand": "90억대",
        "points": [
          "사옥 입주 또는 통임대 운영 적합",
          "폭 15m 도로변, 사옥 노출·접근 우수",
          "2010년대 준공, 승강기 완비, 주차 5대 이상"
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
          "text": "내방역 도보 3분, 출퇴근 접근 편리",
          "axis": "location",
          "recommended": true
        },
        {
          "text": "2010년대 준공, 승강기 완비, 주차 5대 이상",
          "axis": "building",
          "recommended": true
        },
        {
          "text": "15m 도로변, 사옥 가시성 우수",
          "axis": "scarcity",
          "recommended": false
        },
        {
          "text": "사옥 입주 또는 통임대 운영 가능",
          "axis": "value",
          "recommended": false
        },
        {
          "text": "제2종일반주거지역 대지, 사옥 활용 가능",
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
      "latencyMs": 12181,
      "warnings": [],
      "oracles": [
        {
          "id": "DC-OR-01",
          "label": "실제 LLM 카피 파이프라인 직출",
          "passed": true,
          "detail": "gpt-6.1-terra 실시간 생성 (12181ms)",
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
          "detail": "제목·장점 3줄 모두 매달린 조사/어근 절단/말줄임/결함어 0건",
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
          "detail": "제목 19/24자 · 장점 최대 27/28자",
          "severity": "S1"
        }
      ]
    },
    {
      "id": "DC-LIVE-06",
      "category": "dealcard",
      "title": "다필지 코너 매물 (복수 지번 완전 마스킹 & 구 단위 익명화)",
      "subtitle": "영등포구 · 준공업 다필지 코너 · 연면적 500평대 · 130억대",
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
        "use": "상가·의원 빌딩",
        "area": "연면적 500평대",
        "gfaPyung": 590,
        "landAreaPyung": 185,
        "priceBand": "130억대",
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
        "headline": "영등포 25m 대로변 코너 임대 빌딩",
        "posture": "income",
        "region": "영등포구",
        "use": "상가·의원 빌딩",
        "area": "연면적 500평대",
        "gfaPyung": 590,
        "landAreaPyung": 185,
        "priceBand": "130억대",
        "points": [
          "보증금 차감 수익률 연 3.6%",
          "1층 프랜차이즈·약국, 2~6층 학원·병의원 입점",
          "2010년대 준공, 승강기 완비, 주차 10대 이상"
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
          "text": "보증금 차감 수익률 연 3.6%",
          "axis": "yield",
          "recommended": true
        },
        {
          "text": "1층 프랜차이즈·약국, 2~6층 학원·병의원 입점",
          "axis": "tenant",
          "recommended": true
        },
        {
          "text": "2010년대 준공, 승강기 완비, 주차 10대 이상",
          "axis": "building",
          "recommended": true
        },
        {
          "text": "대로변 코너 입지로 가시성 우수",
          "axis": "scarcity",
          "recommended": false
        },
        {
          "text": "역세권 입지로 방문 접근 편리",
          "axis": "location",
          "recommended": false
        },
        {
          "text": "대지 185평 활용",
          "axis": "value",
          "recommended": false
        },
        {
          "text": "월 임대료 3,800만원대 현금흐름",
          "axis": "yield",
          "recommended": false
        }
      ],
      "aiSource": "llm",
      "modelSlug": "gpt-6.1-terra",
      "latencyMs": 17120,
      "warnings": [],
      "oracles": [
        {
          "id": "DC-OR-01",
          "label": "실제 LLM 카피 파이프라인 직출",
          "passed": true,
          "detail": "gpt-6.1-terra 실시간 생성 (17120ms)",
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
          "detail": "제목·장점 3줄 모두 매달린 조사/어근 절단/말줄임/결함어 0건",
          "severity": "S0"
        },
        {
          "id": "DC-OR-04",
          "label": "4분할 핵심 제원 정합성",
          "passed": true,
          "detail": "영등포구 · 상가·의원 빌딩 · 연면적 500평대 · 130억대",
          "severity": "S1"
        },
        {
          "id": "DC-OR-05",
          "label": "모바일 390px 타이포 글자 수 예산",
          "passed": true,
          "detail": "제목 20/24자 · 장점 최대 28/28자",
          "severity": "S1"
        }
      ]
    },
    {
      "id": "DC-LIVE-07",
      "category": "dealcard",
      "title": "260억 대형 오피스 빌딩 (법인·기관급 절제된 톤)",
      "subtitle": "도심권 · 일반상업 10층 오피스 · 연면적 1천평대 · 260억대",
      "auditFocus": "지번(519-3)·태평타워·CA 메모 마스킹, 도심 대형 오피스에 걸맞은 절제된 기관·법인 어휘 및 가격 밴딩 감사",
      "rawWildMemo": "중구 순화동 519-3 태평타워 / 시청역 도보 5분 30m 대로변 / 일반상업지역 대지 210평 연면적 1,280평 지하3~지상10층 2018년 준공 승강기 2대 자주식·기계식 주차 28대 / 1층 시중은행 지점, 2~10층 우량 법인 오피스 만실 임대중 (보증금 18억 / 월 임대료 7,900만, 연 3.9%) / 희망 매매가 260억 (CA 체결 후 상세 렌트롤 제공)",
      "forbiddenBlindTokens": [
        "519-3",
        "태평타워"
      ],
      "parsedBaselineCard4": {
        "headline": "대로변 연 3.9% 도보권 오피스",
        "posture": "income",
        "region": "도심권",
        "use": "업무시설",
        "area": "연면적 1천평대",
        "gfaPyung": 1280,
        "landAreaPyung": 210,
        "priceBand": "260억대",
        "points": [
          "중구 순화동 인근 업무용 빌딩",
          "30m 대로변",
          "대로변 대지 210평 연면적"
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
        "headline": "도심권 30m 대로변, 법인 임차 오피스",
        "posture": "income",
        "region": "도심권",
        "use": "업무시설",
        "area": "연면적 1천평대",
        "gfaPyung": 1280,
        "landAreaPyung": 210,
        "priceBand": "260억대",
        "points": [
          "보증금 차감 수익률 연 3.9%",
          "1층 금융기관, 2~10층 법인 오피스 만실",
          "2010년대 준공, 주차 20대 이상 확보"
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
          "text": "보증금 차감 수익률 연 3.9%",
          "axis": "yield",
          "recommended": true
        },
        {
          "text": "지상 임대층 만실, 우량 금융·기업 임차·법인 임차",
          "axis": "tenant",
          "recommended": true
        },
        {
          "text": "30m 대로변 업무시설 가시성",
          "axis": "scarcity",
          "recommended": true
        },
        {
          "text": "2010년대 준공, 승강기 완비, 주차 20대 이상",
          "axis": "building",
          "recommended": false
        },
        {
          "text": "일반상업지역 토지 가치",
          "axis": "value",
          "recommended": false
        },
        {
          "text": "순화동 인근 업무권 입지",
          "axis": "location",
          "recommended": false
        },
        {
          "text": "월 임대료 7,900만원대 현금흐름",
          "axis": "yield",
          "recommended": false
        }
      ],
      "aiSource": "llm",
      "modelSlug": "gpt-6.1-terra",
      "latencyMs": 13424,
      "warnings": [],
      "oracles": [
        {
          "id": "DC-OR-01",
          "label": "실제 LLM 카피 파이프라인 직출",
          "passed": true,
          "detail": "gpt-6.1-terra 실시간 생성 (13424ms)",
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
          "detail": "제목·장점 3줄 모두 매달린 조사/어근 절단/말줄임/결함어 0건",
          "severity": "S0"
        },
        {
          "id": "DC-OR-04",
          "label": "4분할 핵심 제원 정합성",
          "passed": true,
          "detail": "도심권 · 업무시설 · 연면적 1천평대 · 260억대",
          "severity": "S1"
        },
        {
          "id": "DC-OR-05",
          "label": "모바일 390px 타이포 글자 수 예산",
          "passed": true,
          "detail": "제목 22/24자 · 장점 최대 24/28자",
          "severity": "S1"
        }
      ]
    },
    {
      "id": "DC-LIVE-08",
      "category": "dealcard",
      "title": "초단문·오탈자 2줄 현업 메모 (허구 스펙 창작 0건 방어)",
      "subtitle": "송파구 잠실동 · 근린생활시설 · 면적 확인 중 · 60억대",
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
        "area": "면적 확인 중",
        "priceBand": "60억대",
        "points": [
          "송파구 잠실동 근생 꼬마빌딩 매입 조건",
          "석촌호수 인근 도보권",
          "건축물대장상 면적·임대 확인"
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
        "headline": "잠실동 석촌호수 도보권 근생 빌딩",
        "posture": "income",
        "region": "송파구 잠실동",
        "use": "근린생활시설",
        "area": "면적 확인 중",
        "priceBand": "60억대",
        "points": [
          "석촌호수 인접 잠실 생활권 입지",
          "건축물대장상 면적 확인 후 안내",
          "임대차 현황 서류 확인 후 안내"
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
          "text": "석촌호수 인접 잠실 생활권 입지",
          "axis": "location",
          "recommended": true
        },
        {
          "text": "건축물대장상 면적 확인 후 안내",
          "axis": "building",
          "recommended": true
        },
        {
          "text": "임대차 현황 서류 확인 후 안내",
          "axis": "tenant",
          "recommended": true
        },
        {
          "text": "석촌호수 인근 도보 접근 가능",
          "axis": "location",
          "recommended": false
        },
        {
          "text": "석촌호수 도보권 근린생활시설",
          "axis": "building",
          "recommended": false
        },
        {
          "text": "잠실동 석촌호수 인근 입지",
          "axis": "location",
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
      "latencyMs": 15341,
      "warnings": [],
      "oracles": [
        {
          "id": "DC-OR-01",
          "label": "실제 LLM 카피 파이프라인 직출",
          "passed": true,
          "detail": "gpt-6.1-terra 실시간 생성 (15341ms)",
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
          "detail": "제목·장점 3줄 모두 매달린 조사/어근 절단/말줄임/결함어 0건",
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
          "detail": "제목 18/24자 · 장점 최대 17/28자",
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
