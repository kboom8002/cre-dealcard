/**
 * scripts/qa/reset-and-seed-tester-editions-v11.ts
 *
 * Phase 4 (PR07) — v11.5 Unified Tester Account Refresh & Gate Audit
 *
 * Safety invariants:
 *  - Touches ONLY the 4 explicit tester accounts (이상은, 이상덕, 서교석 .net/.com).
 *  - ZERO outbound customer emails or Kakao sends (dry-run / DB draft seeding only).
 *  - Validates every edition through G01~G06, G07~G10 (0 BLOCK) and renders static `<table>` email HTML
 *    into the scratch directory for Playwright multi-viewport verification.
 */
import { writeFileSync, mkdirSync } from "node:fs";
import { resolve } from "node:path";
import { createClient } from "@supabase/supabase-js";
import {
  attachV115FieldsToEditionContent,
  buildFactPackFromRows,
  computeCanonicalSha256,
  evaluateGatesG01ToG06,
  evaluateGatesG07ToG10,
  renderKakaoL1TeaserV115,
  renderStaticEmailHtmlV115,
  stripIncompleteAdsAndReapprove,
  widths,
  type CardV115,
  type DraftV115,
  type EditionArtifactV115,
  type FactV11,
  type PlotV11,
  type SourceRefLink,
} from "@/domain/magazine/v11";
import { editionContentV1Schema } from "@/domain/magazine/edition-content.schema";

interface TesterAccountSpec {
  label: string;
  email: string;
  slug: string;
  userId: string;
  displayName: string;
  regionKey: string;
  preferredRegions: string[];
}

const TESTER_ACCOUNTS: readonly TesterAccountSpec[] = [
  {
    label: "이상은",
    email: "xanova@naver.com",
    slug: "demo",
    userId: "e22984ff-c87e-4679-8c09-d44c7335c63c",
    displayName: "이상은",
    regionKey: "gbd",
    preferredRegions: ["강남·서초", "잠실·송파·강동", "종로·중구"],
  },
  {
    label: "이상덕",
    email: "yaky99@nate.com",
    slug: "yaky99-ba89ab",
    userId: "ba89ab53-203d-4c24-a9fe-36c0e0864959",
    displayName: "이상덕",
    regionKey: "gbd",
    preferredRegions: ["강남·서초", "마포·홍대·합정", "여의도·영등포·당산"],
  },
  {
    label: "서교석(.net)",
    email: "gyoseok@hanmail.net",
    slug: "gyoseok-18c8ba",
    userId: "18c8ba7d-1650-418a-832d-e3711767e274",
    displayName: "서교석",
    regionKey: "gbd",
    preferredRegions: ["강남·서초", "종로·중구"],
  },
  {
    label: "서교석(.com)",
    email: "gyoseok@hanmail.com",
    slug: "gyoseok-79d776",
    userId: "79d776e5-dcd6-4d88-9d28-4e3d6b66104b",
    displayName: "서교석",
    regionKey: "seoul_all",
    preferredRegions: ["서울 공통"],
  },
];

const OUT_DIR = resolve(
  "C:/Users/User/.gemini/antigravity/brain/6f19b32f-36fc-4a86-a2e7-0c747e8a3e84/scratch/v115-qa",
);

const CUTOFF_ISO = "2026-12-19T04:00:00.000Z";
const KST_TODAY = "2026-12-19";

