// @vitest-environment jsdom
import fs from "node:fs";
import path from "node:path";
import React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";

import { isCreRelevantArticle } from "@/domain/magazine/news-channels";
import {
  finalizeKoreanSentence,
  formatAxiosCardTitle,
  formatAxiosTwoLineBrief,
  preserveOrFormatAxiosBrief,
} from "@/domain/magazine/issue-clustering";
import { MagazineView } from "@/app/(magazine)/magazine/[brokerId]/[date]/magazine-view";
import {
  DEALCARD_SHOWCASE_8,
  NEWSLETTER_SHOWCASE_6,
} from "@/lib/qa/output-showcase-scenarios";
import { getShowcaseAspectRubricsForScenario } from "@/lib/qa/showcase-multi-critique-schema";
import {
  DEAL_CARD_HEADLINE_MAX,
  DEAL_CARD_POINT_MAX,
  countDealCardChars,
  isBareRegionUseHeadline,
  isCompleteDealCardLine,
  normalizeDealCardCopy,
} from "@/lib/deal-card/copy-limits";
import { POST as fastFillPost } from "@/app/api/broker/deal-card/fast-fill/route";
import { toPublicDealCard } from "@/domain/public-projection/deal-card";
import { auditDealCardContentSuitability } from "@/lib/qa/ux-writing-and-content-oracle";
import { isAllowedPublicDemoIm } from "@/lib/im-lite/im-public-guard";
import { renderPreparedDeckToVectorHtml } from "@/domain/building/mobile-im/pdf/basic-im-vector-html";
import { syncPairedMemoRowWithStatus } from "@/lib/workspace/summary/types-and-helpers";

vi.mock("next/navigation", () => ({
  useRouter: () => ({ push: vi.fn(), replace: vi.fn(), prefetch: vi.fn() }),
  usePathname: () => "/magazine/test-broker-kim/2026-10-01",
  useSearchParams: () => new URLSearchParams(),
}));

vi.mock("@/lib/auth-guard", () => ({
  requireBroker: vi.fn(async () => ({
    user: { id: "e22984ff-c87e-4679-8c09-d44c7335c63c" },
    role: "broker",
  })),
}));

vi.mock("@/lib/supabase/service", () => ({
  createServiceClient: vi.fn(() => ({
    from: () => ({
      select: () => ({
        eq: () => ({
          maybeSingle: async () => ({ data: null, error: null }),
        }),
      }),
    }),
  })),
}));

const BROKEN_NOMINAL_GLUE_RE =
  /(?:을|를|에|에서|으로|로|과|와|도|만|부터|까지|함께|향후|최근|보수적|적극적)(?:입니다|이다)\./;

