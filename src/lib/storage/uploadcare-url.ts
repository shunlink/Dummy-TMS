/** Public CDN URL for an Uploadcare file (browser-safe; not the REST API URL). */
export function uploadcarePublicCdnUrl(fileUuid: string, url?: string | null): string {
  const uuid = fileUuid.trim();
  if (!uuid) {
    throw new Error("fileUuid is required");
  }
  const candidate = url?.trim() ?? "";
  if (candidate.includes("ucarecdn.com")) {
    return candidate;
  }
  return `https://ucarecdn.com/${uuid}/`;
}

/** Prefer CDN over stored REST `url` when fetching file bytes server-side. */
export function resolveStoredFileFetchUrl(url: string, storageKey: string | null): string {
  const trimmed = url.trim();
  if (/api\.uploadcare\.com/i.test(trimmed) && storageKey?.trim()) {
    return uploadcarePublicCdnUrl(storageKey, trimmed);
  }
  return trimmed;
}