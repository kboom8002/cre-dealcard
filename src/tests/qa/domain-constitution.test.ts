/**
 * 크리딜 불변 도메인 헌법(.agents/rules/00-domain-constitution.md) 회귀 테스트.
 * 이 테스트의 기대값을 약하게 바꾸는 것은 헌법 조항 변경과 같은 절차(대표 승인)를 따른다.
 */
import fs from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import {
  DEFAULT_IM_DISCLOSURE_POLICY,
  STRICT_BLIND_IM_DISCLOSURE_POLICY,
  extractImDisclosurePolicyFromBody,
  formatImPublicTitle,
  maskImAddressToDong,
  resolveImDisclosurePolicy,
} from "@/domain/building/mobile-im/disclosure-policy";
import { scrubBodyForBlindPptxExport } from "@/lib/im-lite/blind-pptx-scrubber";
import { validateBlindPoints } from "@/lib/deal-card/blind-guard";
import { YIELD_LABELS } from "@/domain/building/mobile-im/yield-set";
import { formatKoreanWonShort } from "@/domain/magazine/v11/fact-pack-builder";
import { buildLiveTrendAnalyses } from "@/domain/trends/analysis-engine";
import { composeTrendBrokerComment } from "@/domain/trends/asset-composer";
import type { TrendRawTransaction } from "@/domain/trends/tx-ledger";
import { isHighValueCreNews } from "@/domain/magazine/v11/v11-live-batch";
import { isCreRelevantArticle } from "@/domain/magazine/news-channels";
import { MOBILE_BOTTOM_NAV_SERVICE_IDS, WORKSPACE_IDENTITY_ORDER } from "@/lib/ux/workspace-identity";

const AS_OF = "2026-12-24T00:00:00.000Z";

describe("헌법 §1 (v1.2) 공개 경계 — 딜카드는 항상 블라인드, 제안서(IM)는 항상 지번 전체·상세 공개 단일 모드", () => {
  it("IM 런타임 공개 정책은 레거시 비공개 플래그가 저장되어 있어도 항상 지번·건물명·임차상호 전체 공개 + 소유주 연락처 비공개(hideOwnerContact: true)로 강제 정규화한다", () => {
    expect(DEFAULT_IM_DISCLOSURE_POLICY).toEqual({
      hideAddressDetail: false,
      hideTenantNames: false,
      hideBuildingName: false,
      hideOwnerContact: true,
    });
    expect(resolveImDisclosurePolicy(null)).toEqual(DEFAULT_IM_DISCLOSURE_POLICY);
    expect(resolveImDisclosurePolicy({})).toEqual(DEFAULT_IM_DISCLOSURE_POLICY);
    expect(extractImDisclosurePolicyFromBody({})).toEqual(DEFAULT_IM_DISCLOSURE_POLICY);
    expect(
      extractImDisclosurePolicyFromBody({
        disclosurePolicy: STRICT_BLIND_IM_DISCLOSURE_POLICY,
        is_blind: true,
      }),
    ).toEqual(DEFAULT_IM_DISCLOSURE_POLICY);
  });

  it("IM 편집기·하단 액션바·스튜디오 UX에서 '동까지만 비공개' 등 공개 범위 제한 설정 UI를 전면 배제한다", () => {
    const editorPanelsSrc = fs.readFileSync(
      path.join(process.cwd(), "src/app/(broker)/broker/w/im/_components/ImEditorPanels.tsx"),
      "utf8",
    );
    const bottomBarSrc = fs.readFileSync(
      path.join(process.cwd(), "src/app/(broker)/broker/w/im/_components/ImBottomActionBar.tsx"),
      "utf8",
    );
    const studioPageSrc = fs.readFileSync(
      path.join(process.cwd(), "src/app/(broker)/broker/basic-im-studio/[buildingId]/page.tsx"),
      "utf8",
    );
    expect(editorPanelsSrc).not.toContain('data-testid="im-disclosure-policy-controls"');
    expect(editorPanelsSrc).not.toContain("동까지만 비공개");
    expect(bottomBarSrc).not.toContain("동 단위 비공개 링크");
    expect(studioPageSrc).not.toContain('data-testid="studio-blind-badge"');
  });

  it("기본 정책의 IM 표지 제목·주소·PPTX 본문에는 지번과 건물명이 그대로 보존된다", () => {
    expect(formatImPublicTitle("역삼동 823-24 청송빌딩 매각")).toContain("823-24");
    expect(formatImPublicTitle("역삼동 823-24 청송빌딩 매각")).toContain("청송빌딩");
    expect(maskImAddressToDong("서울 강남구 역삼동 823-24")).toBe("서울 강남구 역삼동 823-24");
    const body = { address: "서울 마포구 서교동 395-12", building_name: "웰빙프라자", title: "서교동 395-12 웰빙프라자" };
    expect(scrubBodyForBlindPptxExport(body, { ...DEFAULT_IM_DISCLOSURE_POLICY })).toBe(body);
  });

  it("딜카드 공개 문구는 지번·고유 건물명·소유주 연락처를 항상 차단한다", () => {
    const res = validateBlindPoints(["역삼동 823-24 청송빌딩", "소유주 010-0000-0101"]);
    expect(res.isValid).toBe(false);
    expect(res.violations.length).toBeGreaterThanOrEqual(2);
  });
});

