import {
  requireAuth,
  authorize,
  ok,
  created,
  badRequest,
  unauthorized,
  notFound,
  serverError,
  forbidden,
  isInternalRole,
} from "@/lib/api";
import {
  listDocuments,
  uploadDocument,
  registerDocumentFromUploadcare,
  ownerExists,
  ALLOWED_DOCUMENT_TYPES,
  type DocumentEntityType,
} from "@/lib/services/document.service";
import { assertDocumentEntityAccess } from "@/lib/services/document-access.service";
import { validateUploadedFile } from "@/lib/document-validation";
import { normalizeEntityQuery, registerDocumentBodySchema } from "@/lib/document-api";
import { isUploadcareConfigured } from "@/lib/storage/config";

export const runtime = "nodejs";

const ENTITY_TYPES: DocumentEntityType[] = [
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
];

export async function GET(req: Request) {
  const auth = await requireAuth();
  if (!auth) return unauthorized();

  try {
    const url = new URL(req.url);
    const { entityType, entityId } = normalizeEntityQuery(url.searchParams);
    if (!entityType || !entityId) {
      return badRequest("entityType and entityId are required");
    }
    if (!ENTITY_TYPES.includes(entityType as DocumentEntityType)) {
      return badRequest("Invalid entityType");
    }

    const access = await assertDocumentEntityAccess(
      auth.user,
      entityType as DocumentEntityType,
      entityId,
      "read"
    );
    if (!access.ok) {
      if (access.message === "Not found") return notFound(access.message);
      return forbidden(access.message);
    }

    const documents = await listDocuments(entityType as DocumentEntityType, entityId);
    return ok(documents);
  } catch (e) {
    return serverError(e);
  }
}

export async function POST(req: Request) {
  const auth = await requireAuth();
  if (!auth) return unauthorized();

  const contentType = req.headers.get("content-type") ?? "";

  try {
    if (contentType.includes("application/json")) {
      const raw = await req.json();
      const parsed = registerDocumentBodySchema.safeParse(raw);
      if (!parsed.success) {
        return badRequest(parsed.error.issues[0]?.message ?? "Invalid request body");
      }

      const entityType = parsed.data.entityType.toUpperCase() as DocumentEntityType;
      if (!ENTITY_TYPES.includes(entityType)) return badRequest("Invalid entityType");

      const access = await assertDocumentEntityAccess(
        auth.user,
        entityType,
        parsed.data.entityId,
        "write"
      );
      if (!access.ok) {
        if (access.message === "Not found") return notFound(access.message);
        return forbidden(access.message);
      }

      if (!isUploadcareConfigured()) {
        return badRequest("Uploadcare is not configured — use multipart upload");
      }

      const docType = ALLOWED_DOCUMENT_TYPES.includes(parsed.data.documentType)
        ? parsed.data.documentType
        : "OTHER";

      const doc = await registerDocumentFromUploadcare({
        ownerType: entityType.toLowerCase(),
        ownerId: parsed.data.entityId,
        documentType: docType,
        fileUuid: parsed.data.fileUuid,
        fileName: parsed.data.fileName,
        uploadedById: auth.user.id,
        replaceExisting: parsed.data.replaceExisting,
      });
      return created(doc);
    }

    if (!isInternalRole(auth.user.role)) return forbidden();

    const formData = await req.formData();
    const ownerType = String(formData.get("ownerType") || "");
    const ownerId = String(formData.get("ownerId") || "");
    const rawType = String(formData.get("type") || "OTHER");
    const file = formData.get("file");

    if (!ownerType || !ownerId) return badRequest("ownerType and ownerId are required");
    if (ownerType.toLowerCase() === "indent") {
      const denied = await authorize(auth, "indent.edit");
      if (denied) return denied;
    }
    if (!(await ownerExists(ownerType, ownerId))) return notFound("Owner not found");
    if (!(file instanceof File)) return badRequest("No file uploaded");
    const fileCheck = validateUploadedFile({ name: file.name, size: file.size, type: file.type });
    if (!fileCheck.ok) {
      return badRequest(fileCheck.message, { code: "FILE_INVALID" });
    }

    const bytes = Buffer.from(await file.arrayBuffer());
    const doc = await uploadDocument({
      ownerType,
      ownerId,
      documentType: ALLOWED_DOCUMENT_TYPES.includes(rawType) ? rawType : "OTHER",
      fileName: file.name,
      mimeType: file.type,
      sizeBytes: file.size,
      buffer: bytes,
      uploadedById: auth.user.id,
    });
    return created(doc);
  } catch (e) {
    const msg = e instanceof Error ? e.message : "Upload failed";
    if (/already on record|already registered|not configured|not supported|exceeds/i.test(msg)) {
      return badRequest(msg);
    }
    return serverError(e);
  }
}