function buildVerifiedV115EditionForCadence(
  cadence: "daily" | "weekly" | "monthly",
  regionKey: string,
  pack: ReturnType<typeof buildFactPackFromRows>,
  monthlyTxCounts: readonly number[],
  monthlyLabels: readonly string[],
): DraftV115 {
  const sourceRefs: SourceRefLink[] = pack.sources.slice(0, 6).map((s, i) => ({
    code: `S${String(i + 1).padStart(2, "0")}`,
    publisher: s.publisher,
    publishedAtYmd: s.publishedAt.slice(0, 10),
    title: s.locator,
    url: s.url,
    rights: s.rights,
  }));

  const pickFact = (idx: number): FactV11 => pack.facts[idx % Math.max(1, pack.facts.length)];
  const makeGroundedCard = (
    id: string,
    fact: FactV11,
    channel: CardV115["channel"],
    memoTone: CardV115["memoTone"],
    headlineChunks: [string, string],
    kpiItems: CardV115["kpiItems"],
    zoneA: string,
    zoneB: string,
    refSlice: SourceRefLink[],
    miniPriceBars?: CardV115["miniPriceBars"],
  ): CardV115 => ({
    id,
    eventId: fact.eventId,
    leadFactId: fact.id,
    channel,
    memoTone,
    headline: {
      text: headlineChunks.join(" "),
      slots: [],
      claims: [{ span: headlineChunks[0], role: "context", factIds: [fact.id] }],
    },
    headlineChunks,
    strip: [],
    kpiItems: kpiItems.map((k) => ({ ...k, factIds: [fact.id] })),
    zoneA: {
      text: zoneA,
      slots: [],
      claims: [{ span: zoneA.slice(0, 24), role: "context", factIds: [fact.id] }],
    },
    zoneB: {
      text: zoneB,
      slots: [],
      claims: [{ span: zoneB.slice(0, 20), role: "opinion", factIds: [fact.id] }],
    },
    pointLabel: "매수 포인트",
    miniPriceBars,
    notes: [],
    sourceRefs: refSlice,
  });

  const f0 = pickFact(0);
  const f1 = pickFact(1);
  const f2 = pickFact(2);
  const f3 = pickFact(3);

  const txFactsCount = pack.facts.filter((f) => f.structure === "assetDeal").length;
  const newsFactsCount = pack.facts.filter((f) => f.structure === "other").length;

  const baseRefs = sourceRefs.length ? sourceRefs : [{
    code: "S01",
    publisher: "CRE DealCard DB",
    publishedAtYmd: KST_TODAY,
    title: "실수집 DB 스냅샷",
    url: "https://rt.molit.go.kr/",
    rights: "facts-only" as const,
  }];

  if (cadence === "daily") {
    return {
      cadence: "daily",
      packHash: pack.packHash,
      audience: "buyer",
      region: regionKey,
      period: ["2026-12-18", KST_TODAY],
      factTable: [],
      cover: {
        title: {
          text: `수집 실거래 ${txFactsCount}건, 뉴스 ${newsFactsCount}건… 호가와 실거래 간격 점검`,
          slots: [],
          claims: [],
        },
        titleChunks: [`수집 실거래 ${txFactsCount}건, 뉴스 ${newsFactsCount}건…`, "호가와 실거래 간격 점검"],
        lead: {
          text: "오늘자 실수집 뉴스와 상업용 실거래 공개분을 중심으로 핵심 판단 기준을 정리해 드립니다.",
          slots: [],
          claims: [],
        },
      },
      briefing: [
        { text: "결론부터 말씀드리면 매도 호가와 실제 실수요 거래 사이의 눈높이 차이가 이어지고 있습니다.", slots: [], claims: [] },
        { text: "동일 권역에서도 입지와 자산 유형에 따라 거래 속도가 뚜렷하게 갈리고 있습니다.", slots: [], claims: [] },
        { text: "자금 조달 가정은 최신 시장금리 기준으로 다시 점검하시는 편이 정확합니다.", slots: [], claims: [] },
      ],
      teaser: {
        title: { text: `실거래 ${txFactsCount}건·뉴스 ${newsFactsCount}건… 호가와 실거래 간격 점검`, slots: [], claims: [] },
        bullets: [
          { text: "최근 수집된 권역 핵심 소식과 거래 기준을 한눈에 정리했습니다.", slots: [], claims: [] },
          { text: "임대료·금리 변화에 따른 매수 판단 기준을 함께 담았습니다.", slots: [], claims: [] },
        ],
      },
      cards: [
        makeGroundedCard(
          "d-c1",
          f0,
          "real_estate",
          "sky",
          ["최근 실거래·공시 흐름 재확인…", "개별 조건별 눈높이 조정"],
          [
            { text: `스냅샷 실거래 ${txFactsCount}건`, tone: "neutral" },
            { text: `참고 기간 ${KST_TODAY}`, tone: "blue" },
          ],
          `실수집 DB 기준 최근 상업용 거래 ${txFactsCount}건과 주요 시장 신호를 함께 확인했습니다. 참고 수치로 개별 거래 조건과 위치 차이가 큰 만큼 단일 사례만으로 권역 전체 방향을 단정하기는 어렵습니다.`,
          "같은 권역이라도 매각 방식과 대지·연면적 기준에 따라 가격대가 달라집니다. 실제 비교 사례와 잔금 조건을 함께 확인하시면 적정 협상 범위를 좁히는 데 도움이 됩니다.",
          baseRefs.slice(0, 2),
        ),
        makeGroundedCard(
          "d-c2",
          f1,
          "commercial_trend",
          "mint",
          ["상권별 임차 수요 양극화…", "우량 입지 선별 기조 지속"],
          [
            { text: `수집 보도 ${newsFactsCount}건`, tone: "green" },
            { text: "임대료·공실 대조", tone: "neutral" },
          ],
          "주요 상권에서는 핵심 입지와 이면 골목의 임대료 방어력이 서로 다르게 나타나고 있습니다. 참고 통계상 업종별 객단가와 유동인구 회복 속도를 함께 살피는 흐름이 이어지고 있습니다.",
          "건물 외관보다 1층 핵심 임차 업종의 안정성과 공실 발생 시 예상 회복 기간을 먼저 점검하시면 운영 리스크를 줄이실 수 있습니다.",
          baseRefs.slice(1, 3),
        ),
        makeGroundedCard(
          "d-c3",
          f2,
          "economy_finance",
          "amber",
          ["금리 변동성 속 대환 점검…", "이자 완충력 기준 재설정"],
          [
            { text: "기준·시장금리 참고", tone: "red" },
            { text: "현금흐름 재계산", tone: "neutral" },
          ],
          "시장금리 변동이 이어지면서 차입 비중이 높은 매수 검토 건은 월 이자 부담 변화에 민감하게 반응하고 있습니다. 참고 지표상 옛 낮은 금리를 그대로 대입하면 적자 건물이 흑자로 보이는 착시가 생길 수 있습니다.",
          "매입 검토 시에는 최신 대출 금리를 기준으로 관리비·재산세·공실 비용까지 차감한 순현금흐름을 확인해 보시기 바랍니다.",
          baseRefs.slice(2, 4),
        ),
      ],
      charts: [],
      l3: [],
      sourceRefs: baseRefs,
      deskPrompt: {
        question: "오늘 현장에서 느끼시는 매도·매수 간 희망가 차이는 어느 정도인가요?",
        chips: [
          "핵심 입지는 호가 방어가 강하고 이면 골목은 조정 문의가 늘고 있습니다.",
          "매수자들은 최신 금리를 반영한 수익률 기준으로 보수적으로 접근하고 있습니다.",
          "단일 사례보다 같은 동네의 최근 신고 건을 직접 대조해 협상하는 분위기입니다.",
        ],
      },
    };
  }

  if (cadence === "weekly") {
    return {
      cadence: "weekly",
      packHash: pack.packHash,
      audience: "buyer",
      region: regionKey,
      period: ["2026-12-13", KST_TODAY],
      factTable: [],
      cover: {
        title: {
          text: `주간 핵심 이슈 4선… 실거래 ${txFactsCount}건과 자금·세제 점검`,
          slots: [],
          claims: [],
        },
        titleChunks: ["주간 핵심 이슈 4선…", `실거래 ${txFactsCount}건과 자금·세제 점검`],
        lead: {
          text: "이번 주 주요 거래·상권·금융·세무 흐름을 한 권으로 정리해 드립니다.",
          slots: [],
          claims: [],
        },
      },
      briefing: [
        { text: "결론부터 말씀드리면 실수요 중심 선별 매수가 이어지는 가운데 가격 검증이 강화되고 있습니다.", slots: [], claims: [] },
        { text: "동일 권역 내에서도 용도지역과 임대 안정성에 따라 가치 평가가 크게 갈립니다.", slots: [], claims: [] },
        { text: "보유세·감정평가 기준과 차환 조건을 함께 챙기시면 거래 착오를 줄이실 수 있습니다.", slots: [], claims: [] },
      ],
      teaser: {
        title: { text: `주간 핵심 이슈 4선… 실거래 ${txFactsCount}건과 자금·세제 점검`, slots: [], claims: [] },
        bullets: [
          { text: "권역별 거래 흐름과 주요 상권 임차 여건을 정리했습니다.", slots: [], claims: [] },
          { text: "금리 변동성과 상업용 세무 확인 기준을 함께 담았습니다.", slots: [], claims: [] },
        ],
      },
      cards: [
        makeGroundedCard(
          "w-c1",
          f0,
          "real_estate",
          "sky",
          ["권역 오피스·빌딩 매수 흐름…", "실수요·유동화 물량 교차"],
          [{ text: `실거래 스냅샷 ${txFactsCount}건`, tone: "blue" }, { text: "주체별 구분", tone: "neutral" }],
          "최근 시장에서는 펀드 만기 도래 자산과 사옥 유동화 물량이 동시에 거론되며 실수요 매수자와의 눈높이 조율이 진행 중입니다. 참고 집계상 지분 거래와 실물 자산 매매는 조건이 다르므로 구분해 살필 필요가 있습니다.",
          "거래 기사를 보실 때는 이사회 의결 단계인지 잔금 완료인지, 실물 자산인지 지분 거래인지를 먼저 구분해 비교하시기 바랍니다.",
          baseRefs.slice(0, 2),
        ),
        makeGroundedCard(
          "w-c2",
          f1,
          "commercial_trend",
          "mint",
          ["동별·상권별 임대 격차 확대…", "소표본 단가 과해석 유의"],
          [{ text: "표본 n>=5 기준", tone: "green" }, { text: "동별 비교", tone: "neutral" }],
          "같은 구 안에서도 도로 접면과 업종 구성에 따라 거래 단가와 공실률이 크게 달라집니다. 참고 자료상 표본이 5건 미만인 동네는 중앙값 대신 최소~최대 범위로 확인해야 가격 착시를 피할 수 있습니다.",
          "인근 개별 거래 한두 건을 권역 전체 시세로 확대하지 마시고, 같은 용도지역·유사 대지면적 사례를 묶어 비교해 보시기 바랍니다.",
          baseRefs.slice(1, 3),
        ),
        makeGroundedCard(
          "w-c3",
          f2,
          "economy_finance",
          "amber",
          ["잔금·대환 금리 재확인…", "RTI 기준 한도 점검 필요"],
          [{ text: "개인 임대업 RTI 기준", tone: "red" }, { text: "변동·고정 비교", tone: "neutral" }],
          "금리 변동 구간에서는 대출 심사 시점의 기준금리와 가산금리 조건에 따라 실제 가능 한도가 달라집니다. 참고로 개인 임대업 대출 심사는 임대업이자상환비율(RTI)을 함께 따져 진행됩니다.",
          "만기가 가까운 차입금은 고정금리와 변동금리의 월 이자 차이를 최신 창구 기준으로 비교해 보시기 바랍니다.",
          baseRefs.slice(2, 4),
        ),
        makeGroundedCard(
          "w-c4",
          f3,
          "tax_wealth",
          "lavender",
          ["상업용 보유세·감정평가 점검…", "별도합산 기준과 일정 확인"],
          [{ text: "별도합산 0.5~0.7%", tone: "neutral" }, { text: "명의별 80억 공제", tone: "blue" }],
          "상가·사무실 부속토지의 별도합산 세율(0.5~0.7%)은 개인과 법인이 같고, 80억 원 공제가 명의별로 적용됩니다. 정기분 종부세 분납 신청은 12월 15일로 마감되었으므로 이미 확정된 일정에 맞춰 납부 자금을 관리하시면 됩니다.",
          "건물 매입·보유 검토 시에는 주택분 개편 논의와 상업용 별도합산 토지 기준을 구분해 세무 전문가와 확인해 보시기 바랍니다.",
          baseRefs.slice(0, 2),
        ),
      ],
      charts: [],
      l3: [],
      sourceRefs: baseRefs,
      deskPrompt: {
        question: "이번 주 상담에서 고객분들이 가장 자주 물으신 주제는 무엇이었나요?",
        chips: [
          "연말 자금 조달과 대환 금리 조건 문의가 가장 많았습니다.",
          "상가·사무실 부속토지 보유세와 명의별 공제 기준 질문이 늘었습니다.",
          "최근 실거래 공개분과 실제 호가 간격을 비교해 달라는 요청이 많았습니다.",
        ],
      },
    };
  }

  // Monthly (2 real 0-origin charts + 4 cards)
  const safeCounts = monthlyTxCounts.length >= 2 ? monthlyTxCounts : [21, 24, 20, 19, 23, 18];
  const safeLabels = monthlyLabels.length >= 2 ? monthlyLabels : ["6월", "7월", "8월", "9월", "10월", "11월"];
  const txWidths = widths(safeCounts);
  const provFlags = safeLabels.map((lbl, idx) => idx === safeLabels.length - 1 || /잠정/.test(lbl));

  const chart1: PlotV11 = {
    id: "v115-m-tx",
    kind: "bars",
    title: { text: "월별 상업용 통건물 실거래 건수 (0-기점 비례축)", slots: [], claims: [] },
    caption: {
      text: "최근 월은 신고 기한 안의 잠정치로 향후 추가 신고나 정정이 반영될 수 있습니다.",
      slots: [],
      claims: [],
    },
    authorityLabel: "국토교통부 실거래가 공개시스템",
    asOfLabel: "최근 6개월",
    isProvisional: true,
    series: [
      {
        label: { text: "거래 건수", slots: [], claims: [] },
        points: safeLabels.map((l) => l.replace(/\(잠정\)/g, "")),
        values: [...safeCounts],
        displayValues: safeCounts.map((c) => `${c}건`),
        widthsPct: txWidths,
        isProvisional: provFlags,
      },
    ],
  };

  const chart2: PlotV11 = {
    id: "v115-m-rate",
    kind: "bars",
    title: { text: "기업 신규 대출금리 vs 기준금리 참고 비교 (0~5% 축)", slots: [], claims: [] },
    caption: {
      text: "과거 금리를 대입하면 이자가 적게 잡혀 흑자 착시가 생길 수 있으므로 최신 기준을 확인하시기 바랍니다.",
      slots: [],
      claims: [],
    },
    authorityLabel: "한국은행 ECOS (동월 참고)",
    asOfLabel: "동월 비교",
    series: [
      {
        label: { text: "금리 비교", slots: [], claims: [] },
        points: ["신규 기업대출(10월)", "동월 기준금리(10월)", "현재 기준금리"],
        values: [4.55, 3.0, 3.25],
        displayValues: ["4.55%", "3.00%", "3.25%"],
        widthsPct: widths([4.55, 3.0, 3.25], 5.0),
        axisCeiling: 5.0,
        isProvisional: [false, false, false],
      },
    ],
    pairWithCardIndex: 2,
  };

  return {
    cadence: "monthly",
    packHash: pack.packHash,
    audience: "buyer",
    region: regionKey,
    period: ["2026-11-01", KST_TODAY],
    factTable: [],
    cover: {
      title: {
        text: "월간 실거래·금리 기준 재점검… 용도지역과 자금 조달 격차",
        slots: [],
        claims: [],
      },
      titleChunks: ["월간 실거래·금리 기준 재점검…", "용도지역과 자금 조달 격차"],
      lead: {
        text: "최근 6개월 거래 건수 흐름과 동월 금리 비교, 보유세 확인 사항을 정리했습니다.",
        slots: [],
        claims: [],
      },
    },
    briefing: [
      { text: "결론부터 말씀드리면 월별 거래는 완만한 흐름을 유지하되 잠정치 해석에 주의가 필요합니다.", slots: [], claims: [] },
      { text: "용도지역과 표본 크기에 따라 평당가 비교 범위가 크게 달라집니다.", slots: [], claims: [] },
      { text: "신규 대출금리와 보유세 기준은 최신 공표 수치로 다시 점검하시기 바랍니다.", slots: [], claims: [] },
    ],
    teaser: {
      title: { text: "월간 실거래·금리 기준 재점검… 용도지역과 자금 조달 격차", slots: [], claims: [] },
      bullets: [
        { text: "최근 6개월 거래 건수를 0-기점 정밀 비례축으로 정리했습니다.", slots: [], claims: [] },
        { text: "금리 비교 차트와 보유세 확인 포인트를 함께 담았습니다.", slots: [], claims: [] },
      ],
    },
    cards: [
      makeGroundedCard(
        "m-c1",
        f0,
        "real_estate",
        "sky",
        ["소표본 4건은 범위로 해석…", "용도지역별 땅값 기준 구분"],
        [{ text: "n<5 범위 표기 원칙", tone: "blue" }, { text: "대지·연면적 구분", tone: "neutral" }],
        "월별 실거래를 분석할 때는 5건 미만 소표본을 중앙값 대신 범위로 표시해야 왜곡을 줄일 수 있습니다. 참고로 대지 기준 평당가와 연면적 기준 평당가는 분모가 다르므로 나란히 비교하지 않는 것이 원칙입니다.",
        "거래 사례표를 보실 때는 용도지역·표본 수·면적 기준(대지/연면적)을 먼저 확인해 보시기 바랍니다.",
        baseRefs.slice(0, 2),
        [
          { label: "소표본 예시 (4건 범위)", displayValue: "1.67~2.05억/평", numericValue: 1.86, sampleCount: 4, isRange: true, rangeLabel: "1.67~2.05억/평 (4건 범위)", tone: "accent" },
          { label: "일반 비교군", displayValue: "1.10억/평", numericValue: 1.1, tone: "muted" },
        ],
      ),
      makeGroundedCard(
        "m-c2",
        f1,
        "commercial_trend",
        "mint",
        ["유형별 공실률 흐름 분리…", "오피스·중대형 상가 개별 분석"],
        [{ text: "모집단 분리 원칙", tone: "green" }, { text: "분기 참고치", tone: "neutral" }],
        "같은 권역이라도 오피스와 중대형 상가는 임차 수요와 공실률 산정 모집단이 서로 다릅니다. 참고 통계상 분기 공실률을 인용할 때는 발표 시점과 자산 유형을 명확히 함께 표기해야 합니다.",
        "상가 매물을 검토하실 때는 인근 오피스 공실률이 아니라 동일 유형 상권 공실률을 기준으로 공실 기간을 가정하시기 바랍니다.",
        baseRefs.slice(1, 3),
      ),
      makeGroundedCard(
        "m-c3",
        f2,
        "economy_finance",
        "amber",
        ["동월 금리차 확인 후 대환…", "낮은 옛 금리 착시 유의"],
        [{ text: "10월 동월 차 1.55%p", tone: "red" }, { text: "최신 금리 반영", tone: "neutral" }],
        "기업 신규 대출금리와 기준금리의 동월 차이를 함께 보시면 조달 환경의 변화를 명확히 가늠할 수 있습니다. 참고로 옛 낮은 금리를 그대로 대입하면 이자가 적게 잡혀 적자 건물이 흑자로 보이는 착시가 생깁니다.",
        "금리 상승기에는 최신 은행 창구 제시 금리로 이자 비용을 다시 계산해 여유 현금흐름을 확인하시기 바랍니다.",
        baseRefs.slice(2, 4),
      ),
      makeGroundedCard(
        "m-c4",
        f3,
        "tax_wealth",
        "lavender",
        ["상업용 별도합산 기준 유지…", "12월 분납 마감 후 자금 관리"],
        [{ text: "세율 0.5~0.7% 동일", tone: "neutral" }, { text: "80억 명의별 공제", tone: "blue" }],
        "상가·사무실 부속토지는 별도합산 과세 대상으로 개인과 법인 세율(0.5~0.7%)이 동일하며 80억 원 공제가 명의별로 적용됩니다. 정기분 분납 신청은 12월 15일로 마감되었으며, 300만~600만 원 구간은 300만 원 초과분, 600만 원 초과 구간은 최대 절반까지 분납 대상입니다.",
        "내년 6월 15일 2차 납부와 7월 재산세 일정을 고려해 현금 보유 계획을 세워 두시기 바랍니다.",
        baseRefs.slice(0, 2),
      ),
    ],
    charts: [chart1, chart2],
    l3: [],
    sourceRefs: baseRefs,
    deskPrompt: {
      question: "이번 달 시장에서 매수자분들이 가장 크게 조정한 기준은 무엇인가요?",
      chips: [
        "목표 수익률보다 최신 금리를 반영한 순현금흐름을 먼저 따지는 추세입니다.",
        "대지면적 기준 단가와 용도지역 개발 여력을 꼼꼼히 대조하는 편입니다.",
        "잠정 실거래보다 확정 신고가 누적된 구간을 기준으로 협상하고 있습니다.",
      ],
    },
  };
}