describe("Triad-1 Co-Evolution Loop — Copy V2/V3, True-Blind Spec & Telemetry Immunity", () => {
  describe("1. KoreanSentenceIntegrityGate (Newsletter Copy V2 + Monthly Charts + Full-Doc Scale)", () => {
    it("repairs all 9 real production broken titles & mid-clause chop sentences without ~입니다 gluing or ~이다 downgrade", () => {
      // 1) Celebrity building gossip filter
      expect(
        isCreRelevantArticle({
          title: "원빈·이나영, 2018년 145억에 산 청담동 건물 현재 287억",
          summary: "연예인 빌딩 재테크 화제",
        })
      ).toBe(false);

      // 2) Truncated dangling headline tails observed in NL-D1, NL-M1, e5edf495
      const h1 = formatAxiosCardTitle(
        "1분기 오피스 공실률 2.8% 유지…GBD 핵심 권역은 고금리 선제 방어"
      );
      const h2 = formatAxiosCardTitle(
        "영등포 쪽방촌 공공주택 착공…역세권 상업지구 재개발 1년 만에 본궤도"
      );
      for (const h of [h1, h2]) {
        expect(h).not.toMatch(/\s(?:선|후|전|중|현재|향후|\d+년)$/u);
        expect(h).not.toContain("…");
      }

      // 3) Real broken summaries from NL-D1~M1 & live newsletters
      const brokenInputs = [
        "자체 사옥 매입 검토 중견기업이 임대료 인상 대비 금융비용을 비교하며 핵심 입지 소형 빌딩을 매수하고 있습니다.",
        "금리 변동성을 감안해 세후 현금흐름을 보수적으로 산정해야 합니다.",
        "분양가상한제 외 지역도 중도금 대출 한도가 제한되며 향후 매각 일정을 재점검해야 합니다.",
        "홈플러스 채무변제안을 두고 채권단이 70% 이상 찬성했으며 법원 인가 절차가 남았습니다.",
        "서울시가 지구단위계획을 변경해 준주거지역을 일반상업지역으로 상향됐으며 용적률 인센티브가 확대됩니다.",
        "판교 테크노밸리 권역에 AI·반도체 혁신기업이 집결하며 오피스 임차 수요가 견조합니다.",
        "시중은행 시설자금 대출 가산금리가 차주 신용도와 담보 입지에 따라 함께 조정됩니다.",
      ];

      for (const raw of brokenInputs) {
        const formatted = formatAxiosTwoLineBrief(raw, "핵심 권역 수급 점검");
        const preserved = preserveOrFormatAxiosBrief(raw, "핵심 권역 수급 점검");
        for (const out of [formatted, preserved]) {
          expect(out).not.toMatch(BROKEN_NOMINAL_GLUE_RE);
          expect(out).not.toContain("채무변제안합니다");
          expect(out).not.toContain("일반상업지역입니다");
          expect(out).not.toContain("향후 매각입니다");
          expect(out).not.toContain("보수적입니다");
          expect(out).not.toContain("입지 비용입니다");
          expect(out).not.toMatch(/이다\.|한다\.|된다\./);
        }
      }

      expect(finalizeKoreanSentence("채권단이 70% 이상 찬성했으며")).toBe(
        "채권단이 70% 이상 찬성했습니다."
      );
      expect(finalizeKoreanSentence("용도지역이 상향됐으며")).toBe(
        "용도지역이 상향됐습니다."
      );
    });

    it("keeps all 6 showcase newsletter headlines crisp (<=24 chars, zero dev meta leaks) and renders charts on BOTH Monthly editions only", () => {
      for (const nl of NEWSLETTER_SHOWCASE_6) {
        expect(nl.headlineTemplate.length).toBeLessThanOrEqual(24);
        expect(nl.headlineTemplate).not.toMatch(/큰글씨|폴백|초단문|모드/);
        expect(nl.subtitle).not.toMatch(/폴백|초단문/);

        const rubrics = getShowcaseAspectRubricsForScenario(nl);
        if (nl.editionType === "monthly") {
          expect(rubrics[2]?.title).toContain("월간 시장 그래프");
        } else {
          expect(rubrics[2]?.title).toContain("시장 브리핑");
          expect(rubrics[2]?.title).not.toContain("그래프");
        }
      }

      const sampleMonthlyCharts = [
        {
          id: "chart-land",
          kind: "land_price_change",
          title: "강남·서초 상업용 지가변동률 추이",
          subtitle: "한국부동산원 R-ONE 기준",
          unit: "%",
          latestValue: "+0.51%",
          sourceLabel: "한국부동산원 R-ONE",
          asOfLabel: "2026.09 기준",
          series: [
            { label: "26.06", value: 0.38 },
            { label: "26.07", value: 0.42 },
            { label: "26.08", value: 0.45 },
            { label: "26.09", value: 0.51 },
          ],
        },
        {
          id: "chart-vol",
          kind: "transaction_volume",
          title: "서울 상업·업무용 빌딩 거래량",
          subtitle: "국토교통부 실거래가 기준",
          unit: "건",
          latestValue: "55건",
          sourceLabel: "국토교통부 실거래가",
          asOfLabel: "2026.09 기준",
          series: [
            { label: "26.06", value: 42 },
            { label: "26.07", value: 47 },
            { label: "26.08", value: 51 },
            { label: "26.09", value: 55 },
          ],
        },
      ];

      const renderEdition = (issueDate: string, editionType: "daily" | "weekly" | "monthly") =>
        renderToStaticMarkup(
          <MagazineView
            brokerId="test-broker-kim"
            date={issueDate}
            data={{
              headline: "강남·서초 핵심 동향",
              edition_type: editionType,
              broker: {
                name: "김도윤 대표 공인중개사",
                company: "크리딜 파트너스 공인중개사사무소",
              },
              sections: { news: true, market_data: true, featured_deals: true },
              unit_issues: [
                {
                  id: "u1",
                  title: "오피스 수급 및 금리 점검",
                  summary:
                    "자체 사옥 매입 검토 중견기업이 임대료 인상 대비 금융비용을 비교하며 핵심 입지 소형 빌딩을 매수하고 있습니다.",
                  category: "오피스",
                },
              ],
              monthlyCharts: sampleMonthlyCharts,
              featured_deals: [
                {
                  id: "5c0ca5e0-0001-4000-8000-000000000008",
                  address: "성수권역",
                  type: "근린생활시설",
                  areaLabel: "연면적 약 160평대",
                  priceBand: "80~95억 (매도인 비공개 · 초단문 메모 폴백)",
                  highlight: "성수동2가 315-41 스타벅스 입점 010-2222-3333 코너 매물",
                },
              ],
            }}
          />
        );

      const m1Html = renderEdition("2026-10-01", "monthly");
      const m2Html = renderEdition("2026-10-02", "monthly");
      const d1Html = renderEdition("2026-10-21", "daily");
      const w1Html = renderEdition("2026-10-14", "weekly");

      // Both Monthly editions render top 2 charts; Daily & Weekly omit charts
      expect(m1Html).toContain("강남·서초 상업용 지가변동률");
      expect(m2Html).toContain("강남·서초 상업용 지가변동률");
      expect(m1Html).not.toContain("sm:flex-row sm:items-end");
      expect(d1Html).not.toContain("강남·서초 상업용 지가변동률");
      expect(w1Html).not.toContain("강남·서초 상업용 지가변동률");

      // Featured deals scrub QA meta leak, raw lot number, brand name, and phone
      expect(m1Html).not.toContain("초단문 메모 폴백");
      expect(m1Html).not.toContain("315-41");
      expect(m1Html).not.toContain("스타벅스");
      expect(m1Html).not.toContain("010-2222-3333");

      // Full-document xlarge CSS tokens exist in globals.css
      const globalsCss = fs.readFileSync(
        path.resolve(process.cwd(), "src/app/globals.css"),
        "utf8"
      );
      expect(globalsCss).toContain('[data-reader-scale="xlarge"]');
      expect(globalsCss).toContain("--text-sm: 18px");
      expect(globalsCss).toContain("--text-body: 20px");
    });
  });

  describe("2. DealCardCopyQualityAndBlindOracle (DealCard Copy V3 + True-Blind Spec)", () => {
    it("produces broker-grade headlines (<=24c) & 3 points (<=28c) across all 8 showcase memos + real Gyodae memo without posture flip or stock jargon", async () => {
      const gyodaeRealMemo = [
        "서초구 서초동 1571-18 교대역 도보 3분 코너 근생빌딩",
        "매매가 135억 / 대지 92평 / 연면적 310평 (지하1층~지상5층)",
        "1층 프랜차이즈 커피숍 성업 중, 전층 근생·학원 만실 운영",
        "보증금 5억 / 월세 3,850만 (연 수익률 3.55%)",
        "8m×6m 코너 접면으로 가시성 및 간판 노출 효과 우수",
      ].join("\n");

      const testCases = [
        ...DEALCARD_SHOWCASE_8.map((sc) => ({
          id: sc.id,
          memo: sc.fastFillMemo,
          expectedPosture: sc.card4Posture,
          forbiddenTokens: sc.forbiddenPublicTokens,
        })),
        {
          id: "REAL-GYODAE",
          memo: gyodaeRealMemo,
          expectedPosture: "income" as const,
          forbiddenTokens: ["1571-18"],
        },
      ];

      for (const tc of testCases) {
        const req = new NextRequest("http://localhost/api/broker/deal-card/fast-fill", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ memo: tc.memo }),
        });
        const res = await fastFillPost(req);
        expect(res.status).toBe(200);
        const json = await res.json();
        const card4 = normalizeDealCardCopy(json.card4, { fillHeadline: true });

        // Posture accuracy: DC-06 (2,000억 office) & DC-07 (115억 Dangsan) must stay 'income', never flip to 'owner_occupied'
        expect(card4.posture, `${tc.id} posture`).toBe(tc.expectedPosture);
        if (tc.id === "DC-06" || tc.id === "DC-07") {
          expect(card4.points.join(" ")).not.toContain("단독 사옥 활용");
        }
        // DC-03 (1985) & DC-05 (1991 teardown lot) must NEVER claim "신축급"
        if (tc.id === "DC-03" || tc.id === "DC-05") {
          expect(card4.headline).not.toContain("신축급");
          expect(card4.points.join(" ")).not.toContain("신축급");
        }

        // Headline & Points budget + anti-bare-region-use + anti-jargon
        expect(card4.headline).toBeTruthy();
        expect(countDealCardChars(card4.headline!)).toBeLessThanOrEqual(
          DEAL_CARD_HEADLINE_MAX
        );
        expect(isCompleteDealCardLine(card4.headline!, DEAL_CARD_HEADLINE_MAX)).toBe(true);
        expect(
          isBareRegionUseHeadline(card4.headline!, card4.region, card4.use),
          `${tc.id} bare region+use headline: ${card4.headline}`
        ).toBe(false);

        for (const pt of card4.points) {
          expect(countDealCardChars(pt)).toBeLessThanOrEqual(DEAL_CARD_POINT_MAX);
          expect(isCompleteDealCardLine(pt, DEAL_CARD_POINT_MAX)).toBe(true);
          expect(pt).not.toContain("배당");
          expect(pt).not.toMatch(/입지와\s*토지\s*비중|운영과\s*업종\s*구성/);
        }
      }

      // Legacy 42d1366c low-yield + stock "배당" + bare region/use headline repair
      const repairedLegacy = normalizeDealCardCopy(
        {
          posture: "income",
          region: "마포구 동교동",
          use: "제1종근린생활시설",
          area: "연면적 120평",
          priceBand: "55~65억",
          headline: "마포구 동교동 제1종근린생활시설",
          points: [
            "연 수익률 2.92% 배당",
            "동교동 입지와 토지 비중",
            "운영과 업종 구성",
          ],
        },
        { fillHeadline: true }
      );
      expect(
        isBareRegionUseHeadline(
          repairedLegacy.headline!,
          repairedLegacy.region,
          repairedLegacy.use
        )
      ).toBe(false);
      expect(repairedLegacy.points.join(" ")).not.toContain("배당");
      expect(repairedLegacy.points.join(" ")).not.toContain("2.92%");
      expect(repairedLegacy.points.join(" ")).not.toContain("입지와 토지 비중");
      expect(repairedLegacy.points.join(" ")).not.toContain("운영과 업종 구성");
    });

    it("enforces True-Blind Spec (Decision 1) on public /dc/[id] projection and template", () => {
      const pub = toPublicDealCard({
        id: "5c0ca5e0-0001-4000-8000-000000000001",
        building: {
          id: "5c0ca5e0-0001-4000-8000-000000000001",
          area_signal: "강남구 역삼권역",
          asset_type: "근린생활시설",
          price_band: "75~85억",
          land_area_sqm: 298.4,
          gross_floor_area_sqm: 1455.2,
          building_scale: "B1 / 6F",
          completion_year: "2018-05-14",
          zoning: "제2종일반주거지역",
          deposit_total_krw: 500_000_000,
          monthly_rent_total_krw: 28_000_000,
        },
        signalCard: {
          body: {
            card4: {
              posture: "income",
              region: "강남구 역삼권역",
              use: "근린생활시설",
              area: "연면적 440.2평",
              priceBand: "75~85억",
              headline: "역삼역 코너 연 4.5% 만실 근생빌딩",
              points: [
                "역삼역 도보 4분 코너 가시성 우수",
                "우량 임차 구성으로 전층 만실 운영",
                "연 4.5% 안정적 임대수익 확보",
              ],
            },
          },
        },
        teaserDoc: {
          body: {
            card4: {
              posture: "income",
              region: "강남구 역삼권역",
              use: "근린생활시설",
              area: "연면적 440.2평",
              priceBand: "75~85억",
              headline: "역삼역 코너 연 4.5% 만실 근생빌딩",
              points: [
                "역삼역 도보 4분 코너 가시성 우수",
                "우량 임차 구성으로 전층 만실 운영",
                "연 4.5% 안정적 임대수익 확보",
              ],
            },
          },
        },
        brokerProfile: {
          display_name: "김도윤",
          company: "크리딜 파트너스 공인중개사사무소",
          office_reg_number: "11680-2024-00101",
          is_licensed: true,
        },
        hasImDoc: true,
        isPptxApproved: true,
        pptxDownloadUrl: "/api/public/im-lite/5c0ca5e0-0001-4000-8000-000000000001/pptx",
      });

      expect(pub.hero.bandedArea).toBe("연면적 약 440평대");
      expect(pub.hero.bandedArea).not.toContain("㎡");
      expect(pub.threeTierSpecs.commonSpecs).toEqual([]);
      expect(pub.threeTierSpecs.buildingSpecs).toEqual([]);
      expect(pub.threeTierSpecs.purposeSpecs).toEqual([]);

      const suitability = auditDealCardContentSuitability({
        renderedText: [
          pub.hero.regionLabel,
          pub.hero.bandedArea,
          pub.hero.bandedPrice,
          pub.og.title,
          ...pub.dealPoints,
          "매도인 기밀 보호를 위해 상세 면적·층별 임대차·건축 제원은 상세 자료(IM) 요청 시 공개됩니다.",
        ].join(" | "),
        headline: pub.og.title,
        areaBadgeText: pub.hero.bandedArea,
        points: pub.dealPoints,
        posture: "income",
        expectTrueBlindOnDetail: true,
      });
      expect(suitability.passed).toBe(true);

      const dcPageSrc = fs.readFileSync(
        path.resolve(process.cwd(), "src/app/(public)/dc/[id]/page.tsx"),
        "utf8"
      );
      expect(dcPageSrc).toContain("public-dealcard-blind-spec-notice");
      expect(dcPageSrc).not.toContain("public-dealcard-3tier-specs");
    });
  });

  describe("3. Wave 3 — IM Showcase Vector PDF Parity & Telemetry Loop Immunity", () => {
    it("unlocks public showcase IM UUIDs, moves cover office address to next line, and keeps 12px chart label gap", async () => {
      expect(
        isAllowedPublicDemoIm("5c0ca5e0-0002-4000-8000-000000000001")
      ).toBe(true);
      expect(
        isAllowedPublicDemoIm("5c0ca5e0-0002-4000-8000-000000000008")
      ).toBe(true);
      expect(
        isAllowedPublicDemoIm("99999999-9999-4999-8999-999999999999")
      ).toBe(false);

      const mockDeck: any = {
        editorialEdition: "institutional_standard",
        isBasicPreset: true,
        docno: "IM-5C0CA5",
        theme: {
          bg: "FFFFFF",
          tint: "F8FAFC",
          ink: "0F172A",
          ink2: "1E293B",
          body: "334155",
          mute: "64748B",
          line: "CBD5E1",
          accent: "B8860B",
          accentT: "F9EED2",
        },
        input: {
          buildingId: "5c0ca5e0-0002-4000-8000-000000000001",
          doc: { title: "역삼역 코너 근생빌딩" },
        },
        sequence: [
          { dataKey: "cover", archetype: "A01", kicker: "COVER", title: "표지" },
          { dataKey: "yieldFormula", archetype: "A23", kicker: "YIELD", title: "수익률" },
        ],
        dataMap: {
          cover: {
            title: "역삼역 코너 근생빌딩 (78억)",
            companyName: "크리딜 파트너스 공인중개사사무소",
            representativeName: "김도윤",
            brokerPhone: "02-555-1234",
            registrationNo: "11680-2024-00101",
            officeAddress: "서울특별시 강남구 테헤란로 142",
          },
          yieldFormula: {
            askingPrice: 7_800_000_000,
            totalDeposit: 500_000_000,
            annualRent: 330_000_000,
            capRateAsIs: 4.52,
            regionalLandPriceRates: {
              regionName: "서울 강남구",
              points: [
                { year: 2022, ratePct: 3.1 },
                { year: 2023, ratePct: 1.8 },
                { year: 2024, ratePct: 2.9 },
                { year: 2025, ratePct: 4.0 },
              ],
            },
          },
        },
      };

      const html = await renderPreparedDeckToVectorHtml(mockDeck, { embedFonts: false });
      expect(html).toContain(
        '<div class="cover-office-addr">소재지 서울특별시 강남구 테헤란로 142</div>'
      );
      expect(html).not.toContain("등록번호 11680-2024-00101  |  소재지");
      // 12px gap above max bar (baseLineY=174, maxBarH=116 => min barY=58 => text y=46.0)
      expect(html).toContain('y="46.0"');
      expect(html).toContain("padding: 9px 14px; font-size: 12.5px; line-height: 1.5;");
    });

    it("prevents 30-second autosave from re-emitting unconverted_memo_converted or inserting duplicate broker_memos rows", async () => {
      const userId = "e22984ff-c87e-4679-8c09-d44c7335c63c";
      const buildingId = "40fdfe04-1111-4000-8000-000000000001";
      const rows: Array<Record<string, any>> = [];

      const mockSupabase: any = {
        from: (table: string) => {
          expect(table).toBe("broker_memos");
          return {
            select: () => ({
              eq: (col1: string, val1: string) => ({
                maybeSingle: async () => ({
                  data: rows.find((r) => r[col1] === val1) ?? null,
                }),
                eq: (col2: string, val2: string) => ({
                  limit: () => ({
                    maybeSingle: async () => ({
                      data:
                        rows.find((r) => r[col1] === val1 && r[col2] === val2) ??
                        null,
                    }),
                  }),
                }),
              }),
            }),
            insert: (payload: Record<string, any>) => {
              const created = {
                id: `00000000-0000-4000-8000-00000000000${rows.length + 1}`,
                ...payload,
              };
              rows.push(created);
              return {
                select: () => ({
                  maybeSingle: async () => ({ data: { id: created.id } }),
                }),
              };
            },
            update: (updates: Record<string, any>) => ({
              eq: async (_col: string, idVal: string) => {
                const target = rows.find((r) => r.id === idVal);
                if (target) Object.assign(target, updates);
                return { error: null };
              },
            }),
          };
        },
      };

      // 1st save (initial conversion): newly inserted -> alreadyConvertedToTarget === false
      const first = await syncPairedMemoRowWithStatus(mockSupabase, {
        userId,
        buildingId,
        memoText: "교대역 코너 근생 135억",
      });
      expect(first.memoId).toBe("00000000-0000-4000-8000-000000000001");
      expect(first.alreadyConvertedToTarget).toBe(false);
      expect(rows).toHaveLength(1);

      // 2nd save (30s autosave WITH pairedMemoId): alreadyConvertedToTarget === true
      const second = await syncPairedMemoRowWithStatus(mockSupabase, {
        userId,
        buildingId,
        memoText: "교대역 코너 근생 135억 수정",
        pairedMemoId: first.memoId,
      });
      expect(second.memoId).toBe(first.memoId);
      expect(second.alreadyConvertedToTarget).toBe(true);
      expect(rows).toHaveLength(1);

      // 3rd save (30s autosave WITHOUT pairedMemoId): finds existing by converted_to -> no duplicate insert!
      const third = await syncPairedMemoRowWithStatus(mockSupabase, {
        userId,
        buildingId,
        memoText: "교대역 코너 근생 135억 재저장",
      });
      expect(third.memoId).toBe(first.memoId);
      expect(third.alreadyConvertedToTarget).toBe(true);
      expect(rows).toHaveLength(1);
    });
  });
});
