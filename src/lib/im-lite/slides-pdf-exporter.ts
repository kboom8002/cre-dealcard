"use client";

/**
 * Single-SSOT 16:9 Landscape Vector Slide PDF Exporter
 * - Primary path: fetches real Chromium Print-CSS Vector PDF from /api/public/im-lite/[buildingId]/pdf
 *   (1:1 data, charts, Sharp POI/cadastral maps, 6 editorial editions, & searchable Korean text).
 * - Fallback path: opens upgraded Single-SSOT /api/public/im-lite/[buildingId]/export?format=slides&autoprint=1
 *   when the serverless PDF endpoint encounters a transient failure.
 */

export interface ExportSlidesPdfParams {
  buildingId: string;
  docId?: string | null;
  filename?: string;
  editorialEdition?: string | null;
  layoutProfile?: 'v2.0' | 'v2.5' | null;
  tier?: "basic" | "pro" | string | null;
  token?: string | null;
}

export interface ExportSlidesPdfResult {
  ok: boolean;
  pageCount: number;
  fallbackOpened?: boolean;
  engine?: "chromium-vector" | "print-fallback";
}

export function normalizePdfFilename(name?: string | null): string {
  const cleaned = String(name || "CREDEAL_IM")
    .replace(/[\\/:*?"<>|]/g, "_")
    .replace(/\s+/g, "_")
    .trim();
  return `${cleaned || "CREDEAL_IM"}_투자설명서.pdf`;
}

export async function exportSlidesToLandscapePdf({
  buildingId,
  docId,
  filename,
  editorialEdition,
  layoutProfile,
  tier,
  token,
}: ExportSlidesPdfParams): Promise<ExportSlidesPdfResult> {
  if (typeof window === "undefined" || typeof document === "undefined") {
    return { ok: false, pageCount: 0 };
  }

  const docQuery = docId ? `&doc_id=${encodeURIComponent(docId)}` : "";
  const editionQuery =
    editorialEdition && editorialEdition !== "institutional_standard"
      ? `&editorialEdition=${encodeURIComponent(editorialEdition)}`
      : "";
  const layoutQuery =
    layoutProfile === "v2.0" || layoutProfile === "v2.5"
      ? `&layoutProfile=${layoutProfile}`
      : "";
  const tierQuery = tier ? `&tier=${encodeURIComponent(tier)}` : "";
  const tokenQuery = token ? `&token=${encodeURIComponent(token)}` : "";
  const pdfUrl = `/api/public/im-lite/${encodeURIComponent(
    buildingId
  )}/pdf?direct=1${docQuery}${editionQuery}${layoutQuery}${tierQuery}${tokenQuery}`;
  const slidesFallbackUrl = `/api/public/im-lite/${encodeURIComponent(
    buildingId
  )}/export?format=slides&autoprint=1${docQuery}${editionQuery}${layoutQuery}${tierQuery}${tokenQuery}`;

  try {
    const res = await fetch(pdfUrl, { cache: "no-store" });
    if (!res.ok) {
      throw new Error(`VECTOR_PDF_HTTP_${res.status}`);
    }
    const contentType = (res.headers.get("content-type") || "").toLowerCase();
    if (!contentType.includes("application/pdf")) {
      throw new Error(`VECTOR_PDF_INVALID_CONTENT_TYPE:${contentType}`);
    }

    const blob = await res.blob();
    if (!blob || blob.size < 1000) {
      throw new Error("VECTOR_PDF_EMPTY_BLOB");
    }

    const pageCount = Number(res.headers.get("x-slide-count") || "0") || 0;
    const blobUrl = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = blobUrl;
    a.download = normalizePdfFilename(filename);
    document.body.appendChild(a);
    a.click();
    a.remove();
    window.setTimeout(() => URL.revokeObjectURL(blobUrl), 3000);

    return { ok: true, pageCount, engine: "chromium-vector" };
  } catch {
    if (typeof window !== "undefined") {
      window.open(slidesFallbackUrl, "_blank", "noopener,noreferrer");
    }
    return { ok: false, pageCount: 0, fallbackOpened: true, engine: "print-fallback" };
  }
}
