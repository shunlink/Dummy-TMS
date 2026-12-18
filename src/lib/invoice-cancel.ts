import { addCalendarDays, INVOICE_CANCEL_WINDOW_DAYS } from "./invoice-dates";

export const INVOICE_CANCEL_BLOCKED = {
  DRAFT: "Only finalized invoices can be cancelled. Delete draft invoices instead.",
  ALREADY_CANCELLED: "This invoice is already cancelled.",
  NOT_FINALIZED: "This invoice has not been finalized and cannot be cancelled.",
  TOO_OLD: `This invoice was finalized more than ${INVOICE_CANCEL_WINDOW_DAYS} days ago and can't be cancelled. If you still need to unwind it, handle it via a financial note or manual adjustment.`,
  PAYMENTS: "This invoice has recorded payments. Remove or reallocate those payments before cancelling.",
  LINKED_PAYMENTS: "This invoice has recorded payments. Remove or reallocate those payments before cancelling.",
  INBOUND_IN_PROGRESS:
    "A client online payment is in progress for this invoice. Cancel or complete that payment first.",
  FINANCIAL_NOTES: "This invoice is linked to financial note(s). Void or reverse those notes first, then cancel the invoice.",
} as const;

export type InvoiceCancelBlockReason = keyof typeof INVOICE_CANCEL_BLOCKED;

export function isWithinInvoiceCancelWindow(
  finalizedAt: Date,
  now: Date = new Date()
): boolean {
  const deadline = addCalendarDays(finalizedAt, INVOICE_CANCEL_WINDOW_DAYS);
  return now.getTime() <= deadline.getTime();
}

export function invoiceCancelBlockReason(params: {
  status: string;
  finalizedAt: Date | null;
  paidAmount: number;
  linkedPaymentCount: number;
  inboundInProgressCount: number;
  financialNoteCount: number;
  now?: Date;
}): InvoiceCancelBlockReason | null {
  if (params.status === "CANCELLED") return "ALREADY_CANCELLED";
  if (params.status === "DRAFT") return "DRAFT";
  if (!params.finalizedAt) return "NOT_FINALIZED";
  if (!isWithinInvoiceCancelWindow(params.finalizedAt, params.now)) return "TOO_OLD";
  if (params.paidAmount > 0) return "PAYMENTS";
  if (params.linkedPaymentCount > 0) return "LINKED_PAYMENTS";
  if (params.inboundInProgressCount > 0) return "INBOUND_IN_PROGRESS";
  if (params.financialNoteCount > 0) return "FINANCIAL_NOTES";
  return null;
}

export function invoiceCancelBlockedMessage(
  reason: InvoiceCancelBlockReason,
  opts?: { financialNoteNumbers?: string[] }
): string {
  if (reason === "FINANCIAL_NOTES" && opts?.financialNoteNumbers?.length) {
    const list = opts.financialNoteNumbers.join(", ");
    return `This invoice is linked to financial note(s) ${list}. Void or reverse those notes first, then cancel the invoice.`;
  }
  return INVOICE_CANCEL_BLOCKED[reason];
}