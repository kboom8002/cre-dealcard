/**
 * @file src/tests/qa/v9-editorial-invariant-suite.test.ts
 * @description CRE DealCard v9 Co-Architect 통합 검증 테스트:
 *  - Claude 스타일북(≤1,800자·시장 수치 0개) & 골든 뱅크 & 편성표(SlotPlan)
 *  - ChatGPT ClaimIR Zod 4 스키마 & 15대 대칭 불변식(v8 R5 전 결함 차단 + 정상 골든 통과)
 *  - Slot-Freeze 단일 슬롯 바이트 불변 동결 검증
 *  - Gemini 시각 예산·중복 직렬화 제거·블라인드 매물 제목·월간 이메일 조건부 푸터 검증
 */

import { describe, expect, it } from "vitest";
import { V9_POSITIVE_STYLEBOOK } from "@/ai/prompts/v9/stylebook";
import { V9_CRE_TAX_LEASE_FACTSHEET_SSOT } from "@/ai/prompts/v9/cre-tax-lease-factsheet";
import {
  assignActionEndingsV9,
  buildV9EditionSlotPlan,
} from "@/ai/prompts/v9/editorial-matrix";
import {
  pickV9GoldenExemplars,
  V9_GOLDEN_EDITIONS,
} from "@/ai/prompts/v9/golden-copy-bank";
import {
  ClaimBundleSchema,
  extractIssueClaimEnvelope,
} from "@/domain/magazine/claim-ir";
import {
  checkV9SymmetricInvariants,
  type V9EditionSnapshot,
} from "@/lib/qa/v9-symmetric-invariants";
import {
  applySingleFrozenSlotReplacement,
} from "@/domain/magazine/local-critic-loop";
import {
  formatReferenceLineLegend,
  normalizeDealQuadCellV9,
  sanitizeBlindDealTitleV9,
} from "@/domain/magazine/visual-budget-v9";
import { buildMonthlyDashboard, deriveDashboardRowsFromIssues } from "@/domain/magazine/monthly-dashboard";
import { renderMagazineEmail } from "@/domain/magazine/email-template";
import { humanizeBuyerCopy } from "@/domain/magazine/issue-clustering";
import { finalizeNewsletterDealCommentSSOT } from "@/domain/magazine/deal-bridge-composer";

function baseSnapshot(overrides: Partial<V9EditionSnapshot> = {}): V9EditionSnapshot {
  return {
    cadence: "weekly",
    audienceRole: "buyer",
    toneStance: "neutral",
    isXlarge: false,
    headline: "여의도 공실 1.19%, 변수는 오른 금리",
    briefingBody: [
      "• 한국부동산원 3분기 조사에서 여의도 오피스 공실률은 1.19%였습니다.",
      "• 한국은행은 11월 기준금리를 0.25%p 올려 연 3.25%로 정했습니다.",
      "• 국회예산정책처는 개정세법 전체로 5년간 세수가 11조 7,427억 원 늘 것으로 추계했습니다.",
    ].join("\n"),
    unitIssues: [
      {
        id: "iss-1",
        channel: "real_estate",
        memoTone: "sky",
        title: "여의도 오피스 3분기 임대동향, 공실은 낮은 편",
        brief:
          "한국부동산원 3분기 조사에서 여의도 오피스 공실률은 1.19%로 서울 오피스 평균 5.38%를 밑돌았습니다. 관심 건물의 임차인별 계약 만기와 임대료 수준을 표로 받아 보시면 좋겠습니다.",
        sources: ["한국부동산원"],
      },
      {
        id: "iss-2",
        channel: "macro_finance",
        memoTone: "amber",
        title: "11월 기준금리 연 3.25% 인상, 빌딩 인수 금융 부담",
        brief:
          "한국은행 기준금리는 7~11월 세 차례 누적 0.75%p 올라 연 3.25%가 됐습니다. 대출 비중과 고정·변동 금리 조건을 은행 두 곳 이상에서 견줘 보실 때입니다.",
        sources: ["한국은행"],
      },
    ],
    groundingContext:
      "여의도 오피스 공실률 1.19% / 서울 오피스 평균 5.38% / 한국은행 기준금리 연 3.25% (0.25%p, 세 차례 누적 0.75%p) / 연준 기준금리 연 4.00~4.25% / 망원역 1.25% / 홍대·합정 8.39% / 개정세법 11조 7,427억 원, 종부세 10.5조 원",
    ...overrides,
  };
}

