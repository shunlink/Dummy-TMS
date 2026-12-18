import "server-only";

import { prisma } from "../prisma";
import { putObjectLocal, removeObjectLocal } from "../storage/local";
import { getDocumentStorageAdapter, readUploadcareFileBytes } from "../storage/uploadcare";
import { isUploadcareConfigured } from "../storage/config";
import { deleteDocument } from "./document.service";
import { resolveStoredFileFetchUrl } from "../storage/uploadcare-url";

export type StoreServerDocumentInput = {
  buffer: Buffer;
  fileName: string;
  mimeType: string;
  entityType: string;
  entityId: string;
  documentType: string;
  title?: string;
  uploadedById?: string | null;
  replaceExisting?: boolean;
  store?: "auto" | "1" | boolean;
};

export type StoredServerDocument = {
  attachmentId: string;
  fileId: string;
  cdnUrl: string;
  fileUuid: string | null;
  fileName: string;
  mimeType: string;
  sizeBytes: number;
};

async function removeAttachmentsForReplace(entityType: string, entityId: string, documentType: string) {
  const existing = await prisma.documentAttachment.findMany({
    where: { entityType, entityId, documentType, deletedAt: null },
    select: { id: true },
  });
  for (const row of existing) {
    await deleteDocument(row.id);
  }
}

/** Persist a server-generated blob (PDF/HTML/proof) to Uploadcare or local fallback + DocumentAttachment. */
export async function storeServerDocument(input: StoreServerDocumentInput): Promise<StoredServerDocument> {
  if (input.replaceExisting) {
    await removeAttachmentsForReplace(input.entityType, input.entityId, input.documentType);
  }

  const adapter = getDocumentStorageAdapter();
  let storageProvider: "uploadcare" | "local" = "local";
  let url: string;
  let storageKey: string;
  let fileUuid: string | null = null;

  if (isUploadcareConfigured() && adapter) {
    const uploaded = await adapter.uploadBuffer({
      buffer: input.buffer,
      fileName: input.fileName,
      mimeType: input.mimeType,
      store: input.store ?? true,
    });
    storageProvider = "uploadcare";
    url = uploaded.cdnUrl;
    storageKey = uploaded.fileUuid;
    fileUuid = uploaded.fileUuid;
  } else {
    const safeName = input.fileName.replace(/[^a-zA-Z0-9._-]/g, "_");
    storageKey = `generated/${input.entityType.toLowerCase()}/${input.entityId}/${Date.now()}-${safeName}`;
    const local = await putObjectLocal(storageKey, input.buffer);
    url = local.url;
  }

  const stored = await prisma.storedFile.create({
    data: {
      fileName: input.fileName,
      mimeType: input.mimeType,
      sizeBytes: input.buffer.length,
      storageProvider,
      storageKey,
      storageBucket: null,
      url,
      fileUuid,
      uploadedById: input.uploadedById ?? null,
    },
  });

  const attachment = await prisma.documentAttachment.create({
    data: {
      fileId: stored.id,
      entityType: input.entityType,
      entityId: input.entityId,
      documentType: input.documentType,
      title: input.title ?? input.fileName,
      uploadedById: input.uploadedById ?? null,
    },
  });

  return {
    attachmentId: attachment.id,
    fileId: stored.id,
    cdnUrl: url,
    fileUuid,
    fileName: input.fileName,
    mimeType: input.mimeType,
    sizeBytes: input.buffer.length,
  };
}

export type ReadStoredFileOptions = {
  storageProvider?: string | null;
  fileUuid?: string | null;
};

export async function readStoredFileBytes(
  url: string,
  storageKey: string | null,
  opts?: ReadStoredFileOptions
): Promise<Buffer> {
  const fileUuid = opts?.fileUuid?.trim() || storageKey?.trim() || null;
  const isUploadcare =
    opts?.storageProvider === "uploadcare" || /ucarecdn\.com|uploadcare/i.test(url);

  if (isUploadcare && fileUuid && isUploadcareConfigured()) {
    try {
      return await readUploadcareFileBytes(fileUuid);
    } catch (e) {
      const msg = e instanceof Error ? e.message : String(e);
      if (!/failed to fetch file/i.test(msg)) {
        throw e;
      }
    }
  }

  const fetchUrl = resolveStoredFileFetchUrl(url, storageKey);
  if (fetchUrl.startsWith("http://") || fetchUrl.startsWith("https://")) {
    const res = await fetch(fetchUrl);
    if (!res.ok) {
      if (fileUuid && isUploadcareConfigured()) {
        return readUploadcareFileBytes(fileUuid);
      }
      throw new Error(`Failed to fetch file (${res.status})`);
    }
    const ab = await res.arrayBuffer();
    return Buffer.from(ab);
  }

  const key = storageKey ?? url.replace(/^\/(files|uploads)\//, "");
  const { readFile } = await import("node:fs/promises");
  const path = await import("node:path");
  const fullPath = path.join(process.cwd(), "public", "uploads", key);
  return readFile(fullPath);
}

export async function removeStoredFileByUrl(url: string): Promise<void> {
  if (url.startsWith("http")) return;
  await removeObjectLocal(url);
}