-- AlterTable
ALTER TABLE "ClientInvoice" ADD COLUMN "cancellationReason" TEXT;
ALTER TABLE "ClientInvoice" ADD COLUMN "cancelledAt" TIMESTAMP(3);
ALTER TABLE "ClientInvoice" ADD COLUMN "cancelledById" TEXT;

-- AddForeignKey
ALTER TABLE "ClientInvoice" ADD CONSTRAINT "ClientInvoice_cancelledById_fkey" FOREIGN KEY ("cancelledById") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;