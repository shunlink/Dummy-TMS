"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Loader2 } from "lucide-react";
import { readJsonBody, reportApiFailure } from "@/lib/api-client";
import { useToast } from "@/components/toast";

export default function InvoiceEinvoiceFields({
  invoiceId,
  initialAckNo,
  generatedAt,
  readOnly = false,
}: {
  invoiceId: string;
  initialAckNo: string | null;
  generatedAt: Date | string | null;
  readOnly?: boolean;
}) {
  const toast = useToast();
  const router = useRouter();
  const [ackNo, setAckNo] = useState(initialAckNo ?? "");
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");

  async function save() {
    setError("");
    setSaving(true);
    try {
      const res = await fetch(`/api/invoices/${invoiceId}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          eInvoice: {
            eInvoiceAckNo: ackNo.trim() || null,
          },
        }),
      });
      const data = await readJsonBody(res);
      if (!res.ok) {
        reportApiFailure(res, data, { toast, setError, fallback: "Could not save acknowledgement number" });
        return;
      }
      toast.push({ variant: "success", title: "Acknowledgement number saved" });
      router.refresh();
    } finally {
      setSaving(false);
    }
  }

  return (
    <Card className="print:hidden">
      <CardHeader>
        <CardTitle className="text-base">E-invoice acknowledgement</CardTitle>
        <p className="text-sm text-slate-500 font-normal">
          Ack Number from NIC e-invoice generation. Shown on the printed tax invoice. Leave blank until
          e-invoice is generated.
        </p>
      </CardHeader>
      <CardContent className="space-y-4">
        <div className="max-w-md">
          <label className="block text-sm font-medium text-slate-700 mb-1">Ack Number</label>
          <input
            className="w-full border rounded-md px-3 py-2 text-sm font-mono"
            value={ackNo}
            onChange={(e) => setAckNo(e.target.value)}
            placeholder="Acknowledgement number"
            disabled={readOnly}
          />
        </div>
        {generatedAt && (
          <p className="text-xs text-slate-500">
            Last recorded: {new Date(generatedAt).toLocaleString()}
          </p>
        )}
        {!readOnly && (
          <Button type="button" variant="outline" disabled={saving} onClick={save}>
            {saving ? <Loader2 className="h-4 w-4 animate-spin" /> : "Save acknowledgement"}
          </Button>
        )}
        {error && <p className="text-sm text-red-600">{error}</p>}
      </CardContent>
    </Card>
  );
}