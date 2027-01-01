/**
 * Formats an exact area in pyeong into a canonical DealCard blind band string
 * guaranteed to satisfy `isPyungInBand(pyung, parseDealCardAreaSpec(band)) === true`.
 */
export function formatAreaBandFromPyung(pyung: number): string {
  if (!Number.isFinite(pyung) || pyung <= 0) {
    throw new Error("유효한 양수 평수가 필요합니다.");
  }
  if (pyung < 50) return "50평 미만";
  if (pyung < 100) return "50~100평";
  const lower = Math.floor(pyung / 100) * 100;
  return `${lower}~${lower + 100}평`;
}

export function formatPrefixedAreaBandFromPyung(
  pyung: number,
  kind: "gfa" | "land",
): string {
  const band = formatAreaBandFromPyung(pyung);
  return kind === "land" ? `대지 ${band}` : band;
}

const SQM_PER_PYEONG = 3.305785;

function floorSqm5(py: number): number {
  return Math.floor((py * SQM_PER_PYEONG) / 5) * 5;
}

function ceilSqm5(py: number): number {
  return Math.ceil((py * SQM_PER_PYEONG) / 5) * 5;
}

/**
 * Converts a DealCard public pyeong band label into an endpoint-derived `㎡` range
 * (never exact raw area) so every true area inside the pyeong band is mathematically
 * enclosed with zero reverse-engineering risk.
 */
export function formatAreaBandSqmSuffix(
  areaLabel: string | null | undefined,
): string | null {
  const raw = String(areaLabel ?? "").trim();
  if (!raw || raw.includes("㎡")) return null;
  if (/(?:별도\s*문의|확인\s*중|미정|상세확인|—)/.test(raw)) return null;

  const body = raw
    .replace(/^(?:연면적|토지면적|대지면적|토지|대지)\s*/, "")
    .trim();

  // 1. "50~100평" or "50평 이상 100평 미만"
  const rangeM = body.match(
    /^(\d[\d,]*)\s*(?:~|-|평\s*이상\s*)(\d[\d,]*)\s*평(?:\s*미만)?$/,
  );
  if (rangeM) {
    const lo = parseFloat(rangeM[1].replace(/,/g, ""));
    const hi = parseFloat(rangeM[2].replace(/,/g, ""));
    if (Number.isFinite(lo) && Number.isFinite(hi) && hi > lo && lo >= 0) {
      return `약 ${floorSqm5(lo).toLocaleString("ko-KR")}~${ceilSqm5(hi).toLocaleString("ko-KR")}㎡`;
    }
  }

  // 2. "50평 미만"
  const ltM = body.match(/^(\d[\d,]*)\s*평\s*미만$/);
  if (ltM) {
    const hi = parseFloat(ltM[1].replace(/,/g, ""));
    if (Number.isFinite(hi) && hi > 0) {
      return `약 ${ceilSqm5(hi).toLocaleString("ko-KR")}㎡ 미만`;
    }
  }

  // 3. "100평 이상"
  const geM = body.match(/^(\d[\d,]*)\s*평\s*이상$/);
  if (geM) {
    const lo = parseFloat(geM[1].replace(/,/g, ""));
    if (Number.isFinite(lo) && lo > 0) {
      return `약 ${floorSqm5(lo).toLocaleString("ko-KR")}㎡ 이상`;
    }
  }

  // 4. "약 150평대" / "500평대"
  const daeM = body.match(/^(?:약\s*)?(\d[\d,]*)\s*평대$/);
  if (daeM) {
    const lo = parseFloat(daeM[1].replace(/,/g, ""));
    if (Number.isFinite(lo) && lo > 0) {
      const step = lo >= 1000 ? 100 : lo >= 500 ? 50 : 10;
      return `약 ${floorSqm5(lo).toLocaleString("ko-KR")}~${ceilSqm5(lo + step).toLocaleString("ko-KR")}㎡`;
    }
  }

  return null;
}
