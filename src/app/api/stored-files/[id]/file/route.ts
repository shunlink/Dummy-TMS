import { readStoredFileBytes } from "@/lib/services/server-document-storage.service";
import { assertCanReadStoredFile } from "@/lib/services/stored-file-access.service";
import { prisma } from "@/lib/prisma";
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
  const trimmed = name.trim() || "file";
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
    const file = await prisma.storedFile.findFirst({
      where: { id: params.id, deletedAt: null },
    });
    if (!file) return notFound("File not found");

    const access = await assertCanReadStoredFile(auth.user, file.id);
    if (!access.ok) {
      if (access.message === "Not found") return notFound(access.message);
      return forbidden(access.message);
    }

    const url = new URL(req.url);
    const dispositionParam = url.searchParams.get("disposition");
    const disposition = dispositionParam === "attachment" ? "attachment" : "inline";

    const fileName = file.fileName ?? "file";
    const mimeType = file.mimeType ?? "application/octet-stream";

    const bytes = await readStoredFileBytes(file.url, file.storageKey, {
      storageProvider: file.storageProvider,
      fileUuid: file.fileUuid,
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