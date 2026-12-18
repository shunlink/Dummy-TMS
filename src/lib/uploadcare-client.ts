/** Client-safe Uploadcare availability (public key only). */
export function isUploadcareClientEnabled(): boolean {
  const key = process.env.NEXT_PUBLIC_UPLOADCARE_PUBLIC_KEY?.trim();
  return Boolean(key);
}

export function uploadcarePublicKeyClient(): string | null {
  const key = process.env.NEXT_PUBLIC_UPLOADCARE_PUBLIC_KEY?.trim();
  return key || null;
}