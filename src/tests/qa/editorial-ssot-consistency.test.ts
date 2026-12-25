/**
 * @file src/tests/qa/editorial-ssot-consistency.test.ts
 * @description 에디토리얼·어휘·오프토픽 필터·포매터 단일 SSoT 동치 및 규칙 허브 정합성 회귀 테스트
 *              (헌법 §2·§3·§6·§8 및 .agents/rules/20-korean-cre-editorial-ssot.md Rule 117~120).
 */

import * as fs from "node:fs";
import * as path from "node:path";
import { describe, expect, it } from "vitest";
import {
  AI_ABSTRACT_HEADLINE_ENDING_RE,
  BOILERPLATE_CAN_REFLECT_ANYWHERE_RE,
  CAP_RATE_EDITORIAL_GLOSS,
  CAP_RATE_PLAIN_KO,
  INLINE_MEDIA_OR_REPORTED_PASSIVE_RE,
  PUBLISHED_COPY_OFF_TOPIC_LEAK_RE,
  SELF_NEGATING_DISCLAIMER_RE,
  SUB_EOK_FORBIDDEN_RE,
  UNCOMMA_4DIGIT_MONEY_RE,
  YIELD_LABELS,
  evaluateCreArticleEligibility,
  formatCrePyUnitPriceFromKrw,
  hasImBoilerplateCopy,
} from "@/domain/editorial";
import { isBoilerplateHighlight } from "@/domain/building/mobile-im/pptx/summary-highlights";
import { glossStandardReaderCopy } from "@/domain/magazine/editorial-copy-contract";
import { expandCreTermsFirstOccurrence } from "@/domain/magazine/email-template";
import { humanizeBuyerCopy } from "@/domain/magazine/issue-clustering";
import { isCreRelevantArticle } from "@/domain/magazine/news-channels";
import { isHighValueCreNews } from "@/domain/magazine/v11/v11-live-batch";

describe("Rule 118 — 4대 소비 경로(수집·뉴스레터·시장동향·감사) 오프토픽 차단 100% 동치", () => {
  const HARD_BLOCK_FIXTURES = [
    {
      label: "노사·임금 협상('서울사옥' 부속 키워드 포함)",
      title: "코레일 노사 임금 3.5% 인상 잠정 합의…서울사옥 앞 농성 해제",
      summary: "철도 노사가 임금 인상안에 합의하며 열차 운행이 정상화된다.",
    },
    {
      label: "저축은행 서민 중금리 신용대출 상한",
      title: "내년 상반기 저축은행 중금리 대출 상한 15.97%…서민 금리 부담",
      summary: "금융위원회가 민간 중금리 신용대출 금리 요건을 공시했다.",
    },
    {
      label: "순수 주택(비거주 1주택) 종부세",
      title: "비거주 1주택 종부세 강화 검토…고가 아파트 보유세 변수",
      summary: "실거주하지 않는 1주택자의 종합부동산세 공제 축소 방안이 거론된다.",
    },
    {
      label: "무관 해외 물가 단신(미 PCE)",
      title: "미국 11월 근원 개인소비지출 미 PCE 물가 시장 예상치 부합",
      summary: "미국 소비자물가 상승세가 둔화 흐름을 이어갔다.",
    },
    {
      label: "한은 단기 유동성 조절(RP매각) 단신",
      title: "한국은행 7일물 RP매각 결과 발표…단기 유동성 흡수",
      summary: "한국은행이 환매조건부채권 매각 입찰 결과를 공지했다.",
    },
  ] as const;

  const VALID_CRE_FIXTURES = [
    {
      label: "강남 역세권 사옥 빌딩 매입",
      title: "역삼동 역세권 오피스 빌딩 210억 원 매각…IT 법인 사옥 매입",
      summary: "강남권 중소형 사옥 실수요 거래가 체결됐다.",
    },
    {
      label: "상업용 빌딩 부속토지 별도합산 종부세",
      title: "상업용 빌딩 부속토지 별도합산 공제 80억 원…보유세 점검",
      summary: "근생빌딩과 오피스 부속토지의 종합부동산세 과세 기준을 점검한다.",
    },
  ] as const;

  it("하드 차단 대상 5종이 수집·뉴스레터·시장동향·감사 정규식 4곳 모두에서 일관되게 차단된다", () => {
    for (const item of HARD_BLOCK_FIXTURES) {
      expect(isCreRelevantArticle(item), `news-channels: ${item.label}`).toBe(false);
      expect(isHighValueCreNews(item), `v11-live-batch: ${item.label}`).toBe(false);
      expect(
        evaluateCreArticleEligibility(item, {
          targetRegionKey: "gbd",
          requireHighSignal: true,
          blockProvincialForMetro: true,
        }).eligible,
        `trends: ${item.label}`,
      ).toBe(false);
      expect(
        PUBLISHED_COPY_OFF_TOPIC_LEAK_RE.test(`${item.title} ${item.summary}`),
        `audit leak regex: ${item.label}`,
      ).toBe(true);
    }
  });

  it("적격 상업용 빌딩·별도합산 기사 2종은 3대 파이프라인 모두 통과하고 감사 누출 오탐이 0건이다", () => {
    for (const item of VALID_CRE_FIXTURES) {
      expect(isCreRelevantArticle(item), `news-channels: ${item.label}`).toBe(true);
      expect(isHighValueCreNews(item), `v11-live-batch: ${item.label}`).toBe(true);
      expect(
        evaluateCreArticleEligibility(item, {
          targetRegionKey: "gbd",
          requireHighSignal: true,
          blockProvincialForMetro: true,
        }).eligible,
        `trends: ${item.label}`,
      ).toBe(true);
      expect(PUBLISHED_COPY_OFF_TOPIC_LEAK_RE.test(`${item.title} ${item.summary}`)).toBe(false);
    }
  });

  it("수도권 권역 시장동향에서 비수도권 지방 단독 상가 기사(세종·부산 등)를 차단한다", () => {
    const sejongStore = {
      title: "세종시 한솔동 첫마을 상가 공실 장기화…임대료 반값",
      summary: "세종 한솔동 근린상가 임대 시장 점검",
      regions: ["provincial"],
    };
    expect(
      evaluateCreArticleEligibility(sejongStore, {
        targetRegionKey: "gbd",
        requireHighSignal: true,
        blockProvincialForMetro: true,
      }).eligible,
    ).toBe(false);
  });
});