describe("v9 Co-Architect Editorial OS + Claim-IR + Symmetric Invariants + Visual/Email", () => {
  it("Claude 스타일북은 1,800자 이내이며 시장 수치(%, %p)가 0개여야 한다", () => {
    expect(Array.from(V9_POSITIVE_STYLEBOOK).length).toBeLessThanOrEqual(1800);
    expect(V9_POSITIVE_STYLEBOOK).not.toMatch(/\d+(?:\.\d+)?%p?/);
    expect(V9_POSITIVE_STYLEBOOK).toContain("15.");
    expect(Array.from(V9_CRE_TAX_LEASE_FACTSHEET_SSOT).length).toBeLessThanOrEqual(1500);
  });

  it("골든 뱅크 조건 매칭 및 종결어미 배정이 호 안에서 중복 0건을 보장한다", () => {
    const picked = pickV9GoldenExemplars({
      cadence: "monthly",
      audienceRole: "owner",
      toneStance: "negative",
      isXlarge: true,
    }, 2);
    expect(picked[0].id).toBe("A6-monthly-owner-negative-xlarge-lowsample-nodeal");
    expect(V9_GOLDEN_EDITIONS.length).toBe(6);

    const endings = assignActionEndingsV9(5, "negative", 3);
    expect(new Set(endings.map((e) => e.id)).size).toBe(5);

    const plan = buildV9EditionSlotPlan({
      cadence: "weekly",
      audienceRole: "buyer",
      toneStance: "neutral",
      issues: [
        { id: "1", channel: "real_estate", title: "여의도 공실률" },
        { id: "2", channel: "macro_finance", title: "한국은행 기준금리" },
        { id: "3", channel: "tax_policy", title: "개정세법 세수" },
        { id: "4", channel: "commercial_trend", title: "잠실 상가 공실률" },
      ],
    });
    expect(new Set(plan.issues.map((p) => p.ending.id)).size).toBe(4);
    expect(plan.issues[0].angle).not.toBe(plan.issues[3].angle);
  });

  it("ChatGPT Claim-IR 스키마가 서울시 21차 복수사업(3곳 합계 1,572억)·NABO·OECD·BOK를 엄격 검증한다", () => {
    const seoulEnv = extractIssueClaimEnvelope(
      {
        id: "m3-1",
        title: "서울시 도시·건축공동위원회 6건 수정가결…풍납동 33층·현금 공공기여 1,572억",
        summary: "신사역 120m 빌딩, 풍납동 33층 아파트, 현금 공공기여 약 1,572억 원",
        source: "서울시",
        channel: "real_estate",
        licenseKind: "gov_notice_fact",
      },
      "m3-1",
      0,
    );
    expect(seoulEnv.claims.length).toBeGreaterThanOrEqual(3);
    const parsed = ClaimBundleSchema.parse({ version: 9, claims: seoulEnv.claims });
    const cashClaim = parsed.claims.find((c) => c.claimId.endsWith("CASH_SUBSET"));
    expect(cashClaim?.scope.isAggregateSum).toBe(true);
    if (cashClaim?.scope.isAggregateSum) {
      expect(cashClaim.scope.members).toEqual(["SINSA_A", "SINSA_B", "GANGNAMGU_OFFICE_STATION"]);
      expect(cashClaim.scope.members).not.toContain("PUNGNAP_PLAN");
    }
  });

  it("15대 대칭 불변식이 v8 R5의 모든 Tier-A/B 결함을 S0/S1/S2로 정밀 적발한다", () => {
    const cleanViolations = checkV9SymmetricInvariants(baseSnapshot());
    expect(cleanViolations.filter((v) => v.severity === "S0" || v.severity === "S1")).toHaveLength(0);

    // 1) 금리 수준 vs 변동폭 혼동 ('인상분(연 3.25%)') -> INV-04 S0
    const rateConfused = checkV9SymmetricInvariants(
      baseSnapshot({
        briefingBody:
          "• 10월 기업대출금리는 연 4.55%이며 11월 기준금리 인상분(연 3.25%) 반영 전입니다.",
      }),
    );
    expect(rateConfused.some((v) => v.invariantId === "INV-04" && v.severity === "S0")).toBe(true);

    // 2) 풍납동 1,572억 귀속 왜곡 + 서울시 직접 시공 + 문정동 관리비 비약 -> INV-02, INV-03, INV-14 S0
    const m3Broken = checkV9SymmetricInvariants(
      baseSnapshot({
        unitIssues: [
          {
            id: "m3-iss0",
            channel: "real_estate",
            memoTone: "sky",
            title: "풍납동 지구단위계획, 공공기여 1,572억 원 확보",
            brief:
              "서울시는 풍납동에 33층 아파트를 짓고 현금 공공기여 약 1,572억 원을 확보할 계획입니다. 문정동 임대형 빌딩은 임대차 계약 만기와 관리비 부담을 비교해 볼 수 있습니다.",
            sources: ["서울시"],
          },
        ],
      }),
    );
    expect(m3Broken.some((v) => v.invariantId === "INV-02" && v.severity === "S0")).toBe(true);
    expect(m3Broken.some((v) => v.invariantId === "INV-03" && v.severity === "S0")).toBe(true);
    expect(m3Broken.some((v) => v.invariantId === "INV-14" && v.severity === "S0")).toBe(true);

    // 3) 주술 비호응 ('한국은행은 ... 따져야 합니다') -> INV-03 S1
    const subjMismatch = checkV9SymmetricInvariants(
      baseSnapshot({
        briefingBody: "• 한국은행은 11월 기준금리를 연 3.25%로 올려 인수 대출 이자 부담을 따져야 합니다.",
      }),
    );
    expect(subjMismatch.some((v) => v.invariantId === "INV-03" && v.severity === "S1")).toBe(true);

    // 4) 상업용 빌딩 종부세 '건물/매물의 공시가격' -> INV-09 S0 + buyer '보유 건물' -> INV-10 S1
    const creTaxErr = checkV9SymmetricInvariants(
      baseSnapshot({
        audienceRole: "buyer",
        unitIssues: [
          {
            id: "tax-1",
            channel: "tax_policy",
            memoTone: "peach",
            title: "개정세법 5년 세수 추계 발표",
            brief:
              "11조7,427억 원 순증, 종부세 약 10.5조 원 증가 추계입니다. 보유 건물의 공시가격을 확인해 종부세 부담을 미리 가늠하시기 바랍니다.",
            sources: ["국회예산정책처"],
          },
        ],
      }),
    );
    expect(creTaxErr.some((v) => v.invariantId === "INV-03" && v.severity === "S1")).toBe(true);
    expect(creTaxErr.some((v) => v.invariantId === "INV-09" && v.severity === "S0")).toBe(true);
    expect(creTaxErr.some((v) => v.invariantId === "INV-10" && v.severity === "S1")).toBe(true);

    // 5) negative 호 양호 수치 단독 표지 -> INV-10 S1
    const negCover = checkV9SymmetricInvariants(
      baseSnapshot({
        toneStance: "negative",
        audienceRole: "owner",
        headline: "성수 중대형 상가 공실률 4.37%",
      }),
    );
    expect(negCover.some((v) => v.slotId === "headline" && v.invariantId === "INV-10")).toBe(true);

    // 6) 21px 괄호 복합어 ('기업대출금리(잠정)는') -> INV-15 S2
    const xlargeToken = checkV9SymmetricInvariants(
      baseSnapshot({
        isXlarge: true,
        briefingBody: "• 한국은행 10월 신규 기업대출금리(잠정)는 연 4.55%였습니다.",
      }),
    );
    expect(xlargeToken.some((v) => v.invariantId === "INV-15" && v.exactQuote.includes("기업대출금리"))).toBe(true);
  });

  it("Slot-Freeze 단일 슬롯 교체는 타겟 외 모든 슬롯을 바이트 수준으로 보존한다", () => {
    const initial = {
      headline: "원래 표지 제목",
      briefingBody: "• 첫째 불릿.\n• 한국은행은 올려 따져야 합니다.\n• 셋째 불릿.",
      unitIssues: [
        {
          id: "u1",
          channel: "real_estate" as const,
          memoTone: "sky" as const,
          title: "이슈 1 제목",
          brief: "사실 문장입니다. 자문 문장입니다.",
          sources: ["한국부동산원"],
        },
      ],
    };
    const patched = applySingleFrozenSlotReplacement(
      initial,
      "briefing[1]",
      "한국은행은 11월 기준금리를 0.25%p 올려 연 3.25%로 정했습니다.",
    );
    expect(patched.headline).toBe(initial.headline);
    expect(patched.unitIssues[0]).toEqual(initial.unitIssues[0]);
    expect(patched.briefingBody).toContain("• 첫째 불릿.");
    expect(patched.briefingBody).toContain("• 한국은행은 11월 기준금리를 0.25%p 올려 연 3.25%로 정했습니다.");
    expect(patched.briefingBody).toContain("• 셋째 불릿.");
  });

  it("Gemini 시각·이메일 가드: 기준선 중복 제거 · 블라인드 매물 제목 · 월간 이메일 '월 1회' 푸터 비노출", () => {
    expect(
      formatReferenceLineLegend("동월 한은 기준금리 계단선 (연 2.50→3.00%):연 2.50→3.00%", "연 2.50→3.00%"),
    ).toBe("동월 한은 기준금리 계단선 (연 2.50→3.00%)");
    expect(formatReferenceLineLegend("동월 기준금리", "연 2.50→3.00%")).toBe("동월 기준금리 연 2.50→3.00%");

    expect(sanitizeBlindDealTitleV9("문정동 1층 대형 브랜드 입점 빌딩", { regionBand: "송파 문정동", usageOrScale: "임대형 빌딩" }))
      .not.toMatch(/대형\s*브랜드/);
    expect(normalizeDealQuadCellV9("usage", "근생·임대 빌딩", true)).toBe("근생·임대");

    const commonEmailInput = {
      isAd: true as const,
      brokerName: "강남빌딩파트너스",
      brokerContact: "02-555-1234",
      unsubscribeUrl: "https://www.credeal.net/api/magazine/unsubscribe?token=test",
      fontScale: "xlarge" as const,
      edition: {
        title: "판교 4.10%, 분당역세권은 10.91%",
        headline: "• 분당·판교 오피스 공실률은 4.10%였습니다.",
        date: "2026-12-15",
        url: "https://www.credeal.net/magazine/demo/2026-12-15",
        deals: [
          {
            title: "문정동 대로변 대형 브랜드 근생 빌딩",
            address: "서울 송파구 문정동 123-4",
            price: "100억대",
          },
        ],
      },
    };

    const monthlyMail = renderMagazineEmail({
      ...commonEmailInput,
      edition: { ...commonEmailInput.edition, cadence: "monthly" },
    });
    expect(monthlyMail.html).not.toContain("월 1회 핵심 요약만 받기");
    expect(monthlyMail.html).not.toContain("메일이 잦으신가요");
    expect(monthlyMail.text).not.toContain("월 1회 핵심 요약만 받기");
    expect(monthlyMail.html).not.toContain("대형 브랜드");
    expect(monthlyMail.html).toContain('data-testid="email-footer"');
    expect(monthlyMail.html).toContain('data-testid="email-cover-title"');

    const weeklyMail = renderMagazineEmail({
      ...commonEmailInput,
      edition: { ...commonEmailInput.edition, cadence: "weekly" },
    });
    expect(weeklyMail.html).toContain("월 1회 핵심 요약만 받기");
    expect(weeklyMail.text).toContain("월 1회 핵심 요약만 받기");
  });

  it("v9 마이크로 가드가 비서울 환산보증금 오적용·종부세 소유자별 누락·붙여쓰기·분당역 축약·표지 공실 단절을 차단한다", () => {
    const m4Bad = checkV9SymmetricInvariants(
      baseSnapshot({
        cadence: "monthly",
        audienceRole: "owner",
        toneStance: "negative",
        isXlarge: true,
        preferredRegions: ["분당·판교"],
        headline: "분당권 공실4.10%, 분당역10.91%",
        briefingBody: "• 분당 통건물은 10월 1건으로 표본이 부족합니다.\n• 10월 대출금리는 연 4.55%입니다.\n• OECD 보유세 비중은 3.5%입니다.",
        groundingContext: "2026-10 마감 / 분당·판교 오피스 공실률 4.10%, 분당역세권 오피스 공실률 10.91%, 10월 대출금리 연 4.55%, OECD 보유세 3.5%, 개정세법 11조 7,427억 원, 종부세 10.5조 원",
        unitIssues: [
          {
            id: "i1",
            channel: "real_estate",
            memoTone: "sky",
            title: "한국부동산원, 분당역세권 오피스 공실 조사",
            brief:
              "한국부동산원 조사에서 2026년 3분기 분당역세권 오피스 공실률은 10.91%였습니다. 서울 환산보증금 9억 원 기준을 확인해 두셔야 합니다.",
            sources: ["한국부동산원"],
          },
          {
            id: "i2",
            channel: "tax_wealth",
            memoTone: "peach",
            title: "국회예산정책처, 개정세법 세수 추계",
            brief:
              "국회예산정책처는 2027년부터 5년간 개정세법 전체 세수 11조 7,427억 원, 종부세 약 10.5조 원 증가를 추계했습니다. 전국 별도합산 공시가격 합계의 80억 원 초과 여부를 확인하실 때입니다.",
            sources: ["매일경제"],
          },
        ],
      }),
    );

    expect(m4Bad.some((v) => v.invariantId === "INV-09" && v.exactQuote.includes("서울 환산보증금 9억"))).toBe(true);
    expect(m4Bad.some((v) => v.invariantId === "INV-09" && v.message.includes("소유자별"))).toBe(true);
    expect(m4Bad.some((v) => v.invariantId === "INV-15" && v.exactQuote === "실4.10%")).toBe(true);
    expect(m4Bad.some((v) => v.invariantId === "INV-15" && v.exactQuote === "분당역")).toBe(true);
    expect(m4Bad.some((v) => v.invariantId === "INV-15" && v.message.includes("공실 설명이 0건"))).toBe(true);
    expect(m4Bad.some((v) => v.invariantId === "INV-15" && v.message.includes("66자"))).toBe(true);
    expect(m4Bad.some((v) => v.invariantId === "INV-15" && v.message.includes("통신사식"))).toBe(true);

    // v9 R2 추가 가드: CBRE 강남대로 주어 누락·10월 조사 오기 / '건물 뺀' 비주거 한정 누락 / buyer '재계약' / 분당·판교 0.60% 누락
    const m2m4Extra = checkV9SymmetricInvariants(
      baseSnapshot({
        cadence: "monthly",
        audienceRole: "buyer",
        isXlarge: true,
        headline: "분당·판교 4.10%, 분당역세권 10.91%",
        briefingBody:
          "• 분당·판교 통건물 10월 거래는 1건입니다.\n• 10월 기업대출금리는 연 4.55%입니다.\n• 3분기 서울 평균 5.38%와 서울 평균 9.90%입니다.",
        groundingContext:
          "분당·판교 오피스 4.10% 분당역세권 10.91% 분당·판교 중대형 상가 0.60% 서울 평균 5.38% 9.90% CBRE 코리아 지난해 10월부터 올해 9월 1년간 강남대로 상권 매출 60%",
        unitIssues: [
          {
            id: "cbre-1",
            channel: "real_estate",
            memoTone: "sky",
            title: "서울 주요 상권 매출 동향",
            brief: "CBRE 코리아는 10월 조사에서 의료·미용 매출 비중이 60%라고 밝혔습니다. 재계약 전에 건물 뺀 전국 별도합산 80억 원을 확인하실 때입니다.",
            sources: ["매일경제"],
          },
          {
            id: "bd-1",
            channel: "commercial_trend",
            memoTone: "mint",
            title: "분당·판교 중대형 상가의 낮은 공실",
            brief: "한국부동산원 3분기 서울 중대형 상가 평균 공실률은 9.90%입니다. 관심 건물의 1층 유동은 현장에서 확인하는 일이 먼저입니다.",
            sources: ["한국부동산원"],
          },
        ],
      }),
    );
    expect(m2m4Extra.some((v) => v.invariantId === "INV-16" && v.slotId === "headline" && v.severity === "S0")).toBe(true);
    expect(m2m4Extra.some((v) => v.invariantId === "INV-07" && v.severity === "S0")).toBe(true);
    expect(m2m4Extra.some((v) => v.invariantId === "INV-04" && v.message.includes("강남대로 상권"))).toBe(true);
    expect(m2m4Extra.some((v) => v.invariantId === "INV-04" && v.exactQuote.includes("10월 조사"))).toBe(true);
    expect(m2m4Extra.some((v) => v.invariantId === "INV-09" && v.exactQuote === "건물 뺀")).toBe(true);
    expect(m2m4Extra.some((v) => v.invariantId === "INV-10" && v.exactQuote === "재계약")).toBe(true);
    expect(m2m4Extra.some((v) => v.invariantId === "INV-16" && v.slotId === "issues[1].factLine")).toBe(true);
    expect(m2m4Extra.some((v) => v.invariantId === "INV-15" && v.exactQuote === "1층 유동은")).toBe(true);

    // 미근거 수치 창작('4.25%') + 마감월 '10월 잠정' + NABO 10.5조 누락 + 브리핑 중복 차단
    const hallucinated = checkV9SymmetricInvariants(
      baseSnapshot({
        headline: "성수 공실 4.25%, 강남권 5.61%",
        briefingBody:
          "• 성동구 통건물 10월 잠정 1건으로 표본이 부족합니다.\n• 한국은행은 11월 26일 기준금리를 0.25%p 인상했습니다.\n• 한국은행은 11월 26일 기준금리를 연 3.25%로 결정했습니다.",
        groundingContext: "2026-10 마감 / 압구정 4.87% / 청담 26.40% / 개정세법 11조 7,427억 원, 종부세 10.5조 원",
        unitIssues: [
          {
            id: "nabo-1",
            channel: "tax_wealth",
            memoTone: "peach",
            title: "개정세법 세수 순증 전망",
            brief:
              "국회예산정책처는 2027~2031년 개정세법 전체 세수가 11조 7,427억 원 순증할 것으로 추계했습니다. 부속토지 소유자별 전국 별도합산 80억 원 초과 여부를 확인하실 때입니다.",
            sources: ["매일경제"],
          },
        ],
      }),
    );
    expect(hallucinated.some((v) => v.invariantId === "INV-01" && v.exactQuote === "4.25%")).toBe(true);
    expect(hallucinated.some((v) => v.invariantId === "INV-08" && v.severity === "S0")).toBe(true);
    expect(hallucinated.some((v) => v.invariantId === "INV-06" && v.severity === "S0")).toBe(true);
    expect(hallucinated.some((v) => v.slotId === "briefing[2]" && v.invariantId === "INV-15")).toBe(true);
  });

  it("v9 R2 구조 가드가 표지↔본문 단절(INV-16)·세목 점프·월간 이번주·연속인상·비주거 한정 누락·조건부가결 누락·비잠정 잠정을 S0 차단한다", () => {
    const r2Bad = checkV9SymmetricInvariants(
      baseSnapshot({
        cadence: "monthly",
        audienceRole: "buyer",
        toneStance: "neutral",
        headline: "영등포·당산 오피스 공실 4.74%·금리변수",
        briefingBody: [
          "• 10월 거래는 6건으로 줄었고 표본별 편차는 확인할 수 없습니다.",
          "• 한은 10월 대출금리는 동월 기준금리보다 높고, 11월 인상 전입니다.",
          "• 한국부동산원의 2026년 3분기 공실 통계는 조사 권역을 구분합니다.",
        ].join("\n"),
        groundingContext:
          "영등포·당산 오피스 4.74% / 여의도 오피스 1.19% / 서울 오피스 5.38% / 한국은행 7월 8월 11월 세 차례 기준금리 인상 연 3.25% / 성수동2가 11층 IT 업무시설 용적률 560% 조건부 가결 / 부동산플래닛 10월 서울 오피스빌딩 거래액 8,815억 원 / OECD 상속·증여세 2.4%",
        unitIssues: [
          {
            id: "i1",
            channel: "real_estate",
            memoTone: "sky",
            title: "빌딩 인수 금융, 기준금리 연속 인상 부담",
            brief:
              "부동산플래닛의 10월 서울 오피스빌딩 잠정 거래액은 8,815억 원입니다. 관심 건물의 계약 조건을 이번 주에 확인해 두셔야 합니다.",
            sources: ["매일경제"],
          },
          {
            id: "i2",
            channel: "tax_wealth",
            memoTone: "peach",
            title: "한국 상속·증여세 비중, OECD 38개국 1위",
            brief:
              "OECD에 따르면 2024년 한국의 총조세 대비 상속·증여세 비중은 2.4%입니다. 건물은 종부세 제외입니다. 관심 건물 부속토지의 소유자별 전국 별도합산 80억 원 초과 여부를 확인하실 때입니다.",
            sources: ["문화일보"],
          },
          {
            id: "i3",
            channel: "real_estate",
            memoTone: "sky",
            title: "서울시 성수동 11층 IT 업무시설 계획",
            brief:
              "서울시는 2026년 12월 4일 성수동에 용적률 560%를 적용한 11층 IT 업무시설 계획을 밝혔습니다. 승계일을 확인하는 일이 먼저입니다.",
            sources: ["파이낸셜뉴스"],
          },
        ],
      }),
    );

    expect(r2Bad.some((v) => v.invariantId === "INV-16" && v.severity === "S0")).toBe(true);
    expect(r2Bad.some((v) => v.invariantId === "INV-04" && v.exactQuote === "연속 인상")).toBe(true);
    expect(r2Bad.some((v) => v.invariantId === "INV-08" && v.message.includes("부동산플래닛"))).toBe(true);
    expect(r2Bad.some((v) => v.invariantId === "INV-09" && v.exactQuote === "건물은 종부세 제외")).toBe(true);
    expect(r2Bad.some((v) => v.invariantId === "INV-09" && v.message.includes("상속·증여세"))).toBe(true);
    expect(r2Bad.some((v) => v.invariantId === "INV-09" && v.exactQuote === "승계일")).toBe(true);
    expect(r2Bad.some((v) => v.invariantId === "INV-02" && v.message.includes("조건부 가결"))).toBe(true);
    expect(r2Bad.some((v) => v.invariantId === "INV-10" && v.exactQuote === "이번 주")).toBe(true);
    expect(r2Bad.some((v) => v.slotId === "briefing[0]" && v.invariantId === "INV-10")).toBe(true);
    expect(r2Bad.some((v) => v.slotId === "briefing[1]" && v.invariantId === "INV-10")).toBe(true);
  });

  it("v9 R3 자가오염 제거 가드가 6월 1일 전·압구정공실·미근거 OECD 2024년·0.60%+무상임대·공동주택 표지·선별 기준은 업종을 S0 차단한다", () => {
    const r3Bad = checkV9SymmetricInvariants(
      baseSnapshot({
        cadence: "monthly",
        audienceRole: "owner",
        toneStance: "positive",
        headline: "공동주택 거래 늘며 선별 기준은 업종",
        briefingBody: [
          "• 10월 거래 중앙값 4,901만 원은 10월 인상 전 기준보다 낮습니다.",
          "• 전월보다 약 12배였습니다.",
          "• 대출 견적 비교 시 만기 석 달 전 만기일과 가산금리를 비교해 보세요.",
        ].join("\n"),
        groundingContext:
          "테헤란로 3.90% / 논현·도산 9.28% / OECD 38개국 중 총조세 대비 상속·증여세 비중 2.4% / 개정세법 11조 7,427억 원, 종부세 10.5조 원 실거주 중심 세제개편 / 압구정 중대형 상가 공실 4.87% / 청담 26.40% / 성남 중대형 상가 공실 0.60%",
        unitIssues: [
          {
            id: "r3-tax",
            channel: "tax_wealth",
            memoTone: "peach",
            title: "상업용 빌딩 보유세 10.5조 원 부담",
            brief:
              "국회예산정책처는 2027~2031년 개정세법 전체 세수가 11조 7,427억 원 순증하고 종부세가 10.5조 원 늘 것으로 추계했습니다. 비주거 건물 제외, 6월 1일 전 소유자별 전국 별도합산 80억 원 초과 여부를 세무사와 확인하실 때입니다.",
            sources: ["매일경제"],
          },
          {
            id: "r3-oecd",
            channel: "tax_wealth",
            memoTone: "peach",
            title: "송파·강동 건물주, OECD 상속·증여세 비중 1위",
            brief:
              "OECD에 따르면 2024년 한국의 총조세 대비 상속·증여세 비중은 2.4%로 38개국 중 1위입니다. 증여·상속 비중과 상증세법 평가기간 시가를 미리 점검해 보세요.",
            sources: ["문화일보"],
          },
          {
            id: "r3-low",
            channel: "commercial_trend",
            memoTone: "mint",
            title: "압구정공실 4.87%·성남 중대형 0.60%",
            brief:
              "한국부동산원 3분기 성남 중대형 상가 공실률은 0.60%입니다. 공실 부담이 커진 만큼 무상임대 재설계를 검토해 보세요.",
            sources: ["한국부동산원"],
          },
        ],
      }),
    );

    expect(r3Bad.some((v) => v.slotId === "headline" && v.message.includes("공동주택"))).toBe(true);
    expect(r3Bad.some((v) => v.slotId === "headline" && v.message.includes("업종"))).toBe(true);
    expect(r3Bad.some((v) => v.slotId === "briefing[0]" && v.message.includes("평당"))).toBe(true);
    expect(r3Bad.some((v) => v.slotId === "briefing[0]" && v.exactQuote.includes("인상 전 기준보다"))).toBe(true);
    expect(r3Bad.some((v) => v.slotId === "briefing[1]" && v.message.includes("12배"))).toBe(true);
    expect(r3Bad.some((v) => v.slotId === "briefing[2]" && v.message.includes("비교"))).toBe(true);
    expect(r3Bad.some((v) => v.exactQuote.includes("6월 1일 전") && v.severity === "S0")).toBe(true);
    expect(r3Bad.some((v) => v.exactQuote.includes("비주거 건물 제외") && v.severity === "S0")).toBe(true);
    expect(r3Bad.some((v) => v.exactQuote.includes("상업용 빌딩 보유세") && v.severity === "S0")).toBe(true);
    expect(r3Bad.some((v) => v.exactQuote === "2024년" && v.severity === "S0")).toBe(true);
    expect(r3Bad.some((v) => /증여·상속 비중|상증세법 평가기간 시가/.test(v.exactQuote) && v.severity === "S0")).toBe(true);
    expect(r3Bad.some((v) => v.exactQuote === "압구정공실" && v.severity === "S0")).toBe(true);
    expect(r3Bad.some((v) => v.message.includes("0.60%") && v.severity === "S0")).toBe(true);
    expect(r3Bad.some((v) => v.exactQuote.includes("송파·강동") && v.severity === "S1")).toBe(true);
  });

  it("v9 R4 졸업 가드가 OECD 발표일 오기·표지 수치 이슈 미등장·11조7,427억 순증 누락·1.55%p 시점 누락·담보 비중·대표님 비호응·C2 국고채 분류를 차단한다", () => {
    const r4Bad = checkV9SymmetricInvariants(
      baseSnapshot({
        cadence: "monthly",
        audienceRole: "owner",
        toneStance: "negative",
        isXlarge: true,
        preferredRegions: ["분당·판교"],
        headline: "분당 공실 4.10%, 역세권 10.91%",
        briefingBody: [
          "• 성수·성동 통건물 10월 거래는 5억원 이상 중 해제·지분을 빼 1건으로 표본이 적습니다.",
          "• 10월 신규 기업대출금리(잠정)는 연 4.55%로 기준금리보다 1.55%p 높았습니다.",
          "• 한국부동산원에 따르면 2026년 3분기 서울 오피스 공실률은 5.38%입니다.",
        ].join("\n"),
        groundingContext:
          "분당·판교 오피스 4.10% / 분당역세권 오피스 10.91% / 분당·판교 중대형 상가 0.60% / 서울 오피스 5.38% / OECD 2.4% / 개정세법 11조 7,427억 원, 종부세 10.5조 원",
        unitIssues: [
          {
            id: "r4-1",
            channel: "tax_wealth",
            memoTone: "peach",
            title: "상속·증여세 비중, 총조세 대비 1위",
            brief:
              "OECD가 12월 14일 발표한 통계에서 한국의 총조세 대비 상속·증여세 비중은 2.4%로 38개국 중 1위였습니다. 대표님께서는 계약 전 세무사와 확인하는 일이 먼저입니다.",
            sources: ["문화일보"],
          },
          {
            id: "r4-2",
            channel: "economy_finance",
            memoTone: "amber",
            title: "기준금리 0.25%p 인상과 대환 부담",
            brief:
              "한국은행은 11월 26일 기준금리를 0.25%p 인상해 연 3.25%로 올렸습니다. 담보 비중·고정·변동 금리와 임박 시 차환 조건을 받아 보셔야 합니다.",
            sources: ["경제·업계 보도"],
          },
          {
            id: "r4-3",
            channel: "tax_wealth",
            memoTone: "peach",
            title: "개정세법 세수와 종부세 증가 추계",
            brief:
              "국회예산정책처는 개정세법 전체 5년 세수 11조 7,427억 원, 종부세 약 10.5조 원 증가로 봤습니다. 부속 토지의 세 부담 영향을 세무사와 확인해 두셔야 합니다.",
            sources: ["매일경제"],
          },
        ],
      }),
    );

    expect(r4Bad.some((v) => v.invariantId === "INV-01" && v.severity === "S0" && v.exactQuote.includes("12월 14일 발표"))).toBe(true);
    expect(r4Bad.some((v) => v.invariantId === "INV-16" && v.severity === "S0" && v.message.includes("이슈 카드"))).toBe(true);
    expect(r4Bad.some((v) => v.invariantId === "INV-16" && v.severity === "S0" && v.message.includes("분당역세권"))).toBe(true);
    expect(r4Bad.some((v) => v.invariantId === "INV-04" && v.severity === "S0" && v.message.includes("1.55%p"))).toBe(true);
    expect(r4Bad.some((v) => v.invariantId === "INV-06" && v.severity === "S0" && v.message.includes("순증"))).toBe(true);
    expect(r4Bad.some((v) => v.invariantId === "INV-03" && v.severity === "S0" && v.message.includes("대표님께서는"))).toBe(true);
    expect(r4Bad.some((v) => v.invariantId === "INV-15" && v.exactQuote === "담보 비중")).toBe(true);
    expect(r4Bad.some((v) => v.invariantId === "INV-15" && v.message.includes("집계 조건"))).toBe(true);
    expect(r4Bad.some((v) => v.invariantId === "INV-10" && v.slotId === "briefing[2]")).toBe(true);
    expect(r4Bad.some((v) => v.exactQuote === "차환" && v.severity === "S2")).toBe(true);

    // M2 금리·여신(국고채 3년물) 행이 C2로 분류되는지 확인
    const m2Rows = deriveDashboardRowsFromIssues({
      issues: [
        { title: "성수 4.37%와 청담 26.40% 공실 격차", brief: "성수 4.37%, 청담 26.40%", primaryCategory: undefined },
        { title: "11월 국고채 3년물 금리 연 3.68% 기록", brief: "한국은행 ECOS 11월 국고채 3년물은 연 3.68%입니다." },
      ],
    });
    expect(m2Rows.C2).toBeDefined();
    expect(m2Rows.C2?.summaryText).toContain("국고채");
    const m2Dash = buildMonthlyDashboard({ flowSummary: "테스트", rowsByCategory: m2Rows });
    expect(m2Dash.checklistRows.some((r) => r.categoryCode === "C2" && r.status !== "소식 없음")).toBe(true);
  });

  it("R4 자가유입 결함 회귀 방어: LTV 조사·동어반복, W2 표지↔본문 비교축, M2 호가 매물 표기 및 세수 비문", () => {
    // 1) humanizeBuyerCopy: LTV와 → 대출 한도 비율과, 대출 한도(LTV) → 대출 가능 금액과 대출 한도 비율
    const ltvParticleFixed = humanizeBuyerCopy("은행별 대출 견적별 LTV와 고정·변동 금리를 비교하세요.");
    expect(ltvParticleFixed).toContain("대출 한도 비율과");
    expect(ltvParticleFixed).not.toContain("대출 한도 비율와");

    const ltvConflationFixed = humanizeBuyerCopy("두 은행 견적으로 대출 한도(LTV), 고정·변동 금리를 확인하세요.");
    expect(ltvConflationFixed).toContain("대출 가능 금액과 대출 한도 비율");
    expect(ltvConflationFixed).not.toContain("대출 한도(대출 한도 비율)");

    // 2) finalizeNewsletterDealCommentSSOT: M2 신축부지 매물 '매각 사례' 오표기 차단
    const m2OwnerDealComment = finalizeNewsletterDealCommentSSOT("서울숲권 코너 신축부지입니다.", {
      region: "서울숲권",
      isDevSite: true,
      audienceRole: "owner",
      sourceContext: "준공업지역 용적률 400% 명도 협의 완료 매가 168억",
    });
    expect(m2OwnerDealComment).toContain("매물로 나와 있습니다(호가 기준)");
    expect(m2OwnerDealComment).not.toContain("매각 사례");

    // 3) checkV9SymmetricInvariants: LTV 혼동·비율와·W2 비교축 이탈·M2 세수 비문 모두 S0 적발
    const r4Regressions = checkV9SymmetricInvariants(
      baseSnapshot({
        cadence: "weekly",
        headline: "성수(뚝섬) 대비 홍대·합정 공실 8.39%",
        briefingBody: [
          "• 한국부동산원 조사에서 망원역 공실률 1.25%와 홍대·합정 8.39%가 대비됐습니다.",
          "• 한국은행은 11월 기준금리를 0.25%p 올려 연 3.25%로 정했습니다.",
          "• 국회예산정책처는 개정세법 전체 세수를 추계했습니다.",
        ].join("\n"),
        unitIssues: [
          {
            id: "reg-1",
            channel: "commercial_trend",
            memoTone: "mint",
            title: "망원역 1.25% 대비 홍대·합정 8.39% 공실 격차",
            brief:
              "망원역 중대형 상가 공실률은 1.25%로 홍대·합정(8.39%)보다 낮았습니다. 입지별 공실 추이를 확인하실 때입니다.",
            sources: ["한국부동산원"],
          },
          {
            id: "reg-2",
            channel: "economy_finance",
            memoTone: "amber",
            title: "기준금리 연 3.25%, 대출 조건 비교",
            brief:
              "한국은행은 11월 기준금리를 0.25%p 올려 연 3.25%로 정했습니다. 대출 한도(LTV), 대출 한도 비율와 금리를 비교해 보시기 바랍니다.",
            sources: ["한국은행"],
          },
          {
            id: "reg-3",
            channel: "tax_policy",
            memoTone: "peach",
            title: "개정세법, 5년간 종부세 10.5조 원 증가 추계",
            brief:
              "국회예산정책처는 개정세법 전체 5년간 세수 11조 7,427억 원 순증, 종부세 약 10.5조 원 증가를 추계했습니다. 부속 토지 세 부담을 확인해 보십시오.",
            sources: ["매일경제"],
          },
        ],
      }),
    );

    expect(r4Regressions.some((v) => v.invariantId === "INV-16" && v.severity === "S0" && v.message.includes("성수(뚝섬)"))).toBe(true);
    expect(r4Regressions.some((v) => v.invariantId === "INV-15" && v.severity === "S0" && v.exactQuote === "대출 한도(LTV)")).toBe(true);
    expect(r4Regressions.some((v) => v.invariantId === "INV-15" && v.severity === "S0" && v.exactQuote === "대출 한도 비율와")).toBe(true);
    expect(r4Regressions.some((v) => v.invariantId === "INV-03" && v.severity === "S0" && v.message.includes("주격 조사가 빠지고"))).toBe(true);
  });
});
