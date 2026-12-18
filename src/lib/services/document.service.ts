import { prisma } from "../prisma";
import { putObject } from "../storage";
import { getDocumentStorageAdapter } from "../storage/uploadcare";
import { removeObjectLocal } from "../storage/local";
import { presentDocumentAttachment } from "./document-presenter";
const ENTITY_TYPES = [
  "CLIENT",
  "VENDOR",
  "DRIVER",
  "VEHICLE",
  "INDENT",
  "TRIP",
  "REQUIREMENT",
  "CLIENT_PAYMENT",
  "LR",
  "INVOICE",
  "FINANCE_PROOF",
] as const;
export type DocumentEntityType = (typeof ENTITY_TYPES)[number];

const OWNER_MODEL: Record<string, keyof typeof prisma> = {
  client: "client",
  vendor: "vendor",
  driver: "driver",
  vehicle: "vehicle",
  indent: "indent",
  trip: "trip",
  requirement: "requirement",
  clientpayment: "clientPayment",
};

export const ALLOWED_DOCUMENT_TYPES = [
  "GST", "PAN", "AADHAAR", "MSME", "CIN", "BANK_PROOF", "AGREEMENT", "LICENSE",
  "ADDRESS_PROOF", "PROFILE_PHOTO",
  "RC", "INSURANCE", "FITNESS", "PUC", "PERMIT",
  "CLIENT_INVOICE", "VEHICLE_DOC", "APPROVAL",
  "LR", "EWAY_BILL", "POD", "DELIVERY_CHALLAN", "GATE_PASS", "INVOICE", "PAYMENT_PROOF", "OTHER",
  "MANUAL_LR", "VEHICLE_PHOTO", "DRIVER_LICENSE", "PO_APPROVAL",
  "LORRY_HIRE_RECEIPT", "DEBIT_NOTE", "DELIVERY_NOTE",
  "TAX_INVOICE", "ADVANCE_VOUCHER", "BALANCE_VOUCHER",
];

const notDeletedAttachment = { deletedAt: null, file: { deletedAt: null } };

export async function ownerExists(ownerType: string, ownerId: string): Promise<boolean> {
  const modelName = OWNER_MODEL[ownerType.toLowerCase()];
  if (!modelName) return false;
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const model = (prisma as any)[modelName];
  if (!model?.findFirst) return false;
  const rec = await model.findFirst({ where: { id: ownerId } });
  return Boolean(rec);
}

export async function listDocuments(entityType: DocumentEntityType, entityId: string) {
  const rows = await prisma.documentAttachment.findMany({
    where: { entityType, entityId, ...notDeletedAttachment },
    include: { file: true },
    orderBy: { createdAt: "desc" },
  });
  return rows.map((d) => presentDocumentAttachment(d));
}

export async function getDocumentAttachmentForDownload(id: string) {
  return prisma.documentAttachment.findFirst({
    where: { id, deletedAt: null, file: { deletedAt: null } },
    include: { file: true },
  });
}

export type RegisterDocumentInput = {
  ownerType: string;
  ownerId: string;
  documentType: string;
  fileUuid: string;
  fileName?: string;
  uploadedById?: string | null;
  replaceExisting?: boolean;
};

export async function registerDocumentFromUploadcare(opts: RegisterDocumentInput) {
  const adapter = getDocumentStorageAdapter();
  if (!adapter) {
    throw new Error("Uploadcare document storage is not configured");
  }

  const entityType = opts.ownerType.toUpperCase() as DocumentEntityType;
  if (!ENTITY_TYPES.includes(entityType)) {
    throw new Error("Invalid owner type");
  }

  const exists = await ownerExists(opts.ownerType, opts.ownerId);
  if (!exists) throw new Error("Owner not found");

  const docType = ALLOWED_DOCUMENT_TYPES.includes(opts.documentType) ? opts.documentType : "OTHER";

  const verified = await adapter.verifyRemoteFile(opts.fileUuid);

  const existingUuid = await prisma.storedFile.findFirst({
    where: { fileUuid: verified.fileUuid, deletedAt: null },
    select: { id: true },
  });
  if (existingUuid) {
    throw new Error("This file is already registered");
  }

  const singleFileOwners = new Set<DocumentEntityType>(["CLIENT", "VENDOR", "DRIVER", "VEHICLE"]);
  if (singleFileOwners.has(entityType)) {
    const existing = await prisma.documentAttachment.findFirst({
      where: {
        entityType,
        entityId: opts.ownerId,
        documentType: docType,
        deletedAt: null,
      },
      select: { id: true },
    });
    if (existing) {
      if (opts.replaceExisting) {
        await deleteDocument(existing.id);
      } else {
        throw new Error(
          `A ${docType.replace(/_/g, " ")} file is already on record. Delete it before uploading another.`
        );
      }
    }
  }

  const stored = await prisma.storedFile.create({
    data: {
      fileName: opts.fileName?.trim() || verified.fileName,
      mimeType: verified.mimeType,
      sizeBytes: verified.sizeBytes,
      storageProvider: "uploadcare",
      storageKey: verified.fileUuid,
      storageBucket: null,
      url: verified.cdnUrl,
      fileUuid: verified.fileUuid,
      uploadedById: opts.uploadedById ?? null,
    },
  });

  const attachment = await prisma.documentAttachment.create({
    data: {
      fileId: stored.id,
      entityType,
      entityId: opts.ownerId,
      documentType: docType,
      title: opts.fileName?.trim() || verified.fileName,
      uploadedById: opts.uploadedById ?? null,
    },
    include: { file: true },
  });

  return formatDocumentRow(attachment);
}

