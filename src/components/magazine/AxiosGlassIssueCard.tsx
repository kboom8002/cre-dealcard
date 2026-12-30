/**
 * src/components/magazine/AxiosGlassIssueCard.tsx
 *
 * 뉴스레터 핵심 이슈 5선 — SOTA 루미너스 글래스모피즘 카드뉴스 포스트잇 (에디터 미리보기 · 고객 뷰어 공용 SSOT)
 *  - Apple News+ · Toss Securities · Axios AM · Radix Color Scale(Step 1~3 표면 + Step 11~12 잉크) 기반 설계:
 *    1) 고명도(L* 95~98) 파스텔 오로라 메시 그래디언트 + 반투명 프로스티드 글래스 패널(backdrop-blur-xl) + 스페큘러 상단 림
 *    2) 짙은 슬레이트 잉크(#0F172A 제목 15:1+, #1E293B 해설 12:1+) + 미세 화이트 레터프레스 섀도로 WCAG AAA 시인성 및 노안·난시 빛번짐(Halation) 제로 달성
 *    3) .broker-paper-theme(라이트 워크스페이스) 및 .dark(공개 뷰어) 양쪽 테마 캐스케이드 충돌 원천 차단(명시적 인라인 잉크 토큰 바인딩)
 *  - 제목 36자 · 해설 48자 카피 예산(issue-clustering SSOT)으로 생성하고,
 *    렌더링은 line-clamp/truncate 없이 자연 줄바꿈(break-keep)만 허용해 "잘리는 글 0건"을 보장
 */
import React from "react";
import { KoreanSafeText } from "@/components/common/KoreanSafeText";
import {
  PreviewConfidenceBanner,
  PreviewInlineEditableText,
} from "@/components/workspace/preview-sync";
import type { RevisionFeedbackTag } from "@/lib/flywheel/scrub-revision-diff";
import {
  AXIOS_BRIEF_MAX_CHARS,
  AXIOS_TITLE_MAX_CHARS,
  POST_IT_TONE_META,
} from "@/domain/magazine/issue-clustering";
import type { PostItTone } from "@/domain/magazine/types";
import type { V115IssueCardViewModel } from "@/domain/magazine/v11/types";
import { applyWordJoinerGuard, widths } from "@/domain/magazine/v11/math-and-slots";
import { findUnitNumberDivergence } from "@/lib/magazine/issue-reconcile";

export type AxiosGlassCardSize = "preview" | "viewer";

export interface AxiosGlassIssueCardProps {
  index: number;
  tone: PostItTone;
  title: string;
  subtitle?: string;
  bullets?: readonly string[];
  brief: string;
  /** 3칸 Bottom-Up 정본 (pb_advisory_6070): 무슨 일 / 매수자·건물주에게는 / 확인할 것 */
  what?: string;
  meaning?: string;
  check?: string;
  /** 독자 역할 (owner면 '건물주님께는:', buyer면 '매수자에게는:') */
  audienceRole?: "owner" | "buyer";
  /** 원문 발행일 YYYY-MM-DD */
  publishedAtYmd?: string;
  /** 어절 절삭 없는 정본 본문 */
  canonicalBody?: string;
  size?: AxiosGlassCardSize;
  channelEmoji?: string;
  channelLabel?: string;
  sentimentSymbol?: string;
  sentimentLabel?: string;
  topic?: string;
  source?: string;
  safeUrl?: string | null;
  clusterCount?: number;
  cardTestId?: string;
  titleTestId?: string;
  briefTestId?: string;
  channelBadgeTestId?: string;
  /** 제목 태그 (에디터 미리보기 h4 / 고객 뷰어 h3) */
  titleAs?: "h3" | "h4";
  /** v11.5 Unified 전용 렌더링 슬롯 (있으면 2-Zone + 3px 좌측바 KPI + 미니 단가 바 레이아웃으로 렌더) */
  v115?: V115IssueCardViewModel;
  /** 중개인 미리보기 전용(size === 'preview'): < 80% 확인 권장 라벨 */
  confidenceSlotKey?: string;
  confidenceAttentionLabel?: string | null;
  onAcknowledgeConfidence?: (slotKey: string, feedbackTag?: RevisionFeedbackTag) => void;
  /** 중개인 미리보기 전용(size === 'preview'): 지면 인라인 수정 콜백 */
  onInlineEditIssue?: (
    field: "title" | "subtitle" | "body" | "point",
    nextValue: string,
    meta: { beforeBaseline: string },
  ) => void;
}

