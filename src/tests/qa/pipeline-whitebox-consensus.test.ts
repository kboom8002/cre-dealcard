/**
 * @file src/tests/qa/pipeline-whitebox-consensus.test.ts
 * @description 3-LLM(Gemini · Claude · ChatGPT) 화이트박스 파이프라인 감사 3/3 만장일치 6대 불변식 회귀 테스트 스위트.
 *
 * 검증 축:
 *  1) 권역 키 정규화(`mapo_yongsan/songpa_gangdong/bundang_pangyo`), 누락 상권(`논현·도산`, `신촌·이대`) 복원,
 *     7종 부분문자열 오탐(`수인분당선`, `강북구 미아동`, `(세종=연합뉴스)`, `지방이전`, `신사옥`, `강남구의`, `대구 중구`) 0건,
 *     R-ONE 2026Q3 오피스 개편 단절 가드 및 0% 무표본 결측 방어
 *  2) 오프토픽 2차 방역(`코람코 임원인사` HR PR, `모아주택` 순수 공동주택, `557% 기록` 절단 요약, 공식 발표 제목 복붙 스텁) 100% 차단 &
 *     결정론적 사건 클러스터링(`SK하이닉스 역삼 3,135평` 3건, `피치 3.75%` 3건, `제22차 도시·건축공동위` 다매체 병합)
 *  3) 호 기간 하드 바운딩(`2026-11` 월간호에 `2026-12-25` 기사 원천 차단), 과거 기준금리 회고(`4af864c9`, `2021~2024년 3.50%`) 및
 *     현행 금리 불일치 차단, 통계 출처 `fetched_at` 대신 실제 기준 시점(`2026-Q3`, `2026-10`) 표기,
 *     Gate G12(`10월 4.55%` vs `11월 3.25%` 시점 역전, 거짓 권역 포장, 심의 단계 과장) 차단
 *  4) 헌법 §4 확정 창(`settled_30d`, D-60~D-31) 및 30억~300억 코어 매물 우선 대표 선정, `StoryAtomV12` 세부 상권 공실 격차(`신촌 22.35% vs 망원역 2.27%`) 합성,
 *     월간 차트 표본 부족 시 서울 전체 무음 대체 영구 금지 및 집합건물 제외
 *  5) 8권역 공동 편성기(`allocateEditionsAcrossRegions`): 단일 전국 거시 사건 노출 `<= 2`개 권역 · 리드 `<= 1`개 권역,
 *     세부 권역 로컬/StoryAtom 리드 우선 배정, 기노출(`recentUsedByRegion`) 재합류 0건
 *  6) OpenDART `B+I`(`유형자산양수·취득·처분`) 분류 및 비부동산 설비 제외, 서울시 심의(`committee`) vs 결정고시(`gosi`) 분리,
 *     세움터 건축인허가·온비드 공매 법정동 정규화(지번 비노출), `magazine-dispatch-worker` 발송 잠금 시 무쿼리 즉시 반환(`SEND_LOCKED`)
 */

import { NextRequest } from "next/server";
import { afterEach, describe, expect, it, vi } from "vitest";
import {
  assignCanonicalEventClusters,
  evaluateCreArticleEligibility,
  resolveCanonicalStatPeriodMeta,
  resolveEditionPeriodWindow,
  verifyArticleTemporalAndMacroIntegrity,
} from "@/domain/editorial";
import { detectStandardRegions } from "@/domain/external/collector-regions";
import { parseOnbidXmlItems } from "@/domain/external/onbid-collector";
import { classifyOpenDartCreReport } from "@/domain/external/opendart-cre-collector";
import { extractDongOnlyFromPlatPlc } from "@/domain/external/permit-collector";
import { buildExternalNewsRowsFromPrimaryEvents } from "@/domain/external/primary-events-persister";
import { classifySeoulUrbanPlanStageAndDecision } from "@/domain/external/seoul-urban-plan-collector";
import {
  CANONICAL_METRO_REGIONS,
  RONE_SUBMARKET_KEYS_SSOT,
  SEMAS_DB_KEYS_BY_REGION,
  hasRoneSeriesBreakBetween,
  isValidPositiveRoneVacancy,
  matchCanonicalRegionsInText,
  normalizeToExtendedRegionScope,
} from "@/domain/market/region-keys";
import { allocateEditionsAcrossRegions } from "@/domain/magazine/v11/edition-planner";
import { buildFactPackFromRows } from "@/domain/magazine/v11/fact-pack-builder";
import { evaluateGateG11 } from "@/domain/magazine/v11/gate-g11-editorial-honesty";
import { computeFactPackHash } from "@/domain/magazine/v11/gates-g01-g06";
import { buildRegionalAnchorFacts } from "@/domain/magazine/v11/regional-anchor-facts";
import { buildRegionalDataStoryAtoms } from "@/domain/magazine/v11/story-atoms";
import { rankAndSelectTopics } from "@/domain/magazine/v11/topic-ranker";
import type { DraftV115, FactPackV11 } from "@/domain/magazine/v11/types";
import {
  buildMonthlyChartsFromRows,
  buildTopicCandidatesFromPack,
} from "@/domain/magazine/v11/v11-live-batch";

