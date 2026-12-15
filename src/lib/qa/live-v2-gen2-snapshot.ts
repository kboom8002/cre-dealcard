/**
 * @file src/lib/qa/live-v2-gen2-snapshot.ts
 * @description Live Pipeline v2 Cold Holdout(미지 14종) 정식 스냅샷 SSOT (자동 생성 — 수동 편집 금지).
 */
import type { Live14CaseShowcaseDataset } from "./live-14case-showcase-types";

export const LIVE_V2_GEN2_SHOWCASE_DATASET: Live14CaseShowcaseDataset = {
  "generatedAt": "2026-12-15T13:32:37.351Z",
  "generatorCommand": "npx tsx scripts/qa/generate-live-v2-holdout-showcase.ts",
  "modelSlug": "gpt-6.1-terra",
  "liveNewsFetchedCount": 103,
  "naverApiCount": 2,
  "rssCount": 6,
  "dbPoolCount": 95,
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
      "issueDate": "2026-12-15",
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
          "id": "pub-rone-office-gbd-2026 Q3",
          "title": "테헤란로 오피스 공실 3.90% 대비 논현·도산 9.28%, 강남 내 약 2.4배 격차",
          "summary": "한국부동산원 R-ONE 2026년 3분기 오피스 공실률 기준 서울 평균은 5.38%이며, 강남권에서는 테헤란로가 3.90%로 견고한 반면 논현·도산대로는 9.28%로 약 2.4배(5.38%p 차이) 높았습니다. 강남권 빌딩도 대로·업무지구 인접 여부에 따라 공실 위험이 크게 달라집니다.",
          "source": "공공데이터 분석 · 한국부동산원 R-ONE",
          "publishedAt": "2026-12-15T09:00:00+09:00",
          "channel": "real_estate",
          "fetchOrigin": "supabase_db"
        },
        {
          "id": "38e2168b-9cc9-4403-b3ca-b8418ca33eb8",
          "title": "기준금리 올랐는데…꼬마빌딩 월세 올려 이자 낼수 있을까",
          "summary": "한국은행이 지난 11월 26일 기준금리를 연 3.25%로 올렸다. 7월과 8월에 이어 올해 세 번째 인상으로, 넉 달여 만에 0.75%포인트가 올랐다. 대출을 끼고 상가나 꼬마빌딩을 가진 사람은 건물값이 얼마나 떨어질지부터...",
          "source": "경제·업계 보도",
          "url": "https://www.junggi.co.kr/news/articleView.html?idxno=38874",
          "publishedAt": "2026-12-14T03:14:00+00:00",
          "channel": "economy_finance",
          "fetchOrigin": "supabase_db",
          "clusterSources": [
            {
              "source": "경제·업계 보도",
              "url": "https://www.junggi.co.kr/news/articleView.html?idxno=38874"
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
          "publishedAt": "2026-12-15T09:00:00+09:00",
          "channel": "economy_finance",
          "fetchOrigin": "supabase_db"
        },
        {
          "id": "pub-bok-bond-spread-2026-11",
          "title": "국고채 3년물 연 3.68%·회사채(AA-) 연 4.36%, 고정금리 조달 부담",
          "summary": "한국은행 ECOS 공식 시장금리 기준 2026년 11월 국고채 3년물은 연 3.68%(전월 대비 -0.18%p), 국고채 10년물은 연 3.90%, 회사채(AA- 3년)는 연 4.36%, CD(91일)는 연 3.37%로 집계됐습니다. 채권금리 흐름은 상업용 빌딩 고정·혼합형 담보대출 가산금리와 차환 조건에 직접 반영됩니다.",
          "source": "공공데이터 분석 · 한국은행 ECOS",
          "publishedAt": "2026-12-15T09:00:00+09:00",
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
      "headline": "테헤란로 공실 3.90%, 논현·도산과 격차",
      "briefingBody": "• 한국부동산원에 따르면 2026년 3분기 서울 오피스 평균 공실률은 5.38%입니다.\n• 한국은행은 11월 26일 기준금리를 인상해 연 3.25%로 조정했습니다.\n• OECD 통계상 한국은 총조세 대비 부동산 보유세 비중 3.5%로 38개국 중 12위입니다.",
      "unitIssues": [
        {
          "id": "pub-rone-office-gbd-2026 Q3",
          "title": "강남권 오피스 공실, 테헤란로와 논현·도산 격차",
          "brief": "한국부동산원 R-ONE 2026년 3분기 오피스 공실률은 테헤란로 3.90%, 논현·도산대로 9.28%입니다. 대표님께서는 관심 건물의 임차인별 계약 만기와 임대료, 공실 이력을 확인해 두시면 권역별 실사가 수월해집니다.",
          "memoTone": "sky",
          "channel": "real_estate",
          "topic": "rental",
          "sentiment": "neutral",
          "sources": [
            "공공데이터 분석 · 한국부동산원 R-ONE"
          ],
          "publishedAt": "2026-12-15T09:00:00+09:00",
          "publishedAtYmd": "2026-12-15",
          "articleCount": 2,
          "eventClusterId": "evt_10cecfd225b11b"
        },
        {
          "id": "38e2168b-9cc9-4403-b3ca-b8418ca33eb8",
          "title": "기준금리 11월 인상과 7월 이후 누적 상승",
          "brief": "한국은행은 11월 26일 기준금리를 0.25%p 올렸으며, 7월 이후 세 차례 합계 0.75%p 인상했습니다. 은행 두 곳 이상 대출 견적에서 담보 비중·고정·변동 금리와 잔금 전 금리 확정 시점을 살펴보시면 좋겠습니다.",
          "memoTone": "amber",
          "channel": "economy_finance",
          "topic": "finance",
          "sentiment": "bearish",
          "sources": [
            "경제·업계 보도"
          ],
          "mustCarry": true,
          "url": "https://www.junggi.co.kr/news/articleView.html?idxno=38874",
          "publishedAt": "2026-12-14T03:14:00+00:00",
          "publishedAtYmd": "2026-12-14",
          "articleCount": 1,
          "eventClusterId": "evt_7c4e43037bc2ab"
        },
        {
          "id": "4218a4b5-e65f-43df-95a5-a2637a314dc2",
          "title": "상속·증여세 비중, 총조세 대비 1위",
          "brief": "OECD가 12월 14일 발표한 통계에서 한국의 총조세 대비 상속·증여세 비중은 2.4%로 38개국 중 1위였습니다. 계약 전 개인·법인 취득 명의와 건물 가액 평가 기준을 세무사와 상의해 보시길 권합니다.",
          "memoTone": "peach",
          "channel": "tax_wealth",
          "topic": "tax",
          "sentiment": "bearish",
          "sources": [
            "문화일보",
            "경제·업계 보도",
            "헤럴드경제"
          ],
          "url": "https://www.munhwa.com/article/11638620?ref=naver",
          "publishedAt": "2026-12-14T08:19:00+00:00",
          "publishedAtYmd": "2026-12-14",
          "articleCount": 15,
          "eventClusterId": "evt_102b078d442a9c"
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
        "DC-GEN2-01": "대치동 학원가 역세권 코너 빌딩으로, 1층 리테일과 상층 학원·의원이 지상 전 층을 채우고 있습니다. 월 임대료는 3,400만 원대이고 자주식 주차 6대를 갖췄습니다.",
        "DC-GEN2-03": "반포동 대로변 사옥형 빌딩으로, 4~7층은 잔금일에 명도받는 조건입니다. 1~3층 병의원·약국 월 임대료가 2,400만 원대라 사옥 사용과 임대수익을 함께 누릴 수 있습니다."
      },
      "clusterUsedFallback": false,
      "modelSlug": "gpt-6.1-terra",
      "latencyMs": 118910,
      "warnings": [],
      "oracles": [
        {
          "id": "NL-OR-01",
          "label": "실수집 뉴스 + 실 LLM 클러스터링 직출 · 채널 비중복",
          "passed": true,
          "detail": "gpt-6.1-terra 실시간 생성 · 이슈 3건(2~3건 가변허용) (118910ms)",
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
      "issueDate": "2026-12-15",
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
          "publishedAt": "2026-12-15T09:00:00+09:00",
          "channel": "commercial_trend",
          "fetchOrigin": "supabase_db"
        },
        {
          "id": "38e2168b-9cc9-4403-b3ca-b8418ca33eb8",
          "title": "기준금리 올랐는데…꼬마빌딩 월세 올려 이자 낼수 있을까",
          "summary": "한국은행이 지난 11월 26일 기준금리를 연 3.25%로 올렸다. 7월과 8월에 이어 올해 세 번째 인상으로, 넉 달여 만에 0.75%포인트가 올랐다. 대출을 끼고 상가나 꼬마빌딩을 가진 사람은 건물값이 얼마나 떨어질지부터...",
          "source": "경제·업계 보도",
          "url": "https://www.junggi.co.kr/news/articleView.html?idxno=38874",
          "publishedAt": "2026-12-14T03:14:00+00:00",
          "channel": "economy_finance",
          "fetchOrigin": "supabase_db",
          "clusterSources": [
            {
              "source": "경제·업계 보도",
              "url": "https://www.junggi.co.kr/news/articleView.html?idxno=38874"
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
            }
          ]
        },
        {
          "id": "pub-rone-retail-mapo-2026 Q3",
          "title": "마포권 중대형 상가 공실 격차, 망원 1.25%·연남 5.61% 대비 신촌 12.33%",
          "summary": "한국부동산원 R-ONE 2026년 3분기 중대형 상가 공실률 기준 망원역(1.25%)·동교·연남(5.61%)·홍대·합정(8.39%)은 서울 평균(9.90%)보다 낮았으나, 인접 신촌·이대는 12.33%로 높아 같은 마포·서북권에서도 골목별 공실 격차가 큽니다.",
          "source": "공공데이터 분석 · 한국부동산원 R-ONE",
          "publishedAt": "2026-12-15T09:00:00+09:00",
          "channel": "commercial_trend",
          "fetchOrigin": "supabase_db"
        },
        {
          "id": "pub-rone-retail-ys-sp-2026 Q3",
          "title": "잠실·송파 상가 공실 16.05%, 강동 천호 9.49%와 격차",
          "summary": "한국부동산원 R-ONE 2026년 3분기 중대형 상가 공실률은 잠실·송파 16.05%로 서울 평균(9.90%)을 웃돌았습니다. 강동 천호는 9.49%로 서울 평균과 비슷한 수준을 유지했습니다.",
          "source": "공공데이터 분석 · 한국부동산원 R-ONE",
          "publishedAt": "2026-12-15T09:00:00+09:00",
          "channel": "commercial_trend",
          "fetchOrigin": "supabase_db"
        },
        {
          "id": "pub-bok-curve-202610",
          "title": "기업 신규 대출금리(잠정) 연 4.55% · 국고채 3년물 연 3.68%",
          "summary": "한국은행 ECOS 공식 통계 기준 2026년 10월 예금은행 신규 기업대출금리(잠정)는 연 4.55%(전월 대비 +0.06%p)를 기록했습니다. 2026년 11월 국고채 3년물은 연 3.68%, 회사채(AA- 3년)는 연 4.36%, 이후 인상된 한은 기준금리는 연 3.25%로 상업용 빌딩 담보대출 조달 비용 부담이 이어지고 있습니다.",
          "source": "공공데이터 분석 · 한국은행 ECOS",
          "publishedAt": "2026-12-15T09:00:00+09:00",
          "channel": "economy_finance",
          "fetchOrigin": "supabase_db"
        }
      ],
      "monthlyCharts": [],
      "headline": "성수 공실 4.37%, 홍대·합정 8.39%",
      "briefingBody": "• 한국부동산원 조사에서 2026년 3분기 서울 중대형 상가 평균 공실률은 9.90%였습니다.\n• 한국은행은 11월 26일 기준금리를 0.25%p 인상해 연 3.25%로 정했습니다.\n• 부동산플래닛 집계에서 10월 브이플렉스는 서울 오피스빌딩 거래액의 48%를 차지했습니다.",
      "unitIssues": [
        {
          "id": "pub-rone-retail-seongsu-contrast-2026 Q3",
          "title": "성수·홍대·합정 중대형 상가 공실 격차",
          "brief": "한국부동산원의 2026년 3분기 중대형 상가 공실률은 성수 4.37%, 홍대·합정 8.39%였습니다. 보유 건물 임차인의 계약 만기와 재계약 의사를 미리 확인해 유지 전략을 준비하실 때입니다.",
          "memoTone": "mint",
          "channel": "commercial_trend",
          "topic": "commercial_trend",
          "sentiment": "bearish",
          "sources": [
            "공공데이터 분석 · 한국부동산원 R-ONE"
          ],
          "publishedAt": "2026-12-15T09:00:00+09:00",
          "publishedAtYmd": "2026-12-15",
          "articleCount": 2,
          "eventClusterId": "evt_5b84dabe7db1fb"
        },
        {
          "id": "38e2168b-9cc9-4403-b3ca-b8418ca33eb8",
          "title": "기준금리 7월 이후 세 차례 누적 인상",
          "brief": "한국은행은 7월 이후 넉 달여 동안 기준금리를 세 차례에 걸쳐 합계 0.75%p 인상했습니다. 담보대출 만기일·금리 유형·중도상환 조건을 정리하고, 만기가 가까우면 차환 조건부터 받아 두셔야 합니다.",
          "memoTone": "amber",
          "channel": "economy_finance",
          "topic": "finance",
          "sentiment": "bearish",
          "sources": [
            "경제·업계 보도"
          ],
          "mustCarry": true,
          "url": "https://www.junggi.co.kr/news/articleView.html?idxno=38874",
          "publishedAt": "2026-12-14T03:14:00+00:00",
          "publishedAtYmd": "2026-12-14",
          "articleCount": 1,
          "eventClusterId": "evt_7c4e43037bc2ab"
        },
        {
          "id": "c5d5f83f-67b4-4378-8aa8-8e9177f58fae",
          "title": "서울 오피스빌딩 거래액, 10월 전월의 약 12배",
          "brief": "부동산플래닛 집계에서 10월 서울 오피스빌딩 거래액은 전월의 약 12배인 8,815억 원으로 집계됐습니다. 총액 통계보다 보유 빌딩과 규모·입지가 비슷한 개별 실거래 사례로 시세를 가늠하는 편이 안전합니다.",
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
          "articleCount": 1,
          "eventClusterId": "evt_ef11a0f41ca606"
        }
      ],
      "selectedDeals": [],
      "dealComments": {},
      "clusterUsedFallback": false,
      "modelSlug": "gpt-6.1-terra",
      "latencyMs": 91928,
      "warnings": [],
      "oracles": [
        {
          "id": "NL-OR-01",
          "label": "실수집 뉴스 + 실 LLM 클러스터링 직출 · 채널 비중복",
          "passed": true,
          "detail": "gpt-6.1-terra 실시간 생성 · 이슈 3건(2~3건 가변허용) (91928ms)",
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
      "issueDate": "2026-12-15",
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
          "publishedAt": "2026-12-15T09:00:00+09:00",
          "channel": "real_estate",
          "fetchOrigin": "supabase_db"
        },
        {
          "id": "38e2168b-9cc9-4403-b3ca-b8418ca33eb8",
          "title": "기준금리 올랐는데…꼬마빌딩 월세 올려 이자 낼수 있을까",
          "summary": "한국은행이 지난 11월 26일 기준금리를 연 3.25%로 올렸다. 7월과 8월에 이어 올해 세 번째 인상으로, 넉 달여 만에 0.75%포인트가 올랐다. 대출을 끼고 상가나 꼬마빌딩을 가진 사람은 건물값이 얼마나 떨어질지부터...",
          "source": "경제·업계 보도",
          "url": "https://www.junggi.co.kr/news/articleView.html?idxno=38874",
          "publishedAt": "2026-12-14T03:14:00+00:00",
          "channel": "economy_finance",
          "fetchOrigin": "supabase_db",
          "clusterSources": [
            {
              "source": "경제·업계 보도",
              "url": "https://www.junggi.co.kr/news/articleView.html?idxno=38874"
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
          "id": "pub-rone-retail-ys-sp-2026 Q3",
          "title": "잠실·송파 상가 공실 16.05%·용산 14.15%, 서울 평균 상회",
          "summary": "한국부동산원 R-ONE 2026년 3분기 중대형 상가 공실률은 잠실·송파 16.05%, 용산역 14.15%, 이태원 14.60%로 서울 평균(9.90%)을 웃돌았습니다. 강동 천호는 9.49%로 서울 평균과 비슷한 수준을 유지했습니다.",
          "source": "공공데이터 분석 · 한국부동산원 R-ONE",
          "publishedAt": "2026-12-15T09:00:00+09:00",
          "channel": "commercial_trend",
          "fetchOrigin": "supabase_db"
        },
        {
          "id": "pub-bok-curve-202610",
          "title": "기업 신규 대출금리(잠정) 연 4.55% · 국고채 3년물 연 3.68%",
          "summary": "한국은행 ECOS 공식 통계 기준 2026년 10월 예금은행 신규 기업대출금리(잠정)는 연 4.55%(전월 대비 +0.06%p)를 기록했습니다. 2026년 11월 국고채 3년물은 연 3.68%, 회사채(AA- 3년)는 연 4.36%, 이후 인상된 한은 기준금리는 연 3.25%로 상업용 빌딩 담보대출 조달 비용 부담이 이어지고 있습니다.",
          "source": "공공데이터 분석 · 한국은행 ECOS",
          "publishedAt": "2026-12-15T09:00:00+09:00",
          "channel": "economy_finance",
          "fetchOrigin": "supabase_db"
        },
        {
          "id": "pub-bok-bond-spread-2026-11",
          "title": "국고채 3년물 연 3.68%·회사채(AA-) 연 4.36%, 고정금리 조달 부담",
          "summary": "한국은행 ECOS 공식 시장금리 기준 2026년 11월 국고채 3년물은 연 3.68%(전월 대비 -0.18%p), 국고채 10년물은 연 3.90%, 회사채(AA- 3년)는 연 4.36%, CD(91일)는 연 3.37%로 집계됐습니다. 채권금리 흐름은 상업용 빌딩 고정·혼합형 담보대출 가산금리와 차환 조건에 직접 반영됩니다.",
          "source": "공공데이터 분석 · 한국은행 ECOS",
          "publishedAt": "2026-12-15T09:00:00+09:00",
          "channel": "economy_finance",
          "fetchOrigin": "supabase_db"
        },
        {
          "id": "00bf7867-c3c4-4836-b1e1-d91323afc25a",
          "title": "CBRE 코리아, 서울 7대 상권 매출 분석",
          "summary": "도심(CBD)·여의도(YBD)·강남(GBD) 등 3대 업무권역 오피스 저층부는 외부 고객을 유인하는 광역 리테일 거점으로 진화하고 있다. 광화문·을지로 일대의 오후 6시 이후 매출 비중은 약 41%로 점심시간대(약 34%)를...",
          "source": "경제·업계 보도",
          "url": "http://www.apparelnews.co.kr/news/news_view/?idx=229645",
          "publishedAt": "2026-12-15T00:52:00+00:00",
          "channel": "real_estate",
          "fetchOrigin": "supabase_db",
          "clusterSources": [
            {
              "source": "경제·업계 보도",
              "url": "http://www.apparelnews.co.kr/news/news_view/?idx=229645"
            }
          ]
        },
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
              "source": "파이낸셜뉴스 부동산",
              "url": "https://www.fnnews.com/news/202612131846533049"
            },
            {
              "source": "아시아경제 부동산",
              "url": "https://view.asiae.co.kr/article/2026121215485263813"
            }
          ]
        },
        {
          "id": "dd4ebf2d-7b48-4939-8132-901a5f6c30b7",
          "title": "강남은 피부과, 한남은 옷가게, 북촌은 카페…서울 핫플 7곳 매출 뜯어보니",
          "summary": "서울 강남대로에는 자라와 룰루레몬 등 해외 유명 패션 매장이 줄지어 있지만, 정작 이 일대 매출의 60%는 피부과·성형외과 등 의료·미용 업종에서 나오는 것으로 나타났다. 한남동에선 옷과 생활용품 등을 파는 소매업이, 북촌과 서촌에선 음식점과 카페가 전체 매출의 절반 이상을 차지했다. 15일 글로벌 상업용 부동산 서비스 기업 CBRE 코리아가 발간한 '리테일 인사이트 노트 서울' 보고서에 따르면 지난해 10월부터 올해 9월까지 1년간 강남대로 상권의 추정 매출은 4조6171억원이었다. 조사 대상인 강남대로, 성수, 도산, 한남,",
          "source": "아시아경제 부동산",
          "url": "https://view.asiae.co.kr/article/2026121516172736620",
          "publishedAt": "2026-12-15T07:17:27+00:00",
          "channel": "real_estate",
          "fetchOrigin": "supabase_db",
          "clusterSources": [
            {
              "source": "아시아경제 부동산",
              "url": "https://view.asiae.co.kr/article/2026121516172736620"
            }
          ]
        }
      ],
      "monthlyCharts": [],
      "headline": "여의도 오피스 공실 1.19%, 변수는 금리",
      "briefingBody": "• 한국부동산원 조사에서 3분기 서울 오피스 평균 공실률은 5.38%였습니다.\n• 한국은행은 7월 이후 기준금리를 세 차례 합계 0.75%p 인상했습니다.\n• OECD 발표에서 총조세 대비 상속·증여세 비중의 OECD 평균은 0.4%였습니다.",
      "unitIssues": [
        {
          "id": "pub-rone-office-ybd-2026 Q3",
          "title": "여의도 오피스 공실률 서울 최저 기록",
          "brief": "한국부동산원 조사에서 2026년 3분기 여의도 오피스 공실률은 1.19%로 서울 최저였습니다. 관심 건물의 임차인별 계약 만기와 임대료, 공실 이력을 같은 권역 내 격차를 고려해 직접 확인하실 때입니다.",
          "memoTone": "sky",
          "channel": "real_estate",
          "topic": "rental",
          "sentiment": "neutral",
          "sources": [
            "공공데이터 분석 · 한국부동산원 R-ONE"
          ],
          "publishedAt": "2026-12-15T09:00:00+09:00",
          "publishedAtYmd": "2026-12-15",
          "articleCount": 2,
          "eventClusterId": "evt_ce15300619b2d3"
        },
        {
          "id": "38e2168b-9cc9-4403-b3ca-b8418ca33eb8",
          "title": "기준금리 11월 인상과 인수 금융 부담",
          "brief": "한국은행은 11월 26일 기준금리를 0.25%p 인상해 연 3.25%로 정했습니다. 대표님은 은행 두 곳의 견적에서 담보 비중과 고정·변동 금리, 잔금 전 금리 확정 시점을 살피는 일이 먼저입니다.",
          "memoTone": "amber",
          "channel": "economy_finance",
          "topic": "finance",
          "sentiment": "bearish",
          "sources": [
            "경제·업계 보도"
          ],
          "mustCarry": true,
          "url": "https://www.junggi.co.kr/news/articleView.html?idxno=38874",
          "publishedAt": "2026-12-14T03:14:00+00:00",
          "publishedAtYmd": "2026-12-14",
          "articleCount": 1,
          "eventClusterId": "evt_7c4e43037bc2ab"
        },
        {
          "id": "4218a4b5-e65f-43df-95a5-a2637a314dc2",
          "title": "상속·증여세 비중, 한국이 38개국 중 1위",
          "brief": "OECD가 12월 14일 발표한 한국의 총조세 대비 상속·증여세 비중은 2.4%로 38개국 중 1위였습니다. 장기 보유·승계 계획이 있다면 취득 명의와 건물 가액 평가 기준을 계약 전 세무사와 상의하시면 좋겠습니다.",
          "memoTone": "peach",
          "channel": "tax_wealth",
          "topic": "tax",
          "sentiment": "bearish",
          "sources": [
            "문화일보",
            "경제·업계 보도",
            "헤럴드경제"
          ],
          "url": "https://www.munhwa.com/article/11638620?ref=naver",
          "publishedAt": "2026-12-14T08:19:00+00:00",
          "publishedAtYmd": "2026-12-14",
          "articleCount": 15,
          "eventClusterId": "evt_102b078d442a9c"
        },
        {
          "id": "pub-rone-retail-ys-sp-2026 Q3",
          "title": "잠실·송파 중대형 상가 공실률 서울 평균 상회",
          "brief": "한국부동산원 조사에서 2026년 3분기 잠실·송파 중대형 상가 공실률은 16.05%로 서울 평균을 웃돌았습니다. 관심 건물의 통계 권역 포함 여부와 1층 공실 기간·입점 업종을 확인하는 편이 안전합니다.",
          "memoTone": "mint",
          "channel": "commercial_trend",
          "topic": "commercial_trend",
          "sentiment": "bearish",
          "sources": [
            "공공데이터 분석 · 한국부동산원 R-ONE"
          ],
          "publishedAt": "2026-12-15T09:00:00+09:00",
          "publishedAtYmd": "2026-12-15",
          "articleCount": 2,
          "eventClusterId": "evt_17c72880ce29a8"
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
      "modelSlug": "gpt-6.1-terra",
      "latencyMs": 122577,
      "warnings": [],
      "oracles": [
        {
          "id": "NL-OR-01",
          "label": "실수집 뉴스 + 실 LLM 클러스터링 직출 · 채널 비중복",
          "passed": true,
          "detail": "gpt-6.1-terra 실시간 생성 · 이슈 4건(3~5건 가변허용) (122577ms)",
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
      "issueDate": "2026-12-15",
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
          "id": "pub-rone-retail-seongsu-contrast-2026 Q3",
          "title": "성수 중대형 상가 공실 4.37% 대비 홍대·합정 8.39%, 상권 격차 뚜렷",
          "summary": "한국부동산원 R-ONE 2026년 3분기 중대형 상가 공실률은 성수(뚝섬) 4.37%, 마포 망원역 1.25%로 낮았으나 홍대·합정은 8.39%, 인접 신촌·이대는 12.33%로 서울 평균(9.90%)과 큰 차이를 보여 골목·권역별 공실 양극화가 뚜렷합니다.",
          "source": "공공데이터 분석 · 한국부동산원 R-ONE",
          "publishedAt": "2026-12-15T09:00:00+09:00",
          "channel": "commercial_trend",
          "fetchOrigin": "supabase_db"
        },
        {
          "id": "38e2168b-9cc9-4403-b3ca-b8418ca33eb8",
          "title": "기준금리 올랐는데…꼬마빌딩 월세 올려 이자 낼수 있을까",
          "summary": "한국은행이 지난 11월 26일 기준금리를 연 3.25%로 올렸다. 7월과 8월에 이어 올해 세 번째 인상으로, 넉 달여 만에 0.75%포인트가 올랐다. 대출을 끼고 상가나 꼬마빌딩을 가진 사람은 건물값이 얼마나 떨어질지부터...",
          "source": "경제·업계 보도",
          "url": "https://www.junggi.co.kr/news/articleView.html?idxno=38874",
          "publishedAt": "2026-12-14T03:14:00+00:00",
          "channel": "economy_finance",
          "fetchOrigin": "supabase_db",
          "clusterSources": [
            {
              "source": "경제·업계 보도",
              "url": "https://www.junggi.co.kr/news/articleView.html?idxno=38874"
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
          "id": "pub-rone-retail-mapo-2026 Q3",
          "title": "마포권 중대형 상가 공실 격차, 망원 1.25%·연남 5.61% 대비 신촌 12.33%",
          "summary": "한국부동산원 R-ONE 2026년 3분기 중대형 상가 공실률 기준 망원역(1.25%)·동교·연남(5.61%)·홍대·합정(8.39%)은 서울 평균(9.90%)보다 낮았으나, 인접 신촌·이대는 12.33%로 높아 같은 마포·서북권에서도 골목별 공실 격차가 큽니다.",
          "source": "공공데이터 분석 · 한국부동산원 R-ONE",
          "publishedAt": "2026-12-15T09:00:00+09:00",
          "channel": "commercial_trend",
          "fetchOrigin": "supabase_db"
        },
        {
          "id": "pub-bok-curve-202610",
          "title": "기업 신규 대출금리(잠정) 연 4.55% · 국고채 3년물 연 3.68%",
          "summary": "한국은행 ECOS 공식 통계 기준 2026년 10월 예금은행 신규 기업대출금리(잠정)는 연 4.55%(전월 대비 +0.06%p)를 기록했습니다. 2026년 11월 국고채 3년물은 연 3.68%, 회사채(AA- 3년)는 연 4.36%, 이후 인상된 한은 기준금리는 연 3.25%로 상업용 빌딩 담보대출 조달 비용 부담이 이어지고 있습니다.",
          "source": "공공데이터 분석 · 한국은행 ECOS",
          "publishedAt": "2026-12-15T09:00:00+09:00",
          "channel": "economy_finance",
          "fetchOrigin": "supabase_db"
        },
        {
          "id": "pub-bok-bond-spread-2026-11",
          "title": "국고채 3년물 연 3.68%·회사채(AA-) 연 4.36%, 고정금리 조달 부담",
          "summary": "한국은행 ECOS 공식 시장금리 기준 2026년 11월 국고채 3년물은 연 3.68%(전월 대비 -0.18%p), 국고채 10년물은 연 3.90%, 회사채(AA- 3년)는 연 4.36%, CD(91일)는 연 3.37%로 집계됐습니다. 채권금리 흐름은 상업용 빌딩 고정·혼합형 담보대출 가산금리와 차환 조건에 직접 반영됩니다.",
          "source": "공공데이터 분석 · 한국은행 ECOS",
          "publishedAt": "2026-12-15T09:00:00+09:00",
          "channel": "economy_finance",
          "fetchOrigin": "supabase_db"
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
          "id": "dd4ebf2d-7b48-4939-8132-901a5f6c30b7",
          "title": "강남은 피부과, 한남은 옷가게, 북촌은 카페…서울 핫플 7곳 매출 뜯어보니",
          "summary": "서울 강남대로에는 자라와 룰루레몬 등 해외 유명 패션 매장이 줄지어 있지만, 정작 이 일대 매출의 60%는 피부과·성형외과 등 의료·미용 업종에서 나오는 것으로 나타났다. 한남동에선 옷과 생활용품 등을 파는 소매업이, 북촌과 서촌에선 음식점과 카페가 전체 매출의 절반 이상을 차지했다. 15일 글로벌 상업용 부동산 서비스 기업 CBRE 코리아가 발간한 '리테일 인사이트 노트 서울' 보고서에 따르면 지난해 10월부터 올해 9월까지 1년간 강남대로 상권의 추정 매출은 4조6171억원이었다. 조사 대상인 강남대로, 성수, 도산, 한남,",
          "source": "아시아경제 부동산",
          "url": "https://view.asiae.co.kr/article/2026121516172736620",
          "publishedAt": "2026-12-15T07:17:27+00:00",
          "channel": "real_estate",
          "fetchOrigin": "supabase_db",
          "clusterSources": [
            {
              "source": "아시아경제 부동산",
              "url": "https://view.asiae.co.kr/article/2026121516172736620"
            }
          ]
        }
      ],
      "monthlyCharts": [],
      "headline": "망원 공실 1.25%, 홍대·합정 8.39%",
      "briefingBody": "• 한국부동산원의 3분기 중대형 상가 조사에서 마포권 상권별 공실 격차가 두드러졌습니다.\n• 한국은행은 11월 26일 기준금리를 0.25%p 인상해 연 3.25%로 정했습니다.\n• 한국의 총조세 대비 상속·증여세 비중은 2.4%로 OECD 38개국 중 1위입니다.",
      "unitIssues": [
        {
          "id": "pub-rone-retail-seongsu-contrast-2026 Q3",
          "title": "망원역과 홍대·합정 중대형 상가 공실 격차",
          "brief": "한국부동산원에 따르면 2026년 3분기 중대형 상가 공실률은 망원역이 1.25%이고, 홍대·합정이 8.39%였습니다. 관심 건물의 임차인별 계약 만기와 임대료, 과거 공실 이력을 현장에서 직접 확인하는 편이 안전합니다.",
          "memoTone": "mint",
          "channel": "commercial_trend",
          "topic": "commercial_trend",
          "sentiment": "bearish",
          "sources": [
            "공공데이터 분석 · 한국부동산원 R-ONE"
          ],
          "publishedAt": "2026-12-15T09:00:00+09:00",
          "publishedAtYmd": "2026-12-15",
          "articleCount": 2,
          "eventClusterId": "evt_0696ea0a54d0a1"
        },
        {
          "id": "38e2168b-9cc9-4403-b3ca-b8418ca33eb8",
          "title": "기준금리 7월 이후 세 차례 인상과 인수 금융",
          "brief": "한국은행은 7월 이후 기준금리를 세 차례 합계 0.75%p 인상해 11월 연 3.25%로 정했습니다. 은행 두 곳의 인수 금융 견적에서 담보 비중과 금리 유형, 잔금 전 금리 확정 시점을 견주는 일이 먼저입니다.",
          "memoTone": "amber",
          "channel": "economy_finance",
          "topic": "finance",
          "sentiment": "bearish",
          "sources": [
            "경제·업계 보도"
          ],
          "mustCarry": true,
          "url": "https://www.junggi.co.kr/news/articleView.html?idxno=38874",
          "publishedAt": "2026-12-14T03:14:00+00:00",
          "publishedAtYmd": "2026-12-14",
          "articleCount": 1,
          "eventClusterId": "evt_7c4e43037bc2ab"
        },
        {
          "id": "4218a4b5-e65f-43df-95a5-a2637a314dc2",
          "title": "상속·증여세 비중, 총조세 대비 38개국 중 1위",
          "brief": "OECD 집계에서 한국의 총조세 대비 상속·증여세 비중은 2.4%로 38개국 중 1위를 기록했습니다. 장기 보유와 승계를 염두에 두신다면 취득 전 개인·법인 명의와 건물 가액 평가 기준을 세무사와 상의하실 때입니다.",
          "memoTone": "peach",
          "channel": "tax_wealth",
          "topic": "tax",
          "sentiment": "bearish",
          "sources": [
            "문화일보",
            "경제·업계 보도",
            "헤럴드경제"
          ],
          "url": "https://www.munhwa.com/article/11638620?ref=naver",
          "publishedAt": "2026-12-14T08:19:00+00:00",
          "publishedAtYmd": "2026-12-14",
          "articleCount": 15,
          "eventClusterId": "evt_102b078d442a9c"
        },
        {
          "id": "1c6dc45b-520d-42a7-912b-a147c181c8cc",
          "title": "성수동2가 11층 업무시설 계획 조건부 가결",
          "brief": "파이낸셜뉴스에 따르면 서울시는 용적률 560%를 적용한 성수동2가 11층 IT 업무시설 계획을 조건부 가결했습니다. 관심 건물과 사업지의 거리를 살피고 가결 조건과 후속 인허가, 주변 신규 공급 시점을 확인해 두셔야 합니다.",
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
          "articleCount": 1,
          "eventClusterId": "evt_29e35372c6db1d"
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
        "DC-GEN2-02": "서교동 역세권 준주거지역 빌딩으로 2023년 외관을 리모델링했습니다. 현재 2층은 공실이고 1·3·4층 월 임대료는 2,100만 원대입니다. 공실 기간의 이자·관리비와 지하층 현황은 확인이 필요합니다."
      },
      "clusterUsedFallback": false,
      "modelSlug": "gpt-6.1-terra",
      "latencyMs": 109733,
      "warnings": [],
      "oracles": [
        {
          "id": "NL-OR-01",
          "label": "실수집 뉴스 + 실 LLM 클러스터링 직출 · 채널 비중복",
          "passed": true,
          "detail": "gpt-6.1-terra 실시간 생성 · 이슈 4건(3~5건 가변허용) (109733ms)",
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
      "issueDate": "2026-12-15",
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
          "publishedAt": "2026-12-15T09:00:00+09:00",
          "channel": "commercial_trend",
          "fetchOrigin": "supabase_db"
        },
        {
          "id": "pub-rone-office-ybd-2026 Q3",
          "title": "여의도 오피스 공실 1.19%로 서울 최저, 영등포역 중대형 상가(17.45%)와 대비",
          "summary": "한국부동산원 R-ONE 2026년 3분기 조사에서 여의도 오피스 공실률은 1.19%로 서울 평균(5.38%) 대비 초저공실을 기록했습니다. 영등포·당산 오피스는 4.74%, 영등포역 중대형 상가는 17.45%로 같은 권역에서도 오피스와 상가의 임차 체력이 크게 갈렸습니다.",
          "source": "공공데이터 분석 · 한국부동산원 R-ONE",
          "publishedAt": "2026-12-15T09:00:00+09:00",
          "channel": "real_estate",
          "fetchOrigin": "supabase_db"
        },
        {
          "id": "pub-bok-curve-202610",
          "title": "기업 신규 대출금리(잠정) 연 4.55% · 국고채 3년물 연 3.68%",
          "summary": "한국은행 ECOS 공식 통계 기준 2026년 10월 예금은행 신규 기업대출금리(잠정)는 연 4.55%(전월 대비 +0.06%p)를 기록했습니다. 2026년 11월 국고채 3년물은 연 3.68%, 회사채(AA- 3년)는 연 4.36%, 이후 인상된 한은 기준금리는 연 3.25%로 상업용 빌딩 담보대출 조달 비용 부담이 이어지고 있습니다.",
          "source": "공공데이터 분석 · 한국은행 ECOS",
          "publishedAt": "2026-12-15T09:00:00+09:00",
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
          "title": "잠실·송파 상가 공실 16.05%, 강동 천호 9.49%와 격차",
          "summary": "한국부동산원 R-ONE 2026년 3분기 중대형 상가 공실률은 잠실·송파 16.05%로 서울 평균(9.90%)을 웃돌았습니다. 강동 천호는 9.49%로 서울 평균과 비슷한 수준을 유지했습니다.",
          "source": "공공데이터 분석 · 한국부동산원 R-ONE",
          "publishedAt": "2026-12-15T09:00:00+09:00",
          "channel": "commercial_trend",
          "fetchOrigin": "supabase_db"
        },
        {
          "id": "pub-bok-bond-spread-2026-11",
          "title": "국고채 3년물 연 3.68%·회사채(AA-) 연 4.36%, 고정금리 조달 부담",
          "summary": "한국은행 ECOS 공식 시장금리 기준 2026년 11월 국고채 3년물은 연 3.68%(전월 대비 -0.18%p), 국고채 10년물은 연 3.90%, 회사채(AA- 3년)는 연 4.36%, CD(91일)는 연 3.37%로 집계됐습니다. 채권금리 흐름은 상업용 빌딩 고정·혼합형 담보대출 가산금리와 차환 조건에 직접 반영됩니다.",
          "source": "공공데이터 분석 · 한국은행 ECOS",
          "publishedAt": "2026-12-15T09:00:00+09:00",
          "channel": "economy_finance",
          "fetchOrigin": "supabase_db"
        },
        {
          "id": "00bf7867-c3c4-4836-b1e1-d91323afc25a",
          "title": "CBRE 코리아, 서울 7대 상권 매출 분석",
          "summary": "도심(CBD)·여의도(YBD)·강남(GBD) 등 3대 업무권역 오피스 저층부는 외부 고객을 유인하는 광역 리테일 거점으로 진화하고 있다. 광화문·을지로 일대의 오후 6시 이후 매출 비중은 약 41%로 점심시간대(약 34%)를...",
          "source": "경제·업계 보도",
          "url": "http://www.apparelnews.co.kr/news/news_view/?idx=229645",
          "publishedAt": "2026-12-15T00:52:00+00:00",
          "channel": "real_estate",
          "fetchOrigin": "supabase_db",
          "clusterSources": [
            {
              "source": "경제·업계 보도",
              "url": "http://www.apparelnews.co.kr/news/news_view/?idx=229645"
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
          "id": "9921403c-80cf-47e6-93f9-0b5fc513134d",
          "title": "강남은 뷰티 성지, 한남은 쇼핑 거점…서울 상권의 '변신' [fn마켓워치]",
          "summary": "오피스 저층부도 입주사 임직원을 위한 편의시설에서 외부 소비자를 유인하는 상업 공간으로 진화하고 있다. 광화문·을지로 일대의 오후 6시 이후 매출 비중은 약 41%로 점심시간대(34%)를 웃돌았다. 서울 3대...",
          "source": "파이낸셜뉴스",
          "url": "https://www.fnnews.com/news/202612151719068760",
          "publishedAt": "2026-12-15T08:26:00+00:00",
          "channel": "real_estate",
          "fetchOrigin": "supabase_db",
          "clusterSources": [
            {
              "source": "파이낸셜뉴스",
              "url": "https://www.fnnews.com/news/202612151719068760"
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
          "isProvisional": true,
          "completenessStatus": "complete",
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
          "buyerImplication": "영등포구(여의도 포함) 일반 통건물(5억 이상) 실거래가 10월 마감 기준 6건 체결되었습니다. 표본이 적어 거래 건물의 입지·규모에 따라 월별 중앙값 변동이 클 수 있으며, 3건 미만 월은 중앙값을 표시하지 않습니다. 최근 3개월(8월~10월) 통합 표본 기준 참고 중앙값 3,290만 원(19건)을 함께 참고할 수 있습니다.",
          "isPlaceholder": false,
          "sourceMode": "public_db"
        },
        {
          "id": "ybd-bok_loan_rate_cap_spread",
          "regionKey": "ybd",
          "regionLabel": "한국은행 공식 금리",
          "chartType": "bok_loan_rate_cap_spread",
          "title": "기업 신규 대출금리(전국)와 동월 기준금리 추이",
          "subtitle": "한국은행 예금은행 기업대출금리(신규취급액, 연 %) 6개월 공식 추이 · 동월 기준금리 계단선 비교",
          "authorityLabel": "한국은행 ECOS 예금은행 기업대출금리(26.10 잠정치) | 한은 기준금리(26.10 연 3.00% · 2026.11.26 연 3.25% 인상분 미반영)",
          "asOf": "26.10",
          "unit": "%",
          "secondaryUnit": "동월 기준금리",
          "highlightMetric": {
            "label": "기업대출금리(26.10 잠정) · 10월 기준금리",
            "value": "대출 연 4.55% · 10월 기준금리 연 3.00%",
            "deltaText": "전월(26.09) 대비 +0.06%p · 동월 기준금리 대비 +1.55%p · 11.26 인상(연 3.25%) 반영 전",
            "tone": "neutral"
          },
          "series": [
            {
              "label": "26.05",
              "primaryValue": 4.13,
              "secondaryValue": 2.5,
              "displayPrimary": "연 4.13%",
              "displaySecondary": "기준 연 2.50%"
            },
            {
              "label": "26.06",
              "primaryValue": 4.27,
              "secondaryValue": 2.5,
              "displayPrimary": "연 4.27%",
              "displaySecondary": "기준 연 2.50%"
            },
            {
              "label": "26.07",
              "primaryValue": 4.2,
              "secondaryValue": 2.75,
              "displayPrimary": "연 4.20%",
              "displaySecondary": "기준 연 2.75%"
            },
            {
              "label": "26.08",
              "primaryValue": 4.3,
              "secondaryValue": 3,
              "displayPrimary": "연 4.30%",
              "displaySecondary": "기준 연 3.00%"
            },
            {
              "label": "26.09",
              "primaryValue": 4.49,
              "secondaryValue": 3,
              "displayPrimary": "연 4.49%",
              "displaySecondary": "기준 연 3.00%"
            },
            {
              "label": "26.10",
              "primaryValue": 4.55,
              "secondaryValue": 3,
              "displayPrimary": "연 4.55%",
              "displaySecondary": "기준 연 3.00%"
            }
          ],
          "referenceLine": {
            "label": "동월 한은 기준금리 계단선 (연 2.50→3.00%)",
            "value": 3,
            "displayValue": "연 2.50→3.00%"
          },
          "buyerImplication": "예금은행 신규 기업대출금리(잠정)가 26.05 연 4.13%에서 26.10 연 4.55%로 0.42%p 올라, 10월 당시 한국은행 기준금리(연 3.00%)보다 1.55%p 높았습니다. 11월 26일 인상된 기준금리(연 3.25%)는 아직 반영 전이므로, 매입 검토 시 순임대수입으로 이자와 운영비를 감당할 수 있는지 실제 대출 견적으로 확인해 보시길 권합니다.",
          "isPlaceholder": false,
          "sourceMode": "public_db"
        }
      ],
      "headline": "여의도 오피스 공실 1.19%, 금리 부담",
      "briefingBody": "• 국토교통부 집계로 영등포·여의도 10월 통건물 거래는 1건 줄어 6건입니다. 평당가는 참고값입니다.\n• 10월 예금은행 신규 기업대출금리는 잠정 연 4.55%로 11월 기준금리 인상 전 수치입니다.\n• 한국부동산원의 2026년 3분기 여의도 오피스 공실률은 1.19%로 서울 최저였습니다.",
      "unitIssues": [
        {
          "id": "pub-rone-office-ybd-2026 Q3",
          "title": "여의도·영등포 오피스 공실의 권역 내 격차",
          "brief": "한국부동산원의 2026년 3분기 여의도 오피스 공실률은 1.19%였고, 영등포·당산 오피스 공실률은 4.74%였습니다. 관심 건물의 임차인별 계약 만기와 임대료를 살피고 공실 이력도 직접 확인하실 때입니다.",
          "memoTone": "sky",
          "channel": "real_estate",
          "topic": "rental",
          "sentiment": "neutral",
          "sources": [
            "공공데이터 분석 · 한국부동산원 R-ONE"
          ],
          "publishedAt": "2026-12-15T09:00:00+09:00",
          "publishedAtYmd": "2026-12-15",
          "articleCount": 2,
          "eventClusterId": "evt_ce15300619b2d3"
        },
        {
          "id": "pub-bok-curve-202610",
          "title": "11월 국고채 3년물 금리와 인수 금융 부담",
          "brief": "한국은행 ECOS에 따르면 2026년 11월 국고채 3년물 금리는 연 3.68%였습니다. 은행에서 견적을 받아 담보 비중, 고정·변동 금리와 잔금 전 금리 확정 시점을 비교하는 일이 먼저입니다.",
          "memoTone": "amber",
          "channel": "economy_finance",
          "topic": "rate",
          "sentiment": "bearish",
          "sources": [
            "공공데이터 분석 · 한국은행 ECOS"
          ],
          "publishedAt": "2026-12-15T09:00:00+09:00",
          "publishedAtYmd": "2026-12-15",
          "articleCount": 2,
          "eventClusterId": "evt_234d9c8bb64ffd"
        },
        {
          "id": "0c77e8d1-cbe8-4299-96e9-33d023947caf",
          "title": "개정세법 5년 세수 순증과 종부세 증가 추계",
          "brief": "국회예산정책처는 개정세법 전체의 2027~2031년 세수 11조 7,427억 원 순증과 종부세 약 10.5조 원 증가를 추계했습니다. 관심 건물의 부속토지 세 부담에 개정세법이 영향을 주는지 취득 전 세무사와 확인하시면 좋겠습니다.",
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
          "articleCount": 1,
          "eventClusterId": "evt_bf508968079d2f"
        },
        {
          "id": "pub-rone-retail-ys-sp-2026 Q3",
          "title": "잠실·송파 중대형 상가 공실, 서울 평균 웃도는 수준",
          "brief": "한국부동산원의 2026년 3분기 잠실·송파 중대형 상가 공실률은 16.05%로 서울 평균을 웃돌았습니다. 건물 주소로 상권을 가늠하고, 1층 점포의 공실 기간과 평일·주말 유동 인구를 현장에서 살피는 편이 정확합니다.",
          "memoTone": "mint",
          "channel": "commercial_trend",
          "topic": "commercial_trend",
          "sentiment": "bearish",
          "sources": [
            "공공데이터 분석 · 한국부동산원 R-ONE"
          ],
          "publishedAt": "2026-12-15T09:00:00+09:00",
          "publishedAtYmd": "2026-12-15",
          "articleCount": 2,
          "eventClusterId": "evt_e53c8534f5245b"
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
      "modelSlug": "gpt-6.1-terra",
      "latencyMs": 204235,
      "warnings": [],
      "oracles": [
        {
          "id": "NL-OR-01",
          "label": "실수집 뉴스 + 실 LLM 클러스터링 직출 · 채널 비중복",
          "passed": true,
          "detail": "gpt-6.1-terra 실시간 생성 · 이슈 4건(3~5건 가변허용) (204235ms)",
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
      "issueDate": "2026-12-15",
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
          "publishedAt": "2026-12-15T09:00:00+09:00",
          "channel": "commercial_trend",
          "fetchOrigin": "supabase_db"
        },
        {
          "id": "pub-rone-office-ybd-2026 Q3",
          "title": "여의도 오피스 공실 1.19%로 서울 최저, 영등포역 중대형 상가(17.45%)와 대비",
          "summary": "한국부동산원 R-ONE 2026년 3분기 조사에서 여의도 오피스 공실률은 1.19%로 서울 평균(5.38%) 대비 초저공실을 기록했습니다. 영등포·당산 오피스는 4.74%, 영등포역 중대형 상가는 17.45%로 같은 권역에서도 오피스와 상가의 임차 체력이 크게 갈렸습니다.",
          "source": "공공데이터 분석 · 한국부동산원 R-ONE",
          "publishedAt": "2026-12-15T13:14:19.936Z",
          "channel": "real_estate",
          "fetchOrigin": "supabase_db"
        },
        {
          "id": "pub-bok-curve-202610",
          "title": "기업 신규 대출금리(잠정) 연 4.55% · 국고채 3년물 연 3.68%",
          "summary": "한국은행 ECOS 공식 통계 기준 2026년 10월 예금은행 신규 기업대출금리(잠정)는 연 4.55%(전월 대비 +0.06%p)를 기록했습니다. 2026년 11월 국고채 3년물은 연 3.68%, 회사채(AA- 3년)는 연 4.36%, 이후 인상된 한은 기준금리는 연 3.25%로 상업용 빌딩 담보대출 조달 비용 부담이 이어지고 있습니다.",
          "source": "공공데이터 분석 · 한국은행 ECOS",
          "publishedAt": "2026-12-15T09:00:00+09:00",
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
          "fetchOrigin": "supabase_db",
          "clusterSources": [
            {
              "source": "매일경제 경제",
              "url": "https://www.mk.co.kr/news/economy/12228951"
            }
          ]
        },
        {
          "id": "pub-rone-office-gbd-2026 Q3",
          "title": "테헤란로 오피스 공실 3.90% 대비 논현·도산 9.28%, 강남 내 약 2.4배 격차",
          "summary": "한국부동산원 R-ONE 2026년 3분기 오피스 공실률 기준 서울 평균은 5.38%이며, 강남권에서는 테헤란로가 3.90%로 견고한 반면 논현·도산대로는 9.28%로 약 2.4배(5.38%p 차이) 높았습니다. 강남권 빌딩도 대로·업무지구 인접 여부에 따라 공실 위험이 크게 달라집니다.",
          "source": "공공데이터 분석 · 한국부동산원 R-ONE",
          "publishedAt": "2026-12-15T09:00:00+09:00",
          "channel": "real_estate",
          "fetchOrigin": "supabase_db"
        },
        {
          "id": "pub-bok-bond-spread-2026-11",
          "title": "국고채 3년물 연 3.68%·회사채(AA-) 연 4.36%, 고정금리 조달 부담",
          "summary": "한국은행 ECOS 공식 시장금리 기준 2026년 11월 국고채 3년물은 연 3.68%(전월 대비 -0.18%p), 국고채 10년물은 연 3.90%, 회사채(AA- 3년)는 연 4.36%, CD(91일)는 연 3.37%로 집계됐습니다. 채권금리 흐름은 상업용 빌딩 고정·혼합형 담보대출 가산금리와 차환 조건에 직접 반영됩니다.",
          "source": "공공데이터 분석 · 한국은행 ECOS",
          "publishedAt": "2026-12-15T09:00:00+09:00",
          "channel": "economy_finance",
          "fetchOrigin": "supabase_db"
        },
        {
          "id": "pub-bok-owner-longcurve-2026-11",
          "title": "장기 국고채 5년 3.77% · 10년 3.90%, 차환 금리 기준선",
          "summary": "한국은행 ECOS 공식 통계 기준 2026년 11월 국고채 5년물은 연 3.77%, 10년물은 연 3.90%, 단기 CD(91일)는 연 3.37%, 기준금리는 연 3.25%로 집계됐습니다. 장기 채권금리와 단기 조달금리 격차는 빌딩 담보대출 만기 연장 시 고정·변동금리 선택의 핵심 기준입니다.",
          "source": "공공데이터 분석 · 한국은행 ECOS",
          "publishedAt": "2026-12-15T09:00:00+09:00",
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
        },
        {
          "id": "00bf7867-c3c4-4836-b1e1-d91323afc25a",
          "title": "CBRE 코리아, 서울 7대 상권 매출 분석",
          "summary": "도심(CBD)·여의도(YBD)·강남(GBD) 등 3대 업무권역 오피스 저층부는 외부 고객을 유인하는 광역 리테일 거점으로 진화하고 있다. 광화문·을지로 일대의 오후 6시 이후 매출 비중은 약 41%로 점심시간대(약 34%)를...",
          "source": "경제·업계 보도",
          "url": "http://www.apparelnews.co.kr/news/news_view/?idx=229645",
          "publishedAt": "2026-12-15T00:52:00+00:00",
          "channel": "real_estate",
          "fetchOrigin": "supabase_db",
          "clusterSources": [
            {
              "source": "경제·업계 보도",
              "url": "http://www.apparelnews.co.kr/news/news_view/?idx=229645"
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
          "isProvisional": true,
          "completenessStatus": "complete",
          "highlightMetric": {
            "label": "10월 마감 실거래 요약",
            "value": "1건 · 평당가 표본 부족(3건 미만)",
            "deltaText": "전월(9월 8건) 대비 -7건 · 6월~9월 월평균 11.8건 · 8월~10월 참고 중앙값 5,070만 원(22건)",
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
          "buyerImplication": "성동구 전체(성수동 포함) 일반 통건물(5억 이상) 실거래가 10월 마감 기준 1건 체결되었습니다. 표본이 적어 거래 건물의 입지·규모에 따라 월별 중앙값 변동이 클 수 있으며, 3건 미만 월은 중앙값을 표시하지 않습니다. 최근 3개월(8월~10월) 통합 표본 기준 참고 중앙값 5,070만 원(22건)을 함께 참고할 수 있습니다.",
          "isPlaceholder": false,
          "sourceMode": "public_db"
        },
        {
          "id": "seongsu-bok_loan_rate_cap_spread",
          "regionKey": "seongsu",
          "regionLabel": "한국은행 공식 금리",
          "chartType": "bok_loan_rate_cap_spread",
          "title": "기업 신규 대출금리(전국)와 동월 기준금리 추이",
          "subtitle": "한국은행 예금은행 기업대출금리(신규취급액, 연 %) 6개월 공식 추이 · 동월 기준금리 계단선 비교",
          "authorityLabel": "한국은행 ECOS 예금은행 기업대출금리(26.10 잠정치) | 한은 기준금리(26.10 연 3.00% · 2026.11.26 연 3.25% 인상분 미반영)",
          "asOf": "26.10",
          "unit": "%",
          "secondaryUnit": "동월 기준금리",
          "highlightMetric": {
            "label": "기업대출금리(26.10 잠정) · 10월 기준금리",
            "value": "대출 연 4.55% · 10월 기준금리 연 3.00%",
            "deltaText": "전월(26.09) 대비 +0.06%p · 동월 기준금리 대비 +1.55%p · 11.26 인상(연 3.25%) 반영 전",
            "tone": "neutral"
          },
          "series": [
            {
              "label": "26.05",
              "primaryValue": 4.13,
              "secondaryValue": 2.5,
              "displayPrimary": "연 4.13%",
              "displaySecondary": "기준 연 2.50%"
            },
            {
              "label": "26.06",
              "primaryValue": 4.27,
              "secondaryValue": 2.5,
              "displayPrimary": "연 4.27%",
              "displaySecondary": "기준 연 2.50%"
            },
            {
              "label": "26.07",
              "primaryValue": 4.2,
              "secondaryValue": 2.75,
              "displayPrimary": "연 4.20%",
              "displaySecondary": "기준 연 2.75%"
            },
            {
              "label": "26.08",
              "primaryValue": 4.3,
              "secondaryValue": 3,
              "displayPrimary": "연 4.30%",
              "displaySecondary": "기준 연 3.00%"
            },
            {
              "label": "26.09",
              "primaryValue": 4.49,
              "secondaryValue": 3,
              "displayPrimary": "연 4.49%",
              "displaySecondary": "기준 연 3.00%"
            },
            {
              "label": "26.10",
              "primaryValue": 4.55,
              "secondaryValue": 3,
              "displayPrimary": "연 4.55%",
              "displaySecondary": "기준 연 3.00%"
            }
          ],
          "referenceLine": {
            "label": "동월 한은 기준금리 계단선 (연 2.50→3.00%)",
            "value": 3,
            "displayValue": "연 2.50→3.00%"
          },
          "buyerImplication": "예금은행 신규 기업대출금리(잠정)가 26.05 연 4.13%에서 26.10 연 4.55%로 0.42%p 올라, 10월 당시 한국은행 기준금리(연 3.00%)보다 1.55%p 높았습니다. 11월 26일 인상된 기준금리(연 3.25%)는 아직 반영 전이므로, 만기를 앞둔 건물주는 금융사별 차환 금리와 고정·변동 선택, 일부 상환 여부를 미리 점검해 보시길 권합니다.",
          "isPlaceholder": false,
          "sourceMode": "public_db"
        }
      ],
      "headline": "성수 공실 4.37%, 청담 26.40%",
      "briefingBody": "• 성수·성동 통건물 10월 거래는 5억원 이상 중 해제·지분을 빼 1건으로 표본이 적습니다.\n• 10월 예금은행 신규 기업대출금리는 잠정 연 4.55%로 11월 인상 전 수치입니다.\n• 한국부동산원의 3분기 중대형 상가 공실률은 성수 4.37%, 청담 26.40%였습니다.",
      "unitIssues": [
        {
          "id": "pub-rone-retail-seongsu-gangnam-2026 Q3",
          "title": "신사역 중대형 상가 공실 17.64%",
          "brief": "한국부동산원에 따르면 2026년 3분기 신사역 중대형 상가 공실률은 17.64%였습니다. 보유 건물 임차인의 계약 만기와 재계약 의사를 미리 확인하는 일이 먼저입니다.",
          "memoTone": "mint",
          "channel": "commercial_trend",
          "topic": "commercial_trend",
          "sentiment": "bearish",
          "sources": [
            "공공데이터 분석 · 한국부동산원 R-ONE"
          ],
          "publishedAt": "2026-12-15T09:00:00+09:00",
          "publishedAtYmd": "2026-12-15",
          "articleCount": 2,
          "eventClusterId": "evt_05e4bce14cf204"
        },
        {
          "id": "pub-bok-curve-202610",
          "title": "11월 국고채 3년물 금리 연 3.68% 기록",
          "brief": "한국은행에 따르면 2026년 11월 국고채 3년물 금리는 연 3.68%였습니다. 건물 담보대출의 만기와 금리 유형, 중도상환 조건을 정리하고 임박 시 차환 조건을 요청하실 때입니다.",
          "memoTone": "amber",
          "channel": "economy_finance",
          "topic": "rate",
          "sentiment": "bearish",
          "sources": [
            "공공데이터 분석 · 한국은행 ECOS"
          ],
          "publishedAt": "2026-12-15T09:00:00+09:00",
          "publishedAtYmd": "2026-12-15",
          "articleCount": 2,
          "eventClusterId": "evt_234d9c8bb64ffd"
        },
        {
          "id": "0c77e8d1-cbe8-4299-96e9-33d023947caf",
          "title": "개정세법 전체 세수와 종부세 증가 추계",
          "brief": "국회예산정책처는 개정세법 전체 5년 세수 11조 7,427억 원, 종부세 약 10.5조 원 증가로 봤습니다. 종부세 변화가 보유 건물 부속토지의 세 부담에 미칠 영향을 세무사와 확인해 두셔야 합니다.",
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
          "articleCount": 1,
          "eventClusterId": "evt_bf508968079d2f"
        },
        {
          "id": "pub-rone-office-gbd-2026 Q3",
          "title": "논현·도산대로 오피스 공실 9.28%",
          "brief": "한국부동산원에 따르면 2026년 3분기 논현·도산대로 오피스 공실률은 9.28%였습니다. 보유 건물의 임차인별 잔여 계약 기간과 임대 조건 조정 여지를 정리하는 편이 안전합니다.",
          "memoTone": "sky",
          "channel": "real_estate",
          "topic": "rental",
          "sentiment": "neutral",
          "sources": [
            "공공데이터 분석 · 한국부동산원 R-ONE"
          ],
          "publishedAt": "2026-12-15T09:00:00+09:00",
          "publishedAtYmd": "2026-12-15",
          "articleCount": 2,
          "eventClusterId": "evt_10cecfd225b11b"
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
        "DC-GEN2-04": "서울숲권 코너 신축부지로 기존 건물 명도 협의를 마쳤습니다. 보유 건물의 신축 가능성을 가늠할 사례이며, 용적률은 인허가 전 확인이 필요합니다.",
        "DC-GEN2-01": "1층 리테일과 상층 학원·의원이 입주한 대치동 빌딩으로, 월 임대료는 3,400만 원대입니다. 강남권 유사 규모의 업종 구성과 보유 건물의 임대 조건을 비교해 볼 사례입니다."
      },
      "clusterUsedFallback": false,
      "modelSlug": "gpt-6.1-terra",
      "latencyMs": 169925,
      "warnings": [],
      "oracles": [
        {
          "id": "NL-OR-01",
          "label": "실수집 뉴스 + 실 LLM 클러스터링 직출 · 채널 비중복",
          "passed": true,
          "detail": "gpt-6.1-terra 실시간 생성 · 이슈 4건(3~5건 가변허용) (169925ms)",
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
      "issueDate": "2026-12-15",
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
          "id": "38e2168b-9cc9-4403-b3ca-b8418ca33eb8",
          "title": "기준금리 올랐는데…꼬마빌딩 월세 올려 이자 낼수 있을까",
          "summary": "한국은행이 지난 11월 26일 기준금리를 연 3.25%로 올렸다. 7월과 8월에 이어 올해 세 번째 인상으로, 넉 달여 만에 0.75%포인트가 올랐다. 대출을 끼고 상가나 꼬마빌딩을 가진 사람은 건물값이 얼마나 떨어질지부터...",
          "source": "경제·업계 보도",
          "url": "https://www.junggi.co.kr/news/articleView.html?idxno=38874",
          "publishedAt": "2026-12-14T03:14:00+00:00",
          "channel": "economy_finance",
          "fetchOrigin": "supabase_db",
          "clusterSources": [
            {
              "source": "경제·업계 보도",
              "url": "https://www.junggi.co.kr/news/articleView.html?idxno=38874"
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
          "id": "pub-rone-retail-ys-sp-2026 Q3",
          "title": "잠실·송파 상가 공실 16.05%, 강동 천호 9.49%와 격차",
          "summary": "한국부동산원 R-ONE 2026년 3분기 중대형 상가 공실률은 잠실·송파 16.05%로 서울 평균(9.90%)을 웃돌았습니다. 강동 천호는 9.49%로 서울 평균과 비슷한 수준을 유지했습니다.",
          "source": "공공데이터 분석 · 한국부동산원 R-ONE",
          "publishedAt": "2026-12-15T09:00:00+09:00",
          "channel": "commercial_trend",
          "fetchOrigin": "supabase_db"
        },
        {
          "id": "pub-rone-office-ybd-2026 Q3",
          "title": "여의도 오피스 공실 1.19%로 서울 최저, 영등포역 중대형 상가(17.45%)와 대비",
          "summary": "한국부동산원 R-ONE 2026년 3분기 조사에서 여의도 오피스 공실률은 1.19%로 서울 평균(5.38%) 대비 초저공실을 기록했습니다. 영등포·당산 오피스는 4.74%, 영등포역 중대형 상가는 17.45%로 같은 권역에서도 오피스와 상가의 임차 체력이 크게 갈렸습니다.",
          "source": "공공데이터 분석 · 한국부동산원 R-ONE",
          "publishedAt": "2026-12-15T09:00:00+09:00",
          "channel": "real_estate",
          "fetchOrigin": "supabase_db"
        },
        {
          "id": "pub-bok-curve-202610",
          "title": "기업 신규 대출금리(잠정) 연 4.55% · 국고채 3년물 연 3.68%",
          "summary": "한국은행 ECOS 공식 통계 기준 2026년 10월 예금은행 신규 기업대출금리(잠정)는 연 4.55%(전월 대비 +0.06%p)를 기록했습니다. 2026년 11월 국고채 3년물은 연 3.68%, 회사채(AA- 3년)는 연 4.36%, 이후 인상된 한은 기준금리는 연 3.25%로 상업용 빌딩 담보대출 조달 비용 부담이 이어지고 있습니다.",
          "source": "공공데이터 분석 · 한국은행 ECOS",
          "publishedAt": "2026-12-15T09:00:00+09:00",
          "channel": "economy_finance",
          "fetchOrigin": "supabase_db"
        },
        {
          "id": "pub-bok-bond-spread-2026-11",
          "title": "국고채 3년물 연 3.68%·회사채(AA-) 연 4.36%, 고정금리 조달 부담",
          "summary": "한국은행 ECOS 공식 시장금리 기준 2026년 11월 국고채 3년물은 연 3.68%(전월 대비 -0.18%p), 국고채 10년물은 연 3.90%, 회사채(AA- 3년)는 연 4.36%, CD(91일)는 연 3.37%로 집계됐습니다. 채권금리 흐름은 상업용 빌딩 고정·혼합형 담보대출 가산금리와 차환 조건에 직접 반영됩니다.",
          "source": "공공데이터 분석 · 한국은행 ECOS",
          "publishedAt": "2026-12-15T09:00:00+09:00",
          "channel": "economy_finance",
          "fetchOrigin": "supabase_db"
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
          "id": "a2b79989-f02a-4b14-93cd-9e932612ac7d",
          "title": "서서울미술관·고덕 풍경채 어바니티, 한국건축문화대상 대통령상",
          "summary": "서서울미술관, 공공분야 건축물 부문 대통령상 수상",
          "source": "아주경제",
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
        }
      ],
      "monthlyCharts": [
        {
          "id": "songpa_gangdong-molit_tx_price_trend",
          "regionKey": "songpa_gangdong",
          "regionLabel": "송파·잠실·강동 권역",
          "chartType": "molit_tx_price_trend",
          "title": "송파·강동 통건물 월별 실거래량 · 연면적 평당가 중앙값",
          "subtitle": "막대: 월 거래건수(건) · 하단: 연면적 평당가 중앙값(만원/평)",
          "authorityLabel": "국토교통부 실거래가 공개시스템 (송파구(11710)·강동구(11740) 일반 통건물 · 5억 이상 · 해제·지분 제외 · 60일 내 동일물건 재신고 중복 제거 · 연면적 평당가 중앙값 · 3건 미만 미산출)",
          "asOf": "2026-10 마감 · 2026-11 신고 집계 중",
          "unit": "건",
          "secondaryUnit": "만원/평",
          "isProvisional": true,
          "completenessStatus": "complete",
          "highlightMetric": {
            "label": "10월 마감 실거래 요약",
            "value": "5건 · 연면적 평당가 중앙값 2,933만 원",
            "deltaText": "전월(9월) 대비 -8건 · 11월(잠정) 6건",
            "tone": "neutral"
          },
          "series": [
            {
              "label": "6월",
              "primaryValue": 8,
              "secondaryValue": 1937,
              "displayPrimary": "8건",
              "displaySecondary": "1,937만"
            },
            {
              "label": "7월",
              "primaryValue": 14,
              "secondaryValue": 2800,
              "displayPrimary": "14건",
              "displaySecondary": "2,800만"
            },
            {
              "label": "8월",
              "primaryValue": 12,
              "secondaryValue": 2804,
              "displayPrimary": "12건",
              "displaySecondary": "2,804만"
            },
            {
              "label": "9월",
              "primaryValue": 13,
              "secondaryValue": 2482,
              "displayPrimary": "13건",
              "displaySecondary": "2,482만"
            },
            {
              "label": "10월",
              "primaryValue": 5,
              "secondaryValue": 2933,
              "displayPrimary": "5건",
              "displaySecondary": "2,933만"
            },
            {
              "label": "11월(잠정)",
              "primaryValue": 6,
              "secondaryValue": 2204,
              "displayPrimary": "6건",
              "displaySecondary": "2,204만"
            }
          ],
          "buyerImplication": "송파·강동 일반 통건물(5억 이상) 실거래가 10월 마감 기준 5건 체결되었습니다. 표본이 적어 거래 건물의 입지·규모에 따라 월별 중앙값 변동이 클 수 있으며, 3건 미만 월은 중앙값을 표시하지 않습니다. 최근 3개월(8월~10월) 통합 표본 기준 참고 중앙값 2,772만 원(30건)을 함께 참고할 수 있습니다.",
          "isPlaceholder": false,
          "sourceMode": "public_db"
        },
        {
          "id": "songpa_gangdong-bok_loan_rate_cap_spread",
          "regionKey": "songpa_gangdong",
          "regionLabel": "한국은행 공식 금리",
          "chartType": "bok_loan_rate_cap_spread",
          "title": "기업 신규 대출금리(전국)와 동월 기준금리 추이",
          "subtitle": "한국은행 예금은행 기업대출금리(신규취급액, 연 %) 6개월 공식 추이 · 동월 기준금리 계단선 비교",
          "authorityLabel": "한국은행 ECOS 예금은행 기업대출금리(26.10 잠정치) | 한은 기준금리(26.10 연 3.00% · 2026.11.26 연 3.25% 인상분 미반영)",
          "asOf": "26.10",
          "unit": "%",
          "secondaryUnit": "동월 기준금리",
          "highlightMetric": {
            "label": "기업대출금리(26.10 잠정) · 10월 기준금리",
            "value": "대출 연 4.55% · 10월 기준금리 연 3.00%",
            "deltaText": "전월(26.09) 대비 +0.06%p · 동월 기준금리 대비 +1.55%p · 11.26 인상(연 3.25%) 반영 전",
            "tone": "neutral"
          },
          "series": [
            {
              "label": "26.05",
              "primaryValue": 4.13,
              "secondaryValue": 2.5,
              "displayPrimary": "연 4.13%",
              "displaySecondary": "기준 연 2.50%"
            },
            {
              "label": "26.06",
              "primaryValue": 4.27,
              "secondaryValue": 2.5,
              "displayPrimary": "연 4.27%",
              "displaySecondary": "기준 연 2.50%"
            },
            {
              "label": "26.07",
              "primaryValue": 4.2,
              "secondaryValue": 2.75,
              "displayPrimary": "연 4.20%",
              "displaySecondary": "기준 연 2.75%"
            },
            {
              "label": "26.08",
              "primaryValue": 4.3,
              "secondaryValue": 3,
              "displayPrimary": "연 4.30%",
              "displaySecondary": "기준 연 3.00%"
            },
            {
              "label": "26.09",
              "primaryValue": 4.49,
              "secondaryValue": 3,
              "displayPrimary": "연 4.49%",
              "displaySecondary": "기준 연 3.00%"
            },
            {
              "label": "26.10",
              "primaryValue": 4.55,
              "secondaryValue": 3,
              "displayPrimary": "연 4.55%",
              "displaySecondary": "기준 연 3.00%"
            }
          ],
          "referenceLine": {
            "label": "동월 한은 기준금리 계단선 (연 2.50→3.00%)",
            "value": 3,
            "displayValue": "연 2.50→3.00%"
          },
          "buyerImplication": "예금은행 신규 기업대출금리(잠정)가 26.05 연 4.13%에서 26.10 연 4.55%로 0.42%p 올라, 10월 당시 한국은행 기준금리(연 3.00%)보다 1.55%p 높았습니다. 11월 26일 인상된 기준금리(연 3.25%)는 아직 반영 전이므로, 매입 검토 시 순임대수입으로 이자와 운영비를 감당할 수 있는지 실제 대출 견적으로 확인해 보시길 권합니다.",
          "isPlaceholder": false,
          "sourceMode": "public_db"
        }
      ],
      "headline": "천호 상가 공실 9.49%, 변수는 금리",
      "briefingBody": "• 국토부 집계로 송파·강동 10월 통건물 거래는 전월보다 8건 줄어 5건이며, 평당가는 참고값입니다.\n• 10월 신규 기업대출금리(잠정)는 연 4.55%로 기준금리보다 1.55%p 높았습니다.\n• 한국부동산원의 2026년 3분기 강동 천호 중대형 상가 공실률은 9.49%였습니다.",
      "unitIssues": [
        {
          "id": "6b98ed2f-c80e-4186-89c0-7d51f549df3b",
          "title": "풍납동 33층 공동주택 계획 수정가결",
          "brief": "서울시 도시·건축공동위원회는 12월 9일 전체 6건 가운데 풍납동 33층 공동주택 계획을 수정가결했습니다. 대표님께서는 관심 건물과 사업지의 거리와 해당 구역의 결정 고시 여부를 확인하는 편이 안전합니다.",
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
          "articleCount": 1,
          "eventClusterId": "evt_2f040a5037ea97"
        },
        {
          "id": "38e2168b-9cc9-4403-b3ca-b8418ca33eb8",
          "title": "기준금리 0.25%p 인상",
          "brief": "한국은행은 11월 26일 기준금리를 0.25%p 인상해 연 3.25%로 정했습니다. 은행 2곳 이상 인수 금융 견적의 담보 비중·고정·변동금리·잔금 전 금리 확정 시점을 비교하실 때입니다.",
          "memoTone": "amber",
          "channel": "economy_finance",
          "topic": "finance",
          "sentiment": "bearish",
          "sources": [
            "경제·업계 보도"
          ],
          "mustCarry": true,
          "url": "https://www.junggi.co.kr/news/articleView.html?idxno=38874",
          "publishedAt": "2026-12-14T03:14:00+00:00",
          "publishedAtYmd": "2026-12-14",
          "articleCount": 1,
          "eventClusterId": "evt_7c4e43037bc2ab"
        },
        {
          "id": "4218a4b5-e65f-43df-95a5-a2637a314dc2",
          "title": "상속·증여세 비중, 한국 38개국 중 1위",
          "brief": "OECD가 12월 14일 발표한 통계에서 한국의 총조세 대비 상속·증여세 비중은 2.4%로 38개국 중 1위였습니다. 대표님께서는 장기 보유와 승계를 염두에 두신다면 계약 전에 취득 명의와 건물 가액 평가 기준을 세무사와 상의하는 일이 먼저입니다.",
          "memoTone": "peach",
          "channel": "tax_wealth",
          "topic": "tax",
          "sentiment": "bearish",
          "sources": [
            "문화일보",
            "경제·업계 보도",
            "헤럴드경제"
          ],
          "url": "https://www.munhwa.com/article/11638620?ref=naver",
          "publishedAt": "2026-12-14T08:19:00+00:00",
          "publishedAtYmd": "2026-12-14",
          "articleCount": 15,
          "eventClusterId": "evt_102b078d442a9c"
        },
        {
          "id": "pub-rone-retail-ys-sp-2026 Q3",
          "title": "잠실·송파 중대형 상가 공실 16.05% 기록",
          "brief": "한국부동산원에 따르면 2026년 3분기 잠실·송파 중대형 상가 공실률은 16.05%로 서울 평균을 웃돌았습니다. 대표님께서는 관심 건물의 임차인별 계약 만기와 임대료, 공실 이력을 직접 확인해 보시면 좋겠습니다.",
          "memoTone": "mint",
          "channel": "commercial_trend",
          "topic": "commercial_trend",
          "sentiment": "bearish",
          "sources": [
            "공공데이터 분석 · 한국부동산원 R-ONE"
          ],
          "publishedAt": "2026-12-15T09:00:00+09:00",
          "publishedAtYmd": "2026-12-15",
          "articleCount": 2,
          "eventClusterId": "evt_e53c8534f5245b"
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
      "modelSlug": "gpt-6.1-terra",
      "latencyMs": 150521,
      "warnings": [],
      "oracles": [
        {
          "id": "NL-OR-01",
          "label": "실수집 뉴스 + 실 LLM 클러스터링 직출 · 채널 비중복",
          "passed": true,
          "detail": "gpt-6.1-terra 실시간 생성 · 이슈 4건(3~5건 가변허용) (150521ms)",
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
      "issueDate": "2026-12-15",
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
          "publishedAt": "2026-12-15T09:00:00+09:00",
          "channel": "real_estate",
          "fetchOrigin": "supabase_db"
        },
        {
          "id": "38e2168b-9cc9-4403-b3ca-b8418ca33eb8",
          "title": "기준금리 올랐는데…꼬마빌딩 월세 올려 이자 낼수 있을까",
          "summary": "한국은행이 지난 11월 26일 기준금리를 연 3.25%로 올렸다. 7월과 8월에 이어 올해 세 번째 인상으로, 넉 달여 만에 0.75%포인트가 올랐다. 대출을 끼고 상가나 꼬마빌딩을 가진 사람은 건물값이 얼마나 떨어질지부터...",
          "source": "경제·업계 보도",
          "url": "https://www.junggi.co.kr/news/articleView.html?idxno=38874",
          "publishedAt": "2026-12-14T03:14:00+00:00",
          "channel": "economy_finance",
          "fetchOrigin": "supabase_db",
          "clusterSources": [
            {
              "source": "경제·업계 보도",
              "url": "https://www.junggi.co.kr/news/articleView.html?idxno=38874"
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
          "id": "pub-rone-retail-bbd-2026 Q3",
          "title": "분당·판교 중대형 상가 공실 0.60%, 서울 평균 9.90% 대비 극저공실",
          "summary": "한국부동산원 R-ONE 2026년 3분기 조사에서 분당·판교 중대형 상가 공실률은 0.60%로 서울 중대형 상가 평균(9.90%)을 크게 밑돌았습니다. 테크 배후 직장인 수요가 탄탄한 역세권 상가의 임차 체력을 가늠할 지표입니다.",
          "source": "공공데이터 분석 · 한국부동산원 R-ONE",
          "publishedAt": "2026-12-15T09:00:00+09:00",
          "channel": "commercial_trend",
          "fetchOrigin": "supabase_db"
        },
        {
          "id": "pub-bok-curve-202610",
          "title": "기업 신규 대출금리(잠정) 연 4.55% · 국고채 3년물 연 3.68%",
          "summary": "한국은행 ECOS 공식 통계 기준 2026년 10월 예금은행 신규 기업대출금리(잠정)는 연 4.55%(전월 대비 +0.06%p)를 기록했습니다. 2026년 11월 국고채 3년물은 연 3.68%, 회사채(AA- 3년)는 연 4.36%, 이후 인상된 한은 기준금리는 연 3.25%로 상업용 빌딩 담보대출 조달 비용 부담이 이어지고 있습니다.",
          "source": "공공데이터 분석 · 한국은행 ECOS",
          "publishedAt": "2026-12-15T09:00:00+09:00",
          "channel": "economy_finance",
          "fetchOrigin": "supabase_db"
        },
        {
          "id": "pub-bok-bond-spread-2026-11",
          "title": "국고채 3년물 연 3.68%·회사채(AA-) 연 4.36%, 고정금리 조달 부담",
          "summary": "한국은행 ECOS 공식 시장금리 기준 2026년 11월 국고채 3년물은 연 3.68%(전월 대비 -0.18%p), 국고채 10년물은 연 3.90%, 회사채(AA- 3년)는 연 4.36%, CD(91일)는 연 3.37%로 집계됐습니다. 채권금리 흐름은 상업용 빌딩 고정·혼합형 담보대출 가산금리와 차환 조건에 직접 반영됩니다.",
          "source": "공공데이터 분석 · 한국은행 ECOS",
          "publishedAt": "2026-12-15T09:00:00+09:00",
          "channel": "economy_finance",
          "fetchOrigin": "supabase_db"
        },
        {
          "id": "pub-bok-owner-longcurve-2026-11",
          "title": "장기 국고채 5년 3.77% · 10년 3.90%, 차환 금리 기준선",
          "summary": "한국은행 ECOS 공식 통계 기준 2026년 11월 국고채 5년물은 연 3.77%, 10년물은 연 3.90%, 단기 CD(91일)는 연 3.37%, 기준금리는 연 3.25%로 집계됐습니다. 장기 채권금리와 단기 조달금리 격차는 빌딩 담보대출 만기 연장 시 고정·변동금리 선택의 핵심 기준입니다.",
          "source": "공공데이터 분석 · 한국은행 ECOS",
          "publishedAt": "2026-12-15T09:00:00+09:00",
          "channel": "economy_finance",
          "fetchOrigin": "supabase_db"
        },
        {
          "id": "f27892fb-a60a-4a29-9265-2e80a3d9fa7c",
          "title": "신도철號 스틱얼터너티브, AUM 두 배 이어 수서 로즈데일 품었다",
          "summary": "로즈데일빌딩은 SRT와 지하철 3호선, 수인분당선, GTX-A가 지나는 수서역과 연결된 지하 8층~지상 20층... 지난해 7월에는 제3판교 테크노밸리 오피스 개발사업 1개 동의 프로젝트파이낸싱(PF) 1160억원 조달도 마쳤다.",
          "source": "경제·업계 보도",
          "url": "https://www.bloter.net/news/articleView.html?idxno=679798",
          "publishedAt": "2026-11-26T06:56:00+00:00",
          "channel": "real_estate",
          "fetchOrigin": "supabase_db",
          "clusterSources": [
            {
              "source": "경제·업계 보도",
              "url": "https://www.bloter.net/news/articleView.html?idxno=679798"
            }
          ]
        },
        {
          "id": "4a711f2d-45fc-4933-9cf7-ad89f7fc002a",
          "title": "서울 강남구청역 인근 논현동 '20층 업무복합시설' 들어서",
          "summary": "서울시는 제21차 도시·건축공동위원회에서 강남구 논현동 240-10번지 일원 역세권 활성화사업 계획안을 수정가결했습니다. 대상지는 용도지역 상향을 통해 지상 20층 규모 업무복합시설로 개발됩니다.",
          "source": "아시아경제 부동산",
          "url": "https://view.asiae.co.kr/article/2026121008465293877",
          "publishedAt": "2026-12-10T01:00:00+00:00",
          "channel": "real_estate",
          "fetchOrigin": "supabase_db",
          "clusterSources": [
            {
              "source": "아시아경제 부동산",
              "url": "https://view.asiae.co.kr/article/2026121008465293877"
            }
          ]
        }
      ],
      "monthlyCharts": [
        {
          "id": "bundang_pangyo-molit_tx_price_trend",
          "regionKey": "bundang_pangyo",
          "regionLabel": "분당·판교 권역",
          "chartType": "molit_tx_price_trend",
          "title": "분당·판교 통건물 월별 실거래량 · 연면적 평당가 중앙값",
          "subtitle": "막대: 월 거래건수(건) · 하단: 연면적 평당가 중앙값(만원/평)",
          "authorityLabel": "국토교통부 실거래가 공개시스템 (성남시 분당구(41135) 일반 통건물 · 5억 이상 · 해제·지분 제외 · 60일 내 동일물건 재신고 중복 제거 · 연면적 평당가 중앙값 · 3건 미만 미산출)",
          "asOf": "2026-10 마감 · 2026-11 신고 집계 중",
          "unit": "건",
          "secondaryUnit": "만원/평",
          "isProvisional": true,
          "completenessStatus": "complete",
          "highlightMetric": {
            "label": "10월 마감 실거래 요약",
            "value": "1건 · 평당가 표본 부족(3건 미만)",
            "deltaText": "전월(9월)과 동일 · 8월~10월 참고 중앙값 3,497만 원(4건)",
            "tone": "positive"
          },
          "series": [
            {
              "label": "6월",
              "primaryValue": 1,
              "displayPrimary": "1건",
              "displaySecondary": "표본 부족"
            },
            {
              "label": "7월",
              "primaryValue": 4,
              "secondaryValue": 1511,
              "displayPrimary": "4건",
              "displaySecondary": "1,511만"
            },
            {
              "label": "8월",
              "primaryValue": 2,
              "displayPrimary": "2건",
              "displaySecondary": "표본 부족"
            },
            {
              "label": "9월",
              "primaryValue": 1,
              "displayPrimary": "1건",
              "displaySecondary": "표본 부족"
            },
            {
              "label": "10월",
              "primaryValue": 1,
              "displayPrimary": "1건",
              "displaySecondary": "표본 부족"
            },
            {
              "label": "11월(잠정)",
              "primaryValue": 0,
              "displayPrimary": "표본 없음"
            }
          ],
          "buyerImplication": "분당·판교 일반 통건물(5억 이상) 실거래가 10월 마감 기준 1건 체결되었습니다. 표본이 적어 거래 건물의 입지·규모에 따라 월별 중앙값 변동이 클 수 있으며, 3건 미만 월은 중앙값을 표시하지 않습니다. 최근 3개월(8월~10월) 통합 표본 기준 참고 중앙값 3,497만 원(4건)을 함께 참고할 수 있습니다.",
          "isPlaceholder": false,
          "sourceMode": "public_db"
        },
        {
          "id": "bundang_pangyo-bok_loan_rate_cap_spread",
          "regionKey": "bundang_pangyo",
          "regionLabel": "한국은행 공식 금리",
          "chartType": "bok_loan_rate_cap_spread",
          "title": "기업 신규 대출금리(전국)와 동월 기준금리 추이",
          "subtitle": "한국은행 예금은행 기업대출금리(신규취급액, 연 %) 6개월 공식 추이 · 동월 기준금리 계단선 비교",
          "authorityLabel": "한국은행 ECOS 예금은행 기업대출금리(26.10 잠정치) | 한은 기준금리(26.10 연 3.00% · 2026.11.26 연 3.25% 인상분 미반영)",
          "asOf": "26.10",
          "unit": "%",
          "secondaryUnit": "동월 기준금리",
          "highlightMetric": {
            "label": "기업대출금리(26.10 잠정) · 10월 기준금리",
            "value": "대출 연 4.55% · 10월 기준금리 연 3.00%",
            "deltaText": "전월(26.09) 대비 +0.06%p · 동월 기준금리 대비 +1.55%p · 11.26 인상(연 3.25%) 반영 전",
            "tone": "neutral"
          },
          "series": [
            {
              "label": "26.05",
              "primaryValue": 4.13,
              "secondaryValue": 2.5,
              "displayPrimary": "연 4.13%",
              "displaySecondary": "기준 연 2.50%"
            },
            {
              "label": "26.06",
              "primaryValue": 4.27,
              "secondaryValue": 2.5,
              "displayPrimary": "연 4.27%",
              "displaySecondary": "기준 연 2.50%"
            },
            {
              "label": "26.07",
              "primaryValue": 4.2,
              "secondaryValue": 2.75,
              "displayPrimary": "연 4.20%",
              "displaySecondary": "기준 연 2.75%"
            },
            {
              "label": "26.08",
              "primaryValue": 4.3,
              "secondaryValue": 3,
              "displayPrimary": "연 4.30%",
              "displaySecondary": "기준 연 3.00%"
            },
            {
              "label": "26.09",
              "primaryValue": 4.49,
              "secondaryValue": 3,
              "displayPrimary": "연 4.49%",
              "displaySecondary": "기준 연 3.00%"
            },
            {
              "label": "26.10",
              "primaryValue": 4.55,
              "secondaryValue": 3,
              "displayPrimary": "연 4.55%",
              "displaySecondary": "기준 연 3.00%"
            }
          ],
          "referenceLine": {
            "label": "동월 한은 기준금리 계단선 (연 2.50→3.00%)",
            "value": 3,
            "displayValue": "연 2.50→3.00%"
          },
          "buyerImplication": "예금은행 신규 기업대출금리(잠정)가 26.05 연 4.13%에서 26.10 연 4.55%로 0.42%p 올라, 10월 당시 한국은행 기준금리(연 3.00%)보다 1.55%p 높았습니다. 11월 26일 인상된 기준금리(연 3.25%)는 아직 반영 전이므로, 만기를 앞둔 건물주는 금융사별 차환 금리와 고정·변동 선택, 일부 상환 여부를 미리 점검해 보시길 권합니다.",
          "isPlaceholder": false,
          "sourceMode": "public_db"
        }
      ],
      "headline": "분당 공실 4.10%, 역세권 10.91%",
      "briefingBody": "• 분당·판교 통건물 10월 거래는 1건이고, 8~10월 4건의 평당가는 참고용입니다.\n• 10월 신규 기업대출금리 연 4.55%는 11월 기준금리 인상이 반영되기 전 잠정 수치입니다.\n• 한국부동산원에 따르면 2026년 3분기 서울 오피스 공실률은 5.38%입니다.",
      "unitIssues": [
        {
          "id": "pub-rone-office-bbd-2026 Q3",
          "title": "분당역세권 오피스 공실, 권역 내 높은 수준",
          "brief": "한국부동산원은 2026년 3분기 분당·판교 오피스 공실률 4.10%, 분당역세권 10.91%로 집계했습니다. 보유 건물 임차인의 계약 만기와 재계약 의사를 미리 확인해 유지 전략을 세우는 일이 먼저입니다.",
          "memoTone": "sky",
          "channel": "real_estate",
          "topic": "rental",
          "sentiment": "bearish",
          "sources": [
            "공공데이터 분석 · 한국부동산원 R-ONE"
          ],
          "publishedAt": "2026-12-15T09:00:00+09:00",
          "publishedAtYmd": "2026-12-15",
          "articleCount": 2,
          "eventClusterId": "evt_c2f3401d947f0a"
        },
        {
          "id": "38e2168b-9cc9-4403-b3ca-b8418ca33eb8",
          "title": "11월 기준금리 인상과 보유 건물 대출 부담",
          "brief": "한국은행은 11월 26일 기준금리를 0.25%p 인상해 연 3.25%로 올렸습니다. 담보대출 만기와 금리 유형, 중도상환 조건을 확인하고 만기가 가까우면 대환 조건도 받아 보실 때입니다.",
          "memoTone": "amber",
          "channel": "economy_finance",
          "topic": "finance",
          "sentiment": "bearish",
          "sources": [
            "경제·업계 보도"
          ],
          "mustCarry": true,
          "url": "https://www.junggi.co.kr/news/articleView.html?idxno=38874",
          "publishedAt": "2026-12-14T03:14:00+00:00",
          "publishedAtYmd": "2026-12-14",
          "articleCount": 1,
          "eventClusterId": "evt_7c4e43037bc2ab"
        },
        {
          "id": "4218a4b5-e65f-43df-95a5-a2637a314dc2",
          "title": "상속·증여세, 총조세 대비 비중 1위",
          "brief": "12월 14일 보도된 OECD 통계에서 한국의 총조세 대비 상속·증여세 비중은 2.4%로 38개국 중 1위였습니다. 승계를 계획하신다면 증여와 상속을 어떻게 나눌지, 건물 가액을 어떻게 평가받을지 세무사와 상의해 두셔야 합니다.",
          "memoTone": "peach",
          "channel": "tax_wealth",
          "topic": "tax",
          "sentiment": "bearish",
          "sources": [
            "문화일보",
            "경제·업계 보도",
            "헤럴드경제"
          ],
          "url": "https://www.munhwa.com/article/11638620?ref=naver",
          "publishedAt": "2026-12-14T08:19:00+00:00",
          "publishedAtYmd": "2026-12-14",
          "articleCount": 15,
          "eventClusterId": "evt_102b078d442a9c"
        },
        {
          "id": "pub-rone-retail-bbd-2026 Q3",
          "title": "분당·판교 중대형 상가 공실, 서울보다 낮은 수준",
          "brief": "한국부동산원 조사에서 2026년 3분기 중대형 상가 공실률은 분당·판교가 0.60%였고, 서울은 9.90%였습니다. 재계약을 앞두셨다면 상권에서 매출이 탄탄한 업종을 살펴 보유 건물의 임차인 구성을 점검하는 편이 안전합니다.",
          "memoTone": "mint",
          "channel": "commercial_trend",
          "topic": "commercial_trend",
          "sentiment": "bullish",
          "sources": [
            "공공데이터 분석 · 한국부동산원 R-ONE"
          ],
          "publishedAt": "2026-12-15T09:00:00+09:00",
          "publishedAtYmd": "2026-12-15",
          "articleCount": 2,
          "eventClusterId": "evt_fd33bc07724d0f"
        }
      ],
      "selectedDeals": [],
      "dealComments": {},
      "clusterUsedFallback": false,
      "modelSlug": "gpt-6.1-terra",
      "latencyMs": 156031,
      "warnings": [],
      "oracles": [
        {
          "id": "NL-OR-01",
          "label": "실수집 뉴스 + 실 LLM 클러스터링 직출 · 채널 비중복",
          "passed": true,
          "detail": "gpt-6.1-terra 실시간 생성 · 이슈 4건(3~5건 가변허용) (156031ms)",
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
