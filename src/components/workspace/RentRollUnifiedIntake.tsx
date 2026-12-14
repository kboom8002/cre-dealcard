"use client";

import React, { useRef, useState } from "react";
import { FileSpreadsheet, FileText, Image as ImageIcon, Loader2, Upload } from "lucide-react";
import type { RentRollRowItem } from "@/lib/rent-roll/tsv-parser";
import {
  formatKoreanCurrencyReadout,
  normalizeFloorName,
  parseTsvRentRoll,
} from "@/lib/rent-roll/tsv-parser";
import { summarizeRentRollContracts } from "@/lib/rent-roll/summarize-contracts";
import { parseRentRollWorkbook } from "@/lib/rentroll/parse-rentroll-workbook";
import { splitFloorAndUnit } from "@/domain/building/mobile-im/floor-unit-resolver";
import { mapTextParsedFloorLeasesToRentRollRows } from "@/lib/rent-roll/floor-lease-mapper";

export interface RentRollUnifiedIntakeProps {
  existingRows: RentRollRowItem[];
  hasExistingData?: boolean;
  onImport: (rows: RentRollRowItem[], sourceLabel?: string) => void;
  onClose?: () => void;
}

interface ParsedPreviewState {
  sourceKind: "excel" | "image" | "pdf" | "text" | "table";
  sourceLabel: string;
  fileName?: string;
  rows: RentRollRowItem[];
  warnings: string[];
}

function fileToDataUrl(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result ?? ""));
    reader.onerror = () => reject(new Error("파일을 읽지 못했습니다."));
    reader.readAsDataURL(file);
  });
}

function rankFloorTopDownLocal(rawFloor: string): number {
  const s = String(rawFloor ?? "").trim().toUpperCase();
  if (!s) return -9999;
  const bMatch = s.match(/^(?:B|지하\s*)(\d+)/);
  if (bMatch) return -Number(bMatch[1]);
  const gMatch = s.match(/(\d+)\s*(?:F|층)?/);
  if (gMatch) return Number(gMatch[1]);
  return -500;
}

