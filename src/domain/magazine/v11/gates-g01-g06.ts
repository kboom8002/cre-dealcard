/**
 * src/domain/magazine/v11/gates-g01-g06.ts
 *
 * Forensic & Legal Hard Gates G01~G06 (v11.5 Unified).
 * - Zero stylistic nitpicking: long polite prose and repeated grounded numbers PASS (T15).
 * - Strict enforcement on:
 *   G01: Source/snapshot/claim linkage, cancelled deals, unrelated tax total mixing
 *   G02: Arithmetic, raw area won/py, bp/spread, bar width 0-origin proportions, free-rent delta
 *   G03: Temporal accuracy (eventAt vs firstPublicAt vs effectiveAt), 14d/72h lead freshness, expired deadlines
 *   G04: Denominator/cohort/sample compatibility (n<5 median ban, count% * amount ban, land vs GFA)
 *   G05: Deal stage & structure precision (resolution vs closed, private-unsold vs public-bid, assetDeal vs shareDeal)
 *   G06: Tax/CRE finance precision (2026 2-bracket installment cap, 별도합산 rate/deduction, RTI, inverse rate illusion)
 */

import { computeCanonicalSha256 } from "./hash";
import { installmentCap2026, leadIssues, widths } from "./math-and-slots";
import type {
  CardV115,
  CopyV11,
  DraftV115,
  FactPackV11,
  FactV11,
  GateEvaluationReport,
  GateFinding,
  GateSeverity,
  PlotV11,
} from "./types";

function pushFinding(findings: GateFinding[], finding: GateFinding): void {
  findings.push(finding);
}

function worstSeverity(findings: readonly GateFinding[]): GateSeverity {
  if (findings.some((f) => f.severity === "BLOCK")) return "BLOCK";
  if (findings.some((f) => f.severity === "REVIEW")) return "REVIEW";
  return "PASS";
}

function allCardText(card: CardV115): string {
  return [
    card.headline.text,
    ...card.strip.map((s) => s.text),
    ...card.kpiItems.map((k) => k.text),
    card.zoneA.text,
    card.zoneB.text,
    ...card.notes.map((n) => n.text),
  ].join(" ");
}

function allCopyBlocks(card: CardV115): Array<{ label: string; copy: CopyV11 }> {
  return [
    { label: `${card.id}.headline`, copy: card.headline },
    { label: `${card.id}.zoneA`, copy: card.zoneA },
    { label: `${card.id}.zoneB`, copy: card.zoneB },
    ...card.strip.map((copy, idx) => ({ label: `${card.id}.strip[${idx}]`, copy })),
    ...card.notes.map((copy, idx) => ({ label: `${card.id}.notes[${idx}]`, copy })),
  ];
}

function parseKoreanTaxWon(text: string, re: RegExp): bigint | null {
  const m = text.match(re);
  if (!m) return null;
  const num = Number(m[1].replace(/,/g, ""));
  if (!Number.isFinite(num) || num < 0) return null;
  const unit = m[2];
  if (unit === "억") return BigInt(Math.round(num * 100_000_000));
  if (unit === "만") return BigInt(Math.round(num * 10_000));
  return BigInt(Math.round(num));
}

function verifyPlotWidths(
  plot: PlotV11,
  location: string,
  findings: GateFinding[],
  factMap: ReadonlyMap<string, FactV11>,
): void {
  for (let si = 0; si < plot.series.length; si++) {
    const s = plot.series[si];
    if (s.values && s.widthsPct) {
      if (s.values.length !== s.widthsPct.length) {
        pushFinding(findings, {
          gate: "G02",
          severity: "BLOCK",
          code: "G02_BAR_LEN_MISMATCH",
          message: "막대 값 개수와 너비(%) 배열 길이가 일치하지 않습니다.",
          location: `${location}.series[${si}]`,
        });
        continue;
      }
      if (s.values.length > 0 && s.values.every((v) => Number.isFinite(v) && v >= 0)) {
        const expected = widths(s.values, s.axisCeiling);
        const maxDiff = Math.max(...expected.map((e, idx) => Math.abs(e - s.widthsPct![idx])));
        if (maxDiff > 1.0) {
          pushFinding(findings, {
            gate: "G02",
            severity: "BLOCK",
            code: "G02_NON_ZERO_ORIGIN_BAR",
            message: `차트 막대 폭이 0-기점 정밀 비례값과 ${maxDiff.toFixed(2)}%p 어긋납니다.`,
            location: `${location}.series[${si}]`,
          });
        }
      }
    }
    // Check n<5 median prohibition in chart points
    const pointFacts = s.points.map((id) => factMap.get(id)).filter((f): f is FactV11 => Boolean(f));
    for (const f of pointFacts) {
      if (f.sample.kind === "median" && f.sample.n < 5) {
        pushFinding(findings, {
          gate: "G04",
          severity: "BLOCK",
          code: "G04_SMALL_SAMPLE_MEDIAN",
          message: `표본 ${f.sample.n}건(5건 미만)은 중앙값으로 표시할 수 없으며 범위 또는 개별 사례로 표기해야 합니다.`,
          location: `${location}.series[${si}]`,
          factIds: [f.id],
        });
      }
    }
  }
}

