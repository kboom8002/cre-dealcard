/**
 * src/domain/magazine/v11/static-email-renderer.ts
 *
 * Independent static `<table>` + inline-style Email Renderer for v11.5 Unified.
 * - Zero `<details>` / JS / external CSS dependencies (Outlook / Naver / Gmail safe).
 * - Pure HTML escaping + HTTPS URL validation.
 * - Supports `fontScale: 'normal' | 'xlarge'` (15px / 21px senior mode).
 * - L3 source footnotes & statutory footer always rendered statically.
 * - G08 guarantee: only pre-verified `artifact.ads` entries render; empty container omitted.
 */

import { applyWordJoinerGuard, widths } from "./math-and-slots";
import type { EditionArtifactV115, MiniPriceBar, PlotV11 } from "./types";

function escapeHtml(raw: string): string {
  return String(raw ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

function safeHref(raw: string | undefined): string | null {
  if (!raw) return null;
  try {
    const parsed = new URL(raw);
    if (parsed.protocol === "https:" || parsed.protocol === "http:") {
      return escapeHtml(parsed.toString());
    }
    return null;
  } catch {
    return null;
  }
}

function kpiBarColor(tone: string): string {
  switch (tone) {
    case "red":
      return "#b91c1c";
    case "blue":
      return "#0369a1";
    case "green":
      return "#047857";
    default:
      return "#64748b";
  }
}

function renderMiniBarsTable(bars: readonly MiniPriceBar[], fsMicro: number): string {
  if (!bars.length) return "";
  const pctWidths = widths(bars.map((b) => Math.max(0, b.numericValue)));
  const rows = bars
    .map((bar, idx) => {
      const color =
        bar.tone === "warm"
          ? "#b91c1c"
          : bar.tone === "cool"
            ? "#0369a1"
            : bar.tone === "muted"
              ? "#94a3b8"
              : "#0f172a";
      const display = bar.isRange && bar.rangeLabel ? bar.rangeLabel : bar.displayValue;
      return `
        <tr>
          <td style="padding:4px 0;font-size:${fsMicro}px;line-height:1.35;color:#0f172a;font-family:-apple-system,BlinkMacSystemFont,'Apple SD Gothic Neo','Malgun Gothic',sans-serif;">
            <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0">
              <tr>
                <td style="font-size:${fsMicro}px;font-weight:700;color:#1e293b;text-align:left;">${escapeHtml(bar.label)}</td>
                <td style="font-size:${fsMicro}px;font-weight:800;color:#0f172a;text-align:right;white-space:nowrap;">${escapeHtml(display)}</td>
              </tr>
              <tr>
                <td colspan="2" style="padding-top:3px;">
                  <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="background:#e2e8f0;border-radius:4px;">
                    <tr>
                      <td style="width:${Math.max(2, pctWidths[idx])}%;height:7px;background:${color};border-radius:4px;font-size:1px;line-height:1px;">&nbsp;</td>
                      <td style="font-size:1px;line-height:1px;">&nbsp;</td>
                    </tr>
                  </table>
                </td>
              </tr>
            </table>
          </td>
        </tr>`;
    })
    .join("");

  return `
    <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="margin-top:10px;background:#f8fafc;border:1px solid #e2e8f0;border-radius:8px;padding:8px 10px;">
      ${rows}
    </table>`;
}

function renderPlotTable(plot: PlotV11, fsTitle: number, fsBody: number, fsMicro: number): string {
  const firstSeries = plot.series[0];
  const values = firstSeries?.values ?? [];
  const labels = firstSeries?.displayValues ?? values.map((v) => String(v));
  const provFlags = firstSeries?.isProvisional ?? [];
  const computedWidths =
    values.length > 0 && values.every((v) => Number.isFinite(v) && v >= 0)
      ? firstSeries.widthsPct ?? widths(values)
      : [];

  const barRows = values
    .map((val, idx) => {
      const pointLabel = escapeHtml(firstSeries.points[idx] ?? String(idx + 1));
      const provTag = provFlags[idx] ? " (잠정)" : "";
      const barColor = provFlags[idx] ? "#64748b" : "#0284c7";
      const pct = computedWidths[idx] ?? 0;
      return `
        <tr>
          <td width="76" style="padding:3px 8px 3px 0;font-size:${fsMicro}px;color:#334155;font-weight:700;white-space:nowrap;">${pointLabel}${provTag}</td>
          <td style="padding:3px 0;">
            <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="background:#e2e8f0;border-radius:4px;">
              <tr>
                <td style="width:${Math.max(2, pct)}%;height:12px;background:${barColor};border-radius:4px;font-size:1px;line-height:1px;">&nbsp;</td>
                <td style="font-size:1px;line-height:1px;">&nbsp;</td>
              </tr>
            </table>
          </td>
          <td width="64" style="padding:3px 0 3px 8px;font-size:${fsMicro}px;color:#0f172a;font-weight:800;text-align:right;white-space:nowrap;">${escapeHtml(labels[idx] ?? String(val))}</td>
        </tr>`;
    })
    .join("");

  return `
    <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="margin:0 0 14px;background:#f8fafc;border:1px solid #cbd5e1;border-radius:12px;">
      <tr>
        <td style="padding:14px 16px;">
          <div style="font-size:${fsMicro}px;font-weight:800;color:#0369a1;margin-bottom:4px;">
            ${escapeHtml(plot.authorityLabel ?? "공공 통계")}${plot.asOfLabel ? ` · ${escapeHtml(plot.asOfLabel)}` : ""}${plot.isProvisional ? " · 잠정 포함" : ""}
          </div>
          <div style="font-size:${fsTitle - 2}px;line-height:1.35;font-weight:800;color:#0f172a;margin-bottom:8px;">
            ${escapeHtml(plot.title.text)}
          </div>
          <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0">
            ${barRows}
          </table>
          <div style="margin-top:8px;font-size:${fsBody - 1}px;line-height:1.5;color:#334155;">
            ${escapeHtml(applyWordJoinerGuard(plot.caption.text))}
          </div>
        </td>
      </tr>
    </table>`;
}

export function renderStaticEmailHtmlV115(
  artifact: EditionArtifactV115,
  options: { fontScale?: "normal" | "xlarge"; webViewUrl?: string } = {},
): string {
  const isSenior = options.fontScale === "xlarge";
  const fsH1 = isSenior ? 26 : 22;
  const fsCardTitle = isSenior ? 23 : 18;
  const fsBody = isSenior ? 21 : 15;
  const fsPoint = isSenior ? 20 : 14.5;
  const fsKpi = isSenior ? 17 : 13.5;
  const fsMicro = isSenior ? 15 : 12;
  const { draft } = artifact;
  const fontStack =
    "-apple-system,BlinkMacSystemFont,'Apple SD Gothic Neo','Malgun Gothic','Noto Sans KR',sans-serif";

  const cadenceLabel =
    draft.cadence === "daily"
      ? "일간 데스크 브리프"
      : draft.cadence === "monthly"
        ? "월간 자산관리 리포트"
        : "주간 자산관리 레터";

  const coverTitleHtml = (draft.cover.titleChunks ?? [draft.cover.title.text])
    .map((chunk) => `<span style="display:inline-block;">${escapeHtml(chunk)}</span>`)
    .join(" ");

  const briefingHtml = draft.briefing
    .map(
      (b) => `
      <tr>
        <td width="14" valign="top" style="padding:4px 0;font-size:${fsBody}px;color:#0f172a;font-weight:800;">•</td>
        <td style="padding:4px 0;font-size:${fsBody}px;line-height:1.55;color:#1e293b;">${escapeHtml(applyWordJoinerGuard(b.text))}</td>
      </tr>`,
    )
    .join("");

  const cardsHtml = draft.cards
    .map((card, idx) => {
      // Pair monthly chart 02 right above finance card if configured
      const pairedCharts = draft.charts
        .filter((ch) => ch.pairWithCardIndex === idx)
        .map((ch) => renderPlotTable(ch, fsCardTitle, fsBody, fsMicro))
        .join("");

      const headlineHtml = (card.headlineChunks ?? [card.headline.text])
        .map((chunk) => `<span style="display:inline-block;">${escapeHtml(chunk)}</span>`)
        .join(" ");

      const kpiHtml = card.kpiItems.length
        ? `<table role="presentation" cellpadding="0" cellspacing="0" border="0" style="margin:0 0 10px;">
            <tr>
              ${card.kpiItems
                .map(
                  (k) => `<td style="padding:0 12px 4px 8px;border-left:3px solid ${kpiBarColor(k.tone)};font-size:${fsKpi}px;line-height:1.35;font-weight:700;color:#0f172a;">${escapeHtml(k.text)}</td>`,
                )
                .join("")}
            </tr>
          </table>`
        : "";

      const miniBarsHtml = card.miniPriceBars
        ? renderMiniBarsTable(card.miniPriceBars, fsMicro)
        : "";

      const srcHtml = card.sourceRefs.length
        ? `<div style="margin-top:8px;font-size:${fsMicro}px;line-height:1.4;color:#475569;">
            근거: ${card.sourceRefs
              .map((r) => {
                const href = safeHref(r.url);
                const lbl = escapeHtml(`${r.code} ${r.publisher}(${r.publishedAtYmd})`);
                return href ? `<a href="${href}" style="color:#0369a1;text-decoration:underline;">${lbl}</a>` : lbl;
              })
              .join(" · ")}
          </div>`
        : "";

      return `${pairedCharts}
      <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="margin:0 0 14px;background:#ffffff;border:1px solid #cbd5e1;border-radius:12px;">
        <tr>
          <td style="padding:16px 18px;font-family:${fontStack};">
            <div style="font-size:${fsMicro}px;font-weight:800;color:#475569;margin-bottom:6px;">이슈 ${String(idx + 1).padStart(2, "0")}</div>
            <div style="font-size:${fsCardTitle}px;line-height:1.36;font-weight:800;color:#0f172a;margin-bottom:10px;word-break:keep-all;">
              ${headlineHtml}
            </div>
            ${kpiHtml}
            <div style="font-size:${fsBody}px;line-height:1.6;color:#1e293b;margin-bottom:12px;word-break:keep-all;">
              ${escapeHtml(applyWordJoinerGuard(card.zoneA.text))}
            </div>
            ${miniBarsHtml}
            <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="margin-top:10px;background:#f0f7ff;border-left:3px solid #0369a1;border-radius:6px;">
              <tr>
                <td style="padding:11px 13px;font-size:${fsPoint}px;line-height:1.55;color:#0f172a;word-break:keep-all;">
                  <strong style="color:#0c4a6e;">${escapeHtml(card.pointLabel)} · </strong>${escapeHtml(applyWordJoinerGuard(card.zoneB.text))}
                </td>
              </tr>
            </table>
            ${srcHtml}
          </td>
        </tr>
      </table>`;
    })
    .join("");

  const topChartsHtml = draft.charts
    .filter((ch) => ch.pairWithCardIndex === undefined)
    .map((ch) => renderPlotTable(ch, fsCardTitle, fsBody, fsMicro))
    .join("");

  const brokerNoteHtml = artifact.brokerNote
    ? `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="margin:0 0 14px;background:#f5f3ff;border:1px solid #c4b5fd;border-radius:12px;">
        <tr>
          <td style="padding:14px 16px;font-family:${fontStack};">
            <div style="font-size:${fsMicro}px;font-weight:800;color:#5b21b6;margin-bottom:6px;">중개사의 한마디</div>
            <div style="font-size:${fsBody}px;line-height:1.6;color:#0f172a;font-weight:700;word-break:keep-all;">
              ${escapeHtml(applyWordJoinerGuard(artifact.brokerNote.copy.text))}
            </div>
          </td>
        </tr>
      </table>`
    : "";

  // G08: render ONLY verified statutory ads; if 0, omit container completely
  const adsHtml = artifact.ads.length
    ? `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="margin:0 0 14px;background:#fffbeb;border:1px solid #fcd34d;border-radius:12px;">
        <tr>
          <td style="padding:14px 16px;font-family:${fontStack};">
            <div style="font-size:${fsMicro}px;font-weight:800;color:#92400e;margin-bottom:8px;">법정 명시사항 확인 매물 (광고)</div>
            ${artifact.ads
              .map((ad) => {
                const href = safeHref(ad.destination);
                const priceEok = Math.round(Number(ad.property.priceKRW) / 100_000_000).toLocaleString("ko-KR");
                return `<div style="margin-bottom:10px;padding:10px;background:#ffffff;border:1px solid #fde68a;border-radius:8px;">
                  <div style="font-size:${fsBody}px;font-weight:800;color:#0f172a;">${escapeHtml(ad.displayTitle ?? `${ad.property.location} ${ad.property.kind}`)}</div>
                  <div style="font-size:${fsMicro}px;color:#334155;margin-top:4px;">거래형태: ${escapeHtml(ad.property.transaction)} · 확정가: ${priceEok}억 원 · 중개사무소: ${escapeHtml(ad.office.name)} (${escapeHtml(ad.office.registration)})</div>
                  <div style="font-size:${fsMicro}px;color:#475569;margin-top:2px;">소재지: ${escapeHtml(ad.office.address)} · 개업공인중개사: ${escapeHtml(ad.office.broker)} · ${escapeHtml(ad.office.phone)}</div>
                  ${href ? `<div style="margin-top:6px;"><a href="${href}" style="display:inline-block;padding:10px 14px;background:#0f172a;color:#ffffff;font-size:${fsMicro}px;font-weight:800;text-decoration:none;border-radius:8px;">상세 정보 보기</a></div>` : ""}
                </div>`;
              })
              .join("")}
          </td>
        </tr>
      </table>`
    : "";

  const outlinksHtml =
    draft.outlinkHeadlines && draft.outlinkHeadlines.length > 0
      ? `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="margin:0 0 12px;background:#ffffff;border:1px solid #e2e8f0;border-radius:10px;">
        <tr>
          <td style="padding:12px 14px;font-size:${fsMicro}px;line-height:1.55;color:#1e293b;font-family:${fontStack};">
            <div style="font-weight:800;color:#0f172a;margin-bottom:6px;">함께 볼 주요 언론 보도</div>
            ${draft.outlinkHeadlines
              .slice(0, 3)
              .map((item) => {
                const href = safeHref(item.url);
                const label = `[${escapeHtml(item.publisher)}] ${escapeHtml(item.title)} ↗`;
                return `<div style="padding:3px 0;">${href ? `<a href="${href}" style="color:#0369a1;text-decoration:underline;font-weight:600;">${label}</a>` : label}</div>`;
              })
              .join("")}
          </td>
        </tr>
      </table>`
      : "";

  const l3Html = draft.sourceRefs.length
    ? `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="margin:0 0 12px;background:#f8fafc;border:1px solid #e2e8f0;border-radius:10px;">
        <tr>
          <td style="padding:12px 14px;font-size:${fsMicro}px;line-height:1.55;color:#475569;font-family:${fontStack};">
            <div style="font-weight:800;color:#1e293b;margin-bottom:4px;">원문 근거 및 출처 (L3)</div>
            ${draft.sourceRefs
              .map((r) => {
                const href = safeHref(r.url);
                const label = escapeHtml(`${r.code} ${r.publisher} (${r.publishedAtYmd}) · ${r.title}`);
                return `<div>${href ? `<a href="${href}" style="color:#0369a1;text-decoration:underline;">${label}</a>` : label}</div>`;
              })
              .join("")}
          </td>
        </tr>
      </table>`
    : "";

  const optOutHref = safeHref(artifact.delivery?.optOutUrl);
  const webHref = safeHref(options.webViewUrl);
  const senderText = artifact.delivery?.sender
    ? `발신: ${escapeHtml(artifact.delivery.sender)}`
    : "CRE DealCard 브리핑";

  return `<!DOCTYPE html>
<html lang="ko">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width,initial-scale=1" />
  <title>${escapeHtml(draft.cover.title.text)}</title>
</head>
<body style="margin:0;padding:0;background:#faf9f5;font-family:${fontStack};">
  <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="background:#faf9f5;">
    <tr>
      <td align="center" style="padding:16px 10px;">
        <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="max-width:600px;background:#faf9f5;">
          <tr>
            <td style="padding:18px 18px 14px;background:#0f172a;border-radius:14px 14px 0 0;color:#ffffff;">
              <div style="font-size:${fsMicro}px;font-weight:800;color:#fbbf24;margin-bottom:8px;">${escapeHtml(cadenceLabel)} · ${escapeHtml(draft.period[0])} ~ ${escapeHtml(draft.period[1])}</div>
              <div style="font-size:${fsH1}px;line-height:1.34;font-weight:800;color:#ffffff;word-break:keep-all;">${coverTitleHtml}</div>
              <div style="margin-top:8px;font-size:${fsBody - 1}px;line-height:1.5;color:#e2e8f0;word-break:keep-all;">${escapeHtml(draft.cover.lead.text)}</div>
              ${webHref ? `<div style="margin-top:10px;"><a href="${webHref}" style="font-size:${fsMicro}px;color:#93c5fd;text-decoration:underline;">웹에서 크게 보기</a></div>` : ""}
            </td>
          </tr>
          <tr>
            <td style="padding:14px 0;">
              <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="background:#ffffff;border:1px solid #cbd5e1;border-top:3px solid #0f172a;border-radius:10px;margin-bottom:14px;">
                <tr>
                  <td style="padding:14px 16px;">
                    <div style="font-size:${fsMicro}px;font-weight:800;color:#047857;margin-bottom:6px;">결론부터 3줄 요약</div>
                    <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0">
                      ${briefingHtml}
                    </table>
                  </td>
                </tr>
              </table>
              ${topChartsHtml}
              ${cardsHtml}
              ${brokerNoteHtml}
              ${adsHtml}
              ${outlinksHtml}
              ${l3Html}
              <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="margin-top:8px;">
                <tr>
                  <td style="padding:8px 4px;font-size:${fsMicro}px;line-height:1.55;color:#475569;text-align:left;">
                    <div>${senderText} · 본 자료는 공개 통계와 보도를 정리한 참고 자료이며, 세무·법무 판단은 전문가에게 확인하시기 바랍니다.</div>
                    ${optOutHref ? `<div style="margin-top:4px;"><a href="${optOutHref}" style="color:#475569;text-decoration:underline;">수신거부</a></div>` : ""}
                  </td>
                </tr>
              </table>
            </td>
          </tr>
        </table>
      </td>
    </tr>
  </table>
</body>
</html>`;
}
