import { NextRequest, NextResponse } from 'next/server';
import { requireBroker, type AuthGuardResult } from '@/lib/auth-guard';
import { assertStudioDealOwner } from '@/lib/authz/studio-owner';
import {
  studioService,
  buildBasicImSlideDefaults,
} from '@/domain/building/pptx-studio/studio-service';
import { recordStudioTelemetryEvent } from '@/domain/building/pptx-studio/studio-telemetry';
import { resolveOrSynthesizeQuickImRecord } from '@/lib/im-lite/quick-generate-store';
import { createServiceClient } from '@/lib/supabase/service';
import type { ReleaseTier } from '@/domain/building/im-core/release-tier';
import {
  getEditorialEditionSpec,
  isEditorialEditionId,
} from '@/domain/building/mobile-im/pptx/pptx-theme';
import {
  extractImDisclosurePolicyFromBody,
  maskImAddressToDong,
} from '@/domain/building/mobile-im/disclosure-policy';
import { stripPrivateBrokerMemoFromBody } from '@/domain/building/mobile-im/broker-extras';
import {
  buildDisclosureDenyTokens,
  buildExportLeakBlockedPayload,
  sanitizeTextWithDisclosurePolicy,
  scanHtmlForLeaks,
  scanPdfBufferForLeaks,
  scanPptxBufferForLeaks,
} from '@/domain/building/mobile-im/export-leak-scanner';
import {
  scrubBodyForBlindPptxExport,
  scrubBuildingForBlindPptxExport,
} from '@/lib/im-lite/blind-pptx-scrubber';

export const maxDuration = 300;

const isUuid = (v: string) =>
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(v);

