/**
 * @file src/lib/qa/live-v2-gen2-snapshot.ts
 * @description Live Pipeline v2 Cold Holdout(미지 14종) 정식 스냅샷 SSOT (자동 생성 — 수동 편집 금지).
 */
import type { Live14CaseShowcaseDataset } from "./live-14case-showcase-types";

export const LIVE_V2_GEN2_SHOWCASE_DATASET: Live14CaseShowcaseDataset = {
  "generatedAt": "2026-12-14T02:20:06.944Z",
  "generatorCommand": "npx tsx scripts/qa/generate-live-v2-holdout-showcase.ts",
  "modelSlug": "gpt-6.1-terra",
  "liveNewsFetchedCount": 101,
  "naverApiCount": 3,
  "rssCount": 5,
  "dbPoolCount": 93,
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
      "issueDate": "2026-12-14",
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
            },
            {
              "source": "냉난방공조 신재생 녹색건축 전문저널",
              "url": "https://news.google.com/rss/articles/CBMiVkFVX3lxTE94a1hCWlFkZW4tUWpIR0xGUXFXVWVfNXpSWXhVdGxuMFB2WGJ5OURJRi1tZ3lkMUNFNy1rYjFrMC1jVHhxdGFsWnpXRk1venFnUUp5ZV9R?oc=5"
            },
            {
              "source": "조선비즈",
              "url": "https://biz.chosun.com/real_estate/real_estate_general/2026/12/08/MJUDMQAAPVA3ZFSFH7JPC4SE4U/?utm_source=naver&utm_medium=original&utm_campaign=biz"
            }
          ]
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
          "id": "1b0e9709-9904-41f6-8acf-cd73d90a1900",
          "title": "“큰손들 뭉칫돈 몰렸다”…서울 오피스 한 달 새 2.3조 거래",
          "summary": "지난 10월 서울 오피스 시장에서 2조3000억원이 넘는 거래가 이뤄졌습니다. 거래대금의 90% 이상은 도심과 강남권역에 집중됐고, 300억원 이상 대형 거래가 대부분을 차지했습니다.",
          "source": "매일경제 부동산",
          "url": "https://www.mk.co.kr/news/realestate/12227507",
          "publishedAt": "2026-12-07T01:06:25+00:00",
          "channel": "economy_finance",
          "fetchOrigin": "supabase_db",
          "clusterSources": [
            {
              "source": "매일경제 부동산",
              "url": "https://www.mk.co.kr/news/realestate/12227507"
            }
          ]
        },
        {
          "id": "f0d03848-eaf8-41d1-9df6-f7a2931888f1",
          "title": "'세금 지옥' 한국...재산세·상속세 OECD 3년째 1위",
          "summary": "상속·증여세 수입은 15조 2980억 원으로 총조세 수입의 2.4%를 차지했다. OECD 평균(0.4%)의 6배로 회원국 중 가장 높았다. 반면 재산세·종합부동산세 등 부동산 보유세(22조2890억 원)는 3.5%로 38국 중 12위였다. OECD 평균...",
          "source": "이데일리",
          "url": "https://www.edaily.co.kr/News/Read?newsId=01722006645678520&mediaCodeNo=257&utm_source=naver&utm_medium=referral&utm_campaign=news_syndication&utm_content=original_article",
          "publishedAt": "2026-12-14T00:46:00+00:00",
          "channel": "tax_wealth",
          "fetchOrigin": "supabase_db",
          "clusterSources": [
            {
              "source": "매일경제 경제",
              "url": "https://www.mk.co.kr/news/economy/12233235"
            },
            {
              "source": "매일경제 경제",
              "url": "https://www.mk.co.kr/news/economy/12233054"
            },
            {
              "source": "이데일리",
              "url": "https://www.edaily.co.kr/News/Read?newsId=01722006645678520&mediaCodeNo=257&utm_source=naver&utm_medium=referral&utm_campaign=news_syndication&utm_content=original_article"
            },
            {
              "source": "매일경제",
              "url": "https://www.mk.co.kr/article/12233235"
            },
            {
              "source": "디지털타임스",
              "url": "https://www.dt.co.kr/article/12100371?ref=naver"
            },
            {
              "source": "매일경제",
              "url": "https://www.mk.co.kr/article/12233054"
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
              "source": "연합뉴스",
              "url": "https://www.yna.co.kr/view/AKR20261212030900002?input=1195m"
            },
            {
              "source": "경제·업계 보도",
              "url": "http://www.wowtv.co.kr/NewsCenter/News/Read?articleId=A202612130003&t=NN"
            }
          ]
        },
        {
          "id": "23c65fc7-6ec5-41c8-9876-fad154b0a4ed",
          "title": "알스퀘어디자인 AI·로봇 시대 사무실은 바꾸기 쉬워야 경쟁력",
          "summary": "핵심기술을 개발하고 있다. 기업들도 사옥을 시험대로 삼고 있다. 네이버는 제2사옥 1784로 스마트도시협회의 로봇 친화형 건축물 인증 최우수 등급을 받았다. 현대자동차·기아는 서울 서초구 양재사옥에 관수·배송·보안...",
          "source": "경제·업계 보도",
          "url": "https://www.econovill.com/news/articleView.html?idxno=760254",
          "publishedAt": "2026-12-09T23:48:00+00:00",
          "channel": "real_estate",
          "fetchOrigin": "supabase_db",
          "clusterSources": [
            {
              "source": "경제·업계 보도",
              "url": "https://www.econovill.com/news/articleView.html?idxno=760254"
            }
          ]
        },
        {
          "id": "ed28ca9e-4a98-493e-87c1-f83329d914ec",
          "title": "“같은 서울인데 반값에 팔렸다”…신촌 명물거리 무슨 일이?",
          "summary": "한국부동산원에 따르면 올해 3분기 신촌·이대 소규모 상가 공실률은 22.4%로 집계됐다. 2024년 3분기(9.5%)와 비교하면 약 2.4배로 높아진 수치다. 서울시 전체 평균인 6.6%와 비교해도 3배를 웃돈다. 높은 공실률은 건물...",
          "source": "매일경제",
          "url": "https://www.mk.co.kr/article/12233360",
          "publishedAt": "2026-12-14T00:45:00+00:00",
          "channel": "real_estate",
          "fetchOrigin": "supabase_db",
          "clusterSources": [
            {
              "source": "매일경제 부동산",
              "url": "https://www.mk.co.kr/news/realestate/12233360"
            },
            {
              "source": "매일경제",
              "url": "https://www.mk.co.kr/article/12233360"
            }
          ]
        }
      ],
      "monthlyCharts": [],
      "headline": "수서 빌딩 오피스·상가 7년 만 매각",
      "briefingBody": "• 지난 10월 서울 오피스 거래대금은 도심·강남권에 쏠렸습니다.\n• 서울 오피스는 지난 10월 매매대금이 2.3조 원에 달했습니다.\n• 매수 전 임차 안정성과 금융기관별 대출 조건을 확인해야 합니다.",
      "unitIssues": [
        {
          "id": "14195d1e-9e54-4439-a4a7-bfd41794adaf",
          "title": "수서 로즈데일빌딩 오피스·상가 부문 2,700억 매각, 7년 만에 손바뀜",
          "brief": "수서 로즈데일빌딩 오피스·상가 부문이 2,700억 원에 매각됐습니다. 2019년 인수 이후 7년 만에 손바뀜한 강남권 대형 빌딩입니다.",
          "memoTone": "sky",
          "channel": "real_estate",
          "topic": "transaction",
          "sentiment": "bullish",
          "sources": [
            "매일경제 부동산",
            "뉴스핌",
            "아시아경제 부동산"
          ],
          "url": "https://www.mk.co.kr/news/realestate/12230124",
          "publishedAt": "2026-12-09T08:21:59+00:00",
          "publishedAtYmd": "2026-12-09",
          "articleCount": 5
        },
        {
          "id": "1b0e9709-9904-41f6-8acf-cd73d90a1900",
          "title": "지난 10월 서울 오피스 거래액 2.3조 원 기록",
          "brief": "지난 10월 서울 오피스 거래액이 2.3조 원을 기록했습니다. 300억 원 이상 거래가 대부분이고 거래대금의 90% 이상이 도심·강남권에 집중됐습니다.",
          "memoTone": "amber",
          "channel": "economy_finance",
          "topic": "transaction",
          "sentiment": "bullish",
          "sources": [
            "매일경제 부동산"
          ],
          "url": "https://www.mk.co.kr/news/realestate/12227507",
          "publishedAt": "2026-12-07T01:06:25+00:00",
          "publishedAtYmd": "2026-12-07",
          "articleCount": 1
        },
        {
          "id": "f0d03848-eaf8-41d1-9df6-f7a2931888f1",
          "title": "한국 재산 관련 세수 비중 OECD 3년째 1위",
          "brief": "OECD 통계에서 한국의 재산 관련 세수 비중이 3년째 1위입니다. 건물 매수 때 보유에 따른 재산세와 향후 상속세 부담을 함께 따져야 합니다.",
          "memoTone": "peach",
          "channel": "tax_wealth",
          "topic": "tax",
          "sentiment": "bearish",
          "sources": [
            "이데일리",
            "매일경제 경제",
            "매일경제"
          ],
          "url": "https://www.edaily.co.kr/News/Read?newsId=01722006645678520&mediaCodeNo=257&utm_source=naver&utm_medium=referral&utm_campaign=news_syndication&utm_content=original_article",
          "publishedAt": "2026-12-14T00:46:00+00:00",
          "publishedAtYmd": "2026-12-14",
          "articleCount": 13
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
        "DC-GEN2-01": "1층 리테일과 상층 학원·의원이 지상 전 층을 채운 대치동 역세권 빌딩입니다. 월 임대료는 3,400만원대이며, 자주식으로 5대 이상 주차할 수 있습니다.",
        "DC-GEN2-03": "반포동 대로변 사옥형 빌딩입니다. 4~7층은 잔금일 명도 조건으로 사옥 사용이 가능하며, 1~3층 병의원·약국 합산 월 임대료는 현재 2,400만원대입니다."
      },
      "clusterUsedFallback": false,
      "modelSlug": "gpt-6.1-terra",
      "latencyMs": 41381,
      "warnings": [],
      "oracles": [
        {
          "id": "NL-OR-01",
          "label": "실수집 뉴스 + 실 LLM 클러스터링 직출 · 채널 비중복",
          "passed": true,
          "detail": "gpt-6.1-terra 실시간 생성 · 이슈 3건(2~3건 가변허용) (41381ms)",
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
      "issueDate": "2026-12-14",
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
          "id": "36d48e47-9877-4006-8a88-f47cffebc7f0",
          "title": "'60억 하던 압구정 38억으로 뚝' 집주인 속앓이...엑시트 쇼크?, 사상 첫 40% 넘었다 [부동산 아토즈]",
          "summary": "[파이낸셜뉴스] 서울 집합건물 60세 이상 매도자 비중이 올해 사상 처음으로 40%를 돌파한 것으로 나타났다. 아파트·오피스텔·연립·상가 등의 매도자 10명 중 4명이 60세 이상 고령층인 것이다. 1차 베이비부머(1955~1963년생) 은퇴가 거의 마무리 된 가운데",
          "source": "파이낸셜뉴스 부동산",
          "url": "https://www.fnnews.com/news/202612111446522479",
          "publishedAt": "2026-12-12T05:00:00+00:00",
          "channel": "real_estate",
          "fetchOrigin": "supabase_db",
          "clusterSources": [
            {
              "source": "파이낸셜뉴스 부동산",
              "url": "https://www.fnnews.com/news/202612111446522479"
            }
          ]
        },
        {
          "id": "c29577a4-f757-4056-8169-8df3f4b259a5",
          "title": "한미 금리차 다시 1%P 벌어져 … 한은, 소비 부진에 추가긴축 '고심'",
          "summary": "미 연준이 9일 기준금리를 0.25%포인트 인상하면서 한미 기준금리 차이가 다시 1%포인트로 벌어졌습니다. 연준의 내년 추가 인상 예고에 한은은 소비 부진 속 추가 긴축을 고심하고 있습니다.",
          "source": "매일경제 경제",
          "url": "https://www.mk.co.kr/news/economy/12231246",
          "publishedAt": "2026-12-10T08:36:28+00:00",
          "channel": "economy_finance",
          "fetchOrigin": "supabase_db",
          "clusterSources": [
            {
              "source": "매일경제 경제",
              "url": "https://www.mk.co.kr/news/economy/12231246"
            }
          ]
        },
        {
          "id": "003254fa-13e3-4174-81dd-b2e739e6098f",
          "title": "마이너 감성 전성시대, 서브컬처 트렌드가 되다",
          "summary": "국세청에 따르면 올 6월 말 기준 홍대 상권이 있는 마포구의 장난감 가게는 1년 새 49곳에서 70곳으로 42.9% 늘었다. 국세청은 가챠 숍과 피규어 매장이 많아진 것을 주된 이유로 꼽았다. 전자상가로 이름났던 용산도...",
          "source": "동아일보",
          "url": "https://woman.donga.com/3/all/12/6493990/1",
          "publishedAt": "2026-12-09T22:02:00+00:00",
          "channel": "commercial_trend",
          "fetchOrigin": "supabase_db",
          "clusterSources": [
            {
              "source": "동아일보",
              "url": "https://woman.donga.com/3/all/12/6493990/1"
            }
          ]
        },
        {
          "id": "ed28ca9e-4a98-493e-87c1-f83329d914ec",
          "title": "“같은 서울인데 반값에 팔렸다”…신촌 명물거리 무슨 일이?",
          "summary": "한국부동산원에 따르면 올해 3분기 신촌·이대 소규모 상가 공실률은 22.4%로 집계됐다. 2024년 3분기(9.5%)와 비교하면 약 2.4배로 높아진 수치다. 서울시 전체 평균인 6.6%와 비교해도 3배를 웃돈다. 높은 공실률은 건물...",
          "source": "매일경제",
          "url": "https://www.mk.co.kr/article/12233360",
          "publishedAt": "2026-12-14T00:45:00+00:00",
          "channel": "real_estate",
          "fetchOrigin": "supabase_db",
          "clusterSources": [
            {
              "source": "매일경제 부동산",
              "url": "https://www.mk.co.kr/news/realestate/12233360"
            },
            {
              "source": "매일경제",
              "url": "https://www.mk.co.kr/article/12233360"
            }
          ]
        },
        {
          "id": "f3b23f09-e624-4a94-995e-576f4f80a402",
          "title": "[김용석의 브랜드씬] 성수동 젠트리피케이션과 무신사·올리브영",
          "summary": "서울시 상권분석서비스에서 2025년 2분기 가로수길 공실률은 43.9%로 서울 주요 상권 중 가장 높았다. 높은 임대료를 버티지 못한 가게 점주들이 떠났다. 젠트리피케이션은 낙후됐던 동네가 개성 있는 가게와 문화로...",
          "source": "뉴스핌",
          "url": "https://www.newspim.com/news/view/20261211001061",
          "publishedAt": "2026-12-11T20:00:00+00:00",
          "channel": "commercial_trend",
          "fetchOrigin": "supabase_db",
          "clusterSources": [
            {
              "source": "뉴스핌",
              "url": "https://www.newspim.com/news/view/20261211001061"
            }
          ]
        },
        {
          "id": "1ddaeee2-728e-436a-80dd-8c8d7fa0fed9",
          "title": "침체된 합성동 상권 살릴 창원시 맞춤형 처방 나오나",
          "summary": "또 한국부동산원 2분기 상업용부동산 임대동향조사에서 마산역·시외버스터미널 주변 상권 일반상가 공실률은 16.3%로 집계됐다. 중대형 상가 공실률은 18.1%였다. 주요 교통 거점 주변 상가에서도 공실 부담이 컸다....",
          "source": "경제·업계 보도",
          "url": "https://www.idomin.com/news/articleView.html?idxno=2021894",
          "publishedAt": "2026-12-09T08:56:00+00:00",
          "channel": "real_estate",
          "fetchOrigin": "supabase_db",
          "clusterSources": [
            {
              "source": "경제·업계 보도",
              "url": "https://www.idomin.com/news/articleView.html?idxno=2021894"
            }
          ]
        }
      ],
      "monthlyCharts": [],
      "headline": "한미 기준금리 차 다시 1%p로 확대",
      "briefingBody": "• 상가 임대 여건은 주거시설이 합산된 집합건물 통계와 구분해야 합니다.\n• 미국 연준의 기준금리 인상 폭은 0.25%p입니다.\n• 보유 상가의 임차 유지와 대출 차환 조건을 점검해야 합니다.",
      "unitIssues": [
        {
          "id": "36d48e47-9877-4006-8a88-f47cffebc7f0",
          "title": "집합건물 통계, 상가와 주거시설 함께 집계",
          "brief": "집합건물 통계에는 상가와 아파트·오피스텔·연립이 함께 포함됩니다. 건물주는 상가만의 임대 여건과 구분해 수치를 살펴야 합니다.",
          "memoTone": "sky",
          "channel": "real_estate",
          "topic": "market_trend",
          "sentiment": "bearish",
          "sources": [
            "파이낸셜뉴스 부동산"
          ],
          "url": "https://www.fnnews.com/news/202612111446522479",
          "publishedAt": "2026-12-12T05:00:00+00:00",
          "publishedAtYmd": "2026-12-12",
          "articleCount": 1
        },
        {
          "id": "c29577a4-f757-4056-8169-8df3f4b259a5",
          "title": "한미 기준금리 차이 다시 1%p로 확대",
          "brief": "한미 기준금리 차이가 다시 1%p로 벌어졌습니다. 건물주는 기존 대출의 이자 부담과 차환 조건을 확인할 필요가 있습니다.",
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
          "id": "003254fa-13e3-4174-81dd-b2e739e6098f",
          "title": "홍대·마포 상권에 퍼지는 서브컬처 흐름",
          "brief": "홍대·마포 상권에서 서브컬처가 새로운 소비 흐름으로 떠올랐습니다. 관련 업종의 입점 동향을 보유 상가의 임차 유지 계획에 반영할 수 있습니다.",
          "memoTone": "mint",
          "channel": "commercial_trend",
          "topic": "commercial_trend",
          "sentiment": "bullish",
          "sources": [
            "동아일보"
          ],
          "url": "https://woman.donga.com/3/all/12/6493990/1",
          "publishedAt": "2026-12-09T22:02:00+00:00",
          "publishedAtYmd": "2026-12-09",
          "articleCount": 1
        }
      ],
      "selectedDeals": [],
      "dealComments": {},
      "clusterUsedFallback": false,
      "modelSlug": "gpt-6.1-terra",
      "latencyMs": 39391,
      "warnings": [],
      "oracles": [
        {
          "id": "NL-OR-01",
          "label": "실수집 뉴스 + 실 LLM 클러스터링 직출 · 채널 비중복",
          "passed": true,
          "detail": "gpt-6.1-terra 실시간 생성 · 이슈 3건(2~3건 가변허용) (39391ms)",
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
      "issueDate": "2026-12-14",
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
          "fetchOrigin": "supabase_db",
          "clusterSources": [
            {
              "source": "아시아경제 부동산",
              "url": "https://view.asiae.co.kr/article/2026121215485263813"
            }
          ]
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
          "id": "f0d03848-eaf8-41d1-9df6-f7a2931888f1",
          "title": "'세금 지옥' 한국...재산세·상속세 OECD 3년째 1위",
          "summary": "상속·증여세 수입은 15조 2980억 원으로 총조세 수입의 2.4%를 차지했다. OECD 평균(0.4%)의 6배로 회원국 중 가장 높았다. 반면 재산세·종합부동산세 등 부동산 보유세(22조2890억 원)는 3.5%로 38국 중 12위였다. OECD 평균...",
          "source": "이데일리",
          "url": "https://www.edaily.co.kr/News/Read?newsId=01722006645678520&mediaCodeNo=257&utm_source=naver&utm_medium=referral&utm_campaign=news_syndication&utm_content=original_article",
          "publishedAt": "2026-12-14T00:46:00+00:00",
          "channel": "tax_wealth",
          "fetchOrigin": "supabase_db",
          "clusterSources": [
            {
              "source": "매일경제 경제",
              "url": "https://www.mk.co.kr/news/economy/12233235"
            },
            {
              "source": "매일경제 경제",
              "url": "https://www.mk.co.kr/news/economy/12233054"
            },
            {
              "source": "이데일리",
              "url": "https://www.edaily.co.kr/News/Read?newsId=01722006645678520&mediaCodeNo=257&utm_source=naver&utm_medium=referral&utm_campaign=news_syndication&utm_content=original_article"
            },
            {
              "source": "매일경제",
              "url": "https://www.mk.co.kr/article/12233235"
            },
            {
              "source": "디지털타임스",
              "url": "https://www.dt.co.kr/article/12100371?ref=naver"
            },
            {
              "source": "매일경제",
              "url": "https://www.mk.co.kr/article/12233054"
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
              "source": "연합뉴스",
              "url": "https://www.yna.co.kr/view/AKR20261212030900002?input=1195m"
            },
            {
              "source": "경제·업계 보도",
              "url": "http://www.wowtv.co.kr/NewsCenter/News/Read?articleId=A202612130003&t=NN"
            }
          ]
        },
        {
          "id": "003254fa-13e3-4174-81dd-b2e739e6098f",
          "title": "마이너 감성 전성시대, 서브컬처 트렌드가 되다",
          "summary": "국세청에 따르면 올 6월 말 기준 홍대 상권이 있는 마포구의 장난감 가게는 1년 새 49곳에서 70곳으로 42.9% 늘었다. 국세청은 가챠 숍과 피규어 매장이 많아진 것을 주된 이유로 꼽았다. 전자상가로 이름났던 용산도...",
          "source": "동아일보",
          "url": "https://woman.donga.com/3/all/12/6493990/1",
          "publishedAt": "2026-12-09T22:02:00+00:00",
          "channel": "commercial_trend",
          "fetchOrigin": "supabase_db",
          "clusterSources": [
            {
              "source": "동아일보",
              "url": "https://woman.donga.com/3/all/12/6493990/1"
            }
          ]
        },
        {
          "id": "ed28ca9e-4a98-493e-87c1-f83329d914ec",
          "title": "“같은 서울인데 반값에 팔렸다”…신촌 명물거리 무슨 일이?",
          "summary": "한국부동산원에 따르면 올해 3분기 신촌·이대 소규모 상가 공실률은 22.4%로 집계됐다. 2024년 3분기(9.5%)와 비교하면 약 2.4배로 높아진 수치다. 서울시 전체 평균인 6.6%와 비교해도 3배를 웃돈다. 높은 공실률은 건물...",
          "source": "매일경제",
          "url": "https://www.mk.co.kr/article/12233360",
          "publishedAt": "2026-12-14T00:45:00+00:00",
          "channel": "real_estate",
          "fetchOrigin": "supabase_db",
          "clusterSources": [
            {
              "source": "매일경제 부동산",
              "url": "https://www.mk.co.kr/news/realestate/12233360"
            },
            {
              "source": "매일경제",
              "url": "https://www.mk.co.kr/article/12233360"
            }
          ]
        },
        {
          "id": "ca5daa5e-29f6-455b-b987-74b959748c88",
          "title": "마포구, 홍대 어울마당로 노상주차장 3년 만 부활…50면 조성",
          "summary": "서울 마포구가 홍대 상권의 주차난 해소를 위해 어울마당로 노상공영주차장을 3년 만에 다시 조성했다. 마포구(구청장 유동균)는 어울마당로 41-1 일대 약 1500㎡ 부지에 노상공영주차장 50면을 조성했다고 밝혔다....",
          "source": "헤럴드경제",
          "url": "https://biz.heraldcorp.com/article/10964681?ref=naver",
          "publishedAt": "2026-12-09T12:10:00+00:00",
          "channel": "commercial_trend",
          "fetchOrigin": "supabase_db",
          "clusterSources": [
            {
              "source": "헤럴드경제",
              "url": "https://biz.heraldcorp.com/article/10964681?ref=naver"
            }
          ]
        },
        {
          "id": "8aaea0ca-10cb-4cfd-a1fe-99ab54e807ad",
          "title": "제니가 200억에 산 이태원 땅, 대박 조짐?…\"상권 확 바뀐다\"",
          "summary": "그러면서 그는 \"한남뉴타운 쪽보다는 퀴논길에서 파크사이드 서울로 이어지는 길이 훨씬 더 고급화한 상권으로 바뀔 가능성이 있다\"고 덧붙였다. 성 대표는 이태원 일대 빌딩 거래 사례도 소개했다. 그는 \"2026년 8월...",
          "source": "경제·업계 보도",
          "url": "https://www.newsis.com/view/NISX20261203_0003893892",
          "publishedAt": "2026-12-06T15:00:00+00:00",
          "channel": "real_estate",
          "fetchOrigin": "supabase_db",
          "clusterSources": [
            {
              "source": "경제·업계 보도",
              "url": "https://www.newsis.com/view/NISX20261203_0003893892"
            }
          ]
        },
        {
          "id": "f4f0f05f-e4f6-4e65-a836-baf3ac2ce9ee",
          "title": "양세형, 109억 홍대 건물주 된 비결…월 수익 구조는",
          "summary": "상권이 공실률 상승에 고전하는 가운데서도, 홍대·서교동 역세권은 두터운 배후 수요와 상업·업무 복합 기능을 바탕으로 상대적으로 견고한 임차 수요를 이어가고 있다. 상업용 부동산 업계 관계자는 \"홍대입구역 인근은...",
          "source": "경제·업계 보도",
          "url": "https://www.newsis.com/view/NISX20261211_0003905289",
          "publishedAt": "2026-12-13T15:00:00+00:00",
          "channel": "real_estate",
          "fetchOrigin": "supabase_db",
          "clusterSources": [
            {
              "source": "경제·업계 보도",
              "url": "https://www.newsis.com/view/NISX20261211_0003905289"
            }
          ]
        }
      ],
      "monthlyCharts": [],
      "headline": "여의도 삼부 최고 59층 계획 가결",
      "briefingBody": "• 여의도 삼부 부지 대부분은 일반상업지역으로 바뀔 예정입니다.\n• 국토부 집계 서울 통건물은 최근 14일간 10건 거래됐습니다.\n• 매수자는 금융기관별 대출금리와 공실 부담을 비교해야 합니다.",
      "unitIssues": [
        {
          "id": "2d46737f-b283-4e4b-91c5-324185ef01ad",
          "title": "여의도 삼부, 최고 59층 복합단지로 정비",
          "brief": "서울시가 여의도 삼부의 최고 59층 복합단지 계획을 수정 가결했습니다. 부지 대부분을 제3종일반주거지역에서 일반상업지역으로 바꾸는 내용도 담겼습니다.",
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
          "id": "f7a7e6fa-e34c-4e56-930d-e824c7430b99",
          "title": "용산 전자상가 2,600억 원 본PF 마무리",
          "brief": "용산 전자상가 개발의 2,600억 원 본PF를 마무리하고 오피스 착공에 나섰습니다. 금융주관은 NH, 시공은 KCC가 맡았습니다.",
          "memoTone": "amber",
          "channel": "economy_finance",
          "topic": "development",
          "sentiment": "bullish",
          "sources": [
            "매일경제 부동산"
          ],
          "url": "https://www.mk.co.kr/news/realestate/12225309",
          "publishedAt": "2026-12-03T23:01:15.246664+00:00",
          "publishedAtYmd": "2026-12-03",
          "articleCount": 1
        },
        {
          "id": "f0d03848-eaf8-41d1-9df6-f7a2931888f1",
          "title": "한국 재산 관련 세수 비중 관련 지표 OECD 3년째 1위",
          "brief": "OECD 통계에서 한국의 재산 관련 세수 비중 지표가 3년째 회원국 중 1위를 기록했습니다. 건물 매수 때 보유 단계의 재산세와 향후 상속세 재원도 함께 따져야 합니다.",
          "memoTone": "peach",
          "channel": "tax_wealth",
          "topic": "tax",
          "sentiment": "bearish",
          "sources": [
            "이데일리",
            "매일경제 경제",
            "매일경제"
          ],
          "url": "https://www.edaily.co.kr/News/Read?newsId=01722006645678520&mediaCodeNo=257&utm_source=naver&utm_medium=referral&utm_campaign=news_syndication&utm_content=original_article",
          "publishedAt": "2026-12-14T00:46:00+00:00",
          "publishedAtYmd": "2026-12-14",
          "articleCount": 13
        },
        {
          "id": "003254fa-13e3-4174-81dd-b2e739e6098f",
          "title": "홍대 상권에 퍼지는 비주류 취향 소비",
          "brief": "비주류 취향을 뜻하는 서브컬처가 홍대 상권의 소비 흐름으로 떠올랐습니다. 상가 매수자는 관련 업종의 입점 가능성과 주변 수요를 함께 따져볼 수 있습니다.",
          "memoTone": "mint",
          "channel": "commercial_trend",
          "topic": "commercial_trend",
          "sentiment": "bullish",
          "sources": [
            "동아일보"
          ],
          "url": "https://woman.donga.com/3/all/12/6493990/1",
          "publishedAt": "2026-12-09T22:02:00+00:00",
          "publishedAtYmd": "2026-12-09",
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
        "DC-GEN2-05": "전 층 명도를 마쳐 잔금 후 바로 사옥으로 입주할 수 있는 한남동 빌딩입니다. 지하철역 도보 5분 거리이며 승강기와 자주식 주차 5대 이상을 갖췄습니다.",
        "DC-GEN2-06": "역세권 대로변 코너 빌딩으로 1층 금융기관과 상층부 법무·세무법인이 입주해 있습니다. 제공 자료상 월 임대료는 4,900만원대이며, 지하층 임대 현황과 계약 만기는 추가 확인이 필요합니다.",
        "DC-GEN2-07": "금융사·대기업 계열사가 지상층에 입주한 여의도권 프라임 오피스입니다. 제공 자료상 월 임대료는 1억원대, 지하층 임대 현황은 미확인이며 상세 자료는 비밀유지계약(CA) 후 제공합니다."
      },
      "clusterUsedFallback": false,
      "modelSlug": "gpt-6.1-terra",
      "latencyMs": 53553,
      "warnings": [],
      "oracles": [
        {
          "id": "NL-OR-01",
          "label": "실수집 뉴스 + 실 LLM 클러스터링 직출 · 채널 비중복",
          "passed": true,
          "detail": "gpt-6.1-terra 실시간 생성 · 이슈 4건(3~5건 가변허용) (53553ms)",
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
      "issueDate": "2026-12-14",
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
          "id": "c29577a4-f757-4056-8169-8df3f4b259a5",
          "title": "한미 금리차 다시 1%P 벌어져 … 한은, 소비 부진에 추가긴축 '고심'",
          "summary": "미 연준이 9일 기준금리를 0.25%포인트 인상하면서 한미 기준금리 차이가 다시 1%포인트로 벌어졌습니다. 연준의 내년 추가 인상 예고에 한은은 소비 부진 속 추가 긴축을 고심하고 있습니다.",
          "source": "매일경제 경제",
          "url": "https://www.mk.co.kr/news/economy/12231246",
          "publishedAt": "2026-12-10T08:36:28+00:00",
          "channel": "economy_finance",
          "fetchOrigin": "supabase_db",
          "clusterSources": [
            {
              "source": "매일경제 경제",
              "url": "https://www.mk.co.kr/news/economy/12231246"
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
          "id": "1c6dc45b-520d-42a7-912b-a147c181c8cc",
          "title": "서울 성수동에 11층 IT 업무시설 들어선다…용적률 560% 적용",
          "summary": "서울 성동구 성수동2가에 지상 11층 IT 업무시설이 들어섭니다. 서울시는 1289㎡ 부지의 계획 변경안을 조건부 가결했으며, 용적률 560%가 적용됩니다.",
          "source": "파이낸셜뉴스 부동산",
          "url": "https://www.fnnews.com/news/202612040924108159",
          "publishedAt": "2026-12-04T23:01:33.689173+00:00",
          "channel": "real_estate",
          "fetchOrigin": "supabase_db",
          "clusterSources": [
            {
              "source": "파이낸셜뉴스 부동산",
              "url": "https://www.fnnews.com/news/202612040924108159"
            }
          ]
        },
        {
          "id": "8fcdc2f7-a1a7-493c-aade-5992090fe70a",
          "title": "무신사 뷰티 성수, 개점 한 달 만에 거래액 18억 달성",
          "summary": "서울 마포구 홍대 상권에 나란히 자리 잡은 무신사 뷰티 홍대점(코랄핑크, 오른쪽)과 CJ올리브영 '컬러 그라운드 홍대'(마젠타핑크, 왼쪽). 두 회사가 각기 다른 콘셉트의 매장을 선보이며 뷰티 고객 확보 경쟁에 나섰다....",
          "source": "경제·업계 보도",
          "url": "https://zdnet.co.kr/view/?no=20261211091420",
          "publishedAt": "2026-12-11T00:34:00+00:00",
          "channel": "commercial_trend",
          "fetchOrigin": "supabase_db",
          "clusterSources": [
            {
              "source": "경제·업계 보도",
              "url": "https://zdnet.co.kr/view/?no=20261211091420"
            }
          ]
        },
        {
          "id": "ed28ca9e-4a98-493e-87c1-f83329d914ec",
          "title": "“같은 서울인데 반값에 팔렸다”…신촌 명물거리 무슨 일이?",
          "summary": "한국부동산원에 따르면 올해 3분기 신촌·이대 소규모 상가 공실률은 22.4%로 집계됐다. 2024년 3분기(9.5%)와 비교하면 약 2.4배로 높아진 수치다. 서울시 전체 평균인 6.6%와 비교해도 3배를 웃돈다. 높은 공실률은 건물...",
          "source": "매일경제",
          "url": "https://www.mk.co.kr/article/12233360",
          "publishedAt": "2026-12-14T00:45:00+00:00",
          "channel": "real_estate",
          "fetchOrigin": "supabase_db",
          "clusterSources": [
            {
              "source": "매일경제 부동산",
              "url": "https://www.mk.co.kr/news/realestate/12233360"
            },
            {
              "source": "매일경제",
              "url": "https://www.mk.co.kr/article/12233360"
            }
          ]
        },
        {
          "id": "c5d5f83f-67b4-4378-8aa8-8e9177f58fae",
          "title": "10월 서울 오피스빌딩 거래액 12배 뛰어...대형 거래 영향",
          "summary": "부동산플래닛 집계 결과 10월 서울 오피스빌딩 거래액은 8,815억 원으로 대형 거래 영향으로 전월보다 약 12배 뛰었습니다. 4,230억 원에 매각된 삼성동 브이플렉스가 오피스빌딩 거래액의 48%를 차지했고, 삼성물산은 압구정 하이마트를 2,000억 원에 매입했습니다.",
          "source": "매일경제 부동산",
          "url": "https://www.mk.co.kr/news/realestate/12230794",
          "publishedAt": "2026-12-10T01:55:34+00:00",
          "channel": "real_estate",
          "fetchOrigin": "supabase_db",
          "clusterSources": [
            {
              "source": "매일경제 부동산",
              "url": "https://www.mk.co.kr/news/realestate/12230794"
            },
            {
              "source": "아시아경제 부동산",
              "url": "https://view.asiae.co.kr/article/2026120400164407049"
            }
          ]
        },
        {
          "id": "f3b23f09-e624-4a94-995e-576f4f80a402",
          "title": "[김용석의 브랜드씬] 성수동 젠트리피케이션과 무신사·올리브영",
          "summary": "서울시 상권분석서비스에서 2025년 2분기 가로수길 공실률은 43.9%로 서울 주요 상권 중 가장 높았다. 높은 임대료를 버티지 못한 가게 점주들이 떠났다. 젠트리피케이션은 낙후됐던 동네가 개성 있는 가게와 문화로...",
          "source": "뉴스핌",
          "url": "https://www.newspim.com/news/view/20261211001061",
          "publishedAt": "2026-12-11T20:00:00+00:00",
          "channel": "commercial_trend",
          "fetchOrigin": "supabase_db",
          "clusterSources": [
            {
              "source": "뉴스핌",
              "url": "https://www.newspim.com/news/view/20261211001061"
            }
          ]
        },
        {
          "id": "d5403a5a-6552-46a9-a9d1-0cc4b33243af",
          "title": "244억 주고 샀는데 반년 넘게 '텅텅'…손예진 빌딩의 반전",
          "summary": "당초 1층 월 임대료를 2200만원, 2층은 1215만원으로 책정했으나 임차인을 구하지 못해 반년 넘게 건물... 수요가 늘면서 메디컬 업종의 입점이 강남뿐 아니라 명동과 홍대 등 서울 주요 상권으로 확대될 것으로 전망했다.",
          "source": "이데일리",
          "url": "https://www.edaily.co.kr/News/Read?newsId=03958966645677536&mediaCodeNo=257&utm_source=naver&utm_medium=referral&utm_campaign=news_syndication&utm_content=original_article",
          "publishedAt": "2026-12-11T09:46:00+00:00",
          "channel": "commercial_trend",
          "fetchOrigin": "supabase_db",
          "clusterSources": [
            {
              "source": "이데일리",
              "url": "https://www.edaily.co.kr/News/Read?newsId=03958966645677536&mediaCodeNo=257&utm_source=naver&utm_medium=referral&utm_campaign=news_syndication&utm_content=original_article"
            }
          ]
        }
      ],
      "monthlyCharts": [],
      "headline": "연준 긴축에 한미 금리차 1%p 재확대",
      "briefingBody": "• 성수동 IT 업무시설은 조건부 가결로 건립 조건 확인이 중요합니다.\n• 국토부 집계 서울 통건물 실거래는 14일간 10건입니다.\n• 매수자는 이번 주 금융기관별 상업담보대출 금리를 확인해야 합니다.",
      "unitIssues": [
        {
          "id": "c29577a4-f757-4056-8169-8df3f4b259a5",
          "title": "미국 금리 인상에 한미 금리차 다시 1%p",
          "brief": "미국 연준의 금리 인상 폭은 0.25%p이며 한미 금리차는 다시 1%p로 벌어졌습니다. 국내 소비 부진 속 추가 긴축 여부에 따라 매수 자금의 대출 이자 부담도 달라질 수 있습니다.",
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
          "id": "0c77e8d1-cbe8-4299-96e9-33d023947caf",
          "title": "세제개편에 내년부터 5년간 세수 11조7,427억 원 순증 전망",
          "brief": "국회예산정책처는 세제개편으로 내년부터 5년간 세수가 11조7,427억 원 순증한다고 추산했습니다. 종부세 세수가 10.5조 원 늘고 소득세·법인세는 합계 6조 원 줄어듭니다.",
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
          "id": "1c6dc45b-520d-42a7-912b-a147c181c8cc",
          "title": "성수동 11층 IT 업무시설 건립안 조건부 가결",
          "brief": "서울시는 성수동2가에 용적률 560%를 적용하는 11층 IT 업무시설 건립안을 조건부 가결했습니다. 사옥 입지를 고를 때 업무시설 공급 계획과 건립 조건을 확인할 필요가 있습니다.",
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
          "id": "8fcdc2f7-a1a7-493c-aade-5992090fe70a",
          "title": "무신사 뷰티 성수, 개점 한 달 거래액 18억 원 기록",
          "brief": "무신사 뷰티 성수는 개점 후 한 달간 거래액 18억 원을 기록했습니다. 성수 상가 매수 시 이 매장 실적과 별도로 개별 건물의 임차 수요를 확인해야 합니다.",
          "memoTone": "mint",
          "channel": "commercial_trend",
          "topic": "commercial_trend",
          "sentiment": "bullish",
          "sources": [
            "경제·업계 보도"
          ],
          "url": "https://zdnet.co.kr/view/?no=20261211091420",
          "publishedAt": "2026-12-11T00:34:00+00:00",
          "publishedAtYmd": "2026-12-11",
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
        "DC-GEN2-02": "1990년대 준공 후 2020년대에 외관 리모델링을 마친 서교동 준주거 빌딩입니다. 임대 중인 층 월세는 2,100만원대, 2층은 공실로 신규 임대 여지와 관리비를 함께 검토해 보시기 바랍니다."
      },
      "clusterUsedFallback": false,
      "modelSlug": "gpt-6.1-terra",
      "latencyMs": 45382,
      "warnings": [
        "이슈 #1: 카드 글자 수 예산(제목 44자·해설 96자)을 넘어 완결된 문장으로 압축했습니다.",
        "이슈 #2: 카드 글자 수 예산(제목 44자·해설 96자)을 넘어 완결된 문장으로 압축했습니다.",
        "이슈 #3: 카드 글자 수 예산(제목 44자·해설 96자)을 넘어 완결된 문장으로 압축했습니다."
      ],
      "oracles": [
        {
          "id": "NL-OR-01",
          "label": "실수집 뉴스 + 실 LLM 클러스터링 직출 · 채널 비중복",
          "passed": true,
          "detail": "gpt-6.1-terra 실시간 생성 · 이슈 4건(3~5건 가변허용) (45382ms)",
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
      "issueDate": "2026-12-14",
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
          "id": "6b98ed2f-c80e-4186-89c0-7d51f549df3b",
          "title": "신사역에 120m 빌딩…풍납동엔 33층 아파트",
          "summary": "서울시는 지난 9일 제21차 도시·건축공동위원회에서 역세권 활성화사업 및 지구단위계획 결정·변경안 6건을 수정했습니다. 신사역에는 120m 빌딩, 풍납동에는 33층 아파트를 조성하고 약 1572억원의 현금 공공기여를 확보할 계획입니다.",
          "source": "매일일보",
          "url": "https://www.m-i.kr/news/articleView.html?idxno=2029733",
          "publishedAt": "2026-12-10T09:38:00+00:00",
          "channel": "real_estate",
          "fetchOrigin": "supabase_db",
          "clusterSources": [
            {
              "source": "매일일보",
              "url": "https://www.m-i.kr/news/articleView.html?idxno=2029733"
            }
          ]
        },
        {
          "id": "a7364dbb-543c-4664-a679-1cb8f4c4897c",
          "title": "[속보] 연준, 금리인상 재개…내년에도 2번 더",
          "summary": "미 연준은 기준금리를 4.0~4.25%로 0.25%포인트 만장일치 인상했습니다. 18명 중 17명은 내년 2~3번 추가 인상을 전망했고, 내년 근원 PCE 전망은 2.5%에서 2.7%로 상향됐습니다.",
          "source": "매일경제 경제",
          "url": "https://www.mk.co.kr/news/economy/12230463",
          "publishedAt": "2026-12-09T19:08:52+00:00",
          "channel": "economy_finance",
          "fetchOrigin": "supabase_db",
          "clusterSources": [
            {
              "source": "매일경제 경제",
              "url": "https://www.mk.co.kr/news/economy/12230463"
            }
          ]
        },
        {
          "id": "0b5862d2-a7da-40ba-af4a-4a0a5a40c60d",
          "title": "옛 감정원 땅에 38층 국제업무시설",
          "summary": "삼성동 옛 한국감정원 용지에 38층 글로벌 비즈니스 거점 조성",
          "source": "매일경제 부동산",
          "url": "https://www.mk.co.kr/news/realestate/12218404",
          "publishedAt": "2026-11-25T23:01:08.517832+00:00",
          "channel": "commercial_trend",
          "fetchOrigin": "supabase_db",
          "clusterSources": [
            {
              "source": "매일경제 부동산",
              "url": "https://www.mk.co.kr/news/realestate/12218404"
            }
          ]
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
          "id": "d79d23c5-9e06-4287-8360-1fd3385c5041",
          "title": "프랑스 대사관·여의도 퐁피두센터… 건축물을 미술품처럼 즐기는 시대",
          "summary": "건축물을 미술품처럼 즐기는 흐름 속, 아모레퍼시픽 용산 사옥·국립현대미술관 사례 부각",
          "source": "조선일보",
          "url": "https://n.news.naver.com/mnews/article/023/0004008681?sid=103",
          "publishedAt": "2026-11-20T04:48:38.504098+00:00",
          "channel": "culture_lifestyle",
          "fetchOrigin": "supabase_db",
          "clusterSources": [
            {
              "source": "네이버뉴스",
              "url": "https://n.news.naver.com/mnews/article/023/0004008681?sid=103"
            }
          ]
        },
        {
          "id": "a2b79989-f02a-4b14-93cd-9e932612ac7d",
          "title": "서서울미술관·고덕 풍경채 어바니티, 한국건축문화대상 대통령상",
          "summary": "서서울미술관, 공공분야 건축물 부문 대통령상 수상",
          "source": "네이버뉴스",
          "url": "https://www.ajunews.com/view/20261201101115330",
          "publishedAt": "2026-12-01T23:01:20.329885+00:00",
          "channel": "culture_lifestyle",
          "fetchOrigin": "supabase_db",
          "clusterSources": [
            {
              "source": "네이버뉴스",
              "url": "https://www.ajunews.com/view/20261201101115330"
            }
          ]
        },
        {
          "id": "1c1c9680-a168-4a6e-969d-4b355750f0a1",
          "title": "휴먼타운 2.0 특별건축구역(중구 신당동 432-173) 관련 서류",
          "summary": "중구 신당동 432-173 일대 약 5만1,448㎡가 휴먼타운 2.0 특별건축구역으로 지정됐습니다. 조경·건폐율·용적률 등이 조건부 완화되며, 지정 후 3년간 성과를 모니터링해 지속 여부를 결정합니다.",
          "source": "서울시 도시계획 공식",
          "url": "https://news.seoul.go.kr/citybuild/archives/544593",
          "publishedAt": "2026-12-10T02:13:09+00:00",
          "channel": "real_estate",
          "fetchOrigin": "supabase_db",
          "clusterSources": [
            {
              "source": "서울시 도시계획 공식",
              "url": "https://news.seoul.go.kr/citybuild/archives/544593"
            }
          ]
        },
        {
          "id": "033b959e-d9a1-456c-b670-7cae44ad4a15",
          "title": "휴먼타운 2.0 특별건축구역(망우동 127-37번지 일대) 관련 서류",
          "summary": "망우동 127-37번지 일대가 휴먼타운 2.0 특별건축구역으로 지정됐습니다. 조경·건폐율·용적률·공지 완화 특례가 적용되며, 3년 운영 후 평가를 거쳐 지속 여부를 결정합니다.",
          "source": "서울시 도시계획 공식",
          "url": "https://news.seoul.go.kr/citybuild/archives/544580",
          "publishedAt": "2026-12-10T01:47:06+00:00",
          "channel": "real_estate",
          "fetchOrigin": "supabase_db",
          "clusterSources": [
            {
              "source": "서울시 도시계획 공식",
              "url": "https://news.seoul.go.kr/citybuild/archives/544587"
            },
            {
              "source": "서울시 도시계획 공식",
              "url": "https://news.seoul.go.kr/citybuild/archives/544580"
            }
          ]
        }
      ],
      "monthlyCharts": [
        {
          "id": "ybd-molit_tx_price_trend",
          "regionKey": "ybd",
          "regionLabel": "영등포·여의도 권역",
          "chartType": "molit_tx_price_trend",
          "title": "영등포구(여의도 포함) 통건물 월별 실거래량 · 연면적 평당가 중앙값",
          "subtitle": "막대: 월 거래건수(건) · 하단: 연면적 평당가 중앙값(만원/평)",
          "authorityLabel": "국토교통부 실거래가 공개시스템 (영등포구(11560) 일반 통건물 · 5억 이상 · 해제·지분 제외 · 연면적 평당가 중앙값 · 3건 미만 미산출)",
          "asOf": "2026-10 마감 · 2026-11 신고 집계 중",
          "unit": "건",
          "secondaryUnit": "만원/평",
          "highlightMetric": {
            "label": "10월 마감 실거래 요약",
            "value": "6건 · 연면적 평당가 중앙값 2,528만 원",
            "deltaText": "전월(9월) 대비 -1건 · 11월(잠정) 4건",
            "tone": "neutral"
          },
          "series": [
            {
              "label": "6월",
              "primaryValue": 10,
              "secondaryValue": 5141,
              "displayPrimary": "10건",
              "displaySecondary": "5,141만"
            },
            {
              "label": "7월",
              "primaryValue": 12,
              "secondaryValue": 7200,
              "displayPrimary": "12건",
              "displaySecondary": "7,200만"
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
          "buyerImplication": "영등포구(여의도 포함) 일반 통건물(5억 이상) 실거래가 10월 마감 기준 6건 체결되었습니다. 표본이 적어 거래 건물의 입지·규모에 따라 월별 중앙값 변동이 클 수 있으며, 3건 미만 월은 중앙값을 표시하지 않습니다.",
          "isPlaceholder": false,
          "sourceMode": "public_db",
          "completenessStatus": "complete",
          "isProvisional": true
        },
        {
          "id": "ybd-bok_loan_rate_cap_spread",
          "regionKey": "ybd",
          "regionLabel": "금리 × 여의도권",
          "chartType": "bok_loan_rate_cap_spread",
          "title": "기업 신규 대출금리(전국)와 영등포·여의도 참고 수익률 비교",
          "subtitle": "한국은행 예금은행 기업대출금리(신규취급액, 전국 연 %) 공식 추이와 당사 권역 참고 수익률(총임대료 기준) 비교",
          "authorityLabel": "기업대출금리: 한국은행 ECOS 예금은행 신규취급액(26.10 잠정치) | 참고 수익률: 당사 권역 예시(총임대료 기준 · 공식 통계 아님)",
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
      "headline": "영등포구 통건물 월 6건, 매수 조건 선별",
      "briefingBody": "• 서울 사옥 후보지는 건축계획별 비교가 중요합니다.\n• 영등포구 통건물 연면적 평당가 중앙값은 2,528만 원입니다.\n• 매수자는 금융기관별 대출금리와 임차 안정성을 확인해야 합니다.",
      "unitIssues": [
        {
          "id": "6b98ed2f-c80e-4186-89c0-7d51f549df3b",
          "title": "서울시 결정·변경안 6건에 신사역 빌딩 계획 포함",
          "brief": "서울시의 결정·변경안 6건에 신사역 빌딩 계획이 포함됐습니다. 사옥 입지를 검토할 때는 이 건축 계획과 주변 업무 환경을 함께 확인할 필요가 있습니다.",
          "memoTone": "sky",
          "channel": "real_estate",
          "topic": "development",
          "sentiment": "bullish",
          "sources": [
            "매일일보"
          ],
          "url": "https://www.m-i.kr/news/articleView.html?idxno=2029733",
          "publishedAt": "2026-12-10T09:38:00+00:00",
          "publishedAtYmd": "2026-12-10",
          "articleCount": 1
        },
        {
          "id": "a7364dbb-543c-4664-a679-1cb8f4c4897c",
          "title": "미국 연준 금리 인상 재개, 내년 2차례 추가 전망",
          "brief": "미국 연준이 금리를 0.25%p 올리며 인상을 재개했습니다. 내년에도 2차례 추가 인상 전망이 나와 매수 자금의 대출 이자 변동을 살필 필요가 있습니다.",
          "memoTone": "amber",
          "channel": "economy_finance",
          "topic": "finance",
          "sentiment": "bearish",
          "sources": [
            "매일경제 경제"
          ],
          "url": "https://www.mk.co.kr/news/economy/12230463",
          "publishedAt": "2026-12-09T19:08:52+00:00",
          "publishedAtYmd": "2026-12-09",
          "articleCount": 1
        },
        {
          "id": "0b5862d2-a7da-40ba-af4a-4a0a5a40c60d",
          "title": "삼성동 옛 감정원 부지에 38층 국제업무시설 계획",
          "brief": "삼성동 옛 감정원 땅에 38층 국제업무시설이 들어설 계획입니다. 사옥 후보지를 검토할 때 이 시설 계획과 주변 건물의 입지 여건을 비교해 볼 수 있습니다.",
          "memoTone": "mint",
          "channel": "commercial_trend",
          "topic": "development",
          "sentiment": "bullish",
          "sources": [
            "매일경제 부동산"
          ],
          "url": "https://www.mk.co.kr/news/realestate/12218404",
          "publishedAt": "2026-11-25T23:01:08.517832+00:00",
          "publishedAtYmd": "2026-11-25",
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
        "DC-GEN2-07": "금융사·대기업 계열사가 지상층에 입주한 여의도권 프라임 오피스입니다. 제공 자료상 월 임대료는 1억원대, 지하층 임대 현황은 미확인이며 상세 자료는 비밀유지계약(CA) 후 제공합니다.",
        "DC-GEN2-06": "역세권 대로변 코너 빌딩으로 1층 금융기관과 상층부 법무·세무법인이 입주해 있습니다. 제공 자료상 월 임대료는 4,900만원대이며, 지하층 임대 현황과 계약 만기는 추가 확인이 필요합니다."
      },
      "clusterUsedFallback": false,
      "modelSlug": "gpt-6.1-terra",
      "latencyMs": 55662,
      "warnings": [],
      "oracles": [
        {
          "id": "NL-OR-01",
          "label": "실수집 뉴스 + 실 LLM 클러스터링 직출 · 채널 비중복",
          "passed": true,
          "detail": "gpt-6.1-terra 실시간 생성 · 이슈 3건(3~5건 가변허용) (55662ms)",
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
      "issueDate": "2026-12-14",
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
          "id": "d872c56a-b410-460e-b4a8-a1aa92358dde",
          "title": "'강남 불패' 꼬마빌딩, 13년 만에 꺾였다",
          "summary": "강북권 꼬마빌딩 가격지수는 438.6으로 6.6% 상승했다. 빌딩 가치는 매매가격뿐 아니라 임대료와 공실률 등 운용 수익에 좌우된다. 강남이라는 입지만으로 안정적인 임대수익과 시세 차익을 기대하기 어려워지고...",
          "source": "한국경제",
          "url": "https://www.hankyung.com/article/2026120623991",
          "publishedAt": "2026-12-06T08:39:00+00:00",
          "channel": "real_estate",
          "fetchOrigin": "supabase_db",
          "clusterSources": [
            {
              "source": "한국경제",
              "url": "https://www.hankyung.com/article/2026120623991"
            }
          ]
        },
        {
          "id": "afc32f75-9e48-4bd8-82b1-c3ff4760c2a3",
          "title": "[속보] 연준, 석달만에 다시 인상…고용보다 물가 우선",
          "summary": "미 연준이 인플레이션 확산 우려에 3개월 만에 기준금리를 0.25%포인트 인상했습니다. 기준금리는 4.0~4.25%로, 고용 약화와 증시 조정에도 만장일치로 결정됐습니다.",
          "source": "매일경제 경제",
          "url": "https://www.mk.co.kr/news/economy/12230461",
          "publishedAt": "2026-12-09T19:02:11+00:00",
          "channel": "economy_finance",
          "fetchOrigin": "supabase_db",
          "clusterSources": [
            {
              "source": "매일경제 경제",
              "url": "https://www.mk.co.kr/news/economy/12230461"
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
          "id": "f3b23f09-e624-4a94-995e-576f4f80a402",
          "title": "[김용석의 브랜드씬] 성수동 젠트리피케이션과 무신사·올리브영",
          "summary": "서울시 상권분석서비스에서 2025년 2분기 가로수길 공실률은 43.9%로 서울 주요 상권 중 가장 높았다. 높은 임대료를 버티지 못한 가게 점주들이 떠났다. 젠트리피케이션은 낙후됐던 동네가 개성 있는 가게와 문화로...",
          "source": "뉴스핌",
          "url": "https://www.newspim.com/news/view/20261211001061",
          "publishedAt": "2026-12-11T20:00:00+00:00",
          "channel": "commercial_trend",
          "fetchOrigin": "supabase_db",
          "clusterSources": [
            {
              "source": "뉴스핌",
              "url": "https://www.newspim.com/news/view/20261211001061"
            }
          ]
        },
        {
          "id": "63f6f630-ed02-4b75-b162-d2702077416a",
          "title": "강남대로 830평 개발부지 매물로…지상 20층 복합오피스 추진",
          "summary": "강남대로 830평 개발부지, 지상 20층 복합오피스 추진·지구단위계획 고시",
          "source": "매일경제 부동산",
          "url": "https://www.mk.co.kr/news/realestate/12220905",
          "publishedAt": "2026-11-29T23:01:14.308646+00:00",
          "channel": "real_estate",
          "fetchOrigin": "supabase_db",
          "clusterSources": [
            {
              "source": "매일경제 부동산",
              "url": "https://www.mk.co.kr/news/realestate/12220905"
            },
            {
              "source": "매일경제",
              "url": "https://www.mk.co.kr/article/12220905"
            }
          ]
        },
        {
          "id": "566b7e29-7618-4abf-9752-c3d4cc7ac6c4",
          "title": "강남대로 알짜용지 매물로 연면적 1.1만평 오피스 예정",
          "summary": "약 830평 강남대로 개발용지 매물, 연면적 1.1만평·지상 20층 복합업무시설 예정",
          "source": "매일경제 부동산",
          "url": "https://www.mk.co.kr/news/realestate/12221147",
          "publishedAt": "2026-11-29T23:01:14.308646+00:00",
          "channel": "real_estate",
          "fetchOrigin": "supabase_db",
          "clusterSources": [
            {
              "source": "매일경제 부동산",
              "url": "https://www.mk.co.kr/news/realestate/12221147"
            }
          ]
        },
        {
          "id": "0ec7ffae-110c-4109-86ae-a7328bf04f2e",
          "title": "서울 삼성동 옛 한국감정원 부지, 38층 국제업무 거점으로 재탄생",
          "summary": "건축심의 통과, 삼성동 옛 한국감정원 부지에 지하 7층~지상 38층 복합시설 조성",
          "source": "파이낸셜뉴스 부동산",
          "url": "https://www.fnnews.com/news/202611250741599092",
          "publishedAt": "2026-11-25T23:01:08.517832+00:00",
          "channel": "real_estate",
          "fetchOrigin": "supabase_db",
          "clusterSources": [
            {
              "source": "파이낸셜뉴스 부동산",
              "url": "https://www.fnnews.com/news/202611250741599092"
            }
          ]
        },
        {
          "id": "3ea9e5c5-b7c9-497b-aaa2-3d9ce32121c0",
          "title": "\"명동 한 평 월세 294만원\"…세계 9위 '금싸라기 상권'",
          "summary": "명동 1평 월세 294만원, 세계 9위 금싸라기 상권",
          "source": "네이버뉴스",
          "url": "https://www.asiatime.co.kr/article/20261118500348",
          "publishedAt": "2026-11-20T04:48:38.504098+00:00",
          "channel": "commercial_trend",
          "fetchOrigin": "supabase_db",
          "clusterSources": [
            {
              "source": "네이버뉴스",
              "url": "https://www.asiatime.co.kr/article/20261118500348"
            }
          ]
        }
      ],
      "monthlyCharts": [
        {
          "id": "seongsu-molit_tx_price_trend",
          "regionKey": "seongsu",
          "regionLabel": "성수·성동 권역",
          "chartType": "molit_tx_price_trend",
          "title": "성동구 전체(성수동 포함) 통건물 월별 실거래량 · 연면적 평당가 중앙값",
          "subtitle": "막대: 월 거래건수(건) · 하단: 연면적 평당가 중앙값(만원/평)",
          "authorityLabel": "국토교통부 실거래가 공개시스템 (성동구(11200) 일반 통건물 · 5억 이상 · 해제·지분 제외 · 연면적 평당가 중앙값 · 3건 미만 미산출)",
          "asOf": "2026-10 마감 · 2026-11 신고 집계 중",
          "unit": "건",
          "secondaryUnit": "만원/평",
          "highlightMetric": {
            "label": "10월 마감 실거래 요약",
            "value": "1건 · 평당가 표본 부족(3건 미만)",
            "deltaText": "6월~9월 월평균 11.8건 대비 저점(-7건) · 11월(잠정) 5건",
            "tone": "neutral"
          },
          "series": [
            {
              "label": "6월",
              "primaryValue": 14,
              "secondaryValue": 6525,
              "displayPrimary": "14건",
              "displaySecondary": "6,525만"
            },
            {
              "label": "7월",
              "primaryValue": 12,
              "secondaryValue": 8671,
              "displayPrimary": "12건",
              "displaySecondary": "8,671만"
            },
            {
              "label": "8월",
              "primaryValue": 13,
              "secondaryValue": 4906,
              "displayPrimary": "13건",
              "displaySecondary": "4,906만"
            },
            {
              "label": "9월",
              "primaryValue": 8,
              "secondaryValue": 6263,
              "displayPrimary": "8건",
              "displaySecondary": "6,263만"
            },
            {
              "label": "10월",
              "primaryValue": 1,
              "displayPrimary": "1건",
              "displaySecondary": "표본 부족"
            },
            {
              "label": "11월(잠정)",
              "primaryValue": 5,
              "secondaryValue": 5044,
              "displayPrimary": "5건",
              "displaySecondary": "5,044만"
            }
          ],
          "buyerImplication": "성동구 전체(성수동 포함) 일반 통건물(5억 이상) 실거래가 10월 마감 기준 1건 체결되었습니다. 표본이 적어 거래 건물의 입지·규모에 따라 월별 중앙값 변동이 클 수 있으며, 3건 미만 월은 중앙값을 표시하지 않습니다.",
          "isPlaceholder": false,
          "sourceMode": "public_db",
          "completenessStatus": "complete",
          "isProvisional": true
        },
        {
          "id": "seongsu-bok_loan_rate_cap_spread",
          "regionKey": "seongsu",
          "regionLabel": "금리 × 성수권",
          "chartType": "bok_loan_rate_cap_spread",
          "title": "기업 신규 대출금리(전국)와 성수·성동 참고 수익률 비교",
          "subtitle": "한국은행 예금은행 기업대출금리(신규취급액, 전국 연 %) 공식 추이와 당사 권역 참고 수익률(총임대료 기준) 비교",
          "authorityLabel": "기업대출금리: 한국은행 ECOS 예금은행 신규취급액(26.10 잠정치) | 참고 수익률: 당사 권역 예시(총임대료 기준 · 공식 통계 아님)",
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
      "headline": "성동구 통건물 월 거래 1건, 평당가 공백",
      "briefingBody": "• 강남 꼬마빌딩은 13년 만에 약세로 돌아섰습니다.\n• 한은 집계 전국 기업 신규 대출금리는 연 4.55%입니다.\n• 보유 건물의 임대수입과 대출 이자를 함께 점검해야 합니다.",
      "unitIssues": [
        {
          "id": "d872c56a-b410-460e-b4a8-a1aa92358dde",
          "title": "강남 꼬마빌딩 시장 13년 만에 약세",
          "brief": "강남 꼬마빌딩 시장이 13년 만에 꺾였습니다. 매각을 계획한 건물주는 가격 약세와 함께 보유 건물의 임대수입과 대출 이자 부담을 따져야 합니다.",
          "memoTone": "sky",
          "channel": "real_estate",
          "topic": "market_trend",
          "sentiment": "bearish",
          "sources": [
            "한국경제"
          ],
          "url": "https://www.hankyung.com/article/2026120623991",
          "publishedAt": "2026-12-06T08:39:00+00:00",
          "publishedAtYmd": "2026-12-06",
          "articleCount": 1
        },
        {
          "id": "afc32f75-9e48-4bd8-82b1-c3ff4760c2a3",
          "title": "미국 연준 기준금리 연 4.25%로 인상",
          "brief": "미국 연준이 물가 우려에 3개월 만에 기준금리를 0.25%p 인상해 연 4.25%로 정했습니다. 건물주는 기존 변동금리 대출의 이자 부담을 점검해야 합니다.",
          "memoTone": "amber",
          "channel": "economy_finance",
          "topic": "finance",
          "sentiment": "bearish",
          "sources": [
            "매일경제 경제"
          ],
          "url": "https://www.mk.co.kr/news/economy/12230461",
          "publishedAt": "2026-12-09T19:02:11+00:00",
          "publishedAtYmd": "2026-12-09",
          "articleCount": 1
        },
        {
          "id": "0c77e8d1-cbe8-4299-96e9-33d023947caf",
          "title": "실거주 중심 세제개편에 세수 순증 전망",
          "brief": "세제개편으로 내년부터 5년간 세수는 11조7,427억 원 순증할 전망입니다. 종부세 세수가 10.5조 원 늘고 소득·법인세 합계는 6조 원 줄어 보유세 부담을 따져야 합니다.",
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
          "id": "f3b23f09-e624-4a94-995e-576f4f80a402",
          "title": "성수동 젠트리피케이션과 대형 브랜드",
          "brief": "성수동 젠트리피케이션과 무신사·올리브영을 함께 다룬 칼럼이 나왔습니다. 상가 건물주는 임대료 부담에 따른 기존 세입자의 계약 유지 여건을 살펴야 합니다.",
          "memoTone": "mint",
          "channel": "commercial_trend",
          "topic": "commercial_trend",
          "sentiment": "bearish",
          "sources": [
            "뉴스핌"
          ],
          "url": "https://www.newspim.com/news/view/20261211001061",
          "publishedAt": "2026-12-11T20:00:00+00:00",
          "publishedAtYmd": "2026-12-11",
          "articleCount": 1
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
        "DC-GEN2-04": "서울숲권 코너 신축부지로 기존 건물 명도 협의가 끝났습니다. 보유 건물의 신축 사업성 비교 사례이며, 용적률 등 개발 조건은 인허가 전 확인이 필요합니다.",
        "DC-GEN2-01": "1층 리테일·상층 학원·의원이 지상 전 층을 채운 대치동 임대 빌딩입니다. 월 임대료 3,400만원대로 보유 건물 임차 구성과 임대료 비교 사례입니다."
      },
      "clusterUsedFallback": false,
      "modelSlug": "gpt-6.1-terra",
      "latencyMs": 56449,
      "warnings": [
        "이슈 #3: 카드 글자 수 예산(제목 44자·해설 96자)을 넘어 완결된 문장으로 압축했습니다."
      ],
      "oracles": [
        {
          "id": "NL-OR-01",
          "label": "실수집 뉴스 + 실 LLM 클러스터링 직출 · 채널 비중복",
          "passed": true,
          "detail": "gpt-6.1-terra 실시간 생성 · 이슈 4건(3~5건 가변허용) (56449ms)",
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
