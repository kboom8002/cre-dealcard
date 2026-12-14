import { NextRequest, NextResponse } from "next/server";
import { requireBroker } from "@/lib/auth-guard";
import { createModuleLogger } from "@/lib/logger";
import { parseRentRollTextWithServerPipeline } from "@/lib/rent-roll/server-text-parser";

export const maxDuration = 60;

const log = createModuleLogger("rent-roll-parse-pdf");

const MAX_PDF_BYTES = 10 * 1024 * 1024; // 10MB

export async function POST(req: NextRequest) {
  let parserInstance: { destroy?: () => Promise<void> } | null = null;
  try {
    const guard = await requireBroker(req);
    if (guard.error) return guard.error;

    const formData = await req.formData();
    const file = formData.get("file");
    if (!(file instanceof File)) {
      return NextResponse.json(
        { ok: false, code: "FILE_REQUIRED", error: "PDF 파일을 선택해 주세요." },
        { status: 400 },
      );
    }

    if (file.size <= 0) {
      return NextResponse.json(
        { ok: false, code: "EMPTY_FILE", error: "빈 PDF 파일입니다." },
        { status: 400 },
      );
    }

    if (file.size > MAX_PDF_BYTES) {
      return NextResponse.json(
        { ok: false, code: "FILE_TOO_LARGE", error: "10MB 이하의 PDF 파일만 업로드할 수 있습니다." },
        { status: 413 },
      );
    }

    const fileName = (file.name || "").toLowerCase();
    const isPdfMime = file.type === "application/pdf" || fileName.endsWith(".pdf");
    if (!isPdfMime) {
      return NextResponse.json(
        { ok: false, code: "UNSUPPORTED_FILE", error: "PDF(.pdf) 파일만 처리할 수 있습니다." },
        { status: 415 },
      );
    }

    const arrayBuffer = await file.arrayBuffer();
    const uint8 = new Uint8Array(arrayBuffer);

    const pdfMod = (await import("pdf-parse")) as unknown as {
      PDFParse?: new (opts: { data: Uint8Array }) => {
        getText: () => Promise<{ text?: string }>;
        destroy?: () => Promise<void>;
      };
      default?:
        | ((buf: Buffer) => Promise<{ text?: string }>)
        | { PDFParse?: unknown };
    };

    let extractedText = "";
    if (typeof pdfMod.PDFParse === "function") {
      const instance = new pdfMod.PDFParse({ data: uint8 });
      parserInstance = instance;
      const res = await instance.getText();
      extractedText = String(res?.text ?? "").trim();
    } else if (typeof pdfMod.default === "function") {
      const res = await pdfMod.default(Buffer.from(uint8));
      extractedText = String(res?.text ?? "").trim();
    } else {
      return NextResponse.json(
        { ok: false, code: "PDF_PARSER_UNAVAILABLE", error: "PDF 텍스트 추출 모듈을 초기화할 수 없습니다." },
        { status: 500 },
      );
    }

    const nonWhitespaceLen = extractedText.replace(/\s+/g, "").length;
    if (nonWhitespaceLen < 15) {
      return NextResponse.json(
        {
          ok: false,
          code: "SCANNED_PDF_USE_IMAGE",
          error:
            "글자가 없는 스캔본 PDF입니다. 페이지를 캡처해 사진(이미지)으로 올려 주시면 AI가 읽어 드립니다.",
        },
        { status: 422 },
      );
    }

    const parsed = await parseRentRollTextWithServerPipeline({
      req,
      userId: guard.user?.id ?? "",
      text: extractedText.slice(0, 28000),
      quotaFeature: "rent_roll_parse_pdf",
    });

    if (!parsed.ok) {
      return parsed.response;
    }

    return NextResponse.json({
      ok: true,
      source: "pdf_text",
      fileName: file.name || "rentroll.pdf",
      ...parsed.data,
    });
  } catch (err: unknown) {
    log.error("[rent-roll/parse-pdf] Error:", err);
    return NextResponse.json(
      {
        ok: false,
        code: "PDF_PARSE_ERROR",
        error:
          err instanceof Error && err.message
            ? err.message
            : "PDF 렌트롤을 읽는 중 오류가 발생했습니다.",
      },
      { status: 400 },
    );
  } finally {
    if (parserInstance && typeof parserInstance.destroy === "function") {
      await parserInstance.destroy().catch(() => undefined);
    }
  }
}
