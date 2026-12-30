#!/usr/bin/env npx tsx
/**
 * @file scripts/release/im-live-parity-gate.ts
 * @description Pre-release Read-Only Live DB IM Parity & 5-Element Completeness Gate (Rule 103).
 *
 * Verifies real tester DB IM records end-to-end across:
 *   1. Workspace Summary hydration (lat/lng/pnu via canonical-im-fields SSOT)
 *   2. Live /api/public/map/static & /api/public/map/cadastral PNG health
 *   3. Customer Web IM (/im-lite/[buildingId] via fetchIMData)
 *   4. Real PPTX binary generation & ZIP XML/Media audit:
 *      - Cover (표지 사진 + 비붕괴 제목 + 법정표시)
 *      - Map (입지 지도 1120x840)
 *      - Cadastral (V-World 지적도 PNG)
 *      - Rent Roll (층별 임대차표 + NaN/undefined 0건)
 *      - Gallery (현장 사진 + 원본 파일명 캡션 '다운로드'/'IMG_'/'ㅁㅁ' 0건)
 *
 * Usage:
 *   $env:NODE_OPTIONS="--use-system-ca"; npm run qa:im:live-parity
 *   $env:NODE_OPTIONS="--use-system-ca"; npx tsx --env-file=.env.local scripts/release/im-live-parity-gate.ts --buildingId=<uuid>
 */

import { createClient } from "@supabase/supabase-js";
import AdmZip from "adm-zip";
import sharp from "sharp";
import {
  MobileImPptxRenderer,
  resolveDeckVisualAssetsForPdf,
} from "@/domain/building/mobile-im/pptx/pptx-renderer";
import { renderPreparedDeckToVectorHtml } from "@/domain/building/mobile-im/pdf/basic-im-vector-html";
import { fetchIMData } from "@/app/(public)/im-lite/[buildingId]/fetch-im-data";
import {
  mapDocumentRowToImSummary,
  mergeWorkspaceIm,
} from "@/lib/workspace/summary/get-summary-mergers";
import type { ImSummaryItem } from "@/lib/workspace/summary/types-and-helpers";
import type { WorkspaceItemRecord } from "@/lib/workspace/workspace-repository";
import {
  isValidKoreaCoord,
  resolveCanonicalCoords,
  resolveCanonicalPnuAndParcels,
} from "@/lib/im-lite/canonical-im-fields";
import { isRawUploadFilenameCaption } from "@/lib/im-lite/photo-caption-sanitize";
import { extractImDisclosurePolicyFromBody } from "@/domain/building/mobile-im/disclosure-policy";

interface CheckResult {
  name: string;
  ok: boolean;
  detail: string;
}

interface BuildingAuditReport {
  label: string;
  buildingId: string;
  docId: string;
  checks: CheckResult[];
}

const PNG_MAGIC = Buffer.from([0x89, 0x50, 0x4e, 0x47]);
const DEFAULT_GYOSEOK_OWNER_ID = "18c8ba7d-1650-418a-832d-e3711767e274"; // gyoseok@hanmail.net
const DEFAULT_BASE_URL = process.env.PARITY_BASE_URL || "https://www.credeal.net";

function parseArgs() {
  const args = process.argv.slice(2);
  let buildingId: string | undefined;
  let ownerId = DEFAULT_GYOSEOK_OWNER_ID;
  let skipLiveHttp = false;
  let limit = 2;

  for (const a of args) {
    if (a.startsWith("--buildingId=")) buildingId = a.slice("--buildingId=".length).trim();
    else if (a.startsWith("--ownerId=")) ownerId = a.slice("--ownerId=".length).trim();
    else if (a.startsWith("--limit=")) limit = Math.max(1, Number(a.slice("--limit=".length)) || 2);
    else if (a === "--skip-live-http") skipLiveHttp = true;
  }
  return { buildingId, ownerId, skipLiveHttp, limit };
}

function extractSlideTexts(xml: string): string[] {
  return Array.from(xml.matchAll(/<a:t>([^<]+)<\/a:t>/g))
    .map((m) =>
      m[1]
        .replace(/&apos;/g, "'")
        .replace(/&quot;/g, '"')
        .replace(/&lt;/g, "<")
        .replace(/&gt;/g, ">")
        .replace(/&amp;/g, "&")
        .trim(),
    )
    .filter(Boolean);
}

