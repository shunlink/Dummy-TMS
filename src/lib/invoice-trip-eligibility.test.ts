import { describe, expect, it } from "vitest";
import { tripHasNoActiveInvoiceLine } from "./invoice-trip-eligibility";

describe("tripHasNoActiveInvoiceLine", () => {
  it("ignores lines on cancelled invoices only", () => {
    expect(tripHasNoActiveInvoiceLine).toEqual({
      invoiceLines: { none: { invoice: { status: { not: "CANCELLED" } } } },
    });
  });
});