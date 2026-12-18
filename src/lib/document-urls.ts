/** API routes for authenticated document preview/download. */
export function documentFileUrls(attachmentId: string) {
  const base = `/api/documents/${encodeURIComponent(attachmentId)}/file`;
  return {
    previewUrl: `${base}?disposition=inline`,
    downloadUrl: `${base}?disposition=attachment`,
  };
}