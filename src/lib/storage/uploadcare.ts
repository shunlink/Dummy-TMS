import "server-only";

import { uploadFile } from "@uploadcare/upload-client";
import { deleteFile, fileInfo, UploadcareSimpleAuthSchema } from "@uploadcare/rest-client";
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

    const uploaded = await uploadFile(input.buffer, {
      publicKey,
      fileName,
      contentType: mimeType,
      store: input.store === "1" || input.store === true ? true : "auto",
      source: "tms-server",
    });

    return {
      provider: "uploadcare" as const,
      fileUuid: uploaded.uuid,
      cdnUrl: uploadcarePublicCdnUrl(uploaded.uuid, uploaded.cdnUrl),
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

    const info = await fileInfo({ uuid: id }, { authSchema });
    if (!info.isReady) {
      throw new Error("File is still processing on Uploadcare");
    }
    if (info.datetimeRemoved) {
      throw new Error("File was removed from Uploadcare");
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