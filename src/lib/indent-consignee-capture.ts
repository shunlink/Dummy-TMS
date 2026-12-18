/** Consignee identity fields admin must complete for bidding-sourced indents. */

import { AppError } from "@/lib/api-errors";
import { prisma } from "./prisma";

export type ConsigneePartyFields = {
  consigneeName?: string | null;
  consigneeAddress?: string | null;
  consigneeCity?: string | null;
  consigneeState?: string | null;
  consigneePincode?: string | null;
  consigneeGstin?: string | null;
};

export type VendorPartyHint = {
  name?: string | null;
  gstin?: string | null;
};

function norm(value: string | null | undefined): string {
  return (value ?? "").trim().toUpperCase();
}

/** Aligns with indent save required consignee party fields. */
export function isConsigneeIdentityComplete(flat: ConsigneePartyFields): boolean {
  return Boolean(
    flat.consigneeName?.trim() &&
      flat.consigneeAddress?.trim() &&
      flat.consigneeCity?.trim() &&
      flat.consigneeState?.trim() &&
      flat.consigneePincode?.trim() &&
      flat.consigneeGstin?.trim(),
  );
}

export function consigneeLooksLikeVendor(
  flat: ConsigneePartyFields,
  vendor: VendorPartyHint | null | undefined,
): boolean {
  if (!vendor) return false;
  const consigneeName = norm(flat.consigneeName);
  const consigneeGstin = norm(flat.consigneeGstin);
  const vendorName = norm(vendor.name);
  const vendorGstin = norm(vendor.gstin);

  if (consigneeGstin && vendorGstin && consigneeGstin === vendorGstin) return true;
  if (consigneeName && vendorName && consigneeName === vendorName) return true;
  return false;
}

export function requiresConsigneeCapture(
  indent: { source?: string | null } & ConsigneePartyFields,
  vendor: VendorPartyHint | null | undefined,
): boolean {
  if (indent.source !== "BIDDING") return false;
  if (!isConsigneeIdentityComplete(indent)) return true;
  return consigneeLooksLikeVendor(indent, vendor);
}

export const CONSIGNEE_CAPTURE_REQUIRED_MESSAGE =
  "Complete consignee details on the indent before continuing.";

export async function assertConsigneeCapturedForIndent(indentId: string): Promise<void> {
  const row = await prisma.indent.findFirst({
    where: { id: indentId },
    include: {
      unloading: true,
      vendor: { select: { name: true, gstin: true } },
    },
  });
  if (!row) {
    throw new AppError("Indent not found", { status: 404, code: "NOT_FOUND" });
  }

  const flat: { source?: string | null } & ConsigneePartyFields = {
    source: row.source,
    consigneeName: row.unloading?.partyName,
    consigneeAddress: row.unloading?.addressLine1,
    consigneeCity: row.unloading?.city,
    consigneeState: row.unloading?.state,
    consigneePincode: row.unloading?.pincode,
    consigneeGstin: row.unloading?.gstin,
  };

  if (requiresConsigneeCapture(flat, row.vendor)) {
    throw new AppError(CONSIGNEE_CAPTURE_REQUIRED_MESSAGE, { status: 409, code: "CONFLICT" });
  }
}