describe("1. 권역 키 단일화 · 누락 상권 복원 · 7대 부분문자열 오매핑 방어", () => {
  it("normalizes collector aliases (mapo_yongsan, songpa_gangdong, bundang_pangyo) and maps SEMAS/R-ONE keys", () => {
    expect(normalizeToExtendedRegionScope("mapo_yongsan")).toBe("mapo");
    expect(normalizeToExtendedRegionScope("songpa_gangdong")).toBe("songpa");
    expect(normalizeToExtendedRegionScope("bundang_pangyo")).toBe("bundang");
    expect(SEMAS_DB_KEYS_BY_REGION.mapo).toContain("mapo_yongsan");
    expect(SEMAS_DB_KEYS_BY_REGION.songpa).toContain("songpa_gangdong");
    expect(SEMAS_DB_KEYS_BY_REGION.bundang).toContain("bundang_pangyo");

    // 3-LLM 합의 RC-01: 누락되었던 논현·도산 및 신촌·이대 R-ONE 키 복원 확인
    expect(RONE_SUBMARKET_KEYS_SSOT.gbd).toContain("gbd_nonhyeon_dosan");
    expect(RONE_SUBMARKET_KEYS_SSOT.mapo).toContain("mapo_sinchon");
  });

  it("blocks all 7 empirical substring geo-mismappings observed in 02-live-db-sample-pack.json", () => {
    // 1) 수인분당선 / 신분당선 -> 분당 오탐 금지 (44b36752)
    expect(matchCanonicalRegionsInText("인천 미추홀구 수인분당선 역세권 개발")).not.toContain("bundang");
    expect(matchCanonicalRegionsInText("신분당선 연장선 광교 노선 점검")).not.toContain("bundang");

    // 2) 강북구 미아동 -> 송파 오탐 금지 (400ffa7e)
    const miaRegions = detectStandardRegions("서울시, 강북구 미아동 역세권 활성화 사업 심의 통과");
    expect(miaRegions).not.toContain("songpa_gangdong");
    expect(miaRegions).toContain("seoul_other");

    // 3) (세종=연합뉴스) 발신지 데이트라인 -> 지방 오탐 금지 (83a6ee4e)
    const wireVerdict = evaluateCreArticleEligibility({
      title: "국세청, 꼬마빌딩 비주거용 부동산 감정평가 과세 확대",
      summary: "(세종=연합뉴스) 국세청이 서울 수도권 상업용 빌딩 감정평가 대상을 넓힌다.",
      regions: ["all"],
    });
    expect(wireVerdict.eligible).toBe(true);
    expect(matchCanonicalRegionsInText("국세청 비주거용 빌딩 감정평가", "(세종=연합뉴스) 서울 빌딩 대상")).not.toContain("provincial");

    // 4) 지방이전 -> 방이동(송파) 오탐 금지
    expect(matchCanonicalRegionsInText("공공기관 지방이전에 오피스 매물 15.9조 출회")).not.toContain("songpa");

    // 5) 신사옥 -> 신사동(강남) 오탐 금지
    expect(matchCanonicalRegionsInText("중견기업 사옥 이전… 판교 신사옥 준공")).toEqual(["bundang"]);

    // 6) 강남구의 / 구의회 -> 구의동(성수·광진) 오탐 금지
    expect(matchCanonicalRegionsInText("강남구의 상업용 빌딩 거래와 강남구의회 조례안")).toEqual(["gbd"]);

    // 7) 대구 중구 / 부산 중구 -> 도심 CBD 오탐 금지 (182e9292)
    expect(matchCanonicalRegionsInText("대구 중구 동성로 상가 공실 장기화")).toEqual(["provincial"]);
  });

  it("guards R-ONE 2026-Q3 office sample redesign series break and 0% small-retail missing values", () => {
    expect(hasRoneSeriesBreakBetween("RONE_OFFICE_VACANCY", "2026-Q2", "2026-Q3")).toBe(true);
    expect(hasRoneSeriesBreakBetween("RONE_RETAIL_VACANCY", "2026-Q2", "2026-Q3")).toBe(false);
    expect(isValidPositiveRoneVacancy("RONE_SMALL_RETAIL_VACANCY", 0)).toBe(false);
    expect(isValidPositiveRoneVacancy("RONE_RETAIL_VACANCY", 0.6)).toBe(true);
  });
});

