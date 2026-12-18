"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import Link from "next/link";
import { Button } from "@/components/ui/button";
import { Pencil, Printer, Send, Receipt, Trash2, Ban } from "lucide-react";

import { readJsonBody, reportApiFailure } from "@/lib/api-client";
import { useToast } from "@/components/toast";
import InvoiceCancelDialog from "@/components/forms/invoice-cancel-dialog";
import InvoiceDeleteDialog, {
  type InvoiceDeleteDialogVariant,
} from "@/components/forms/invoice-delete-dialog";

export default function InvoiceActions({
  invoiceId,
  invoiceNumber,
  status,
  totalAmount,
  paidAmount,
  clientId,
  finalizedAt,
  canDeleteInvoice,
  canCancelInvoice,
}: {
  invoiceId: string;
  invoiceNumber: string;
  status: string;
  totalAmount: number;
  paidAmount: number;
  clientId: string;
  finalizedAt?: Date | string | null;
  canDeleteInvoice: boolean;
  canCancelInvoice: boolean;
}) {
  const toast = useToast();
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [cancelOpen, setCancelOpen] = useState(false);
  const [deleteOpen, setDeleteOpen] = useState(false);
  const outstanding = Math.max(0, totalAmount - paidAmount);

  const isFinalized = status !== "DRAFT" && status !== "CANCELLED" && Boolean(finalizedAt);
  const canDeleteDraft = canDeleteInvoice && status === "DRAFT";
  const canDeleteCancelled = canDeleteInvoice && status === "CANCELLED";
  const deleteVariant: InvoiceDeleteDialogVariant =
    status === "CANCELLED" ? "cancelled" : "draft";

  async function finalize() {
    setBusy(true);
    setError("");
    const res = await fetch(`/api/invoices/${invoiceId}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ action: "finalize" }),
    });
    setBusy(false);
    const data = await readJsonBody(res);
    if (!res.ok) {
      reportApiFailure(res, data, { toast, setError, fallback: "Failed to finalize invoice" });
      return;
    }
    router.refresh();
  }

  async function confirmDelete() {
    setBusy(true);
    setError("");
    const res = await fetch(`/api/invoices/${invoiceId}`, { method: "DELETE" });
    const data = await readJsonBody(res);
    setBusy(false);
    if (!res.ok) {
      reportApiFailure(res, data, { toast, setError, fallback: "Failed to delete invoice" });
      return;
    }
    setDeleteOpen(false);
    toast.push({ variant: "success", title: "Invoice deleted" });
    router.push("/invoices");
    router.refresh();
  }

  async function confirmCancel(reason: string) {
    setBusy(true);
    setError("");
    const res = await fetch(`/api/invoices/${invoiceId}/cancel`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ reason }),
    });
    const data = await readJsonBody(res);
    setBusy(false);
    if (!res.ok) {
      reportApiFailure(res, data, { toast, setError, fallback: "Failed to cancel invoice" });
      return;
    }
    setCancelOpen(false);
    toast.push({ variant: "success", title: "Invoice cancelled" });
    router.refresh();
  }

  return (
    <div className="flex flex-wrap items-center gap-3 print:hidden">
      <Button variant="outline" onClick={() => window.print()}>
        <Printer className="h-4 w-4 mr-2" /> Print / Save PDF
      </Button>
      {status === "DRAFT" && canCancelInvoice && (
        <>
          <Link href={`/invoices/${invoiceId}/edit`}>
            <Button variant="outline">
              <Pencil className="h-4 w-4 mr-2" /> Edit draft
            </Button>
          </Link>
          <Button onClick={finalize} disabled={busy}>
            <Send className="h-4 w-4 mr-2" />
            {busy ? "Finalizing..." : "Finalize & Send to Client"}
          </Button>
        </>
      )}
      {status !== "DRAFT" &&
        status !== "CANCELLED" &&
        status !== "PAID" &&
        outstanding > 0 &&
        canCancelInvoice && (
          <Link
            href={`/client-payments?invoiceId=${invoiceId}&clientId=${clientId}&amount=${outstanding}`}
          >
            <Button>
              <Receipt className="h-4 w-4 mr-2" /> Record Payment
            </Button>
          </Link>
        )}
      {status === "PAID" && (
        <span className="text-sm text-green-600 font-medium">Paid</span>
      )}
      {isFinalized && canCancelInvoice && (
        <Button
          type="button"
          variant="outline"
          className="text-red-700 border-red-200 hover:bg-red-50"
          onClick={() => setCancelOpen(true)}
          disabled={busy}
        >
          <Ban className="h-4 w-4 mr-2" />
          Cancel invoice
        </Button>
      )}
      {canDeleteDraft && (
        <Button
          type="button"
          variant="outline"
          className="text-red-700 border-red-200 hover:bg-red-50"
          onClick={() => setDeleteOpen(true)}
          disabled={busy}
        >
          <Trash2 className="h-4 w-4 mr-2" />
          Delete draft
        </Button>
      )}
      {canDeleteCancelled && (
        <Button
          type="button"
          variant="outline"
          className="text-red-700 border-red-200 hover:bg-red-50"
          onClick={() => setDeleteOpen(true)}
          disabled={busy}
        >
          <Trash2 className="h-4 w-4 mr-2" />
          Delete cancelled record
        </Button>
      )}
      {error && <p className="text-sm text-red-600">{error}</p>}

      <InvoiceCancelDialog
        open={cancelOpen}
        invoiceNumber={invoiceNumber}
        busy={busy}
        onClose={() => !busy && setCancelOpen(false)}
        onConfirm={confirmCancel}
      />

      <InvoiceDeleteDialog
        open={deleteOpen}
        variant={deleteVariant}
        invoiceNumber={invoiceNumber}
        busy={busy}
        onClose={() => !busy && setDeleteOpen(false)}
        onConfirm={confirmDelete}
      />
    </div>
  );
}