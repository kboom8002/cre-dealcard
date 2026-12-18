/**
 * GET /api/public/im-lite/[buildingId]/pdf?doc_id=xxx&tier=basic&editorialEdition=institutional_standard
 *
 * Single-SSOT 16:9 Vector PDF Download powered by MobileImPptxRenderer.prepareDeck() +
 * Headless Chromium Print-CSS (100% parity with PPTX + selectable Korean text).
 */
import { NextRequest, NextResponse } from 'next/server';
import { resolveImLiteRenderRequest } from '@/lib/im-lite/resolve-im-pptx-input';
import { recordFunnelEvent } from '@/lib/observability/funnel-slo';
import { createModuleLogger } from '@/lib/logger';
import {
  buildExportLeakBlockedPayload,
  scanHtmlForLeaks,
  scanPdfBufferForLeaks,
} from '@/domain/building/mobile-im/export-leak-scanner';

const log = createModuleLogger('im-lite-pdf-route');

export const runtime = 'nodejs';
export const maxDuration = 300;

export async function GET(
  req: NextRequest,
  { params }: { params: Promise<{ buildingId: string }> }
) {
  const { buildingId } = await params;

  const resolved = await resolveImLiteRenderRequest(req, buildingId, {
    rateLimitBucket: 'public_im_pdf',
    labelKo: 'PDF 다운로드',
  });
  if (!resolved.ok) {
    return resolved.response;
  }

  const {
    startedAt,
    pptxInput,
    effectiveTier,
    buildingName,
    disclosurePolicy,
    disclosureDenyTokens,
  } = resolved;

  try {
    const [{ MobileImPptxRenderer, resolveDeckVisualAssetsForPdf }, { renderPreparedDeckToVectorHtml }, { renderHtmlToVectorPdf }] =
      await Promise.all([
        import('@/domain/building/mobile-im/pptx/pptx-renderer'),
        import('@/domain/building/mobile-im/pdf/basic-im-vector-html'),
        import('@/lib/pdf/chromium-pdf-renderer'),
      ]);

    const renderer = new MobileImPptxRenderer();
    const deck = await renderer.prepareDeck(pptxInput);
    await resolveDeckVisualAssetsForPdf(deck);

    const vectorHtml = await renderPreparedDeckToVectorHtml(deck, { embedFonts: true });
    const canaryHits = vectorHtml.match(/\b(?:TEST-PRIVATE|QA-PRIVATE|QA-SECRET|QA-HIDDEN|QA-EXIF)-[A-Z0-9-]+\b/gi);
    if (canaryHits && canaryHits.length > 0) {
      return NextResponse.json(
        {
          ok: false,
          gateOutcome: '수정 필요',
          code: 'EXPORT_LEAK_DETECTED',
          errorCode: 'EXPORT_LEAK_DETECTED',
          markers: Array.from(new Set(canaryHits.map((m) => m.toUpperCase()))),
          error: '비공개 식별 표식이 포함된 PDF 내보내기는 차단되었습니다.',
        },
        { status: 422 },
      );
    }
    const htmlScan = scanHtmlForLeaks(vectorHtml, disclosureDenyTokens, disclosurePolicy);
    if (!htmlScan.ok) {
      log.warn(
        {
          buildingId,
          errorCode: htmlScan.errorCode,
          locations: htmlScan.hits.slice(0, 5).map((h) => ({
            category: h.category,
            location: h.location,
          })),
        },
        '[PDF] Vector HTML blocked by pre-export disclosure leak scanner',
      );
      return NextResponse.json(buildExportLeakBlockedPayload(htmlScan), { status: 422 });
    }

    const slideCount = (vectorHtml.match(/<section class="im-slide-page/g) || []).length;
    const pdfBuffer = await renderHtmlToVectorPdf(vectorHtml);

    const pdfScan = await scanPdfBufferForLeaks(pdfBuffer, disclosureDenyTokens, disclosurePolicy);
    if (!pdfScan.ok) {
      log.warn(
        {
          buildingId,
          errorCode: pdfScan.errorCode,
          locations: pdfScan.hits.slice(0, 5).map((h) => ({
            category: h.category,
            location: h.location,
          })),
        },
        '[PDF] Final PDF buffer blocked by disclosure leak scanner',
      );
      return NextResponse.json(buildExportLeakBlockedPayload(pdfScan), { status: 422 });
    }

    const safeName =
      buildingName
        .replace(/[^a-zA-Z0-9\u3131-\u318E\u3200-\u321E\uAC00-\uD7A3]/g, '_')
        .replace(/_+/g, '_')
        .replace(/^_|_$/g, '') + `_${effectiveTier === 'pro' ? 'Pro_IM' : 'Basic_IM'}_투자설명서.pdf`;

    recordFunnelEvent({
      funnel: 'deal_creation',
      outcome: 'ok',
      latencyMs: Date.now() - startedAt,
      entityId: buildingId,
      meta: { channel: 'pdf_chromium_vector', tier: effectiveTier, slideCount },
    });

    return new NextResponse(new Uint8Array(pdfBuffer), {
      status: 200,
      headers: {
        'Content-Type': 'application/pdf',
        'Content-Disposition': `attachment; filename*=UTF-8''${encodeURIComponent(safeName)}`,
        'X-Safe-Filename': encodeURIComponent(safeName),
        'Cache-Control': 'no-store',
        'X-Robots-Tag': 'noindex, nofollow',
        'X-Slide-Count': String(slideCount),
        'X-File-Size': String(pdfBuffer.length),
        'X-Pdf-Engine': 'chromium-vector',
      },
    });
  } catch (err) {
    log.error(`[PDF ${effectiveTier}] Generation failed:`, err);
    return NextResponse.json(
      {
        error: 'PDF generation failed',
        reason: '벡터 PDF 슬라이드를 생성하는 중 일시적인 오류가 발생했습니다.',
        suggestion: '잠시 후 다시 시도하거나 [인쇄용 미리보기]를 이용해 주세요.',
      },
      { status: 500 }
    );
  }
}
