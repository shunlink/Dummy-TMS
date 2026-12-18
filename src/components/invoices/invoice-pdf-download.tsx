"use client";

import { Button } from "@/components/ui/button";
import { Download } from "lucide-react";

export default function InvoicePdfDownload({
  downloadUrl,
  invoiceId,
  invoiceNumber,
}: {
  downloadUrl?: string | null;
  invoiceId: string;
  invoiceNumber: string;
}) {
  const href = downloadUrl ?? `/api/invoices/${invoiceId}/pdf`;
  return (
    <a href={href} target="_blank" rel="noopener noreferrer">
      <Button type="button" size="sm" variant="outline" className="gap-2">
        <Download className="h-4 w-4" /> Download PDF
      </Button>
    </a>
  );
}
