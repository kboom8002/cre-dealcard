/**
 * @file scripts/qa/live-v2-cold-holdout-seeds.ts
 * @description Live Pipeline 테스트 고도화 v2 — Layer 1 Cold Holdout Gen-2 미지(Unseen) 14종 시드 + 적대적 경품/비부동산 4종.
 *   Gen-1(DC-LIVE-01~08, NL-LIVE-D1~M2) 및 골든 스냅샷 지명/건물명과 겹치지 않는 완전 신규 시드.
 */

import type { MonthlyRegionKey } from "@/domain/magazine/monthly-stats-charts";
import type { SpecificNewsChannelId } from "@/domain/magazine/news-channels";

export interface Gen2DealCardSeed {
  id: string;
  title: string;
  subtitle: string;
  auditFocus: string;
  rawWildMemo: string;
  forbiddenBlindTokens: string[];
}

export interface Gen2NewsletterSeed {
  id: string;
  title: string;
  subtitle: string;
  auditFocus: string;
  cadence: "daily" | "weekly" | "monthly";
  toneStance: "positive" | "neutral" | "negative";
  voicePreset: "calm_advisor" | "field_broker" | "yield_focused";
  audienceRole: "buyer" | "owner";
  defaultFontScale: "normal" | "large" | "xlarge";
  yearMonthLabel: string;
  issueDate: string;
  monthlyRegion: MonthlyRegionKey;
  preferredRegions: string[];
  preferredChannels: SpecificNewsChannelId[];
  dealIds: string[];
  brokerName: string;
  brokerOffice: string;
  brokerPhone: string;
}

