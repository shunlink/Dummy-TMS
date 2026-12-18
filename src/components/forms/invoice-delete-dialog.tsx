"use client";

import { X } from "lucide-react";
import { Button } from "@/components/ui/button";

export type InvoiceDeleteDialogVariant = "draft" | "cancelled";

type Props = {
  open: boolean;
  variant: InvoiceDeleteDialogVariant;
  invoiceNumber: string;
  busy: boolean;
  onClose: () => void;
  onConfirm: () => void;
};

const COPY: Record<
  InvoiceDeleteDialogVariant,
  { title: string; lead: string; bullets: string[]; keepLabel: string; confirmLabel: string }
> = {
  draft: {
    title: "Delete draft invoice?",
    lead: "This permanently removes the draft. It is not sent to the client and is not in receivables.",
    bullets: [
      "Trips on this invoice can be selected for a new invoice.",
      "This action cannot be undone.",
    ],
    keepLabel: "Keep draft",
    confirmLabel: "Delete draft",
  },
  cancelled: {
    title: "Remove cancelled invoice record?",
    lead: "This removes the cancelled invoice from your list. Cancellation history in the audit log is retained.",
    bullets: [
      "Linked trips stay billable if they were reopened when the invoice was cancelled.",
      "Remove only if you no longer need this record in the invoice list.",
    ],
    keepLabel: "Keep record",
    confirmLabel: "Remove record",
  },
};

export default function InvoiceDeleteDialog({
  open,
  variant,
  invoiceNumber,
  busy,
  onClose,
  onConfirm,
}: Props) {
  if (!open) return null;

  const copy = COPY[variant];

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4">
      <div
        className="w-full max-w-md rounded-xl bg-white shadow-lg border"
        role="dialog"
        aria-labelledby="delete-invoice-title"
      >
        <div className="flex items-start justify-between gap-3 border-b px-4 py-3">
          <div>
            <h2 id="delete-invoice-title" className="text-base font-semibold text-slate-900">
              {copy.title}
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
          <p className="text-sm text-slate-700">{copy.lead}</p>
          <ul className="text-sm text-slate-600 list-disc pl-5 space-y-1">
            {copy.bullets.map((line) => (
              <li key={line}>{line}</li>
            ))}
          </ul>
          <p className="text-sm text-amber-800 bg-amber-50 border border-amber-100 rounded-md px-3 py-2">
            Blocked if payments, linked financial notes, or an in-progress client checkout exist on
            this invoice.
          </p>
        </div>
        <div className="flex justify-end gap-2 border-t px-4 py-3">
          <Button type="button" variant="outline" onClick={onClose} disabled={busy}>
            {copy.keepLabel}
          </Button>
          <Button type="button" variant="destructive" disabled={busy} onClick={onConfirm}>
            {busy ? "Deleting…" : copy.confirmLabel}
          </Button>
        </div>
      </div>
    </div>
  );
}