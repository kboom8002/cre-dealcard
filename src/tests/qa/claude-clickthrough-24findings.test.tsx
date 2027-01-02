/**
 * @vitest-environment jsdom
 *
 * Regression suite for Claude Live Click-Through Audit (24 Findings: F-01 ~ F-24)
 */

import fs from "node:fs";
import path from "node:path";
import React from "react";
import { describe, expect, it } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";

import {
  DEFAULT_IM_DISCLOSURE_POLICY,
  STRICT_BLIND_IM_DISCLOSURE_POLICY,
  extractImDisclosurePolicyFromBody,
  formatImDisclosureScopeLabel,
  resolveImDisclosurePolicy,
} from "@/domain/building/mobile-im/disclosure-policy";
import { deepScrubBlindImPayloadForPublic } from "@/lib/im-lite/deep-blind-ssr-scrubber";
import {
  cleanBlindPoints,
  findExactAskingPriceLeakages,
} from "@/lib/deal-card/blind-guard";
import { bandPublicSpecClauseForBlindCard } from "@/lib/deal-card/memo-pairing";
import { evaluateDealCardConfidence } from "@/domain/editorial/grounding-confidence";
import { getFieldStrengthTagsForPosture } from "@/lib/deal-card/field-strength-tags";
import { parseFloorLeasesFromMemo } from "@/lib/rent-roll/memo-rent-roll-parser";
import { detectStaleHighlightNumbers } from "@/app/(broker)/broker/w/im/_lib/im-math-and-copy-helpers";
import { KakaoBubblePreview } from "@/components/broker/deal-card/KakaoBubblePreview";
import { SubscribeCard } from "@/components/magazine/SubscribeCard";
import { PoweredByBadge } from "@/components/ui/PoweredByBadge";

function readRepoFile(relPath: string): string {
  return fs.readFileSync(path.join(process.cwd(), relPath), "utf8");
}