describe("2. 오프토픽 2차 방역 & 결정론적 사건 클러스터링", () => {
  it("blocks corporate HR PR (코람코 임원인사), pure residential supply (모아주택), truncated decimals (557% 기록), and title-echo stubs", () => {
    // 코람코 임원인사 5건 유형 (330cd0d7 등)
    const hrRes = evaluateCreArticleEligibility({
      title: "코람코자산신탁, 2027년 정기 임원인사 및 조직개편 단행",
      summary: "리츠와 부동산신탁 부문 부사장 승진 인사를 실시했다.",
    });
    expect(hrRes.eligible).toBe(false);
    expect(hrRes.reason).toBe("corporate_hr_pr");

    // 모아주택/모아타운 순수 공동주택 공급 (bb6c9c5c, fe0a85c2)
    const moaRes = evaluateCreArticleEligibility({
      title: "마포구 망원동 모아타운 관리계획 통과… 모아주택 820세대 공급",
      summary: "노후 저층 주거지에 공동주택 단지가 들어선다.",
    });
    expect(moaRes.eligible).toBe(false);
    expect(moaRes.reason).toBe("pure_residential_supply");

    // 소수점 앞자리 절단 스텁 ('21.557%' -> '557% 기록')
    const truncRes = evaluateCreArticleEligibility({
      title: "청담 상가 공실률 점검",
      summary: "557% 기록하며 상업용 빌딩 임대 시장의 불확실성이 커졌다.",
    });
    expect(truncRes.eligible).toBe(false);
    expect(truncRes.reason).toBe("truncated_or_echo_stub");

    // 제목 단순 복붙 공식 발표 스텁 (b10a3059)
    const echoRes = evaluateCreArticleEligibility({
      title: "금융안정보고서(2026년 12월)",
      summary: "한국은행 공식 보도자료 공식 발표: 금융안정보고서(2026년 12월)",
    });
    expect(echoRes.eligible).toBe(false);
    expect(echoRes.reason).toBe("truncated_or_echo_stub");

    // 실제 기업 사옥 매입 기사는 정상 통과
    const hqDeal = evaluateCreArticleEligibility({
      title: "SK하이닉스, 강남 역삼동 3,135평 신사옥 부지 매입",
      summary: "강남권 업무용 빌딩 부지를 매입해 R&D 거점을 확충한다.",
    });
    expect(hqDeal.eligible).toBe(true);
  });

  it("merges fragmented multi-press articles for SK Hynix, Fitch 3.75%, and 22nd Urban Committee into single canonical clusters", () => {
    const articles = [
      { id: "h1", title: "SK하이닉스, 강남에 신사옥 짓는다…역삼동 3135평 부지 매입", published_at: "2026-12-24T01:00:00Z", event_cluster_id: "c1" },
      { id: "h2", title: "SK하이닉스 역삼동 3,135평 업무용 부지 매입 확정", published_at: "2026-12-24T04:00:00Z", event_cluster_id: "c2" },
      { id: "h3", title: "강남 역삼동 3135평 사옥 부지 품은 SK하이닉스", published_at: "2026-12-24T07:00:00Z", event_cluster_id: "c3" },
      { id: "f1", title: "피치, 한국 기준금리 내년 3.75% 도달 전망", published_at: "2026-12-24T02:00:00Z", event_cluster_id: "c4" },
      { id: "f2", title: "신용평가사 피치 “한은 기준금리 3.75%까지 인상 전망”", published_at: "2026-12-24T05:00:00Z", event_cluster_id: "c5" },
      { id: "u1", title: "서울시 제22차 도시·건축공동위원회, 역세권 지구단위계획 수정가결", published_at: "2026-12-24T03:00:00Z", event_cluster_id: "c6" },
      { id: "u2", title: "제22차 서울시 도시건축공동위 개최… 지구단위계획안 심의 통과", published_at: "2026-12-24T06:00:00Z", event_cluster_id: "c7" },
    ];
    const clustered = assignCanonicalEventClusters(articles);
    const byId = new Map(clustered.map((r) => [r.id, r.event_cluster_id]));

    expect(byId.get("h1")).toBe(byId.get("h2"));
    expect(byId.get("h2")).toBe(byId.get("h3"));
    expect(byId.get("f1")).toBe(byId.get("f2"));
    expect(byId.get("u1")).toBe(byId.get("u2"));
    expect(new Set(clustered.map((r) => r.event_cluster_id)).size).toBe(3);
  });
});

