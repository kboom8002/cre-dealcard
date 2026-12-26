import { describe, expect, it } from "vitest";
import { NAVER_CRE_NEWS_KEYWORDS } from "@/domain/external/naver-search";
import { extractReadableSnippet } from "@/domain/magazine/v11/article-fact-enricher";
import {
  CRAFT_DEFENSIVE_CYA_DISCLAIMER_RE,
  CRAFT_JUDGE_SYSTEM_PROMPT,
  CRAFT_META_SOURCE_LEAK_RE,
  CRAFT_STATISTICIAN_HEADLINE_JARGON_RE,
  evaluateCraftJudgeVerdict,
  evaluateCreArticleEligibility,
  evaluateEditorialCraftHardBlocks,
} from "@/domain/editorial";
import {
  matchCanonicalRegionsInText,
} from "@/domain/market/region-keys";
import {
  buildAuthoritativeImFactSheet,
  buildDeterministicImPointsFallback,
} from "@/domain/building/mobile-im/workspace-ai-enhancer";
import {
  ensureMemoLeaseConstraintsInPoints,
  parseMemoIntoCard4,
} from "@/lib/deal-card/memo-pairing";
import {
  buildFactPackFromRows,
  formatKoreanWonShort,
} from "@/domain/magazine/v11/fact-pack-builder";
import { evaluateGateG11 } from "@/domain/magazine/v11/gate-g11-editorial-honesty";
import { buildMarketDataStripV12 } from "@/domain/magazine/v11/market-data-strip";
import { computeMyMoneyImpact } from "@/domain/magazine/v11/my-money-calculator";
import {
  isPureJournalismLeadFact,
  materializeDraftFromLlmOutput,
  normalizeKoreanNumberCommas,
} from "@/domain/magazine/v11/whole-edition-writer";
import type { DraftV115 } from "@/domain/magazine/v11/types";

