import { describe, expect, it } from "vitest";

import {
  consigneeLooksLikeVendor,
  isConsigneeIdentityComplete,
  requiresConsigneeCapture,
} from "./indent-consignee-capture";

const completeConsignee = {
  consigneeName: "Receiver Co",
  consigneeAddress: "456 Market Road",
  consigneeCity: "Pune",
  consigneeState: "Maharashtra",
  consigneePincode: "411001",
  consigneeGstin: "27AABCU9603R1ZX",
};

describe("indent-consignee-capture", () => {
  it("detects complete consignee identity", () => {
    expect(isConsigneeIdentityComplete(completeConsignee)).toBe(true);
    expect(isConsigneeIdentityComplete({ ...completeConsignee, consigneeName: "" })).toBe(false);
  });

  it("flags consignee that matches vendor", () => {
    expect(
      consigneeLooksLikeVendor(
        { ...completeConsignee, consigneeName: "Carrier LLP", consigneeGstin: "27AAAAA0000A1Z5" },
        { name: "Carrier LLP", gstin: "27BBBBB0000B1Z5" },
      ),
    ).toBe(true);
    expect(
      consigneeLooksLikeVendor(completeConsignee, { name: "Other Vendor", gstin: "99ZZZZZ9999Z9Z9" }),
    ).toBe(false);
  });

  it("requires capture for bidding indents without identity or with vendor copy", () => {
    expect(
      requiresConsigneeCapture(
        { source: "BIDDING", consigneeCity: "Mumbai", consigneePincode: "400001" },
        { name: "Carrier LLP" },
      ),
    ).toBe(true);
    expect(
      requiresConsigneeCapture(
        { source: "BIDDING", ...completeConsignee, consigneeName: "Carrier LLP" },
        { name: "Carrier LLP" },
      ),
    ).toBe(true);
    expect(
      requiresConsigneeCapture({ source: "BIDDING", ...completeConsignee }, { name: "Carrier LLP" }),
    ).toBe(false);
    expect(requiresConsigneeCapture({ source: "ADMIN", ...completeConsignee }, null)).toBe(false);
  });
});