/** Convert stored decimal GST (0.18) to % for form display (18). */
export function gstRateDecimalToPercent(decimal: number): number {
  if (!Number.isFinite(decimal)) return 0;
  return Math.round(decimal * 10000) / 100;
}

/** Convert user-entered % (5) or legacy decimal (0.05) to stored decimal. Values > 1 are treated as percent. */
export function normalizeGstRateDecimal(rate: number | null | undefined): number {
  if (rate == null || !Number.isFinite(rate) || rate < 0) return 0;
  if (rate > 1) return Math.round((rate / 100) * 10000) / 10000;
  return Math.round(rate * 10000) / 10000;
}

/** Invoice form: user always types percent (e.g. 18 → 0.18). */
export function gstPercentInputToDecimal(percent: number): number {
  if (!Number.isFinite(percent) || percent < 0) return 0;
  const capped = Math.min(percent, 100);
  return Math.round(capped * 100) / 10000;
}

/** Parse live GST % field text; empty/invalid keeps the committed decimal. */
export function parseGstPercentInput(raw: string, fallbackDecimal: number): number {
  const trimmed = raw.trim();
  if (trimmed === "") return fallbackDecimal;
  const n = Number(trimmed);
  if (!Number.isFinite(n) || n < 0) return fallbackDecimal;
  return gstPercentInputToDecimal(n);
}

export function formatGstPercentForInput(decimal: number): string {
  if (!Number.isFinite(decimal)) return "0";
  const pct = gstRateDecimalToPercent(decimal);
  return String(pct);
}

/** Blended GST % for invoice footer from totals (matches charged GST). */
export function effectiveGstPercentFromTotals(subTotal: number, gstAmount: number): number {
  if (!(subTotal > 0) || !(gstAmount > 0)) return 0;
  return Math.round((gstAmount / subTotal) * 10000) / 100;
}

/** Per-line GST rupees; zero when invoice is under RCM (rate may still be stored). */
export function lineGstAmount(amount: number, gstRate: number, isUnderRcm: boolean): number {
  if (isUnderRcm) return 0;
  if (!Number.isFinite(amount) || !Number.isFinite(gstRate) || amount < 0 || gstRate < 0) return 0;
  return Math.round(amount * gstRate * 100) / 100;
}

export function computeInvoiceAmounts(
  lines: { amount: number; gstAmount: number }[],
  isUnderRcm: boolean
): { subTotal: number; gstAmount: number; totalAmount: number } {
  const subTotal = Math.round(lines.reduce((s, l) => s + l.amount, 0) * 100) / 100;
  const gstAmount = isUnderRcm
    ? 0
    : Math.round(lines.reduce((s, l) => s + l.gstAmount, 0) * 100) / 100;
  const totalAmount = Math.round((subTotal + gstAmount) * 100) / 100;
  return { subTotal, gstAmount, totalAmount };
}

export function invoiceTypeLabel(isUnderRcm: boolean): "RCM" | "FCM" {
  return isUnderRcm ? "RCM" : "FCM";
}

export function splitGstPercentForDisplay(
  effectivePercent: number,
  interState: boolean
): { cgstPct: number; sgstPct: number; igstPct: number } {
  if (!(effectivePercent > 0)) {
    return { cgstPct: 0, sgstPct: 0, igstPct: 0 };
  }
  if (interState) {
    return { cgstPct: 0, sgstPct: 0, igstPct: effectivePercent };
  }
  const half = Math.round(effectivePercent * 50) / 100;
  return { cgstPct: half, sgstPct: half, igstPct: 0 };
}