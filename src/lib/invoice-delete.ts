/** Error messages returned when an invoice cannot be hard-deleted. */
export const INVOICE_DELETE_BLOCKED = {
  PAYMENTS: "Cannot delete an invoice with recorded payments. Remove or reassign payments first.",
  LINKED_PAYMENTS: "Cannot delete an invoice linked to client payments.",
  INBOUND_IN_PROGRESS: "Cannot delete an invoice while a client online payment is in progress.",
  ACCOUNTING_POSTED: "Cannot delete an invoice that has been posted to accounting.",
  FINANCIAL_NOTES: "Cannot delete an invoice linked to financial notes.",
} as const;

export type InvoiceDeleteBlockReason = keyof typeof INVOICE_DELETE_BLOCKED;

export function invoiceDeleteBlockReason(params: {
  paidAmount: number;
  linkedPaymentCount: number;
  inboundInProgressCount: number;
  accountingPosted: boolean;
  financialNoteCount: number;
}): InvoiceDeleteBlockReason | null {
  if (params.paidAmount > 0) return "PAYMENTS";
  if (params.linkedPaymentCount > 0) return "LINKED_PAYMENTS";
  if (params.inboundInProgressCount > 0) return "INBOUND_IN_PROGRESS";
  if (params.accountingPosted) return "ACCOUNTING_POSTED";
  if (params.financialNoteCount > 0) return "FINANCIAL_NOTES";
  return null;
}

export function invoiceDeleteBlockedMessage(reason: InvoiceDeleteBlockReason): string {
  return INVOICE_DELETE_BLOCKED[reason];
}