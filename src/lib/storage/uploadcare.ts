import "server-only";

import { uploadFile } from "@uploadcare/upload-client";
import {
  deleteFile,
  fileInfo,
  storeFile,
  UploadcareSimpleAuthSchema,
} from "@uploadcare/rest-client";
import { generateSecureSignature } from "@uploadcare/signed-uploads";
import {
  ALLOWED_DOCUMENT_EXTENSIONS,
  ALLOWED_DOCUMENT_MIMES,
  extensionOf,
  MAX_DOCUMENT_BYTES,
} from "@/lib/document-validation";
import type { DocumentStorageAdapter, UploadAuthToken } from "./types";
import {
  isUploadcareConfigured,
  uploadcareAuthLifetimeMs,
  uploadcarePublicKey,
  uploadcareSecretKey,
} from "./config";
import { uploadcarePublicCdnUrl } from "./uploadcare-url";

function apiSettings() {
  const publicKey = uploadcarePublicKey();
  const secretKey = uploadcareSecretKey();
  if (!publicKey || !secretKey) {
    throw new Error("Uploadcare is not configured");
  }
  return {
    publicKey,
    secretKey,
    authSchema: new UploadcareSimpleAuthSchema({ publicKey, secretKey }),
  };
}

const SERVER_UPLOAD_MIMES = new Set<string>([
  "application/pdf",
  "image/jpeg",
  "image/jpg",
  "image/png",
  "image/webp",
  "text/html",
]);

function assertAllowedServerUpload(fileName: string, mimeType: string, sizeBytes: number) {
  if (sizeBytes <= 0 || sizeBytes > MAX_DOCUMENT_BYTES) {
    throw new Error("File size exceeds the allowed limit (10 MB).");
  }
  const ext = extensionOf(fileName);
  const mime = mimeType.toLowerCase();
  if (mime === "text/html" || ext === ".html") {
    return;
  }
  if (!ext || !ALLOWED_DOCUMENT_EXTENSIONS.has(ext)) {
    throw new Error("File type is not supported. Allowed: PDF, JPG, PNG, WEBP.");
  }
  if (mime && !SERVER_UPLOAD_MIMES.has(mime)) {
    throw new Error("File type is not supported. Allowed: PDF, JPG, PNG, WEBP, HTML.");
  }
}

function assertAllowedRemoteFile(fileName: string, mimeType: string, sizeBytes: number) {
  assertAllowedServerUpload(fileName, mimeType, sizeBytes);
}

export const uploadcareDocumentStorage: DocumentStorageAdapter = {
  provider: "uploadcare",

  mintUploadAuth(): UploadAuthToken {
    const { publicKey, secretKey } = apiSettings();
    const { secureSignature, secureExpire } = generateSecureSignature(secretKey, {
      lifetime: uploadcareAuthLifetimeMs(),
    });
    return { publicKey, secureSignature, secureExpire };
  },

  async uploadBuffer(input: {
    buffer: Buffer;
    fileName: string;
    mimeType: string;
    store?: "auto" | "1" | boolean;
  }) {
    const { publicKey } = apiSettings();
    const fileName = input.fileName.trim() || "document.bin";
    const mimeType = input.mimeType.trim() || "application/octet-stream";
    assertAllowedServerUpload(fileName, mimeType, input.buffer.length);

    const storeFlag = input.store === "auto" ? "auto" : true;

    const uploaded = await uploadFile(input.buffer, {
      publicKey,
      fileName,
      contentType: mimeType,
      store: storeFlag,
      source: "tms-server",
    });

    const { authSchema } = apiSettings();
    let info = await fileInfo({ uuid: uploaded.uuid }, { authSchema });
    if (!info.datetimeStored) {
      info = await storeFile({ uuid: uploaded.uuid }, { authSchema });
    }

    return {
      provider: "uploadcare" as const,
      fileUuid: uploaded.uuid,
      cdnUrl: uploadcarePublicCdnUrl(
        uploaded.uuid,
        info.originalFileUrl ?? uploaded.cdnUrl ?? info.url
      ),
      fileName,
      mimeType: uploaded.mimeType || mimeType,
      sizeBytes: input.buffer.length,
    };
  },

  async getFileInfo(fileUuid: string) {
    return this.verifyRemoteFile(fileUuid);
  },

  async verifyRemoteFile(fileUuid: string) {
    const { authSchema } = apiSettings();
    const id = fileUuid.trim();
    if (!id) throw new Error("fileUuid is required");

    let info = await fileInfo({ uuid: id }, { authSchema });
    if (!info.isReady) {
      throw new Error("File is still processing on Uploadcare");
    }
    if (info.datetimeRemoved) {
      throw new Error("File was removed from Uploadcare");
    }
    if (!info.datetimeStored) {
      info = await storeFile({ uuid: id }, { authSchema });
    }

    const fileName = info.originalFilename || `${id}.bin`;
    const mimeType = info.mimeType || "application/octet-stream";
    assertAllowedRemoteFile(fileName, mimeType, info.size);

    return {
      fileUuid: info.uuid,
      cdnUrl: uploadcarePublicCdnUrl(info.uuid, info.url),
      fileName,
      mimeType,
      sizeBytes: info.size,
    };
  },

  async deleteRemoteFile(fileUuid: string) {
    const { authSchema } = apiSettings();
    const id = fileUuid.trim();
    if (!id) return;
    try {
      await deleteFile({ uuid: id }, { authSchema });
    } catch (e) {
      // Idempotent delete — file may already be gone
      const msg = e instanceof Error ? e.message : String(e);
      if (!/not found/i.test(msg)) throw e;
    }
  },
};

export function getDocumentStorageAdapter(): DocumentStorageAdapter | null {
  if (!isUploadcareConfigured()) return null;
  return uploadcareDocumentStorage;
}

const UPLOADCARE_FETCH_URL_ATTEMPTS = 3;
const UPLOADCARE_FETCH_RETRY_MS = 400;

async function sleep(ms: number) {
  await new Promise((resolve) => setTimeout(resolve, ms));
}

/** Download file bytes from Uploadcare (store if needed, retry while CDN propagates). */
export async function readUploadcareFileBytes(fileUuid: string): Promise<Buffer> {
  const { authSchema } = apiSettings();
  const id = fileUuid.trim();
  if (!id) throw new Error("fileUuid is required");

  let info = await fileInfo({ uuid: id }, { authSchema });
  if (info.datetimeRemoved) {
    throw new Error("File was removed from Uploadcare");
  }
  if (!info.datetimeStored) {
    info = await storeFile({ uuid: id }, { authSchema });
  }

  const candidates = [
    info.originalFileUrl,
    uploadcarePublicCdnUrl(id, info.url),
    uploadcarePublicCdnUrl(id, null),
  ].filter((u, i, arr): u is string => Boolean(u?.trim()) && arr.indexOf(u) === i);

  let lastStatus = 0;
  for (let attempt = 0; attempt < UPLOADCARE_FETCH_URL_ATTEMPTS; attempt++) {
    for (const fetchUrl of candidates) {
      const res = await fetch(fetchUrl);
      lastStatus = res.status;
      if (res.ok) {
        return Buffer.from(await res.arrayBuffer());
      }
    }
    if (attempt < UPLOADCARE_FETCH_URL_ATTEMPTS - 1) {
      await sleep(UPLOADCARE_FETCH_RETRY_MS);
      info = await fileInfo({ uuid: id }, { authSchema });
    }
  }

  throw new Error(`Failed to fetch file (${lastStatus || 404})`);
}