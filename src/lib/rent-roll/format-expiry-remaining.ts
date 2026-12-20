export interface ExpiryRemainingResult {
  label: string;
  isExpired: boolean;
  daysRemaining: number;
}

/**
 * Computes a concise Korean remaining-term readout from normalized or raw lease expiry strings.
 * Supports `YYYY년 MM월 DD일`, `YYYY.MM.DD`, `YYYY-MM-DD`, `YY-MM-DD`, and `YYYY.MM` / `YY.MM`.
 */
export function formatExpiryRemainingLabel(
  normalizedExpiry?: string | null,
  rawExpiry?: string | null,
  now: Date = new Date(),
): ExpiryRemainingResult | null {
  const candidates = [normalizedExpiry, rawExpiry].filter(
    (s): s is string => typeof s === "string" && s.trim().length > 0,
  );
  if (candidates.length === 0) return null;

  let year: number | null = null;
  let month: number | null = null;
  let day = 28;

  for (const raw of candidates) {
    const text = raw.trim();
    const krMatch = text.match(/(\d{4})\s*년\s*(\d{1,2})\s*월(?:\s*(\d{1,2})\s*일)?/);
    if (krMatch) {
      year = Number(krMatch[1]);
      month = Number(krMatch[2]);
      day = krMatch[3] ? Number(krMatch[3]) : new Date(year, month, 0).getDate();
      break;
    }
    const isoMatch = text.match(/^(\d{2,4})[./-](\d{1,2})(?:[./-](\d{1,2}))?$/);
    if (isoMatch) {
      const y = Number(isoMatch[1]);
      year = y < 100 ? 2000 + y : y;
      month = Number(isoMatch[2]);
      day = isoMatch[3] ? Number(isoMatch[3]) : new Date(year, month, 0).getDate();
      break;
    }
  }

  if (year === null || month === null || month < 1 || month > 12 || day < 1 || day > 31) {
    return null;
  }

  const todayStart = new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime();
  const expiryStart = new Date(year, month - 1, day).getTime();
  if (!Number.isFinite(expiryStart)) return null;

  const daysRemaining = Math.round((expiryStart - todayStart) / 86_400_000);
  if (daysRemaining < 0) {
    return {
      label: `만기 ${Math.abs(daysRemaining)}일 경과 (연장 확인)`,
      isExpired: true,
      daysRemaining,
    };
  }
  if (daysRemaining === 0) {
    return { label: "오늘 만기", isExpired: false, daysRemaining: 0 };
  }
  if (daysRemaining < 30) {
    return { label: `잔여 ${daysRemaining}일`, isExpired: false, daysRemaining };
  }
  const totalMonths = Math.floor(daysRemaining / 30.4375);
  if (totalMonths < 12) {
    return { label: `잔여 약 ${totalMonths}개월`, isExpired: false, daysRemaining };
  }
  const years = Math.floor(totalMonths / 12);
  const remMonths = totalMonths % 12;
  return {
    label: remMonths > 0 ? `잔여 약 ${years}년 ${remMonths}개월` : `잔여 약 ${years}년`,
    isExpired: false,
    daysRemaining,
  };
}