function escHtml(s: string): string {
  return String(s || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function injectStudioPrintPreviewToolbar(
  html: string,
  info: { slideCount: number; editionLabel: string; fontFamilies: string[] },
): string {
  const fontText =
    info.fontFamilies.length > 0 ? info.fontFamilies.join(' · ') : 'Pretendard';
  const barCss = `<style id="studio-print-preview-style">
.studio-print-bar{position:sticky;top:0;z-index:9999;display:flex;align-items:center;justify-content:space-between;gap:12px;padding:10px 18px;background:#0F172A;color:#F8FAFC;font-family:'Pretendard','Noto Sans KR',sans-serif;font-size:13px;border-bottom:1px solid #334155;box-shadow:0 4px 12px rgba(15,23,42,.28)}
.studio-print-bar-meta{display:flex;align-items:center;gap:10px;flex-wrap:wrap}
.studio-print-badge{display:inline-flex;align-items:center;padding:3px 9px;border-radius:999px;background:#1E293B;color:#E2E8F0;font-weight:700;font-size:12px;border:1px solid #334155}
.studio-print-btn{appearance:none;border:0;border-radius:8px;padding:8px 14px;background:#2563EB;color:#FFFFFF;font-weight:800;font-size:13px;cursor:pointer}
.studio-print-btn:hover{background:#1D4ED8}
@media print{.studio-print-bar{display:none!important}}
</style>`;
  const barHtml = `<div class="studio-print-bar" role="region" aria-label="인쇄 미리보기 도구 막대">
  <div class="studio-print-bar-meta">
    <strong>실제 출력 1:1 미리보기</strong>
    <span class="studio-print-badge">${info.slideCount}면</span>
    <span class="studio-print-badge">${escHtml(info.editionLabel)}</span>
    <span class="studio-print-badge">내장 서체: ${escHtml(fontText)}</span>
  </div>
  <button type="button" class="studio-print-btn" onclick="window.print()">인쇄 / PDF 저장</button>
</div>`;

  let out = html.includes('</head>') ? html.replace('</head>', `${barCss}</head>`) : `${barCss}${html}`;
  out = out.includes('<body>') ? out.replace('<body>', `<body>\n${barHtml}`) : `${barHtml}${out}`;
  return out;
}

export async function GET(
  req: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  const startedAt = Date.now();
  const isTestBypass = Boolean(process.env.NODE_ENV === 'test' && req.headers.get('x-test-bypass'));
  let studioGuard: AuthGuardResult | null = null;
  if (!isTestBypass) {
    const guard = await requireBroker(req);
    if (guard.error) return guard.error;
    studioGuard = guard;
  }

  const { id } = await params;
  const searchParams = req.nextUrl.searchParams;
  const rawFormat = (searchParams.get('format') || 'pptx').trim().toLowerCase();
  if (rawFormat !== 'pptx' && rawFormat !== 'pdf' && rawFormat !== 'html') {
    return NextResponse.json(
      { ok: false, error: 'Unsupported format. Expected pptx, pdf, or html.' },
      { status: 400 }
    );
  }
  const exportFormat = rawFormat as 'pptx' | 'pdf' | 'html';
  const autoprint = searchParams.get('autoprint') === '1';
  const queryEditorialEdition =
    searchParams.get('editorialEdition') || searchParams.get('edition') || undefined;
  const rawQueryLayoutProfile =
    searchParams.get('layoutProfile') || searchParams.get('layout_profile') || undefined;
  const queryLayoutProfile =
    rawQueryLayoutProfile === 'v2.0' || rawQueryLayoutProfile === 'v2.5'
      ? rawQueryLayoutProfile
      : undefined;
  const queryVisualPreset = searchParams.get('visualPreset') || searchParams.get('preset') || undefined;
  const queryBrandAccent = searchParams.get('brandAccent') || undefined;
  const queryCoverStyle = searchParams.get('coverStyle') || undefined;
  const queryLayoutStyle = searchParams.get('layoutStyle') || undefined;
  const queryHeaderFooterRaw = searchParams.get('headerFooter') || undefined;
  let queryHeaderFooter: Record<string, any> | undefined;
  if (queryHeaderFooterRaw) {
    try {
      const parsed = JSON.parse(queryHeaderFooterRaw);
      if (parsed && typeof parsed === 'object') queryHeaderFooter = parsed;
    } catch {
      // ignore invalid query JSON
    }
  }

  try {
    let project;
    try { project = await studioService.getProject(id); }
    catch { project = await studioService.findProjectByDealId(id); }

    // P-C4: cold start로 in-memory 유실 시 DB에서 자동 복구
    if (!project) {
      // P0-SEC: 복구(프로젝트 재생성) 전에 대상 dealId 소유권부터 확인
      const deniedRecovery = await assertStudioDealOwner(studioGuard, id.replace(/^basic-/, ''));
      if (deniedRecovery) return deniedRecovery;
      try {
        const actualId = id.replace(/^basic-/, '');
        const recoverySupabase = createServiceClient();
        let recoveryDoc: any = null;
        if (isUuid(actualId)) {
          const { data: recoveryDocs } = await recoverySupabase
            .from('document_objects')
            .select('id, title, body, building_id')
            .or(`building_id.eq.${actualId},id.eq.${actualId}`)
            .in('document_type', ['mobile_im', 'im_lite', 'im_lite_draft', 'blind_teaser'])
            .order('created_at', { ascending: false })
            .limit(3);

          recoveryDoc = (recoveryDocs || []).find(
            (d: any) => d?.body && !Array.isArray(d.body.slides)
          );
        }
        if (recoveryDoc?.body) {
          project = await studioService.createBasicImProject(actualId, recoveryDoc.title || 'Basic IM', recoveryDoc.body);
          console.warn(`[basic-im-studio/download] P-C4: cold start 복구 후 프로젝트 재생성 (${actualId})`);
        } else {
          const synth = await resolveOrSynthesizeQuickImRecord(actualId, recoverySupabase);
          if (synth) {
            project = await studioService.createBasicImProject(
              actualId,
              synth.buildingName || 'Basic IM',
              synth.fullDocBody || {}
            );
            console.warn(`[basic-im-studio/download] P-C4: QuickImStore 복구 후 프로젝트 재생성 (${actualId})`);
          }
        }
      } catch (recoverErr) {
        console.warn('[basic-im-studio/download] P-C4: 복구 실패:', recoverErr);
      }
    }

    if (!project) {
      return NextResponse.json({ ok: false, error: 'Project not found' }, { status: 404 });
    }

    // P0-SEC: 프로젝트 소유권 = dealId(매물/원본 문서) 소유권. 소유자·admin 만 접근.
    const denied = await assertStudioDealOwner(studioGuard, project.dealId);
    if (denied) return denied;

    // ── Collect Studio Slide Overrides, Hidden Slides, Slide Order, and Theme/HeaderFooter ──
    const studioSlideOverrides: Record<string, Record<string, any>> = {};
    const studioInitialOverrides: Record<string, Record<string, any>> = {};
    const studioSlideTitles: Record<string, { title?: string; kicker?: string; layoutType?: string }> = {};
    const studioHiddenDataKeys: string[] = [];
    const studioSlideOrder: string[] = [];

    for (const slide of project.slides || []) {
      const dk = slide.dataKey || '';
      if (!dk) continue;
      if (slide.hidden && dk !== 'cover' && dk !== 'closing') {
        studioHiddenDataKeys.push(dk);
      } else {
        studioSlideOrder.push(dk);
      }
      if (slide.slideOverrides && Object.keys(slide.slideOverrides).length > 0) {
        studioSlideOverrides[dk] = {
          ...(studioSlideOverrides[dk] ?? {}),
          ...slide.slideOverrides,
        };
      }
      if (slide.initialOverrides && Object.keys(slide.initialOverrides).length > 0) {
        studioInitialOverrides[dk] = {
          ...(studioInitialOverrides[dk] ?? {}),
          ...slide.initialOverrides,
        };
      }
      studioSlideTitles[dk] = {
        title: slide.title,
        kicker: slide.kicker,
        layoutType: slide.layoutType,
      };
    }

    // ── Fetch building data from Supabase for enrichment ──
    const supabase = createServiceClient();
    let doc: Record<string, any> | null = null;
    let building: Record<string, any> | null = null;
    let broker: Record<string, any> | null = null;

    try {
      if (isUuid(project.dealId)) {
        const { data: docRows } = await supabase
          .from('document_objects')
          .select('id, title, body, building_id, broker_id, owner_id, document_type')
          .or(`building_id.eq.${project.dealId},id.eq.${project.dealId}`)
          .in('document_type', ['mobile_im', 'im_lite', 'im_lite_draft', 'blind_teaser'])
          .order('created_at', { ascending: false })
          .limit(3);

        // Select the latest real IM document (not a PptxProject row)
        doc = (docRows || []).find((r: any) => r?.body && !Array.isArray(r.body.slides)) ?? null;
      }

      const targetBuildingId = doc?.building_id || project.dealId;
      if (targetBuildingId && isUuid(targetBuildingId)) {
        const { data: bldg } = await supabase
          .from('building_ssot_lite')
          .select('*')
          .eq('id', targetBuildingId)
          .maybeSingle();
        building = bldg;
      }

      const ownerId = doc?.broker_id ?? doc?.owner_id ?? building?.owner_id;
      const { fetchBrokerContact, toPptxBrokerInput } = await import('@/domain/broker/broker-contact');
      broker = toPptxBrokerInput(await fetchBrokerContact(supabase, ownerId)) ?? null;
    } catch (err) {
      console.warn('[basic-im-studio/download] DB lookup failed, proceeding with overrides only:', err);
    }

    const baseBody = doc?.body ?? project.buildingContext ?? {};
    const studioDocBody = baseBody;
    const initialOverrides =
      Object.keys(studioInitialOverrides).length > 0
        ? studioInitialOverrides
        : buildBasicImSlideDefaults(structuredClone(studioDocBody));

    // Apply closing/cover broker overrides to broker object if specified in Studio
    const closingOv = studioSlideOverrides['closing'] || {};
    const coverOv = studioSlideOverrides['cover'] || {};
    const effectiveHeaderFooter = queryHeaderFooter
      ? { ...(project.headerFooter ?? {}), ...queryHeaderFooter }
      : (project.headerFooter ?? null);
    const effectiveCompanyName =
      effectiveHeaderFooter?.companyName ||
      closingOv.brokerCompany ||
      coverOv.brokerCompany ||
      broker?.company_name;

    const effectiveBroker = {
      ...(broker || {}),
      company_name: effectiveCompanyName || broker?.company_name || '',
      display_name: closingOv.brokerName || coverOv.brokerName || broker?.display_name || '',
      representative_name:
        closingOv.representativeName || coverOv.representativeName || broker?.representative_name || '',
      phone: closingOv.brokerPhone || coverOv.brokerPhone || broker?.phone || '',
      email: closingOv.brokerEmail || broker?.email || '',
      registration_no: closingOv.brokerRegNo || coverOv.brokerRegNo || broker?.registration_no || '',
      office_address:
        closingOv.officeAddress || coverOv.officeAddress || broker?.office_address || '',
    };

    const effectiveEditorialEdition = isEditorialEditionId(queryEditorialEdition)
      ? queryEditorialEdition
      : isEditorialEditionId(project.editorialEdition)
        ? project.editorialEdition
        : isEditorialEditionId(baseBody?._studioThemeOverrides?.editorialEdition)
          ? baseBody._studioThemeOverrides.editorialEdition
          : undefined;
    const effectiveVisualPreset = queryVisualPreset || project.visualPreset || 'credeal_basic';
    const effectiveBrandAccent = queryBrandAccent || project.brandAccent || undefined;
    const coverLayoutType = studioSlideTitles['cover']?.layoutType;
    const rawCoverStyle = (queryCoverStyle || project.coverStyle) as any;
    const effectiveCoverStyle =
      (!rawCoverStyle || rawCoverStyle === 'institutional_masses') && coverLayoutType === 'A01_SPLIT'
        ? 'split'
        : (!rawCoverStyle || rawCoverStyle === 'institutional_masses') && coverLayoutType === 'A01_HERO'
        ? 'hero_dark'
        : rawCoverStyle;
    const effectiveLayoutStyle = (queryLayoutStyle || project.layoutStyle) as any;

    const effectiveLayoutProfile =
      queryLayoutProfile ??
      ((project as any).layoutProfile === 'v2.0' || (project as any).layoutProfile === 'v2.5'
        ? (project as any).layoutProfile
        : undefined) ??
      (baseBody?.broker_extras?.layout_profile === 'v2.0' ||
      baseBody?.broker_extras?.layout_profile === 'v2.5'
        ? baseBody.broker_extras.layout_profile
        : undefined);
    const fullBody: Record<string, any> = {
      ...studioDocBody,
      ...studioSlideOverrides,
      preset: 'credeal_basic',
      ...(effectiveLayoutProfile
        ? {
            broker_extras: {
              ...((studioDocBody?.broker_extras && typeof studioDocBody.broker_extras === 'object')
                ? studioDocBody.broker_extras
                : {}),
              layout_profile: effectiveLayoutProfile,
            },
          }
        : {}),
      ...(effectiveEditorialEdition ? { editorialEdition: effectiveEditorialEdition } : {}),
      _studioSlideOverrides: studioSlideOverrides,
      _studioInitialOverrides: initialOverrides,
      _studioSlideTitles: studioSlideTitles,
      _studioHiddenDataKeys: studioHiddenDataKeys,
      _studioSlideOrder: studioSlideOrder,
      _studioHeaderFooter: effectiveHeaderFooter,
      _studioThemeOverrides: {
        ...(effectiveEditorialEdition ? { editorialEdition: effectiveEditorialEdition } : {}),
        visualPreset: effectiveVisualPreset,
        brandAccent: effectiveBrandAccent,
        coverStyle: effectiveCoverStyle,
        layoutStyle: effectiveLayoutStyle,
      },
    };
    (studioDocBody as any)._studioInitialOverrides = initialOverrides;

    // Sync edited Studio Rent Roll tenantData into fullBody.floor_leases & rentRoll
    const rrSlideOv = studioSlideOverrides['rentroll'] || studioSlideOverrides['rentRoll'];
    const rrInitOv = initialOverrides['rentroll'] || initialOverrides['rentRoll'];
    if (Array.isArray(rrSlideOv?.tenantData) && rrSlideOv.tenantData.length > 0) {
      const isTenantDataEdited =
        !rrInitOv?.tenantData ||
        JSON.stringify(rrSlideOv.tenantData) !== JSON.stringify(rrInitOv.tenantData);
      if (isTenantDataEdited) {
        fullBody.floor_leases = rrSlideOv.tenantData;
        fullBody.rentRoll = rrSlideOv.tenantData;
        if (fullBody.ssot_summary && typeof fullBody.ssot_summary === 'object') {
          fullBody.ssot_summary = {
            ...fullBody.ssot_summary,
            floor_leases: rrSlideOv.tenantData,
          };
        }
      }
    }

    // Sync Studio gallery photo curation (hero/exterior/caption/exclusion) into fullBody.photos_v2 & photos
    const rawStudioPhotos = studioSlideOverrides['gallery']?.photos;
    if (Array.isArray(rawStudioPhotos) && rawStudioPhotos.length > 0) {
      const curatedPhotos = rawStudioPhotos.filter(
        (p: any) => p && p.included !== false && p.excluded !== true && p.url
      );
      if (curatedPhotos.length > 0) {
        fullBody.photos_v2 = curatedPhotos;
        fullBody.photos = curatedPhotos;
      }
    }

    // If user added/edited comps in Studio and un-hid the comps slide, ensure manual_comps & broker_extras.market_comps are populated
    const rawStudioComps =
      studioSlideOverrides['comps']?.comparables ||
      studioSlideOverrides['comps']?.compsRows;
    if (
      Array.isArray(rawStudioComps) &&
      rawStudioComps.length > 0 &&
      !studioHiddenDataKeys.includes('comps')
    ) {
      const normalizedComps = rawStudioComps
        .map((c: any) => {
          if (!c || typeof c !== 'object') return null;
          const location = String(c.location || c.name || c.address || '').trim();
          if (!location) return null;
          const as_of = String(c.as_of || c.trade_date || c.date || '').trim();
          const parseNum = (v: unknown): number => {
            if (typeof v === 'number' && Number.isFinite(v)) return v;
            const n = parseFloat(String(v || '').replace(/[^0-9.-]/g, ''));
            return Number.isFinite(n) ? n : 0;
          };
          const price_eok = parseNum(c.price_eok ?? c.price);
          const land_area_pyeong = parseNum(c.land_area_pyeong ?? c.land_pyeong);
          const land_price_per_pyeong_manwon =
            parseNum(c.land_price_per_pyeong_manwon ?? c.land_unit_manwon) ||
            (price_eok > 0 && land_area_pyeong > 0 ? Math.round((price_eok * 10000) / land_area_pyeong) : 0);
          if (price_eok <= 0 && land_price_per_pyeong_manwon <= 0) return null;
          return {
            kind: c.kind === 'listing' ? 'listing' : 'transaction',
            location,
            ...(as_of && as_of !== '-' ? { as_of } : {}),
            ...(price_eok > 0 ? { price_eok } : {}),
            ...(land_area_pyeong > 0 ? { land_area_pyeong } : {}),
            ...(land_price_per_pyeong_manwon > 0 ? { land_price_per_pyeong_manwon } : {}),
            ...(c.note ? { note: String(c.note) } : {}),
          };
        })
        .filter(Boolean);
      if (normalizedComps.length > 0) {
        fullBody.manual_comps = normalizedComps;
        fullBody.broker_extras = {
          ...(fullBody.broker_extras || {}),
          market_comps: normalizedComps,
        };
      }
    }

    // Determine posture & grade
    const posture = baseBody.investment_posture
      ?? baseBody.investmentPosture
      ?? baseBody.posture
      ?? baseBody.identity?.investmentPosture
      ?? baseBody.ssot_summary?.investment_posture
      ?? building?.investment_posture
      ?? 'income';

    let grade = baseBody.dataGrade ?? baseBody.dataCompleteness?.qualityGrade ?? baseBody.grade;
    if (!grade) {
      try {
        const { computeDataQualityBadge, tierToGrade } = await import(
          '@/domain/building/mobile-im/data-quality-badge'
        );
        const ssot = baseBody.ssot_summary ?? {};
        const badge = computeDataQualityBadge({
          hasAddress: !!(ssot.address || ssot.raw_address),
          hasPublicData: !!(baseBody.external_data?.buildingRegister || ssot.building_register_source === 'api'),
          hasMonthlyRent: !!(ssot.monthly_rent_total_krw || baseBody.financial?.monthlyRentKrw),
          hasVacancy: ssot.vacancy_pct != null || !!ssot.vacancy_signal,
          hasPhotos: !!(baseBody.photos_v2?.length || baseBody.photos?.length),
          hasAskingPrice: !!(ssot.asking_price_manwon || ssot.price_band),
          hasFloorLeases: !!(baseBody.floor_leases?.length || baseBody.rentRoll?.length),
          hasTotalGrossArea: !!(ssot.total_gross_area_sqm || ssot.size_signal),
          hasLandArea: !!(ssot.land_area_sqm),
        }, posture as any);
        grade = tierToGrade(badge.tier);
      } catch {
        grade = 'B';
      }
    }
    if (grade === 'D') {
      return NextResponse.json(
        {
          ok: false,
          error: 'Grade D documents cannot be exported to PPTX [G30]',
          reason: '건물 기본 정보(주소·매매 희망가·임대 조건 중 필수 항목)가 부족하여 슬라이드를 구성할 수 없습니다.',
          qualityGrade: 'D',
        },
        { status: 422 }
      );
    }

    const { MobileImPptxRenderer } = await import(
      '@/domain/building/mobile-im/pptx/pptx-renderer'
    );
    const renderer = new MobileImPptxRenderer();

    const disclosurePolicy = extractImDisclosurePolicyFromBody(fullBody);
    const rawCoverTitle =
      coverOv.title || project.title?.replace(/\s*Basic\s*IM$/i, '') || doc?.title || 'Basic IM';
    const disclosureDenyTokens = buildDisclosureDenyTokens({
      docBody: fullBody,
      building,
      title: rawCoverTitle,
      broker: effectiveBroker,
      policy: disclosurePolicy,
    });
    const coverTitle =
      sanitizeTextWithDisclosurePolicy(
        String(rawCoverTitle),
        'title',
        disclosurePolicy,
        disclosureDenyTokens,
      ) ||
      maskImAddressToDong(
        String(fullBody?.ssot_summary?.address || building?.address || ''),
        disclosurePolicy,
      ) ||
      'Basic IM';

    const sanitizedBody = scrubBodyForBlindPptxExport(
      stripPrivateBrokerMemoFromBody(fullBody),
      disclosurePolicy,
      disclosureDenyTokens,
    );
    const safeBuildingForExport = scrubBuildingForBlindPptxExport(building, disclosurePolicy);
    const isBlindExport = Boolean(
      fullBody.is_blind ||
        fullBody.isBlind ||
        fullBody.blind ||
        fullBody.disclosure_policy?.mode === 'blind' ||
        disclosurePolicy.hideAddressDetail ||
        disclosurePolicy.hideTenantNames
    );
    const effectiveProfileLabel = effectiveLayoutProfile || 'v2.0';
    const effectiveEditionLabel = effectiveEditorialEdition || 'institutional_standard';
    const exposedHeaders =
      'X-Slide-Count, X-File-Size, X-Warnings, X-Audit-Violations, X-Embedded-Fonts, X-Embedded-Font-Count, X-Layout-Profile, X-Editorial-Edition, X-Pdf-Engine';

    const pptxInput = {
      buildingId: project.dealId,
      docId: doc?.id || project.id,
      revisionKey: String((doc as any)?.updated_at || (project as any).updatedAt || fullBody.approved_at || ''),
      grantScope: 'studio_download',
      disclosurePolicy,
      preset: 'credeal_basic',
      editorialEdition: effectiveEditorialEdition,
      visualPreset: effectiveVisualPreset,
      brandAccent: effectiveBrandAccent,
      logoUrl: effectiveHeaderFooter?.logoUrl || undefined,
      posture,
      grade,
      incomeArchetype: baseBody.incomeArchetype ?? undefined,
      hasViolation: baseBody.hasViolation ?? baseBody.violationStatus === 'exists',
      hasJointCollateral: baseBody.hasJointCollateral ?? false,
      releaseTier: (baseBody.releaseTier as ReleaseTier) || 'decision_im',
      docno: (() => {
        const explicit = typeof baseBody.docno === 'string' ? baseBody.docno.trim() : '';
        if (explicit && !/^IM-[A-F0-9]{6}(?:-B)?$/i.test(explicit)) return explicit;
        const dateStamp = new Date().toISOString().slice(0, 10).replace(/-/g, '.');
        return `CREDEAL IM · ${dateStamp}`;
      })(),
      doc: {
        title: coverTitle,
        body: sanitizedBody,
        sections: baseBody.sections,
      },
      building: safeBuildingForExport || undefined,
      broker: effectiveBroker,
      provenance: baseBody.provenance ?? {},
      supabase,
    };

    const safeTitle = (coverTitle || 'Basic_IM').replace(/[^a-zA-Z0-9\u3131-\u318E\u3200-\u321E\uAC00-\uD7A3]/g, '_');

    if (exportFormat === 'html' || exportFormat === 'pdf') {
      const [{ resolveDeckVisualAssetsForPdf }, { renderPreparedDeckToVectorHtml }] =
        await Promise.all([
          import('@/domain/building/mobile-im/pptx/pptx-renderer'),
          import('@/domain/building/mobile-im/pdf/basic-im-vector-html'),
        ]);

      const deck = await renderer.prepareDeck(pptxInput);
      await resolveDeckVisualAssetsForPdf(deck);

      const vectorHtml = await renderPreparedDeckToVectorHtml(deck, {
        embedFonts: true,
        autoprint: exportFormat === 'html' && autoprint,
      });

      const canaryHits = vectorHtml.match(/\b(?:TEST-PRIVATE|QA-PRIVATE|QA-SECRET|QA-HIDDEN|QA-EXIF)-[A-Z0-9-]+\b/gi);
      if (canaryHits && canaryHits.length > 0) {
        recordStudioTelemetryEvent({
          action: exportFormat === 'html' ? 'export_print_preview' : 'export_pdf',
          dealId: project.dealId,
          projectId: project.id,
          channel: exportFormat === 'html' ? 'html_preview' : 'pdf',
          layoutProfile: effectiveProfileLabel,
          editorialEdition: effectiveEditionLabel,
          posture,
          isBlind: isBlindExport,
          latencyMs: Date.now() - startedAt,
          outcome: 'failed',
          errorCode: 'EXPORT_LEAK_DETECTED',
          skipDbPersist: isTestBypass,
        });
        return NextResponse.json(
          {
            ok: false,
            gateOutcome: '수정 필요',
            code: 'EXPORT_LEAK_DETECTED',
            errorCode: 'EXPORT_LEAK_DETECTED',
            markers: Array.from(new Set(canaryHits.map((m) => m.toUpperCase()))),
            error: '비공개 식별 표식이 포함된 내보내기는 차단되었습니다.',
          },
          { status: 422 }
        );
      }

      const htmlScan = scanHtmlForLeaks(vectorHtml, disclosureDenyTokens, disclosurePolicy);
      if (!htmlScan.ok) {
        recordStudioTelemetryEvent({
          action: exportFormat === 'html' ? 'export_print_preview' : 'export_pdf',
          dealId: project.dealId,
          projectId: project.id,
          channel: exportFormat === 'html' ? 'html_preview' : 'pdf',
          layoutProfile: effectiveProfileLabel,
          editorialEdition: effectiveEditionLabel,
          posture,
          isBlind: isBlindExport,
          latencyMs: Date.now() - startedAt,
          outcome: 'failed',
          errorCode: htmlScan.errorCode,
          skipDbPersist: isTestBypass,
        });
        return NextResponse.json(buildExportLeakBlockedPayload(htmlScan), { status: 422 });
      }

      const slideCount = (vectorHtml.match(/<section class="im-slide-page/g) || []).length;
      const edSpec = getEditorialEditionSpec(deck.editorialEdition);
      const fontFamilies = Array.from(
        new Set(
          [
            deck.theme.titleFont || edSpec.themePatch.titleFont || 'Pretendard',
            deck.theme.bodyFont || edSpec.themePatch.bodyFont || 'Pretendard',
            deck.theme.numFont || edSpec.themePatch.numFont || 'Inter',
          ].filter(Boolean)
        )
      );

      if (exportFormat === 'html') {
        const previewHtml = injectStudioPrintPreviewToolbar(vectorHtml, {
          slideCount,
          editionLabel: edSpec.label,
          fontFamilies,
        });
        recordStudioTelemetryEvent({
          action: 'export_print_preview',
          dealId: project.dealId,
          projectId: project.id,
          channel: 'html_preview',
          slideCount,
          embeddedFontCount: fontFamilies.length,
          layoutProfile: effectiveProfileLabel,
          editorialEdition: effectiveEditionLabel,
          posture,
          isBlind: isBlindExport,
          latencyMs: Date.now() - startedAt,
          skipDbPersist: isTestBypass,
        });
        return new NextResponse(previewHtml, {
          status: 200,
          headers: {
            'Content-Type': 'text/html; charset=utf-8',
            'Cache-Control': 'no-store, no-cache, must-revalidate, proxy-revalidate',
            'X-Robots-Tag': 'noindex, nofollow',
            'X-Slide-Count': String(slideCount),
            'X-Embedded-Fonts': encodeURIComponent(fontFamilies.join(', ')),
            'X-Embedded-Font-Count': String(fontFamilies.length),
            'X-Layout-Profile': effectiveProfileLabel,
            'X-Editorial-Edition': effectiveEditionLabel,
            'Access-Control-Expose-Headers': exposedHeaders,
          },
        });
      }

      const { renderHtmlToVectorPdf } = await import('@/lib/pdf/chromium-pdf-renderer');
      const pdfBuffer = await renderHtmlToVectorPdf(vectorHtml);
      const pdfScan = await scanPdfBufferForLeaks(pdfBuffer, disclosureDenyTokens, disclosurePolicy);
      if (!pdfScan.ok) {
        recordStudioTelemetryEvent({
          action: 'export_pdf',
          dealId: project.dealId,
          projectId: project.id,
          channel: 'pdf',
          slideCount,
          layoutProfile: effectiveProfileLabel,
          editorialEdition: effectiveEditionLabel,
          posture,
          isBlind: isBlindExport,
          latencyMs: Date.now() - startedAt,
          outcome: 'failed',
          errorCode: pdfScan.errorCode,
          skipDbPersist: isTestBypass,
        });
        return NextResponse.json(buildExportLeakBlockedPayload(pdfScan), { status: 422 });
      }

      recordStudioTelemetryEvent({
        action: 'export_pdf',
        dealId: project.dealId,
        projectId: project.id,
        channel: 'pdf',
        slideCount,
        embeddedFontCount: fontFamilies.length,
        layoutProfile: effectiveProfileLabel,
        editorialEdition: effectiveEditionLabel,
        posture,
        isBlind: isBlindExport,
        latencyMs: Date.now() - startedAt,
        skipDbPersist: isTestBypass,
      });

      return new NextResponse(new Uint8Array(pdfBuffer), {
        status: 200,
        headers: {
          'Content-Type': 'application/pdf',
          'Content-Disposition': `attachment; filename*=UTF-8''${encodeURIComponent(safeTitle + '_basic_im.pdf')}`,
          'Cache-Control': 'no-store, no-cache, must-revalidate, proxy-revalidate',
          'X-Robots-Tag': 'noindex, nofollow',
          'X-Slide-Count': String(slideCount),
          'X-File-Size': String(pdfBuffer.length),
          'X-Pdf-Engine': 'chromium-vector',
          'X-Embedded-Fonts': encodeURIComponent(fontFamilies.join(', ')),
          'X-Embedded-Font-Count': String(fontFamilies.length),
          'X-Layout-Profile': effectiveProfileLabel,
          'X-Editorial-Edition': effectiveEditionLabel,
          'Access-Control-Expose-Headers': exposedHeaders,
        },
      });
    }

    const result = await renderer.render(pptxInput);

    const leakScan = await scanPptxBufferForLeaks(
      result.buffer,
      disclosureDenyTokens,
      disclosurePolicy,
    );
    if (!leakScan.ok) {
      console.warn('[basic-im-studio/download] Export blocked by disclosure leak scanner:', {
        projectId: project.id,
        errorCode: leakScan.errorCode,
        locations: leakScan.hits.slice(0, 5).map((h) => ({
          category: h.category,
          location: h.location,
        })),
      });
      recordStudioTelemetryEvent({
        action: 'export_pptx',
        dealId: project.dealId,
        projectId: project.id,
        channel: 'pptx',
        layoutProfile: effectiveProfileLabel,
        editorialEdition: effectiveEditionLabel,
        posture,
        isBlind: isBlindExport,
        latencyMs: Date.now() - startedAt,
        outcome: 'failed',
        errorCode: leakScan.errorCode,
        skipDbPersist: isTestBypass,
      });
      return NextResponse.json(buildExportLeakBlockedPayload(leakScan), { status: 422 });
    }

    const embeddedFamilies = result.fontEmbed?.embeddedFamilies ?? [];
    const embeddedFontCount = result.fontEmbed?.embeddedFiles?.length ?? 0;

    recordStudioTelemetryEvent({
      action: 'export_pptx',
      dealId: project.dealId,
      projectId: project.id,
      channel: 'pptx',
      slideCount: result.slideCount,
      embeddedFontCount,
      layoutProfile: effectiveProfileLabel,
      editorialEdition: effectiveEditionLabel,
      posture,
      isBlind: isBlindExport,
      latencyMs: Date.now() - startedAt,
      skipDbPersist: isTestBypass,
    });

    return new NextResponse(new Uint8Array(result.buffer), {
      status: 200,
      headers: {
        'Content-Type': 'application/vnd.openxmlformats-officedocument.presentationml.presentation',
        'Content-Disposition': `attachment; filename*=UTF-8''${encodeURIComponent(safeTitle + '_basic_im.pptx')}`,
        'Cache-Control': 'no-store, no-cache, must-revalidate, proxy-revalidate',
        'X-Robots-Tag': 'noindex, nofollow',
        'X-Slide-Count': String(result.slideCount),
        'X-File-Size': String(result.fileSizeBytes),
        'X-Warnings': encodeURIComponent(JSON.stringify((result.warnings || []).slice(0, 10))),
        'X-Audit-Violations': String(result.auditReport?.totalViolations ?? 0),
        'X-Embedded-Fonts': encodeURIComponent(embeddedFamilies.join(', ')),
        'X-Embedded-Font-Count': String(embeddedFontCount),
        'X-Layout-Profile': effectiveProfileLabel,
        'X-Editorial-Edition': effectiveEditionLabel,
        'Access-Control-Expose-Headers': exposedHeaders,
      },
    });
  } catch (err: any) {
    console.error('[basic-im-studio/download] Generation failed:', err);
    return NextResponse.json(
      { ok: false, error: 'Basic IM PPTX 파일 생성에 실패했습니다.' },
      { status: 500 }
    );
  }
}
