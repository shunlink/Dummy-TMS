import { requireAuth, ok, unauthorized, serverError } from "@/lib/api";
import { getDocumentStorageAdapter } from "@/lib/storage/uploadcare";
import { isUploadcareConfigured } from "@/lib/storage/config";

export const runtime = "nodejs";

/** Mint short-lived secure upload credentials for Uploadcare widget (logged-in users only). */
export async function POST() {
  const auth = await requireAuth();
  if (!auth) return unauthorized();

  if (!isUploadcareConfigured()) {
    return Response.json(
      { error: "Uploadcare is not configured on this server" },
      { status: 503 }
    );
  }

  try {
    const adapter = getDocumentStorageAdapter();
    if (!adapter) {
      return Response.json({ error: "Uploadcare adapter unavailable" }, { status: 503 });
    }
    const token = adapter.mintUploadAuth();
    return ok(token);
  } catch (e) {
    return serverError(e);
  }
}