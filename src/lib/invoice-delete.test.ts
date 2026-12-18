import { describe, expect, it } from "vitest";
import {
  invoiceDeleteBlockReason,
  invoiceDeleteBlockedMessage,
  INVOICE_DELETE_BLOCKED,
} from "./invoice-delete";

describe("invoiceDeleteBlockReason", () => {
  const clear = {
    paidAmount: 0,
    linkedPaymentCount: 0,
    inboundInProgressCount: 0,
    accountingPosted: false,
    financialNoteCount: 0,
  };

  it("allows delete when no blockers", () => {
    expect(invoiceDeleteBlockReason(clear)).toBeNull();
  });

  it("blocks when paidAmount > 0", () => {
    expect(invoiceDeleteBlockReason({ ...clear, paidAmount: 1 })).toBe("PAYMENTS");
  });

  it("blocks when payments linked", () => {
    expect(invoiceDeleteBlockReason({ ...clear, linkedPaymentCount: 1 })).toBe("LINKED_PAYMENTS");
  });

  it("blocks when inbound checkout in progress", () => {
    expect(invoiceDeleteBlockReason({ ...clear, inboundInProgressCount: 1 })).toBe(
      "INBOUND_IN_PROGRESS"
    );
  });

  it("blocks when accrual posted", () => {
    expect(invoiceDeleteBlockReason({ ...clear, accountingPosted: true })).toBe(
      "ACCOUNTING_POSTED"
    );
  });

  it("blocks when financial notes reference invoice", () => {
    expect(invoiceDeleteBlockReason({ ...clear, financialNoteCount: 1 })).toBe("FINANCIAL_NOTES");
  });
});

describe("invoiceDeleteBlockedMessage", () => {
  it("returns user-facing copy", () => {
    expect(invoiceDeleteBlockedMessage("PAYMENTS")).toBe(INVOICE_DELETE_BLOCKED.PAYMENTS);
  });
});