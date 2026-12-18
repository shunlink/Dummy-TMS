import { describe, expect, it } from "vitest";
import {
  computeInvoiceDueDate,
  DEFAULT_INVOICE_PAYMENT_TERMS_DAYS,
  paymentTermsDaysOrDefault,
} from "./invoice-dates";

describe("paymentTermsDaysOrDefault", () => {
  it("defaults to 10 when null or undefined", () => {
    expect(paymentTermsDaysOrDefault(null)).toBe(10);
    expect(paymentTermsDaysOrDefault(undefined)).toBe(DEFAULT_INVOICE_PAYMENT_TERMS_DAYS);
  });

  it("keeps explicit days", () => {
    expect(paymentTermsDaysOrDefault(45)).toBe(45);
  });
});

describe("computeInvoiceDueDate", () => {
  const invoiceCreated = new Date("2026-01-01");

  it("adds default terms from invoice creation date", () => {
    const due = computeInvoiceDueDate(invoiceCreated, null);
    expect(due.getDate()).toBe(11);
    expect(due.getMonth()).toBe(0);
  });

  it("adds custom payment terms", () => {
    const due = computeInvoiceDueDate(invoiceCreated, 30);
    expect(due.getDate()).toBe(31);
    expect(due.getMonth()).toBe(0);
  });
});