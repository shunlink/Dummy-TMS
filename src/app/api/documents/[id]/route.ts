import {
  requireAuth,
  ok,
  unauthorized,
  forbidden,
  notFound,
  serverError,
} from "@/lib/api";
import { deleteDocument, getDocumentAttachment } from "@/lib/services/document.service";
import { assertCanDeleteDocument } from "@/lib/services/document-access.service";

export async function DELETE(_req: Request, { params }: { params: { id: string } }) {
  const auth = await requireAuth();
  if (!auth) return unauthorized();
  try {
    const attachment = await getDocumentAttachment(params.id);
    if (!attachment) return notFound("Document not found");

    const access = await assertCanDeleteDocument(auth.user, attachment);
    if (!access.ok) {
      if (access.message === "Not found") return notFound(access.message);
      return forbidden(access.message);
    }

    const deleted = await deleteDocument(params.id);
    if (!deleted) return notFound("Document not found");
    return ok({ success: true });
  } catch (e) {
    return serverError(e);
  }
}