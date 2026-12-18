"use client";

import { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { formatINR } from "@/lib/utils";
import StatusBadge from "@/components/status-badge";

import { readJsonBody, reportApiFailure } from "@/lib/api-client";
import { DEFAULT_INVOICE_PAYMENT_TERMS_DAYS } from "@/lib/invoice-dates";
import {
  computeInvoiceAmounts,
  formatGstPercentForInput,
  lineGstAmount,
  parseGstPercentInput,
} from "@/lib/invoice-gst-rate";
import { useToast } from "@/components/toast";

type LineDefaults = {
  id?: string;
  tripId: string;
  lineKind?: "FREIGHT" | "LOADING" | "UNLOADING";
  amount: number;
  gstRate: number;
  gstAmount: number;
  description: string | null;
  lrNumber: string | null;
  routeFrom: string | null;
  routeTo: string | null;
  cargoSummary: string | null;
  vehicleReg: string | null;
  indentNumber: string | null;
};

type BillingDefaults = {
  billingName: string | null;
  billingGstin: string | null;
  billingAddress: string | null;
  billingEmail: string | null;
  paymentTermsDays: number | null;
  issueDate?: string | null;
};

function defaultInvoiceDateInput(): string {
  return new Date().toISOString().slice(0, 10);
}

type BillableTrip = {
  id: string;
  indentId: string | null;
  lrNumber: string;
  clientId: string;
  client: string;
  route: string;
  clientRate: number;
  podVerifiedAt: string | Date | null;
  invoiceTask: {
    id: string;
    status: string;
    deadlineAt: string | Date;
    slaBreached: boolean;
  } | null;
  billing: BillingDefaults;
  line: LineDefaults;
  lines: LineDefaults[];
};

function tripBillableTotal(trip: BillableTrip): number {
  if (trip.lines.length > 0) {
    return trip.lines.reduce((sum, line) => sum + line.amount, 0);
  }
  return trip.clientRate;
}

export default function InvoiceForm({
  trips,
  preselectIndentId,
  mode = "create",
  invoiceId,
  invoiceNumber,
  initialBilling,
  initialIsUnderRcm = false,
}: {
  trips: BillableTrip[];
  preselectIndentId?: string | null;
  mode?: "create" | "edit";
  invoiceId?: string;
  invoiceNumber?: string;
  initialBilling?: BillingDefaults | null;
  initialIsUnderRcm?: boolean;
}) {
  const toast = useToast();
  const router = useRouter();
  const isEdit = mode === "edit" && Boolean(invoiceId);
  const [selected, setSelected] = useState<string[]>(() =>
    isEdit ? trips.map((t) => t.id) : []
  );
  const [preselectDone, setPreselectDone] = useState(false);
  const [billing, setBilling] = useState<BillingDefaults | null>(() => {
    const base = initialBilling ?? (isEdit ? trips[0]?.billing ?? null : null);
    if (!base) return null;
    return {
      ...base,
      issueDate: base.issueDate ?? defaultInvoiceDateInput(),
    };
  });
  const [lineEdits, setLineEdits] = useState<Record<string, Partial<LineDefaults>>>({});
  /** Raw GST % text while the field is focused — avoids 1 → 100% on backspace. */
  const [gstPercentDraft, setGstPercentDraft] = useState<Record<string, string>>({});
  const [isUnderRcm, setIsUnderRcm] = useState(initialIsUnderRcm);
  const [error, setError] = useState("");
  const [saving, setSaving] = useState(false);

  function commitGstPercentDraft(lineKey: string) {
    const draft = gstPercentDraft[lineKey];
    if (draft === undefined) return;
    const committed =
      typeof lineEdits[lineKey]?.gstRate === "number"
        ? lineEdits[lineKey]!.gstRate!
        : baseGstForLineKey(lineKey);
    const decimal = parseGstPercentInput(draft, committed);
    setLineEdits((prev) => ({
      ...prev,
      [lineKey]: { ...prev[lineKey], gstRate: decimal },
    }));
    setGstPercentDraft((prev) => {
      const next = { ...prev };
      delete next[lineKey];
      return next;
    });
  }

  function baseGstForLineKey(lineKey: string): number {
    const [tripId, kind] = lineKey.split(":");
    const trip = trips.find((t) => t.id === tripId);
    if (!trip) return 0.18;
    const match = trip.lines?.find((l) => (l.lineKind ?? "FREIGHT") === kind);
    return match?.gstRate ?? trip.line.gstRate;
  }

  function mergeGstPercentDrafts(
    edits: Record<string, Partial<LineDefaults>>,
    drafts: Record<string, string>
  ): Record<string, Partial<LineDefaults>> {
    if (Object.keys(drafts).length === 0) return edits;
    const next = { ...edits };
    for (const [lineKey, draft] of Object.entries(drafts)) {
      const committed =
        typeof next[lineKey]?.gstRate === "number"
          ? next[lineKey]!.gstRate!
          : baseGstForLineKey(lineKey);
      next[lineKey] = {
        ...next[lineKey],
        gstRate: parseGstPercentInput(draft, committed),
      };
    }
    return next;
  }

  const toggle = (trip: BillableTrip) => {
    if (isEdit) return;
    setSelected((s) => {
      const next = s.includes(trip.id) ? s.filter((x) => x !== trip.id) : [...s, trip.id];
      if (next.length > 0 && !s.includes(trip.id)) {
        setBilling(trip.billing);
      } else if (next.length === 0) {
        setBilling(null);
      }
      return next;
    });
  };

  const tripGroups = useMemo(() => {
    const map = new Map<string, BillableTrip[]>();
    for (const t of trips) {
      const key = t.line.indentNumber ?? "No indent";
      const list = map.get(key) ?? [];
      list.push(t);
      map.set(key, list);
    }
    return Array.from(map.entries()).sort(([a], [b]) => a.localeCompare(b));
  }, [trips]);

  useEffect(() => {
    if (isEdit || !preselectIndentId || preselectDone || trips.length === 0) return;
    const matches = trips.filter((t) => t.indentId === preselectIndentId);
    if (matches.length === 0) {
      setPreselectDone(true);
      return;
    }
    const clientId = matches[0].clientId;
    const ids = matches.filter((t) => t.clientId === clientId).map((t) => t.id);
    if (ids.length > 0) {
      setSelected(ids);
      setBilling(matches[0].billing);
    }
    setPreselectDone(true);
  }, [isEdit, preselectIndentId, preselectDone, trips]);

  function selectAllInGroup(groupTrips: BillableTrip[]) {
    if (isEdit) return;
    const clientId = groupTrips[0]?.clientId;
    if (!clientId) return;
    const ids = groupTrips.map((t) => t.id);
    const selectedFromOtherClients = trips.some(
      (t) => selected.includes(t.id) && t.clientId !== clientId
    );
    if (selectedFromOtherClients) return;

    const allInGroupSelected = ids.every((id) => selected.includes(id));
    if (allInGroupSelected) {
      setSelected((s) => {
        const next = s.filter((id) => !ids.includes(id));
        if (next.length === 0) setBilling(null);
        return next;
      });
    } else {
      setSelected((s) => Array.from(new Set([...s, ...ids])));
      setBilling((b) => b ?? groupTrips[0].billing);
    }
  }

  const selectedTrips = trips.filter((t) => selected.includes(t.id));
  const gstRate = selectedTrips[0]?.line.gstRate ?? 0.18;

  function buildResolvedLines(edits: Record<string, Partial<LineDefaults>>, drafts: Record<string, string>) {
    const draftSnapshot = drafts;
    const resolveRate = (lineKey: string, baseDecimal: number) => {
      const committed =
        typeof edits[lineKey]?.gstRate === "number" ? edits[lineKey]!.gstRate! : baseDecimal;
      const draft = draftSnapshot[lineKey];
      if (draft !== undefined) {
        return parseGstPercentInput(draft, committed);
      }
      return committed;
    };

    return selectedTrips.flatMap((t) => {
    const tripLines = t.lines?.length ? t.lines : [t.line];
    return tripLines.map((base) => {
      const key = `${t.id}:${base.lineKind ?? "FREIGHT"}`;
      const lineEdit = edits[key] ?? {};
      const amount = lineEdit.amount ?? base.amount;
      const lineGstRate = resolveRate(key, base.gstRate);
      return {
        id: base.id,
        tripId: t.id,
        lineKind: base.lineKind ?? "FREIGHT",
        amount,
        gstRate: lineGstRate,
        gstAmount: lineGstAmount(amount, lineGstRate, isUnderRcm),
        description: lineEdit.description ?? base.description,
        lrNumber: lineEdit.lrNumber ?? base.lrNumber,
        routeFrom: lineEdit.routeFrom ?? base.routeFrom,
        routeTo: lineEdit.routeTo ?? base.routeTo,
        cargoSummary: lineEdit.cargoSummary ?? base.cargoSummary,
        vehicleReg: lineEdit.vehicleReg ?? base.vehicleReg,
        indentNumber: lineEdit.indentNumber ?? base.indentNumber,
      };
    });
  });
  }

  const resolvedLines = buildResolvedLines(lineEdits, gstPercentDraft);

  const { subTotal, gstAmount: gst, totalAmount: total } = computeInvoiceAmounts(
    resolvedLines,
    isUnderRcm
  );
  const clientIds = new Set(selectedTrips.map((t) => t.clientId));
  const mixedClients = clientIds.size > 1;
  const sameClient = selectedTrips.length > 0 && !mixedClients;

  function updateLine(lineKey: string, field: keyof LineDefaults, value: string | number) {
    setLineEdits((prev) => ({
      ...prev,
      [lineKey]: { ...prev[lineKey], [field]: value },
    }));
  }

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setError("");
    const editsForSubmit = mergeGstPercentDrafts(lineEdits, gstPercentDraft);
    const linesForSubmit = buildResolvedLines(editsForSubmit, {});
    if (Object.keys(gstPercentDraft).length > 0) {
      setLineEdits(editsForSubmit);
      setGstPercentDraft({});
    }
    if (selected.length === 0) {
      setError("Select at least one trip");
      return;
    }
    if (mixedClients) {
      setError("All selected trips must belong to the same client");
      return;
    }
    setSaving(true);

    if (isEdit && invoiceId) {
      const missingIds = linesForSubmit.filter((l) => !l.id);
      if (missingIds.length > 0) {
        setSaving(false);
        setError("Invoice lines are missing identifiers; reopen the draft from the invoice page.");
        return;
      }
      const res = await fetch(`/api/invoices/${invoiceId}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          billing,
          isUnderRcm,
          lines: linesForSubmit.map((l) => ({
            id: l.id!,
            amount: l.amount,
            gstRate: l.gstRate,
            description: l.description ?? l.cargoSummary,
          })),
        }),
      });
      setSaving(false);
      const data = await readJsonBody(res);
      if (!res.ok) {
        reportApiFailure(res, data, { toast, setError, fallback: "Failed to update invoice" });
        return;
      }
      toast.push({
        title: "Invoice updated",
        description: "Draft preview regenerated with your changes.",
        variant: "success",
      });
      router.push(`/invoices/${invoiceId}`);
      router.refresh();
      return;
    }

    const res = await fetch("/api/invoices", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        clientId: selectedTrips[0].clientId,
        tripIds: selected,
        gstRate,
        isUnderRcm,
        issueDate: billing?.issueDate ?? defaultInvoiceDateInput(),
        billing,
        lines: linesForSubmit,
      }),
    });
    setSaving(false);
    const data = await readJsonBody(res);
    if (!res.ok) {
      reportApiFailure(res, data, { toast, setError, fallback: "Failed to create invoice" });
      return;
    }
    const payload = data as { id?: string; data?: { id?: string } } | null;
    const createdId = payload?.id ?? payload?.data?.id;
    router.push(createdId ? `/invoices/${createdId}` : "/invoices");
    router.refresh();
  }

  return (
    <form onSubmit={submit}>
      <Card className="mb-6">
        <CardHeader>
          <CardTitle>
            {isEdit
              ? `Trips on ${invoiceNumber ?? "draft invoice"}`
              : "Trips Ready to Invoice (POD verified, trip closed)"}
          </CardTitle>
          {isEdit && (
            <p className="text-sm font-normal text-slate-500">
              Trip selection is locked for this draft. Edit billing and line amounts, then update to
              regenerate the preview.
            </p>
          )}
        </CardHeader>
        <CardContent>
          {trips.length === 0 && (
            <p className="text-sm text-slate-400">
              {isEdit
                ? "This draft has no trip lines."
                : "No trips ready to invoice. Trips become billable after POD is verified."}
            </p>
          )}
          <div className="space-y-6">
            {tripGroups.map(([groupLabel, groupTrips]) => {
              const groupSubtotal = groupTrips.reduce((s, t) => s + tripBillableTotal(t), 0);
              const groupClientId = groupTrips[0]?.clientId;
              const selectionClientId = selectedTrips[0]?.clientId;
              const canSelectGroup =
                !isEdit &&
                (selected.length === 0 ||
                  (selectionClientId != null && groupClientId === selectionClientId));
              const allSelected = groupTrips.every((t) => selected.includes(t.id));

              return (
                <div key={groupLabel} className="space-y-2">
                  <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 pb-2">
                    <div>
                      <p className="text-sm font-semibold text-slate-800">{groupLabel}</p>
                      <p className="text-xs text-slate-500">
                        {groupTrips.length} trip{groupTrips.length === 1 ? "" : "s"} ·{" "}
                        {formatINR(groupSubtotal)}
                      </p>
                    </div>
                    {!isEdit && (
                      <button
                        type="button"
                        disabled={!canSelectGroup}
                        onClick={() => selectAllInGroup(groupTrips)}
                        className="text-xs font-medium text-blue-600 hover:underline disabled:text-slate-300 disabled:no-underline"
                      >
                        {allSelected ? "Clear indent selection" : "Select all for this indent"}
                      </button>
                    )}
                  </div>
                  <div className="space-y-3">
                    {groupTrips.map((t) => (
                      <label
                        key={t.id}
                        className={`flex items-center justify-between border rounded-md p-3 ${
                          isEdit ? "bg-slate-50 cursor-default" : "hover:bg-slate-50 cursor-pointer"
                        }`}
                      >
                        <div className="flex items-center gap-3">
                          <input
                            type="checkbox"
                            checked={selected.includes(t.id)}
                            onChange={() => toggle(t)}
                            disabled={isEdit}
                            className="rounded"
                          />
                          <div>
                            <p className="font-medium text-sm text-blue-600">{t.lrNumber}</p>
                            <p className="text-xs text-slate-500">
                              {t.line.indentNumber ? `${t.line.indentNumber} · ` : ""}
                              {t.route} · {t.client}
                            </p>
                            {t.invoiceTask && (
                              <div className="flex items-center gap-2 mt-1">
                                <StatusBadge
                                  status={t.invoiceTask.slaBreached ? "SLA_BREACHED" : "PENDING"}
                                />
                                <span className="text-xs text-slate-400">
                                  Due {new Date(t.invoiceTask.deadlineAt).toLocaleString()}
                                </span>
                              </div>
                            )}
                          </div>
                        </div>
                        <p className="font-medium text-sm">{formatINR(tripBillableTotal(t))}</p>
                      </label>
                    ))}
                  </div>
                </div>
              );
            })}
          </div>
        </CardContent>
      </Card>

      {sameClient && billing && (
        <Card className="mb-6">
          <CardHeader>
            <CardTitle>Client Billing (editable snapshot)</CardTitle>
          </CardHeader>
          <CardContent className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <label className="text-sm">
              <span className="text-slate-600">Billing name</span>
              <input
                className="mt-1 w-full border rounded-md px-3 py-2"
                value={billing.billingName ?? ""}
                onChange={(e) => setBilling({ ...billing, billingName: e.target.value })}
              />
            </label>
            <label className="text-sm">
              <span className="text-slate-600">GSTIN</span>
              <input
                className="mt-1 w-full border rounded-md px-3 py-2"
                value={billing.billingGstin ?? ""}
                onChange={(e) => setBilling({ ...billing, billingGstin: e.target.value })}
              />
            </label>
            <label className="text-sm sm:col-span-2">
              <span className="text-slate-600">Billing address</span>
              <input
                className="mt-1 w-full border rounded-md px-3 py-2"
                value={billing.billingAddress ?? ""}
                onChange={(e) => setBilling({ ...billing, billingAddress: e.target.value })}
              />
            </label>
            <label className="text-sm">
              <span className="text-slate-600">Accounts email</span>
              <input
                className="mt-1 w-full border rounded-md px-3 py-2"
                value={billing.billingEmail ?? ""}
                onChange={(e) => setBilling({ ...billing, billingEmail: e.target.value })}
              />
            </label>
            <label className="text-sm">
              <span className="text-slate-600">Invoice date</span>
              <input
                type="date"
                className="mt-1 w-full border rounded-md px-3 py-2"
                value={billing.issueDate ?? defaultInvoiceDateInput()}
                onChange={(e) => setBilling({ ...billing, issueDate: e.target.value })}
              />
            </label>
            <label className="text-sm">
              <span className="text-slate-600">Payment terms (days)</span>
              <input
                type="number"
                className="mt-1 w-full border rounded-md px-3 py-2"
                value={billing.paymentTermsDays ?? DEFAULT_INVOICE_PAYMENT_TERMS_DAYS}
                onChange={(e) =>
                  setBilling({ ...billing, paymentTermsDays: Number(e.target.value) })
                }
              />
            </label>
          </CardContent>
        </Card>
      )}

      {selectedTrips.length > 0 && (
        <Card className="mb-6">
          <CardHeader>
            <CardTitle>Line Items (editable snapshot)</CardTitle>
          </CardHeader>
          <CardContent className="space-y-4">
            {selectedTrips.flatMap((t) => {
              const tripLines = t.lines?.length ? t.lines : [t.line];
              return tripLines.map((base) => {
                const lineKey = `${t.id}:${base.lineKind ?? "FREIGHT"}`;
                const line = { ...base, ...lineEdits[lineKey] };
                const kindLabel =
                  base.lineKind === "LOADING"
                    ? "Loading"
                    : base.lineKind === "UNLOADING"
                      ? "Unloading"
                      : "Freight";
                return (
                  <div key={lineKey} className="border rounded-md p-4 space-y-3">
                    <p className="font-medium text-sm">
                      {t.lrNumber} — {kindLabel}
                    </p>
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                      <label className="text-sm">
                        <span className="text-slate-600">Origin</span>
                        <input
                          className="mt-1 w-full border rounded-md px-3 py-2"
                          value={line.routeFrom ?? ""}
                          onChange={(e) => updateLine(lineKey, "routeFrom", e.target.value)}
                          disabled={isEdit}
                        />
                      </label>
                      <label className="text-sm">
                        <span className="text-slate-600">Destination</span>
                        <input
                          className="mt-1 w-full border rounded-md px-3 py-2"
                          value={line.routeTo ?? ""}
                          onChange={(e) => updateLine(lineKey, "routeTo", e.target.value)}
                          disabled={isEdit}
                        />
                      </label>
                      <label className="text-sm">
                        <span className="text-slate-600">Vehicle</span>
                        <input
                          className="mt-1 w-full border rounded-md px-3 py-2"
                          value={line.vehicleReg ?? ""}
                          onChange={(e) => updateLine(lineKey, "vehicleReg", e.target.value)}
                          disabled={isEdit}
                        />
                      </label>
                      <label className="text-sm">
                        <span className="text-slate-600">Indent</span>
                        <input
                          className="mt-1 w-full border rounded-md px-3 py-2"
                          value={line.indentNumber ?? ""}
                          onChange={(e) => updateLine(lineKey, "indentNumber", e.target.value)}
                          disabled={isEdit}
                        />
                      </label>
                      <label className="text-sm sm:col-span-2">
                        <span className="text-slate-600">Cargo / description</span>
                        <input
                          className="mt-1 w-full border rounded-md px-3 py-2"
                          value={line.cargoSummary ?? line.description ?? ""}
                          onChange={(e) => {
                            const value = e.target.value;
                            setLineEdits((prev) => ({
                              ...prev,
                              [lineKey]: {
                                ...prev[lineKey],
                                cargoSummary: value,
                                description: value,
                              },
                            }));
                          }}
                        />
                      </label>
                      <label className="text-sm">
                        <span className="text-slate-600">Amount</span>
                        <input
                          type="number"
                          className="mt-1 w-full border rounded-md px-3 py-2"
                          value={line.amount ?? base.amount}
                          onChange={(e) => updateLine(lineKey, "amount", Number(e.target.value))}
                        />
                      </label>
                      <label className="text-sm flex flex-col gap-1">
                        <span className="inline-flex items-start gap-2 text-slate-700">
                          <input
                            type="checkbox"
                            className="mt-0.5 h-4 w-4 rounded border-slate-300"
                            checked={isUnderRcm}
                            onChange={(e) => setIsUnderRcm(e.target.checked)}
                          />
                          <span>
                            <span className="font-medium">Under RCM</span>
                            <span className="block text-xs font-normal text-slate-500">
                              GST not charged on this invoice total
                            </span>
                          </span>
                        </span>
                        <span className="text-slate-600">GST rate (%)</span>
                        <input
                          type="text"
                          inputMode="decimal"
                          autoComplete="off"
                          className="mt-1 w-full border rounded-md px-3 py-2"
                          value={
                            gstPercentDraft[lineKey] ??
                            formatGstPercentForInput(line.gstRate ?? base.gstRate)
                          }
                          onChange={(e) =>
                            setGstPercentDraft((prev) => ({
                              ...prev,
                              [lineKey]: e.target.value,
                            }))
                          }
                          onBlur={() => commitGstPercentDraft(lineKey)}
                        />
                        <span className="text-xs text-slate-400">
                          e.g. enter 5 for 5% GST on this line
                        </span>
                      </label>
                    </div>
                  </div>
                );
              });
            })}
          </CardContent>
        </Card>
      )}

      <Card>
        <CardHeader>
          <CardTitle>Invoice Summary</CardTitle>
        </CardHeader>
        <CardContent>
          <div className="space-y-2 text-sm">
            <div className="flex justify-between">
              <span className="text-slate-600">Freight Subtotal</span>
              <span className="font-medium">{formatINR(subTotal)}</span>
            </div>
            {!isUnderRcm && (
              <div className="flex justify-between">
                <span className="text-slate-600">GST</span>
                <span className="font-medium">{formatINR(gst)}</span>
              </div>
            )}
            <div className="flex justify-between border-t pt-2 text-base">
              <span className="font-semibold">Total Invoice Amount</span>
              <span className="font-bold text-slate-900">{formatINR(total)}</span>
            </div>
            {mixedClients && (
              <p className="text-xs text-amber-600">Selected trips belong to different clients.</p>
            )}
          </div>
          {error && <p className="text-sm text-red-600 pt-3">{error}</p>}
          <div className="flex flex-wrap gap-3 pt-6">
            <Button type="submit" disabled={!sameClient || saving}>
              {saving
                ? isEdit
                  ? "Updating..."
                  : "Generating..."
                : isEdit
                  ? "Update GST invoice"
                  : "Generate GST Invoice"}
            </Button>
            {isEdit && invoiceId ? (
              <Link href={`/invoices/${invoiceId}`}>
                <Button type="button" variant="outline">
                  Cancel
                </Button>
              </Link>
            ) : (
              <Button type="button" variant="outline" onClick={() => router.back()}>
                Cancel
              </Button>
            )}
          </div>
        </CardContent>
      </Card>
    </form>
  );
}
