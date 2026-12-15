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
import { renderMagazineEmail } from "@/domain/magazine/email-template";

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
          "한국부동산원 3분기 조사에서 여의도 오피스 공실률은 서울 오피스 평균 5.38%를 밑돌았습니다. 관심 건물의 임차인별 계약 만기와 임대료 수준을 표로 받아 보시면 좋겠습니다.",
        sources: ["한국부동산원"],
      },
      {
        id: "iss-2",
        channel: "macro_finance",
        memoTone: "amber",
        title: "한국은행 금통위, 11월 기준금리 추가 인상",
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
    expect(m4Bad.some((v) => v.invariantId === "INV-15" && v.message.includes("62자"))).toBe(true);
    expect(m4Bad.some((v) => v.invariantId === "INV-15" && v.message.includes("통신사식"))).toBe(true);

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
});
