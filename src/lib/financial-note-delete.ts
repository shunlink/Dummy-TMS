/** Error messages when a financial note cannot be hard-deleted. */
export const FINANCIAL_NOTE_DELETE_BLOCKED = {
  ISSUED: "Cannot delete an issued note. Reverse it first, then delete if needed.",
  SUBLEDGER_APPLIED:
    "Cannot delete this note because it was applied to vendor payables. Reverse it first.",
} as const;

export type FinancialNoteDeleteBlockReason = keyof typeof FINANCIAL_NOTE_DELETE_BLOCKED;

export function financialNoteDeleteBlockReason(params: {
  status: string;
  subledgerAppliedAt: Date | null;
}): FinancialNoteDeleteBlockReason | null {
  if (params.status === "ISSUED") return "ISSUED";
  if (
    params.subledgerAppliedAt &&
    params.status !== "REVERSED" &&
    params.status !== "VOIDED"
  ) {
    return "SUBLEDGER_APPLIED";
  }
  return null;
}

export function financialNoteDeleteBlockedMessage(reason: FinancialNoteDeleteBlockReason): string {
  return FINANCIAL_NOTE_DELETE_BLOCKED[reason];
}