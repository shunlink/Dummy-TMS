/**
 * Fetch onboarding documents from Bidding.
 *
 * Supported:
 * - Absolute `downloadUrl` (public or same-origin internal path)
 * - Relative paths resolved with `BIDDING_SERVICE_URL`
 * - `documentId` → `{BIDDING_SERVICE_URL}/api/internal/integration/documents/{id}` (server ingest; no actor headers)
 * - TMS admin UI preview may still use `/api/internal/tms-admin/documents/{id}/preview` via explicit `downloadUrl`
 *
 * Internal Bidding URLs are fetched with `Authorization: Bearer BIDDING_TMS_ADMIN_SECRET`.
 * Raw `storageKey`-only payloads are not supported in Phase 2 (Bidding must send URL or documentId).
 */

export type BiddingDocumentRef = {
  downloadUrl?: string | null;
  documentId?: string | null;
};

export function getBiddingServiceBaseUrl(): string | null {
  const raw = process.env.BIDDING_SERVICE_URL?.trim();
  if (!raw) return null;
  return raw.replace(/\/$/, "");
}

/** Origin + `/bidding` mount when the app is proxied (e.g. :3001/bidding). */
export function resolveBiddingApiRoot(): string | null {
  const fromPublic = process.env.NEXT_PUBLIC_BIDDING_SERVICE_URL?.trim();
  if (fromPublic) {
    return fromPublic.replace(/\/$/, "");
  }
  const base = getBiddingServiceBaseUrl();
  if (!base) return null;
  const trimmed = base.replace(/\/$/, "");
  if (/\/bidding$/i.test(trimmed)) return trimmed;
  return `${trimmed}/bidding`;
}

export function resolveBiddingDocumentUrl(doc: BiddingDocumentRef): string | null {
  if (doc.downloadUrl?.trim()) {
    const url = doc.downloadUrl.trim();
    if (url.startsWith("http://") || url.startsWith("https://")) return url;
    const root = resolveBiddingApiRoot();
    if (!root) return null;
    const path = url.startsWith("/") ? url : `/${url}`;
    if (path.startsWith("/bidding/")) {
      const origin = root.replace(/\/bidding$/i, "");
      return `${origin}${path}`;
    }
    return `${root}${path}`;
  }
  if (doc.documentId?.trim()) {
    const root = resolveBiddingApiRoot();
    if (!root) return null;
    return `${root}/api/internal/integration/documents/${encodeURIComponent(doc.documentId.trim())}`;
  }
  return null;
}

export function biddingIntegrationDocumentUrl(url: string): boolean {
  return url.includes("/api/internal/integration/");
}

export function biddingDocumentNeedsAdminAuth(url: string): boolean {
  if (biddingIntegrationDocumentUrl(url)) return false;
  if (url.includes("/api/internal/tms-admin/")) return true;
  const base = getBiddingServiceBaseUrl();
  if (!base) return false;
  try {
    const resolved = new URL(url);
    const baseUrl = new URL(base);
    return resolved.origin === baseUrl.origin && resolved.pathname.includes("/api/internal/");
  } catch {
    return false;
  }
}

export async function fetchBiddingDocument(url: string): Promise<Response> {
  const headers: Record<string, string> = {};
  if (biddingIntegrationDocumentUrl(url)) {
    const secret = process.env.BIDDING_TMS_INTEGRATION_SECRET?.trim();
    if (!secret) {
      throw new Error(
        "BIDDING_TMS_INTEGRATION_SECRET is required to fetch Bidding integration document URLs"
      );
    }
    headers.Authorization = `Bearer ${secret}`;
  } else if (biddingDocumentNeedsAdminAuth(url)) {
    const secret = process.env.BIDDING_TMS_ADMIN_SECRET?.trim();
    if (!secret) {
      throw new Error(
        "BIDDING_TMS_ADMIN_SECRET is required to fetch Bidding internal document URLs"
      );
    }
    headers.Authorization = `Bearer ${secret}`;
  }
  return fetch(url, { headers, signal: AbortSignal.timeout(30_000) });
}
