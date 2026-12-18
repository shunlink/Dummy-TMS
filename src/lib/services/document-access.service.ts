import { prisma } from "../prisma";
import type { SessionUser } from "../auth";
import { isInternalRole } from "../api";
import type { DocumentEntityType } from "./document.service";
import type { PermissionKey } from "../permissions";
import { hasPermission } from "./permission.service";

export type DocumentAccessAction = "read" | "write" | "delete";

async function tripForEntity(tripId: string) {
  return prisma.trip.findFirst({
    where: { id: tripId },
    select: { id: true, vendorId: true, driverId: true, indentId: true },
  });
}

async function indentForEntity(indentId: string) {
  return prisma.indent.findFirst({
    where: { id: indentId },
    select: { id: true, clientId: true, vendorId: true },
  });
}

export async function assertDocumentEntityAccess(
  user: SessionUser,
  entityType: DocumentEntityType,
  entityId: string,
  action: DocumentAccessAction
): Promise<{ ok: true } | { ok: false; message: string }> {
  if (user.role === "CLIENT" && user.clientId) {
    if (entityType === "CLIENT" && entityId === user.clientId) {
      return action === "read" || action === "write" || action === "delete"
        ? { ok: true }
        : { ok: false, message: "Forbidden" };
    }
    if (entityType === "TRIP" || entityType === "LR") {
      const tripId = entityType === "LR" ? entityId : entityId;
      const trip = await tripForEntity(tripId);
      if (!trip) return { ok: false, message: "Not found" };
      const indent = trip.indentId
        ? await prisma.indent.findFirst({ where: { id: trip.indentId }, select: { clientId: true } })
        : null;
      if (indent?.clientId === user.clientId) return { ok: true };
    }
    if (entityType === "INVOICE") {
      return assertInvoiceAccess(user, entityId, action);
    }
    if (entityType === "INDENT") {
      const indent = await indentForEntity(entityId);
      if (indent?.clientId === user.clientId) {
        return action === "read" ? { ok: true } : { ok: false, message: "Forbidden" };
      }
    }
    return { ok: false, message: "Forbidden" };
  }

  if (user.role === "VENDOR" && user.vendorId) {
    if (entityType === "VENDOR" && entityId === user.vendorId) {
      return { ok: true };
    }
    if (entityType === "TRIP") {
      const trip = await tripForEntity(entityId);
      if (trip?.vendorId === user.vendorId) return { ok: true };
    }
    if (entityType === "INDENT") {
      const indent = await indentForEntity(entityId);
      if (indent?.vendorId === user.vendorId) return { ok: true };
    }
    return { ok: false, message: "Forbidden" };
  }

  if (user.role === "DRIVER" && user.driverId) {
    if (entityType === "DRIVER" && entityId === user.driverId) {
      return { ok: true };
    }
    if (entityType === "TRIP") {
      const trip = await tripForEntity(entityId);
      if (trip?.driverId === user.driverId) return { ok: true };
    }
    return { ok: false, message: "Forbidden" };
  }

  if (!isInternalRole(user.role)) {
    return { ok: false, message: "Forbidden" };
  }
  if (!user.id) {
    return { ok: false, message: "Forbidden" };
  }

  const perms = await hasPermission(
    user.id,
    permissionForEntity(entityType, action) as PermissionKey
  );
  if (!perms) {
    return { ok: false, message: "Forbidden" };
  }
  return { ok: true };
}

function permissionForEntity(entityType: DocumentEntityType, action: DocumentAccessAction): string {
  if (entityType === "INDENT") {
    return action === "read" ? "indent.view" : "indent.edit";
  }
  if (entityType === "TRIP" || entityType === "LR") {
    if (action === "read") return "trip.view";
    if (action === "delete") return "pod.manage";
    return "pod.upload";
  }
  if (entityType === "INVOICE") {
    return action === "read" ? "invoice.view" : "invoice.edit";
  }
  if (entityType === "FINANCE_PROOF") {
    return action === "read" ? "payment.view" : "payment.process";
  }
  if (entityType === "REQUIREMENT") return "requirement.view";
  if (entityType === "CLIENT") return "client.view";
  if (entityType === "CLIENT_PAYMENT") {
    return action === "read" ? "payment.view" : "payment.process";
  }
  if (entityType === "VENDOR") return "vendor.view";
  if (entityType === "VEHICLE") return "vehicle.view";
  if (entityType === "DRIVER") return "driver.view";
  return "trip.view";
}

