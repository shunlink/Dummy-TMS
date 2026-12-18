import { readJsonBody } from "@/lib/api-client";
import { MAX_DOCUMENT_BYTES, validateUploadedFile } from "@/lib/document-validation";

function apiErrorMessage(data: unknown, fallback: string): string {
  if (data && typeof data === "object" && "error" in data) {
    const err = (data as { error: unknown }).error;
    if (typeof err === "string" && err.trim()) return err;
  }
  return fallback;
}

export type RegisteredDocument = {
  id: string;
  type?: string;
  url: string;
  name: string | null;
  mimeType?: string | null;
  sizeBytes?: number | null;
  createdAt?: string;
};

export type RegisterDocumentOptions = {
  /** POST target — defaults to `/api/documents` */
  url?: string;
  documentType: string;
  fileUuid: string;
  fileName?: string;
  entityType?: string;
  entityId?: string;
  replaceExisting?: boolean;
};

/** Register an Uploadcare upload with our API (portal or entity-scoped). */
export async function registerUploadedDocument(
  opts: RegisterDocumentOptions
): Promise<{ ok: true; doc: RegisteredDocument } | { ok: false; message: string; status: number }> {
  const url = opts.url ?? "/api/documents";
  const isTripDocumentsRoute = /\/api\/trips\/[^/]+\/documents\/?$/i.test(url);
  const body = isTripDocumentsRoute
    ? {
        type: opts.documentType,
        fileUuid: opts.fileUuid,
        fileName: opts.fileName,
      }
    : opts.entityType && opts.entityId
      ? {
          entityType: opts.entityType.toUpperCase(),
          entityId: opts.entityId,
          documentType: opts.documentType,
          fileUuid: opts.fileUuid,
          fileName: opts.fileName,
          replaceExisting: opts.replaceExisting,
        }
      : {
          type: opts.documentType,
          fileUuid: opts.fileUuid,
          fileName: opts.fileName,
          replaceExisting: opts.replaceExisting,
        };

  const res = await fetch(url, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
  const data = await readJsonBody(res);
  if (!res.ok) {
    return { ok: false, message: apiErrorMessage(data, "Registration failed"), status: res.status };
  }
  const doc = data as RegisteredDocument;
  if (!doc?.id || !doc?.url) {
    return { ok: false, message: "Incomplete response from server", status: res.status };
  }
  return { ok: true, doc };
}

export function clientValidateFileMeta(meta: {
  name: string;
  size: number;
  mimeType?: string;
}): { ok: true } | { ok: false; message: string } {
  return validateUploadedFile({
    name: meta.name,
    size: meta.size,
    type: meta.mimeType,
  });
}

export const UPLOADCARE_MAX_BYTES = MAX_DOCUMENT_BYTES;

export const UPLOADCARE_ACCEPT = ".pdf,.jpg,.jpeg,.png,.webp,application/pdf,image/jpeg,image/png,image/webp";

export async function registerPodFromUploadcare(
  tripId: string,
  opts: {
    frontFileUuid: string;
    backFileUuid: string;
    frontFileName?: string;
    backFileName?: string;
    url?: string;
  }
): Promise<{ ok: true } | { ok: false; message: string; status: number }> {
  const target = opts.url ?? `/api/trips/${encodeURIComponent(tripId)}/documents`;
  const res = await fetch(target, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      type: "POD",
      tripId,
      frontFileUuid: opts.frontFileUuid,
      backFileUuid: opts.backFileUuid,
      frontFileName: opts.frontFileName,
      backFileName: opts.backFileName,
    }),
  });
  const data = await readJsonBody(res);
  if (!res.ok) {
    return {
      ok: false,
      message: apiErrorMessage(data, "POD registration failed"),
      status: res.status,
    };
  }
  return { ok: true };
}