describe("헌법 §2 수익률은 이름과 분모를 함께 말한다", () => {
  it("대표 수익률 라벨은 '실투자 수익률'이며 총수익률과 구분된다", () => {
    expect(YIELD_LABELS.grossNetOfDeposit).toBe("실투자 수익률");
    expect(YIELD_LABELS.grossOnPrice).toBe("총수익률");
  });
});

describe("헌법 §3 금액·면적 표기", () => {
  it("1억 원 미만은 만 원 단위로, 0.xx억 표기는 만들지 않는다", () => {
    const small = formatKoreanWonShort(BigInt(78_510_000));
    expect(small).not.toMatch(/0\.\d+억/);
    expect(small).toContain("만");
    expect(formatKoreanWonShort(BigInt(214_700_000_000))).toContain("2,147");
  });
});

describe("헌법 §4 확정치 우선 · §5 빈칸 정직성", () => {
  const settledRows: TrendRawTransaction[] = [
    { sigungu_code: "11680", transaction_date: "2026-10-05", transaction_price: 10_000_000_000, building_type: "일반" },
  ];

  it("확정 30일 창이 0건이면 0원이 아니라 '거래 없음'(no_data)으로 표기한다", () => {
    const tx = buildLiveTrendAnalyses({
      regionKey: "gbd",
      asOfIso: AS_OF,
      windowMode: "settled_30d",
      transactionsOverride: settledRows,
      syntheticFallbackAllowed: false,
    }).find((d) => d.topicKey === "tx_concentration")!;
    expect(tx.periodLabel).toBe("확정 30일");
    expect(tx.availabilityState).toBe("no_data");
    expect(tx.kpis[0]?.value).toBe("거래 없음");
    expect(tx.kpis[0]?.value).not.toBe("0원");
  });

  it("운영 경로(합성 폴백 금지)에서는 원천이 없을 때 합성·추정 수치로 채우지 않는다", () => {
    const details = buildLiveTrendAnalyses({
      regionKey: "mapo",
      asOfIso: AS_OF,
      windowMode: "settled_30d",
      transactionsOverride: [],
      syntheticFallbackAllowed: false,
    });
    expect(details.every((d) => d.synthetic === false)).toBe(true);
    const rate = details.find((d) => d.topicKey === "bok_rates")!;
    const vac = details.find((d) => d.topicKey === "vacancy_compare")!;
    expect(rate.availabilityState).not.toBe("ready");
    expect(vac.availabilityState).not.toBe("ready");
  });

  it("출처는 기관명과 기준 시점을 자연어로 밝히고 시스템 괄호 태그를 쓰지 않는다", () => {
    const details = buildLiveTrendAnalyses({
      regionKey: "gbd",
      asOfIso: AS_OF,
      windowMode: "settled_30d",
      transactionsOverride: [
        { sigungu_code: "11680", transaction_date: "2026-11-05", transaction_price: 15_000_000_000, land_area: 330.58, building_type: "일반" },
      ],
      syntheticFallbackAllowed: false,
    });
    const comment = composeTrendBrokerComment(details[0]!);
    expect(comment).toContain("국토교통부");
    expect(comment).not.toContain("공공 실거래/시장 DB");
  });
});

describe("헌법 §6 부동산뉴스 편집 헌장", () => {
  it("노사·임금 기사는 '서울사옥' 부속 키워드가 있어도 차단하고, 실제 사옥 거래 기사는 통과시킨다", () => {
    const labor = { title: "코레일 노사 임금 3.5% 인상 합의…서울사옥 앞 농성 해제", summary: "단체협약 잠정 타결" };
    expect(isHighValueCreNews(labor)).toBe(false);
    expect(isCreRelevantArticle(labor)).toBe(false);
    expect(isHighValueCreNews({ title: "을지로 중견기업 서울사옥 420억 원 매각 추진", summary: "CBD 오피스 거래" })).toBe(true);
  });
});

describe("헌법 §7 화면은 빼는 쪽으로만 바꾼다", () => {
  it("최상위 이동은 4개 명사로 고정되고 시장동향 탭은 없다", () => {
    expect(WORKSPACE_IDENTITY_ORDER).toEqual(["magazine", "dealcards", "im", "inbox"]);
    expect(MOBILE_BOTTOM_NAV_SERVICE_IDS).toEqual(["magazine", "dealcards", "im", "inbox"]);
  });
});
