import "server-only";

export function uploadcarePublicKey(): string | null {
  const key = process.env.NEXT_PUBLIC_UPLOADCARE_PUBLIC_KEY?.trim();
  return key || null;
}

export function uploadcareSecretKey(): string | null {
  const key = process.env.UPLOADCARE_SECRET_KEY?.trim();
  return key || null;
}

export function isUploadcareConfigured(): boolean {
  return Boolean(uploadcarePublicKey() && uploadcareSecretKey());
}

/** Signed upload token lifetime (default 15 minutes). */
export function uploadcareAuthLifetimeMs(): number {
  const raw = process.env.UPLOADCARE_AUTH_LIFETIME_MS;
  if (raw) {
    const n = Number(raw);
    if (Number.isFinite(n) && n > 0) return n;
  }
  return 15 * 60 * 1000;
}