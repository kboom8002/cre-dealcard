import { describe, expect, it } from "vitest";
import {
  CONFIDENCE_ATTENTION_THRESHOLD_PCT,
  evaluateDealCardConfidence,
  evaluateImConfidence,
  evaluateNewsletterIssueConfidence,
} from "@/domain/editorial/grounding-confidence";
import { projectPublicEditionContent } from "@/domain/magazine/publish-rights-gate";
import { buildSanitizedDealCardPublicSnapshot } from "@/lib/deal-card/public-snapshot";
import {
  buildAiBaselineSnapshot,
  classifyRevisionEditKind,
  extractNewsletterSlots,
  scrubRevisionTextForFlywheel,
} from "@/lib/flywheel/scrub-revision-diff";
import { buildRevisionDiffPayloads } from "@/lib/flywheel/record-revision-diffs";

describe("Phase 1 — Calibrated < 80% Confidence Engine & PII-Scrubbed Before/After Ledger", () => {
  it("V-P1-01a: calibrated confidence stays silent (>= 80%, null label) on verified multi-fact v11.5 cards and flags < 80% with zero dev jargon on suspect cards", () => {
    const verifiedCard = evaluateNewsletterIssueConfidence({
      id: "evt-banpo-22",
      title: "고속터미널역 앞 20층 업무복합건물 들어선다",
      sources: ["머니투데이 (2026-12-23)", "서울시 (2026-12-23)"],
      url: "https://news.mt.co.kr/mtview.php?no=20261223001",
      v115: {
        headlineChunks: ["고속터미널역 앞 20층 업무복합건물 들어선다"],
        kpiItems: [{ text: "지상 20층 업무복합", tone: "blue" }],
        zoneABody:
          "서울시 도시·건축공동위원회가 서초구 반포동 역세권 활성화사업 지구단위계획안을 수정가결했습니다. 지하철 3·7·9호선 환승역 인근에 지상 20층 규모 업무·근린생활 복합시설이 신축됩니다.",
        zoneBPoint: "인근 중소형 빌딩 보유자는 준공 시점의 임차 이동 수요를 미리 점검해 보십시오.",
        pointLabel: "보유 포인트",
      },
    });
    expect(verifiedCard.confidencePct).toBeGreaterThanOrEqual(CONFIDENCE_ATTENTION_THRESHOLD_PCT);
    expect(verifiedCard.needsAttention).toBe(false);
    expect(verifiedCard.attentionLabel).toBeNull();

    // 1) Curated fallback -> 45% < 80%
    const curatedCard = evaluateNewsletterIssueConfidence({
      id: "curated-eco-1",
      title: "시중은행 빌딩 담보대출 금리 완화",
      brief: "참고 예시 원고입니다.",
      isCuratedFallback: true,
      sources: ["참고 예시"],
    });
    expect(curatedCard.confidencePct).toBe(45);
    expect(curatedCard.needsAttention).toBe(true);
    expect(curatedCard.attentionLabel).toBe("확인 권장 · 참고 예시 문구");

    // 2) Single source hedged rumor -> 74% < 80%
    const rumorCard = evaluateNewsletterIssueConfidence({
      id: "evt-rumor-1",
      title: "역삼동 오피스 빌딩 약 1,200억 원에 매각 추진",
      brief:
        "업계에 따르면 역삼동 소재 중형 오피스 빌딩이 약 1,200억 원 수준에서 원매자와 협상 중인 것으로 알려졌다. 최종 매각가는 실사 결과에 따라 조정될 것으로 전해진다.",
      sources: ["단독매체"],
      url: "https://example.com/news/1",
    });
    expect(rumorCard.confidencePct).toBe(74);
    expect(rumorCard.needsAttention).toBe(true);
    expect(rumorCard.attentionLabel).toBe("확인 권장 · 단독 보도 추정치");
    // Must never contain developer jargon
    expect(rumorCard.attentionLabel).not.toMatch(/80%|confidence|score|v11\.5|SSOT/i);

    // 3) Once acknowledged by broker, attention marker disappears
    const acked = evaluateNewsletterIssueConfidence(
      {
        id: "evt-rumor-1",
        title: "역삼동 오피스 빌딩 약 1,200억 원에 매각 추진",
        brief: "협상 중인 것으로 알려졌다.",
        sources: ["단독매체"],
        url: "https://example.com/news/1",
      },
      { slotKey: "card.0", acknowledgedSlotKeys: ["card.0"] },
    );
    expect(acked.needsAttention).toBe(false);
    expect(acked.attentionLabel).toBeNull();

    // 4) DealCard & IM confidence checks
    expect(
      evaluateDealCardConfidence({
        headline: "강남 역세권 빌딩",
        price: "가격 협의",
        area: "200~300평",
        points: ["역 도보 3분", "전 층 만실"],
      }).attentionLabel,
    ).toBe("확인 권장 · 가격 미기재");

    expect(
      evaluateDealCardConfidence({
        headline: "강남 역세권 빌딩",
        price: "80억대",
        area: "규모 상세확인",
        points: ["역 도보 3분", "전 층 만실"],
      }).attentionLabel,
    ).toBe("확인 권장 · 메모 수치 일부 미기재");

    expect(
      evaluateImConfidence({
        ledgerLinked: false,
        unconfirmedRentRollCount: 2,
        askingPriceManwon: 950000,
        gfaSqm: "1200",
      }).attentionLabel,
    ).toBe("확인 권장 · 공부·임대 내역 대조 전");
  });

  it("V-P1-01b: internal _aiBaseline & _confidenceAcks are 100% stripped from public newsletter and dealcard snapshots", () => {
    const publicEdition = projectPublicEditionContent({
      headline: "공개 헤드라인",
      _aiBaseline: { capturedAtIso: "2026-12-27T00:00:00Z", engineVersion: "v11.5", slots: {} },
      _confidenceAcks: ["card.0"],
    });
    expect("_aiBaseline" in publicEdition).toBe(false);
    expect("_confidenceAcks" in publicEdition).toBe(false);

    const publicDc = buildSanitizedDealCardPublicSnapshot({
      card4: {
        headline: "서초 역세권 근생 빌딩",
        region: "서초구 서초동",
        price: "90억대",
        area: "200~300평",
        points: ["역 도보 4분", "코너 가시성 우수", "자주식 주차"],
      },
      _aiBaseline: { capturedAtIso: "2026-12-27T00:00:00Z", engineVersion: "v11.5", slots: {} },
      _confidenceAcks: ["dealcard.summary"],
    });
    expect(publicDc && "_aiBaseline" in publicDc).toBe(false);
    expect(publicDc && "_confidenceAcks" in publicDc).toBe(false);
  });

  it("V-P1-02: scrubs phones, emails, broker reg numbers, lot numbers, and private canary tokens before generating Before->After diff payloads", () => {
    const raw =
      "소유주 010-9876-5432 (owner@secret.co.kr, 등록 11560-2026-00123) 역삼동 832-7번지 및 서교동 395-12 매물 TEST-PRIVATE-991";
    const scrubbed = scrubRevisionTextForFlywheel(raw, ["김철수원장"]);
    expect(scrubbed).not.toContain("010-9876-5432");
    expect(scrubbed).not.toContain("owner@secret.co.kr");
    expect(scrubbed).not.toContain("11560-2026-00123");
    expect(scrubbed).not.toContain("832-7");
    expect(scrubbed).not.toContain("395-12");
    expect(scrubbed).not.toContain("TEST-PRIVATE-991");
    expect(scrubbed).toContain("[TEL]");
    expect(scrubbed).toContain("[EMAIL]");
    expect(scrubbed).toContain("[REG]");
    expect(scrubbed).toContain("역삼동 [LOT]");

    const initialContent = {
      headline: "강남 빌딩 매수 검토",
      briefing: "• 반포 역세권 복합개발 가결",
      unitIssues: [
        {
          id: "evt-1",
          title: "역삼동 오피스 약 1,100억 원 매각 추진",
          brief: "업계에 따르면 약 1,100억 원에 협상 중인 것으로 알려졌다.",
          sources: ["단독경제"],
          url: "https://example.com/1",
        },
        {
          id: "curated-2",
          title: "시중은행 담보대출 금리 완화",
          brief: "참고 예시 원문입니다.",
          isCuratedFallback: true,
          sources: ["참고 예시"],
        },
      ],
    };

    const baseSlots = extractNewsletterSlots(initialContent);
    const baseline = buildAiBaselineSnapshot(baseSlots, {
      cadenceOrPosture: "weekly",
      regionKey: "gbd",
    });

    // Broker fixes number in card 0 (1,100억 -> 1,250억), rewrites headline, and leaves <80% card 1 untouched on publish
    const editedContent = {
      ...initialContent,
      headline: "수서·반포 대형 개발 속 강남 중소형 빌딩 수지 점검",
      unitIssues: [
        {
          ...initialContent.unitIssues[0],
          brief: "공시에 따르면 최종 매각가는 1,250억 원으로 확정됐다. 문의 010-1234-5678.",
        },
        initialContent.unitIssues[1],
      ],
    };
    const finalSlots = extractNewsletterSlots(editedContent);
    const rows = buildRevisionDiffPayloads({
      brokerUserId: "11111111-2222-3333-4444-555555555555",
      surface: "newsletter",
      entityId: "ed-uuid-1",
      baseline,
      currentSlots: finalSlots,
      editOrigin: "publish",
    });

    const headlineDiff = rows.find((r) => r.slot_key === "cover.headline");
    expect(headlineDiff?.edit_kind).toBe("headline_hook");

    const bodyDiff = rows.find((r) => r.slot_key === "card.0.body");
    expect(bodyDiff?.edit_kind).toBe("number_fix");
    expect(bodyDiff?.after_text_scrubbed).not.toContain("010-1234-5678");
    expect(bodyDiff?.after_text_scrubbed).toContain("[TEL]");

    // Unedited <80% curated card slots are recorded as 'verified_without_edit' on publish for calibration denominator!
    const lowConfVerified = rows.find((r) => r.slot_key === "card.1.body");
    expect(lowConfVerified?.edit_kind).toBe("verified_without_edit");
    expect(lowConfVerified?.confidence_pct).toBe(45);

    expect(classifyRevisionEditKind("기존 문장입니다.", "다듬은 문장입니다.", "card.0.body")).toBe(
      "tone_polish",
    );
  });
});
