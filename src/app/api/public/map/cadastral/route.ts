import { NextRequest, NextResponse } from 'next/server';
import { fetchCadastralMapImage, isVWorldMaintenanceActive } from '@/lib/external/vworld-wms-cadastral';
import {
  deriveSecondaryParcelPnu,
  isValidKoreanCoord,
  resolveCentroidByPnu,
} from '@/lib/external/vworld-pnu-centroid';
import { extractImDisclosurePolicyFromBody } from '@/domain/building/mobile-im/disclosure-policy';
import { checkRateLimit } from '@/lib/rate-limiter';
import { clientIp, isFirstPartyMapRequest } from '@/lib/security/public-map-guard';

export const runtime = 'nodejs';
export const maxDuration = 30;
export const dynamic = 'force-dynamic';

const MAP_RATE_LIMIT_PER_MINUTE = 60;

const PNU_RE = /^\d{19}$/;

export async function GET(request: NextRequest) {
  try {
    if (!isFirstPartyMapRequest(request)) {
      return NextResponse.json(
        { ok: false, error: '지도 표시 권한이 없습니다.' },
        { status: 403 },
      );
    }

    const allowed = await checkRateLimit(
      clientIp(request),
      'public_map_cadastral',
      MAP_RATE_LIMIT_PER_MINUTE,
      60_000,
    );
    if (!allowed) {
      return NextResponse.json(
        { ok: false, error: '잠시 후 다시 시도해 주세요.' },
        { status: 429 },
      );
    }

    const sp = request.nextUrl.searchParams;
    let rawPnu = (sp.get('pnu') || '').trim();
    const derivedSecondaryPnus: string[] = [];
    const rawBuildingId = (sp.get('buildingId') || '').trim();
    if (
      !PNU_RE.test(rawPnu) &&
      /^[a-zA-Z0-9_-]{6,80}$/.test(rawBuildingId)
    ) {
      const { createServiceClient } = await import('@/lib/supabase/service');
      const svc = createServiceClient();
      const isUuidId =
        /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(rawBuildingId);
      if (isUuidId) {
        const { data: wsRow } = await svc
          .from('workspace_items')
          .select('published_snapshot, draft_payload')
          .eq('building_id', rawBuildingId)
          .eq('kind', 'im')
          .order('updated_at', { ascending: false })
          .limit(1)
          .maybeSingle();
        const wsPayload = ((wsRow as any)?.published_snapshot ??
          (wsRow as any)?.draft_payload ??
          null) as Record<string, any> | null;
        if (wsPayload) {
          const dp = extractImDisclosurePolicyFromBody(wsPayload);
          if (dp.hideAddressDetail) {
            return new NextResponse(null, {
              status: 204,
              headers: {
                'Cache-Control': 'no-store',
                'X-Cadastral-Status': 'blind-policy',
              },
            });
          }
          const wsPnu = String(
            wsPayload.pnu ?? wsPayload.ssot_summary?.pnu ?? wsPayload.enrichment?.pnu ?? '',
          ).trim();
          if (PNU_RE.test(wsPnu)) {
            rawPnu = wsPnu;
          }
          const wsParcels = Array.isArray(wsPayload.parcels)
            ? wsPayload.parcels
            : Array.isArray(wsPayload.ssot_summary?.parcels)
              ? wsPayload.ssot_summary.parcels
              : [];
          if (PNU_RE.test(rawPnu)) {
            for (const p of wsParcels) {
              const pPnu = typeof p?.pnu === 'string' && PNU_RE.test(p.pnu.trim())
                ? p.pnu.trim()
                : deriveSecondaryParcelPnu(rawPnu, p?.jibun || p?.address || '');
              if (pPnu && pPnu !== rawPnu && !derivedSecondaryPnus.includes(pPnu)) {
                derivedSecondaryPnus.push(pPnu);
              }
            }
          }
        }

        if (!PNU_RE.test(rawPnu)) {
          const { data: bldRow } = await svc
            .from('buildings')
            .select('layers')
            .eq('id', rawBuildingId)
            .maybeSingle();
          const bldPnu =
            (typeof (bldRow as any)?.layers?.location?.pnu === 'string' &&
              (bldRow as any).layers.location.pnu.trim()) ||
            '';
          if (PNU_RE.test(bldPnu)) {
            rawPnu = bldPnu;
          }
        }
      }
      if (!PNU_RE.test(rawPnu)) {
        const { data: docRow } = await svc
          .from('document_objects')
          .select('body')
          .eq('building_id', rawBuildingId)
          .order('updated_at', { ascending: false })
          .limit(1)
          .maybeSingle();
        const body = ((docRow as any)?.body ?? {}) as Record<string, any>;
        const docPnu = String(
          body?.pnu ?? body?.ssot_summary?.pnu ?? body?.enrichment?.pnu ?? '',
        ).trim();
        if (PNU_RE.test(docPnu)) {
          rawPnu = docPnu;
        }
      }
      if (!PNU_RE.test(rawPnu)) {
        const { data: liteRow } = await svc
          .from('building_ssot_lite')
          .select('pnu, raw_payload')
          .eq('id', rawBuildingId)
          .maybeSingle();
        const litePnu = String(
          (liteRow as any)?.pnu ?? (liteRow as any)?.raw_payload?.pnu ?? '',
        ).trim();
        if (PNU_RE.test(litePnu)) {
          rawPnu = litePnu;
        }
      }
    }
    if (!PNU_RE.test(rawPnu)) {
      return NextResponse.json(
        { ok: false, error: '유효하지 않은 PNU입니다 (19자리 숫자 필요).' },
        { status: 400 },
      );
    }

    const rawPnusParam = (sp.get('pnus') || '').trim();
    const additionalPnus = Array.from(
      new Set([
        ...(rawPnusParam
          ? rawPnusParam
              .split(',')
              .map((s) => s.trim())
              .filter((s) => PNU_RE.test(s) && s !== rawPnu)
          : []),
        ...derivedSecondaryPnus,
      ]),
    ).slice(0, 5);

    const rawLat = sp.get('lat');
    const rawLng = sp.get('lng');
    const parsedLat = rawLat !== null && rawLat.trim() !== '' ? Number(rawLat) : NaN;
    const parsedLng = rawLng !== null && rawLng.trim() !== '' ? Number(rawLng) : NaN;

    let coords: { lat: number; lng: number } | null = isValidKoreanCoord(
      parsedLat,
      parsedLng,
    )
      ? { lat: parsedLat, lng: parsedLng }
      : null;

    if (!coords) {
      coords = await resolveCentroidByPnu(rawPnu);
    }

    if (!coords) {
      return NextResponse.json(
        { ok: false, error: '지적도 좌표를 확인할 수 없습니다.' },
        { status: 404 },
      );
    }

    const result = await fetchCadastralMapImage(
      coords.lat,
      coords.lng,
      800,
      600,
      150,
      rawPnu,
      additionalPnus,
    );

    if (!result) {
      return new NextResponse(null, {
        status: 204,
        headers: {
          'Cache-Control': 'no-store',
          'X-Cadastral-Status': isVWorldMaintenanceActive()
            ? 'vworld-maintenance'
            : 'vworld-unavailable',
        },
      });
    }

    const pngBuffer = Buffer.isBuffer(result.buffer)
      ? result.buffer
      : typeof result.base64 === 'string' && result.base64.includes('base64,')
        ? Buffer.from(result.base64.split('base64,')[1], 'base64')
        : null;

    if (!pngBuffer || pngBuffer.length === 0) {
      return new NextResponse(null, {
        status: 204,
        headers: {
          'Cache-Control': 'no-store',
          'X-Cadastral-Status': 'empty-image',
        },
      });
    }

    return new NextResponse(new Uint8Array(pngBuffer), {
      status: 200,
      headers: {
        'Content-Type': 'image/png',
        'Cache-Control': 'public, max-age=86400, s-maxage=86400',
      },
    });
  } catch {
    return NextResponse.json(
      { ok: false, error: '지적도 요청 처리 중 오류가 발생했습니다.' },
      { status: 500 },
    );
  }
}