describe("3. 호 기간 하드 바운딩 · 기준금리 교차검증 · 통계 실제 시점 · Gate G12", () => {
  it("caps monthly 2026-11 cutoff at Nov 30 and rejects Dec 2026 leaks, 2021~2024 retrospectives, and wrong current base rates", () => {
    const win = resolveEditionPeriodWindow("monthly", "2026-11", "2026-12-25T08:00:00.000Z");
    expect(win.periodStartYmd).toBe("2026-11-01");
    expect(win.periodEndYmd).toBe("2026-11-30");

    // 2026-12-25 기사가 2026-11 월간호에 유입되는 것 차단 (RC-03)
    const decLeak = verifyArticleTemporalAndMacroIntegrity(
      { title: "한은 금융안정보고서", published_at: "2026-12-25T02:00:00Z" },
      { floorIso: win.floorIso, cutoffIso: win.cutoffIso, latestBokBaseRatePct: 3.25 },
    );
    expect(decLeak.ok).toBe(false);
    expect(decLeak.verdict).toBe("REJECT_OUTSIDE_PERIOD");

    // 과거 2021~2024년 기준금리 3.50% 회고 기사 차단 (4af864c9)
    const retro = verifyArticleTemporalAndMacroIntegrity(
      {
        title: "2021년~2024년 기준금리 인상기가 상업용 빌딩에 남긴 교훈",
        summary: "2023년 기준금리 3.50% 구간에서 중소형 빌딩 거래가 급감했다.",
        published_at: "2026-12-24T01:00:00Z",
      },
      { floorIso: "2026-12-18T00:00:00Z", cutoffIso: "2026-12-25T00:00:00Z", latestBokBaseRatePct: 3.25 },
    );
    expect(retro.ok).toBe(false);
    expect(retro.verdict).toBe("REJECT_PAST_RETROSPECTIVE");

    // 현행 한국 기준금리를 2.50%로 잘못 단정한 기사 차단
    const wrongRate = verifyArticleTemporalAndMacroIntegrity(
      {
        title: "빌딩 담보대출 이자 점검",
        summary: "현재 한국은행 기준금리는 연 2.50%로 동결된 상태다.",
        published_at: "2026-12-24T01:00:00Z",
      },
      { floorIso: "2026-12-18T00:00:00Z", cutoffIso: "2026-12-25T00:00:00Z", latestBokBaseRatePct: 3.25 },
    );
    expect(wrongRate.ok).toBe(false);
    expect(wrongRate.verdict).toBe("REJECT_BASE_RATE_MISMATCH");

    // 피치의 미래 전망('3.75% 전망')은 정상 통과
    const forecastOk = verifyArticleTemporalAndMacroIntegrity(
      {
        title: "피치, 한국 기준금리 3.75% 도달 전망",
        summary: "내년 상반기 기준금리가 3.75%에 이를 것으로 전망했다.",
        published_at: "2026-12-24T01:00:00Z",
      },
      { floorIso: "2026-12-18T00:00:00Z", cutoffIso: "2026-12-25T00:00:00Z", latestBokBaseRatePct: 3.25 },
    );
    expect(forecastOk.ok).toBe(true);
  });

  it("uses true statistical period instead of fetched_at and enforces Gate G12 (vintage inversion, fake regionalization, stage overclaim)", () => {
    const q3Meta = resolveCanonicalStatPeriodMeta("2026-Q3", "2026-12-25T00:00:00.000Z");
    expect(q3Meta.periodAsOfIso).toBe("2026-09-30T00:00:00.000Z");
    expect(q3Meta.naturalPeriodKo).toBe("2026년 3분기");

    const packBase: Omit<FactPackV11, "packHash"> = {
      id: "pack-g12-test",
      mode: "live",
      cutoff: "2026-12-25T00:00:00.000Z",
      lowNews: false,
      sources: [
        {
          id: "src-nat",
          url: "https://www.hankyung.com/article/1",
          publisher: "한국경제",
          publishedAt: "2026-12-24T02:00:00.000Z",
          fetchedAt: "2026-12-25T00:00:00.000Z",
          locator: "피치 기준금리 3.75% 전망",
          snapshotHash: "h1",
          rights: "facts-only",
          attribution: "한국경제",
        },
      ],
      facts: [
        {
          id: "f-nat",
          sourceIds: ["src-nat"],
          eventId: "ev-fitch",
          region: "all",
          place: "전국",
          asset: "news",
          stage: "committee",
          structure: "financing",
          metric: "신용평가사 피치가 한국 기준금리 연 3.75% 도달 전망을 제시했습니다.",
          denominator: "연 기준금리(%)",
          sample: { kind: "case", n: 1, row: "1" },
          status: "final",
          eventAt: "2026-12-24T02:00:00.000Z",
          firstPublicAt: "2026-12-24T02:00:00.000Z",
          asOf: "2026-12-24",
          comparisonMode: "lead",
        },
        {
          id: "f-base",
          sourceIds: ["src-nat"],
          eventId: "ev-base",
          region: "all",
          asset: "macro",
          stage: "observation",
          structure: "macro",
          seriesId: "BOK_BASE_RATE",
          metric: "한국은행 기준금리 연 3.25%",
          denominator: "연 %",
          sample: { kind: "series" },
          status: "final",
          eventAt: "2026-11-30T00:00:00.000Z",
          firstPublicAt: "2026-11-30T00:00:00.000Z",
          asOf: "2026-11",
        },
        {
          id: "f-loan",
          sourceIds: ["src-nat"],
          eventId: "ev-loan",
          region: "all",
          asset: "macro",
          stage: "observation",
          structure: "macro",
          seriesId: "BOK_CORP_LOAN_NEW",
          metric: "기업 신규대출 평균금리 연 4.55%",
          denominator: "연 %",
          sample: { kind: "series" },
          status: "final",
          eventAt: "2026-10-31T00:00:00.000Z",
          firstPublicAt: "2026-10-31T00:00:00.000Z",
          asOf: "2026-10",
        },
      ],
      rules: [],
    };
    const pack: FactPackV11 = { ...packBase, packHash: computeFactPackHash(packBase) };

    const badDraft: DraftV115 = {
      cadence: "daily",
      packHash: pack.packHash,
      audience: "buyer",
      region: "songpa",
      period: ["2026-12-22", "2026-12-25"],
      factTable: [],
      cover: {
        title: { text: "조달금리 전망 상향… 빌딩 대출 이자 점검", slots: [], claims: [] },
        lead: { text: "금리 전망과 대출 조건을 점검합니다.", slots: [], claims: [] },
      },
      briefing: [
        { text: "11월 기준금리 인상 뒤 기업 신규대출 평균금리가 연 4.55%로 집계됐습니다.", slots: [], claims: [] },
      ],
      teaser: { title: { text: "조달금리 점검", slots: [], claims: [] }, bullets: [] },
      cards: [
        {
          id: "c1",
          eventId: "ev-fitch",
          leadFactId: "f-nat",
          channel: "economy_finance",
          memoTone: "sky",
          headline: { text: "송파 빌딩 100억 가정, 피치 기준금리 3.75% 전망", slots: [], claims: [] },
          strip: [],
          kpiItems: [{ text: "기준금리 전망 3.75%", tone: "red", factIds: ["f-nat"] }],
          zoneA: { text: "해당 안건은 최종 확정되어 인허가 완료됐으며 기준금리 전망은 연 3.75%입니다.", slots: [], claims: [] },
          zoneB: { text: "은행 대출 제안서의 변동금리 상단을 확인해 보십시오.", slots: [], claims: [] },
          pointLabel: "매수 포인트",
          notes: [],
          sourceRefs: [],
        },
      ],
      charts: [],
      l3: [],
      sourceRefs: [],
    };

    const g11 = evaluateGateG11(badDraft, pack);
    const codes = g11.findings.map((f) => f.code);
    expect(codes).toContain("G12_RATE_VINTAGE_INVERSION");
    expect(codes).toContain("G12_FAKE_LOCALIZED_NATIONAL");
    expect(codes).toContain("G12_STAGE_OVERCLAIM");
  });
});