describe("R6 Newsroom Overhaul — Stage 1~3 Invariants", () => {
  it("Stage 1: expands Naver CRE matrix to >= 80 2-word regional & research queries and extracts nested-div / Fusion JSON bodies", () => {
    expect(NAVER_CRE_NEWS_KEYWORDS.length).toBeGreaterThanOrEqual(80);
    const regionsCovered = new Set(
      NAVER_CRE_NEWS_KEYWORDS.map((k) => k.regionHint).filter(Boolean),
    );
    expect(regionsCovered).toEqual(
      new Set([
        "gbd",
        "seongsu",
        "cbd",
        "ybd",
        "mapo_yongsan",
        "songpa_gangdong",
        "bundang_pangyo",
      ]),
    );

    // Nested photo-caption <div> inside #dic_area must NOT truncate paragraphs 2~3
    const nestedNaverHtml = `
      <html><body>
        <div id="dic_area">
          <div class="end_photo_org"><span class="img_desc">청담동 빌딩 전경 사진</span></div>
          서울 강남구 청담동 도산대로 인근의 한 중소형 빌딩이 220억 원에 거래됐으나 매달 이자 부담만 5,650만 원에 달하는 것으로 추산됐다.<br><br>
          등기부등본상 채권최고액 204억 원을 기준으로 추산한 대출 원금은 약 170억 원이며, 현행 월 임대수입 2,850만 원을 빼도 매달 2,800만 원 적자가 난다.<br><br>
          대출금리가 0.5%포인트 추가 상승할 경우 월 적자 폭은 3,500만 원 수준까지 커질 전망이다.
        </div>
      </body></html>
    `;
    const extracted = extractReadableSnippet(nestedNaverHtml, 2200);
    expect(extracted.length).toBeGreaterThan(200);
    expect(extracted).toContain("채권최고액 204억 원");
    expect(extracted).toContain("3,500만 원");

    // Arc Fusion script JSON (ChosunBiz / 땅집고) with empty <p> tags
    const fusionHtml = `
      <html><body>
        <script>
          Fusion.globalContent = {"content_elements":[
            {"type":"text","content":"서울 마포구 홍대 상권의 외국인 카드 매출 비중이 33%까지 올라 서울 주요 상권 가운데 명동 다음으로 높게 집계됐다."},
            {"type":"text","content":"인근 망원역 소규모 상가 공실률은 2.27%에 그친 반면 신촌·이대 중대형 상가 공실률은 22.35%로 벌어지며 상권 내 양극화가 뚜렷해졌다."}
          ]};
        </script>
      </body></html>
    `;
    const fusionBody = extractReadableSnippet(fusionHtml, 2200);
    expect(fusionBody).toContain("외국인 카드 매출 비중이 33%");
    expect(fusionBody).toContain("망원역 소규모 상가 공실률은 2.27%");
  });

  it("Stage 2: Desk Kill-Switch blocks Koramco HR promotions without HQ-deal loophole and blocks pure residential blurbs", () => {
    expect(
      evaluateCreArticleEligibility({
        title: "코람코자산신탁, 차세대 리더 전진배치…임원 8명 승진",
        summary: "하나증권빌딩 매각과 분당 두산타워 인수를 이끈 이정주 팀장이 상무로 승진했다.",
      }),
    ).toEqual({ eligible: false, reason: "corporate_hr_pr" });

    expect(
      evaluateCreArticleEligibility({
        title: "하나증권빌딩 매각 이끈 이정주 팀장, 상무 승진",
        summary: "정기 임원 인사를 통해 차세대 리더를 전진 배치했다.",
      }),
    ).toEqual({ eligible: false, reason: "corporate_hr_pr" });

    expect(
      evaluateCreArticleEligibility({
        title: "성수동 일대에 251가구 공동주택 들어선다…준주거 용도지역 상향",
        summary: "공동주택 251가구 공급 계획이 통과됐다.",
      }),
    ).toEqual({ eligible: false, reason: "pure_residential_supply" });

    expect(
      evaluateCreArticleEligibility({
        title: "한화갤러리아, 종로 보령빌딩 인수 추진…250억원 조건부 투자",
        summary: "종로구 원남동 보령빌딩 사옥 매각 입찰에서 조건부 투자확약서를 제출했다.",
      }).eligible,
    ).toBe(true);
  });

  it("Stage 2: enforces Constitution §3 money format (no >=10억 decimals, 10,000억 -> 조) across news & IM", () => {
    expect(formatKoreanWonShort(BigInt(53_000_000))).toBe("5,300만 원");
    expect(formatKoreanWonShort(BigInt(610_000_000))).toBe("6.1억 원");
    expect(formatKoreanWonShort(BigInt("9190000000"))).toBe("91억 9,000만 원");
    expect(formatKoreanWonShort(BigInt("41130000000"))).toBe("411억 3,000만 원");
    expect(formatKoreanWonShort(BigInt("1050000000000"))).toBe("1조 500억 원");

    expect(
      normalizeKoreanNumberCommas("실투자금 91.9억 원, 총액 411.3억 원, 매물 10,500억 원, 소형 6.1억 원, 광역 15.9조 원"),
    ).toBe("실투자금 91억 9,000만 원, 총액 411억 3,000만 원, 매물 1조 500억 원, 소형 6.1억 원, 광역 15.9조 원");

    const imSheet = buildAuthoritativeImFactSheet({
      address: "서울시 영등포구 양평동4가 72-1",
      askingPriceManwon: 1_015_000,
      totalDepositManwon: 96_000,
      totalRentManwon: 1_610,
      landAreaSqm: 522.3,
    });
    expect(imSheet.netInvestmentEokText).toBe("91억 9,000만 원");
  });

  it("Stage 2: G11 blocks non-story CSV/anchor cards and metric-noun swaps ('외국인 매출 비중 33%' -> '공실률 33%'), while MarketDataStrip renders deterministically", () => {
    const cutoffIso = "2026-12-25T09:00:00.000Z";
    const strip = buildMarketDataStripV12({
      regionKey: "mapo",
      cutoffIso,
      txRows: [
        {
          id: "tx-1",
          district: "마포구",
          dong: "서교동",
          sigungu_code: "11440",
          transaction_date: "2026-11-12",
          transaction_price: 26_000_000_000,
          land_area: 451,
          usage_type: "근린생활시설",
        },
      ],
      macroRows: [
        { provider: "reb_rone", series_code: "RONE_SMALL_RETAIL_VACANCY", region_key: "mapo_mangwon", period_label: "2026-Q3", value: 2.27 },
        { provider: "reb_rone", series_code: "RONE_SMALL_RETAIL_VACANCY", region_key: "mapo_sinchon", period_label: "2026-Q3", value: 11.8 },
        { provider: "bok_ecos", series_code: "BOK_CORP_LOAN_NEW", region_key: "national", period_label: "2026-10", value: 4.55 },
      ],
      myMoneyImpact: computeMyMoneyImpact({ annualRatePct: 4.55, ltvRatio: 0.6, rtiTarget: 1.5 }),
    });
    expect(strip).toBeDefined();
    expect(strip!.rows.map((r) => r.kind)).toEqual(["transactions", "vacancy", "financing"]);
    expect(strip!.rows[0]!.primaryValue).toContain("260억 원");

    const pack = buildFactPackFromRows({
      id: "pack-r6-g11",
      mode: "live",
      cutoffIso,
      region: "mapo",
      newsRows: [
        {
          id: "n-hongdae",
          title: "홍대 상권 매출 33%가 외국인 결제…명동 다음으로 높아",
          summary: "마포구 홍대 상권의 외국인 카드 매출 비중이 33%를 기록했다.",
          published_at: "2026-12-24T03:00:00.000Z",
          regions: ["mapo"],
          event_cluster_id: "ev-hongdae-foreign",
        },
      ],
      txRows: [
        {
          id: "tx-raw",
          district: "마포구",
          dong: "서교동",
          sigungu_code: "11440",
          transaction_date: "2026-11-12",
          transaction_price: 26_000_000_000,
          land_area: 451,
          usage_type: "근린생활시설",
        },
      ],
    });

    const badDraft: DraftV115 = {
      cadence: "weekly",
      packHash: pack.packHash,
      audience: "owner",
      region: "mapo",
      period: ["2026-12-19", "2026-12-25"],
      factTable: [],
      teaser: {
        title: { text: "마포 상권 점검", slots: [], claims: [] },
        bullets: [{ text: "홍대 상권 변화", slots: [], claims: [] }],
      },
      cover: {
        title: { text: "홍대 상권 공실률 33% 기록…임대차 재편", slots: [], claims: [] },
        lead: { text: "마포구 주요 상권의 외국인 소비 흐름이 달라졌습니다.", slots: [], claims: [] },
      },
      briefing: [
        { text: "홍대 상권의 외국인 소비 비중이 크게 높아지며 업종 구성이 바뀌고 있습니다.", slots: [], claims: [] },
      ],
      cards: [
        {
          id: "c1",
          eventId: "ev-hongdae-foreign",
          leadFactId: "fact-news-n-hongdae",
          channel: "commercial_trend",
          memoTone: "sky",
          headline: { text: "홍대 공실률 33% 돌파…상권 재편", slots: [], claims: [] },
          strip: [],
          kpiItems: [{ text: "홍대 공실률 33%", tone: "red", factIds: ["fact-news-n-hongdae"] }],
          zoneA: {
            text: "마포구 홍대 상권의 공실률이 33%를 기록하며 업종 교체가 빨라졌습니다.",
            slots: [],
            claims: [],
          },
          zoneB: {
            text: "보유 점포의 임대차계약서 업종 특약과 통장 입금 이력으로 가려내야 합니다.",
            slots: [],
            claims: [],
          },
          pointLabel: "보유 포인트",
          notes: [],
          sourceRefs: [],
        },
        {
          id: "c2",
          eventId: "ev-tx-tx-raw",
          leadFactId: "fact-tx-tx-raw",
          channel: "real_estate",
          memoTone: "amber",
          headline: { text: "서교동 빌딩 260억 원 거래 체결", slots: [], claims: [] },
          strip: [],
          kpiItems: [{ text: "거래금액 260억 원", tone: "neutral", factIds: ["fact-tx-tx-raw"] }],
          zoneA: {
            text: "마포구 서교동 건물이 2026년 11월 12일 참고 거래에서 260억 원에 손바뀜했습니다.",
            slots: [],
            claims: [],
          },
          zoneB: {
            text: "국토교통부 실거래 대조표를 나란히 놓고 비교하십시오.",
            slots: [],
            claims: [],
          },
          pointLabel: "보유 포인트",
          notes: [],
          sourceRefs: [],
        },
      ],
      charts: [],
      l3: [],
      sourceRefs: [],
    };

    const g11 = evaluateGateG11(badDraft, pack);
    expect(g11.status).toBe("BLOCK");
    const codes = g11.findings.map((f) => f.code);
    expect(codes).toContain("G11_METRIC_NOUN_SWAP");
    expect(codes).toContain("G11_NON_STORY_CARD");
  });

  it("Stage 3: Zero-Slop regexes produce 0 false positives on real Korean CRE newspaper copy while blocking R5 meta/CYA/headline slop & chunk splits", () => {
    const realKoreanHeadlines = [
      "'강남 불패' 꼬마빌딩, 13년 만에 꺾였다",
      "수서역세권 10만㎡ 오피스 매물로…대기업 사옥 수요 겨냥",
      "4000억에 판 하나증권 사옥…8000억에 되살 처지",
      "한화갤러리아, 종로 보령빌딩 인수 추진…'250억 조건부 투자'",
      "서울 준주거지역, 상가 없이도 아파트 지을 수 있다",
      "'성수동 올리브영 그 건물'…2548억원 '잭팟'",
    ];
    for (const h of realKoreanHeadlines) {
      expect(CRAFT_META_SOURCE_LEAK_RE.test(h)).toBe(false);
      expect(CRAFT_DEFENSIVE_CYA_DISCLAIMER_RE.test(h)).toBe(false);
      expect(CRAFT_STATISTICIAN_HEADLINE_JARGON_RE.test(h)).toBe(false);
    }

    const r5Check = evaluateEditorialCraftHardBlocks({
      kind: "newsletter",
      regionKey: "gbd",
      hasHomeRegionCandidate: true,
      coverTitle: "청담동 빌딩 거래 손바뀜",
      coverTitleChunks: ["서교동 근린시설 대지 단가,", "광역 표본 중앙값 웃돌아"],
      coverLead: "강남권 빌딩 매수 기준이 달라졌습니다.",
      briefing: ["이번 호에서 청담동 매물 흐름을 제시된 발췌 기준으로 살폈습니다."],
      cards: [
        {
          id: "c1",
          headline: "분당 100억 원 매입 예시 월세 약 3,413만 원 필요",
          kpiItems: ["하나증권빌딩 매각가: 원문 미기재"],
          zoneA:
            "청담동 빌딩이 220억 원에 거래됐습니다. 다만 대출 약정 조건은 제시되지 않아 실제 이자 부담까지 가늠할 수는 없습니다.",
          zoneB: "단일 거래이므로 인근 시세 기준선으로 삼기에는 무리가 있습니다.",
        },
      ],
    });
    expect(r5Check.passed).toBe(false);
    const defectCodes = r5Check.defects.map((d) => d.code);
    expect(defectCodes).toContain("CRAFT_META_SOURCE_LEAK");
    expect(defectCodes).toContain("CRAFT_DEFENSIVE_CYA_DISCLAIMER");
    expect(defectCodes).toContain("CRAFT_STATISTICIAN_HEADLINE_JARGON");

    // Reversed Judge fail-closed verification
    expect(CRAFT_JUDGE_SYSTEM_PROMPT).toContain("방어적 변명문은 정직성 가산점이 아니라 중대 감점 사유입니다");
    const failClosed = evaluateCraftJudgeVerdict({
      deterministicDefects: [],
      judgeOutput: null,
      requireJudgeOutput: true,
    });
    expect(failClosed.passed).toBe(false);
    expect(failClosed.failedAxes).toContain("JUDGE_UNAVAILABLE");
  });

  it("Stage 4b guard: cardLeadAllowed & materializeDraftFromLlmOutput prevent context R-ONE spread atoms from hijacking story cards", () => {
    const basePack = buildFactPackFromRows({
      id: "pack-r6-lead-lock",
      mode: "live",
      cutoffIso: "2026-12-26T00:00:00.000Z",
      region: "cbd",
      newsRows: [
        {
          id: "n-boryung",
          title: "한화갤러리아, 종로 보령빌딩 인수 추진…'250억 조건부 투자'",
          summary: "종로구 원남동 보령빌딩 사옥 매각 입찰에서 조건부 투자확약서를 제출했다.",
          published_at: "2026-12-25T03:00:00.000Z",
          regions: ["cbd"],
          event_cluster_id: "ev-boryung-cbd",
        },
      ],
      txRows: [],
    });
    const packWithSpread = {
      ...basePack,
      facts: [
        ...basePack.facts,
        {
          id: "fact-story-rone-spread-cbd",
          eventId: "ev-story-rone-spread-cbd",
          region: "cbd",
          place: "을지로 vs 명동",
          asset: "story_atom_rone_spread",
          metric: "을지로 중대형 상가 공실률 20.27% vs 명동 6.80%",
          denominator: "한국부동산원 R-ONE 2026Q3",
          stage: "confirmed" as const,
          structure: "other" as const,
          status: "published" as const,
          eventAt: "2026-12-25T00:00:00.000Z",
          sample: "R-ONE 상권 표본",
          sourceIds: basePack.sources.map((s) => s.id),
          comparisonMode: "context" as const,
        },
      ],
    };

    expect(isPureJournalismLeadFact(packWithSpread.facts[0]!, "cbd")).toBe(true);
    expect(isPureJournalismLeadFact(packWithSpread.facts[1]!, "cbd")).toBe(false);

    const draft = materializeDraftFromLlmOutput(
      {
        factTable: [],
        cards: [
          {
            id: "c1",
            eventId: "ev-boryung-cbd",
            leadFactId: "fact-news-n-boryung",
            memoTone: "sky",
            headline: "한화갤러리아, 종로 보령빌딩 인수 추진…'250억 조건부 투자'",
            kpiItems: [{ text: "조건부 투자 250억 원", tone: "blue", factIds: ["fact-news-n-boryung"] }],
            zoneA:
              "한화갤러리아가 서울 종로구 원남동 보령빌딩 인수전에서 250억 원 규모의 조건부 투자확약서를 제출했습니다. 선행조건이 충족되면 출자가 집행됩니다.",
            zoneB: "매매계약서 선행조건 특약과 자금 집행 일정을 잔금 조건과 함께 따져봐야 합니다.",
            factIds: ["fact-news-n-boryung"],
          },
          {
            id: "c2",
            eventId: "ev-story-rone-spread-cbd",
            leadFactId: "fact-story-rone-spread-cbd",
            memoTone: "amber",
            headline: "을지로 상가 공실 20.27%…명동과 갈렸다",
            kpiItems: [{ text: "을지로 공실률 20.27%", tone: "red", factIds: ["fact-story-rone-spread-cbd"] }],
            zoneA: "을지로 중대형 상가 공실률이 20.27%로 집계됐습니다. 인근 명동 6.80%와 격차가 벌어졌습니다.",
            zoneB: "임대차계약서와 통장 입금 이력으로 가려내야 합니다.",
            factIds: ["fact-story-rone-spread-cbd"],
          },
        ],
        cover: {
          title: "종로 사옥 인수전에 쏠린 조건부 자금",
          lead: "도심 사옥 매물 협상에서 선행조건과 잔금 구조가 핵심 기준으로 떠올랐습니다.",
        },
        briefing: ["종로권 사옥 거래에서 조건부 투자확약 구조가 등장하며 인수 협상 방식이 정교해졌습니다."],
        teaser: {
          title: "종로 사옥 인수 동향",
          bullets: ["보령빌딩 조건부 투자"],
        },
      },
      {
        cadence: "daily",
        audience: "buyer",
        region: "cbd",
        period: ["2026-12-25", "2026-12-26"],
        pack: packWithSpread,
      },
    );

    expect(draft.cards.length).toBe(1);
    expect(draft.cards[0]!.eventId).toBe("ev-boryung-cbd");
    const g11 = evaluateGateG11(draft, packWithSpread);
    expect(g11.findings.filter((f) => f.code === "G11_NEWS_RATIO_FLOOR")).toEqual([]);
  });

  it("Stage 4b inverted-pyramid locality guard: isolates 2,000-char Pohang articles to provincial and keeps Myeongdong title-sovereign in CBD", () => {
    const pohangFullBody =
      "지난 23일 경북 포항시 북구 중앙상가길 약 680m 구간에서 1층 점포 50여 곳에 임대 문의 안내문이 붙어 있었다. " +
      "한국부동산원 2026년 3분기 조사에서 포항 중앙상가 집합상가 공실률은 38%로 집계됐다. ".repeat(8) +
      "반면 서울 명동과 강남 등 주요 가두상권은 외국인 관광객 유입으로 공실률이 한 자릿수로 낮아졌다.";
    expect(
      matchCanonicalRegionsInText("포항 중앙상가 1층 50곳 ‘임대 문의’…집합상가 공실률 38%", pohangFullBody),
    ).toEqual(["provincial"]);
    expect(
      evaluateCreArticleEligibility(
        {
          title: "포항 중앙상가 1층 50곳 ‘임대 문의’…집합상가 공실률 38%",
          content: pohangFullBody,
        },
        { targetRegionKey: "cbd", blockProvincialForMetro: true },
      ),
    ).toEqual({ eligible: false, reason: "provincial_non_metro" });

    const myeongdongFullBody =
      "서울 중구 충무로1가 옛 네이처리퍼블릭 부지의 표준지 공시지가가 ㎡당 1억 9,980만 원을 기록하며 명동 상권 임대료가 세계 9위를 지켰다. ".repeat(8) +
      "이 밖에 홍대와 성수, 가로수길 등 다른 서울 상권도 외국인 소비가 이어지고 있다.";
    expect(
      matchCanonicalRegionsInText("명동 상가 임대료 세계 9위 지켰다…공실률 3.9%", myeongdongFullBody),
    ).toEqual(["cbd"]);

    expect(CRAFT_STATISTICIAN_HEADLINE_JARGON_RE.test("종로·중구판, 포항 1층 점포 50여 곳 임대 문의")).toBe(true);
    expect(CRAFT_STATISTICIAN_HEADLINE_JARGON_RE.test("종로·중구 건물주 서한…포항 1층 50여 곳 임대 안내")).toBe(true);
  });

  it("R6.1 Redpen Immunization (20261226-0433): blocks ambiguous '114m 업무복합', DealCard '·연 1개월' & '~인근 업무용 빌딩', and overlong/homework IM cards", () => {
    // 1) nl-daily redpen: naked '약 114m' & clipped '업무복합' blocked; clear floor/building headline passes
    expect(CRAFT_STATISTICIAN_HEADLINE_JARGON_RE.test("고속터미널역 인근… 약 114m 업무복합 심의 넘었다")).toBe(true);
    expect(CRAFT_STATISTICIAN_HEADLINE_JARGON_RE.test("고속터미널역 앞, 지상 20층 업무·상업 복합빌딩 들어선다")).toBe(false);

    // 2) dc-A & dc-B redpen: no '·연 1개월' truncation and no '~인근 업무용 빌딩' non-benefit header
    const dcAPts = ensureMemoLeaseConstraintsInPoints(
      "당산동1가 98억 / 1층 카페 월세 650만 렌트프리 1개월 / 3층 의원 전세 4억",
      ["계약 월세 합계 1,500만원대 임대차 승계", "카페·학원·의원·사무실 업종 분산 운영", "지하1~지상5층"],
    );
    expect(dcAPts[2]).toBe("보증금·전세 4억대, 전세·월세 혼재");

    const dcBParsed = parseMemoIntoCard4(
      "서울 강남구 역삼동 832-7 한빛타워 / 매매 230억 / 대지 210평 연면적 980평 / 지하2층~지상8층 / 잔금 시 전층 명도 / 사옥용 즉시 입주 가능 / 강남역 도보 6분 / 주차 12대 / 소유주 010-5555-3434",
    );
    expect(dcBParsed.points.join(" | ")).not.toContain("인근 업무용 빌딩");
    expect(dcBParsed.points).toContain("지하 2층~지상 8층 전층 단독 사용");

    const badDcCraft = evaluateEditorialCraftHardBlocks({
      kind: "dealcard",
      headline: "강남역 도보 6분, 잔금 시 전층 명도 사옥",
      points: [
        "잔금 시 전층 명도, 바로 입주 가능",
        "전세 층 월세 전환 협의·연 1개월",
        "서울 강남구 역삼동 인근 업무용 빌딩",
      ],
    });
    expect(badDcCraft.passed).toBe(false);
    expect(badDcCraft.defects.map((d) => d.code)).toEqual(
      expect.arrayContaining(["CRAFT_DEALCARD_TRUNCATED_CLAUSE", "CRAFT_DEALCARD_NON_BENEFIT_HEADER"]),
    );

    // 3) im-A / im-B / im-DEV redpen: clean integer pyeong (980평, 100평) + concise <=110 char Benefit-First points
    const imBSheet = buildAuthoritativeImFactSheet({
      address: "서울특별시 강남구 역삼동 832-7",
      title: "한빛타워",
      posture: "owner_occupied",
      askingPriceManwon: 2300000,
      landAreaSqm: 694.2,
      gfaSqm: 3239.7,
    });
    expect(imBSheet.gfaPyeong).toBe(980);
    expect(imBSheet.landAreaPyeong).toBe(210);

    const overlongHomeworkIm = evaluateEditorialCraftHardBlocks({
      kind: "im",
      highlights: [
        {
          title: "호실별 분산 만기와 전세 전환 검토",
          body: "4·5층은 2027.09, 2층은 2027.12, 3층은 2028.03, 1층은 2028.06으로 만기가 분산되어 재계약 일정을 순차적으로 검토할 수 있습니다. 전세인 3층 의원은 보증금 반환 자금을 함께 검토해야 합니다.",
        },
      ],
    });
    expect(overlongHomeworkIm.passed).toBe(false);
    expect(overlongHomeworkIm.defects.map((d) => d.code)).toEqual(
      expect.arrayContaining(["CRAFT_IM_OVERLONG_FACT_DUMP", "CRAFT_IM_HOMEWORK_ENDING"]),
    );

    const fbImPts = buildDeterministicImPointsFallback(
      {
        address: "서울특별시 마포구 대흥동 12-41",
        posture: "development",
        askingPriceManwon: 780000,
        landAreaSqm: 330.6,
        gfaSqm: 198.3,
        floorsAbove: 2,
        hasCornerRoad: true,
        nearbyStationText: "이대역 도보 4분",
      },
      buildAuthoritativeImFactSheet({
        address: "서울특별시 마포구 대흥동 12-41",
        posture: "development",
        askingPriceManwon: 780000,
        landAreaSqm: 330.6,
        gfaSqm: 198.3,
        floorsAbove: 2,
        hasCornerRoad: true,
        nearbyStationText: "이대역 도보 4분",
      }),
    );
    expect(evaluateEditorialCraftHardBlocks({ kind: "im", highlights: fbImPts }).passed).toBe(true);
    for (const p of fbImPts) {
      expect(Array.from(p.body).length).toBeLessThanOrEqual(110);
    }
  });

  it("R6.2 3-LLM Round 7 Immunization — blocks unsubstantiated headline stats, dual ellipsis/prefix overlap, cross-series R-ONE mix, Juso dual bldNm, and empty non-income IM rent-roll slides", async () => {
    // 1) Headline stat ('19%') missing from zoneA + dual ellipsis ('홍대 상권…') blocked by Craft Gate
    const unsubstantiatedNl = evaluateEditorialCraftHardBlocks({
      kind: "newsletter",
      regionKey: "mapo",
      coverTitle: "홍대 상권…대만 결제 비중 19%로 선두",
      coverLead: "마포 상권 외국인 카드 소비 분석",
      briefing: ["홍대 상권의 외국인 카드 매출 비중이 높아졌습니다."],
      cards: [
        {
          headline: "홍대 상권…매출 33% 해외 발급 카드서 나왔다",
          zoneA: "홍대 상권의 전체 매출 중 해외 발급 카드 비중은 33%를 기록했습니다.",
          zoneB: "점포 매출자료에서 해외 카드 결제 비중의 계절 편차를 비교하십시오.",
        },
      ],
    });
    expect(unsubstantiatedNl.passed).toBe(false);
    expect(unsubstantiatedNl.defects.map((d) => d.code)).toEqual(
      expect.arrayContaining([
        "CRAFT_COVER_CARD1_PREFIX_ECHO",
        "CRAFT_DUAL_ELLIPSIS_HEADLINE",
        "CRAFT_HEADLINE_STAT_UNSUBSTANTIATED",
      ]),
    );

    // 2) Korean publisher normalization ('BREAKNEWS' -> '브레이크뉴스')
    const { normalizeKoreanPublisherDisplay } = await import("@/domain/magazine/v11/fact-pack-builder");
    expect(normalizeKoreanPublisherDisplay("BREAKNEWS", "http://www.breaknews.com/1263996")).toBe("브레이크뉴스");

    // 3) R-ONE Vacancy submarket contrast never mixes retail ('청담 26.4%') into an office ('오피스 5.61%') card
    const { buildLiveTrendAnalyses } = await import("@/domain/trends/analysis-engine");
    const gbdDetails = buildLiveTrendAnalyses({
      regionKey: "gbd",
      windowMode: "settled_30d",
      asOfIso: "2026-12-26T00:00:00.000Z",
      transactionsOverride: [],
      rentalRows: [{ region: "gbd", quarter: "2026-Q3", vacancy_rate: 5.61, rental_index: 100.44, series_code: "RONE_OFFICE_VACANCY" }],
      seoulRentalRows: [{ region: "seoul", quarter: "2026-Q3", vacancy_rate: 5.38, rental_index: 100.2, series_code: "RONE_OFFICE_VACANCY" }],
      ronePoints: [
        { regionKey: "gbd", regionLabel: "강남 권역", seriesCode: "RONE_OFFICE_VACANCY", seriesLabel: "오피스 공실률", periodLabel: "2026-Q3", value: 5.61, previousValue: null, deltaPp: null, sourceUrl: "" },
        { regionKey: "gbd_teheran", regionLabel: "테헤란로", seriesCode: "RONE_OFFICE_VACANCY", seriesLabel: "오피스 공실률", periodLabel: "2026-Q3", value: 3.9, previousValue: null, deltaPp: null, sourceUrl: "" },
        { regionKey: "gbd_nonhyeon_dosan", regionLabel: "논현·도산대로", seriesCode: "RONE_OFFICE_VACANCY", seriesLabel: "오피스 공실률", periodLabel: "2026-Q3", value: 9.28, previousValue: null, deltaPp: null, sourceUrl: "" },
        { regionKey: "gbd_cheongdam", regionLabel: "청담", seriesCode: "RONE_RETAIL_VACANCY", seriesLabel: "중대형 상가 공실률", periodLabel: "2026-Q3", value: 26.4, previousValue: null, deltaPp: null, sourceUrl: "" },
        { regionKey: "gbd_teheran", regionLabel: "테헤란로", seriesCode: "RONE_SMALL_RETAIL_VACANCY", seriesLabel: "소규모 상가 공실률", periodLabel: "2026-Q3", value: 2.98, previousValue: null, deltaPp: null, sourceUrl: "" },
      ],
      syntheticFallbackAllowed: false,
    });
    const vacCard = gbdDetails.find((d) => d.topicKey === "vacancy_compare")!;
    expect(vacCard.subHeadline).toContain("논현·도산대로 9.3%");
    expect(vacCard.subHeadline).toContain("테헤란로 3.9%");
    expect(vacCard.subHeadline).not.toContain("26.4%");
    expect(vacCard.subHeadline).not.toContain("3.0%");

    // 4) Juso dual building-name stripping ('황화빌딩', '이대역스타힐스')
    const { resolveDualLineAddress } = await import("@/domain/building/mobile-im/pptx/address-display");
    const dualB = resolveDualLineAddress({
      jibunAddress: "서울특별시 강남구 역삼동 832-7 황화빌딩",
      roadAddress: "서울특별시 강남구 강남대로 320",
      parcelCount: 4,
    });
    expect(dualB.singleLine).not.toContain("황화빌딩");
    expect(dualB.singleLine).toContain("역삼동 832-7 외 3필지");

    // 5) Non-income Basic IM slide deck omits empty rent-roll (06) and yield-pending (07) slides
    const { buildBasicImSlides } = await import("@/app/(broker)/broker/w/im/_components/im-workspace-types");
    const hqSlides = buildBasicImSlides({
      cleanCoverTitle: "한빛타워",
      address: "서울특별시 강남구 역삼동 832-7",
      askingPriceManwon: 2300000,
      postureKoreanLabel: "사옥용",
      axiosHighlights: [{ headline: "잔금 즉시 전층 입주", brief: "퇴거 대기 없이 입주합니다.", tone: "amber" }],
      calculatedYield: 0,
      gfaSqm: "3239.7",
      completionDate: "",
      rentRollLength: 0,
      landAreaSqm: "694.2",
      zoning: "일반상업지역",
      totalDepositManwon: 0,
      totalRentManwon: 0,
      photoEntries: [],
      handoverNote: "",
      brokerageName: "가상중개법인",
      brokerName: "이서연",
      brokerPhone: "02-555-0101",
      rentRoll: [],
      isYieldComputable: false,
    });
    expect(hqSlides.some((s) => s.id === "06" || s.id === "07")).toBe(false);
    expect(JSON.stringify(hqSlides)).not.toContain("수익률 계산 대기");
    expect(JSON.stringify(hqSlides)).not.toContain("사용승인일 확인 중");
    expect(JSON.stringify(hqSlides)).toContain("3,239.7㎡");

    // 6) DealCard blind-guard never misclassifies generic '다업종 분산 빌딩' as a proper building name
    const { validateBlindPoints } = await import("@/lib/deal-card/blind-guard");
    const blindRes = validateBlindPoints(["당산역 도보 4분 다업종 분산 빌딩"]);
    expect(blindRes.isValid).toBe(true);

    // 7) Terminology normalizer never duplicates existing '(330.6㎡)' suffix into '(330.6㎡)(330.6㎡)'
    const { polishImCopyWithLexiconSync } = await import("@/domain/building/mobile-im/workspace-ai-enhancer");
    const polishedArea = polishImCopyWithLexiconSync(
      "대지 약 100평(330.6㎡) 규모이며 기존 건물은 연면적 약 60평(198.3㎡)입니다.",
    );
    expect(polishedArea).not.toContain("(330.6㎡)(330.6㎡)");
    expect(polishedArea).not.toContain("(198.3㎡)(198.3㎡)");
  });

  it("Stage 8 (R6.3 Graduation Seal): blocks 3-LLM Round 8 newsletter/IM overclaims & preserves Constitution §2 cover metrics", async () => {
    // 1) Newsletter Round 8 craft guards: 과반 넘다, 심의 안건 9건, 괄호 각주, 미제공 대조표, 무조건 매출 연동 임대료
    const nlBad = evaluateEditorialCraftHardBlocks({
      kind: "newsletter",
      regionKey: "songpa",
      hasHomeRegionCandidate: true,
      coverTitle: "송파 노후 빌딩 거래 비중 과반 넘었다",
      coverLead: "송파·잠실 일대 빌딩 거래 흐름입니다.",
      briefing: ["송파 일대 노후 빌딩 매매 비중이 높아졌습니다."],
      cards: [
        {
          headline: "송파 빌딩 매매, 준공 30년 이상 절반 차지",
          zoneA:
            "위원회는 이날 심의한 안건 9건을 모두 수정가결했으며 송파역 직결 오피스가 주목받았습니다(롯데물산 2025년 실적·전체 오피스 면적 기준).",
          zoneB: "실거래·호가 대조표에서 매출 연동 임대료의 정산 주기를 대조하십시오.",
        },
      ],
    });
    expect(nlBad.passed).toBe(false);
    const nlCodes = nlBad.defects.map((d) => d.code);
    expect(nlCodes).toContain("CRAFT_PLEONASM_GWABAN");
    expect(nlCodes).toContain("CRAFT_ADMIN_AGENDA_COUNT_FILLER");
    expect(nlCodes).toContain("CRAFT_INLINE_PAREN_FOOTNOTE");
    expect(nlCodes).toContain("CRAFT_UNPROVIDED_TABLE_REFERENCE");
    expect(nlCodes).toContain("CRAFT_UNQUALIFIED_TURNOVER_RENT");

    // 2) IM Round 8 craft guards: 지상 2층 약 60평 신축부지, 확인된 용적률, 철거 부담 낮음, 렌트프리 잔금일 전액 수령 단정
    const imBad = evaluateEditorialCraftHardBlocks({
      kind: "im",
      hasRentFree: true,
      highlights: [
        {
          title: "잔금일부터 월세 1,550만 원 수령",
          body: "실투자금 기준 실투자 수익률은 2.02%입니다.",
        },
        {
          title: "일반상업지역 용적률 800%",
          body: "확인된 용적률을 바탕으로 신축 규모를 기획할 수 있습니다.",
        },
        {
          title: "지상 2층 약 60평 신축부지",
          body: "기존 건물이 작아 철거 부담이 비교적 낮고 신축 전환이 수월합니다.",
        },
      ],
    });
    expect(imBad.passed).toBe(false);
    const imCodes = imBad.defects.map((d) => d.code);
    expect(imCodes).toContain("CRAFT_IM_RENTFREE_RECEIPT_OVERCLAIM");
    expect(imCodes).toContain("CRAFT_IM_FAR_OVERCLAIM");
    expect(imCodes).toContain("CRAFT_IM_DEV_TEARDOWN_MISLABEL");
    expect(imCodes).toContain("CRAFT_IM_DEMOLITION_COST_OVERCLAIM");

    // 3) Basic IM 02_summary 6-KPI grid uses '보증금 합계' instead of '총수익률' (Constitution §2: 총수익률은 산식 표에서만 쓴다)
    const { extractPureBuildingFacts } = await import("@/domain/building/im-core/facts");
    const { buildBasicImDocument } = await import("@/domain/building/im-core/basic-im-document");
    const facts = extractPureBuildingFacts({
      title: "금강빌딩",
      address: "서울특별시 영등포구 당산동1가 72-1",
      posture: "core_income",
      asking_price_manwon: 980000,
      land_area_sqm: 479.3,
      total_gross_area_sqm: 1719.0,
      deposit_total_manwon: 61000,
      monthly_rent_total_manwon: 1550,
    });
    const doc = buildBasicImDocument(facts);
    const summarySec = doc.sections.find((s) => s.id === "02_summary");
    const metricLabels = (summarySec?.data?.metrics ?? []).map((m: { label: string }) => m.label);
    expect(metricLabels).toContain("실투자 수익률");
    expect(metricLabels).toContain("보증금 합계");
    expect(metricLabels).not.toContain("총수익률");

    // 4) Apartment complex reconstruction strata retail is blocked from CRE whole-building news
    const strataRetail = evaluateCreArticleEligibility(
      {
        title: "상가 15개 묶어 36% 깎아도 안 팔렸다…재건축 조합의 고민",
        summary: "아파트 재건축 조합이 단지 내 상가 통매각에 나섰으나 유찰됐다.",
      },
      { targetRegionKey: "songpa", requireHighSignal: true },
    );
    expect(strataRetail.eligible).toBe(false);
  });

  it("Stage 9 (Track A-1 Deliverable Visual Pre-Fixes): opaque sticky CTA, cadastral editorial fallback, . · cleanup, and no duplicate 도보권", async () => {
    const fs = await import("node:fs");
    const path = await import("node:path");

    // 1) CTALadder keeps sticky bottom-0 with opaque white chrome (no translucent backdrop-blur bleed)
    const ctaSrc = fs.readFileSync(
      path.resolve(process.cwd(), "src/components/teaser/CTALadder.tsx"),
      "utf8",
    );
    expect(ctaSrc).toContain("sticky bottom-0");
    expect(ctaSrc).not.toContain("bg-white/95 backdrop-blur-md");
    expect(ctaSrc).toContain("border-t border-slate-300 bg-white");

    // 2) Web IM viewer renders editorial parcel summary card on cadastral image failure & cleans '. · '
    const viewerSrc = fs.readFileSync(
      path.resolve(
        process.cwd(),
        "src/app/(public)/im-lite/[buildingId]/mobile-im-viewer.tsx",
      ),
      "utf8",
    );
    expect(viewerSrc).toContain('data-testid="mobile-im-cadastral-fallback"');
    expect(viewerSrc).toContain("공적장부 필지 대조 요약");
    expect(viewerSrc).not.toContain("지적도 이미지를 불러올 수 없습니다");
    expect(viewerSrc).toContain('.replace(/\\.\\s*·\\s*/g, ". ")');

    // 3) workspace-ai-enhancer never emits duplicate '도보 6분 도보권'
    const { buildDeterministicImPointsFallback, buildAuthoritativeImFactSheet } = await import(
      "@/domain/building/mobile-im/workspace-ai-enhancer"
    );
    const ownerInput = {
      address: "서울특별시 강남구 역삼동 832-7",
      title: "한빛타워",
      posture: "owner_occupied" as const,
      askingPriceManwon: 2300000,
      landAreaSqm: 694.2,
      gfaSqm: 3239.7,
      floorsAbove: 8,
      floorsBelow: 2,
      parkingSpaces: 12,
      nearbyStationText: "강남역 도보 6분",
      handoverNote: "잔금 시 전층 명도",
    };
    const ownerPts = buildDeterministicImPointsFallback(
      ownerInput,
      buildAuthoritativeImFactSheet(ownerInput),
    );
    const joinedOwnerPts = ownerPts.map((p) => `${p.title} ${p.body}`).join(" ");
    expect(joinedOwnerPts).toContain("강남역 도보 6분");
    expect(joinedOwnerPts).not.toContain("도보 6분 도보권");

    // 4) Track A-1b: '매물로' headline ending passes publish gate, English region keys map to Korean, and chart jargon removed
    const { isDanglingKoreanWord } = await import("@/domain/magazine/issue-clustering");
    expect(isDanglingKoreanWord("매물로")).toBe(false);
    expect(isDanglingKoreanWord("에서")).toBe(true);

    const { formatStatRegionLabel } = await import("@/components/magazine/MonthlyGlassStatCard");
    expect(formatStatRegionLabel("songpa")).toBe("송파·강동");
    expect(formatStatRegionLabel("bundang")).toBe("분당·판교");

    const statCardSrc = fs.readFileSync(
      path.resolve(process.cwd(), "src/components/magazine/MonthlyGlassStatCard.tsx"),
      "utf8",
    );
    expect(statCardSrc).not.toContain("공공 DB 실측 집계");
  });
});
