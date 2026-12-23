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