const SIZE_CLASS: Record<AxiosGlassCardSize, { pad: string; title: string; brief: string; chip: string }> = {
  // 에디터 미리보기: rem 비례 스케일링(text-sm)으로 시니어 큰 글씨(xlarge 21px)까지 15px+ 보장
  preview: {
    pad: "p-4",
    title: "text-lg leading-[1.42]",
    brief: "text-sm leading-[1.6]",
    chip: "text-sm",
  },
  // 고객 뷰어: --reader-font-size 및 rem(21px 시니어 확대) 연동 비례 스케일링으로 제목 > 핵심숫자 > 본문 위계 영구 고정
  viewer: {
    pad: "p-4 sm:p-5 lg:p-6",
    title: "text-[max(18.5px,1.18rem)] sm:text-[max(20px,1.22rem)] lg:text-[23px] leading-[1.36]",
    brief: "text-[15.5px] lg:text-[18px] leading-[1.62]",
    chip: "text-[14px]",
  },
};

// 밝은 프로스티드 글래스 위 짙은 잉크의 광학 선명도를 높이는 미세 화이트 스페큘러 레터프레스 효과
const TITLE_TEXT_SHADOW = "0 1px 0 rgba(255, 255, 255, 0.88)";
const BRIEF_TEXT_SHADOW = "0 1px 0 rgba(255, 255, 255, 0.72)";

