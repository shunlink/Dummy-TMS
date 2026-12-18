import { describe, expect, it } from "vitest";
import {
  computeInvoiceAmounts,
  effectiveGstPercentFromTotals,
  gstPercentInputToDecimal,
  gstRateDecimalToPercent,
  invoiceTypeLabel,
  lineGstAmount,
  normalizeGstRateDecimal,
  parseGstPercentInput,
  splitGstPercentForDisplay,
} from "./invoice-gst-rate";
import { groupLinesByTrip } from "./services/invoice-document.service";
import { splitGstAmount } from "./gst-place-of-supply";

describe("gstPercentInputToDecimal", () => {
  it("converts percent only", () => {
    expect(gstPercentInputToDecimal(18)).toBe(0.18);
    expect(gstPercentInputToDecimal(5)).toBe(0.05);
    expect(gstPercentInputToDecimal(1)).toBe(0.01);
  });
});

describe("parseGstPercentInput", () => {
  it("does not treat 1 as 100% while editing", () => {
    expect(parseGstPercentInput("1", 0.18)).toBe(0.01);
    expect(parseGstPercentInput("18", 0)).toBe(0.18);
  });

  it("falls back when empty", () => {
    expect(parseGstPercentInput("", 0.05)).toBe(0.05);
  });
});

describe("normalizeGstRateDecimal", () => {
  it("treats values above 1 as percent", () => {
    expect(normalizeGstRateDecimal(5)).toBe(0.05);
    expect(normalizeGstRateDecimal(18)).toBe(0.18);
  });

  it("keeps decimal fractions as rate", () => {
    expect(normalizeGstRateDecimal(0.05)).toBe(0.05);
    expect(normalizeGstRateDecimal(0)).toBe(0);
  });
});

describe("effectiveGstPercentFromTotals", () => {
  it("computes blended rate from charged GST", () => {
    expect(effectiveGstPercentFromTotals(81_000, 4_050)).toBe(5);
  });
});

describe("RCM amount helpers", () => {
  it("zeros line GST when under RCM", () => {
    expect(lineGstAmount(10_000, 0.18, true)).toBe(0);
    expect(lineGstAmount(10_000, 0.18, false)).toBe(1800);
  });

  it("totals exclude GST for RCM invoices", () => {
    const lines = [
      { amount: 100_000, gstAmount: 18_000 },
      { amount: 50_000, gstAmount: 9_000 },
    ];
    expect(computeInvoiceAmounts(lines, true)).toEqual({
      subTotal: 150_000,
      gstAmount: 0,
      totalAmount: 150_000,
    });
    expect(computeInvoiceAmounts(lines, false)).toEqual({
      subTotal: 150_000,
      gstAmount: 27_000,
      totalAmount: 177_000,
    });
  });

  it("labels invoice type from RCM flag", () => {
    expect(invoiceTypeLabel(true)).toBe("RCM");
    expect(invoiceTypeLabel(false)).toBe("FCM");
  });
});

describe("splitGstPercentForDisplay", () => {
  it("puts full rate on IGST for inter-state", () => {
    expect(splitGstPercentForDisplay(5, true)).toEqual({
      cgstPct: 0,
      sgstPct: 0,
      igstPct: 5,
    });
  });

  it("splits rate for intra-state", () => {
    expect(splitGstPercentForDisplay(18, false)).toEqual({
      cgstPct: 9,
      sgstPct: 9,
      igstPct: 0,
    });
  });
});

describe("groupLinesByTrip GST display rate", () => {
  it("uses effective rate when loading line has 0% after freight", () => {
    const rows = groupLinesByTrip([
      {
        id: "1",
        tripId: "t1",
        lineKind: "FREIGHT",
        amount: 81_000,
        gstRate: 0.05,
        gstAmount: 4_050,
        description: null,
        lrNumber: "LR-1",
        routeFrom: "A",
        routeTo: "B",
        cargoSummary: null,
        vehicleReg: "X",
        indentNumber: null,
      },
      {
        id: "2",
        tripId: "t1",
        lineKind: "LOADING",
        amount: 0,
        gstRate: 0,
        gstAmount: 0,
        description: null,
        lrNumber: "LR-1",
        routeFrom: "A",
        routeTo: "B",
        cargoSummary: null,
        vehicleReg: "X",
        indentNumber: null,
      },
    ]);
    expect(rows).toHaveLength(1);
    expect(rows[0]!.gstRate).toBe(0.05);
    expect(rows[0]!.gstAmount).toBe(4_050);
    const inter = splitGstAmount(rows[0]!.gstAmount, true);
    expect(inter.igst).toBe(4_050);
    const pct = effectiveGstPercentFromTotals(rows[0]!.taxable, rows[0]!.gstAmount);
    expect(splitGstPercentForDisplay(pct, true).igstPct).toBe(5);
  });

  it("excludes GST from trip row when isUnderRcm", () => {
    const rows = groupLinesByTrip(
      [
        {
          id: "1",
          tripId: "t1",
          lineKind: "FREIGHT",
          amount: 81_000,
          gstRate: 0.18,
          gstAmount: 0,
          description: null,
          lrNumber: "LR-1",
          routeFrom: "A",
          routeTo: "B",
          cargoSummary: null,
          vehicleReg: "X",
          indentNumber: null,
        },
      ],
      { isUnderRcm: true }
    );
    expect(rows[0]!.gstAmount).toBe(0);
    expect(rows[0]!.lineTotal).toBe(81_000);
  });
});