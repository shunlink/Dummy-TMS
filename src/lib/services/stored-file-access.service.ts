import { prisma } from "../prisma";
import type { SessionUser } from "../auth";
import { isInternalRole } from "../api";
import { hasPermission } from "./permission.service";
import { assertCanReadDocumentAttachment } from "./document-access.service";

async function assertPodStoredFileAccess(
  user: SessionUser,
  storedFileId: string
): Promise<{ ok: true } | { ok: false; message: string }> {
  const pod = await prisma.indentPod.findFirst({
    where: { OR: [{ fileId: storedFileId }, { backFileId: storedFileId }] },
    select: {
      indentId: true,
      tripId: true,
      indent: { select: { clientId: true, vendorId: true } },
      trip: { select: { vendorId: true, driverId: true, indent: { select: { clientId: true } } } },
    },
  });
  if (!pod) {
    return { ok: false, message: "Not found" };
  }

  if (user.role === "CLIENT" && user.clientId) {
    const clientId = pod.indent?.clientId ?? pod.trip?.indent?.clientId;
    if (clientId === user.clientId) return { ok: true };
    return { ok: false, message: "Forbidden" };
  }

  if (user.role === "VENDOR" && user.vendorId) {
    const vendorId = pod.indent?.vendorId ?? pod.trip?.vendorId;
    if (vendorId === user.vendorId) return { ok: true };
    return { ok: false, message: "Forbidden" };
  }

  if (user.role === "DRIVER" && user.driverId) {
    if (pod.trip?.driverId === user.driverId) return { ok: true };
    return { ok: false, message: "Forbidden" };
  }

  if (!isInternalRole(user.role) || !user.id) {
    return { ok: false, message: "Forbidden" };
  }

  const allowed =
    (await hasPermission(user.id, "pod.view")) || (await hasPermission(user.id, "trip.view"));
  return allowed ? { ok: true } : { ok: false, message: "Forbidden" };
}

export async function assertCanReadStoredFile(
  user: SessionUser,
  storedFileId: string
): Promise<{ ok: true } | { ok: false; message: string }> {
  const attachment = await prisma.documentAttachment.findFirst({
    where: { fileId: storedFileId, deletedAt: null },
    select: { entityType: true, entityId: true, documentType: true },
    orderBy: { createdAt: "desc" },
  });
  if (attachment) {
    return assertCanReadDocumentAttachment(user, attachment);
  }

  return assertPodStoredFileAccess(user, storedFileId);
}