describe("Claude Live Click-Through Audit — 24 Findings Regression Gate (F-01 ~ F-24)", () => {
  it("F-01 & Constitution §1: hides seller contact by default and preserves strict blind policy on read", () => {
    expect(DEFAULT_IM_DISCLOSURE_POLICY.hideAddressDetail).toBe(false);
    expect(DEFAULT_IM_DISCLOSURE_POLICY.hideBuildingName).toBe(false);
    expect(DEFAULT_IM_DISCLOSURE_POLICY.hideTenantNames).toBe(false);
    expect(DEFAULT_IM_DISCLOSURE_POLICY.hideOwnerContact).toBe(true);

    expect(STRICT_BLIND_IM_DISCLOSURE_POLICY.hideAddressDetail).toBe(true);
    expect(STRICT_BLIND_IM_DISCLOSURE_POLICY.hideBuildingName).toBe(true);
    expect(STRICT_BLIND_IM_DISCLOSURE_POLICY.hideTenantNames).toBe(true);
    expect(STRICT_BLIND_IM_DISCLOSURE_POLICY.hideOwnerContact).toBe(true);

    expect(formatImDisclosureScopeLabel(DEFAULT_IM_DISCLOSURE_POLICY)).toBe("상세 공개");
    expect(formatImDisclosureScopeLabel(STRICT_BLIND_IM_DISCLOSURE_POLICY)).toBe("동까지만 비공개");
    expect(
      resolveImDisclosurePolicy({
        hideAddressDetail: true,
        hideOwnerContact: false,
      }).hideOwnerContact
    ).toBe(true);

    const extracted = extractImDisclosurePolicyFromBody({
      disclosurePolicy: STRICT_BLIND_IM_DISCLOSURE_POLICY,
    });
    // 헌법 §1 (v1.2): 레거시 비공개 정책이 저장된 문서도 항상 지번 전체·상세 공개 단일 모드로 정규화
    expect(extracted).toEqual(DEFAULT_IM_DISCLOSURE_POLICY);

    const fetchSrc = readRepoFile("src/app/(public)/im-lite/[buildingId]/fetch-im-data.ts");
    expect(fetchSrc).toContain("disclosurePolicy");
    expect(fetchSrc).toContain("hideOwnerContact");

    const viewerSrc = readRepoFile("src/app/(public)/im-lite/[buildingId]/mobile-im-viewer.tsx");
    expect(viewerSrc).not.toContain("tel:${sellerContact");

    const genericRegionDoc = deepScrubBlindImPayloadForPublic(
      {
        blindName: "마포구 동교동 근생빌딩",
        buildingName: "마포구 동교동 근생빌딩",
        areaSignal: "마포구 동교동",
        assetType: "근린생활시설",
      },
      "220f0fcb-a6b5-4702-ac2b-9d0aabd43e54",
      STRICT_BLIND_IM_DISCLOSURE_POLICY
    );
    expect(genericRegionDoc.blindName).toBe("마포구 동교동 근생빌딩");

    const sharedInvestmentPoints = [
      "역삼역 도보 5분 · 올리브영 임차 — 2호선 역세권에서 1·2층을 올리브영이 함께 사용하는 단일 임차 구성입니다.",
    ];
    const properBldgDoc = deepScrubBlindImPayloadForPublic(
      {
        blindName: "청송코너빌딩",
        buildingName: "청송코너빌딩",
        areaSignal: "영등포구 양평동4가",
        assetType: "근린생활시설",
        rentRoll: [{ floor: "2F", tenant: "올리브영", businessType: "소매" }],
        highlights: ["2층 올리브영 장기 입점 중"],
        basicImDocument: {
          facts: {
            narrative: {
              investmentPoints: sharedInvestmentPoints,
            },
          },
          sections: [
            { id: "01_cover", data: {} },
            { id: "02_summary", data: { investmentPoints: sharedInvestmentPoints } },
          ],
        },
      },
      "6149bc03-d55a-4e80-842c-c5007357208d",
      STRICT_BLIND_IM_DISCLOSURE_POLICY
    );
    expect(properBldgDoc.blindName).not.toContain("청송코너빌딩");
    expect(properBldgDoc.blindName).not.toBe("빌딩");
    expect(properBldgDoc.blindName).toContain("양평동4가");
    expect(JSON.stringify(properBldgDoc)).not.toContain("올리브영");
    expect(
      properBldgDoc.basicImDocument.sections[1].data.investmentPoints[0]
    ).toContain("상호 비공개");
  });

  it("F-02, F-12, F-15: unifies DealCard preview with /dc, strips phone cleanly, and flags blank price", () => {
    const [cleaned] = cleanBlindPoints(["선유도역 도보 5분 문의 010-0000-0199"]);
    expect(cleaned).not.toContain("010-0000-0199");
    expect(cleaned).not.toContain("[연락처 비공개]");

    const confidence = evaluateDealCardConfidence({
      headline: "양평동4가 역세권 빌딩",
      price: "",
      area: "연면적 300~400평",
      points: ["선유도역 도보 5분 코너 입지", "2~3층 보증금 1억대 · 월 800만 원대"],
    });
    expect(confidence.needsAttention).toBe(true);
    expect(confidence.attentionLabel).toBe("확인 권장 · 가격 미기재");

    const html = renderToStaticMarkup(
      <KakaoBubblePreview
        card4={{
          region: "영등포구 양평동4가",
          use: "근린생활시설",
          area: "연면적 300~400평",
          priceBand: "",
          headline: "양평동4가 역세권 임대수익형 빌딩",
          points: [
            "선유도역 도보 5분",
            "2~3층 보증금 1억대 · 월 800만 원대",
            "상층부 전세 · 월세 전환 여지",
          ],
        }}
        brokerName="박서준 대표"
        brokerOffice="크리딜중개법인"
        brokerRegNumber="11680-2026-90101"
      />
    );
    expect(html).toContain("가격 협의");
    expect(html).toContain("전화로 물어보기");
    expect(html).toContain("제안서 요청");
    expect(html).toContain("등록번호 표시");
    expect(html).not.toContain("✓ 공인중개사");
    expect(html).toContain("상세 면적·임대 현황은 제안서 요청 시 안내해 드립니다.");
  });

  it("F-03: shorthand '보 1.5억' never becomes '5억 미만' and stale band-vs-exact numbers are flagged", () => {
    const rawClause = "2~3층 보 1.5억 월 880만(연 1개월 렌트프리)";
    expect(findExactAskingPriceLeakages(rawClause)).toEqual([]);

    const banded = bandPublicSpecClauseForBlindCard(rawClause);
    expect(banded).not.toContain("5억 미만");
    expect(banded).toContain("1억대");

    const stale = detectStaleHighlightNumbers(
      {
        headline: "2~3층 보 5억 미만 월 800만원대",
        brief: "중층부는 월 800만 원대 월세와 함께 구성된 임대 조건입니다.",
      },
      {
        askingPriceManwon: 115_000,
        totalDepositManwon: 105_000,
        totalRentManwon: 880,
        currentYieldPct: 1.01,
        unitFacts: [
          { floor: "2~3층", depositManwon: 15_000, monthlyRentManwon: 880, isVacant: false },
          { floor: "4~5층", depositManwon: 90_000, monthlyRentManwon: 0, isVacant: false },
        ],
      }
    );
    expect(stale.hasStale).toBe(true);
    expect(stale.items.some((i) => i.expectedDisplay.includes("1억 5,000만 원"))).toBe(true);

    const groundedTagLabels = getFieldStrengthTagsForPosture(
      "income",
      "영등포구 양평동4가 117-3 선유도역 도보 5분 매매 115억"
    ).map((t) => t.label);
    expect(groundedTagLabels).not.toContain("전면 통창·석재 마감 외관");
    expect(groundedTagLabels).not.toContain("정방형 남향 필지 설계 유리");
  });

  it("F-04, F-07, F-08, F-23: purges internal newsletter labels and aligns trust/subscription claims", () => {
    const magViewSrc = readRepoFile(
      "src/app/(magazine)/magazine/[brokerId]/[date]/magazine-view.tsx"
    );
    const statCardSrc = readRepoFile("src/components/magazine/MonthlyGlassStatCard.tsx");
    const issueCardSrc = readRepoFile("src/components/magazine/AxiosGlassIssueCard.tsx");

    expect(magViewSrc).toContain("이달의 분야별 점검");
    expect(magViewSrc).not.toContain("(톤 불변)");
    expect(statCardSrc).not.toContain("(0~6% 축)");
    expect(statCardSrc).not.toContain("(0-기점 비례축)");
    expect(issueCardSrc).not.toContain("{ref.id} ");

    const badgeHtml = renderToStaticMarkup(<PoweredByBadge context="magazine" />);
    expect(badgeHtml).toContain("크리딜로 만든 부동산뉴스");
    expect(badgeHtml).not.toContain("공적장부 교차검증");
    expect(badgeHtml).not.toContain("안심 매거진");

    const subHtmlPaused = renderToStaticMarkup(
      <SubscribeCard brokerId="broker-test" autoEmailEnabled={false} />
    );
    expect(subHtmlPaused).not.toContain("즉시 자동 발송됩니다");
  });

  it("F-05, F-06, F-09, F-13, F-14, F-21: enforces clean Web IM / PPTX preview copy and Constitution §2 yields", () => {
    const parsed = parseFloorLeasesFromMemo("2~3층 보 1.5억 월 880만\n4~5층 전세 9억");
    const tenants = parsed.rows.map((r) => r.tenant);
    expect(tenants.join(" ")).not.toContain("(메모 반영)");

    const viewerSrc = readRepoFile("src/app/(public)/im-lite/[buildingId]/mobile-im-viewer.tsx");
    const previewSrc = readRepoFile(
      "src/app/(broker)/broker/w/im/_components/ImPreviewPane.tsx"
    );
    const slideCardSrc = readRepoFile(
      "src/app/(broker)/broker/w/im/_components/ImSlideVisualCard.tsx"
    );
    expect(viewerSrc).not.toContain("순수익률 (운영비 차감 추정)");
    expect(viewerSrc).toContain("대출 60% 가정 시 필요 자금");
    expect(viewerSrc).toContain("중개사 제공 · 공적장부 확인 전");
    expect(viewerSrc).not.toContain("중개사 제공 · 공부 대조 전");
    expect(previewSrc).not.toContain("현행 임대수익률 (보증금 차감 실투자금 기준)");
    expect(slideCardSrc).toContain("min-h-[188px]");
    expect(slideCardSrc).toContain("col-span-2");
  });

  it("F-10, F-11, F-18, F-19, F-22, F-24: verifies 21px CTA layout (IMP-059 side-by-side <=92px), container-only scroll, font sync, L9 reset, and owner view exclusion", () => {
    const ctaSrc = readRepoFile("src/components/teaser/CTALadder.tsx");
    // IMP-059 (3d28deba) superseded grid-cols-1 stacking with compact side-by-side 56px buttons so 21px sticky height <= 92px
    expect(ctaSrc).toContain("grid-cols-[1.12fr_1fr]");
    expect(ctaSrc).toContain("[[data-font-scale=xlarge]_&]:text-[16.5px]");
    expect(ctaSrc).toContain("min-h-[56px]");
    expect(ctaSrc).toContain("요청 접수됨");
    expect(ctaSrc).not.toContain("✓ 상세 자료 요청 접수됨");

    const syncSrc = readRepoFile(
      "src/components/workspace/preview-sync/useEditorPreviewSync.ts"
    )
      .split("\n")
      .filter((line) => !line.trim().startsWith("//"))
      .join("\n");
    expect(syncSrc).not.toContain(".scrollIntoView(");

    const magFontSrc = readRepoFile("src/components/magazine/ReaderFontScaleToggle.tsx");
    const uiFontSrc = readRepoFile("src/components/ui/ReaderFontScaleToggle.tsx");
    expect(magFontSrc).toContain("credeal-reader-font-scale-v1");
    expect(uiFontSrc).toContain("cre_mag_font_scale");

    const landingSrc = readRepoFile("src/components/landing/LandingPageClient.tsx");
    expect(landingSrc).toContain("purgeWorkspaceClientStorage()");

    const l9Src = readRepoFile("scripts/qa/provision-l9-browser-uat.mts");
    expect(l9Src).toContain("from('broker_clients').delete()");
    expect(l9Src).toContain("from('im_inquiry_requests').delete()");

    const imViewRouteSrc = readRepoFile(
      "src/app/api/public/im-lite/[buildingId]/view/route.ts"
    );
    const dcEventRouteSrc = readRepoFile("src/app/api/public/teaser/event/route.ts");
    expect(imViewRouteSrc).toContain("OWNER_SESSION_IGNORED");
    expect(dcEventRouteSrc).toContain("OWNER_SESSION_IGNORED");

    const shellSrc = readRepoFile("src/components/workspace/WorkspaceShell.tsx");
    expect(shellSrc).not.toContain("가·${shortLabel}");
    expect(shellSrc).not.toContain('normal: "큰글씨"');
    expect(shellSrc).toContain("if (isDesktopXl)");
  });
});
