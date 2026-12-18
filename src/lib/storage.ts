import { putObjectLocal, removeObjectLocal } from "./storage/local";

export function storageDriver() {
  return process.env.STORAGE_DRIVER ?? "local";
}

/** Server-generated blobs (LR PDF, vouchers). User documents use Uploadcare when configured. */
export async function putObject(key: string, bytes: Buffer): Promise<{ url: string }> {
  const driver = storageDriver();

  if (driver === "s3") {
    throw new Error(
      "S3 storage driver requires @aws-sdk/client-s3 plus S3_BUCKET/AWS_REGION configuration."
    );
  }

  return putObjectLocal(key, bytes);
}

export async function removeObject(url: string): Promise<void> {
  return removeObjectLocal(url);
}