function extractSlideImages(zip: AdmZip, slideEntryName: string): string[] {
  const relPath = slideEntryName.replace("ppt/slides/", "ppt/slides/_rels/") + ".rels";
  const relEntry = zip.getEntry(relPath);
  if (!relEntry) return [];
  const relXml = relEntry.getData().toString("utf8");
  return Array.from(relXml.matchAll(/Target="\.\.\/media\/([^"]+)"/g)).map((m) => m[1]);
}

async function probeLivePng(url: string): Promise<{ ok: boolean; detail: string }> {
  try {
    const res = await fetch(url, {
      headers: {
        Referer: `${DEFAULT_BASE_URL}/broker/w/im`,
        Origin: DEFAULT_BASE_URL,
      },
      signal: AbortSignal.timeout(12_000),
    });
    const ct = res.headers.get("content-type") || "";
    const buf = Buffer.from(await res.arrayBuffer());
    const isPng = buf.byteLength >= 4 && buf.subarray(0, 4).equals(PNG_MAGIC);
    const ok = res.ok && ct.includes("image/png") && isPng && buf.byteLength >= 5_000;
    return {
      ok,
      detail: `HTTP ${res.status} ${ct} ${Math.round(buf.byteLength / 1024)}KB${isPng ? " (PNG)" : " (NOT PNG)"}`,
    };
  } catch (err) {
    return { ok: false, detail: err instanceof Error ? err.message : String(err) };
  }
}

