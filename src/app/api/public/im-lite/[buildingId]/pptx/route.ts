/**
 * GET /api/public/im-lite/[buildingId]/pptx?doc_id=xxx&tier=basic&preset=golden_institutional
 *
 * Mobile IM PPTX 다운로드 (Basic / Pro)
 * Vercel Pro: runtime=nodejs, maxDuration=300
 */
import { NextRequest, NextResponse } from 'next/server';
import { resolveImLiteRenderRequest } from '@/lib/im-lite/resolve-im-pptx-input';
import { recordFunnelEvent } from '@/lib/observability/funnel-slo';
import { createModuleLogger } from '@/lib/logger';
import {
  buildExportLeakBlockedPayload,
  scanPptxBufferForLeaks,
} from '@/domain/building/mobile-im/export-leak-scanner';
import { IM_DISCLOSURE_POLICY_IMPL_VERSION } from '@/domain/building/mobile-im/disclosure-policy';

const log = createModuleLogger('route');

export const runtime = 'nodejs';
export const maxDuration = 300; // Vercel Pro — 24p Pro 덱 대응

export async function GET(
  req: NextRequest,
  { params }: { params: Promise<{ buildingId: string }> }
) {
  const { buildingId } = await params;
  const searchParams = req.nextUrl.searchParams;

  const resolved = await resolveImLiteRenderRequest(req, buildingId, {
    rateLimitBucket: 'public_im_pptx',
    labelKo: 'PPTX 다운로드',
  });
  if (!resolved.ok) {
    return resolved.response;
  }

  const {
    startedAt,
    pptxInput,
    effectiveTier,
    quickRec,
    supabase,
    buildingName,
    disclosurePolicy,
    disclosureDenyTokens,
  } = resolved;

  try {
    const serializedPptxInput = JSON.stringify(pptxInput || {});
    const canaryHits = serializedPptxInput.match(
      /\b(?:TEST-PRIVATE|QA-PRIVATE|QA-SECRET|QA-HIDDEN|QA-EXIF)-[A-Z0-9-]+\b/gi,
    );
    if (canaryHits && canaryHits.length > 0) {
      return NextResponse.json(
        {
          ok: false,
          gateOutcome: '수정 필요',
          code: 'EXPORT_LEAK_DETECTED',
          errorCode: 'EXPORT_LEAK_DETECTED',
          markers: Array.from(new Set(canaryHits.map((m) => m.toUpperCase()))),
          error: '비공개 식별 표식이 포함된 PPTX 내보내기는 차단되었습니다.',
        },
        { status: 422 },
      );
    }
    const { MobileImPptxRenderer } = await import(
      '@/domain/building/mobile-im/pptx/pptx-renderer'
    );
    const renderer = new MobileImPptxRenderer();
    const result = await renderer.render(pptxInput);

    const leakScan = await scanPptxBufferForLeaks(
      result.buffer,
      disclosureDenyTokens,
      disclosurePolicy,
    );
    if (!leakScan.ok) {
      log.warn(
        {
          buildingId,
          errorCode: leakScan.errorCode,
          locations: leakScan.hits.slice(0, 5).map((h) => ({
            category: h.category,
            location: h.location,
          })),
        },
        '[PPTX] Export blocked by pre-export disclosure leak scanner',
      );
      return NextResponse.json(buildExportLeakBlockedPayload(leakScan), { status: 422 });
    }

    const disclosureTag = disclosurePolicy.hideAddressDetail ? '동까지만_비공개' : '상세_승인고객용';
    const hhmm = new Date(startedAt + 9 * 3600 * 1000).toISOString().slice(11, 16).replace(':', '');
    const ymd = new Date(startedAt + 9 * 3600 * 1000).toISOString().slice(0, 10).replace(/-/g, '');
    const safeName =
      `${disclosureTag}_` +
      buildingName
        .replace(/[^a-zA-Z0-9\u3131-\u318E\u3200-\u321E\uAC00-\uD7A3]/g, '_')
        .replace(/_+/g, '_')
        .replace(/^_|_$/g, '') +
      `_${effectiveTier === 'pro' ? 'Pro_IM' : 'Basic_IM'}_${ymd}_${hhmm}.pptx`;

    if (!quickRec?.fullDocBody && searchParams.get('direct') !== '1') {
      const { createHash } = await import('crypto');
      const scopeTag = createHash('sha256')
        .update(
          JSON.stringify({
            docId: pptxInput.docId ?? null,
            revisionKey: pptxInput.revisionKey ?? null,
            disclosurePolicy,
            policyImplVersion: IM_DISCLOSURE_POLICY_IMPL_VERSION,
            grantScope: pptxInput.grantScope ?? null,
          }),
        )
        .digest('hex')
        .slice(0, 8);
      const contentHash16 = createHash('sha256').update(result.buffer).digest('hex').slice(0, 16);
      const filePath = `im-pptx/${buildingId}/${effectiveTier}_${scopeTag}_${contentHash16}.pptx`;

      const { error: uploadError } = await supabase.storage
        .from('Exports')
        .upload(filePath, result.buffer, {
          contentType:
            'application/vnd.openxmlformats-officedocument.presentationml.presentation',
          upsert: true,
        });

      if (uploadError) {
        log.warn('[PPTX] Storage upload failed, returning direct download:', uploadError);
      } else {
        const { data: signedData } = await supabase.storage
          .from('Exports')
          .createSignedUrl(filePath, 1800, { download: safeName });

        if (signedData?.signedUrl) {
          recordFunnelEvent({
            funnel: 'deal_creation',
            outcome: 'ok',
            latencyMs: Date.now() - startedAt,
            entityId: buildingId,
            meta: { channel: 'pptx_signed_redirect', tier: effectiveTier },
          });
          return NextResponse.redirect(signedData.signedUrl, 302);
        }
      }
    }

    recordFunnelEvent({
      funnel: 'deal_creation',
      outcome: 'ok',
      latencyMs: Date.now() - startedAt,
      entityId: buildingId,
      meta: { channel: 'pptx_direct_download', tier: effectiveTier },
    });

    return new NextResponse(new Uint8Array(result.buffer), {
      status: 200,
      headers: {
        'Content-Type':
          'application/vnd.openxmlformats-officedocument.presentationml.presentation',
        'Content-Disposition': `attachment; filename*=UTF-8''${encodeURIComponent(safeName)}`,
        'X-Safe-Filename': encodeURIComponent(safeName),
        'Cache-Control': 'no-store',
        'X-Robots-Tag': 'noindex, nofollow',
        'X-Slide-Count': String(result.slideCount),
        'X-File-Size': String(result.fileSizeBytes),
        'X-Warnings': encodeURIComponent(JSON.stringify(result.warnings.slice(0, 10))),
        'X-Audit-Violations': String(result.auditReport?.totalViolations ?? 0),
        'X-Audit-Layout': encodeURIComponent(JSON.stringify(result.auditReport?.layoutViolations ?? [])),
        'X-Audit-Standard': encodeURIComponent(JSON.stringify(result.auditReport?.standardViolations ?? [])),
      },
    });
  } catch (err: any) {
    log.error(`[PPTX ${effectiveTier}] Generation failed:`, err);
    return NextResponse.json(
      {
        error: 'PPTX generation failed',
        reason: 'PPTX 슬라이드를 생성하는 중 일시적인 오류가 발생했습니다.',
        suggestion: '잠시 후 다시 시도하거나 [기본 IM 수정·재생성]을 실행해 주세요.',
      },
      { status: 500 }
    );
  }
}
