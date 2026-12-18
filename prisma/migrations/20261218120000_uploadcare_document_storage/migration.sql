-- Uploadcare document storage metadata (StoredFile + DocumentAttachment)

ALTER TABLE "StoredFile" ALTER COLUMN "storageProvider" SET DEFAULT 'local';

ALTER TABLE "StoredFile" ADD COLUMN IF NOT EXISTS "fileUuid" TEXT;
CREATE UNIQUE INDEX IF NOT EXISTS "StoredFile_fileUuid_key" ON "StoredFile"("fileUuid");

ALTER TABLE "StoredFile" ADD COLUMN IF NOT EXISTS "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP;
ALTER TABLE "StoredFile" ADD COLUMN IF NOT EXISTS "deletedAt" TIMESTAMP(3);

ALTER TABLE "DocumentAttachment" ADD COLUMN IF NOT EXISTS "uploadedById" TEXT;
ALTER TABLE "DocumentAttachment" ADD COLUMN IF NOT EXISTS "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP;
ALTER TABLE "DocumentAttachment" ADD COLUMN IF NOT EXISTS "deletedAt" TIMESTAMP(3);

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint WHERE conname = 'DocumentAttachment_uploadedById_fkey'
  ) THEN
    ALTER TABLE "DocumentAttachment"
      ADD CONSTRAINT "DocumentAttachment_uploadedById_fkey"
      FOREIGN KEY ("uploadedById") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;
  END IF;
END $$;

CREATE INDEX IF NOT EXISTS "DocumentAttachment_uploadedById_idx" ON "DocumentAttachment"("uploadedById");