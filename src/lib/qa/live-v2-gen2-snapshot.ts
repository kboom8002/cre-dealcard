/**
 * @file src/lib/qa/live-v2-gen2-snapshot.ts
 * @description Live Pipeline v2 Cold Holdout(미지 14종) 정식 스냅샷 SSOT (자동 생성 — 수동 편집 금지).
 */
import type { Live14CaseShowcaseDataset } from "./live-14case-showcase-types";

export const LIVE_V2_GEN2_SHOWCASE_DATASET: Live14CaseShowcaseDataset = {
  "generatedAt": "2026-12-14T14:32:57.981Z",
  "generatorCommand": "npx tsx scripts/qa/generate-live-v2-holdout-showcase.ts",
  "modelSlug": "gpt-6.1-terra",
  "liveNewsFetchedCount": 98,
  "naverApiCount": 3,
  "rssCount": 3,
  "dbPoolCount": 92,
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
          "publishedAt": "2026-12-14T09:00:00+09:00",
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
              "source": "매일경제 경제",
              "url": "https://www.mk.co.kr/news/economy/12233235"
            },
            {
              "source": "문화일보",
              "url": "https://www.munhwa.com/article/11638620?ref=naver"
            },
            {
              "source": "이데일리",
              "url": "https://www.edaily.co.kr/News/Read?newsId=01722006645678520&mediaCodeNo=257&utm_source=naver&utm_medium=referral&utm_campaign=news_syndication&utm_content=original_article"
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
              "url": "https://www.mk.co.kr/news/economy/12233054"
            }
          ]
        },
        {
          "id": "pub-bok-curve-202610",
          "title": "기업 신규 대출금리(잠정) 연 4.55% · 국고채 3년물 연 3.68%",
          "summary": "한국은행 ECOS 공식 통계 기준 2026년 10월 예금은행 신규 기업대출금리(잠정)는 연 4.55%(전월 대비 +0.06%p)를 기록했습니다. 2026년 11월 국고채 3년물은 연 3.68%, 회사채(AA- 3년)는 연 4.36%, 한은 기준금리는 연 3.25%로 상업용 빌딩 담보대출 조달 비용 부담이 이어지고 있습니다.",
          "source": "공공데이터 분석 · 한국은행 ECOS",
          "publishedAt": "2026-12-14T09:00:00+09:00",
          "channel": "economy_finance",
          "fetchOrigin": "supabase_db"
        },
        {
          "id": "pub-bok-bond-spread-2026-11",
          "title": "국고채 3년물 연 3.68%·회사채(AA-) 연 4.36%, 고정금리 조달 부담",
          "summary": "한국은행 ECOS 공식 시장금리 기준 2026년 11월 국고채 3년물은 연 3.68%(전월 대비 -0.18%p), 국고채 10년물은 연 3.90%, 회사채(AA- 3년)는 연 4.36%, CD(91일)는 연 3.37%로 집계됐습니다. 채권금리 흐름은 상업용 빌딩 고정·혼합형 담보대출 가산금리와 차환 조건에 직접 반영됩니다.",
          "source": "공공데이터 분석 · 한국은행 ECOS",
          "publishedAt": "2026-12-14T09:00:00+09:00",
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
      "headline": "테헤란로 대비 논현·도산 오피스 공실",
      "briefingBody": "• 3분기 오피스 공실률은 테헤란로 3.90%, 논현·도산대로 9.28%입니다.\n• 상속·증여세의 총조세 대비 비중은 2.4%로 경제협력개발기구 1위입니다.\n• 인수 대출의 예상 이자와 월세 수입을 비교하고 공실 기간 운영자금도 따져야 합니다.",
      "unitIssues": [
        {
          "id": "pub-rone-office-gbd-2026 Q3",
          "title": "테헤란로 3.90% 대비 논현·도산 9.28% 공실률",
          "brief": "한국부동산원의 2026년 3분기 오피스 공실률은 테헤란로 3.90%, 논현·도산대로 9.28%입니다. 강남권 오피스를 검토할 때는 대로와 업무지구 인접 여부에 따라 공실률을 구분해 비교해야 합니다.",
          "memoTone": "sky",
          "channel": "real_estate",
          "topic": "rental",
          "sentiment": "neutral",
          "sources": [
            "공공데이터 분석 · 한국부동산원 R-ONE"
          ],
          "publishedAt": "2026-12-14T09:00:00+09:00",
          "publishedAtYmd": "2026-12-14",
          "articleCount": 2,
          "eventClusterId": "evt_10cecfd225b11b"
        },
        {
          "id": "38e2168b-9cc9-4403-b3ca-b8418ca33eb8",
          "title": "기준금리 인상, 꼬마빌딩 월세와 이자 부담",
          "brief": "한국은행의 기준금리가 연 3.25%로 오른 가운데 꼬마빌딩의 월세 수입으로 이자 부담을 감당할 수 있을지가 쟁점입니다. 인수 대출을 검토할 때 월세 수입과 예상 이자액을 비교하고 공실 기간 운영자금도 함께 따져야 합니다.",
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
          "title": "상속·증여세 비중 1위, 보유세 비중 12위",
          "brief": "OECD의 한국 총조세 대비 상속·증여세 비중은 2.4%로 1위, 부동산 보유세는 3.5%로 38개국 중 12위입니다. 사옥 인수와 향후 승계를 함께 고려한다면 상속·증여세와 부동산 보유세 부담을 각각 따져야 합니다.",
          "memoTone": "peach",
          "channel": "tax_wealth",
          "topic": "tax",
          "sentiment": "bearish",
          "sources": [
            "문화일보",
            "매일경제 경제",
            "이데일리"
          ],
          "url": "https://www.munhwa.com/article/11638620?ref=naver",
          "publishedAt": "2026-12-14T08:19:00+00:00",
          "publishedAtYmd": "2026-12-14",
          "articleCount": 17,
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
        "DC-GEN2-01": "대치동 역세권 코너 빌딩입니다. 1층 리테일과 상층 학원·의원으로 지상 전 층이 임차돼 있으며, 월 임대료는 3,400만원대이고 자주식 주차 6대를 갖췄습니다.",
        "DC-GEN2-03": "반포동 대로변 사옥형 빌딩입니다. 4~7층은 잔금일 명도 조건으로 사옥 사용이 가능하며, 1~3층 병의원·약국 합산 월 임대료는 현재 2,400만원대입니다."
      },
      "clusterUsedFallback": false,
      "modelSlug": "gpt-6.1-terra",
      "latencyMs": 52364,
      "warnings": [],
      "oracles": [
        {
          "id": "NL-OR-01",
          "label": "실수집 뉴스 + 실 LLM 클러스터링 직출 · 채널 비중복",
          "passed": true,
          "detail": "gpt-6.1-terra 실시간 생성 · 이슈 3건(2~3건 가변허용) (52364ms)",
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
          "publishedAt": "2026-12-14T09:00:00+09:00",
          "channel": "commercial_trend",
          "fetchOrigin": "supabase_db"
        },
        {
          "id": "pub-bok-curve-202610",
          "title": "기업 신규 대출금리(잠정) 연 4.55% · 국고채 3년물 연 3.68%",
          "summary": "한국은행 ECOS 공식 통계 기준 2026년 10월 예금은행 신규 기업대출금리(잠정)는 연 4.55%(전월 대비 +0.06%p)를 기록했습니다. 2026년 11월 국고채 3년물은 연 3.68%, 회사채(AA- 3년)는 연 4.36%, 한은 기준금리는 연 3.25%로 상업용 빌딩 담보대출 조달 비용 부담이 이어지고 있습니다.",
          "source": "공공데이터 분석 · 한국은행 ECOS",
          "publishedAt": "2026-12-14T09:00:00+09:00",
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
            }
          ]
        },
        {
          "id": "pub-rone-retail-mapo-2026 Q3",
          "title": "마포권 중대형 상가 공실 격차, 망원 1.25%·연남 5.61% 대비 신촌 12.33%",
          "summary": "한국부동산원 R-ONE 2026년 3분기 중대형 상가 공실률 기준 망원역(1.25%)·동교·연남(5.61%)·홍대·합정(8.39%)은 서울 평균(9.90%)보다 낮았으나, 인접 신촌·이대는 12.33%로 높아 같은 마포·서북권에서도 골목별 공실 격차가 큽니다.",
          "source": "공공데이터 분석 · 한국부동산원 R-ONE",
          "publishedAt": "2026-12-14T09:00:00+09:00",
          "channel": "commercial_trend",
          "fetchOrigin": "supabase_db"
        },
        {
          "id": "pub-rone-retail-ys-sp-2026 Q3",
          "title": "잠실·송파 상가 공실 16.05%·용산 14.15%, 서울 평균 상회",
          "summary": "한국부동산원 R-ONE 2026년 3분기 중대형 상가 공실률은 잠실·송파 16.05%, 용산역 14.15%, 이태원 14.60%로 서울 평균(9.90%)을 웃돌았습니다. 강동 천호는 9.49%로 서울 평균과 비슷한 수준을 유지했습니다.",
          "source": "공공데이터 분석 · 한국부동산원 R-ONE",
          "publishedAt": "2026-12-14T09:00:00+09:00",
          "channel": "commercial_trend",
          "fetchOrigin": "supabase_db"
        },
        {
          "id": "pub-bok-bond-spread-2026-11",
          "title": "국고채 3년물 연 3.68%·회사채(AA-) 연 4.36%, 고정금리 조달 부담",
          "summary": "한국은행 ECOS 공식 시장금리 기준 2026년 11월 국고채 3년물은 연 3.68%(전월 대비 -0.18%p), 국고채 10년물은 연 3.90%, 회사채(AA- 3년)는 연 4.36%, CD(91일)는 연 3.37%로 집계됐습니다. 채권금리 흐름은 상업용 빌딩 고정·혼합형 담보대출 가산금리와 차환 조건에 직접 반영됩니다.",
          "source": "공공데이터 분석 · 한국은행 ECOS",
          "publishedAt": "2026-12-14T09:00:00+09:00",
          "channel": "economy_finance",
          "fetchOrigin": "supabase_db"
        }
      ],
      "monthlyCharts": [],
      "headline": "성수·천호 중대형 상가 공실 격차",
      "briefingBody": "• 3분기 중대형 상가 공실률은 성수 4.37%, 천호 9.49%입니다.\n• 10월 신규 기업대출금리(잠정)는 전월보다 0.06%p 올랐습니다.\n• 성수·마포·강동 건물주는 임차 계약과 대출 만기를 함께 살펴야 합니다.",
      "unitIssues": [
        {
          "id": "pub-rone-retail-seongsu-contrast-2026 Q3",
          "title": "성수 4.37% 대비 천호 9.49%, 중대형 상가 공실 격차",
          "brief": "한국부동산원의 2026년 3분기 중대형 상가 공실률은 성수 4.37%, 천호 9.49%, 홍대·합정 8.39%입니다. 건물주는 계약 만기와 갱신요구권 행사 기간을 확인해 임차인과 사전 협의하고 공실에 대비해야 합니다.",
          "memoTone": "mint",
          "channel": "commercial_trend",
          "topic": "commercial_trend",
          "sentiment": "bearish",
          "sources": [
            "공공데이터 분석 · 한국부동산원 R-ONE"
          ],
          "publishedAt": "2026-12-14T09:00:00+09:00",
          "publishedAtYmd": "2026-12-14",
          "articleCount": 2,
          "eventClusterId": "evt_5b84dabe7db1fb"
        },
        {
          "id": "pub-bok-curve-202610",
          "title": "신규 기업대출금리 연 4.55%, 전월보다 상승",
          "brief": "한국은행의 2026년 10월 예금은행 신규 기업대출금리(잠정)는 전월보다 0.06%p 오른 연 4.55%입니다. 건물주는 대출 만기와 차환 조건을 확인하고 적용 금리에 따른 이자 부담을 임대 수입에 비춰 따져야 합니다.",
          "memoTone": "amber",
          "channel": "economy_finance",
          "topic": "rate",
          "sentiment": "bearish",
          "sources": [
            "공공데이터 분석 · 한국은행 ECOS"
          ],
          "publishedAt": "2026-12-14T09:00:00+09:00",
          "publishedAtYmd": "2026-12-14",
          "articleCount": 2,
          "eventClusterId": "evt_234d9c8bb64ffd"
        },
        {
          "id": "c5d5f83f-67b4-4378-8aa8-8e9177f58fae",
          "title": "서울 오피스빌딩 거래액 전월 약 12배, 한 건이 48%",
          "brief": "부동산플래닛 집계에서 10월 서울 오피스빌딩 거래액은 전월의 약 12배인 8,815억 원으로, 삼성동 브이플렉스 거래가 이 중 48%를 차지했습니다. 건물주는 대형 거래의 영향을 감안해 인근 통건물 실거래가와 보유 건물의 개별 거래 조건을 따져야 합니다.",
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
      "latencyMs": 31468,
      "warnings": [],
      "oracles": [
        {
          "id": "NL-OR-01",
          "label": "실수집 뉴스 + 실 LLM 클러스터링 직출 · 채널 비중복",
          "passed": true,
          "detail": "gpt-6.1-terra 실시간 생성 · 이슈 3건(2~3건 가변허용) (31468ms)",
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
          "publishedAt": "2026-12-14T09:00:00+09:00",
          "channel": "real_estate",
          "fetchOrigin": "supabase_db"
        },
        {
          "id": "pub-rone-small-rent-ybd-2026 Q3",
          "title": "여의도 오피스 임대지수(100.58) 강세·영등포·여의도 소규모 상가 공실(8.06%) 평균 상회",
          "summary": "한국부동산원 R-ONE 2026년 3분기 조사에서 영등포·여의도 소규모 상가 공실률은 8.06%로 서울 평균(6.58%)을 웃돌아 부담이 커졌습니다. 반면 같은 분기 여의도 오피스 임대가격지수는 100.58로 서울 평균(100.30)을 앞서 강세를 보이며 자산 유형별 온도차가 엇갈렸습니다.",
          "source": "공공데이터 분석 · 한국부동산원 R-ONE",
          "publishedAt": "2026-12-14T13:52:31.137Z",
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
              "source": "매일경제 경제",
              "url": "https://www.mk.co.kr/news/economy/12233235"
            },
            {
              "source": "문화일보",
              "url": "https://www.munhwa.com/article/11638620?ref=naver"
            },
            {
              "source": "이데일리",
              "url": "https://www.edaily.co.kr/News/Read?newsId=01722006645678520&mediaCodeNo=257&utm_source=naver&utm_medium=referral&utm_campaign=news_syndication&utm_content=original_article"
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
              "url": "https://www.mk.co.kr/news/economy/12233054"
            }
          ]
        },
        {
          "id": "pub-rone-retail-ys-sp-2026 Q3",
          "title": "잠실·송파 상가 공실 16.05%·용산 14.15%, 서울 평균 상회",
          "summary": "한국부동산원 R-ONE 2026년 3분기 중대형 상가 공실률은 잠실·송파 16.05%, 용산역 14.15%, 이태원 14.60%로 서울 평균(9.90%)을 웃돌았습니다. 강동 천호는 9.49%로 서울 평균과 비슷한 수준을 유지했습니다.",
          "source": "공공데이터 분석 · 한국부동산원 R-ONE",
          "publishedAt": "2026-12-14T09:00:00+09:00",
          "channel": "commercial_trend",
          "fetchOrigin": "supabase_db"
        },
        {
          "id": "pub-bok-curve-202610",
          "title": "기업 신규 대출금리(잠정) 연 4.55% · 국고채 3년물 연 3.68%",
          "summary": "한국은행 ECOS 공식 통계 기준 2026년 10월 예금은행 신규 기업대출금리(잠정)는 연 4.55%(전월 대비 +0.06%p)를 기록했습니다. 2026년 11월 국고채 3년물은 연 3.68%, 회사채(AA- 3년)는 연 4.36%, 한은 기준금리는 연 3.25%로 상업용 빌딩 담보대출 조달 비용 부담이 이어지고 있습니다.",
          "source": "공공데이터 분석 · 한국은행 ECOS",
          "publishedAt": "2026-12-14T09:00:00+09:00",
          "channel": "economy_finance",
          "fetchOrigin": "supabase_db"
        },
        {
          "id": "pub-bok-bond-spread-2026-11",
          "title": "국고채 3년물 연 3.68%·회사채(AA-) 연 4.36%, 고정금리 조달 부담",
          "summary": "한국은행 ECOS 공식 시장금리 기준 2026년 11월 국고채 3년물은 연 3.68%(전월 대비 -0.18%p), 국고채 10년물은 연 3.90%, 회사채(AA- 3년)는 연 4.36%, CD(91일)는 연 3.37%로 집계됐습니다. 채권금리 흐름은 상업용 빌딩 고정·혼합형 담보대출 가산금리와 차환 조건에 직접 반영됩니다.",
          "source": "공공데이터 분석 · 한국은행 ECOS",
          "publishedAt": "2026-12-14T09:00:00+09:00",
          "channel": "economy_finance",
          "fetchOrigin": "supabase_db"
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
          "id": "cdd2c9b1-6cb9-43b1-af1a-553bc84cd99e",
          "title": "힘 빠진 신촌, 알짜 건물도 줄줄이 경매…4번 유찰 끝 '반값 낙찰'",
          "summary": "한국부동산원 통계에 따르면 올해 3분기 신촌·이대 소규모 상가 공실률은 22.4%로 집계됐다. 2024년 3분기(9.5%)와 비교하면 2년 만에 약 2.4배로 늘었다. 서울시 전체 평균(6.6%)보다 3배 넘게 높았다. 연세대 신입생들이...",
          "source": "뉴스1",
          "url": "https://www.news1.kr/realestate/general/6383039",
          "publishedAt": "2026-12-10T20:05:00+00:00",
          "channel": "real_estate",
          "fetchOrigin": "supabase_db",
          "clusterSources": [
            {
              "source": "뉴스1",
              "url": "https://www.news1.kr/realestate/general/6383039"
            }
          ]
        }
      ],
      "monthlyCharts": [],
      "headline": "여의도 오피스 공실률 서울 최저",
      "briefingBody": "• 여의도 오피스 공실률은 서울 평균을 밑돌며 서울 최저를 기록했습니다.\n• 영등포역 중대형 상가 공실률은 17.45%로 오피스와 대비됩니다.\n• 잠실·송파 중대형 상가는 공실 기간 이자와 운영자금을 따져야 합니다.",
      "unitIssues": [
        {
          "id": "pub-rone-office-ybd-2026 Q3",
          "title": "여의도 오피스 공실 1.19%, 서울 평균 5.38%",
          "brief": "한국부동산원의 2026년 3분기 조사에서 여의도 오피스 공실률은 1.19%로 서울 평균 5.38%를 밑돌았습니다. 여의도와 영등포·당산 오피스는 권역별 공실률과 공실 기간의 대출 이자를 나눠 따져야 합니다.",
          "memoTone": "sky",
          "channel": "real_estate",
          "topic": "rental",
          "sentiment": "neutral",
          "sources": [
            "공공데이터 분석 · 한국부동산원 R-ONE"
          ],
          "publishedAt": "2026-12-14T09:00:00+09:00",
          "publishedAtYmd": "2026-12-14",
          "articleCount": 2,
          "eventClusterId": "evt_ce15300619b2d3"
        },
        {
          "id": "38e2168b-9cc9-4403-b3ca-b8418ca33eb8",
          "title": "기준금리 연 3.25%로 인상, 인수 대출 이자 부담",
          "brief": "한국은행은 지난 11월 기준금리를 연 3.25%로 올렸고, 빌딩 임대료 대비 이자 부담이 쟁점입니다. 인수 대출 조건을 검토할 때 임대료 수입과 공실 기간에 필요한 이자·운영자금을 함께 계산해야 합니다.",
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
          "title": "상속·증여세 비중 1위, 부동산 보유세는 12위",
          "brief": "OECD에 따르면 한국의 총조세 대비 상속·증여세 비중은 2.4%로 1위, 부동산 보유세는 3.5%로 38개국 중 12위입니다. 상속·증여를 고려하는 대표님은 법인과 공동명의별 승계 구조를 전문가와 함께 비교해야 합니다.",
          "memoTone": "peach",
          "channel": "tax_wealth",
          "topic": "tax",
          "sentiment": "bearish",
          "sources": [
            "문화일보",
            "매일경제 경제",
            "이데일리"
          ],
          "url": "https://www.munhwa.com/article/11638620?ref=naver",
          "publishedAt": "2026-12-14T08:19:00+00:00",
          "publishedAtYmd": "2026-12-14",
          "articleCount": 17,
          "eventClusterId": "evt_102b078d442a9c"
        },
        {
          "id": "pub-rone-retail-ys-sp-2026 Q3",
          "title": "잠실·송파 중대형 상가 공실 16.05%, 서울 평균 상회",
          "brief": "한국부동산원의 2026년 3분기 중대형 상가 공실률은 잠실·송파 16.05%, 용산역 14.15%로 서울 평균 9.90%를 웃돌았습니다. 중대형 상가는 권역별 공실률을 비교하고 새 임차인을 구할 때까지 필요한 운영자금을 계산해야 합니다.",
          "memoTone": "mint",
          "channel": "commercial_trend",
          "topic": "commercial_trend",
          "sentiment": "bearish",
          "sources": [
            "공공데이터 분석 · 한국부동산원 R-ONE"
          ],
          "publishedAt": "2026-12-14T09:00:00+09:00",
          "publishedAtYmd": "2026-12-14",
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
        "DC-GEN2-05": "전 층 명도를 마쳐 잔금 후 바로 사옥으로 입주할 수 있는 한남동 빌딩입니다. 지하철역 도보 5분 거리이며 승강기와 자주식 주차 8대를 갖췄습니다.",
        "DC-GEN2-06": "역세권 대로변 코너 빌딩으로 1층 금융기관과 상층부 법무·세무법인이 입주해 있습니다. 제공 자료상 월 임대료는 4,900만원대이며, 지하층 임대 현황과 계약 만기는 추가 확인이 필요합니다.",
        "DC-GEN2-07": "금융사·대기업 계열사가 지상층에 입주한 여의도권 대로변 오피스입니다. 월 임대료는 1억원대이고 지하층 임대 현황은 미확인이며, 상세 자료는 비밀유지계약(CA) 체결 후 드립니다."
      },
      "clusterUsedFallback": false,
      "modelSlug": "gpt-6.1-terra",
      "latencyMs": 55806,
      "warnings": [],
      "oracles": [
        {
          "id": "NL-OR-01",
          "label": "실수집 뉴스 + 실 LLM 클러스터링 직출 · 채널 비중복",
          "passed": true,
          "detail": "gpt-6.1-terra 실시간 생성 · 이슈 4건(3~5건 가변허용) (55806ms)",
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
          "publishedAt": "2026-12-14T09:00:00+09:00",
          "channel": "commercial_trend",
          "fetchOrigin": "supabase_db"
        },
        {
          "id": "pub-bok-curve-202610",
          "title": "기업 신규 대출금리(잠정) 연 4.55% · 국고채 3년물 연 3.68%",
          "summary": "한국은행 ECOS 공식 통계 기준 2026년 10월 예금은행 신규 기업대출금리(잠정)는 연 4.55%(전월 대비 +0.06%p)를 기록했습니다. 2026년 11월 국고채 3년물은 연 3.68%, 회사채(AA- 3년)는 연 4.36%, 한은 기준금리는 연 3.25%로 상업용 빌딩 담보대출 조달 비용 부담이 이어지고 있습니다.",
          "source": "공공데이터 분석 · 한국은행 ECOS",
          "publishedAt": "2026-12-14T09:00:00+09:00",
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
          "publishedAt": "2026-12-14T09:00:00+09:00",
          "channel": "commercial_trend",
          "fetchOrigin": "supabase_db"
        },
        {
          "id": "pub-bok-bond-spread-2026-11",
          "title": "국고채 3년물 연 3.68%·회사채(AA-) 연 4.36%, 고정금리 조달 부담",
          "summary": "한국은행 ECOS 공식 시장금리 기준 2026년 11월 국고채 3년물은 연 3.68%(전월 대비 -0.18%p), 국고채 10년물은 연 3.90%, 회사채(AA- 3년)는 연 4.36%, CD(91일)는 연 3.37%로 집계됐습니다. 채권금리 흐름은 상업용 빌딩 고정·혼합형 담보대출 가산금리와 차환 조건에 직접 반영됩니다.",
          "source": "공공데이터 분석 · 한국은행 ECOS",
          "publishedAt": "2026-12-14T09:00:00+09:00",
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
          "id": "cdd2c9b1-6cb9-43b1-af1a-553bc84cd99e",
          "title": "힘 빠진 신촌, 알짜 건물도 줄줄이 경매…4번 유찰 끝 '반값 낙찰'",
          "summary": "한국부동산원 통계에 따르면 올해 3분기 신촌·이대 소규모 상가 공실률은 22.4%로 집계됐다. 2024년 3분기(9.5%)와 비교하면 2년 만에 약 2.4배로 늘었다. 서울시 전체 평균(6.6%)보다 3배 넘게 높았다. 연세대 신입생들이...",
          "source": "뉴스1",
          "url": "https://www.news1.kr/realestate/general/6383039",
          "publishedAt": "2026-12-10T20:05:00+00:00",
          "channel": "real_estate",
          "fetchOrigin": "supabase_db",
          "clusterSources": [
            {
              "source": "뉴스1",
              "url": "https://www.news1.kr/realestate/general/6383039"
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
              "source": "매일경제",
              "url": "https://www.mk.co.kr/article/12233360"
            }
          ]
        }
      ],
      "monthlyCharts": [],
      "headline": "성수 대비 홍대·합정 중대형 상가 공실 부담",
      "briefingBody": "• 중대형 상가 공실률은 성수 4.37%, 홍대·합정 8.39%입니다.\n• 신규 기업대출금리(잠정)는 10월 연 4.55%로 전월보다 올랐습니다.\n• 성수·홍대·합정의 건물별 공실과 인수 대출 이자를 함께 따져야 합니다.",
      "unitIssues": [
        {
          "id": "pub-rone-retail-seongsu-contrast-2026 Q3",
          "title": "성수 4.37% 대비 홍대·합정 공실 8.39%",
          "brief": "한국부동산원의 2026년 3분기 중대형 상가 공실률은 성수(뚝섬) 4.37%, 홍대·합정 8.39%입니다. 검토 건물 주변의 공실과 임대료를 권역별로 비교하고 공실 기간의 대출 이자도 계산해야 합니다.",
          "memoTone": "mint",
          "channel": "commercial_trend",
          "topic": "commercial_trend",
          "sentiment": "bearish",
          "sources": [
            "공공데이터 분석 · 한국부동산원 R-ONE"
          ],
          "publishedAt": "2026-12-14T09:00:00+09:00",
          "publishedAtYmd": "2026-12-14",
          "articleCount": 2,
          "eventClusterId": "evt_0696ea0a54d0a1"
        },
        {
          "id": "pub-bok-curve-202610",
          "title": "신규 기업대출금리 연 4.55%, 인수 자금 부담",
          "brief": "한국은행의 2026년 10월 예금은행 신규 기업대출금리(잠정)는 연 4.55%로 전월 대비 0.06%p 올랐습니다. 인수 대출의 금리 조건과 자기자본 비중을 달리 적용해 공실 기간까지 감당할 자금을 계산해야 합니다.",
          "memoTone": "amber",
          "channel": "economy_finance",
          "topic": "rate",
          "sentiment": "bearish",
          "sources": [
            "공공데이터 분석 · 한국은행 ECOS"
          ],
          "publishedAt": "2026-12-14T09:00:00+09:00",
          "publishedAtYmd": "2026-12-14",
          "articleCount": 2,
          "eventClusterId": "evt_234d9c8bb64ffd"
        },
        {
          "id": "0c77e8d1-cbe8-4299-96e9-33d023947caf",
          "title": "5년 세수 11조7,427억 원 순증 추계",
          "brief": "2027~2031년 개정세법 세수는 11조7,427억 원 순증하며 종부세는 10.5조 원 늘고 소득·법인세는 6조 원 줄 것으로 추계됐습니다. 보유 기간 종합부동산세 부담과 명의에 따른 세금 차이를 비교해 인수 자금 계획에 반영해야 합니다.",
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
          "id": "1c6dc45b-520d-42a7-912b-a147c181c8cc",
          "title": "성수동 11층 업무시설 조건부 가결, 용적률 560%",
          "brief": "서울시는 성수동2가에 용적률 560%를 적용하는 11층 업무시설 계획을 조건부 가결했습니다. 인근 사옥을 검토할 때 해당 계획의 가결 조건과 주변 업무시설 공급이 임차 수요에 미칠 영향을 따져야 합니다.",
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
        "DC-GEN2-02": "2020년대에 외관 리모델링을 마친 역세권 준주거 서교동 빌딩입니다. 현재 2층은 공실이고 임대 중인 층 월세는 2,100만원대로, 공실 비용을 감안해도 2층 임대 여지가 열려 있습니다."
      },
      "clusterUsedFallback": false,
      "modelSlug": "gpt-6.1-terra",
      "latencyMs": 41312,
      "warnings": [],
      "oracles": [
        {
          "id": "NL-OR-01",
          "label": "실수집 뉴스 + 실 LLM 클러스터링 직출 · 채널 비중복",
          "passed": true,
          "detail": "gpt-6.1-terra 실시간 생성 · 이슈 4건(3~5건 가변허용) (41312ms)",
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
          "id": "pub-bok-bond-spread-2026-11",
          "title": "국고채 3년물 연 3.68%·회사채(AA-) 연 4.36%, 고정금리 조달 부담",
          "summary": "한국은행 ECOS 공식 시장금리 기준 2026년 11월 국고채 3년물은 연 3.68%(전월 대비 -0.18%p), 국고채 10년물은 연 3.90%, 회사채(AA- 3년)는 연 4.36%, CD(91일)는 연 3.37%로 집계됐습니다. 채권금리 흐름은 상업용 빌딩 고정·혼합형 담보대출 가산금리와 차환 조건에 직접 반영됩니다.",
          "source": "공공데이터 분석 · 한국은행 ECOS",
          "publishedAt": "2026-12-14T09:00:00+09:00",
          "channel": "economy_finance",
          "fetchOrigin": "supabase_db"
        },
        {
          "id": "e73ee69f-9c8f-417c-bb80-75f351556bcf",
          "title": "2026 종부세, 세율은 그대로인데 왜 늘었을까? 공시가격부터 납부 지원까지 - 영상 | 멀티미디어",
          "summary": "정책브리핑 세제·금융의 영상은 2026년 종부세 세율이 그대로인데도 세 부담이 늘어난 배경과 공시가격, 납부 지원을 다룹니다.",
          "source": "정책브리핑 세제·금융 공식",
          "url": "https://news.google.com/rss/articles/CBMibEFVX3lxTE9MNVdzX3ZFOXpRUFRuTXdqLUt0Tkdaa0loYWJ1Q2xISngyZ3ctWlVaM0FHLTR5bW5MZzFyLXJoRDYyME5wV0ZQdnhRZGJQaEV1YnhneVVIWm9iVmpkSWdwZ1c2R3l2TkpIbEFzYg?oc=5",
          "publishedAt": "2026-12-10T01:26:23+00:00",
          "channel": "tax_wealth",
          "fetchOrigin": "supabase_db",
          "clusterSources": [
            {
              "source": "정책브리핑 세제·금융 공식",
              "url": "https://news.google.com/rss/articles/CBMibEFVX3lxTE9MNVdzX3ZFOXpRUFRuTXdqLUt0Tkdaa0loYWJ1Q2xISngyZ3ctWlVaM0FHLTR5bW5MZzFyLXJoRDYyME5wV0ZQdnhRZGJQaEV1YnhneVVIWm9iVmpkSWdwZ1c2R3l2TkpIbEFzYg?oc=5"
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
        },
        {
          "id": "1c1c9680-a168-4a6e-969d-4b355750f0a1",
          "title": "휴먼타운 2.0 특별건축구역(중구 신당동 432-173) 관련 서류",
          "summary": "중구 신당동 432-173 일대 약 5만1,448㎡가 휴먼타운 2.0 특별건축구역으로 지정됐습니다. 조경·건폐율·용적률·대지 안의 공지 기준이 조건부 완화되며, 지정 후 3년간 성과를 모니터링해 지속 여부를 결정합니다.",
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
          "summary": "망우동 127-37번지 일대가 휴먼타운 2.0 특별건축구역으로 지정됐습니다. 조경·건폐율·용적률·공지 완화 특례가 적용되며, 3년간 운영한 뒤 평가를 거쳐 지속 여부를 결정합니다.",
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
        },
        {
          "id": "09ae0325-3985-43a9-b56e-0120eb3f5148",
          "title": "용산국제업무지구 AI 스마트도시 아이디어공모전 수상 후보작 공개검증",
          "summary": "서울시, 용산국제업무지구 AI 스마트도시 공모전 13개 후보작 공개검증",
          "source": "서울시 도시계획 공식",
          "url": "https://news.seoul.go.kr/citybuild/archives/544432",
          "publishedAt": "2026-11-28T23:01:02.582046+00:00",
          "channel": "real_estate",
          "fetchOrigin": "supabase_db",
          "clusterSources": [
            {
              "source": "서울시 도시계획 공식",
              "url": "https://news.seoul.go.kr/citybuild/archives/544432"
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
            "deltaText": "기업대출금리가 참고 수익률보다 0.25%p 높음 · 총임대료 기준 당사 예시",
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
      "headline": "영등포 통건물 연면적 평당가 2,165만 원",
      "briefingBody": "• 11월 잠정 영등포구 통건물 연면적 평당가 중앙값은 2,165만 원입니다.\n• 10월 기업대출금리(잠정)는 당사 예시 수익률보다 0.25%p 높습니다.\n• 풍납동 개발계획과 매물별 공시가격을 인수 전에 각각 살펴야 합니다.",
      "unitIssues": [
        {
          "id": "6b98ed2f-c80e-4186-89c0-7d51f549df3b",
          "title": "영등포 통건물 연면적 평당가 2,165만 원, 풍납동 33층",
          "brief": "서울시의 결정·변경안 6건에는 풍납동 33층 아파트가 포함됐으며, 현금 공공기여는 약 1,572억 원입니다. 풍납동 인근 매물은 개발계획의 적용 범위와 용적률, 공공기여 조건을 구분해 검토해야 합니다.",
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
          "id": "pub-bok-bond-spread-2026-11",
          "title": "국고채 3년 연 3.68% · 회사채 연 4.36%, 조달 부담",
          "brief": "한국은행에 따르면 11월 국고채 3년물은 연 3.68%, 회사채 3년물(AA-)은 연 4.36%입니다. 인수 대출의 고정·혼합형 금리와 가산금리를 비교하고 공실 기간의 이자 부담을 따져야 합니다.",
          "memoTone": "amber",
          "channel": "economy_finance",
          "topic": "rate",
          "sentiment": "bearish",
          "sources": [
            "공공데이터 분석 · 한국은행 ECOS"
          ],
          "publishedAt": "2026-12-14T09:00:00+09:00",
          "publishedAtYmd": "2026-12-14",
          "articleCount": 2,
          "eventClusterId": "evt_7ef8688120beec"
        },
        {
          "id": "e73ee69f-9c8f-417c-bb80-75f351556bcf",
          "title": "종합부동산세 세율은 그대로, 공시가격과 보유 부담",
          "brief": "정책브리핑은 2026년 종합부동산세 세율이 그대로인데도 부담이 늘어난 배경과 공시가격, 납부 지원을 다뤘습니다. 인수 전 매물의 공시가격과 보유 주체별 기존 자산을 반영해 종합부동산세 부담을 따져야 합니다.",
          "memoTone": "peach",
          "channel": "tax_wealth",
          "topic": "tax",
          "sentiment": "bearish",
          "sources": [
            "정책브리핑 세제·금융 공식"
          ],
          "url": "https://news.google.com/rss/articles/CBMibEFVX3lxTE9MNVdzX3ZFOXpRUFRuTXdqLUt0Tkdaa0loYWJ1Q2xISngyZ3ctWlVaM0FHLTR5bW5MZzFyLXJoRDYyME5wV0ZQdnhRZGJQaEV1YnhneVVIWm9iVmpkSWdwZ1c2R3l2TkpIbEFzYg?oc=5",
          "publishedAt": "2026-12-10T01:26:23+00:00",
          "publishedAtYmd": "2026-12-10",
          "articleCount": 1,
          "eventClusterId": "evt_5dc35252ffe4f7"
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
        "DC-GEN2-07": "금융사·대기업 계열사가 지상층에 입주한 여의도권 대로변 오피스입니다. 월 임대료는 1억원대이고 지하층 임대 현황은 미확인이며, 상세 자료는 비밀유지계약(CA) 체결 후 드립니다.",
        "DC-GEN2-06": "역세권 대로변 코너 빌딩으로 1층 금융기관과 상층부 법무·세무법인이 입주해 있습니다. 제공 자료상 월 임대료는 4,900만원대이며, 지하층 임대 현황과 계약 만기는 추가 확인이 필요합니다."
      },
      "clusterUsedFallback": false,
      "modelSlug": "gpt-6.1-terra",
      "latencyMs": 78212,
      "warnings": [],
      "oracles": [
        {
          "id": "NL-OR-01",
          "label": "실수집 뉴스 + 실 LLM 클러스터링 직출 · 채널 비중복",
          "passed": true,
          "detail": "gpt-6.1-terra 실시간 생성 · 이슈 3건(3~5건 가변허용) (78212ms)",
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
          "id": "pub-rone-retail-gbd-2026 Q3",
          "title": "강남권 상가 공실 양극화, 압구정 4.87% 대비 청담 26.40%",
          "summary": "한국부동산원 R-ONE 2026년 3분기 임대동향조사에서 서울 중대형 상가 평균 공실률은 9.90%로 집계됐습니다. 강남권 안에서도 강남대로(6.40%)·압구정(4.87%)은 낮은 반면 청담(26.40%)·신사역(17.64%)·도산대로(17.40%)은 17%를 웃돌아 세부 입지별 공실 격차가 뚜렷합니다.",
          "source": "공공데이터 분석 · 한국부동산원 R-ONE",
          "publishedAt": "2026-12-14T09:00:00+09:00",
          "channel": "commercial_trend",
          "fetchOrigin": "supabase_db"
        },
        {
          "id": "pub-bok-owner-longcurve-2026-11",
          "title": "장기 국고채 5년 3.77% · 10년 3.90%, 차환 금리 기준선",
          "summary": "한국은행 ECOS 공식 통계 기준 2026년 11월 국고채 5년물은 연 3.77%, 10년물은 연 3.90%, 단기 CD(91일)는 연 3.37%, 기준금리는 연 3.25%로 집계됐습니다. 장기 채권금리와 단기 조달금리 격차는 빌딩 담보대출 만기 연장 시 고정·변동금리 선택의 핵심 기준입니다.",
          "source": "공공데이터 분석 · 한국은행 ECOS",
          "publishedAt": "2026-12-14T09:00:00+09:00",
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
          "id": "0ce7e88e-0e18-408d-bf7b-9df7502ceb20",
          "title": "명동 월세가 얼마나 비싸길래?… 세계 주요 상권 임대료 9위",
          "summary": "쿠시먼앤드웨이크필드가 발표한 올해 3분기 서울 소매시장 보고서에 따르면 명동과 강남, 홍대, 한남·이태원, 청담, 성수 등 서울 6대 주요 상권의 평균 공실률은 7.1%로 집계됐다. 이는 전 분기보다 1.4%포인트 낮아진...",
          "source": "경제·업계 보도",
          "url": "https://www.ggilbo.com/news/articleView.html?idxno=1194035",
          "publishedAt": "2026-11-22T11:20:00+00:00",
          "channel": "commercial_trend",
          "fetchOrigin": "supabase_db",
          "clusterSources": [
            {
              "source": "경제·업계 보도",
              "url": "https://www.ggilbo.com/news/articleView.html?idxno=1194035"
            },
            {
              "source": "경제·업계 보도",
              "url": "https://www.woodkorea.co.kr/news/articleView.html?idxno=92676"
            },
            {
              "source": "경제·업계 보도",
              "url": "https://www.asiatime.co.kr/article/20261118500348"
            },
            {
              "source": "네이버뉴스",
              "url": "https://www.asiatime.co.kr/article/20261118500348"
            },
            {
              "source": "SedailyRE",
              "url": "https://www.sedaily.com/article/20116037"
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
          "authorityLabel": "국토교통부 실거래가 공개시스템 (성동구(11200)·광진구(11215) 일반 통건물 · 5억 이상 · 해제·지분 제외 · 연면적 평당가 중앙값 · 3건 미만 미산출)",
          "asOf": "2026-10 마감 · 2026-11 신고 집계 중",
          "unit": "건",
          "secondaryUnit": "만원/평",
          "highlightMetric": {
            "label": "10월 마감 실거래 요약",
            "value": "4건 · 연면적 평당가 중앙값 3,529만 원",
            "deltaText": "전월(9월) 대비 -12건 · 11월(잠정) 7건",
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
          "buyerImplication": "성동구 전체(성수동 포함) 일반 통건물(5억 이상) 실거래가 10월 마감 기준 4건 체결되었습니다. 표본이 적어 거래 건물의 입지·규모에 따라 월별 중앙값 변동이 클 수 있으며, 3건 미만 월은 중앙값을 표시하지 않습니다.",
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
            "deltaText": "기업대출금리가 참고 수익률보다 0.35%p 높음 · 총임대료 기준 당사 예시",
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
      "headline": "성동 통건물 연면적 평당가 3,529만원",
      "briefingBody": "• 국토교통부 실거래가 공개시스템 기준 성동구 5억 원 이상 통건물의 월별 거래 건수 추이는 (6월 23건 · 7월 13건 · 8월 17건 · 9월 16건 · 10월 4건 · 11월(잠정) 7건)이며, 10월 연면적 평당가 중앙값은 3,529만 원입니다.\n• 기업대출금리(잠정)는 10월 연 4.55%로 올랐습니다.\n• 건물주는 인근 통건물 거래와 대출 만기별 금리를 함께 따져야 합니다.",
      "unitIssues": [
        {
          "id": "pub-rone-retail-gbd-2026 Q3",
          "title": "압구정 4.87% 대비 청담 26.40%, 중대형 상가 공실 격차",
          "brief": "한국부동산원의 2026년 3분기 중대형 상가 공실률은 압구정 4.87%, 청담 26.40%로 집계됐습니다. 건물주는 계약 만기와 갱신요구권 행사 기간을 확인하고 입지별 공실을 고려해 임차인과 사전 협의해야 합니다.",
          "memoTone": "mint",
          "channel": "commercial_trend",
          "topic": "commercial_trend",
          "sentiment": "bearish",
          "sources": [
            "공공데이터 분석 · 한국부동산원 R-ONE"
          ],
          "publishedAt": "2026-12-14T09:00:00+09:00",
          "publishedAtYmd": "2026-12-14",
          "articleCount": 2,
          "eventClusterId": "evt_9cf191e2cee9ae"
        },
        {
          "id": "pub-bok-owner-longcurve-2026-11",
          "title": "국고채 5년물 3.77% · 10년물 3.90%, 차환 기준",
          "brief": "한국은행의 2026년 11월 국고채 금리는 5년물 연 3.77%, 10년물 연 3.90%였습니다. 건물주는 대출 만기를 확인하고 고정·변동금리별 이자 부담과 차환 조건을 미리 비교해야 합니다.",
          "memoTone": "amber",
          "channel": "economy_finance",
          "topic": "rate",
          "sentiment": "bearish",
          "sources": [
            "공공데이터 분석 · 한국은행 ECOS"
          ],
          "publishedAt": "2026-12-14T09:00:00+09:00",
          "publishedAtYmd": "2026-12-14",
          "articleCount": 2,
          "eventClusterId": "evt_4a3d101d63d287"
        },
        {
          "id": "0c77e8d1-cbe8-4299-96e9-33d023947caf",
          "title": "개정세법 5년 세수 11조7,427억 원 순증 추계",
          "brief": "국회예산정책처는 2027~2031년 개정세법 세수 순증 11조7,427억 원, 종부세 증가 10.5조 원, 소득·법인세 감소 6조 원을 추계했습니다. 건물주는 보유 자산의 주택·상가 과세 구분을 살피고 보유세와 상속·증여세를 함께 검토해야 합니다.",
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
          "id": "4a711f2d-45fc-4933-9cf7-ad89f7fc002a",
          "title": "강남구 논현동 20층 업무복합시설 계획 수정가결",
          "brief": "서울시는 강남구 논현동 일대에 들어설 20층 업무복합시설 관련 계획을 수정가결했습니다. 인근 건물주는 사업 진행 단계와 임차 수요를 살피고 보유 건물의 임대 조건을 검토해야 합니다.",
          "memoTone": "sky",
          "channel": "real_estate",
          "topic": "development",
          "sentiment": "bullish",
          "sources": [
            "아시아경제 부동산"
          ],
          "url": "https://view.asiae.co.kr/article/2026121008465293877",
          "publishedAt": "2026-12-10T01:00:00+00:00",
          "publishedAtYmd": "2026-12-10",
          "articleCount": 1,
          "eventClusterId": "evt_f2413b0dab0250"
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
        "DC-GEN2-01": "1층 리테일·상층 학원·의원이 지상층을 채운 대치동 임대 빌딩입니다. 월 임대료는 3,400만원대로, 보유 건물의 임대면적과 보증금을 견줄 비교 사례입니다."
      },
      "clusterUsedFallback": false,
      "modelSlug": "gpt-6.1-terra",
      "latencyMs": 99718,
      "warnings": [],
      "oracles": [
        {
          "id": "NL-OR-01",
          "label": "실수집 뉴스 + 실 LLM 클러스터링 직출 · 채널 비중복",
          "passed": true,
          "detail": "gpt-6.1-terra 실시간 생성 · 이슈 4건(3~5건 가변허용) (99718ms)",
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
              "source": "매일경제 경제",
              "url": "https://www.mk.co.kr/news/economy/12233235"
            },
            {
              "source": "문화일보",
              "url": "https://www.munhwa.com/article/11638620?ref=naver"
            },
            {
              "source": "이데일리",
              "url": "https://www.edaily.co.kr/News/Read?newsId=01722006645678520&mediaCodeNo=257&utm_source=naver&utm_medium=referral&utm_campaign=news_syndication&utm_content=original_article"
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
              "url": "https://www.mk.co.kr/news/economy/12233054"
            }
          ]
        },
        {
          "id": "pub-rone-retail-ys-sp-2026 Q3",
          "title": "잠실·송파 상가 공실 16.05%·용산 14.15%, 서울 평균 상회",
          "summary": "한국부동산원 R-ONE 2026년 3분기 중대형 상가 공실률은 잠실·송파 16.05%, 용산역 14.15%, 이태원 14.60%로 서울 평균(9.90%)을 웃돌았습니다. 강동 천호는 9.49%로 서울 평균과 비슷한 수준을 유지했습니다.",
          "source": "공공데이터 분석 · 한국부동산원 R-ONE",
          "publishedAt": "2026-12-14T09:00:00+09:00",
          "channel": "commercial_trend",
          "fetchOrigin": "supabase_db"
        },
        {
          "id": "pub-rone-office-ybd-2026 Q3",
          "title": "여의도 오피스 공실 1.19%로 서울 최저, 영등포역 중대형 상가(17.45%)와 대비",
          "summary": "한국부동산원 R-ONE 2026년 3분기 조사에서 여의도 오피스 공실률은 1.19%로 서울 평균(5.38%) 대비 초저공실을 기록했습니다. 영등포·당산 오피스는 4.74%, 영등포역 중대형 상가는 17.45%로 같은 권역에서도 오피스와 상가의 임차 체력이 크게 갈렸습니다.",
          "source": "공공데이터 분석 · 한국부동산원 R-ONE",
          "publishedAt": "2026-12-14T09:00:00+09:00",
          "channel": "real_estate",
          "fetchOrigin": "supabase_db"
        },
        {
          "id": "pub-bok-curve-202610",
          "title": "기업 신규 대출금리(잠정) 연 4.55% · 국고채 3년물 연 3.68%",
          "summary": "한국은행 ECOS 공식 통계 기준 2026년 10월 예금은행 신규 기업대출금리(잠정)는 연 4.55%(전월 대비 +0.06%p)를 기록했습니다. 2026년 11월 국고채 3년물은 연 3.68%, 회사채(AA- 3년)는 연 4.36%, 한은 기준금리는 연 3.25%로 상업용 빌딩 담보대출 조달 비용 부담이 이어지고 있습니다.",
          "source": "공공데이터 분석 · 한국은행 ECOS",
          "publishedAt": "2026-12-14T09:00:00+09:00",
          "channel": "economy_finance",
          "fetchOrigin": "supabase_db"
        },
        {
          "id": "pub-bok-bond-spread-2026-11",
          "title": "국고채 3년물 연 3.68%·회사채(AA-) 연 4.36%, 고정금리 조달 부담",
          "summary": "한국은행 ECOS 공식 시장금리 기준 2026년 11월 국고채 3년물은 연 3.68%(전월 대비 -0.18%p), 국고채 10년물은 연 3.90%, 회사채(AA- 3년)는 연 4.36%, CD(91일)는 연 3.37%로 집계됐습니다. 채권금리 흐름은 상업용 빌딩 고정·혼합형 담보대출 가산금리와 차환 조건에 직접 반영됩니다.",
          "source": "공공데이터 분석 · 한국은행 ECOS",
          "publishedAt": "2026-12-14T09:00:00+09:00",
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
          "authorityLabel": "국토교통부 실거래가 공개시스템 (송파구(11710)·강동구(11740) 일반 통건물 · 5억 이상 · 해제·지분 제외 · 연면적 평당가 중앙값 · 3건 미만 미산출)",
          "asOf": "2026-10 마감 · 2026-11 신고 집계 중",
          "unit": "건",
          "secondaryUnit": "만원/평",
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
              "primaryValue": 13,
              "secondaryValue": 2831,
              "displayPrimary": "13건",
              "displaySecondary": "2,831만"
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
          "buyerImplication": "송파·강동 일반 통건물(5억 이상) 실거래가 10월 마감 기준 5건 체결되었습니다. 표본이 적어 거래 건물의 입지·규모에 따라 월별 중앙값 변동이 클 수 있으며, 3건 미만 월은 중앙값을 표시하지 않습니다.",
          "isPlaceholder": false,
          "sourceMode": "public_db",
          "completenessStatus": "complete",
          "isProvisional": true
        },
        {
          "id": "songpa_gangdong-bok_loan_rate_cap_spread",
          "regionKey": "songpa_gangdong",
          "regionLabel": "금리 × 송파·강동",
          "chartType": "bok_loan_rate_cap_spread",
          "title": "기업 신규 대출금리(전국)와 송파·강동 참고 수익률 비교",
          "subtitle": "한국은행 예금은행 기업대출금리(신규취급액, 전국 연 %) 공식 추이와 당사 권역 참고 수익률(총임대료 기준) 비교",
          "authorityLabel": "기업대출금리: 한국은행 ECOS 예금은행 신규취급액(26.10 잠정치) | 참고 수익률: 당사 권역 예시(총임대료 기준 · 공식 통계 아님)",
          "asOf": "26.10",
          "unit": "%",
          "highlightMetric": {
            "label": "전국 기업 신규 대출금리(26.10) · 송파·강동 참고 수익률",
            "value": "대출금리 연 4.55% · 참고 수익률 연 4.30%",
            "deltaText": "기업대출금리가 참고 수익률보다 0.25%p 높음 · 총임대료 기준 당사 예시",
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
            "label": "송파·강동 권역 참고 기대수익률 (당사 예시 · 총임대료 기준)",
            "value": 4.3,
            "displayValue": "연 4.30%"
          },
          "buyerImplication": "당사 참고 예시 기준 오피스 수익률(연 4.3%, 총임대료 기준·공실/운영비 미차감)이 대출금리(연 4.55%)보다 0.25%p 낮습니다. 실제 시장 평균이나 개별 매물 수익률이 아니므로 금융기관 견적과 매물 실사로 확인하시기 바랍니다.",
          "isPlaceholder": false,
          "sourceMode": "public_db"
        }
      ],
      "headline": "송파·강동 연면적 평당가 2,204만 원",
      "briefingBody": "• 송파·강동 통건물 월별 거래 건수 그래프(=1건): 6월 8건 · 7월 14건 · 8월 13건 · 9월 13건 · 10월 5건 · 11월(잠정) 6건입니다. 11월 연면적 평당가 중앙값은 2,204만 원이며, 출처는 국토교통부 실거래가 공개시스템입니다.\n• 10월 기업대출금리(잠정)는 연 4.55%로 당사 예시 수익률을 웃돕니다.\n• 잠실·송파와 천호의 중대형 상가 공실률과 공실 기간 이자·운영자금을 따져야 합니다.",
      "unitIssues": [
        {
          "id": "6b98ed2f-c80e-4186-89c0-7d51f549df3b",
          "title": "송파·강동 평당가 2,204만 원, 풍납동 33층 계획",
          "brief": "서울시는 12월 10일 송파구 풍납동 33층 아파트를 포함한 결정·변경안 6건을 발표했습니다. 풍납동 주변 사옥을 검토할 때는 개발계획의 진행 단계와 대상 건물의 용적률을 함께 따져야 합니다.",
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
          "title": "기업대출금리 4.55%, 당사 예시 수익률 상회",
          "brief": "10월 기업대출금리(잠정)는 연 4.55%로 총임대료 기준 당사 예시 수익률 연 4.30%보다 높습니다. 신규 담보대출 조건별 이자와 건물 운영비를 계산해 자기자본 비중 및 운영자금을 정해야 합니다.",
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
          "title": "상속·증여세 비중 1위, 총조세 대비 2.4%",
          "brief": "한국의 상속·증여세는 총조세 대비 2.4%로 경제협력개발기구 1위이며 평균은 0.4%입니다. 건물 취득 전 법인과 공동명의 등 보유 형태별로 향후 승계 계획에 미칠 차이를 따져야 합니다.",
          "memoTone": "peach",
          "channel": "tax_wealth",
          "topic": "tax",
          "sentiment": "bearish",
          "sources": [
            "문화일보",
            "매일경제 경제",
            "이데일리"
          ],
          "url": "https://www.munhwa.com/article/11638620?ref=naver",
          "publishedAt": "2026-12-14T08:19:00+00:00",
          "publishedAtYmd": "2026-12-14",
          "articleCount": 17,
          "eventClusterId": "evt_102b078d442a9c"
        },
        {
          "id": "pub-rone-retail-ys-sp-2026 Q3",
          "title": "잠실·송파 중대형 상가 공실 16.05%, 천호 대비 격차",
          "brief": "한국부동산원의 2026년 3분기 중대형 상가 공실률은 잠실·송파 16.05%, 천호 9.49%입니다. 상가 검토 시 권역별 공실률을 비교하고 새 임차인을 구할 때까지 필요한 대출 이자와 운영자금을 따져야 합니다.",
          "memoTone": "mint",
          "channel": "commercial_trend",
          "topic": "commercial_trend",
          "sentiment": "bearish",
          "sources": [
            "공공데이터 분석 · 한국부동산원 R-ONE"
          ],
          "publishedAt": "2026-12-14T09:00:00+09:00",
          "publishedAtYmd": "2026-12-14",
          "articleCount": 2,
          "eventClusterId": "evt_17c72880ce29a8"
        }
      ],
      "selectedDeals": [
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
          "id": "DC-GEN2-08",
          "title": "천호동 근린생활 빌딩",
          "address": "강동구 천호동",
          "areaSignal": "강동구 천호동",
          "assetType": "근린생활시설",
          "areaLabel": "면적 IM 참조",
          "price": "50억대",
          "priceBand": "50억대",
          "photoUrl": null,
          "yield": "-",
          "hasIm": true
        }
      ],
      "dealComments": {
        "DC-GEN2-06": "역세권 대로변 코너 빌딩으로 1층 금융기관과 상층부 법무·세무법인이 입주해 있습니다. 제공 자료상 월 임대료는 4,900만원대이며, 지하층 임대 현황과 계약 만기는 추가 확인이 필요합니다.",
        "DC-GEN2-08": "천호동에서 지하철역까지 걸어서 갈 수 있는 근린생활시설입니다. 매매가 협의가 가능하며 임차 현황과 유지관리 비용을 함께 확인하시기 바랍니다."
      },
      "clusterUsedFallback": false,
      "modelSlug": "gpt-6.1-terra",
      "latencyMs": 113275,
      "warnings": [],
      "oracles": [
        {
          "id": "NL-OR-01",
          "label": "실수집 뉴스 + 실 LLM 클러스터링 직출 · 채널 비중복",
          "passed": true,
          "detail": "gpt-6.1-terra 실시간 생성 · 이슈 4건(3~5건 가변허용) (113275ms)",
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
              "source": "매일경제 경제",
              "url": "https://www.mk.co.kr/news/economy/12233235"
            },
            {
              "source": "문화일보",
              "url": "https://www.munhwa.com/article/11638620?ref=naver"
            },
            {
              "source": "이데일리",
              "url": "https://www.edaily.co.kr/News/Read?newsId=01722006645678520&mediaCodeNo=257&utm_source=naver&utm_medium=referral&utm_campaign=news_syndication&utm_content=original_article"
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
              "url": "https://www.mk.co.kr/news/economy/12233054"
            }
          ]
        },
        {
          "id": "pub-rone-bbd-2026 Q3",
          "title": "분당·판교 오피스 공실 4.10%",
          "summary": "한국부동산원 R-ONE 2026년 3분기 조사 기준 분당·판교 권역 오피스 공실률은 4.10%, 중대형 상가 공실률은 0.60%로 집계됐습니다. 서울 평균(9.90%)과 비교해 판교·분당 테크 배후 상권의 임차 체력을 점검할 수 있습니다.",
          "source": "공공데이터 분석 · 한국부동산원 R-ONE",
          "publishedAt": "2026-12-14T09:00:00+09:00",
          "channel": "real_estate",
          "fetchOrigin": "supabase_db"
        },
        {
          "id": "pub-bok-curve-202610",
          "title": "기업 신규 대출금리(잠정) 연 4.55% · 국고채 3년물 연 3.68%",
          "summary": "한국은행 ECOS 공식 통계 기준 2026년 10월 예금은행 신규 기업대출금리(잠정)는 연 4.55%(전월 대비 +0.06%p)를 기록했습니다. 2026년 11월 국고채 3년물은 연 3.68%, 회사채(AA- 3년)는 연 4.36%, 한은 기준금리는 연 3.25%로 상업용 빌딩 담보대출 조달 비용 부담이 이어지고 있습니다.",
          "source": "공공데이터 분석 · 한국은행 ECOS",
          "publishedAt": "2026-12-14T09:00:00+09:00",
          "channel": "economy_finance",
          "fetchOrigin": "supabase_db"
        },
        {
          "id": "pub-bok-bond-spread-2026-11",
          "title": "국고채 3년물 연 3.68%·회사채(AA-) 연 4.36%, 고정금리 조달 부담",
          "summary": "한국은행 ECOS 공식 시장금리 기준 2026년 11월 국고채 3년물은 연 3.68%(전월 대비 -0.18%p), 국고채 10년물은 연 3.90%, 회사채(AA- 3년)는 연 4.36%, CD(91일)는 연 3.37%로 집계됐습니다. 채권금리 흐름은 상업용 빌딩 고정·혼합형 담보대출 가산금리와 차환 조건에 직접 반영됩니다.",
          "source": "공공데이터 분석 · 한국은행 ECOS",
          "publishedAt": "2026-12-14T09:00:00+09:00",
          "channel": "economy_finance",
          "fetchOrigin": "supabase_db"
        },
        {
          "id": "pub-bok-owner-longcurve-2026-11",
          "title": "장기 국고채 5년 3.77% · 10년 3.90%, 차환 금리 기준선",
          "summary": "한국은행 ECOS 공식 통계 기준 2026년 11월 국고채 5년물은 연 3.77%, 10년물은 연 3.90%, 단기 CD(91일)는 연 3.37%, 기준금리는 연 3.25%로 집계됐습니다. 장기 채권금리와 단기 조달금리 격차는 빌딩 담보대출 만기 연장 시 고정·변동금리 선택의 핵심 기준입니다.",
          "source": "공공데이터 분석 · 한국은행 ECOS",
          "publishedAt": "2026-12-14T09:00:00+09:00",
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
        },
        {
          "id": "1a3df381-6781-4eb7-ad9e-d54d9de55bba",
          "title": "“왜 방배동 카페까지 온누리상품권 받죠?”...골목상권 기준 확 바뀐다",
          "summary": "골목형상점가 지정 기준이 지자체 재정자립도에 따라 차등 적용된다",
          "source": "매일경제 경제",
          "url": "https://www.mk.co.kr/news/business/12222217",
          "publishedAt": "2026-11-30T23:01:31.134219+00:00",
          "channel": "commercial_trend",
          "fetchOrigin": "supabase_db",
          "clusterSources": [
            {
              "source": "매일경제 경제",
              "url": "https://www.mk.co.kr/news/business/12222217"
            }
          ]
        }
      ],
      "monthlyCharts": [
        {
          "id": "bundang_pangyo-molit_tx_price_trend",
          "regionKey": "bundang_pangyo",
          "regionLabel": "분당·판교 권역 (BBD)",
          "chartType": "molit_tx_price_trend",
          "title": "분당·판교 통건물 월별 실거래량 · 연면적 평당가 중앙값",
          "subtitle": "막대: 월 거래건수(건) · 하단: 연면적 평당가 중앙값(만원/평)",
          "authorityLabel": "국토교통부 실거래가 공개시스템 (성남시 분당구(41135) 일반 통건물 · 5억 이상 · 해제·지분 제외 · 연면적 평당가 중앙값 · 3건 미만 미산출)",
          "asOf": "2026-10 마감 · 2026-11 신고 집계 중",
          "unit": "건",
          "secondaryUnit": "만원/평",
          "highlightMetric": {
            "label": "10월 마감 실거래 요약",
            "value": "1건 · 평당가 표본 부족(3건 미만)",
            "deltaText": "전월(9월)과 동일 · 11월(잠정) 표본 없음",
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
              "primaryValue": 5,
              "secondaryValue": 1594,
              "displayPrimary": "5건",
              "displaySecondary": "1,594만"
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
          "buyerImplication": "분당·판교 일반 통건물(5억 이상) 실거래가 10월 마감 기준 1건 체결되었습니다. 표본이 적어 거래 건물의 입지·규모에 따라 월별 중앙값 변동이 클 수 있으며, 3건 미만 월은 중앙값을 표시하지 않습니다. 다만 최근 3개월(8월~10월) 누적 4건을 보조 지표로 함께 참고할 수 있습니다.",
          "isPlaceholder": false,
          "sourceMode": "public_db",
          "completenessStatus": "complete",
          "isProvisional": true
        },
        {
          "id": "bundang_pangyo-bok_loan_rate_cap_spread",
          "regionKey": "bundang_pangyo",
          "regionLabel": "금리 × 분당·판교",
          "chartType": "bok_loan_rate_cap_spread",
          "title": "기업 신규 대출금리(전국)와 분당·판교 참고 수익률 비교",
          "subtitle": "한국은행 예금은행 기업대출금리(신규취급액, 전국 연 %) 공식 추이와 당사 권역 참고 수익률(총임대료 기준) 비교",
          "authorityLabel": "기업대출금리: 한국은행 ECOS 예금은행 신규취급액(26.10 잠정치) | 참고 수익률: 당사 권역 예시(총임대료 기준 · 공식 통계 아님)",
          "asOf": "26.10",
          "unit": "%",
          "highlightMetric": {
            "label": "전국 기업 신규 대출금리(26.10) · 분당·판교 참고 수익률",
            "value": "대출금리 연 4.55% · 참고 수익률 연 4.60%",
            "deltaText": "참고 수익률이 기업대출금리보다 +0.05%p 높음 · 총임대료 기준 당사 예시",
            "tone": "positive"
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
            "label": "분당·판교 권역 참고 기대수익률 (당사 예시 · 총임대료 기준)",
            "value": 4.6,
            "displayValue": "연 4.60%"
          },
          "buyerImplication": "분당·판교 기대 임대수익률(연 4.6%)이 은행 대출금리(연 4.55%)보다 높아 월세 수입으로 이자 부담을 충분히 감당할 수 있는 흐름입니다.",
          "isPlaceholder": false,
          "sourceMode": "public_db"
        }
      ],
      "headline": "분당·판교 당사 예시 수익률과 대출금리",
      "briefingBody": "• 분당·판교 월별 통건물 실거래량 그래프(성남시 분당구, 5억 이상, 해제·지분 제외): 6월 1건 | 7월 5건 | 8월 2건 | 9월 1건 | 10월 1건 | 11월(잠정) 표본 없음. 출처는 국토교통부 실거래가 공개시스템입니다.\n• 분당·판교 당사 예시 수익률은 연 4.60%입니다.\n• 10월 기업 신규 대출금리(잠정)는 연 4.55%이며, 10월 통건물은 1건이라 금리와 함께 주변 거래도 살펴야 합니다.",
      "unitIssues": [
        {
          "id": "38e2168b-9cc9-4403-b3ca-b8418ca33eb8",
          "title": "대출금리 4.55%, 분당·판교 당사 예시 수익률 4.60%",
          "brief": "한국은행의 10월 전국 기업 신규 대출금리(잠정)는 연 4.55%, 분당·판교 당사 예시 수익률은 총임대료 기준 연 4.60%입니다. 건물주는 대출 만기와 차환 금리를 살피고, 총임대료에서 운영비를 뺀 금액으로 이자를 감당할 수 있는지 따져야 합니다.",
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
          "title": "상속·증여세 비중 1위, 부동산 보유세는 12위",
          "brief": "OECD 통계에서 한국의 총조세 대비 상속·증여세 비중은 2.4%로 1위, 부동산 보유세는 3.5%로 38개국 중 12위입니다. 건물주는 주택과 상가의 과세 구분과 보유세 부담을 살피고 상속·증여 계획에 필요한 자료를 미리 정리해야 합니다.",
          "memoTone": "peach",
          "channel": "tax_wealth",
          "topic": "tax",
          "sentiment": "bearish",
          "sources": [
            "문화일보",
            "매일경제 경제",
            "이데일리"
          ],
          "url": "https://www.munhwa.com/article/11638620?ref=naver",
          "publishedAt": "2026-12-14T08:19:00+00:00",
          "publishedAtYmd": "2026-12-14",
          "articleCount": 17,
          "eventClusterId": "evt_102b078d442a9c"
        },
        {
          "id": "pub-rone-bbd-2026 Q3",
          "title": "분당·판교 오피스 공실 4.10%, 중대형 상가 0.60%",
          "brief": "한국부동산원의 2026년 3분기 분당·판교 오피스 공실률은 4.10%, 중대형 상가 공실률은 0.60%입니다. 건물주는 계약 만기와 갱신요구권 행사 기간을 확인하고 임대 조건을 두고 임차인과 사전 협의해야 합니다.",
          "memoTone": "sky",
          "channel": "real_estate",
          "topic": "rental",
          "sentiment": "bullish",
          "sources": [
            "공공데이터 분석 · 한국부동산원 R-ONE"
          ],
          "publishedAt": "2026-12-14T09:00:00+09:00",
          "publishedAtYmd": "2026-12-14",
          "articleCount": 2,
          "eventClusterId": "evt_c47d24b6e7581d"
        }
      ],
      "selectedDeals": [],
      "dealComments": {},
      "clusterUsedFallback": false,
      "modelSlug": "gpt-6.1-terra",
      "latencyMs": 68749,
      "warnings": [],
      "oracles": [
        {
          "id": "NL-OR-01",
          "label": "실수집 뉴스 + 실 LLM 클러스터링 직출 · 채널 비중복",
          "passed": true,
          "detail": "gpt-6.1-terra 실시간 생성 · 이슈 3건(3~5건 가변허용) (68749ms)",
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