export function AxiosGlassIssueCard({
  index,
  tone,
  title,
  subtitle,
  bullets,
  brief,
  what,
  meaning,
  check,
  audienceRole,
  canonicalBody,
  size = "viewer",
  channelEmoji,
  channelLabel,
  sentimentSymbol: _sentimentSymbol,
  sentimentLabel: _sentimentLabel,
  topic,
  source,
  safeUrl,
  clusterCount: _clusterCount,
  cardTestId,
  titleTestId,
  briefTestId,
  channelBadgeTestId,
  titleAs = "h3",
  v115,
  confidenceSlotKey,
  confidenceAttentionLabel = null,
  onAcknowledgeConfidence,
  onInlineEditIssue,
}: AxiosGlassIssueCardProps) {
  const isBrokerPreviewEditable = size === "preview" && Boolean(onInlineEditIssue);
  const showBrokerConfidenceBanner =
    size === "preview" && Boolean(confidenceAttentionLabel && confidenceSlotKey);
  const meta = POST_IT_TONE_META[tone] ?? POST_IT_TONE_META.amber;
  const s = SIZE_CLASS[size];
  const TitleTag = titleAs;
  const categoryText = channelLabel?.trim() || topic?.trim() || "";
  const indexBadgeSuffix = Number.isFinite(index) ? ` ${String(index + 1).padStart(2, "0")}` : "";
  const rawCleanSource =
    source && source.trim() && source.trim() !== "AI 클러스터링 종합"
      ? source.trim()
      : "";
  const cleanSource = rawCleanSource
    .replace(/^경제·업계\s*보도\s*외\s*\d+곳$/, "업계 보도 외")
    .replace(/^경제·업계\s*보도$/, "업계 보도");

  // ── v11.5 Unified Card Render Path (2-Zone + 3px left-bar KPI + .hl balanced headline) ──
  if (v115) {
    const kpiBorderColor = (kTone: string) =>
      kTone === "red"
        ? "#b91c1c"
        : kTone === "blue"
          ? "#0369a1"
          : kTone === "green"
            ? "#047857"
            : "#94a3b8";
    const miniBars = v115.miniPriceBars ?? [];
    const miniBarWidths =
      miniBars.length > 0
        ? widths(miniBars.map((b) => Math.max(0, b.numericValue)))
        : [];
    const chunks = v115.headlineChunks?.length ? v115.headlineChunks : [title];
    const cleanZoneBPoint = String(v115.zoneBPoint ?? "")
      .replace(
        /(?:담당\s*)?중개인에게\s*(.+?)\s*요청해\s*(.+?)십시오([.!?]?)$/g,
        "$1 함께 $2보시길 권합니다$3",
      )
      .replace(
        /(?:담당\s*)?중개인에게\s*(.+?)\s*요청하십시오([.!?]?)$/g,
        "$1 안내해 드리겠습니다$2",
      );
    const financingExcessNote = (() => {
      const combined = `${v115.kpiItems.map((k) => k.text).join(" ")} ${v115.zoneABody}`;
      if (/부대비용|운전자금|거래비용|예비비/.test(combined)) return null;
      const parseEok = (re: RegExp): number => {
        const m = combined.match(re);
        if (!m?.[1]) return 0;
        const n = Number(m[1].replace(/,/g, ""));
        return Number.isFinite(n) && n > 0 ? n : 0;
      };
      const acq = parseEok(/(?:인수가|매입가)\s*([\d,]+)\s*억/);
      const eq = parseEok(/(?:지분펀드|에쿼티|지분\s*투자)\s*([\d,]+)\s*억/);
      const debt = parseEok(/(?:대주단|선순위\s*대출|담보대출)\s*([\d,]+)\s*억/);
      if (acq > 0 && eq > 0 && debt > 0 && eq + debt > acq) {
        return `※ 조달 합계(${(eq + debt).toLocaleString("ko-KR")}억\u00A0원)에는 인수가 외 취득 부대비용·운전자금이 포함됩니다.`;
      }
      return null;
    })();

    return (
      <li
        data-testid={cardTestId}
        data-postit-tone={tone}
        data-card-style="glass-v115"
        data-contrast-tier="wcag-aaa"
        className="relative isolate overflow-hidden rounded-2xl border tabular-nums [overflow-wrap:anywhere]"
        style={{
          backgroundColor: "#FFFFFF",
          borderColor: "#CBD5E1",
          borderLeftWidth: "4px",
          borderLeftColor: meta.glassAccent,
          boxShadow: "0 1px 3px rgba(15, 23, 42, 0.05)",
          color: meta.titleColor,
        }}
      >
        <div className={`relative rounded-[0.95rem] ${s.pad}`} style={{ backgroundColor: "#FFFFFF" }}>
          {showBrokerConfidenceBanner && confidenceSlotKey && (
            <div className="mb-2.5">
              <PreviewConfidenceBanner
                slotKey={confidenceSlotKey}
                attentionLabel={confidenceAttentionLabel}
                onAcknowledge={onAcknowledgeConfidence}
                testId={`nl-confidence-banner-${index}`}
              />
            </div>
          )}
          <div className="axios-card-header-row flex flex-wrap items-center justify-between gap-x-2 gap-y-1">
            <div className="flex items-center gap-1.5 min-w-0">
              {categoryText && (
                <span
                  data-testid={channelBadgeTestId}
                  className={`axios-card-badge inline-flex items-center gap-1.5 rounded-full border px-2.5 py-0.5 font-bold whitespace-nowrap ${s.chip}`}
                  style={{
                    backgroundColor: meta.glassPillBg,
                    borderColor: meta.glassPillBorder,
                    color: meta.badgeText,
                  }}
                >
                  <span aria-hidden="true" className="h-1.5 w-1.5 rounded-full" style={{ background: meta.glassAccent }} />
                  <span>{`${categoryText}${indexBadgeSuffix}`}</span>
                </span>
              )}
            </div>
            {cleanSource && (
              <span data-testid="axios-postit-source" className="axios-card-source text-sm font-semibold text-slate-600 shrink-0 whitespace-nowrap">
                {cleanSource}
              </span>
            )}
          </div>

          <TitleTag
            data-testid={titleTestId}
            data-v115-headline="true"
            title={title}
            className={`mt-2.5 mb-2.5 break-keep [text-wrap:balance] [overflow-wrap:break-word] tabular-nums font-extrabold tracking-[-0.02em] leading-[1.36] text-slate-900 ${s.title}`}
            style={{ color: meta.titleColor, wordBreak: "keep-all", textShadow: TITLE_TEXT_SHADOW }}
          >
            {isBrokerPreviewEditable ? (
              <PreviewInlineEditableText
                value={title}
                singleLine
                maxLength={80}
                ariaLabel={`이슈 ${index + 1} 제목`}
                testId={`nl-inline-card-title-${index}`}
                onCommit={(nextVal, m) => onInlineEditIssue!("title", nextVal, m)}
              >
                {chunks.map((chunk, cIdx) => {
                  const nextChunk = chunks[cIdx + 1];
                  // F-29: Preserve exact spacing between headlineChunks (do not inject extra space after '…' when source title has none)
                  const shouldInsertSpace = (() => {
                    if (nextChunk === undefined) return false;
                    const idx = title.indexOf(chunk);
                    const nextIdx = idx >= 0 ? title.indexOf(nextChunk, idx + chunk.length) : -1;
                    if (idx >= 0 && nextIdx >= 0) {
                      return title.slice(idx + chunk.length, nextIdx).includes(" ");
                    }
                    return !/[…·]$/.test(chunk);
                  })();
                  return (
                    <React.Fragment key={cIdx}>
                      <span className="inline-block">{chunk}</span>
                      {shouldInsertSpace ? " " : null}
                    </React.Fragment>
                  );
                })}
              </PreviewInlineEditableText>
            ) : (
              chunks.map((chunk, cIdx) => {
                const nextChunk = chunks[cIdx + 1];
                const shouldInsertSpace = (() => {
                  if (nextChunk === undefined) return false;
                  const idx = title.indexOf(chunk);
                  const nextIdx = idx >= 0 ? title.indexOf(nextChunk, idx + chunk.length) : -1;
                  if (idx >= 0 && nextIdx >= 0) {
                    return title.slice(idx + chunk.length, nextIdx).includes(" ");
                  }
                  return !/[…·]$/.test(chunk);
                })();
                return (
                  <React.Fragment key={cIdx}>
                    <span className="inline-block">{chunk}</span>
                    {shouldInsertSpace ? " " : null}
                  </React.Fragment>
                );
              })
            )}
          </TitleTag>

          {v115.kpiItems.length > 0 && (
            <div
              data-testid="v115-micro-kpi"
              className="mb-3 flex flex-wrap gap-x-3 gap-y-1.5 leading-[1.38]"
              onClick={isBrokerPreviewEditable ? (e) => e.stopPropagation() : undefined}
            >
              {isBrokerPreviewEditable ? (
                <PreviewInlineEditableText
                  as="div"
                  value={v115.kpiItems.map((k) => k.text).join(" · ")}
                  singleLine
                  maxLength={140}
                  ariaLabel={`이슈 ${index + 1} 부제`}
                  testId={`nl-inline-card-subtitle-${index}`}
                  displayClassName="flex flex-wrap gap-x-3 gap-y-1.5 leading-[1.38]"
                  onCommit={(nextVal, m) => onInlineEditIssue!("subtitle", nextVal, m)}
                >
                  {v115.kpiItems.map((k, kIdx) => (
                    <span
                      key={kIdx}
                      className="pl-2 text-[max(14.5px,0.92rem)] lg:text-[16.5px] font-bold text-slate-900 tabular-nums"
                      style={{ borderLeft: `3px solid ${kpiBorderColor(k.tone)}` }}
                    >
                      {applyWordJoinerGuard(k.text)}
                    </span>
                  ))}
                </PreviewInlineEditableText>
              ) : (
                v115.kpiItems.map((k, kIdx) => (
                  <span
                    key={kIdx}
                    className="pl-2 text-[max(14.5px,0.92rem)] lg:text-[16.5px] font-bold text-slate-900 tabular-nums"
                    style={{ borderLeft: `3px solid ${kpiBorderColor(k.tone)}` }}
                  >
                    {applyWordJoinerGuard(k.text)}
                  </span>
                ))
              )}
            </div>
          )}

          <div
            data-testid={briefTestId}
            className={`break-keep [text-wrap:pretty] [overflow-wrap:anywhere] tabular-nums font-medium text-slate-800 ${s.brief}`}
            style={{
              color: meta.bodyColor,
              wordBreak: "keep-all",
              fontSize: "var(--reader-font-size, undefined)",
              lineHeight: "var(--reader-line-height, 1.58)",
            }}
          >
            {isBrokerPreviewEditable ? (
              <PreviewInlineEditableText
                as="div"
                value={v115.zoneABody}
                maxLength={360}
                ariaLabel={`이슈 ${index + 1} 본문 해설`}
                testId={`nl-inline-card-body-${index}`}
                onCommit={(nextVal, m) => onInlineEditIssue!("body", nextVal, m)}
              >
                {applyWordJoinerGuard(v115.zoneABody)}
              </PreviewInlineEditableText>
            ) : (
              applyWordJoinerGuard(v115.zoneABody)
            )}
          </div>

          {financingExcessNote && (
            <p
              data-testid="v115-financing-gap-note"
              className="mt-2 text-sm font-medium text-slate-600 break-keep leading-snug"
            >
              {financingExcessNote}
            </p>
          )}

          {miniBars.length > 0 && (
            <div
              data-testid="v115-mini-price-bars"
              className="mt-3 space-y-2 rounded-xl border border-slate-200 bg-slate-50 p-3"
            >
              {miniBars.map((bar, bIdx) => {
                const barFill =
                  bar.tone === "warm"
                    ? "#b91c1c"
                    : bar.tone === "cool"
                      ? "#0369a1"
                      : bar.tone === "muted"
                        ? "#94a3b8"
                        : "#0f172a";
                const valLabel = bar.isRange && bar.rangeLabel ? bar.rangeLabel : bar.displayValue;
                return (
                  <div key={bIdx} className="space-y-1">
                    <div className="flex flex-nowrap items-baseline justify-between gap-2.5">
                      <span className="min-w-0 text-sm font-semibold leading-[1.35] text-slate-800">
                        {bar.label}
                      </span>
                      <span className="shrink-0 whitespace-nowrap text-sm font-extrabold text-slate-900 tabular-nums">
                        {valLabel}
                      </span>
                    </div>
                    <div className="h-2 w-full overflow-hidden rounded-full bg-slate-200">
                      <div
                        className="h-full rounded-full"
                        style={{
                          width: `${Math.max(2, miniBarWidths[bIdx] ?? 0)}%`,
                          backgroundColor: barFill,
                        }}
                      />
                    </div>
                  </div>
                );
              })}
            </div>
          )}

          <div
            data-testid="v115-zone-b"
            className="mt-3 border-l-[3px] pl-3 py-1 break-keep [text-wrap:pretty] [overflow-wrap:anywhere] text-[14.5px] leading-[1.55] text-slate-900"
            style={{
              borderLeftColor: "#0369A1",
              fontSize: "var(--reader-font-size, 14.5px)",
            }}
          >
            {(() => {
              const displayPointLabel =
                audienceRole === "owner"
                  ? "보유 포인트"
                  : audienceRole === "buyer"
                    ? "매수 포인트"
                    : v115.pointLabel;
              return (
                <>
                  <span className="font-extrabold text-[#0C4A6E]">{displayPointLabel} · </span>
                  {isBrokerPreviewEditable ? (
                    <PreviewInlineEditableText
                      value={cleanZoneBPoint}
                      singleLine
                      maxLength={140}
                      ariaLabel={`이슈 ${index + 1} ${displayPointLabel}`}
                      testId={`nl-inline-card-point-${index}`}
                      displayClassName="font-medium text-slate-900"
                      onCommit={(nextVal, m) => onInlineEditIssue!("point", nextVal, m)}
                    >
                      {applyWordJoinerGuard(cleanZoneBPoint)}
                    </PreviewInlineEditableText>
                  ) : (
                    <span className="font-medium text-slate-900">{applyWordJoinerGuard(cleanZoneBPoint)}</span>
                  )}
                </>
              );
            })()}
          </div>

          {(v115.sourceRefs?.length || safeUrl) && (
            <div className="mt-3 flex flex-wrap items-center justify-between gap-2 border-t border-slate-200/80 pt-2">
              <div className="flex flex-wrap gap-x-2.5 gap-y-0.5 text-sm text-slate-600">
                {Array.from(
                  new Map(
                    (v115.sourceRefs ?? []).map((ref) => [
                      `${String(ref.publisher || "").trim()}::${String(ref.url || "").trim()}`,
                      ref,
                    ]),
                  ).values(),
                )
                  .slice(0, 3)
                  .map((ref) => (
                    <a
                      key={ref.code}
                      href={ref.url}
                      target="_blank"
                      rel="noopener noreferrer"
                      data-track="news_click"
                      className="inline-flex min-h-[44px] items-center font-semibold underline underline-offset-2 hover:text-slate-900"
                    >
                      {ref.publisher}
                    </a>
                  ))}
              </div>
              {safeUrl && (
                <a
                  href={safeUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  data-track="news_click"
                  className="inline-flex min-h-[44px] items-center justify-center rounded-lg px-2 text-sm font-extrabold underline underline-offset-2 hover:opacity-80"
                  style={{ color: meta.badgeText }}
                >
                  원문 보기 ↗
                </a>
              )}
            </div>
          )}
        </div>
      </li>
    );
  }
  const rawSubtitle = typeof subtitle === "string" ? subtitle.trim() : "";
  const primaryText = `${title ?? ""} ${brief ?? ""}`.trim();
  const cleanSubtitle =
    rawSubtitle && (!primaryText || findUnitNumberDivergence(primaryText, rawSubtitle).length === 0)
      ? rawSubtitle
      : "";
  const hasBrief = Boolean(brief && brief.trim().length > 0);
  const structuredNarrativeText = [what, meaning, check].filter(Boolean).join(" ").trim();
  const showStructuredColumns =
    Boolean(what || meaning || check) &&
    !(hasBrief && structuredNarrativeText && findUnitNumberDivergence(primaryText, structuredNarrativeText).length > 0);
  const safeCanonicalBody =
    canonicalBody &&
    !(hasBrief && findUnitNumberDivergence(primaryText, canonicalBody).length > 0)
      ? canonicalBody
      : undefined;

  // Fact(1문장) → So What(2문장) 시각 위계 분리 (내부 라벨 노출 없이 한 문단 안에서 리듬 구분)
  const splitIdx = brief ? brief.search(/(?<=[다요죠음됨]\.)\s+/) : -1;
  const factSentence =
    brief && splitIdx > 0 ? brief.slice(0, splitIdx).trim() : brief?.trim() || "";
  const soWhatSentence =
    brief && splitIdx > 0 ? brief.slice(splitIdx).trim() : "";

  return (
    <li
      data-testid={cardTestId}
      data-postit-tone={tone}
      data-card-style="glass"
      data-contrast-tier="wcag-aaa"
      className="relative isolate overflow-hidden rounded-2xl border tabular-nums [overflow-wrap:anywhere]"
      style={{
        backgroundColor: "#FFFFFF",
        borderColor: "#CBD5E1",
        borderLeftWidth: "4px",
        borderLeftColor: meta.glassAccent,
        boxShadow: "0 1px 3px rgba(15, 23, 42, 0.05)",
        color: meta.titleColor,
      }}
    >
      {/* 프로스티드 글래스 패널 */}
      <div
        className={`relative backdrop-blur-xl rounded-[0.95rem] ${s.pad}`}
        style={{
          backgroundColor: "#FFFFFF",
        }}
      >
        {showBrokerConfidenceBanner && confidenceSlotKey && (
          <div className="mb-2.5">
            <PreviewConfidenceBanner
              slotKey={confidenceSlotKey}
              attentionLabel={confidenceAttentionLabel}
              onAcknowledge={onAcknowledgeConfidence}
              testId={`nl-confidence-banner-${index}`}
            />
          </div>
        )}
        <div className="axios-card-header-row flex flex-wrap items-center justify-between gap-x-2 gap-y-1">
          <div className="flex items-center gap-1.5 min-w-0">
            {categoryText && (
              <span
                data-testid={channelBadgeTestId}
                className={`axios-card-badge inline-flex items-center gap-1.5 rounded-full border px-2.5 py-0.5 font-bold whitespace-nowrap ${s.chip}`}
                style={{
                  backgroundColor: meta.glassPillBg,
                  borderColor: meta.glassPillBorder,
                  color: meta.badgeText,
                }}
              >
                <span
                  aria-hidden="true"
                  className="h-1.5 w-1.5 rounded-full"
                  style={{
                    background: meta.glassAccent,
                  }}
                />
                <span>{`${categoryText}${indexBadgeSuffix}`}</span>
              </span>
            )}
          </div>
          {cleanSource && (
            <span
              data-testid="axios-postit-source"
              className="axios-card-source text-sm font-semibold text-slate-600 shrink-0 whitespace-nowrap"
            >
              {cleanSource}
            </span>
          )}
        </div>

        {/* 카드뉴스 헤드라인 — 2줄 44자 예산 · #0F172A 15:1+ 초고대비 · 자연 줄바꿈 · 잘림 없음 */}
        <TitleTag
          data-testid={titleTestId}
          data-axios-headline-lines="2"
          data-max-chars={AXIOS_TITLE_MAX_CHARS}
          title={title}
          className={`mt-3 break-keep text-balance [overflow-wrap:break-word] tabular-nums font-extrabold tracking-[-0.02em] text-slate-900 ${s.title}`}
          style={{
            color: meta.titleColor,
            wordBreak: "keep-all",
            textShadow: TITLE_TEXT_SHADOW,
          }}
        >
          {isBrokerPreviewEditable ? (
            <PreviewInlineEditableText
              value={title}
              singleLine
              maxLength={80}
              ariaLabel={`이슈 ${index + 1} 제목`}
              testId={`nl-inline-card-title-${index}`}
              onCommit={(nextVal, m) => onInlineEditIssue!("title", nextVal, m)}
            >
              <KoreanSafeText text={title} />
            </PreviewInlineEditableText>
          ) : (
            <KoreanSafeText text={title} />
          )}
        </TitleTag>

        {/* 저널리즘 1줄 핵심 부제 (편집기 '핵심 부제' 입력칸과 1:1 대응) */}
        {cleanSubtitle && (
          <p
            data-testid="axios-postit-subtitle"
            className="mt-1.5 break-keep [overflow-wrap:anywhere] tabular-nums text-sm font-bold leading-snug"
            style={{
              color: meta.metaColor,
              wordBreak: "keep-all",
            }}
            onClick={isBrokerPreviewEditable ? (e) => e.stopPropagation() : undefined}
          >
            {isBrokerPreviewEditable ? (
              <PreviewInlineEditableText
                value={cleanSubtitle}
                singleLine
                maxLength={140}
                ariaLabel={`이슈 ${index + 1} 부제`}
                testId={`nl-inline-card-subtitle-${index}`}
                onCommit={(nextVal, m) => onInlineEditIssue!("subtitle", nextVal, m)}
              >
                {cleanSubtitle}
              </PreviewInlineEditableText>
            ) : (
              cleanSubtitle
            )}
          </p>
        )}

        {/* 3칸 Bottom-Up 정본(pb_advisory_6070) 또는 AXIOS 부제형 상세 해설 — 잘림 없음 */}
        {showStructuredColumns ? (
          <div
            data-testid={briefTestId}
            className="mt-2.5 space-y-2 border-t border-slate-100 pt-2 text-[16px] leading-[1.6] text-slate-900 break-keep [overflow-wrap:anywhere] tabular-nums"
            style={{ fontSize: "var(--reader-font-size, 16px)", lineHeight: "var(--reader-line-height, 1.6)" }}
          >
            {what && (
              <p>
                <span className="font-extrabold text-slate-900">무슨 일: </span>
                <span>{what}</span>
              </p>
            )}
            {meaning && (
              <p>
                <span className="font-extrabold text-slate-900">
                  {audienceRole === "owner" ? "건물주님께는: " : "매수자에게는: "}
                </span>
                <span>{meaning}</span>
              </p>
            )}
            {check && (
              <p className="rounded-lg bg-slate-50 px-2.5 py-1.5 text-[15px] font-semibold text-slate-800">
                <span className="font-extrabold text-slate-900">확인할 것: </span>
                <span>{check}</span>
              </p>
            )}
          </div>
        ) : (safeCanonicalBody || brief) ? (
          <div
            data-testid={briefTestId}
            data-axios-brief-lines="3"
            data-max-chars={AXIOS_BRIEF_MAX_CHARS}
            className={`mt-2 break-keep [overflow-wrap:anywhere] tabular-nums font-medium text-slate-800 ${s.brief}`}
            style={{
              color: meta.bodyColor,
              wordBreak: "keep-all",
              textShadow: BRIEF_TEXT_SHADOW,
              fontSize: "var(--reader-font-size, undefined)",
              lineHeight: "var(--reader-line-height, undefined)",
            }}
          >
            {isBrokerPreviewEditable ? (
              <PreviewInlineEditableText
                as="div"
                value={safeCanonicalBody || brief}
                maxLength={360}
                ariaLabel={`이슈 ${index + 1} 본문 해설`}
                testId={`nl-inline-card-body-${index}`}
                onCommit={(nextVal, m) => onInlineEditIssue!("body", nextVal, m)}
              >
                <KoreanSafeText text={safeCanonicalBody || brief} />
              </PreviewInlineEditableText>
            ) : safeCanonicalBody ? (
              <KoreanSafeText text={safeCanonicalBody} />
            ) : soWhatSentence ? (
              <>
                <span className="axios-brief-lead font-semibold text-slate-900">
                  <KoreanSafeText text={factSentence} />
                </span>{" "}
                <span className="axios-brief-tail font-medium text-slate-800" style={{ color: "#1E293B" }}>
                  <KoreanSafeText text={soWhatSentence} />
                </span>
              </>
            ) : (
              <KoreanSafeText text={brief} />
            )}
          </div>
        ) : null}

        {safeUrl && (
          <div
            className="mt-3 flex flex-wrap items-center justify-end gap-2 border-t pt-2.5"
            style={{ borderColor: "rgba(15, 23, 42, 0.09)" }}
          >
            <a
              href={safeUrl}
              target="_blank"
              rel="noopener noreferrer"
              data-track="news_click"
              className={`inline-flex min-h-[44px] items-center shrink-0 whitespace-nowrap font-extrabold underline underline-offset-2 hover:opacity-80 ${s.chip}`}
              style={{
                color: meta.metaColor,
                textDecorationColor: meta.glassBorder,
              }}
            >
              원문 보기 ↗
            </a>
          </div>
        )}
      </div>
    </li>
  );
}