export function RentRollUnifiedIntake({
  existingRows,
  hasExistingData = false,
  onImport,
  onClose,
}: RentRollUnifiedIntakeProps) {
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const [textInput, setTextInput] = useState("");
  const [isParsing, setIsParsing] = useState(false);
  const [parsingLabel, setParsingLabel] = useState("분석 중…");
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [preview, setPreview] = useState<ParsedPreviewState | null>(null);

  const hasNonEmptyExisting =
    hasExistingData ||
    existingRows.some(
      (r) =>
        (r.depositManwon || 0) > 0 ||
        (r.monthlyRentManwon || 0) > 0 ||
        Boolean(r.tenantName?.trim()),
    );

  const normalizePreviewRows = (rows: RentRollRowItem[]): RentRollRowItem[] =>
    [...rows]
      .map((r) => ({ ...r, floor: normalizeFloorName(r.floor || "1F") }))
      .sort((a, b) => rankFloorTopDownLocal(b.floor) - rankFloorTopDownLocal(a.floor));

  const handleFilePicked = async (file: File) => {
    if (!file) return;
    setErrorMsg(null);
    setPreview(null);
    const name = file.name || "";
    const lower = name.toLowerCase();

    // 1. Excel / CSV
    if (
      lower.endsWith(".xlsx") ||
      lower.endsWith(".xls") ||
      lower.endsWith(".csv") ||
      file.type.includes("spreadsheet") ||
      file.type.includes("excel") ||
      file.type === "text/csv"
    ) {
      if (file.size > 5 * 1024 * 1024) {
        setErrorMsg("파일 크기는 5MB를 초과할 수 없습니다.");
        return;
      }
      setIsParsing(true);
      setParsingLabel("엑셀 파일 읽는 중…");
      try {
        const XLSX = await import("xlsx");
        const isTextSheet = /\.(csv|txt)$/i.test(name) || file.type === "text/csv";
        const workbook = isTextSheet
          ? XLSX.read((await file.text()).replace(/^\uFEFF/, ""), {
              type: "string",
              sheetRows: 2000,
              cellFormula: false,
              cellHTML: false,
              bookVBA: false,
            })
          : XLSX.read(await file.arrayBuffer(), {
              type: "array",
              sheetRows: 2000,
              cellFormula: false,
              cellHTML: false,
              bookVBA: false,
            });
        if (!workbook.SheetNames.length) {
          setErrorMsg("시트를 찾을 수 없습니다. 파일이 비어 있는지 확인해 주세요.");
          return;
        }
        const parsed = parseRentRollWorkbook(workbook);
        const mapped = mapTextParsedFloorLeasesToRentRollRows(
          parsed.parsedRows.map((r) => {
            const sp = splitFloorAndUnit(r.floor, r.unit_label);
            return {
              ...r,
              floor: sp.floorLabel || r.floor,
              unit_label: sp.unitLabel || r.unit_label || undefined,
            };
          }),
          "xlsx",
        );
        if (mapped.length === 0) {
          setErrorMsg(
            parsed.issues?.[0]?.message ||
              "엑셀에서 호실 데이터를 찾지 못했습니다. 첫 줄에 층·보증금·월세 제목이 있는지 확인해 주세요.",
          );
          return;
        }
        const blockingMsgs = (parsed.issues ?? [])
          .filter((iss) => iss.level === "blocking")
          .map((iss) => iss.message);
        const mergedWarnings = [...(parsed.warnings ?? []), ...blockingMsgs].filter(
          (msg, i, arr) => Boolean(msg) && arr.indexOf(msg) === i,
        );
        setPreview({
          sourceKind: "excel",
          sourceLabel: `엑셀(${name})`,
          fileName: name,
          rows: normalizePreviewRows(mapped),
          warnings: mergedWarnings,
        });
      } catch (err) {
        setErrorMsg(
          err instanceof Error && err.message
            ? err.message
            : "엑셀 파일을 읽는 중 오류가 발생했습니다. 파일 형식을 확인해 주세요.",
        );
      } finally {
        setIsParsing(false);
      }
      return;
    }

    // 2. PDF
    if (lower.endsWith(".pdf") || file.type === "application/pdf") {
      setIsParsing(true);
      setParsingLabel("PDF에서 임대차 표 읽는 중…");
      try {
        const fd = new FormData();
        fd.append("file", file);
        const res = await fetch("/api/broker/rent-roll/parse-pdf", {
          method: "POST",
          body: fd,
        });
        const data = await res.json().catch(() => null);
        if (!res.ok || !data?.floorLeases?.length) {
          setErrorMsg(
            data?.error ||
              "PDF에서 임대차 표를 추출하지 못했습니다. 페이지를 사진으로 캡처해 올리시면 AI가 읽어 드립니다.",
          );
          return;
        }
        const mapped = mapTextParsedFloorLeasesToRentRollRows(data.floorLeases, "pdf");
        setPreview({
          sourceKind: "pdf",
          sourceLabel: `PDF(${name})`,
          fileName: name,
          rows: normalizePreviewRows(mapped),
          warnings: [],
        });
      } catch {
        setErrorMsg("PDF 분석 요청에 실패했습니다. 잠시 후 다시 시도해 주세요.");
      } finally {
        setIsParsing(false);
      }
      return;
    }

    // 3. Image Vision OCR
    if (
      file.type.startsWith("image/") ||
      lower.endsWith(".jpg") ||
      lower.endsWith(".jpeg") ||
      lower.endsWith(".png") ||
      lower.endsWith(".webp") ||
      lower.endsWith(".heic")
    ) {
      setIsParsing(true);
      setParsingLabel("사진 속 임대차 표를 AI로 읽는 중…");
      try {
        const dataUrl = await fileToDataUrl(file);
        const res = await fetch("/api/broker/rent-roll/vision-ocr", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ imageDataUrl: dataUrl }),
        });
        const data = await res.json().catch(() => null);
        if (!res.ok || !data?.floorLeases?.length) {
          setErrorMsg(
            data?.error || "사진에서 글자를 읽지 못했습니다. 표가 선명하게 나온 사진으로 다시 시도해 주세요.",
          );
          return;
        }
        const mapped = mapTextParsedFloorLeasesToRentRollRows(data.floorLeases, "ocr");
        setPreview({
          sourceKind: "image",
          sourceLabel: `사진 OCR(${name})`,
          fileName: name,
          rows: normalizePreviewRows(mapped),
          warnings: data.lowConfidence ? ["일부 숫자가 흐릴 수 있으니 반영 전 금액을 한 번 더 확인해 주세요."] : [],
        });
      } catch {
        setErrorMsg("사진 OCR 처리 중 오류가 발생했습니다. 잠시 후 다시 시도해 주세요.");
      } finally {
        setIsParsing(false);
      }
      return;
    }

    setErrorMsg("엑셀(.xlsx/.xls/.csv), PDF(.pdf), 또는 사진(.jpg/.png/.webp) 파일을 선택해 주세요.");
  };

  const handleParseText = async () => {
    const trimmed = textInput.trim();
    if (trimmed.length < 4 || isParsing) return;
    setErrorMsg(null);
    setPreview(null);

    const isStructured =
      trimmed.includes("\t") ||
      trimmed
        .split(/\r?\n/)
        .some((l) => (l.match(/\|/g) || []).length >= 2);

    if (isStructured) {
      const tsv = parseTsvRentRoll(trimmed, 1);
      if (tsv.rows.length === 0) {
        setErrorMsg("표에서 유효한 호실 행을 찾지 못했습니다.");
        return;
      }
      setPreview({
        sourceKind: "table",
        sourceLabel: "복사한 표",
        rows: normalizePreviewRows(tsv.rows),
        warnings: tsv.hasUnitMistakes ? ["원 단위 금액이 감지되어 만 원 단위로 자동 보정되었습니다."] : [],
      });
      return;
    }

    setIsParsing(true);
    setParsingLabel("AI가 문자·메모를 표로 정리하는 중…");
    try {
      const res = await fetch("/api/broker/rent-roll/parse-text", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ text: trimmed }),
      });
      const data = await res.json().catch(() => null);
      if (!res.ok || !Array.isArray(data?.floorLeases) || data.floorLeases.length === 0) {
        setErrorMsg(data?.error || "텍스트에서 호실 내역을 추출하지 못했습니다.");
        return;
      }
      const mapped = mapTextParsedFloorLeasesToRentRollRows(data.floorLeases, "ai");
      setPreview({
        sourceKind: "text",
        sourceLabel: "카톡·문자 텍스트",
        rows: normalizePreviewRows(mapped),
        warnings: [],
      });
    } catch {
      setErrorMsg("AI 텍스트 정리 중 오류가 발생했습니다. 잠시 후 다시 시도해 주세요.");
    } finally {
      setIsParsing(false);
    }
  };

  const previewSummary = preview ? summarizeRentRollContracts(preview.rows) : null;

  return (
    <div
      data-testid="rentroll-unified-intake"
      className="rounded-xl border border-[#CBD5E1] bg-[#F8FAFC] p-4 space-y-3.5 text-[#1D1D1F]"
    >
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div className="space-y-0.5">
          <p className="text-base font-extrabold text-[#1D1D1F]">
            받은 자료 그대로 넣기 (엑셀 · 사진 · PDF · 카톡 글)
          </p>
          <p className="text-sm font-medium text-[#515154]">
            별도 양식에 맞추지 않아도 기존 엑셀, 찍어 둔 표 사진, PDF, 카톡 문자를 올리면 AI가 표로 정리해 드립니다.
          </p>
        </div>
        <a
          href="/api/broker/excel-template/simple-rentroll"
          download="CREDEAL_simple_rentroll_template.xlsx"
          data-testid="rentroll-simple-template-btn"
          className="inline-flex min-h-[44px] items-center gap-1.5 rounded-lg border border-[#CBD5E1] bg-white hover:bg-slate-50 px-3 py-1.5 text-sm font-bold text-[#334155] whitespace-nowrap shrink-0"
        >
          <FileSpreadsheet className="h-4 w-4 text-[#047857]" aria-hidden="true" />
          <span>6열 간편 엑셀 양식 받기</span>
        </a>
      </div>

      {/* 파일 선택 (엑셀 / 사진 / PDF 통합) */}
      <div className="flex flex-wrap items-center gap-2">
        <input
          ref={fileInputRef}
          type="file"
          data-testid="rentroll-file-input"
          accept=".xlsx,.xls,.csv,.pdf,.jpg,.jpeg,.png,.webp,.heic"
          onChange={(e) => {
            const f = e.target.files?.[0];
            if (f) void handleFilePicked(f);
            e.target.value = "";
          }}
          className="sr-only"
        />
        <button
          type="button"
          data-testid="rentroll-unified-file-btn"
          disabled={isParsing}
          onClick={() => fileInputRef.current?.click()}
          className="inline-flex min-h-[44px] items-center gap-2 rounded-lg border border-[#1D4ED8] bg-white hover:bg-blue-50 px-4 py-2 text-sm font-bold text-[#1D4ED8] cursor-pointer disabled:opacity-50"
        >
          {isParsing ? (
            <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
          ) : (
            <Upload className="h-4 w-4" aria-hidden="true" />
          )}
          <span>{isParsing ? parsingLabel : "파일 선택 (엑셀 · 사진 · PDF)"}</span>
        </button>
        <div className="flex items-center gap-2 text-sm text-[#515154]">
          <span className="inline-flex items-center gap-1">
            <FileSpreadsheet className="h-3.5 w-3.5" aria-hidden="true" /> 엑셀
          </span>
          <span>·</span>
          <span className="inline-flex items-center gap-1">
            <ImageIcon className="h-3.5 w-3.5" aria-hidden="true" /> 표 사진
          </span>
          <span>·</span>
          <span className="inline-flex items-center gap-1">
            <FileText className="h-3.5 w-3.5" aria-hidden="true" /> PDF
          </span>
        </div>
      </div>

      {/* 카톡·문자 붙여넣기 */}
      <div className="space-y-2">
        <textarea
          rows={2}
          data-testid="rentroll-unified-text-input"
          data-v4-input="true"
          value={textInput}
          onChange={(e) => setTextInput(e.target.value)}
          placeholder="또는 카톡·문자로 받은 내역을 그대로 붙여넣으세요 (예: 1층 카페 1억/600, 2층 사무실 5000/350, 3층 공실)"
          className="w-full rounded-lg border border-[#CBD5E1] bg-white px-3 py-2 text-sm font-medium text-[#1D1D1F] focus:border-[#1D4ED8] focus:outline-none"
        />
        <div className="flex flex-wrap items-center justify-between gap-2">
          <span className="text-sm text-[#64748B]">
            반영 전 미리보기를 확인하므로 기존 표가 바로 덮어쓰이지 않습니다.
          </span>
          <div className="flex items-center gap-2">
            {onClose && (
              <button
                type="button"
                onClick={onClose}
                className="min-h-[44px] rounded-lg border border-[#CBD5E1] bg-white px-3 py-1.5 text-sm font-bold text-[#334155] hover:bg-slate-50 cursor-pointer"
              >
                닫기
              </button>
            )}
            <button
              type="button"
              data-testid="rentroll-unified-parse-text-btn"
              disabled={isParsing || textInput.trim().length < 4}
              onClick={() => void handleParseText()}
              className="min-h-[44px] rounded-lg bg-[#1E293B] hover:bg-slate-900 disabled:opacity-45 px-4 py-1.5 text-sm font-bold text-white cursor-pointer"
            >
              글 내용 표로 미리보기
            </button>
          </div>
        </div>
      </div>

      {errorMsg && (
        <div
          role="alert"
          data-testid="rentroll-intake-error"
          className="rounded-lg border border-red-300 bg-red-50 px-3 py-2 text-sm font-bold text-red-900"
        >
          ⚠ {errorMsg}
        </div>
      )}

      {/* 적용 전 Diff 미리보기 */}
      {preview && previewSummary && (
        <div
          data-testid="rentroll-intake-preview"
          className="rounded-xl border border-blue-300 bg-white p-3.5 space-y-2.5"
        >
          <div className="flex flex-wrap items-center justify-between gap-2">
            <p className="text-sm font-extrabold text-[#1E3A8A]">
              ✓ {preview.sourceLabel}에서 {preview.rows.length}개 호실을 읽었습니다
            </p>
            <span className="text-sm font-bold text-[#334155]">
              보증금 {formatKoreanCurrencyReadout(previewSummary.totalDepositManwon).replace(/^=\s*/, "") || "0원"} · 월세{" "}
              {formatKoreanCurrencyReadout(previewSummary.totalMonthlyRentManwon).replace(/^=\s*/, "") || "0원"}
            </span>
          </div>

          {preview.warnings.length > 0 && (
            <p className="text-sm font-semibold text-amber-900 bg-amber-50 border border-amber-200 rounded-md px-2.5 py-1.5">
              {preview.warnings[0]}
            </p>
          )}

          <div className="max-h-44 overflow-y-auto rounded-lg border border-[#E2E8F0]">
            <table className="w-full text-sm border-collapse">
              <thead className="bg-slate-100 text-[#334155] font-bold">
                <tr>
                  <th className="px-2 py-1.5 text-center">층</th>
                  <th className="px-2 py-1.5 text-center">호실</th>
                  <th className="px-2 py-1.5 text-left">임차인/업종</th>
                  <th className="px-2 py-1.5 text-right">보증금</th>
                  <th className="px-2 py-1.5 text-right">월세</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#E2E8F0]">
                {preview.rows.slice(0, 8).map((r, idx) => (
                  <tr key={`${r.id}-${idx}`}>
                    <td className="px-2 py-1 text-center font-bold">{r.floor}</td>
                    <td className="px-2 py-1 text-center">{r.unit || "-"}</td>
                    <td className="px-2 py-1 text-left">
                      {[r.tenantName, r.use].filter(Boolean).join(" / ") || "-"}
                    </td>
                    <td className="px-2 py-1 text-right tabular-nums">
                      {r.depositManwon.toLocaleString()}만
                    </td>
                    <td className="px-2 py-1 text-right tabular-nums">
                      {r.monthlyRentManwon.toLocaleString()}만
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          {hasNonEmptyExisting && (
            <p className="text-sm font-bold text-amber-900">
              ⚠ 적용하면 기존 입력된 {existingRows.length}행이 위 내역으로 바뀝니다 (반영 직후 상단 되돌리기로 복구 가능).
            </p>
          )}

          <div className="flex flex-wrap justify-end gap-2">
            <button
              type="button"
              onClick={() => setPreview(null)}
              className="min-h-[44px] rounded-lg border border-[#CBD5E1] bg-white px-3.5 py-1.5 text-sm font-bold text-[#334155] hover:bg-slate-50 cursor-pointer"
            >
              취소
            </button>
            <button
              type="button"
              data-testid="rentroll-intake-apply-btn"
              onClick={() => {
                onImport(preview.rows, preview.sourceLabel);
                setPreview(null);
                setTextInput("");
              }}
              className="min-h-[44px] rounded-lg bg-[#1D4ED8] hover:bg-[#1E40AF] px-4 py-1.5 text-sm font-bold text-white cursor-pointer"
            >
              표에 반영하기 ({preview.rows.length}행)
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