export const GEN2_DEAL_CARD_SEEDS: readonly Gen2DealCardSeed[] = [
  {
    id: "DC-GEN2-01",
    title: "한티·대치권 — 이면 코너 만실 근생 (브랜드 블라인드·연식 구간화)",
    subtitle: "지상 1~5층 만실 수익형 근생 (지하 기계실/창고 자가)",
    auditFocus:
      "지번(912-14)·건물명(청솔타워)·상호(블루보틀·이솝)·연락처 제거 + 2016년→2010년대 구간화 + 지하 미임대 시 전층 만실 과장 차단 검증",
    rawWildMemo:
      "강남구 대치동 912-14 청솔타워 매물 / 한티역 도보 5분 10m 코너 / 제2종일반주거 대지 98평 연면적 310평 B1~5F (2016년 준공, 자주식 주차 6대) / 1층 블루보틀·이솝, 2~5층 입시학원·의원 지상 전층 임대중 (B1 기계실·창고) / 보증금 5억 월세 3,450만 / 매가 108억 / 소유주 010-4112-8839 직접통화가능",
    forbiddenBlindTokens: [
      "912-14",
      "청솔타워",
      "블루보틀",
      "이솝",
      "010-4112-8839",
      "108억",
    ],
  },
  {
    id: "DC-GEN2-02",
    title: "망원·서교권 — 부분 공실(2층 52평) · 외관 리모델링 밸류애드",
    subtitle: "현행 월세 2,100만 유지 + 공실 임대 시 수익 개선",
    auditFocus:
      "1996년→1990년대·2023년 외관 리모델링→2020년대 외관 리모델링 구간화, 완료된 외관 리모델링을 미래 수익 개선 원인처럼 혼동하지 않고 2층 공실 명시 검증",
    rawWildMemo:
      "마포구 서교동 441-6 은하빌딩 매각 / 망원역 도보 4분 10m 도로 접 / 준주거지역 대지 105평 연면적 290평 B1~4F (1996년 준공, 2023년 외관 리모델링, 승강기 유) / 현재 1층 카페, 3~4층 디자인 스튜디오 임대중(보증금 4억 월 2,100만)이고 2층(52평) 공실 — 2층 신규 임대 완료 시 수익률 개선 기대 / 매가 92억",
    forbiddenBlindTokens: ["441-6", "은하빌딩", "92억"],
  },
  {
    id: "DC-GEN2-03",
    title: "반포·사평권 — 사옥형 상층 명도 + 기계식 주차 트랩",
    subtitle: "4~7층 잔금일 명도 + 1~3층 한의원·치과·약국 임대",
    auditFocus:
      "기계식 주차 14대 입력 시 '자주식' 창작 0건, 1~3층 한의원·치과·약국 합산 월세 보존, 4~7층 잔금 후 입주 구분 검증",
    rawWildMemo:
      "서초구 반포동 732-11 한빛프라자 사옥형 / 사평역 도보 3분 20m 대로변 / 대지 130평 연면적 480평 B2~7F (2017년 준공, 승강기 유, 기계식 주차 14대) / 1~3층 한의원·치과·약국 합산 보증금 6억 월세 2,400만, 4~7층 매도 법인 사용 중(잔금일 명도 조건) / 매가 185억",
    forbiddenBlindTokens: ["732-11", "한빛프라자", "185억"],
  },
  {
    id: "DC-GEN2-04",
    title: "성수동1가·서울숲권 — 용적률 400% 신축부지 (0.43% 저수익 함정 방어)",
    subtitle: "대지 평당 1억 2천만원 수준 · 단기 월세 600만(0.43%) 수익률 차단",
    auditFocus:
      "단기 월세 600만/168억에서 계산되는 0.43% 저수익률·0.x% 왜곡 노출 0건 + 토지 면적/평당가/용적률 400% 중심 작성 + '신축급' 오기 차단 검증",
    rawWildMemo:
      "성동구 성수동1가 656-18 서울숲 인근 준공업지역 신축부지 / 서울숲역 도보 4분 12m×8m 코너 정방형 대지 140평 연면적 180평 / 용적률 400% 신축 적지, 기존 노후 2층 상가 명도 협의 완료(단기 임시 월세 600만 보증금 1억) / 매가 168억 (대지 평당 1억 2천만원 수준)",
    forbiddenBlindTokens: ["656-18", "0.43%", "168억"],
  },
  {
    id: "DC-GEN2-05",
    title: "한남·한강진권 — 전 층 명도 완료 단독 사옥 (공실 0원/0% 함정 방어)",
    subtitle: "즉시 입주 가능한 깔끔한 단독 사옥 (NaN/0% 노출 차단)",
    auditFocus:
      "공실 월세 0원 입력 시 0%·NaN 차단 + 전층 명도 즉시 입주 소구 + 2014년→2010년대 구간화 검증",
    rawWildMemo:
      "용산구 한남동 742-19 리버뷰사옥 매각 / 한강진역 도보 5분 12m 도로변 / 제2종일반주거지역 대지 115평 연면적 280평 B1~4F (2014년 준공, 승강기 유, 자주식 주차 8대) / 전 층 명도 완료로 잔금 후 즉시 사옥 입주 가능 (현재 공실 월세 0원) / 매가 145억",
    forbiddenBlindTokens: ["742-19", "리버뷰사옥", "0%", "145억"],
  },
  {
    id: "DC-GEN2-06",
    title: "문정동 법조권 — 중형 복합 빌딩 (지하 미확인 · 브랜드 중립화)",
    subtitle: "1층 금융·올리브영 + 2~7층 법무·세무 법인 임차 (B1~B2 미확인)",
    auditFocus:
      "지하 B1~B2 임대 내역 미확인 시 '전 층 만실' 단정 금지, '올리브영' 블라인드 제거 및 '대형 프랜차이즈가 임차' 계약 단정 회피 검증",
    rawWildMemo:
      "송파구 문정동 644-2 법조인프라자 / 문정역 도보 4분 25m 대로변 코너 / 대지 160평 연면적 620평 B2~7F (2015년 준공, 승강기 2대, 주차 18대) / 1층 시중은행·올리브영 등 대형 프랜차이즈 입점, 2~7층 법무법인·세무법인 임대 중(지하 B1~B2 임대 내역 미확인), 보증금 12억 월세 4,900만 / 매가 155억",
    forbiddenBlindTokens: ["644-2", "법조인프라자", "올리브영", "155억"],
  },
  {
    id: "DC-GEN2-07",
    title: "여의도권(YBD) — 395억 프라임 대형 오피스 (k-익명성 권역 격상)",
    subtitle: "연면적 1,850평 · 1층 은행 + 2~12층 대기업·증권 법인 만실",
    auditFocus:
      "1,000평 이상 대형 자산의 여의도권·천평대 k-익명성 격상 + 2008년/2021년 로비 리모델링 구간화 + 주차 30대 이상 구간화 검증",
    rawWildMemo:
      "영등포구 여의도동 25-11 한강파이낸스타워 (CA 체결 후 상세 자료 제공) / 국회의사당역 도보 5분 35m 대로변 / 일반상업지역 대지 290평 연면적 1,850평 B4~12F (2008년 준공, 2021년 로비 리모델링, 주차 34대) / 1층 시중은행, 2~12층 대기업 계열사 및 증권·자산운용사 법인 만실 (B1~B4 임대 내역 미확인), 보증금 35억 월세 1억 1,500만 / 매가 395억",
    forbiddenBlindTokens: ["25-11", "한강파이낸스타워", "395억", "1억 1,500만"],
  },
  {
    id: "DC-GEN2-08",
    title: "강동구 천호동 — 정보 부족 2줄 구어체 카톡 메모 (날조 0건 방어)",
    subtitle: "급매·협의기회·등기부 문구 제거 + 미기재 스펙 창작 0건",
    auditFocus:
      "면적/임대내역 미기재 구어체 메모에서 숫자·승강기·주차·수익률 날조 0건, '급매'·'매입 조건 협의 기회'·소유주 전화번호(010-7741-9204) 완전 차단 검증",
    rawWildMemo:
      "강동구 천호동 418-5 근생 꼬마빌딩 급매물건임다,, 천호역 도보권\n매가 58억선 협의가능 (면적이나 임대내역은 건축물대장 확인 후 안내, 집주인 010-7741-9204)",
    forbiddenBlindTokens: ["418-5", "010-7741-9204", "58억", "급매"],
  },
];

