"use client";

import { useEffect, useState } from "react";
import { X } from "lucide-react";
import { Button } from "@/components/ui/button";

type Props = {
  open: boolean;
  invoiceNumber: string;
  busy: boolean;
  onClose: () => void;
  onConfirm: (reason: string) => void;
};

export default function InvoiceCancelDialog({
  open,
  invoiceNumber,
  busy,
  onClose,
  onConfirm,
}: Props) {
  const [reason, setReason] = useState("");

  useEffect(() => {
    if (open) setReason("");
  }, [open]);

  if (!open) return null;

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4">
      <div
        className="w-full max-w-md rounded-xl bg-white shadow-lg border"
        role="dialog"
        aria-labelledby="cancel-invoice-title"
      >
        <div className="flex items-start justify-between gap-3 border-b px-4 py-3">
          <div>
            <h2 id="cancel-invoice-title" className="text-base font-semibold text-slate-900">
              Cancel invoice
            </h2>
            <p className="text-sm text-slate-500 mt-0.5">{invoiceNumber}</p>
          </div>
          <button
            type="button"
            className="rounded-md p-1 text-slate-500 hover:bg-slate-100"
            onClick={onClose}
            disabled={busy}
            aria-label="Close"
          >
            <X className="h-4 w-4" />
          </button>
        </div>
        <div className="px-4 py-4 space-y-3">
          <p className="text-sm text-slate-700">
            The invoice stays on file as <span className="font-medium">cancelled</span> with your
            reason, stamp, and audit trail. Linked trips can be invoiced again and accrual is reversed
            when posted.
          </p>
          <ul className="text-sm text-slate-600 list-disc pl-5 space-y-1">
            <li>Allowed within 60 days of finalize, with no payments or linked financial notes.</li>
            <li>Finalized invoices cannot be permanently deleted—only cancelled.</li>
          </ul>
          <label className="block text-sm">
            <span className="text-slate-700 font-medium">Cancellation reason</span>
            <textarea
              className="mt-1 w-full min-h-[96px] border rounded-md px-3 py-2 text-sm"
              value={reason}
              onChange={(e) => setReason(e.target.value)}
              placeholder="Why is this invoice being cancelled?"
              disabled={busy}
            />
          </label>
        </div>
        <div className="flex justify-end gap-2 border-t px-4 py-3">
          <Button type="button" variant="outline" onClick={onClose} disabled={busy}>
            Keep invoice
          </Button>
          <Button
            type="button"
            variant="destructive"
            disabled={busy || !reason.trim()}
            onClick={() => onConfirm(reason.trim())}
          >
            {busy ? "Cancelling…" : "Cancel invoice"}
          </Button>
        </div>
      </div>
    </div>
  );
}