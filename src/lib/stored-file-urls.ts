import "server-only";

import { prisma } from "./prisma";
import { documentFileUrls } from "./document-urls";

export async function storedFileAccessUrls(fileId: string | null | undefined) {
  const id = fileId?.trim();
  if (!id) {
    return { previewUrl: null as string | null, downloadUrl: null as string | null };
  }

  const attachment = await prisma.documentAttachment.findFirst({
    where: { fileId: id, deletedAt: null },
    select: { id: true },
    orderBy: { createdAt: "desc" },
  });
  if (attachment) {
    return documentFileUrls(attachment.id);
  }

  const base = `/api/stored-files/${encodeURIComponent(id)}/file`;
  return {
    previewUrl: `${base}?disposition=inline`,
    downloadUrl: `${base}?disposition=attachment`,
  };
}

export async function enrichPodViewUrls<T extends Record<string, unknown>>(pods: T[]) {
  return Promise.all(
    pods.map(async (p) => {
      const fileId = typeof p.fileId === "string" ? p.fileId : null;
      const backFileId = typeof p.backFileId === "string" ? p.backFileId : null;
      const front = await storedFileAccessUrls(fileId);
      const back = await storedFileAccessUrls(backFileId);
      const prevRaw = p.previousPod;
      let previousPod = prevRaw;
      if (prevRaw && typeof prevRaw === "object") {
        const prev = prevRaw as {
          fileId?: string;
          backFileId?: string | null;
          url: string | null;
          backUrl: string | null;
        };
        if (prev.fileId) {
          const prevFront = await storedFileAccessUrls(prev.fileId);
          const prevBack = await storedFileAccessUrls(prev.backFileId ?? null);
          previousPod = {
            ...prev,
            url: prevFront.previewUrl,
            backUrl: prevBack.previewUrl,
          };
        }
      }
      return {
        ...p,
        url: front.previewUrl,
        backUrl: back.previewUrl,
        previousPod,
      };
    })
  );
}