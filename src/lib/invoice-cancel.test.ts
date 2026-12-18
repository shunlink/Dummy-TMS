import { describe, expect, it } from "vitest";
import {
  invoiceCancelBlockReason,
  invoiceCancelBlockedMessage,
  isWithinInvoiceCancelWindow,
  INVOICE_CANCEL_BLOCKED,
} from "./invoice-cancel";
import { addCalendarDays } from "./invoice-dates";

describe("isWithinInvoiceCancelWindow", () => {
  it("allows cancel on the last day of the window", () => {
    const finalizedAt = new Date("2026-01-01T10:00:00Z");
    const lastDay = addCalendarDays(finalizedAt, 60);
    expect(isWithinInvoiceCancelWindow(finalizedAt, lastDay)).toBe(true);
  });

  it("blocks cancel after the window", () => {
    const finalizedAt = new Date("2026-01-01T10:00:00Z");
    const after = addCalendarDays(finalizedAt, 61);
    expect(isWithinInvoiceCancelWindow(finalizedAt, after)).toBe(false);
  });
});

describe("invoiceCancelBlockReason", () => {
  const base = {
    status: "UNPAID",
    finalizedAt: new Date("2026-06-01"),
    paidAmount: 0,
    linkedPaymentCount: 0,
    inboundInProgressCount: 0,
    financialNoteCount: 0,
    now: new Date("2026-06-15"),
  };

  it("allows cancel when no blockers", () => {
    expect(invoiceCancelBlockReason(base)).toBeNull();
  });

  it("blocks draft invoices", () => {
    expect(invoiceCancelBlockReason({ ...base, status: "DRAFT" })).toBe("DRAFT");
  });

  it("blocks already cancelled", () => {
    expect(invoiceCancelBlockReason({ ...base, status: "CANCELLED" })).toBe("ALREADY_CANCELLED");
  });

  it("blocks without finalizedAt", () => {
    expect(invoiceCancelBlockReason({ ...base, finalizedAt: null })).toBe("NOT_FINALIZED");
  });

  it("blocks when too old from finalizedAt", () => {
    expect(
      invoiceCancelBlockReason({
        ...base,
        finalizedAt: new Date("2026-01-01"),
        now: new Date("2026-04-01"),
      })
    ).toBe("TOO_OLD");
  });

  it("blocks when payments recorded", () => {
    expect(invoiceCancelBlockReason({ ...base, paidAmount: 100 })).toBe("PAYMENTS");
  });

  it("blocks when financial notes linked", () => {
    expect(invoiceCancelBlockReason({ ...base, financialNoteCount: 1 })).toBe("FINANCIAL_NOTES");
  });
});

describe("invoiceCancelBlockedMessage", () => {
  it("lists financial note numbers when provided", () => {
    const msg = invoiceCancelBlockedMessage("FINANCIAL_NOTES", {
      financialNoteNumbers: ["CN-001", "DN-002"],
    });
    expect(msg).toContain("CN-001");
    expect(msg).toContain("DN-002");
  });

  it("returns static copy for payments", () => {
    expect(invoiceCancelBlockedMessage("PAYMENTS")).toBe(INVOICE_CANCEL_BLOCKED.PAYMENTS);
  });
});