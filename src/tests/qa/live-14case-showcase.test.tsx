// @vitest-environment jsdom
import React from "react";
import { describe, expect, it } from "vitest";
import { fireEvent, render, screen } from "@testing-library/react";
import QaLiveShowcasePage from "@/app/qa-live-showcase/page";
import {
  detectMustCarryArticle,
  formatMarketBriefingThreeBullets,
} from "@/domain/magazine/issue-clustering";
import { isCreRelevantArticle } from "@/domain/magazine/news-channels";
import { cleanBlindPoints, validateBlindPoints } from "@/lib/deal-card/blind-guard";
import { parseMemoIntoCard4 } from "@/lib/deal-card/memo-pairing";
import {
  LIVE_14CASE_ALL_CASES,
  LIVE_14CASE_SHOWCASE_DATASET,
} from "@/lib/qa/live-14case-showcase-snapshot";
import { LIVE_14CASE_CASE_IDS } from "@/lib/qa/live-14case-showcase-types";
import { isQaGatedPath, QA_GATED_PREFIXES } from "@/proxy";

describe("실파이프라인 직출 14종 산출물 감사 쇼케이스 (/qa-live-showcase) 및 6대 실측 결함 면역 회귀 검증", () => {
  it("1. /qa-live-showcase 경로가 QA 게이트(proxy.ts)로 보호된다", () => {
    expect(QA_GATED_PREFIXES).toContain("/qa-live-showcase");
    expect(isQaGatedPath("/qa-live-showcase")).toBe(true);
    expect(isQaGatedPath("/qa-live-showcase/sub")).toBe(true);
  });

  it("2. 실수집 뉴스 + 실 LLM 파이프라인 직출 14종(뉴스 6 + 딜카드 8) 스냅샷의 전 오라클(76/76)이 통과한다", () => {
    expect(LIVE_14CASE_SHOWCASE_DATASET.liveNewsFetchedCount).toBeGreaterThanOrEqual(10);
    expect(LIVE_14CASE_SHOWCASE_DATASET.newsletterCases).toHaveLength(6);
    expect(LIVE_14CASE_SHOWCASE_DATASET.dealCardCases).toHaveLength(8);
    expect(LIVE_14CASE_ALL_CASES.map((c) => c.id)).toEqual([...LIVE_14CASE_CASE_IDS]);

    for (const c of LIVE_14CASE_ALL_CASES) {
      for (const oracle of c.oracles) {
        expect(
          oracle.passed,
          `[${c.id}] Oracle ${oracle.id} (${oracle.label}) failed: ${oracle.detail}`,
        ).toBe(true);
      }
    }
  });

  it("3. [Live Run #1 실측 결함 면역] 1음절 자치구(중구 순화동), 자리한 사옥 OO사옥 오탐, 칼럼 mustCarry 오탐, 종합브리핑 짜깁기를 차단한다", () => {
    // (a) 1음절 구명 '중구 순화동' 파싱 보존
    const jungGuCard = parseMemoIntoCard4(
      "중구 순화동 519-3 태평타워 / 시청역 도보 5분 30m 대로변 / 일반상업지역 대지 210평 연면적 1,280평 / 매매가 260억",
    );
    expect(jungGuCard.region).toContain("중구");
    expect(jungGuCard.region).not.toBe("순화동");

    // (b) '자리한 사옥'·'갖춘 사옥'·'없이 사옥'·'매수자라면(자라 오탐)'이 오염되지 않음
    const cleanedSentence = cleanBlindPoints([
      "방배동 15m 도로변에 자리한 사옥으로 자주식 주차 14대를 갖춘 사옥이며 부담 없이 사옥으로 입주할 매수자라면 살펴볼 만합니다.",
    ])[0];
    expect(cleanedSentence).not.toContain("OO사옥");
    expect(cleanedSentence).not.toContain("매수대형 프랜차이즈면");
    expect(cleanedSentence).toContain("자리한 사옥");
    expect(cleanedSentence).toContain("갖춘 사옥");
    expect(cleanedSentence).toContain("없이 사옥");
    expect(cleanedSentence).toContain("매수자라면");
    expect(
      validateBlindPoints([
        "방배동 15m 도로변에 자리한 사옥",
        "주차 14대를 갖춘 사옥",
        "현금흐름을 중시하는 매수자라면",
      ]).isValid,
    ).toBe(true);

    // (c) 칼럼/기고('[김성웅 돋보기]')가 기준금리 결정 mustCarry 슬롯을 선점하지 않음
    expect(
      detectMustCarryArticle({
        title: "[김성웅 돋보기] 기준금리 인상에 대한 적절한 대처 필요",
        summary: "금리 인상기의 자산 관리 방향을 짚어본다.",
        channel: "economy_finance",
      }),
    ).toBe(false);

    // (d) 다중 무관 이슈 종합 브리핑·리그테이블 차단
    expect(
      isCreRelevantArticle({
        title: "[부동산 먼데이 시그널] 한남3구역 착공·서울 청약은 소형에...광화문 오피스",
        summary: "광화문 오피스가 팔렸고 부산 상가 임대료는 내렸다.",
      }),
    ).toBe(false);
    expect(
      isCreRelevantArticle({
        title: "[Special] 2026 부동산 분야 리그테이블",
        summary: "자문사 순위 집계",
      }),
    ).toBe(false);

    // (e) 45~58자 완결 존댓말 시장 브리핑 불릿이 44자 제목 압축기로 중간 절단('...넘을 때의 납부')되지 않고 완결 서술어를 유지함
    const formattedBullets = formatMarketBriefingThreeBullets(
      "• 10월 서울 사무용 빌딩 거래액은 대형 거래 영향으로 전월보다 12배 뛰었습니다.\n• 이번 달 상속 자금 계획 쟁점은 상속세가 주식 시가를 넘을 때의 납부 재원입니다.",
    );
    expect(formattedBullets).toContain("12배 뛰었습니다.");
    expect(formattedBullets).toContain("납부 재원입니다.");
  });

  it("4. /qa-live-showcase UI가 3열 감사 레이아웃(원문 출처 · 390px/21px 실컴포넌트 · 오라클/빨간펜)을 정상 렌더링하고 전환한다", () => {
    render(<QaLiveShowcasePage />);

    expect(screen.getByTestId("qa-live-14case-showcase-root")).toBeTruthy();
    const viewport = screen.getByTestId("live-showcase-mobile-viewport");
    expect(viewport.getAttribute("data-font-scale")).toBe("normal");

    // NL-LIVE-M2 클릭 시 기본 21px(xlarge) 큰글씨 모드로 자동 전환
    fireEvent.click(screen.getByTestId("case-pill-NL-LIVE-M2"));
    expect(
      screen.getByTestId("live-showcase-mobile-viewport").getAttribute("data-font-scale"),
    ).toBe("xlarge");

    // 딜카드 8종 탭으로 전환 후 DC-LIVE-01 확인 및 빨간펜 판정 입력
    fireEvent.click(screen.getByTestId("tab-live-dealcard"));
    expect(screen.getByTestId("case-pill-DC-LIVE-01")).toBeTruthy();

    fireEvent.click(screen.getByTestId("verdict-btn-PASS"));
    const textarea = screen.getByTestId("live-redpen-textarea") as HTMLTextAreaElement;
    fireEvent.change(textarea, {
      target: { value: "블라인드 마스킹과 4분할 타일 균형 양호" },
    });
    expect(textarea.value).toContain("블라인드 마스킹");
  });
});