function formatDocumentRow(attachment: {
  id: string;
  documentType: string;
  title: string | null;
  createdAt: Date;
  file: {
    id: string;
    url: string;
    fileName: string | null;
    mimeType: string | null;
    sizeBytes: number | null;
  };
}) {
  const presented = presentDocumentAttachment(attachment);
  return {
    id: presented.id,
    fileId: attachment.file.id,
    type: presented.type,
    url: presented.url,
    previewUrl: presented.previewUrl,
    downloadUrl: presented.downloadUrl,
    name: presented.name,
    mimeType: presented.mimeType,
    sizeBytes: presented.sizeBytes,
    createdAt: presented.createdAt,
  };
}

export async function uploadDocument(opts: {
  ownerType: string;
  ownerId: string;
  documentType: string;
  fileName: string;
  mimeType?: string;
  sizeBytes: number;
  buffer: Buffer;
  uploadedById?: string | null;
  replaceExisting?: boolean;
}) {
  const entityType = opts.ownerType.toUpperCase() as DocumentEntityType;
  if (!ENTITY_TYPES.includes(entityType)) {
    throw new Error("Invalid owner type");
  }

  const exists = await ownerExists(opts.ownerType, opts.ownerId);
  if (!exists) throw new Error("Owner not found");

  const docType = ALLOWED_DOCUMENT_TYPES.includes(opts.documentType)
    ? opts.documentType
    : "OTHER";

  const singleFileOwners = new Set<DocumentEntityType>(["CLIENT", "VENDOR", "DRIVER", "VEHICLE"]);
  if (singleFileOwners.has(entityType)) {
    const existing = await prisma.documentAttachment.findFirst({
      where: {
        entityType,
        entityId: opts.ownerId,
        documentType: docType,
        deletedAt: null,
      },
      select: { id: true },
    });
    if (existing) {
      if (opts.replaceExisting) {
        await deleteDocument(existing.id);
      } else {
        throw new Error(
          `A ${docType.replace(/_/g, " ")} file is already on record. Delete it before uploading another.`
        );
      }
    }
  }

  const safeName = opts.fileName.replace(/[^a-zA-Z0-9._-]/g, "_");
  const key = `${opts.ownerType}/${opts.ownerId}/${Date.now()}-${safeName}`;
  const { url } = await putObject(key, opts.buffer);

  const stored = await prisma.storedFile.create({
    data: {
      fileName: opts.fileName,
      mimeType: opts.mimeType ?? null,
      sizeBytes: opts.sizeBytes,
      storageProvider: "local",
      storageKey: key,
      url,
      uploadedById: opts.uploadedById ?? null,
    },
  });

  const attachment = await prisma.documentAttachment.create({
    data: {
      fileId: stored.id,
      entityType,
      entityId: opts.ownerId,
      documentType: docType,
      title: opts.fileName,
      uploadedById: opts.uploadedById ?? null,
    },
    include: { file: true },
  });

  return formatDocumentRow(attachment);
}

export async function getDocumentAttachment(id: string) {
  return prisma.documentAttachment.findFirst({
    where: { id, deletedAt: null },
    select: {
      id: true,
      entityType: true,
      entityId: true,
      documentType: true,
      fileId: true,
      file: {
        select: {
          storageProvider: true,
          fileUuid: true,
          url: true,
        },
      },
    },
  });
}

export async function deleteDocument(id: string) {
  const attachment = await prisma.documentAttachment.findFirst({
    where: { id, deletedAt: null },
    include: { file: true },
  });
  if (!attachment) return false;

  const now = new Date();
  const adapter = getDocumentStorageAdapter();

  if (attachment.file.storageProvider === "uploadcare" && attachment.file.fileUuid && adapter) {
    await adapter.deleteRemoteFile(attachment.file.fileUuid);
  } else if (attachment.file.storageProvider === "local") {
    await removeObjectLocal(attachment.file.url);
  }

  await prisma.$transaction([
    prisma.documentAttachment.update({
      where: { id },
      data: { deletedAt: now },
    }),
    prisma.storedFile.update({
      where: { id: attachment.fileId },
      data: { deletedAt: now },
    }),
  ]);

  return true;
}