async function auditOneBuilding(params: {
  sb: ReturnType<typeof createClient>;
  wsRow: any;
  docRow: any;
  brokerProfile: {
    displayName?: string;
    representativeName?: string;
    company?: string;
    phone?: string;
    registrationNo?: string;
    officeAddress?: string;
  };
  skipLiveHttp: boolean;
}): Promise<BuildingAuditReport> {
  const { wsRow, docRow, brokerProfile, skipLiveHttp } = params;
  const buildingId = String(docRow.building_id || wsRow?.building_id || "");
  const label = `${docRow.title || wsRow?.title || buildingId} (${docRow.status})`;
  const body = (docRow.body || {}) as Record<string, any>;
  const checks: CheckResult[] = [];

  const expectedCoords = resolveCanonicalCoords(body, wsRow?.draft_payload);
  const expectedSpatial = resolveCanonicalPnuAndParcels(body, wsRow?.draft_payload);
  const bodyPhotos: any[] = Array.isArray(body.photos_v2) && body.photos_v2.length > 0
    ? body.photos_v2
    : Array.isArray(body.photos)
      ? body.photos
      : [];
  const bodyRentRoll: any[] = Array.isArray(body.rent_roll) && body.rent_roll.length > 0
    ? body.rent_roll
    : Array.isArray(body.floor_leases)
      ? body.floor_leases
      : [];

  // 1. Workspace Summary Hydration Parity (prevents ImPreviewPane 0px map disappearance)
  const docSummary = mapDocumentRowToImSummary(docRow, [], new Map());
  const imList: ImSummaryItem[] = [docSummary];
  if (wsRow) {
    const wsRecord: WorkspaceItemRecord = {
      id: wsRow.id,
      ownerId: wsRow.owner_id,
      kind: "im",
      buildingId: wsRow.building_id,
      legacyId: wsRow.legacy_id ?? null,
      status: wsRow.status,
      title: wsRow.title,
      address: wsRow.address,
      priceBand: wsRow.price_band ?? null,
      draftPayload: wsRow.draft_payload ?? {},
      publishedSnapshot: wsRow.published_snapshot ?? null,
      correctionNotice: wsRow.correction_notice ?? null,
      version: wsRow.version ?? 1,
      docHash: wsRow.doc_hash ?? null,
      publishedAt: wsRow.published_at ?? null,
      revokedAt: wsRow.revoked_at ?? null,
      deletedAt: wsRow.deleted_at ?? null,
      createdAt: wsRow.created_at,
      updatedAt: wsRow.updated_at,
    };
    mergeWorkspaceIm(wsRecord, imList, null);
  }
  const merged = imList[0];
  const wsCoordsOk = isValidKoreaCoord(merged?.lat, merged?.lng);
  const wsPnuOk = !expectedSpatial.pnu || merged?.pnu === expectedSpatial.pnu;
  checks.push({
    name: "Workspace Summary coords/pnu",
    ok: wsCoordsOk && wsPnuOk,
    detail: `lat=${merged?.lat ?? "none"}, lng=${merged?.lng ?? "none"}, pnu=${merged?.pnu ?? "none"}`,
  });

  // 2. Live Map & Cadastral API PNG health
  if (!skipLiveHttp && expectedCoords) {
    const mapProbe = await probeLivePng(
      `${DEFAULT_BASE_URL}/api/public/map/static?lat=${expectedCoords.lat}&lng=${expectedCoords.lng}&w=768&h=320&level=3`
    );
    checks.push({ name: "Live /api/public/map/static", ok: mapProbe.ok, detail: mapProbe.detail });
    if (expectedSpatial.pnu) {
      const cadProbe = await probeLivePng(
        `${DEFAULT_BASE_URL}/api/public/map/cadastral?pnu=${expectedSpatial.pnu}&lat=${expectedCoords.lat}&lng=${expectedCoords.lng}`
      );
      checks.push({ name: "Live /api/public/map/cadastral", ok: cadProbe.ok, detail: cadProbe.detail });
    }
  }

  // 헌법 §1: 중개인이 '동까지만 비공개'를 고른 IM은 Web IM과 PPTX 모두 지적도(필지 경계) 및 외관 사진을 노출하지 않는 것이 정답이다.
  const docPolicy = extractImDisclosurePolicyFromBody(body);
  const expectCadastral = Boolean(expectedSpatial.pnu) && !docPolicy.hideAddressDetail;
  const expectPhotos = bodyPhotos.length > 0 && !docPolicy.hideAddressDetail;

  // 3. Web IM (/im-lite/[buildingId]) Hydration
  const webIm: any = await fetchIMData(
    buildingId,
    undefined,
    { userId: wsRow?.owner_id || docRow.owner_id, isAdmin: false } as any
  );
  const webPhotos: any[] = Array.isArray(webIm?.photos) ? webIm.photos : [];
  const webBadCaptions = webPhotos
    .map((p) => String(p?.caption || p?.label || "").trim())
    .filter((c) => c && isRawUploadFilenameCaption(c));
  const webCoordsOk = isValidKoreaCoord(webIm?.coordinates?.lat, webIm?.coordinates?.lng);
  const hasWebCad = Boolean(webIm?.cadastralMapImage || webIm?.enrichment?.cadastralMapImage);
  const webCadOk = expectCadastral ? hasWebCad : !hasWebCad || !docPolicy.hideAddressDetail;
  const webTitle = String(webIm?.blindName || "").trim();
  const webOk =
    Boolean(webIm) &&
    Boolean(webTitle) &&
    webTitle.length >= 4 &&
    webTitle !== "상업용 빌딩" &&
    webTitle !== "빌딩" &&
    webCoordsOk &&
    webCadOk &&
    webBadCaptions.length === 0;
  checks.push({
    name: "Web IM (/im-lite) 5-element parity",
    ok: webOk,
    detail: `title="${webTitle}", coords=${webCoordsOk}, cad=${hasWebCad} (expect=${expectCadastral}), photos=${webPhotos.length}, badCaptions=${JSON.stringify(webBadCaptions)}`,
  });

  // 4. Real PPTX Render + Vector PDF HTML Parity + ZIP XML/Media 5-Element Completeness
  const renderer = new MobileImPptxRenderer();
  const pptxRenderInput = {
    buildingId,
    docId: docRow.id,
    preset: "credeal_basic" as const,
    posture: body.investment_posture || body.investmentPosture || "income",
    grade: "A" as const,
    releaseTier: "fact_om" as const,
    docno: body.docno || `IM-${buildingId.slice(0, 6).toUpperCase()}`,
    doc: {
      title: docRow.title || body.buildingName || "투자설명서",
      body,
      sections: body.sections || [],
      created_at: docRow.created_at,
      updated_at: docRow.updated_at,
    } as any,
    building: {
      id: buildingId,
      raw_address: body.ssot_summary?.address || body.address || "",
      address: body.ssot_summary?.address || body.address || "",
      lat: expectedCoords?.lat,
      lng: expectedCoords?.lng,
      pnu: expectedSpatial.pnu,
    },
    broker: {
      display_name: brokerProfile.displayName,
      representative_name: brokerProfile.representativeName,
      company_name: brokerProfile.company,
      phone: brokerProfile.phone,
      registration_no: brokerProfile.registrationNo,
      office_address: brokerProfile.officeAddress,
    },
    provenance: body.provenance || {},
  };
  const rendered = await renderer.render(pptxRenderInput);

  const zip = new AdmZip(rendered.buffer);
  const slideEntries = zip
    .getEntries()
    .filter((e) => /^ppt\/slides\/slide\d+\.xml$/.test(e.entryName))
    .sort((a, b) => Number(a.entryName.match(/\d+/)![0]) - Number(b.entryName.match(/\d+/)![0]));

  const mediaDims = new Map<string, { w: number; h: number; format: string; kb: number }>();
  for (const m of zip.getEntries().filter((e) => e.entryName.startsWith("ppt/media/"))) {
    const fname = m.entryName.replace("ppt/media/", "");
    const buf = m.getData();
    try {
      const md = await sharp(buf).metadata();
      mediaDims.set(fname, {
        w: md.width || 0,
        h: md.height || 0,
        format: md.format || "unknown",
        kb: Math.round(buf.length / 1024),
      });
    } catch {
      mediaDims.set(fname, { w: 0, h: 0, format: "non-raster", kb: Math.round(buf.length / 1024) });
    }
  }

  let hasCoverTitle = false;
  let hasCoverPhoto = false;
  let coverTitleText = "";
  let hasLocationMap = false;
  let hasBlindLocationOverview = false;
  let hasCadastralImg = false;
  let sawLandSlide = false;
  let hasRentRollSlide = bodyRentRoll.length === 0;
  let hasRentRollPoison = false;
  let hasGalleryPhotos = false;
  const galleryBadCaptions: string[] = [];
  const signCorruptions: string[] = [];
  let yieldChartSpanOk = true;
  let yieldLandKpiSummary = "N/A";

  for (let i = 0; i < slideEntries.length; i++) {
    const s = slideEntries[i];
    const xml = s.getData().toString("utf8");
    const texts = extractSlideTexts(xml);
    const joined = texts.join(" | ");
    const imgs = extractSlideImages(zip, s.entryName);

    for (const t of texts) {
      if (/\+-\d/.test(t)) {
        signCorruptions.push(`slide${i + 1}:${t}`);
      }
    }

    if (/YIELD|투자수익률 분석/i.test(joined)) {
      const kpiSpanMatch = joined.match(/개별공시지가 연평균 변동 \((\d{4})~(\d{4})\)/);
      const chartSpanMatch = joined.match(/개별공시지가 (?:지수 )?추이 \((?:\d{4}=100, )?(\d{4})~(\d{4})/);
      const kpiValMatch = texts.find((t) => /^[+-]?\d+\.\d+%(?:\s*\(최근 5년 (?:'\d{2}~'\d{2}\s+)?[+-]?\d+\.\d+%\))?$/.test(t));
      if (kpiSpanMatch) {
        yieldLandKpiSummary = `${kpiSpanMatch[0]} => ${kpiValMatch || "(no val)"}`;
        if (chartSpanMatch && (kpiSpanMatch[1] !== chartSpanMatch[1] || kpiSpanMatch[2] !== chartSpanMatch[2])) {
          yieldChartSpanOk = false;
        }
        const spanNum = Number(kpiSpanMatch[2]) - Number(kpiSpanMatch[1]);
        if (spanNum >= 6 && kpiValMatch && !kpiValMatch.includes("최근 5년")) {
          yieldChartSpanOk = false;
        }
      }
    }

    if (i === 0) {
      // Slide 1 Cover
      const nonBoilerplate = texts.filter(
        (t) =>
          !/INVESTMENT MEMORANDUM|매각 투자설명서|PROPERTY EXTERIOR|JS부동산중개법인|대표자|사무소 소재지/i.test(t)
      );
      coverTitleText = nonBoilerplate.find((t) => t.length >= 4 && !/^\d{4}\.\d{2}/.test(t)) || "";
      const hasInvertedCityOrder = /(?:구|군|동|읍|면|리)\s+[가-힣]{2,5}시(?:\s|$)/.test(coverTitleText);
      hasCoverTitle =
        Boolean(coverTitleText) &&
        coverTitleText !== "상업용 빌딩" &&
        !hasInvertedCityOrder;
      hasCoverPhoto = imgs.some((fn) => (mediaDims.get(fn)?.w ?? 0) >= 400);
    }

    if (/LOCATION|입지 및 교통/i.test(joined)) {
      hasLocationMap = imgs.some((fn) => (mediaDims.get(fn)?.w ?? 0) >= 800);
      hasBlindLocationOverview = /AREA ACCESS OVERVIEW|교통\s*·\s*접근성\s*안내|비밀유지계약/.test(joined);
    }

    if (/LAND &|토지 정보 및 공법/i.test(joined)) {
      sawLandSlide = true;
      const landHasCadastral = imgs.some((fn) => {
        const dim = mediaDims.get(fn);
        return Boolean(dim && dim.w >= 800 && dim.format === "png");
      });
      hasCadastralImg = hasCadastralImg || landHasCadastral;
    }

    if (/RENT ROLL|렌트롤 및 스태킹/i.test(joined)) {
      hasRentRollSlide = true;
      if (/\bNaN\b|\bundefined\b|Infinity/i.test(joined)) {
        hasRentRollPoison = true;
      }
    }

    if (/GALLERY|현장 사진|외부·전경 사진|내부·층별 사진/i.test(joined)) {
      if (imgs.length > 0) hasGalleryPhotos = true;
      for (const t of texts) {
        if (
          /^(?:\d{2}|PROPERTY GALLERY|현장 사진.*|외부·전경.*|내부·층별.*|IM-[A-Z0-9-]+)$/i.test(t) ||
          t.includes("|")
        ) {
          continue;
        }
        if (isRawUploadFilenameCaption(t)) {
          galleryBadCaptions.push(t);
        }
      }
    }
  }

  checks.push({
    name: "PPTX 표지 (Cover title & photo)",
    ok: hasCoverTitle && (expectPhotos ? hasCoverPhoto : docPolicy.hideAddressDetail ? !hasCoverPhoto : true),
    detail: expectPhotos
      ? `title="${coverTitleText}", coverPhoto=${hasCoverPhoto}, slides=${rendered.slideCount}, size=${Math.round(rendered.fileSizeBytes / 1024)}KB`
      : docPolicy.hideAddressDetail
        ? hasCoverPhoto
          ? `LEAK: '동까지만 비공개' IM 표지에 외관 사진이 들어감(헌법 §1 위반) title="${coverTitleText}"`
          : `title="${coverTitleText}", 동까지만 비공개 정책 — 표지 외관 사진 미삽입 확인(헌법 §1), slides=${rendered.slideCount}`
        : `title="${coverTitleText}", coverPhoto=${hasCoverPhoto}, slides=${rendered.slideCount}, size=${Math.round(rendered.fileSizeBytes / 1024)}KB`,
  });
  checks.push({
    name: "PPTX 입지 지도 (Location map)",
    ok: docPolicy.hideAddressDetail
      ? !hasLocationMap && hasBlindLocationOverview
      : hasLocationMap,
    detail: docPolicy.hideAddressDetail
      ? hasLocationMap
        ? "LEAK: '동까지만 비공개' IM 입지 슬라이드에 핀/상세 지도 래스터가 들어감(헌법 §1 위반)"
        : hasBlindLocationOverview
          ? "동까지만 비공개 정책 — 비식별 교통·접근성 안내 카드 확인(핀 지도 미삽입, 헌법 §1)"
          : "MISSING blind AREA ACCESS OVERVIEW card on Location slide"
      : hasLocationMap
        ? "1120x840 static map + POI overlay embedded"
        : "MISSING map image on Location slide",
  });
  checks.push({
    name: "PPTX 토지 지적도 (Cadastral PNG)",
    ok: expectCadastral ? hasCadastralImg : !hasCadastralImg || !docPolicy.hideAddressDetail,
    detail: expectCadastral
      ? hasCadastralImg
        ? "V-World cadastral PNG embedded"
        : `MISSING cadastral PNG on Land slide${sawLandSlide ? "" : " (land slide not found)"}`
      : docPolicy.hideAddressDetail
        ? hasCadastralImg
          ? "LEAK: '동까지만 비공개' IM에 지적도가 들어감(헌법 §1 위반)"
          : "동까지만 비공개 정책 — 지적도 미삽입 확인(헌법 §1)"
        : "PNU 없음 — 지적도 대상 아님",
  });
  checks.push({
    name: "PPTX 렌트롤 (Rent roll integrity)",
    ok: hasRentRollSlide && !hasRentRollPoison,
    detail: `slide=${hasRentRollSlide}, rows=${bodyRentRoll.length}, poison=${hasRentRollPoison}`,
  });
  checks.push({
    name: "PPTX 사진 갤러리 (Photos & clean captions)",
    ok:
      galleryBadCaptions.length === 0 &&
      (expectPhotos ? hasGalleryPhotos : docPolicy.hideAddressDetail ? !hasGalleryPhotos : true),
    detail: expectPhotos
      ? `photosEmbedded=${hasGalleryPhotos}, badCaptions=${JSON.stringify(galleryBadCaptions)}`
      : docPolicy.hideAddressDetail
        ? hasGalleryPhotos
          ? `LEAK: '동까지만 비공개' IM 갤러리에 외관 사진이 들어감(헌법 §1 위반)`
          : `동까지만 비공개 정책 — 외관 사진 미삽입 확인(헌법 §1), badCaptions=${JSON.stringify(galleryBadCaptions)}`
        : `photosEmbedded=${hasGalleryPhotos}, badCaptions=${JSON.stringify(galleryBadCaptions)}`,
  });
  checks.push({
    name: "PPTX 차트·수치 기간 정합 & 부호 무결성 (Chart-KPI & Sign Honesty)",
    ok: signCorruptions.length === 0 && yieldChartSpanOk,
    detail: `kpi="${yieldLandKpiSummary}", signCorruptions=${JSON.stringify(signCorruptions)}`,
  });

  // 5. Real Vector PDF HTML Render Parity (prevents PPTX-pass / PDF-regression split-brain: F-01, F-08, F-09, PRED-03)
  try {
    const preparedDeck = await renderer.prepareDeck(pptxRenderInput);
    await resolveDeckVisualAssetsForPdf(preparedDeck);
    const vectorHtml = await renderPreparedDeckToVectorHtml(preparedDeck, { embedFonts: false });
    const pdfSlideCount = (vectorHtml.match(/<section class="im-slide-page\b/g) || []).length;
    const visibleHtmlText = vectorHtml
      .replace(/<style[\s\S]*?<\/style>/gi, " ")
      .replace(/<script[\s\S]*?<\/script>/gi, " ")
      .replace(/<[^>]+>/g, " ")
      .replace(/\s+/g, " ")
      .trim();

    const pdfViolations: string[] = [];
    if (pdfSlideCount !== rendered.slideCount) {
      pdfViolations.push(`slideCountMismatch(pdf=${pdfSlideCount},pptx=${rendered.slideCount})`);
    }
    if (/\bNaN\b|\bundefined\b|Infinity|\+-\d/.test(visibleHtmlText)) {
      pdfViolations.push("poisonTokenOrSignCorruption");
    }
    if (!docPolicy.hideAddressDetail) {
      if (visibleHtmlText.includes("동 단위 비공개")) {
        pdfViolations.push("detailedPdfContainsDongBlindBadge");
      }
      if (visibleHtmlText.includes("NDA 체결 후 제공")) {
        pdfViolations.push("detailedPdfContainsNdaGateCopy");
      }
    } else {
      if (/(?:19|20)\d{2}년\s*-\d{1,2}\b|(?:19|20)\d{2}\.\d{1,2}-\d{1,2}\b/.test(visibleHtmlText)) {
        pdfViolations.push("blindPdfContainsTruncatedApprovalDateFragment");
      }
      const rawAddr = String(body.ssot_summary?.address || body.address || "");
      const jibunMatch = rawAddr.match(/(?:동|가|리)\s+(\d{1,4}-\d{1,4})\b/);
      if (jibunMatch?.[1] && visibleHtmlText.includes(jibunMatch[1])) {
        pdfViolations.push(`blindPdfLeaksExactJibun(${jibunMatch[1]})`);
      }
    }

    checks.push({
      name: "Vector PDF HTML 파리티 (Detailed/Blind 누출·면수·일관성)",
      ok: pdfViolations.length === 0,
      detail: `pdfSlides=${pdfSlideCount}, pptxSlides=${rendered.slideCount}, blind=${docPolicy.hideAddressDetail}, violations=${JSON.stringify(pdfViolations)}`,
    });
  } catch (pdfErr) {
    checks.push({
      name: "Vector PDF HTML 파리티 (Detailed/Blind 누출·면수·일관성)",
      ok: false,
      detail: `Vector PDF render threw: ${pdfErr instanceof Error ? pdfErr.message : String(pdfErr)}`,
    });
  }

  return { label, buildingId, docId: docRow.id, checks };
}

async function main() {
  const { buildingId, ownerId, skipLiveHttp, limit } = parseArgs();
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!url || !key) {
    console.error("[im-live-parity-gate] Missing NEXT_PUBLIC_SUPABASE_URL or SUPABASE_SERVICE_ROLE_KEY");
    process.exit(1);
  }

  const sb = createClient(url, key);
  const [{ data: prof }, { data: bp }] = await Promise.all([
    sb.from("profiles").select("display_name,company,phone").eq("id", ownerId).maybeSingle(),
    sb
      .from("broker_profiles")
      .select("representative_name,office_reg_number,office_address")
      .eq("user_id", ownerId)
      .maybeSingle(),
  ]);

  const brokerProfile = {
    displayName: prof?.display_name || "담당 중개사",
    representativeName: bp?.representative_name || prof?.display_name,
    company: prof?.company || "",
    phone: prof?.phone || "",
    registrationNo: bp?.office_reg_number || "",
    officeAddress: bp?.office_address || "",
  };

  let wsQuery = sb
    .from("workspace_items")
    .select("*")
    .eq("owner_id", ownerId)
    .eq("kind", "im")
    .is("deleted_at", null)
    .not("building_id", "is", null)
    .order("updated_at", { ascending: false });

  if (buildingId) {
    wsQuery = wsQuery.eq("building_id", buildingId);
  }

  const { data: wsRows, error: wsErr } = await wsQuery.limit(10);
  if (wsErr) {
    console.error("[im-live-parity-gate] Failed to query workspace_items:", wsErr.message);
    process.exit(1);
  }

  const targets: Array<{ wsRow: any; docRow: any }> = [];
  for (const ws of wsRows || []) {
    if (targets.length >= limit) break;
    const { data: doc } = await sb
      .from("document_objects")
      .select("*")
      .eq("building_id", ws.building_id)
      .in("document_type", ["mobile_im", "im_lite", "im_lite_draft"])
      .order("updated_at", { ascending: false })
      .limit(1)
      .maybeSingle();
    if (!doc) continue;
    const photosLen = (doc.body?.photos_v2 || doc.body?.photos || []).length;
    if (!buildingId && photosLen === 0) continue; // prefer rich real listings with photos for default 5-element audit
    targets.push({ wsRow: ws, docRow: doc });
  }

  if (targets.length === 0) {
    console.error("[im-live-parity-gate] No eligible IM documents found for audit.");
    process.exit(1);
  }

  console.log(`\n=== IM Live DB Parity & 5-Element Gate (${targets.length} target(s)) ===\n`);

  let totalFails = 0;
  for (const t of targets) {
    const report = await auditOneBuilding({
      sb,
      wsRow: t.wsRow,
      docRow: t.docRow,
      brokerProfile,
      skipLiveHttp,
    });
    console.log(`\n[${report.label}] buildingId=${report.buildingId}`);
    for (const c of report.checks) {
      const mark = c.ok ? "PASS" : "FAIL";
      if (!c.ok) totalFails += 1;
      console.log(`  [${mark}] ${c.name}: ${c.detail}`);
    }
  }

  console.log(`\n=== SUMMARY: ${totalFails === 0 ? "ALL PASSED" : `${totalFails} FAILED`} ===`);
  process.exit(totalFails === 0 ? 0 : 1);
}

main().catch((err) => {
  console.error("[im-live-parity-gate] Fatal error:", err);
  process.exit(1);
});