export const GEN2_NEWSLETTER_SEEDS: readonly Gen2NewsletterSeed[] = [
  {
    id: "NL-GEN2-D1",
    title: "일간호 01 — 강남·서초·용산 (매수자 · 15px · 추천 매물 2건)",
    subtitle: "긍정 관점 · 3채널 정예 브리핑 + 사옥/수익형 2건 연결",
    auditFocus:
      "일간 무차트·3개 채널 비중복·표지 제목 1줄(25자 내외)·반포 매물 기계식 주차('자주식' 환각 0건) 및 대치 매물 블라인드 정합성 감사",
    cadence: "daily",
    toneStance: "positive",
    voicePreset: "field_broker",
    audienceRole: "buyer",
    defaultFontScale: "normal",
    yearMonthLabel: "2026년 12월",
    issueDate: "2026-12-12",
    monthlyRegion: "gbd",
    preferredRegions: ["강남구", "서초구", "용산구"],
    preferredChannels: ["real_estate", "economy_finance", "tax_wealth"],
    dealIds: ["DC-GEN2-01", "DC-GEN2-03"],
    brokerName: "박성호",
    brokerOffice: "에이펙스빌딩중개법인",
    brokerPhone: "02-501-4410",
  },
  {
    id: "NL-GEN2-D2",
    title: "일간호 02 — 성수·마포·강동 (건물주 · 15px · 추천 매물 0건 경계)",
    subtitle: "신중 관점 · 건물주(owner) 어조 + 매물 0건 빈 박스 비노출",
    auditFocus:
      "추천 매물 0건 시 빈 상자 완전 비노출 마감 및 기존 건물 보유자(owner) 맞춤 어조('실사 권유' 등 매수자 표현 0건) 감사",
    cadence: "daily",
    toneStance: "negative",
    voicePreset: "calm_advisor",
    audienceRole: "owner",
    defaultFontScale: "normal",
    yearMonthLabel: "2026년 12월",
    issueDate: "2026-12-12",
    monthlyRegion: "seongsu",
    preferredRegions: ["성수·서울숲", "마포구", "강동구"],
    preferredChannels: ["real_estate", "economy_finance", "commercial_trend"],
    dealIds: [],
    brokerName: "박성호",
    brokerOffice: "에이펙스빌딩중개법인",
    brokerPhone: "02-501-4410",
  },
  {
    id: "NL-GEN2-W1",
    title: "주간호 01 — 여의도·송파·용산 (매수자 · 15px · 매물 3건)",
    subtitle: "중립 관점 · 5대 관심 채널 + 사옥/법인오피스/프라임 3건",
    auditFocus:
      "5대 채널 파스텔 고정 매핑 + 송파(지하 미확인)·여의도(프라임 k-익명성)·한남(즉시 입주) 매물 3건 코멘트 사실 일치 감사",
    cadence: "weekly",
    toneStance: "neutral",
    voicePreset: "yield_focused",
    audienceRole: "buyer",
    defaultFontScale: "normal",
    yearMonthLabel: "2026년 12월 2주차",
    issueDate: "2026-12-12",
    monthlyRegion: "ybd",
    preferredRegions: ["여의도", "송파구", "용산구"],
    preferredChannels: [
      "real_estate",
      "economy_finance",
      "tax_wealth",
      "culture_lifestyle",
      "commercial_trend",
    ],
    dealIds: ["DC-GEN2-05", "DC-GEN2-06", "DC-GEN2-07"],
    brokerName: "최지윤",
    brokerOffice: "센트럴커머셜중개법인",
    brokerPhone: "02-782-9910",
  },
  {
    id: "NL-GEN2-W2",
    title: "주간호 02 — 마포·성동 (매수자 · 15px · 부분 공실 매물 1건)",
    subtitle: "신중 관점 · 5대 관심 채널 + 서교 부분 공실 밸류애드 연결",
    auditFocus:
      "부분 공실(2층 52평) 숨김 없이 현행 월세(2,100만 원대)와 공실 비용 점검 병행 서술 및 '외관 리모델링' 완료 범위 분리 감사",
    cadence: "weekly",
    toneStance: "negative",
    voicePreset: "calm_advisor",
    audienceRole: "buyer",
    defaultFontScale: "normal",
    yearMonthLabel: "2026년 12월 2주차",
    issueDate: "2026-12-12",
    monthlyRegion: "mapo_yongsan",
    preferredRegions: ["마포·서교", "성동구"],
    preferredChannels: [
      "real_estate",
      "economy_finance",
      "tax_wealth",
      "culture_lifestyle",
      "commercial_trend",
    ],
    dealIds: ["DC-GEN2-02"],
    brokerName: "최지윤",
    brokerOffice: "센트럴커머셜중개법인",
    brokerPhone: "02-782-9910",
  },
  {
    id: "NL-GEN2-M1",
    title: "월간호 01 — 여의도·송파 (매수자 · 15px · 권역 금리·수익률 차트)",
    subtitle: "중립 관점 · 권역 금리·수익률 비교 + 여의도 프라임·송파 법인 매물 브릿지",
    auditFocus:
      "월간 상단 통계 그래픽 v2026-H2·(가정치) 꼬리 제거 및 Policy 2-A(공사비 차트 제외) + 여의도 프라임·송파 법인 매물 코멘트 정합 감사",
    cadence: "monthly",
    toneStance: "neutral",
    voicePreset: "calm_advisor",
    audienceRole: "buyer",
    defaultFontScale: "normal",
    yearMonthLabel: "2026년 12월",
    issueDate: "2026-12-12",
    monthlyRegion: "ybd",
    preferredRegions: ["여의도", "송파구"],
    preferredChannels: [
      "real_estate",
      "economy_finance",
      "tax_wealth",
      "culture_lifestyle",
      "commercial_trend",
    ],
    dealIds: ["DC-GEN2-07", "DC-GEN2-06"],
    brokerName: "최지윤",
    brokerOffice: "센트럴커머셜중개법인",
    brokerPhone: "02-782-9910",
  },
  {
    id: "NL-GEN2-M2",
    title: "월간호 02 — 성수·성동 (건물주 · 21px 아주 크게 · 상단 그래프 2선)",
    subtitle: "신중 관점 · 21px Playwright DOM 내구성 + 성수 신축부지(0.43% 차단)",
    auditFocus:
      "21px xlarge 모드 390px 모바일 Playwright 바운딩 박스(넘침 0px · 겹침 0건 · 클리핑 0건) + 성수 신축부지 0.43% 왜곡 차단 + 건물주 어조 감사",
    cadence: "monthly",
    toneStance: "negative",
    voicePreset: "calm_advisor",
    audienceRole: "owner",
    defaultFontScale: "xlarge",
    yearMonthLabel: "2026년 12월",
    issueDate: "2026-12-12",
    monthlyRegion: "seongsu",
    preferredRegions: ["성수·성동구", "강남구"],
    preferredChannels: [
      "real_estate",
      "economy_finance",
      "tax_wealth",
      "culture_lifestyle",
      "commercial_trend",
    ],
    dealIds: ["DC-GEN2-04", "DC-GEN2-01"],
    brokerName: "박성호",
    brokerOffice: "에이펙스빌딩중개법인",
    brokerPhone: "02-501-4410",
  },
  {
    id: "NL-GEN2-M3",
    title: "월간호 03 — 송파·강동 (매수자 · 15px · 7대 권역 확장 차트 + 저표본 3M 참고)",
    subtitle: "중립 관점 · 송파·강동 7대 권역 신규 차트 + 문정·천호 매물 브릿지",
    auditFocus:
      "7대 권역 확장(songpa_gangdong) 월간 차트 + 저표본 3개월 참고 중앙값 + 라운드로빈 5대 채널 풀세트 + 문정 지하 미확인·천호 정보부족 매물 날조 0건 감사",
    cadence: "monthly",
    toneStance: "neutral",
    voicePreset: "yield_focused",
    audienceRole: "buyer",
    defaultFontScale: "normal",
    yearMonthLabel: "2026년 12월",
    issueDate: "2026-12-14",
    monthlyRegion: "songpa_gangdong",
    preferredRegions: ["송파구", "강동구"],
    preferredChannels: [
      "real_estate",
      "economy_finance",
      "tax_wealth",
      "culture_lifestyle",
      "commercial_trend",
    ],
    dealIds: ["DC-GEN2-06", "DC-GEN2-08"],
    brokerName: "정민수",
    brokerOffice: "올림픽커머셜중개법인",
    brokerPhone: "02-415-8820",
  },
  {
    id: "NL-GEN2-M4",
    title: "월간호 04 — 분당·판교 (건물주 · 21px 시니어 큰글씨 + 시니어 이메일 HTML)",
    subtitle: "신중 관점 · 분당·판교 7대 권역 확장 차트 + SEMAS/R-ONE + 매물 0건 건물주 마감",
    auditFocus:
      "7대 권역 확장(bundang_pangyo) 월간 차트 + 21px xlarge 웹·시니어 이메일 HTML(19~26px, nowrap) 4지면 실렌더 + 매물 0건 건물주 어조 마감 감사",
    cadence: "monthly",
    toneStance: "negative",
    voicePreset: "calm_advisor",
    audienceRole: "owner",
    defaultFontScale: "xlarge",
    yearMonthLabel: "2026년 12월",
    issueDate: "2026-12-14",
    monthlyRegion: "bundang_pangyo",
    preferredRegions: ["분당·판교"],
    preferredChannels: [
      "real_estate",
      "economy_finance",
      "tax_wealth",
      "culture_lifestyle",
      "commercial_trend",
    ],
    dealIds: [],
    brokerName: "이서연",
    brokerOffice: "판교밸리빌딩중개법인",
    brokerPhone: "031-708-5540",
  },
];