describe("4. 헌법 §4 확정 창 · StoryAtomV12 · 월간 차트 무음 대체 금지", () => {
  it("synthesizes Mapo 20.08%p R-ONE vacancy spread atom & settled_30d 30~300억 core deal atom (excluding 2,615억 mega-deal)", () => {
    const cutoffIso = "2026-12-25T00:00:00.000Z";
    const txRows = [
      // 초고액 2,615억 랜드마크는 코어 스토리 아톰에서 제외되어야 함
      { id: "mega", district: "마포구", dong: "공덕동", sigungu_code: "11440", transaction_date: "2026-11-10", transaction_price: 261_500_000_000, land_area: 4500, usage_type: "업무시설" },
      // 확정 창(D-60~D-31: 10/26~11/24) 내 85억 코어 통건물
      { id: "core1", district: "마포구", dong: "서교동", sigungu_code: "11440", transaction_date: "2026-11-12", transaction_price: 8_500_000_000, land_area: 330.58, usage_type: "근린생활시설" },
      // 최근 30일(12/20) 잠정 거래는 확정 스토리 아톰에 섞이면 안 됨
      { id: "flash1", district: "마포구", dong: "연남동", sigungu_code: "11440", transaction_date: "2026-12-20", transaction_price: 6_200_000_000, land_area: 220, usage_type: "근린생활시설" },
    ];
    const macroRows = [
      { provider: "reb_rone", series_code: "RONE_RETAIL_VACANCY", region_key: "mapo_sinchon", period_label: "2026-Q3", value: 22.35, fetched_at: cutoffIso },
      { provider: "reb_rone", series_code: "RONE_RETAIL_VACANCY", region_key: "mapo_hongdae", period_label: "2026-Q3", value: 10.62, fetched_at: cutoffIso },
      { provider: "reb_rone", series_code: "RONE_RETAIL_VACANCY", region_key: "mapo_mangwon", period_label: "2026-Q3", value: 2.27, fetched_at: cutoffIso },
    ];

    const atoms = buildRegionalDataStoryAtoms({
      regionKey: "mapo",
      cutoffIso,
      txRows,
      macroRows,
    });
    const roneAtom = atoms.facts.find((f) => f.asset === "story_atom_rone_spread")!;
    const txAtom = atoms.facts.find((f) => f.asset === "regional_anchor_tx_core")!;

    expect(roneAtom).toBeDefined();
    expect(roneAtom.metric).toContain("신촌·이대");
    expect(roneAtom.metric).toContain("22.35%");
    expect(roneAtom.metric).toContain("2.27%");
    expect(roneAtom.metric).toContain("20.08%p");
    expect(roneAtom.firstPublicAt).toBe("2026-09-30T00:00:00.000Z");

    expect(txAtom).toBeDefined();
    expect(txAtom.comparisonMode).toBe("context");
    expect(txAtom.metric).toContain("서교동");
    expect(txAtom.metric).toContain("85억 원");
    expect(txAtom.metric).not.toContain("2,615억");
    expect(txAtom.metric).not.toContain("연남동");

    // regional-anchor-facts 역시 확정 창에서 2,615억 대신 85억 코어 매물을 대표 사례로 우선 소개해야 함
    const anchors = buildRegionalAnchorFacts({
      regionKey: "mapo",
      cadence: "weekly",
      cutoffIso,
      txRows,
      macroRows,
      myMoneyImpact: null,
    });
    const txAnchor = anchors.facts.find((f) => f.asset === "regional_anchor_tx")!;
    expect(txAnchor.metric).toContain("중소형 코어 사례는 마포구 서교동 근린생활시설 85억 원");
  });

  it("never silently substitutes Seoul-wide transactions when a sub-region has < 6 monthly rows and filters out strata units", () => {
    const txRows = [
      { id: "b1", district: "성남시 분당구", dong: "정자동", sigungu_code: "41135", transaction_date: "2026-10-15", transaction_price: 9_000_000_000, usage_type: "업무시설" },
      { id: "b2", district: "성남시 분당구", dong: "서현동", sigungu_code: "41135", transaction_date: "2026-11-10", transaction_price: 11_000_000_000, usage_type: "근린생활시설" },
      { id: "strata", district: "성남시 분당구", dong: "삼평동", sigungu_code: "41135", transaction_date: "2026-11-12", transaction_price: 1_200_000_000, building_type: "집합건물", usage_type: "오피스텔" },
      // 타 권역(강남) 대량 거래 10건이 섞여 있어도 분당 차트에 절대 유입되면 안 됨
      ...Array.from({ length: 10 }, (_, idx) => ({
        id: `g-${idx}`,
        district: "강남구",
        dong: "역삼동",
        sigungu_code: "11680",
        transaction_date: "2026-11-05",
        transaction_price: 15_000_000_000,
        usage_type: "근린생활시설",
      })),
    ];
    const charts = buildMonthlyChartsFromRows(
      txRows,
      [{ provider: "bok_ecos", series_code: "BOK_BASE_RATE", period_label: "2026-11", value: 3.25 }],
      "bundang",
    );
    expect(charts[0]!.title.text).toContain("분당·판교");
    expect(charts[0]!.title.text).not.toContain("서울 전체");
    // 집합건물 1건과 강남 10건이 모두 제외되어 10월 1건, 11월 1건만 정확히 집계
    expect(charts[0]!.series[0]!.values).toEqual([1, 1]);
  });
});