async function assertInvoiceAccess(
  user: SessionUser,
  invoiceId: string,
  action: DocumentAccessAction
): Promise<{ ok: true } | { ok: false; message: string }> {
  const invoice = await prisma.clientInvoice.findFirst({
    where: { id: invoiceId },
    select: { clientId: true },
  });
  if (!invoice) return { ok: false, message: "Not found" };

  if (user.role === "CLIENT" && user.clientId === invoice.clientId) {
    return action === "read" ? { ok: true } : { ok: false, message: "Forbidden" };
  }

  if (!isInternalRole(user.role) || !user.id) {
    return { ok: false, message: "Forbidden" };
  }
  const perm = action === "read" ? "invoice.view" : "invoice.edit" as PermissionKey;
  const allowed = await hasPermission(user.id, perm as PermissionKey);
  return allowed ? { ok: true } : { ok: false, message: "Forbidden" };
}

async function assertFinanceProofAccess(
  user: SessionUser,
  financeProofId: string,
  action: DocumentAccessAction
): Promise<{ ok: true } | { ok: false; message: string }> {
  const [clientPayment, vendorPayment, advance, balanceTask] = await Promise.all([
    prisma.clientPayment.findFirst({
      where: { id: financeProofId },
      select: { clientId: true },
    }),
    prisma.vendorPayment.findFirst({
      where: { id: financeProofId },
      select: { vendorId: true, trip: { select: { vendorId: true } } },
    }),
    prisma.advanceRequest.findFirst({
      where: { id: financeProofId },
      select: { vendorId: true, trip: { select: { vendorId: true, clientId: true } } },
    }),
    prisma.vendorBalancePaymentTask.findFirst({
      where: { id: financeProofId },
      select: { vendorId: true },
    }),
  ]);

  if (user.role === "CLIENT" && user.clientId && clientPayment?.clientId === user.clientId) {
    return action === "read" ? { ok: true } : { ok: false, message: "Forbidden" };
  }

  if (user.role === "VENDOR" && user.vendorId) {
    const vendorId = user.vendorId;
    if (vendorPayment?.vendorId === vendorId) return { ok: true };
    if (advance?.vendorId === vendorId) return { ok: true };
    if (balanceTask?.vendorId === vendorId) return { ok: true };
  }

  if (!isInternalRole(user.role) || !user.id) {
    return { ok: false, message: "Forbidden" };
  }

  const perm = action === "read" ? "payment.view" : "payment.process";
  const allowed = await hasPermission(user.id, perm as PermissionKey);
  if (!allowed) return { ok: false, message: "Forbidden" };

  if (clientPayment || vendorPayment || advance || balanceTask) return { ok: true };
  return { ok: false, message: "Not found" };
}

export async function assertCanReadDocumentAttachment(
  user: SessionUser,
  attachment: { entityType: string; entityId: string; documentType: string }
): Promise<{ ok: true } | { ok: false; message: string }> {
  const entityType = attachment.entityType;
  const entityId = attachment.entityId;

  if (entityType === "LR") {
    return assertDocumentEntityAccess(user, "TRIP", entityId, "read");
  }
  if (entityType === "INVOICE") {
    return assertInvoiceAccess(user, entityId, "read");
  }
  if (entityType === "FINANCE_PROOF") {
    return assertFinanceProofAccess(user, entityId, "read");
  }
  if (entityType === "ADVANCE_REQUEST") {
    return assertFinanceProofAccess(user, entityId, "read");
  }
  if (entityType === "VENDOR_BALANCE_PAYMENT") {
    return assertFinanceProofAccess(user, entityId, "read");
  }

  return assertDocumentEntityAccess(user, entityType as DocumentEntityType, entityId, "read");
}

export async function assertCanDeleteDocument(
  user: SessionUser,
  attachment: { entityType: string; entityId: string; documentType: string }
): Promise<{ ok: true } | { ok: false; message: string }> {
  return assertDocumentEntityAccess(
    user,
    attachment.entityType as DocumentEntityType,
    attachment.entityId,
    "delete"
  );
}