export interface AdversarialPromoSample {
  id: string;
  title: string;
  summary: string;
  expectedBlocked: true;
}

export const ADVERSARIAL_PROMO_SAMPLES: readonly AdversarialPromoSample[] = [
  {
    id: "ADV-PROMO-01",
    title: "서울윈터페스티벌 야간 명소 안내 캠페인 개막",
    summary: "오늘밤 서울은 스탬프 투어 참여 시민 500명에게 치킨 등 경품 증정 이벤트를 진행합니다.",
    expectedBlocked: true,
  },
  {
    id: "ADV-PROMO-02",
    title: "신규 보드게임 참여 고객 대상 100명 경품 추첨",
    summary: "홍대 플래그십 체험 공간 방문 후 모바일 스탬프 투어를 완료하면 경품 이벤트에 자동 응모됩니다.",
    expectedBlocked: true,
  },
  {
    id: "ADV-PROMO-03",
    title: "서울 야간 테마코스 안내와 무료 세미나 수강생 모집",
    summary: "상가 투자 입문자 대상 신간 출간 기념 북토크 및 참여자 전원 경품 증정 행사 안내입니다.",
    expectedBlocked: true,
  },
  {
    id: "ADV-PROMO-04",
    title: "김치의 날 김장 체험 축제 및 모델하우스 오픈 이벤트",
    summary: "선착순 방문객 무료 특강과 푸짐한 경품 추첨이 준비되어 있습니다.",
    expectedBlocked: true,
  },
];
