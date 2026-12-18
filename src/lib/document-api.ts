import { z } from "zod";

export const registerDocumentBodySchema = z.object({
  entityType: z.string().min(1),
  entityId: z.string().min(1),
  documentType: z.string().min(1),
  fileUuid: z.string().uuid(),
  fileName: z.string().optional(),
  replaceExisting: z.boolean().optional(),
});

export const podUploadcareBodySchema = z.object({
  type: z.literal("POD").optional(),
  frontFileUuid: z.string().uuid(),
  backFileUuid: z.string().uuid(),
  frontFileName: z.string().optional(),
  backFileName: z.string().optional(),
  tripId: z.string().optional(),
});

export function normalizeEntityQuery(searchParams: URLSearchParams) {
  const entityType = (
    searchParams.get("entityType") ??
    searchParams.get("ownerType") ??
    ""
  ).toUpperCase();
  const entityId = searchParams.get("entityId") ?? searchParams.get("ownerId") ?? "";
  return { entityType, entityId };
}