describe("Rule 119 — 수익률 명칭(헌법 §2)과 외부 리포트 Cap Rate 풀이 일원화", () => {
  it("자체 산출 수익률 라벨은 헌법 §2 정본을 유지하고 외부 기사 Cap Rate 풀이는 '자본환원율(Cap Rate)'로 통일된다", () => {
    expect(YIELD_LABELS.grossNetOfDeposit).toBe("실투자 수익률");
    expect(YIELD_LABELS.grossOnPrice).toBe("총수익률");
    expect(CAP_RATE_EDITORIAL_GLOSS).toBe("자본환원율(Cap Rate)");

    const raw = "강남 오피스 평균 Cap Rate는 4.3%이며 NOI 방어력이 확인됩니다.";
    const glossed = glossStandardReaderCopy(raw);
    expect(glossed).toContain("자본환원율(Cap Rate)");
    expect(glossed).not.toContain("연 임대수익률(Cap Rate)");
    expect(glossed).not.toContain("연 순수익률");
    expect(expandCreTermsFirstOccurrence(raw)).toBe(glossed);

    const simple = humanizeBuyerCopy(glossed);
    expect(simple).toContain(CAP_RATE_PLAIN_KO);
    expect(simple).not.toMatch(/Cap\s*Rate/i);
  });

  it("평당가·금액·AI 상투어·IM 보일러플레이트 SSoT가 단일 기준으로 동작한다", () => {
    expect(formatCrePyUnitPriceFromKrw(140_000_000)).toBe("1.4억 원/평");
    expect(formatCrePyUnitPriceFromKrw(78_510_000)).toBe("7,851만 원/평");
    expect(SUB_EOK_FORBIDDEN_RE.test("0.79억/평")).toBe(true);
    expect(UNCOMMA_4DIGIT_MONEY_RE.test("2250.9억 원")).toBe(true);
    expect(AI_ABSTRACT_HEADLINE_ENDING_RE.test("청담 빌딩 매입…강남 입지와 이자 부담의 간극")).toBe(true);
    expect(INLINE_MEDIA_OR_REPORTED_PASSIVE_RE.test("한국경제는 매입 사례가 보도됐습니다")).toBe(true);
    expect(SELF_NEGATING_DISCLAIMER_RE.test("담보대출 금리와는 별개입니다")).toBe(true);
    expect(BOILERPLATE_CAN_REFLECT_ANYWHERE_RE.test("진입가에 반영할 수 있습니다")).toBe(true);
    expect(hasImBoilerplateCopy("주요 도로 인접 입지")).toBe(true);
    expect(isBoilerplateHighlight("사옥·가치개선 활용 검토 가능")).toBe(true);
  });
});

describe("Rule 120 — .agents/AGENTS.md 규칙 허브 및 단일 SSoT 문서·참조 정합성", () => {
  const root = process.cwd();

  it(".agents/AGENTS.md에 Rule 20이 등재되어 있고 01·15의 부분 대체 표기 및 정본 문서가 모두 존재한다", () => {
    const agentsHub = fs.readFileSync(path.join(root, ".agents/AGENTS.md"), "utf8");
    const rule20Path = path.join(root, ".agents/rules/20-korean-cre-editorial-ssot.md");
    const stdDocPath = path.join(root, "docs/korean-cre-editorial-standard-v1.md");
    const rule01 = fs.readFileSync(path.join(root, ".agents/rules/01-cre-lexicon.md"), "utf8");
    const rule15 = fs.readFileSync(path.join(root, ".agents/rules/15-newsletter-v115-ssot.md"), "utf8");

    expect(fs.existsSync(rule20Path)).toBe(true);
    expect(fs.existsSync(stdDocPath)).toBe(true);
    expect(agentsHub).toContain("20-korean-cre-editorial-ssot");
    expect(agentsHub).toContain("117~120");
    expect(rule01).toContain("자본환원율(Cap Rate)");
    expect(rule01).not.toMatch(/✅\s*`연 순수익률 \(Cap Rate\)`/);
    expect(rule15).toContain("1~3줄");
  });

  it("4대 소비자 파일이 로컬 중복 정규식 대신 @/domain/editorial 단일 SSoT를 import한다", () => {
    const consumers = [
      "src/domain/trends/unified-market-snapshot.ts",
      "src/domain/magazine/v11/v11-live-batch.ts",
      "src/domain/magazine/news-channels.ts",
      "src/domain/magazine/v11/gate-g11-editorial-honesty.ts",
      "src/domain/building/mobile-im/pptx/summary-highlights.ts",
      "src/domain/magazine/editorial-copy-contract.ts",
    ];
    for (const rel of consumers) {
      const src = fs.readFileSync(path.join(root, rel), "utf8");
      expect(src, `${rel} must import from domain/editorial`).toContain("domain/editorial");
    }
  });
});
