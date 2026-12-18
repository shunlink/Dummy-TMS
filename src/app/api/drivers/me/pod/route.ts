import {
  requireAuth,
  badRequest,
  forbidden,
  notFound,
  unauthorized,
  serverError,
} from "@/lib/api";
import { prisma } from "@/lib/prisma";
import {
  ensureTripDriverId,
  getDriverIdForAuthUser,
  getDriverMeTripDetail,
} from "@/lib/services/driver.service";
import {
  uploadTripPodFromMultipart,
  uploadTripPodFromUploadcare,
} from "@/lib/services/trip-pod-document-upload.service";
import { podUploadcareBodySchema } from "@/lib/document-api";
import { isUploadcareConfigured } from "@/lib/storage/config";

export const runtime = "nodejs";

function tripKeyFromRequest(req: Request, formData: FormData): string {
  const url = new URL(req.url);
  const fromQuery = url.searchParams.get("tripId") ?? url.searchParams.get("trip_id") ?? "";
  const fromForm = String(formData.get("tripId") ?? formData.get("trip_id") ?? "");
  return (fromQuery.trim() || fromForm.trim());
}

/**
 * Driver POD upload — trip id in multipart (`tripId` field).
 * Avoids dynamic `[tripId]` route params, which are unreliable on multipart POST in App Router.
 */
export async function POST(req: Request) {
  const auth = await requireAuth();
  if (!auth) return unauthorized();
  if (auth.user.role !== "DRIVER") {
    return forbidden("Sign in with your driver account to upload POD.");
  }

  const driverId = await getDriverIdForAuthUser(auth.user);
  if (!driverId) {
    return forbidden("Your account is not linked to a driver profile. Contact dispatch.");
  }

  try {
    const contentType = req.headers.get("content-type") ?? "";
    let tripKey = "";
    if (contentType.includes("application/json")) {
      if (!isUploadcareConfigured()) {
        return badRequest("Uploadcare is not configured — use multipart upload");
      }
      const parsed = podUploadcareBodySchema.safeParse(await req.json());
      if (!parsed.success) {
        return badRequest(parsed.error.issues[0]?.message ?? "Invalid request body");
      }
      tripKey = (parsed.data.tripId ?? "").trim() || tripKeyFromRequest(req, new FormData());
      if (!tripKey) return badRequest("tripId is required");

      const detail = await getDriverMeTripDetail(driverId, tripKey);
      if (!detail) {
        const row = await prisma.trip.findFirst({
          where: { OR: [{ id: tripKey }, { indentId: tripKey }] },
          select: { id: true, driverId: true },
        });
        if (row) {
          return forbidden(
            row.driverId && row.driverId !== driverId
              ? "This trip is assigned to another driver. Sign in with the driver account linked to this trip."
              : "This trip is not assigned to you"
          );
        }
        return notFound("Trip not found");
      }

      const trip = await prisma.trip.findFirst({
        where: { id: detail.tripId },
        select: { id: true, status: true, indentId: true },
      });
      if (!trip) return notFound("Trip not found");

      await ensureTripDriverId(trip.id, driverId);
      return uploadTripPodFromUploadcare(trip, auth.user, parsed.data);
    }

    const formData = await req.formData();
    tripKey = tripKeyFromRequest(req, formData);
    if (!tripKey) return badRequest("tripId is required");

    const detail = await getDriverMeTripDetail(driverId, tripKey);
    if (!detail) {
      const row = await prisma.trip.findFirst({
        where: { OR: [{ id: tripKey }, { indentId: tripKey }] },
        select: { id: true, driverId: true },
      });
      if (row) {
        return forbidden(
          row.driverId && row.driverId !== driverId
            ? "This trip is assigned to another driver. Sign in with the driver account linked to this trip."
            : "This trip is not assigned to you"
        );
      }
      return notFound("Trip not found");
    }

    const trip = await prisma.trip.findFirst({
      where: { id: detail.tripId },
      select: { id: true, status: true, indentId: true },
    });
    if (!trip) return notFound("Trip not found");

    await ensureTripDriverId(trip.id, driverId);
    return await uploadTripPodFromMultipart(trip, auth.user, formData);
  } catch (e) {
    return serverError(e);
  }
}