describe("5. 8권역 공동 편성기 (EditionPlanner) — 거시 기사 단작화 차단", () => {
  it("caps any single national event to <= 2 regions and <= 1 lead across all 8 canonical regions while prioritizing local/StoryAtom leads", () => {
    const cutoffIso = "2026-12-25T00:00:00.000Z";
    const candidatesByRegion: Record<string, ReturnType<typeof rankAndSelectTopics>["selected"]> = {};

    const sharedNationalNews = [
      { id: "nat1", title: "한국은행 금융안정보고서… 자영업·비주거 담보대출 연체율 점검", summary: "비주거 부동산 대출 건전성을 점검했다.", published_at: "2026-12-24T05:00:00Z", regions: ["all"], event_cluster_id: "ev-nat-bok" },
      { id: "nat2", title: "피치, 한국 기준금리 연 3.75% 전망… 빌딩 조달금리 변수", summary: "기준금리 전망 상향으로 빌딩 이자 부담이 주목된다.", published_at: "2026-12-24T04:00:00Z", regions: ["all"], event_cluster_id: "ev-nat-fitch" },
      { id: "nat3", title: "국세청, 상업용 꼬마빌딩 감정평가 과세 대상 확대", summary: "상속·증여 시 비주거 빌딩 감정평가 사업이 확대된다.", published_at: "2026-12-24T03:00:00Z", regions: ["all"], event_cluster_id: "ev-nat-tax" },
      { id: "nat4", title: "HUG, 임대리츠 회사채 보증으로 상업용 PF 조달금리 인하", summary: "리츠 조달 구조 다변화가 추진된다.", published_at: "2026-12-24T02:00:00Z", regions: ["all"], event_cluster_id: "ev-nat-reits" },
    ];

    for (const rk of CANONICAL_METRO_REGIONS) {
      const localNewsOrAtom =
        rk === "seoul_all"
          ? []
          : [
              {
                id: `loc-${rk}`,
                title: `${rk.toUpperCase()} 권역 역세권 업무용 빌딩 120억 원 매각 체결`,
                summary: "중소형 사옥 실수요 법인이 매입했다.",
                published_at: "2026-12-24T06:00:00Z",
                regions: [rk],
                event_cluster_id: `ev-local-${rk}`,
              },
            ];
      const pack = buildFactPackFromRows({
        id: `pack-${rk}`,
        mode: "live",
        cutoffIso,
        region: rk,
        newsRows: [...localNewsOrAtom, ...sharedNationalNews],
      });
      const ranked = rankAndSelectTopics(buildTopicCandidatesFromPack(pack, rk), { targetCount: 20 });
      candidatesByRegion[rk] = ranked.selected;
    }

    const { planByRegion, exposureLedger } = allocateEditionsAcrossRegions({
      cadence: "daily",
      candidatesByRegion,
      recentUsedByRegion: { gbd: new Set(["ev-nat-bok"]) },
      maxRegionsPerNationalEvent: 2,
    });

    // 7개 세부 권역 모두 Slot 0(표지/1번 카드)은 고유 로컬 사건이어야 함
    for (const rk of CANONICAL_METRO_REGIONS) {
      if (rk === "seoul_all") continue;
      expect(planByRegion[rk]![0]!.eventId).toBe(`ev-local-${rk}`);
    }
    // 최근 노출된 ev-nat-bok은 gbd에 절대 재합류하지 않음
    expect(planByRegion.gbd!.some((c) => c.eventId === "ev-nat-bok")).toBe(false);

    // 모든 전국 공통 사건은 8개 권역 통틀어 최대 2개 권역, 리드는 최대 1개 권역만 허용
    for (const eid of ["ev-nat-bok", "ev-nat-fitch", "ev-nat-tax", "ev-nat-reits"]) {
      const state = exposureLedger.get(eid);
      expect(state ? state.regionsUsed.size : 0).toBeLessThanOrEqual(2);
      expect(state ? state.leadRegionsUsed.size : 0).toBeLessThanOrEqual(1);
    }
  });
});