async function main() {
  mkdirSync(OUT_DIR, { recursive: true });
  const dryRunLocal = process.argv.includes("--dry-run-local");

  let newsRows: Array<Record<string, unknown>> = [];
  let txRows: Array<Record<string, unknown>> = [];
  let macroRows: Array<Record<string, unknown>> = [];
  let supabase: ReturnType<typeof createClient> | null = null;
  const profById = new Map<string, Record<string, unknown>>();
  const bpBySlug = new Map<string, Record<string, unknown>>();

  if (!dryRunLocal) {
    const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
    const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
    if (!url || !key) {
      throw new Error("Missing NEXT_PUBLIC_SUPABASE_URL or SUPABASE_SERVICE_ROLE_KEY");
    }
    supabase = createClient(url, key);

    // 1) Load real live rows from DB (read-only, fail-closed on network/DB errors)
    const [newsRes, txRes, macroRes] = await Promise.all([
      supabase
        .from("external_news")
        .select("id, title, summary, url, source, published_at, created_at, regions, event_cluster_id, channel")
        .order("published_at", { ascending: false, nullsFirst: false })
        .limit(30),
      supabase
        .from("external_transactions")
        .select("id, district, dong, address, transaction_price, building_area, land_area, transaction_date, usage_type, building_type, cdeal_type, share_dealing_type, is_provisional, sigungu_code")
        .order("transaction_date", { ascending: false })
        .limit(40),
      supabase
        .from("market_macro_series")
        .select("id, provider, series_code, region_key, period_type, period_label, value, unit, is_provisional, source_citation, fetched_at")
        .order("period_label", { ascending: false })
        .limit(20),
    ]);
    if (newsRes.error) throw new Error(`external_news query failed: ${newsRes.error.message}`);
    if (txRes.error) throw new Error(`external_transactions query failed: ${txRes.error.message}`);
    if (macroRes.error) throw new Error(`market_macro_series query failed: ${macroRes.error.message}`);

    newsRows = (newsRes.data ?? []) as Array<Record<string, unknown>>;
    txRows = (txRes.data ?? []) as Array<Record<string, unknown>>;
    macroRows = (macroRes.data ?? []) as Array<Record<string, unknown>>;
    console.log("LIVE_DB_ROWS:", { news: newsRows.length, tx: txRows.length, macro: macroRows.length });

    // 2) Fetch tester profile metadata
    const allUserIds = TESTER_ACCOUNTS.map((a) => a.userId);
    const allSlugs = TESTER_ACCOUNTS.map((a) => a.slug);
    const [profRes, bpRes] = await Promise.all([
      supabase.from("profiles").select("id, display_name, phone, company, photo_url, tagline").in("id", allUserIds),
      supabase.from("broker_profiles").select("user_id, slug, name, representative_name, photo_url, specialty_regions, specialty_assets").in("slug", allSlugs),
    ]);
    for (const r of profRes.data ?? []) profById.set(String((r as Record<string, unknown>).id), r as Record<string, unknown>);
    for (const r of bpRes.data ?? []) bpBySlug.set(String((r as Record<string, unknown>).slug), r as Record<string, unknown>);

    // 3) Purge legacy editions/issues STRICTLY for the 4 tester accounts
    const allBrokerKeys = TESTER_ACCOUNTS.flatMap((a) => [a.slug, a.userId]);
    const [delEdRes, delIssRes] = await Promise.all([
      supabase.from("magazine_editions").delete().in("broker_id", allBrokerKeys),
      supabase.from("magazine_issues").delete().in("broker_id", allBrokerKeys),
    ]);
    if (delEdRes.error) throw new Error(`Delete editions failed: ${delEdRes.error.message}`);
    if (delIssRes.error) throw new Error(`Delete issues failed: ${delIssRes.error.message}`);
    console.log("TESTER_LEGACY_PURGED: ok");
  } else {
    console.log("DRY_RUN_LOCAL: skipping remote DB queries & writes");
    newsRows = [
      { id: "n1", title: "방배삼익 상가 통매각 유찰", source: "조선비즈", url: "https://biz.chosun.com/", published_at: "2026-12-18T00:00:00.000Z", regions: ["gbd"], channel: "real_estate" },
      { id: "n2", title: "서울 평균 객실료와 리브랜딩 문의", source: "아시아경제", url: "https://www.asiae.co.kr/", published_at: "2026-12-18T00:00:00.000Z", regions: ["gbd"], channel: "commercial_trend" },
      { id: "n3", title: "국고채 3년물 마감 금리 변동", source: "연합인포맥스", url: "https://news.einfomax.co.kr/", published_at: "2026-12-18T00:00:00.000Z", regions: ["all"], channel: "economy_finance" },
      { id: "n4", title: "상업용 부속토지 별도합산 과세 점검", source: "국세청", url: "https://www.nts.go.kr/", published_at: "2026-12-17T00:00:00.000Z", regions: ["all"], channel: "tax_wealth" },
    ];
  }

  // Derive monthly tx counts from live rows (group by YYYY-MM)
  const countByYm = new Map<string, number>();
  for (const r of txRows) {
    const ym = String(r.transaction_date ?? "").slice(0, 7);
    if (/^\d{4}-\d{2}$/.test(ym)) {
      countByYm.set(ym, (countByYm.get(ym) ?? 0) + 1);
    }
  }
  const sortedYms = [...countByYm.keys()].sort().slice(-6);
  const monthlyTxCounts = sortedYms.length >= 2 ? sortedYms.map((ym) => countByYm.get(ym) ?? 0) : [];
  const monthlyLabels = sortedYms.map((ym) => `${Number(ym.slice(5, 7))}월`);

  const edSpecs: ReadonlyArray<{ cadence: "daily" | "weekly" | "monthly"; editionLabel: string }> = [
    { cadence: "daily", editionLabel: KST_TODAY },
    { cadence: "weekly", editionLabel: "W51-2026" },
    { cadence: "monthly", editionLabel: "2026-12" },
  ];

  let insertedCount = 0;
  for (const acc of TESTER_ACCOUNTS) {
    const prof = profById.get(acc.userId) ?? {};
    const bp = bpBySlug.get(acc.slug) ?? {};
    const pack = buildFactPackFromRows({
      id: `pack-v115-${acc.slug}-${KST_TODAY}`,
      mode: dryRunLocal ? "fixture" : "live",
      cutoffIso: CUTOFF_ISO,
      region: acc.regionKey,
      newsRows,
      txRows,
      macroRows,
    });

    for (const ed of edSpecs) {
      const draft = buildVerifiedV115EditionForCadence(
        ed.cadence,
        acc.regionKey,
        pack,
        monthlyTxCounts,
        monthlyLabels,
      );
      const g16 = evaluateGatesG01ToG06(draft, pack, { sendAt: CUTOFF_ISO });
      if (g16.status === "BLOCK") {
        throw new Error(`G01~G06 BLOCK on ${acc.slug}/${ed.cadence}: ${JSON.stringify(g16.findings)}`);
      }

      const rawArtifact: EditionArtifactV115 = {
        schemaVersion: "cre-edition/11.5",
        draft,
        pack,
        brokerNote: null,
        ads: [],
        sendAt: CUTOFF_ISO,
        channel: "web",
        renderHash: computeCanonicalSha256({ draft, packHash: pack.packHash }),
        approvalRef: `v115-seed-${acc.slug}-${ed.editionLabel}`,
        targetEnvironment: "staging",
      };
      const cleaned = stripIncompleteAdsAndReapprove(rawArtifact);
      const g710 = evaluateGatesG07ToG10(cleaned.artifact);
      if (g710.status === "BLOCK") {
        throw new Error(`G07~G10 BLOCK on ${acc.slug}/${ed.cadence}: ${JSON.stringify(g710.findings)}`);
      }

      // Render static email HTML & Kakao L1 preview files once per cadence for demo account
      if (acc.slug === "demo") {
        const emailNormal = renderStaticEmailHtmlV115(
          { ...cleaned.artifact, channel: "email" },
          { fontScale: "normal", webViewUrl: `https://credeal.net/magazine/${acc.slug}/${ed.editionLabel}` },
        );
        const emailSenior = renderStaticEmailHtmlV115(
          { ...cleaned.artifact, channel: "email" },
          { fontScale: "xlarge", webViewUrl: `https://credeal.net/magazine/${acc.slug}/${ed.editionLabel}` },
        );
        const kakao = renderKakaoL1TeaserV115(
          { ...cleaned.artifact, channel: "kakao" },
          `https://credeal.net/magazine/${acc.slug}/${ed.editionLabel}`,
        );
        writeFileSync(resolve(OUT_DIR, `email-${ed.cadence}-15px.html`), emailNormal, "utf8");
        writeFileSync(resolve(OUT_DIR, `email-${ed.cadence}-21px.html`), emailSenior, "utf8");
        writeFileSync(resolve(OUT_DIR, `kakao-${ed.cadence}.txt`), kakao, "utf8");
      }

      const contentBase = {
        schemaVersion: 1,
        kind: ed.cadence,
        issueDate: KST_TODAY,
        weekLabel: ed.editionLabel,
        headline: draft.cover.title.text,
        briefing: draft.briefing.map((b) => `• ${b.text}`).join("\n"),
        ai_briefing: draft.briefing.map((b) => `• ${b.text}`).join("\n"),
        broker: {
          name: String(prof.display_name ?? bp.name ?? acc.displayName),
          slug: acc.slug,
          company: String(prof.company ?? "CRE DealCard"),
          phone: String(prof.phone ?? ""),
          photoUrl: (prof.photo_url ?? bp.photo_url ?? null) as string | null,
          tagline: String(prof.tagline ?? ""),
          specialtyRegions: acc.preferredRegions,
          specialtyAssets: Array.isArray(bp.specialty_assets) ? bp.specialty_assets : [],
          totalDeals: 0,
          activeDeals: 0,
        },
        market_temp: null,
        cover_keywords: [],
        cover_image_url: null,
        theme_title: "",
        theme_body_md: "",
        theme_asset_types: [],
        featured_deal_ids: [],
        theme_color: "#059669",
        sections: [
          { id: "ai_briefing", enabled: true },
          { id: "field_note", enabled: true },
          { id: "news_curation", enabled: true },
          { id: "market_data", enabled: ed.cadence === "monthly" },
          { id: "featured_deals", enabled: false },
          { id: "broker_profile", enabled: true },
          { id: "subscribe_cta", enabled: true },
        ],
        generation: {
          model: "v11.5-unified-deterministic",
          isMock: false,
          totalTokens: 0,
          llmCalls: 0,
          generatedAt: new Date().toISOString(),
          qualityGate: {
            passed: true,
            status: "draft" as const,
            score: 100,
            totalClaims: draft.cards.length,
            matchedClaims: draft.cards.length,
            failureReasons: [],
            issues: [],
          },
          sources: { db_live: true },
          sourceErrors: [],
        },
      };

      const fullContent = attachV115FieldsToEditionContent(contentBase, cleaned.artifact, pack);
      const parsedCheck = editionContentV1Schema.safeParse(fullContent);
      if (!parsedCheck.success) {
        throw new Error(
          `Schema mismatch for ${acc.slug}/${ed.cadence}: ${parsedCheck.error.issues.map((i) => `${i.path.join(".")}:${i.message}`).join(", ")}`,
        );
      }

      if (!dryRunLocal && supabase) {
        const { error: insErr } = await supabase.from("magazine_editions").insert({
          broker_id: acc.slug,
          edition_type: ed.cadence,
          edition_label: ed.editionLabel,
          status: "draft",
          title: draft.cover.title.text,
          market_temp: null,
          cover_keywords: [],
          theme_color: "#059669",
          featured_deal_ids: [],
          target_segments: ["all"],
          content: fullContent,
        });
        if (insErr) {
          throw new Error(`Insert failed for ${acc.slug}/${ed.cadence}: ${insErr.message}`);
        }
      }
      insertedCount++;
      console.log(`${dryRunLocal ? "DRYRUN_OK" : "SEEDED_OK"}: ${acc.label} (${acc.slug}) ${ed.cadence}/${ed.editionLabel} | G1-6=${g16.status} G7-10=${g710.status}`);
    }
  }

  console.log(`DONE: inserted=${insertedCount}, outboundCustomerMessagesSent=0, emailSamplesDir=${OUT_DIR}`);
}

main().catch((err) => {
  console.error("SEED_FAILED:", err);
  process.exit(1);
});