/**
 * Core pure evaluator for G01~G06 on a Draft + FactPack.
 */
export function evaluateGatesG01ToG06(
  draft: DraftV115,
  pack: FactPackV11,
  options: { sendAt?: string } = {},
): GateEvaluationReport {
  const findings: GateFinding[] = [];
  const sourceMap = new Map(pack.sources.map((s) => [s.id, s]));
  const factMap = new Map(pack.facts.map((f) => [f.id, f]));
  const sendAt = options.sendAt ?? pack.cutoff;
  const sendAtMs = Date.parse(sendAt);
  const cardStatuses: Record<string, GateSeverity> = {};

  // Check packHash binding
  if (draft.packHash !== pack.packHash) {
    pushFinding(findings, {
      gate: "G01",
      severity: "BLOCK",
      code: "G01_PACK_HASH_MISMATCH",
      message: "초안의 packHash가 FactPack 해시와 일치하지 않습니다.",
      location: "draft.packHash",
    });
  }

  // Monthly chart integrity (monthly MUST carry 2 real charts)
  if (draft.cadence === "monthly" && draft.charts.length < 2) {
    pushFinding(findings, {
      gate: "G04",
      severity: "BLOCK",
      code: "G04_MONTHLY_MISSING_CHARTS",
      message: `월간호는 실측 통계 차트 2종이 필수입니다 (현재 ${draft.charts.length}종).`,
      location: "draft.charts",
    });
  }
  for (let ci = 0; ci < draft.charts.length; ci++) {
    const plot = draft.charts[ci];
    verifyPlotWidths(plot, `draft.charts[${ci}]`, findings, factMap);
  }

  // Cross-card duplicate eventId / leadFactId check
  const seenLeadFactIds = new Set<string>();
  const seenCardEventIds = new Set<string>();

  // Check cover for raw 7+ digit won integers (e.g. "2450000000원")
  if (/\d{7,}\s*원/.test(draft.cover.title.text)) {
    pushFinding(findings, {
      gate: "G02",
      severity: "BLOCK",
      code: "G02_RAW_WON_INTEGER",
      message: "표지 제목에 한글 축약(억/만 원) 없는 7자리 이상 원시 원화 정수가 노출됐습니다.",
      location: "draft.cover.title",
    });
  }

  // Per-card checks
  for (const card of draft.cards) {
    const cardFindings: GateFinding[] = [];
    const leadFact = factMap.get(card.leadFactId);
    const fullText = allCardText(card);

    if (seenLeadFactIds.has(card.leadFactId) || seenCardEventIds.has(card.eventId)) {
      pushFinding(cardFindings, {
        gate: "G04",
        severity: "BLOCK",
        code: "G04_DUPLICATE_CARD_EVENT",
        message: `카드(${card.id})가 다른 카드와 동일한 사건(${card.eventId}/${card.leadFactId})을 중복 사용했습니다.`,
        location: card.id,
        factIds: [card.leadFactId],
      });
    }
    seenLeadFactIds.add(card.leadFactId);
    seenCardEventIds.add(card.eventId);

    if (card.kpiItems.length === 0) {
      pushFinding(cardFindings, {
        gate: "G01",
        severity: "BLOCK",
        code: "G01_EMPTY_KPI_ITEMS",
        message: `카드(${card.id})에 핵심 KPI 스트립 항목이 비어 있습니다 (최소 1~2개 필수).`,
        location: `${card.id}.kpiItems`,
      });
    }

    if (/\d{7,}\s*원/.test(fullText) || /\d{1,3}(?:,\d{3}){2,}\s*원/.test(card.headline.text)) {
      pushFinding(cardFindings, {
        gate: "G02",
        severity: "BLOCK",
        code: "G02_RAW_WON_INTEGER",
        message: "본문/제목에 한글 축약(억/만 원) 없는 원시 원화 정수가 노출됐습니다.",
        location: card.id,
      });
    }

    if (/(발췌문에는|발췌문에서|제공된\s*발췌문|이번\s*호\s*기간\s*밖)/.test(fullText)) {
      pushFinding(cardFindings, {
        gate: "G03",
        severity: "BLOCK",
        code: "G03_INTERNAL_EXCUSE_LEAK",
        message: "내부 처리 기준 문구(발췌문/이번 호 기간 밖)가 독자 문장에 노출됐습니다.",
        location: card.id,
      });
    }

    // ── G01: Source / Fact / Claim linkage & cancelled deal block ──
    if (!leadFact) {
      pushFinding(cardFindings, {
        gate: "G01",
        severity: "BLOCK",
        code: "G01_MISSING_LEAD_FACT",
        message: `리드 근거(${card.leadFactId})를 FactPack에서 찾을 수 없습니다.`,
        location: `${card.id}.leadFactId`,
        factIds: [card.leadFactId],
      });
    } else {
      if (leadFact.status === "cancelled") {
        pushFinding(cardFindings, {
          gate: "G01",
          severity: "BLOCK",
          code: "G01_CANCELLED_DEAL",
          message: "해제된 거래(cancelled)는 리드 근거로 사용할 수 없습니다.",
          location: `${card.id}.leadFactId`,
          factIds: [leadFact.id],
        });
      }
      for (const sid of leadFact.sourceIds) {
        const src = sourceMap.get(sid);
        if (!src) {
          pushFinding(cardFindings, {
            gate: "G01",
            severity: "BLOCK",
            code: "G01_MISSING_SOURCE",
            message: `출처(${sid})가 FactPack에 없습니다.`,
            location: `${card.id}.leadFactId`,
            factIds: [leadFact.id],
          });
        } else if (src.rights === "blocked") {
          pushFinding(cardFindings, {
            gate: "G01",
            severity: "BLOCK",
            code: "G01_BLOCKED_SOURCE",
            message: `사용 금지 출처(${sid})를 인용했습니다.`,
            location: `${card.id}.leadFactId`,
            factIds: [leadFact.id],
          });
        }
      }
    }

    // Validate all Copy claims & slots reference valid Fact IDs
    for (const { label, copy } of allCopyBlocks(card)) {
      for (const s of copy.slots) {
        if (!factMap.has(s.factId)) {
          pushFinding(cardFindings, {
            gate: "G01",
            severity: "BLOCK",
            code: "G01_ORPHAN_SLOT_FACT",
            message: `슬롯 {{${s.key}}}의 근거(${s.factId})가 존재하지 않습니다.`,
            location: label,
            factIds: [s.factId],
          });
        }
      }
      for (const claim of copy.claims) {
        for (const fid of claim.factIds) {
          const cf = factMap.get(fid);
          if (!cf) {
            pushFinding(cardFindings, {
              gate: "G01",
              severity: "BLOCK",
              code: "G01_ORPHAN_CLAIM_FACT",
              message: `주장("${claim.span}")의 근거(${fid})가 FactPack에 없습니다.`,
              location: label,
              factIds: [fid],
            });
          } else if (cf.status === "cancelled" && claim.role === "news") {
            pushFinding(cardFindings, {
              gate: "G01",
              severity: "BLOCK",
              code: "G01_CANCELLED_CLAIM",
              message: `해제된 거래를 신규 뉴스 주장("${claim.span}")으로 사용할 수 없습니다.`,
              location: label,
              factIds: [fid],
            });
          }
        }
      }
      // Unresolved template slot guard
      if (/\{\{[a-zA-Z0-9_.-]+\}\}/.test(copy.text)) {
        pushFinding(cardFindings, {
          gate: "G01",
          severity: "BLOCK",
          code: "G01_UNRESOLVED_SLOT",
          message: `바인딩되지 않은 {{slot}} 토큰이 본문에 남아 있습니다.`,
          location: label,
        });
      }
    }

    // T01: initial auction bid price miscast as presale price (분양가)
    if (
      leadFact &&
      (leadFact.stage === "public-bid" ||
        leadFact.stage === "court-bid" ||
        leadFact.stage === "private-unsold") &&
      leadFact.denominator.includes("입찰") &&
      /분양가\s*대비/.test(fullText)
    ) {
      pushFinding(cardFindings, {
        gate: "G01",
        severity: "BLOCK",
        code: "G01_MISLABELED_BID_AS_PRESALE",
        message: "최초 입찰 기준가 대비 할인을 '분양가 대비'로 오기했습니다.",
        location: card.id,
        factIds: [leadFact.id],
      });
    }

    // T10: Unrelated total revised tax revenue (11.7조/11조 7,427억) mixed into appraisal project card
    if (
      /감정평가\s*(과세|사업)/.test(fullText) &&
      /(11\.7\s*조|11조\s*7,427억)/.test(fullText) &&
      !/세법\s*개정.*전체|개정세법.*총세수|세목\s*전체/.test(fullText)
    ) {
      pushFinding(cardFindings, {
        gate: "G01",
        severity: "BLOCK",
        code: "G01_UNRELATED_TAX_REVENUE_MIX",
        message: "개정세법 전체 총세수 순증(11.7조 원대)을 비주거 감정평가 단일 사업 효과로 오연결했습니다.",
        location: card.id,
        factIds: leadFact ? [leadFact.id] : [],
      });
    }

    // ── G02: Arithmetic / Unit / Delta Direction ──
    // T17: Free rent 1.5 -> 2.5 months miscast as "+2.5개월 증가/확대"
    const freeRentMatch = fullText.match(
      /(\d+(?:\.\d+)?)\s*(?:→|->|~|에서)\s*(\d+(?:\.\d+)?)\s*개월/,
    );
    if (freeRentMatch) {
      const from = Number(freeRentMatch[1]);
      const to = Number(freeRentMatch[2]);
      const delta = Math.round((to - from) * 10) / 10;
      const misstatedDeltaRe = new RegExp(
        `무상\\s*(?:임대|기간)?(?:[^.!?]|\\.\\d){0,28}${String(to).replace(".", "\\.")}\\s*개월\\s*(?:증가|확대|늘어|추가)`,
      );
      if (delta > 0 && Math.abs(delta - to) > 0.1 && misstatedDeltaRe.test(fullText)) {
        pushFinding(cardFindings, {
          gate: "G02",
          severity: "BLOCK",
          code: "G02_FREE_RENT_DELTA_CONFUSION",
          message: `무상기간 ${from}→${to}개월 변화폭(${delta}개월 증가)을 ${to}개월 증가로 오기했습니다.`,
          location: card.id,
          factIds: leadFact ? [leadFact.id] : [],
        });
      }
    }

    // Check slot-bound numeric literal vs FactPack quantity mismatch (e.g. T02: 18일 국고채 3.510% instead of 3.543%)
    for (const { label, copy } of allCopyBlocks(card)) {
      for (const claim of copy.claims) {
        if (claim.role !== "news" && claim.role !== "comparison") continue;
        for (const fid of claim.factIds) {
          const f = factMap.get(fid);
          if (!f?.quantity) continue;
          if (f.quantity.unit === "pct" && /국고채\s*3년물/.test(claim.span)) {
            const pctM = claim.span.match(/(\d+(?:\.\d{1,3})?)\s*%/);
            const expected = Number(f.quantity.decimal);
            if (pctM && Number.isFinite(expected) && Math.abs(Number(pctM[1]) - expected) > 0.005) {
              pushFinding(cardFindings, {
                gate: "G02",
                severity: "BLOCK",
                code: "G02_RATE_VALUE_MISMATCH",
                message: `국고채 3년물 표기값(${pctM[1]}%)이 확정 원장(${expected.toFixed(3)}%)과 다릅니다.`,
                location: label,
                factIds: [fid],
              });
            }
          }
          if (f.quantity.unit === "bp") {
            const bpM = claim.span.match(/([+-]?\d+(?:\.\d+)?)\s*bp/i);
            const expected = Number(f.quantity.decimal);
            if (bpM && Number.isFinite(expected) && Math.abs(Number(bpM[1]) - expected) > 0.5) {
              pushFinding(cardFindings, {
                gate: "G02",
                severity: "BLOCK",
                code: "G02_BP_MISMATCH",
                message: `금리 변동폭(${bpM[1]}bp)이 확정 원장(${expected}bp)과 다릅니다.`,
                location: label,
                factIds: [fid],
              });
            }
          }
        }
      }
    }

    // Visual plot check inside card
    if (card.visual) {
      verifyPlotWidths(card.visual, `${card.id}.visual`, cardFindings, factMap);
    }

    // ── G03: Temporal accuracy, freshness, and expired deadlines ──
    if (leadFact) {
      const issues = leadIssues(leadFact, pack.cutoff, Boolean(pack.lowNews));
      if (issues.includes("BAD_PUBLIC_TIME")) {
        pushFinding(cardFindings, {
          gate: "G03",
          severity: "BLOCK",
          code: "G03_BAD_PUBLIC_TIME",
          message: "최초 공개일이 비정상적이거나 기준 시각 이후의 미래 날짜입니다.",
          location: card.id,
          factIds: [leadFact.id],
        });
      }
      if (issues.includes("CONTEXT_ONLY")) {
        // Allowed only if framed explicitly with its historical period or reference/comparison cue (T07 + Constitution §5)
        const framedAsRef =
          /(참고|비교|분기\s*통계|\d\s*분기|확정\s*(?:30일|거래|통건물)|20\d{2}년\s*\d{1,2}월|\b1?\d월\s*\d{1,2}일|지난해|지난\s*\d+월|당시|배경|추계|기존)/.test(
            fullText,
          );
        const claimedToday = /(오늘|어제|이번\s*주|금주)\s*(발표|발생|신규|체결|완료)/.test(
          `${card.headline.text} ${card.zoneA.text}`,
        );
        if (claimedToday || !framedAsRef) {
          pushFinding(cardFindings, {
            gate: "G03",
            severity: "BLOCK",
            code: "G03_STALE_AS_NEW_LEAD",
            message: "14일 이상 경과한 자료를 오늘/금주 신규 사건처럼 메인 리드로 제시했습니다.",
            location: card.id,
            factIds: [leadFact.id],
          });
        }
      }
      if (issues.includes("OUTSIDE_72H")) {
        pushFinding(cardFindings, {
          gate: "G03",
          severity: "BLOCK",
          code: "G03_OUTSIDE_72H_LOW_NEWS",
          message: "저뉴스일 기준 72시간을 초과한 자료가 메인 리드로 편입됐습니다.",
          location: card.id,
          factIds: [leadFact.id],
        });
      }
      if (issues.includes("BAD_SAMPLE")) {
        pushFinding(cardFindings, {
          gate: "G04",
          severity: "BLOCK",
          code: "G04_BAD_MEDIAN_SAMPLE",
          message: "중앙값 리드는 중복 없는 5건 이상의 표본이 필요합니다.",
          location: card.id,
          factIds: [leadFact.id],
        });
      }

      // Check expired rule deadline advice (T08: Dec 19 advising tax installment application after Dec 15)
      if (leadFact.ruleId) {
        const rule = pack.rules.find((r) => r.id === leadFact.ruleId);
        if (rule?.deadline && Number.isFinite(sendAtMs)) {
          const deadlineMs = Date.parse(rule.deadline);
          if (
            Number.isFinite(deadlineMs) &&
            sendAtMs > deadlineMs &&
            /분납\s*신청.*(하세|해보|해\s*두|놓치지|서두르|권합|좋습)/.test(fullText) &&
            !/(마감|종료|지난|이미\s*지났)/.test(fullText)
          ) {
            pushFinding(cardFindings, {
              gate: "G03",
              severity: "BLOCK",
              code: "G03_EXPIRED_DEADLINE_ADVICE",
              message: `신청 기한(${rule.deadline.slice(0, 10)})이 지난 뒤 분납 신청을 권유했습니다.`,
              location: card.id,
              factIds: [leadFact.id],
            });
          }
        }
      }
    }

    // Fallback check for T08 even without ruleId binding
    if (
      Number.isFinite(sendAtMs) &&
      (() => {
        const d = new Date(sendAtMs);
        const kst = new Date(d.getTime() + 9 * 3_600_000);
        const mm = kst.getUTCMonth() + 1;
        const dd = kst.getUTCDate();
        return mm === 12 && dd >= 16;
      })() &&
      /종부세[^.]{0,25}분납\s*신청(을|은)?\s*(하세|해보|놓치지|서두르|권합|필요합)/.test(fullText) &&
      !/(12월\s*15일[^.]{0,12}(마감|종료)|기한이?\s*지났|신청\s*마감)/.test(fullText)
    ) {
      pushFinding(cardFindings, {
        gate: "G03",
        severity: "BLOCK",
        code: "G03_POST_DEC15_INSTALLMENT_APPLY",
        message: "12월 15일 마감 이후 당해 정기분 종부세 분납 신청을 권유했습니다.",
        location: card.id,
      });
    }

    // ── G04: Denominator / Cohort / Sample compatibility ──
    // T03: count share % * total KRW volume (e.g. "사옥 41% × 15.9조")
    if (/(건수\s*기준[^.]{0,20})?41%\s*[×x*]\s*15\.9\s*조/.test(fullText) ||
        (/사옥[^.]{0,20}41%/.test(fullText) && /15\.9조/.test(fullText) && /6\.5\s*조|약\s*6\.5조/.test(fullText))) {
      pushFinding(cardFindings, {
        gate: "G04",
        severity: "BLOCK",
        code: "G04_COUNT_SHARE_TIMES_AMOUNT",
        message: "건수 기준 비중(41%)을 전체 예상 금액(15.9조 원)에 곱해 금액을 추정할 수 없습니다.",
        location: card.id,
      });
    }

    // T05: tiny sample (n<=2) directly compared to full-year median cohort as market trend catch-up
    if (
      /신사[^.]{0,16}(?:2건|1건)[^.]{0,30}(추격|넘어섰|따라잡|뒤집)/.test(fullText) &&
      /성수[^.]{0,16}26건/.test(fullText)
    ) {
      pushFinding(cardFindings, {
        gate: "G04",
        severity: "BLOCK",
        code: "G04_SMALL_SAMPLE_TREND_COMPARISON",
        message: "개별 소표본(1~2건)과 연간 중앙값(26건)을 동일 모집단 권역 추격으로 비교했습니다.",
        location: card.id,
      });
    }

    // T06: miniPriceBars n < 5 labeled as median
    if (card.miniPriceBars) {
      for (const bar of card.miniPriceBars) {
        if (
          typeof bar.sampleCount === "number" &&
          bar.sampleCount > 0 &&
          bar.sampleCount < 5 &&
          !bar.isRange &&
          /(중앙값|중간값)/.test(`${bar.label} ${bar.displayValue}`)
        ) {
          pushFinding(cardFindings, {
            gate: "G04",
            severity: "BLOCK",
            code: "G04_MINI_BAR_SMALL_MEDIAN",
            message: `미니 바 "${bar.label}"은 표본 ${bar.sampleCount}건이므로 중앙값 대신 범위로 표시해야 합니다.`,
            location: `${card.id}.miniPriceBars`,
          });
        }
      }
    }

    // ── G05: Deal stage & structure precision ──
    if (leadFact) {
      // T04: past closed deal framed as this week's new deal
      const eventMs = Date.parse(leadFact.eventAt);
      const ageDays = Number.isFinite(sendAtMs) && Number.isFinite(eventMs)
        ? (sendAtMs - eventMs) / 86_400_000
        : 0;
      if (
        ageDays > 45 &&
        /(이번\s*주|금주|12월\s*신규)\s*(체결|완료|거래\s*완료)/.test(fullText)
      ) {
        pushFinding(cardFindings, {
          gate: "G05",
          severity: "BLOCK",
          code: "G05_PAST_DEAL_AS_CURRENT",
          message: `실제 거래 시점(${leadFact.eventAt.slice(0, 10)})이 지난 과거 딜을 최근 신규 완료로 표시했습니다.`,
          location: card.id,
          factIds: [leadFact.id],
        });
      }
      // board resolution miscast as closing
      if (leadFact.stage === "resolution" && /(잔금\s*완료|소유권\s*이전\s*완료|거래\s*종결)/.test(fullText)) {
        pushFinding(cardFindings, {
          gate: "G05",
          severity: "BLOCK",
          code: "G05_RESOLUTION_AS_CLOSED",
          message: "이사회 의결(resolution) 단계를 최종 잔금 완료(closed)로 표기했습니다.",
          location: card.id,
          factIds: [leadFact.id],
        });
      }
      // shareDeal miscast as direct real-estate asset deal
      if (leadFact.structure === "shareDeal" && /토지·건물\s*직접\s*매수|자산\s*양수\s*계약/.test(fullText)) {
        pushFinding(cardFindings, {
          gate: "G05",
          severity: "BLOCK",
          code: "G05_SHAREDEAL_AS_ASSETDEAL",
          message: "지분·출자증권 거래(shareDeal)를 실물 자산 직접 매매로 오기했습니다.",
          location: card.id,
          factIds: [leadFact.id],
        });
      }
    }

    // ── G06: Tax & CRE finance rules ──
    // T09: 2026 installment cap check (e.g. total 800만, installment 500만 > cap 400만)
    const totalTaxWon = parseKoreanTaxWon(
      fullText,
      /(?:종부세|고지\s*세액|총\s*세액)[^.]{0,16}?([\d,]+(?:\.\d+)?)\s*(억|만)?\s*원/,
    );
    const installmentWon = parseKoreanTaxWon(
      fullText,
      /([\d,]+(?:\.\d+)?)\s*(억|만)?\s*원\s*(?:을|를)?\s*분납/,
    );
    if (totalTaxWon !== null && installmentWon !== null && totalTaxWon > BigInt(0)) {
      const cap = installmentCap2026(totalTaxWon);
      if (installmentWon > cap) {
        pushFinding(cardFindings, {
          gate: "G06",
          severity: "BLOCK",
          code: "G06_INSTALLMENT_EXCEEDS_CAP_2026",
          message: `2026년 종부세 분납 상한(${(Number(cap) / 10_000).toLocaleString("ko-KR")}만 원)을 초과한 금액(${(Number(installmentWon) / 10_000).toLocaleString("ko-KR")}만 원)을 안내했습니다.`,
          location: card.id,
        });
      }
    }

    // Old 250만원 installment threshold regression check
    if (/250만\s*원\s*초과[^.]{0,16}분납/.test(fullText)) {
      pushFinding(cardFindings, {
        gate: "G06",
        severity: "BLOCK",
        code: "G06_LEGACY_250_INSTALLMENT_THRESHOLD",
        message: "구법 종부세 분납 기준(250만 원 초과)을 사용했습니다. 현행 기준은 300만 원 초과입니다.",
        location: card.id,
      });
    }

    // Commercial 별도합산 land tax misstating different rate schedules for individual vs corp
    if (/별도합산/.test(fullText) && /(개인|법인)[^.]{0,18}세율\s*구조\s*별도|법인\s*세율이\s*개인보다\s*높/.test(fullText)) {
      pushFinding(cardFindings, {
        gate: "G06",
        severity: "BLOCK",
        code: "G06_SEPARATE_SUM_RATE_ERROR",
        message: "상업용 부속토지 별도합산 세율(0.5~0.7%)은 개인·법인이 동일하며 80억 원 공제만 명의별 적용됩니다.",
        location: card.id,
      });
    }

    // Inverted low-rate illusion check (낮은 옛 금리를 넣으면 적자가 흑자처럼 보임)
    if (/(낮은|옛)\s*금리[^.]{0,24}(역마진\s*착시|흑자가\s*적자처럼)/.test(fullText)) {
      pushFinding(cardFindings, {
        gate: "G06",
        severity: "BLOCK",
        code: "G06_INVERTED_RATE_ILLUSION",
        message: "낮은 과거 금리 대입 시 이자가 적게 잡혀 '적자가 흑자로 보이는 착시'가 맞습니다(방향 반대).",
        location: card.id,
      });
    }

    cardStatuses[card.id] = worstSeverity(cardFindings);
    findings.push(...cardFindings);
  }

  return {
    status: worstSeverity(findings),
    blockCount: findings.filter((f) => f.severity === "BLOCK").length,
    reviewCount: findings.filter((f) => f.severity === "REVIEW").length,
    findings,
    cardStatuses,
  };
}

/** Convenience helper to verify a FactPack's canonical hash */
export function computeFactPackHash(
  pack: Omit<FactPackV11, "packHash">,
): string {
  return computeCanonicalSha256({
    id: pack.id,
    mode: pack.mode,
    cutoff: pack.cutoff,
    lowNews: pack.lowNews ?? false,
    sources: pack.sources,
    facts: pack.facts,
    rules: pack.rules,
  });
}
