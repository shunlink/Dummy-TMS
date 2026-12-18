import { readStoredFileBytes } from "@/lib/services/server-document-storage.service";
import {
  getDocumentAttachmentForDownload,
} from "@/lib/services/document.service";
import { assertCanReadDocumentAttachment } from "@/lib/services/document-access.service";
import {
  requireAuth,
  unauthorized,
  notFound,
  forbidden,
  badRequest,
  serverError,
} from "@/lib/api";

export const runtime = "nodejs";

function safeFileName(name: string) {
  const trimmed = name.trim() || "document";
  return trimmed.replace(/[^\w.\-() ]+/g, "_");
}

function contentDisposition(fileName: string, mode: "inline" | "attachment") {
  const safe = safeFileName(fileName);
  return `${mode}; filename="${safe}"; filename*=UTF-8''${encodeURIComponent(fileName)}`;
}

export async function GET(req: Request, { params }: { params: { id: string } }) {
  const auth = await requireAuth();
  if (!auth) return unauthorized();

  try {
    const attachment = await getDocumentAttachmentForDownload(params.id);
    if (!attachment) return notFound("Document not found");

    const access = await assertCanReadDocumentAttachment(auth.user, attachment);
    if (!access.ok) {
      if (access.message === "Not found") return notFound(access.message);
      return forbidden(access.message);
    }

    const url = new URL(req.url);
    const dispositionParam = url.searchParams.get("disposition");
    const disposition = dispositionParam === "attachment" ? "attachment" : "inline";

    const fileName = attachment.title ?? attachment.file.fileName ?? "document";
    const mimeType = attachment.file.mimeType ?? "application/octet-stream";

    const bytes = await readStoredFileBytes(attachment.file.url, attachment.file.storageKey, {
      storageProvider: attachment.file.storageProvider,
      fileUuid: attachment.file.fileUuid,
    });

    return new Response(new Uint8Array(bytes), {
      status: 200,
      headers: {
        "Content-Type": mimeType,
        "Content-Length": String(bytes.length),
        "Content-Disposition": contentDisposition(fileName, disposition),
        "Cache-Control": "private, no-store",
      },
    });
  } catch (e) {
    const msg = e instanceof Error ? e.message : "Download failed";
    if (/not found|failed to fetch/i.test(msg)) {
      return badRequest(msg);
    }
    return serverError(e);
  }
}