describe("6. 1차 알파 수집기(OpenDART B+I · 서울시 심의/고시 · 세움터 · 온비드) & 발송 잠금 무쿼리 가드", () => {
  afterEach(() => {
    vi.unstubAllEnvs();
  });

  it("captures OpenDART B & I real-estate disclosures while rejecting machinery/ships, separates Seoul committee vs gosi, and masks lot numbers on Permits/Onbid", () => {
    // OpenDART B(주요사항) + I(거래소 수시공시)
    expect(classifyOpenDartCreReport("유형자산양수결정", "코람코라이프인프라리츠")).toEqual({
      structure: "assetDeal",
      stage: "resolution",
    });
    expect(classifyOpenDartCreReport("유형자산취득결정(사옥신축부지)", "테스트기업")).toEqual({
      structure: "assetDeal",
      stage: "resolution",
    });
    expect(classifyOpenDartCreReport("유형자산처분결정", "한화리츠")).toEqual({
      structure: "assetDeal",
      stage: "resolution",
    });
    // 선박·기계장치 설비투자는 제외
    expect(classifyOpenDartCreReport("유형자산취득결정(LNG선박 신규건조)", "해운사")).toBeNull();
    expect(classifyOpenDartCreReport("유형자산취득결정(반도체 생산설비 기계장치)", "제조사")).toBeNull();

    // 서울시 심의(committee) vs 결정고시(gosi) 단계 분리
    expect(classifySeoulUrbanPlanStageAndDecision("수정가결", "테헤란로 지구단위계획 변경안", "committee")).toEqual({
      stage: "committee",
      decisionStatus: "수정가결",
    });
    expect(classifySeoulUrbanPlanStageAndDecision("", "성수 지구단위계획 결정고시", "gosi")).toEqual({
      stage: "gosi",
      decisionStatus: "결정고시",
    });

    // 세움터·온비드 법정동 추출(상세 지번 제거)
    expect(extractDongOnlyFromPlatPlc("서울특별시 강남구 역삼동 823-24번지")).toBe("역삼동");
    const onbidItems = parseOnbidXmlItems(`
      <response><body><items><item>
        <CLTR_NO>2026-09912</CLTR_NO>
        <CLTR_NM>업무용 빌딩</CLTR_NM>
        <CTGR_FULL_NM>부동산 / 상업용 및 업무용건물 / 근린생활시설</CTGR_FULL_NM>
        <LDNM_ADRS>서울특별시 마포구 서교동 395-12 외 1필지</LDNM_ADRS>
        <APSL_ASES_AVG_AMT>9500000000</APSL_ASES_AVG_AMT>
        <MIN_BID_PRC>7600000000</MIN_BID_PRC>
        <USCBD_CNT>2</USCBD_CNT>
        <PBCT_CLS_DTM>20261229170000</PBCT_CLS_DTM>
      </item></items></body></response>
    `);
    expect(onbidItems).toHaveLength(1);
    expect(onbidItems[0]!.dong).toBe("서교동");
    expect(onbidItems[0]!.bidRatePct).toBe(80);

    const newsRows = buildExternalNewsRowsFromPrimaryEvents({
      openDartEvents: [
        {
          rceptNo: "20261225000999",
          corpName: "케이리츠",
          reportName: "유형자산취득결정(역삼동 오피스)",
          publishedAtYmd: "2026-12-25",
          structure: "assetDeal",
          stage: "resolution",
          pblntfTy: "I",
          sourceUrl: "https://dart.fss.or.kr/dsaf001/main.do?rcpNo=20261225000999",
        },
      ],
      seoulPlanEvents: [
        {
          datasetId: "OA-20283",
          title: "양재 지구단위계획 구역 결정고시",
          district: "서초구",
          decisionStatus: "결정고시",
          stage: "gosi",
          meetingDateYmd: "2026-12-24",
          summary: "서초구 양재 지구단위계획 결정고시",
          sourceUrl: "https://data.seoul.go.kr/dataList/OA-20283/S/1/datasetView.do",
          attribution: "서울특별시 열린데이터광장",
        },
      ],
      permitEvents: [
        {
          permitKey: "11680-2026-001",
          sigunguCode: "11680",
          district: "강남구",
          dong: "역삼동",
          mainPurposeKo: "업무시설",
          permitKindKo: "신축",
          landAreaSqm: 495.8,
          totAreaSqm: 2314.0,
          grndFlrCnt: 8,
          ugrndFlrCnt: 2,
          permitDateYmd: "2026-12-23",
          sourceUrl: "https://cloud.eais.go.kr/#archpms-11680-2026-001",
        },
      ],
      onbidEvents: onbidItems,
    });
    expect(newsRows).toHaveLength(4);
    expect(newsRows[0]!.summary).toContain("거래소 수시공시");
    expect(newsRows[1]!.title).toContain("[서울시 고시]");
    expect(newsRows[2]!.title).toContain("[건축인허가] 강남구 역삼동");
    expect(newsRows[2]!.title).not.toContain("823-24");
    expect(newsRows[3]!.title).toContain("[온비드 공매] 마포구 서교동");
    expect(newsRows[3]!.summary).not.toContain("395-12");
  });

  it("short-circuits magazine-dispatch-worker with SEND_LOCKED and zero DB client initialization when MAGAZINE_SEND_ENABLED=false", async () => {
    vi.stubEnv("CRON_SECRET", "test-cron-secret-whitebox");
    vi.stubEnv("MAGAZINE_SEND_ENABLED", "false");
    // SUPABASE 환경변수를 비워 두더라도 createServiceClient() 호출 전에 즉시 반환되어야 함
    vi.stubEnv("NEXT_PUBLIC_SUPABASE_URL", "");
    vi.stubEnv("SUPABASE_SERVICE_ROLE_KEY", "");

    const { GET } = await import("@/app/api/cron/magazine-dispatch-worker/route");
    const res = await GET(
      new NextRequest("http://localhost:3000/api/cron/magazine-dispatch-worker", {
        headers: { authorization: "Bearer test-cron-secret-whitebox" },
      }),
    );
    expect(res.status).toBe(200);
    await expect(res.json()).resolves.toEqual({ ok: true, skipped: "SEND_LOCKED" });
  });
});
