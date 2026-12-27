// @vitest-environment jsdom
import React from "react";
import { describe, expect, it } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";
import { AxiosGlassIssueCard } from "@/components/magazine/AxiosGlassIssueCard";
import { AxiosIssuesEditorPanel } from "@/components/magazine-editor/AxiosIssuesEditorPanel";
import {
  clusterArticlesIntoFiveIssues,
  formatAxiosIssueBullets,
  resolveUnitIssuesFromData,
} from "@/domain/magazine/issue-clustering";
import { CURATED_CHANNEL_POOL } from "@/domain/magazine/news-channels";
import { reconcileManualIssueEdit } from "@/lib/magazine/issue-reconcile";
import type { AxiosUnitIssue } from "@/domain/magazine/types";

const BROKEN_TRAILING_TRUNCATION_RE =
  /(?:새로\s*짓거나\s*고쳐|천천히\s*물려주려는\s*분들|서비스가\s*자리)$/;

describe("Phase 0 — Newsletter WYSIWYG Parity, Non-Truncation & v11.5 Sync", () => {
  it("V-P0-02a: formatAxiosIssueBullets never produces ungrammatical adverb collisions or mid-clause word-chopped fragments on CURATED_CHANNEL_POOL", () => {
    for (const item of CURATED_CHANNEL_POOL) {
      const bullets = formatAxiosIssueBullets(item.summary || item.cardBrief, {
        title: item.cardTitle || item.title,
        maxBullets: 3,
      });
      for (const b of bullets) {
        expect(b, `Adverb collision found in bullet: "${b}"`).not.toContain("점차 여건 개선");
        expect(b, `Accusative noun collision in bullet: "${b}"`).not.toMatch(/빌딩을\s+매수\s+방식/);
        expect(b, `Mid-clause truncation found in bullet: "${b}"`).not.toMatch(
          BROKEN_TRAILING_TRUNCATION_RE,
        );
        // Must not end on a bare Korean adverbial verb connective ('~고쳐', '~빌려') or split '자리 [잡고]'
        expect(b).not.toMatch(/\s(?:고쳐|살펴|늘려|줄여|자리|분들)$/);
      }
    }
  });

  it("V-P0-02b: AxiosGlassIssueCard does not render uneditable ghost bullets that are absent from AxiosIssuesEditorPanel", () => {
    const issue: AxiosUnitIssue = {
      id: "curated-eco-1",
      title: "시중은행 빌딩 담보대출 금리 완화, 매수 이자 부담 줄어드나",
      bullets: [
        "기준금리 인하 기대와 함께 우량 빌딩의 은행 담보대출 조건이 점차 여건 개선",
        "대출 이자 부담이 줄면 매달 들어오는 월세 중 실제로 남는 수익이 그만큼 커집니다",
      ],
      brief:
        "기준금리 인하 논의가 이어지면서 우량 중소형 빌딩의 시중은행 담보대출 금리와 한도 조건이 완만하게 나아지고 있습니다. 대출 이자 부담이 낮아지면 매달 들어오는 임대료에서 이자를 빼고 실제로 남는 현금 수익이 커져 매수 수지 계산이 한결 수월해집니다.",
      memoTone: "amber",
      channel: "economy_finance",
      sources: ["참고 예시"],
      isCuratedFallback: true,
    };

    const cardHtml = renderToStaticMarkup(
      <ul>
        <AxiosGlassIssueCard
          index={0}
          tone={issue.memoTone}
          title={issue.title}
          subtitle={issue.subtitle}
          bullets={issue.bullets}
          brief={issue.brief}
          size="preview"
          channelLabel="경제·금리"
          source="한국경제"
        />
      </ul>,
    );

    expect(cardHtml).not.toContain('data-testid="axios-postit-bullets"');
    expect(cardHtml).not.toContain("점차 여건 개선");
  });

  it("V-P0-02c: Editor full-brief mode produces rich >= 140-char multi-sentence briefings instead of 52-char stubs", () => {
    const editorSeeded = clusterArticlesIntoFiveIssues(CURATED_CHANNEL_POOL, {
      cadence: "weekly",
      allowCuratedFill: true,
      editorFullBrief: true,
    } as Parameters<typeof clusterArticlesIntoFiveIssues>[1]);

    expect(editorSeeded.length).toBeGreaterThanOrEqual(4);
    for (const iss of editorSeeded) {
      expect(
        Array.from(iss.brief).length,
        `Expected rich multi-sentence brief (>=140 chars), got ${Array.from(iss.brief).length}: "${iss.brief}"`,
      ).toBeGreaterThanOrEqual(140);
    }
  });

  it("V-P0-03: reconcileManualIssueEdit & resolveUnitIssuesFromData preserve and 1:1 synchronize v115 title, zoneABody, zoneBPoint, and subtitle/kpiItems", () => {
    const v115Issue: AxiosUnitIssue = {
      id: "v115-card-1",
      eventClusterId: "evt-suseo-1",
      title: "수서역세권 오피스 두 동 매물로…대기업 사옥 수요 겨냥",
      subtitle: "연면적 약 9만 5,200㎡ · 2028년 준공 목표",
      brief:
        "수서역세권 업무용지 두 블록의 신축 오피스가 준공 전 선매각 매물로 나왔습니다. 강남권 대형 사옥 공급이 귀한 상황에서 판교·테헤란로 법인의 사옥 이전 수요가 유입될지 주목됩니다. 인근 중소형 빌딩 보유자는 대기업 입주 시점의 배후 임차 수요 변화를 함께 점검해 보십시오.",
      canonicalBody:
        "수서역세권 업무용지 두 블록의 신축 오피스가 준공 전 선매각 매물로 나왔습니다. 강남권 대형 사옥 공급이 귀한 상황에서 판교·테헤란로 법인의 사옥 이전 수요가 유입될지 주목됩니다.",
      memoTone: "sky",
      channel: "real_estate",
      sources: ["한국경제 (2026-12-22)"],
      url: "https://www.hankyung.com/article/202612220001",
      publishedAtYmd: "2026-12-22",
      v115: {
        headlineChunks: ["수서역세권 오피스 두 동 매물로…", "대기업 사옥 수요 겨냥"],
        kpiItems: [
          { text: "연면적 약 9만 5,200㎡", tone: "blue" },
          { text: "2028년 준공 목표", tone: "neutral" },
        ],
        zoneABody:
          "수서역세권 업무용지 두 블록의 신축 오피스가 준공 전 선매각 매물로 나왔습니다. 강남권 대형 사옥 공급이 귀한 상황에서 판교·테헤란로 법인의 사옥 이전 수요가 유입될지 주목됩니다.",
        zoneBPoint:
          "인근 중소형 빌딩 보유자는 대기업 입주 시점의 배후 임차 수요 변화를 함께 점검해 보십시오.",
        pointLabel: "보유 포인트",
        sourceRefs: [
          {
            code: "[1]",
            publisher: "한국경제",
            publishedAtYmd: "2026-12-22",
            url: "https://www.hankyung.com/article/202612220001",
          },
        ],
      },
    };

    // 1) Round-trip through resolveUnitIssuesFromData must NOT drop v115 or publishedAtYmd!
    const hydrated = resolveUnitIssuesFromData({ unitIssues: [v115Issue] });
    expect(hydrated[0]?.v115).toBeDefined();
    expect(hydrated[0]?.publishedAtYmd).toBe("2026-12-22");
    expect(hydrated[0]?.v115?.zoneABody).toContain("준공 전 선매각");

    // 2) Editing title, zoneABody, and zoneBPoint updates v115 in lockstep so preview renders exact new copy
    const edited = reconcileManualIssueEdit(v115Issue, {
      title: "수서역세권 신축 오피스 두 동 선매각 추진",
      v115: {
        ...v115Issue.v115!,
        zoneABody: "수서역세권 신축 오피스 두 동이 준공 전 매각 절차에 들어갔습니다.",
        zoneBPoint: "수서 일대 사옥 이전 수요와 인근 임대료 흐름을 함께 살펴보십시오.",
      },
    });

    expect(edited.title).toBe("수서역세권 신축 오피스 두 동 선매각 추진");
    expect(edited.v115?.headlineChunks).toEqual(["수서역세권 신축 오피스 두 동 선매각 추진"]);
    expect(edited.v115?.zoneABody).toBe("수서역세권 신축 오피스 두 동이 준공 전 매각 절차에 들어갔습니다.");
    expect(edited.v115?.zoneBPoint).toBe("수서 일대 사옥 이전 수요와 인근 임대료 흐름을 함께 살펴보십시오.");
    expect(edited.brief).toContain("수서역세권 신축 오피스 두 동이 준공 전 매각 절차에 들어갔습니다.");

    // 3) AxiosIssuesEditorPanel exposes separate body & point fields for v115 without '[96자 다듬기]' clutter
    const editorHtml = renderToStaticMarkup(
      <AxiosIssuesEditorPanel
        unitIssues={[edited]}
        onChangeUnitIssues={() => {}}
        newsPool={[]}
        cadenceLabel="주간"
      />,
    );
    expect(editorHtml).not.toContain("96자 다듬기");
    expect(editorHtml).toContain("수서역세권 신축 오피스 두 동이 준공 전 매각 절차에 들어갔습니다.");
    expect(editorHtml).toContain("수서 일대 사옥 이전 수요와 인근 임대료 흐름을 함께 살펴보십시오.");
  });
});
