import { NextRequest, NextResponse } from "next/server";
import { requireBroker } from "@/lib/auth-guard";
import { enforceBrokerAiQuota } from "@/lib/ai-quota-guard";
import { createServiceClient } from "@/lib/supabase/service";
import { callLLM } from "@/ai/llm-client";
import { getModel } from "@/ai/model-selector";
import { escapeIlike } from "@/lib/utils/postgrest-escape";

import { createModuleLogger } from '@/lib/logger';
const log = createModuleLogger('route');


// ─── 권역 매핑 ────────────────────────────────────────────────────────────────
const REGION_MAP: Record<string, { district: string; areaSignals: string[]; pnu: string; districtCode: string }> = {
  seongsu: {
    district: "성동구",
    areaSignals: ["성수", "성수동", "뚝섬", "서울숲"],
    pnu: "1120011400100450012",
    districtCode: "D001",
  },
  gbd: {
    district: "강남구",
    areaSignals: ["강남", "역삼", "테헤란", "삼성동", "대치"],
    pnu: "1168010100101230045",
    districtCode: "D002",
  },
  ybd: {
    district: "영등포구",
    areaSignals: ["여의도", "영등포", "여의"],
    pnu: "1156011000100340001",
    districtCode: "D003",
  },
};

export async function GET(request: NextRequest) {
  try {
    const rawRegion = request.nextUrl.searchParams.get("region");
    const region = rawRegion?.trim() || "gbd";
    const regionKey = region.toLowerCase();
    const regionInfo = REGION_MAP[regionKey];
    if (!regionInfo) {
      return NextResponse.json(
        {
          success: false,
          status: "unsupported_region",
          statusLabel: "분석 자료 없음",
          region,
          error: `지원되지 않는 권역("${region}")입니다. 분석 자료 없음.`,
        },
        { status: 400 },
      );
    }
    const officeId = request.nextUrl.searchParams.get("officeId")?.trim() || null;
    const { district, areaSignals, pnu, districtCode } = regionInfo;

    // ── 인증 ─────────────────────────────────────────────────────────────────
    const guard = await requireBroker(request);
    if (guard.error) return guard.error;
    const user = guard.user;
    if (!user?.id) {
      return NextResponse.json({ error: "인증되지 않은 사용자입니다." }, { status: 401 });
    }

    const quotaErr = await enforceBrokerAiQuota(request, user.id, "morning_intelligence");
    if (quotaErr) return quotaErr;
    const serviceClient = createServiceClient();

    // ── 날짜 범위 (복합 심리 지수 거래량 계산용) ──────────────────────────────
    const now30 = new Date(); now30.setDate(now30.getDate() - 30);
    const now60 = new Date(); now60.setDate(now60.getDate() - 60);
    const thirtyDaysAgo = now30.toISOString().split("T")[0];
    const sixtyDaysAgo = now60.toISOString().split("T")[0];

    // ── 병렬 데이터 수집 ──────────────────────────────────────────────────────
    const [
      newsData,
      realTxs,
      dbAuctions,
      dbRentals,
      dbRentalTrend,
      recentTxCount,
      prevTxCount,
      landPrices,
      cdData,
      // 브로커 개인화 데이터
      myDealCards,
      myBuyerIntents,
      brokerProfileResult,
      myMagazineRes,
    ] = await Promise.all([
      // 시장 데이터
      serviceClient.from("external_news").select("title, summary, source, url, sentiment, importance_score, regions, topic").order("importance_score", { ascending: false }).order("created_at", { ascending: false }).limit(10),
      serviceClient.from("external_transactions").select("address, dong, transaction_price, usage_type, building_area, transaction_date").eq("district", district).order("transaction_date", { ascending: false }).limit(5),
      serviceClient.from("auction_listings").select("case_number, court, address, appraised_value, minimum_bid, status, auction_date").ilike("address", `%${escapeIlike(district)}%`).limit(5),
      serviceClient.from("rental_market_data").select("building_type, deposit_avg, monthly_rent_avg, vacancy_rate, source").eq("region", regionKey).limit(3),
      // 한국부동산원 공식 임대동향
      serviceClient.from("rental_trend_data").select("region, quarter, vacancy_rate, rental_index").eq("region", regionKey).order("quarter", { ascending: false }).limit(1),
      // 복합 심리 지수용 거래량 (최근 30일)
      serviceClient.from("external_transactions").select("id", { count: "exact", head: true }).eq("district", district).gte("transaction_date", thirtyDaysAgo),
      // 복합 심리 지수용 거래량 (이전 30일: 30~60일 전)
      serviceClient.from("external_transactions").select("id", { count: "exact", head: true }).eq("district", district).gte("transaction_date", sixtyDaysAgo).lt("transaction_date", thirtyDaysAgo),
      serviceClient.from("official_land_prices").select("year, price_per_sqm").eq("pnu", pnu).order("year", { ascending: false }).limit(2),
      serviceClient.from("commercial_district").select("district_name, sales_volume_index, footfall_index").eq("district_code", districtCode).maybeSingle(),
      // 내 매물 (owner_id = 브로커 user.id)
      serviceClient.from("building_ssot_lite").select("id, area_signal, asset_type, price_band, vacancy_signal, fit_summary").eq("owner_id", user.id).eq("status", "public_signal_ready").limit(5),
      // 내 매수자
      serviceClient.from("buyer_intent_lite").select("id, buyer_type, budget_display, budget_min, budget_max, preferred_regions, asset_types, purchase_purpose").eq("owner_id", user.id).limit(5),
      serviceClient.from("broker_profiles").select("slug").eq("user_id", user.id).single(),
      // 최근 매거진 성과
      serviceClient.from("magazine_editions").select("view_count, published_at").eq("broker_id", user.id).eq("status", "published").order("published_at", { ascending: false }).limit(3),
    ]);

    // 실제 활성 구독자 수 집계 (가짜 12명 폴백 제거)
    const { count: activeSubscriberCount } = await serviceClient
      .from("magazine_subscribers")
      .select("id", { count: "exact", head: true })
      .eq("broker_id", user.id)
      .eq("status", "active");

    // ── 내 매물 컨텍스트 ───────────────────────────────────────────────────────
    const myDeals = myDealCards.data || [];
    const myBuyers = myBuyerIntents.data || [];

    const myDealsSummary = myDeals.length > 0
      ? myDeals.map(d => `- ${d.area_signal || "?"} ${d.asset_type || "?"} ${d.price_band || "?"} ${d.vacancy_signal ? `(${d.vacancy_signal})` : ""}`).join("\n")
      : "등록된 매물 없음";

    const myBuyersSummary = myBuyers.length > 0
      ? myBuyers.map(b => `- ${b.buyer_type || "?"} | ${b.budget_display || `${b.budget_min || "?"}~${b.budget_max || "?"}억`} | ${(b.preferred_regions || []).join(",")} | ${(b.asset_types || []).join(",")}`).join("\n")
      : "등록된 매수자 없음";

    // 매거진 성과 요약
    const myMagazines = myMagazineRes.data || [];
    const avgViews = myMagazines.length > 0 ? (myMagazines.reduce((sum, m) => sum + (m.view_count || 0), 0) / myMagazines.length).toFixed(1) : 0;
    const magazineSummary = myMagazines.length > 0
      ? `최근 3건 매거진 평균 조회수: ${avgViews}회`
      : "최근 발행된 매거진 없음";

    // 내 매물 권역과 일치하는 최근 실거래
    const myAreaSignals = new Set(myDeals.map(d => d.area_signal).filter(Boolean));
    const myAreaTransactions = (realTxs.data || []).filter(tx =>
      areaSignals.some(sig => tx.dong?.includes(sig) || tx.address?.includes(sig))
    );

    // ── AI 브리핑 생성 (전체 데이터 소스 균형 배분, 권역 스코프 필터 우선) ───
    // 뉴스를 현재 권역(district / areaSignals / regionKey)에 매칭되는 항목 우선으로 필터링
    const allNewsItems = newsData.data || [];
    const regionMatchedNews = allNewsItems.filter((n) => {
      const regionsArr = Array.isArray(n.regions) ? n.regions.map((r: unknown) => String(r).toLowerCase()) : [];
      if (regionsArr.includes(regionKey) || regionsArr.includes(district.toLowerCase())) return true;
      const text = `${n.title ?? ""} ${n.summary ?? ""}`;
      return text.includes(district) || areaSignals.some((sig) => text.includes(sig));
    });
    const newsItems = regionMatchedNews.length > 0 ? regionMatchedNews : allNewsItems;
    const topicGroups: Record<string, typeof newsItems> = {};
    for (const n of newsItems) {
      const t = n.topic || "market_trend";
      if (!topicGroups[t]) topicGroups[t] = [];
      topicGroups[t].push(n);
    }
    const topicLabels: Record<string, string> = {
      market_trend: "📈 시장동향", transaction: "💰 거래", auction: "🔨 경매",
      rental: "🏢 임대", policy: "📋 정책", development: "🏗️ 개발",
      finance: "💹 금융", regulation: "⚖️ 규제",
    };
    const newsSummaryText = newsItems.length > 0
      ? Object.entries(topicGroups).map(([topic, items]) =>
          `[${topicLabels[topic] || topic}]\n${items.map(n => `  - [${n.source}] ${n.title}: ${n.summary}`).join("\n")}`
        ).join("\n\n")
      : "수집된 뉴스 없음";

    const txSummary = myAreaTransactions.length > 0
      ? myAreaTransactions.map(tx => `${tx.dong || ""} ${tx.address || ""} ${tx.usage_type || ""} ${(Number(tx.transaction_price) / 1e8).toFixed(1)}억원`).join("\n")
      : "실거래 데이터 없음";

    // 경매 데이터 요약
    const auctionSummary = (dbAuctions.data || []).length > 0
      ? (dbAuctions.data || []).map(a => `${a.case_number} | ${a.address} | 감정가 ${(Number(a.appraised_value) / 1e8).toFixed(1)}억 → 최저가 ${(Number(a.minimum_bid) / 1e8).toFixed(1)}억 | ${a.status}`).join("\n")
      : "경매 데이터 없음";

    // 임대시장 데이터 요약 (네이버 뉴스 기반 + 한국부동산원 공식)
    const rentalFromNews = (dbRentals.data || []).length > 0
      ? (dbRentals.data || []).map(r => `${r.building_type} | 보증금 ${r.deposit_avg} | 월세 ${r.monthly_rent_avg} | 공실률 ${r.vacancy_rate} | 출처: ${r.source}`).join("\n")
      : "";
    const rentalFromGov = (dbRentalTrend.data || [])[0];
    const rentalGovText = rentalFromGov
      ? `[한국부동산원 ${rentalFromGov.quarter}] 공실률 ${rentalFromGov.vacancy_rate}% | 임대가격지수 ${rentalFromGov.rental_index}`
      : "";
    const rentalSummary = [rentalFromNews, rentalGovText].filter(Boolean).join("\n") || "임대시장 데이터 없음";

    // 공시지가 추이
    const landPriceInfo = (landPrices.data || []).length >= 2
      ? `최근 ${(landPrices.data || [])[0]?.year}년 ㎡당 ${((landPrices.data || [])[0]?.price_per_sqm || 0).toLocaleString()}원 (전년 ${((landPrices.data || [])[1]?.price_per_sqm || 0).toLocaleString()}원)`
      : "공시지가 데이터 없음";

    let aiBriefing = "";
    let aiHotLeadScript = "";
    let aiRiskNote = "";
    let aiActionList: string[] = [];

    try {
      const systemPrompt = `당신은 한국 꼬마빌딩·상업용 부동산 전문 "1인 브로커 모닝 에디터"입니다.
매일 아침 8시, 현장에서 일하는 1인 브로커에게 오늘 영업에 직결되는 인사이트를 브리핑합니다.

[브리핑 작성 구조 — 소스별 균형 배분 필수]
아래 5가지 데이터 소스를 **균형 있게** 활용하여 5~7줄 브리핑을 작성합니다.
데이터가 있는 소스만 사용하고, "없음"인 소스는 건너뜁니다.

① 📰 시장 뉴스 → 거시 트렌드, 정책 변화, 심리 영향
② 📊 실거래 → 내 매물 시세 포지셔닝, 가격 추세
③ 🔨 경매/공매 → 시장 온도 (최저가율, 유찰률), 투자 기회
④ 🏢 임대시장 → 공실률, 임대료 동향, 임대 전략
⑤ 🏠 내 매물·매수자 → 개인화 연결 (항상 마지막에 "따라서 오늘은..." 형태로)
⑥ 📈 매거진 성과 → 조회수(구독자 반응)에 따른 후속 액션 제안

[각 브리핑 포인트 형식]
**[소스태그]** 핵심 내용 → 브로커 액션 임플리케이션

예시:
**[📰 뉴스]** 서울 오피스 공실률 2.1%로 하락 (한국부동산원) → 임대 협상에서 임대료 인상 여력 확보
**[📊 실거래]** 성수동 근생 80.2억 체결 (국토부) → 내 매물 85억과 비교하면 5% 내 가격 조정 여력
**[🔨 경매]** 상업용 10건 중 8건 유찰 (대법원 경매) → 매수 심리 위축, 급매 물건 모니터링 기회

[할루시네이션 방지 — 절대 규칙]
- 입력 데이터에 있는 수치만 사용하세요
- "데이터 없음"인 소스의 수치를 지어내지 마세요
- 출처가 불분명한 수치/주소/금액은 절대 넣지 마세요

[카톡 문구]
- 3줄 이내, 이모지 1~2개
- 핵심 수치 1개 + 관심 유도 + "자세한 내용은 통화로"

[액션 리스트]
- 2~5개, 데이터 기반 동적 생성
- "누구에게 + 무슨 액션 + 왜(데이터 근거)" 구조
- 가장 긴급한 것 먼저
- **주의: 내 매수자에게 보낼 맞춤형 매물 추천 액션을 반드시 1개 이상 포함하세요.**

출력: 아래 JSON만 출력 (코드블록 없이)`;

      const userPrompt = `
[📰 오늘 시장 뉴스]
${newsSummaryText}

[📊 ${district}(${regionKey.toUpperCase()}) 최근 실거래]
${txSummary}

[🔨 ${district} 경매/공매 동향]
${auctionSummary}

[🏢 ${district} 임대시장]
${rentalSummary}

[🏠 이 브로커의 보유 매물 ${myDeals.length}건]
${myDealsSummary}

[👤 이 브로커의 활성 매수자 ${myBuyers.length}명]
${myBuyersSummary}

[📈 매거진 성과 (피드백 루트)]
${magazineSummary}

출력 JSON:
{
  "briefing": "[소스태그] 포인트 형식으로 5~7줄 (데이터 있는 소스만, 균형 배분)",
  "action_list": ["누구에게 + 무슨 액션 + 왜(데이터 근거)"],
  "hot_lead_script": "카톡 문구 (3줄 이내)",
  "risk_note": "오늘 주의해야 할 시장 위험 신호 1줄"
}`;

      const aiRes = await callLLM({
        systemPrompt,
        userPrompt,
        model: getModel("terra"),
        temperature: 0.2,
        maxTokens: 1500,
      });

      // JSON 파싱
      let contentString = typeof aiRes.content === 'string' ? aiRes.content : JSON.stringify(aiRes.content);
      // 코드블록 제거
      contentString = contentString.replace(/```json\s*/g, '').replace(/```\s*/g, '').trim();
      const jsonMatch = contentString.match(/\{[\s\S]*\}/);
      if (jsonMatch) {
        try {
          const parsed = JSON.parse(jsonMatch[0]);
          aiBriefing = parsed.briefing || parsed.market_briefing || "";

          // Double encoded JSON fix
          if (typeof aiBriefing === 'string' && aiBriefing.trim().startsWith('{')) {
            try {
              const doubleParsed = JSON.parse(aiBriefing);
              aiBriefing = doubleParsed.briefing || aiBriefing;
            } catch (err) { log.warn('[morning-intelligence]', err); }
          }

          aiHotLeadScript = parsed.hot_lead_script || "";
          aiRiskNote = parsed.risk_note || "";
          aiActionList = Array.isArray(parsed.action_list) ? parsed.action_list : [];
        } catch {
          // JSON 파싱 실패 시 — 원문 텍스트 그대로 사용 (하드코딩 없음)
          aiBriefing = contentString;
        }
      } else {
        aiBriefing = contentString;
      }
    } catch {
      // AI 호출 실패 시 — 에러 메시지 표시
      aiBriefing = `⚠️ ${district} 권역 AI 브리핑 생성에 일시적 오류가 발생했습니다. 잠시 후 다시 시도해주세요.`;
      aiHotLeadScript = "";
      aiRiskNote = "";
      aiActionList = ["모닝 인텔리전스 새로고침"];
    }

    // ── 실거래 체결 데이터 ─────────────────────────────────────────────────────
    const yesterdayTransactions = (realTxs.data || []).length > 0
      ? (realTxs.data || []).map(tx => ({
          title: `실거래: ${tx.dong || ""} ${tx.address || ""}`,
          desc: `${tx.usage_type || "상업용"} | ${(Number(tx.transaction_price) / 1e8).toFixed(1)}억 원 | ${tx.building_area || 0}㎡`,
          date: tx.transaction_date,
          tag: "국토부",
          isMyArea: areaSignals.some(sig => (tx.dong || "").includes(sig) || (tx.address || "").includes(sig)),
        }))
      : [];

    // ── 내 매물 vs 실거래 비교 ─────────────────────────────────────────────────
    const myDealsVsMarket = myDeals.slice(0, 3).map(deal => {
      const nearbyTxs = yesterdayTransactions.filter(tx => tx.isMyArea);
      const recentTx = nearbyTxs[0];
      return {
        dealId: deal.id,
        areaSignal: deal.area_signal || "?",
        assetType: deal.asset_type || "?",
        priceBand: deal.price_band || "?",
        nearbyTxDesc: recentTx ? recentTx.desc : null,
        action: nearbyTxs.length > 0 ? "가격 비교 검토 권장" : null,
      };
    });

    // ── 경매/공매 ──────────────────────────────────────────────────────────────
    const auctions = (dbAuctions.data || []).length > 0
      ? (dbAuctions.data || []).map(a => ({
          title: `🔨 ${a.case_number}`,
          desc: `${a.address} | 감정가 ${(Number(a.appraised_value) / 1e8).toFixed(1)}억 | 최저가 ${(Number(a.minimum_bid) / 1e8).toFixed(1)}억 (${a.status})`,
          date: a.auction_date,
          tag: a.court || "법원경매",
          discountPct: a.appraised_value > 0
            ? Math.round((1 - Number(a.minimum_bid) / Number(a.appraised_value)) * 100)
            : 0,
        }))
      : [];

    // ── 임대/공실 ──────────────────────────────────────────────────────────────
    const rentalMarket = (dbRentals.data || []).length > 0
      ? (dbRentals.data || []).map(r => ({
          type: r.building_type === "office_prime" ? "오피스(프라임)" : "중소형 근생/리테일",
          deposit: `${(Number(r.deposit_avg) / 10000).toFixed(0)}만 원`,
          rent: `${(Number(r.monthly_rent_avg) / 10000).toFixed(1)}만 원`,
          vacancy: `${r.vacancy_rate}%`,
          source: r.source || "수집 데이터",
        }))
      : [];

    // ── 한국부동산원 공식 임대동향 (rental_trend_data) ─────────────────────────
    const rentalTrendRow = (dbRentalTrend.data || [])[0];
    const rentalTrend = rentalTrendRow ? {
      quarter: rentalTrendRow.quarter,
      vacancyRate: rentalTrendRow.vacancy_rate,
      rentalIndex: rentalTrendRow.rental_index,
      source: "한국부동산원",
    } : null;

    // ── 복합 투자자 심리 지수 (관측 부재 시 50 하드코딩 금지) ──────────────
    // (A) 뉴스 심리 40%: bullish=80 / neutral=50 / bearish=20
    const newsSentimentMap: Record<string, number> = { bullish: 80, neutral: 50, bearish: 20 };
    const newsScores = newsItems
      .filter((n) => n.sentiment && n.sentiment in newsSentimentMap)
      .map((n) => newsSentimentMap[n.sentiment as string]);
    const newsSentiment =
      newsScores.length > 0
        ? newsScores.reduce((a, b) => a + b, 0) / newsScores.length
        : null;

    // (B) 경매 최저가율 30%: minimum_bid / appraised_value (낙찰가율 프록시)
    const auctionRatios = (dbAuctions.data || [])
      .filter((a) => Number(a.appraised_value) > 0)
      .map((a) => Math.min(100, (Number(a.minimum_bid) / Number(a.appraised_value)) * 100));
    const auctionSentiment =
      auctionRatios.length > 0
        ? auctionRatios.reduce((a, b) => a + b, 0) / auctionRatios.length
        : null;

    // (C) 거래량 변화율 30%: 최근 30일 vs 이전 30일 ("0건에서 N건" 표기 포함)
    const recentCount = recentTxCount?.count ?? 0;
    const prevCount = prevTxCount?.count ?? 0;
    const volumeTransition =
      prevCount === recentCount ? `${recentCount}건 유지` : `${prevCount}건에서 ${recentCount}건`;
    const volumeChangePct =
      prevCount > 0 ? Math.round((((recentCount / prevCount) - 1) * 100) * 10) / 10 : null;
    const volumeSentiment =
      prevCount > 0
        ? Math.min(100, Math.max(0, 50 + ((recentCount / prevCount) - 1) * 100))
        : recentCount > 0
          ? 70
          : null;

    const weightedParts: Array<{ score: number; weight: number }> = [];
    if (newsSentiment != null) weightedParts.push({ score: newsSentiment, weight: 0.4 });
    if (auctionSentiment != null) weightedParts.push({ score: auctionSentiment, weight: 0.3 });
    if (volumeSentiment != null) weightedParts.push({ score: volumeSentiment, weight: 0.3 });

    const totalWeight = weightedParts.reduce((sum, p) => sum + p.weight, 0);
    const averageSentiment =
      totalWeight > 0
        ? Math.round(weightedParts.reduce((sum, p) => sum + p.score * p.weight, 0) / totalWeight)
        : null;
    const sentimentDataPoints = {
      newsCount: newsScores.length,
      auctionCount: auctionRatios.length,
      recentTxCount: recentCount,
      prevTxCount: prevCount,
      volumeTransition,
      volumeChangePct,
      dataStatus: averageSentiment != null ? ("observed" as const) : ("insufficient_data" as const),
    };

    const sentimentStatus =
      averageSentiment == null
        ? "분석 자료 없음"
        : averageSentiment >= 70
          ? "과열 (Overheated)"
          : averageSentiment <= 40
            ? "위축 (Contracted)"
            : "보합 (Neutral)";
    const sentimentDescription =
      averageSentiment == null
        ? "최근 30일 실거래·경매·뉴스 관측 표본이 부족하여 심리 지수를 산출하지 않았습니다."
        : averageSentiment >= 70
          ? "매도호가가 상승하고 리모델링 목적의 선매수 문의가 가열되는 국면입니다."
          : averageSentiment <= 40
            ? "임차 공실 경계감과 이자 부담으로 매수 결정이 보류되는 시점입니다."
            : "매도인과 매수인 간 호가 갭이 존재하여 관망세가 짙은 구간입니다.";

    // ── 공시지가 ───────────────────────────────────────────────────────────────
    const landPriceArr = landPrices.data || [];
    let landPriceTrend = null;
    if (landPriceArr.length >= 2) {
      const latest = Number(landPriceArr[0].price_per_sqm);
      const prev = Number(landPriceArr[1].price_per_sqm);
      const pct = ((latest - prev) / prev) * 100;
      landPriceTrend = { pnu, latestYear: landPriceArr[0].year, latestPrice: latest, prevPrice: prev, changePct: Math.round(pct * 10) / 10 };
    }

    // ── 상권 분석 ──────────────────────────────────────────────────────────────
    const commercialDistrict = cdData.data
      ? { name: cdData.data.district_name, salesIndex: Number(cdData.data.sales_volume_index || 0), footfallIndex: Number(cdData.data.footfall_index || 0) }
      : null;

    // ── 신축/리모델링 ──────────────────────────────────────────────────────────
    const { data: dbPermits } = await serviceClient
      .from("construction_permits")
      .select("text, detail")
      .ilike("text", `%${escapeIlike(district)}%`)
      .order("created_at", { ascending: false })
      .limit(3);
    const constructionPermits = (dbPermits || []).map(p => ({ text: p.text, detail: p.detail }));

    // ── 공개 브리핑 공유 URL ───────────────────────────────────────────────────
    const today = new Date().toISOString().split("T")[0].replace(/-/g, "");
    const sharingUrl = `/pulse/${regionKey}/daily?date=${today}`;
    let brokerSlug = brokerProfileResult?.data?.slug || null;
    
    if (!brokerSlug) {
      const emailPrefix = user.email?.split("@")[0] || `broker-${user.id.slice(0, 8)}`;
      brokerSlug = emailPrefix.replace(/[^a-zA-Z0-9-]/g, "-").toLowerCase();
      
      const { data: existingBp } = await serviceClient
        .from("broker_profiles")
        .select("user_id")
        .eq("user_id", user.id)
        .maybeSingle();
      
      if (existingBp) {
        await serviceClient
          .from("broker_profiles")
          .update({ slug: brokerSlug, is_public: true })
          .eq("user_id", user.id);
      } else {
        await serviceClient
          .from("broker_profiles")
          .insert({ user_id: user.id, slug: brokerSlug, is_public: true });
      }
    }

    return NextResponse.json({
      success: true,
      region,
      district,
      scope: {
        region: regionKey,
        district,
        periodStart: thirtyDaysAgo,
        periodEnd: new Date().toISOString().split("T")[0],
        brokerId: user.id,
        officeId,
      },
      sharingUrl,
      brokerSlug,
      myStats: {
        dealCardCount: myDeals.length,
        buyerCount: myBuyers.length,
        magazineStats: {
          viewCount: Number(avgViews) || 0,
          subscriberCount: activeSubscriberCount ?? 0,
          lastPublishDate: myMagazines.length > 0 && myMagazines[0].published_at 
            ? new Date(myMagazines[0].published_at).toISOString().slice(0, 10) 
            : undefined
        }
      },
      data: {
        briefing: aiBriefing,
        hotLeadScript: aiHotLeadScript,
        riskNote: aiRiskNote,
        actionList: aiActionList,
        yesterdayTransactions,
        myDealsVsMarket,
        auctions,
        rentalMarket,
        rentalTrend,
        sentiment: {
          score: averageSentiment,
          status: sentimentStatus,
          description: sentimentDescription,
          dataPoints: sentimentDataPoints,
        },
        landPriceTrend,
        commercialDistrict,
        constructionPermits,
      },
      timestamp: new Date().toISOString(),
    });
  } catch (err: unknown) {
    log.error("[api/broker/morning-intelligence] GET Error:", err);
    return NextResponse.json({ error: err instanceof Error ? err.message : "서버 오류" }, { status: 500 });
  }
}
