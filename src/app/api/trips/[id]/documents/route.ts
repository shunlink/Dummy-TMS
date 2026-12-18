import { prisma } from "@/lib/prisma";
import {
  listDocuments,
  registerDocumentFromUploadcare,
  uploadDocument,
} from "@/lib/services/document.service";
import { getDriverIdForAuthUser, resolveDriverAccessibleTrip } from "@/lib/services/driver.service";
import {
  uploadTripPodFromMultipart,
  uploadTripPodFromUploadcare,
} from "@/lib/services/trip-pod-document-upload.service";
import { podUploadcareBodySchema } from "@/lib/document-api";
import { isUploadcareConfigured } from "@/lib/storage/config";
import { z } from "zod";
import {
  requireAuth,
  authorize,
  ok,
  created,
  badRequest,
  unauthorized,
  forbidden,
  notFound,
  serverError,
  isInternalRole,
} from "@/lib/api";

export const runtime = "nodejs";

const ALLOWED_TYPES = ["LR", "EWAY_BILL", "POD", "DELIVERY_CHALLAN", "GATE_PASS", "INVOICE", "OTHER"];
const MAX_SIZE = 10 * 1024 * 1024;

function tripIdFromDocumentsRequest(req: Request, params: { id?: string }) {
  const fromPath = new URL(req.url).pathname.match(/\/api\/trips\/([^/]+)\/documents\/?$/i)?.[1];
  const fromParams = params.id?.trim();
  const id = (fromPath ?? fromParams ?? "").trim();
  if (id === "documents" || id === "[id]") return fromPath?.trim() ?? "";
  return id;
}

async function loadTripForDriverDocuments(
  user: { id?: string; role?: string; driverId?: string | null; vendorId?: string | null },
  tripOrIndentId: string
) {
  const key = tripOrIndentId.trim();
  if (!key) return { error: notFound("Trip not found") };

  if (user.role === "DRIVER") {
    const driverId = await getDriverIdForAuthUser(user);
    if (!driverId) {
      return { error: forbidden("Your account is not linked to a driver profile. Contact dispatch.") };
    }
    const resolved = await resolveDriverAccessibleTrip(driverId, key);
    if (!resolved) {
      const exists = await prisma.trip.findFirst({
        where: { OR: [{ id: key }, { indentId: key }] },
        select: { id: true },
      });
      if (exists) return { error: forbidden("This trip is not assigned to you") };
      return { error: notFound("Trip not found") };
    }
    const trip = await prisma.trip.findFirst({
      where: { id: resolved.id },
      select: { id: true, vendorId: true, driverId: true, status: true, indentId: true },
    });
    if (!trip) return { error: notFound("Trip not found") };
    return { trip };
  }

  const trip = await prisma.trip.findFirst({
    where: { id: key },
    select: { id: true, vendorId: true, driverId: true, status: true, indentId: true },
  });
  if (!trip) return { error: notFound("Trip not found") };
  if (user.role === "VENDOR" && trip.vendorId !== user.vendorId) {
    return { error: forbidden() };
  }
  return { trip };
}

export async function GET(req: Request, { params }: { params: { id: string } }) {
  const auth = await requireAuth();
  if (!auth) return unauthorized();
  const user = auth.user;
  try {
    const loaded = await loadTripForDriverDocuments(user, tripIdFromDocumentsRequest(req, params));
    if ("error" in loaded && loaded.error) return loaded.error;
    const trip = loaded.trip!;
    if (isInternalRole(user.role)) {
      const denied = await authorize(auth, "trip.view");
      if (denied) return denied;
    }
    const documents = await listDocuments("TRIP", trip.id);
    return ok(documents);
  } catch (e) {
    return serverError(e);
  }
}

const tripUploadJsonSchema = z.object({
  type: z.string().min(1),
  fileUuid: z.string().uuid(),
  fileName: z.string().optional(),
});

export async function POST(req: Request, { params }: { params: { id: string } }) {
  const auth = await requireAuth();
  if (!auth) return unauthorized();
  const user = auth.user;
  try {
    const tripKey = tripIdFromDocumentsRequest(req, params);
    const contentType = req.headers.get("content-type") ?? "";

    if (contentType.includes("application/json")) {
      if (!isUploadcareConfigured()) {
        return badRequest("Uploadcare is not configured — use multipart upload");
      }
      const raw = await req.json();
      const tripIdFromBody =
        raw && typeof raw === "object" && "tripId" in raw
          ? String((raw as { tripId?: string }).tripId ?? "").trim()
          : "";
      const loaded = await loadTripForDriverDocuments(user, tripIdFromBody || tripKey);
      if ("error" in loaded && loaded.error) return loaded.error;
      const trip = loaded.trip!;

      const podParsed = podUploadcareBodySchema.safeParse(raw);
      if (podParsed.success) {
        return uploadTripPodFromUploadcare(trip, user, podParsed.data);
      }

      const single = tripUploadJsonSchema.safeParse(raw);
      if (!single.success) {
        return badRequest(single.error.issues[0]?.message ?? "Invalid request body");
      }
      const type = ALLOWED_TYPES.includes(single.data.type) ? single.data.type : "OTHER";
      if (type === "POD") {
        return badRequest("POD requires frontFileUuid and backFileUuid");
      }

      const doc = await registerDocumentFromUploadcare({
        ownerType: "trip",
        ownerId: trip.id,
        documentType: type,
        fileUuid: single.data.fileUuid,
        fileName: single.data.fileName,
        uploadedById: user.id,
      });
      return created(doc);
    }

    const formData = await req.formData();
    const tripIdFromForm = String(formData.get("tripId") ?? "").trim();
    const loaded = await loadTripForDriverDocuments(user, tripIdFromForm || tripKey);
    if ("error" in loaded && loaded.error) return loaded.error;
    const trip = loaded.trip!;
    const rawType = String(formData.get("type") || "OTHER");
    const type = ALLOWED_TYPES.includes(rawType) ? rawType : "OTHER";

    if (type === "POD") {
      return uploadTripPodFromMultipart(trip, user, formData);
    }

    const file = formData.get("file");
    if (!(file instanceof File)) return badRequest("No file uploaded");
    if (file.size === 0) return badRequest("File is empty");
    if (file.size > MAX_SIZE) return badRequest("File too large (max 10 MB)");

    const doc = await uploadDocument({
      ownerType: "trip",
      ownerId: trip.id,
      documentType: type,
      fileName: file.name,
      mimeType: file.type,
      sizeBytes: file.size,
      buffer: Buffer.from(await file.arrayBuffer()),
      uploadedById: user.id,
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
