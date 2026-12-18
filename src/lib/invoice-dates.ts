/** Default payment terms when none set on invoice or client commercial. */
export const DEFAULT_INVOICE_PAYMENT_TERMS_DAYS = 10;

/** Finalized invoices can be cancelled within this many calendar days of finalize. */
export const INVOICE_CANCEL_WINDOW_DAYS = 60;

export function paymentTermsDaysOrDefault(days: number | null | undefined): number {
  return days ?? DEFAULT_INVOICE_PAYMENT_TERMS_DAYS;
}

export function addCalendarDays(base: Date, days: number): Date {
  const d = new Date(base);
  d.setDate(d.getDate() + days);
  return d;
}

/** Due date = invoice issue date + payment terms (default 10 days). */
export function computeInvoiceDueDate(
  invoiceIssueDate: Date,
  paymentTermsDays: number | null | undefined
): Date {
  return addCalendarDays(invoiceIssueDate, paymentTermsDaysOrDefault(paymentTermsDays));
}