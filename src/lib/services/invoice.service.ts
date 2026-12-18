import { Prisma } from "@prisma/client";
import { prisma } from "../prisma";
import { logAudit } from "../audit";
import { AUDIT_ACTIONS } from "../audit-actions";
import { nextNumber } from "../sequence";
import type { SessionUser } from "../auth";
import { completeInvoiceTask } from "./invoice-task.service";
import { rejectDirectInvoicePaymentFields } from "../invoice-payment";
import type { ClientInvoiceLineKind } from "../invoice-line-kinds";
import {
  computeInvoiceDueDate,
  DEFAULT_INVOICE_PAYMENT_TERMS_DAYS,
} from "../invoice-dates";
import {
  invoiceDeleteBlockReason,
  invoiceDeleteBlockedMessage,
} from "../invoice-delete";
import {
  invoiceCancelBlockReason,
  invoiceCancelBlockedMessage,
} from "../invoice-cancel";
import { tripHasNoActiveInvoiceLine } from "../invoice-trip-eligibility";
import {
  computeInvoiceAmounts,
  lineGstAmount,
  normalizeGstRateDecimal,
} from "../invoice-gst-rate";

const ACTIVE_INBOUND_INVOICE_STATUSES = ["CREATED", "PENDING_CHECKOUT", "PROCESSING"] as const;

const tripInclude = {
  client: {
    include: {
      commercial: true,
      addresses: { include: { address: true } },
    },
  },
  vehicle: { select: { registrationNumber: true } },
  indent: {
    include: {
      consignment: true,
      cargo: true,
      clientFreight: true,
      loading: true,
      unloading: true,
    },
  },
} satisfies Prisma.TripInclude;

type AddrLike = {
  line1: string;
  line2?: string | null;
  city: string;
  state: string;
  pincode: string;
};

function formatAddress(addr: AddrLike | null | undefined) {
  if (!addr) return null;
  return [addr.line1, addr.line2, addr.city, addr.state, addr.pincode].filter(Boolean).join(", ");
}

function primaryBillingAddress(
  addresses: { type: string; isPrimary: boolean; address: AddrLike }[]
) {
  return (
    addresses.find((a) => a.type === "BILLING") ??
    addresses.find((a) => a.isPrimary) ??
    addresses[0]
  )?.address;
}

function n(v: Prisma.Decimal | number | null | undefined) {
  if (v == null) return 0;
  return typeof v === "number" ? v : Number(v);
}

export type InvoiceLineInput = {
  tripId: string;
  lineKind?: ClientInvoiceLineKind;
  amount?: number;
  gstRate?: number;
  description?: string | null;
  lrNumber?: string | null;
  routeFrom?: string | null;
  routeTo?: string | null;
  cargoSummary?: string | null;
  vehicleReg?: string | null;
  indentNumber?: string | null;
};

export type InvoiceBillingInput = {
  billingName?: string | null;
  billingGstin?: string | null;
  billingAddress?: string | null;
  billingEmail?: string | null;
  paymentTermsDays?: number | null;
  issueDate?: Date | string | null;
};

export type InvoiceEInvoiceInput = {
  eInvoiceIrn?: string | null;
  eInvoiceAckNo?: string | null;
};

/** Persist IRN / Ack from NIC e-invoice generation (or manual admin entry). */
export async function applyClientInvoiceEInvoice(
  invoiceId: string,
  input: InvoiceEInvoiceInput,
  actor?: SessionUser | null
) {
  const irn = input.eInvoiceIrn?.trim() || null;
  const ack = input.eInvoiceAckNo?.trim() || null;
  return updateInvoice(invoiceId, { eInvoice: { eInvoiceIrn: irn, eInvoiceAckNo: ack } }, actor);
}

export type CreateInvoiceInput = {
  clientId: string;
  tripIds: string[];
  gstRate: number;
  isUnderRcm?: boolean;
  billing?: InvoiceBillingInput;
  lines?: InvoiceLineInput[];
  issueDate?: Date | string | null;
};

function parseInvoiceIssueDate(value: Date | string | null | undefined, fallback: Date): Date {
  if (value == null || value === "") return fallback;
  const d = value instanceof Date ? value : new Date(value);
  if (Number.isNaN(d.getTime())) throw new Error("Invalid invoice date");
  return d;
}

/** Build editable billing snapshot from client master (does not write to Client). */
export function buildBillingSnapshot(
  client: Prisma.ClientGetPayload<{
    include: { commercial: true; addresses: { include: { address: true } } };
  }>
) {
  const billingAddr = primaryBillingAddress(client.addresses);
  return {
    billingName: client.legalName ?? client.name,
    billingGstin: client.gstin,
    billingAddress: billingAddr ? formatAddress(billingAddr) : null,
    billingEmail: client.accountsEmail ?? client.email,
    paymentTermsDays: client.commercial?.paymentTermsDays ?? DEFAULT_INVOICE_PAYMENT_TERMS_DAYS,
  };
}

function tripLineMeta(trip: Prisma.TripGetPayload<{ include: typeof tripInclude }>) {
  const indent = trip.indent;
  const origin = indent?.loading?.city ?? trip.routeFrom;
  const destination = indent?.unloading?.city ?? trip.routeTo;
  const cargo =
    trip.cargoSummary ??
    indent?.cargo?.description ??
    indent?.consignment?.cargoTypeCode ??
    null;
  const lineGstRate =
    indent?.clientFreight?.gstRate != null ? n(indent.clientFreight.gstRate) : null;
  return {
    origin,
    destination,
    cargo,
    lineGstRate,
    lrNumber: trip.lrNumber,
    vehicleReg: trip.vehicle.registrationNumber,
    indentNumber: indent?.indentNumber ?? null,
  };
}

/** Build editable line snapshot from trip/indent (does not write to Trip/Indent). */
export function buildLineSnapshot(
  trip: Prisma.TripGetPayload<{ include: typeof tripInclude }>,
  gstRate: number
) {
  const meta = tripLineMeta(trip);
  const amount = n(trip.clientRate);
  const lineGstRate = meta.lineGstRate ?? gstRate;

  return {
    tripId: trip.id,
    lineKind: "FREIGHT" as ClientInvoiceLineKind,
    amount,
    gstRate: lineGstRate,
    gstAmount: Math.round(amount * lineGstRate * 100) / 100,
    description: meta.cargo,
    lrNumber: meta.lrNumber,
    routeFrom: meta.origin,
    routeTo: meta.destination,
    cargoSummary: meta.cargo,
    vehicleReg: meta.vehicleReg,
    indentNumber: meta.indentNumber,
  };
}

/** Freight + optional loading/unloading lines for client invoice prefill/create. */
export function buildTripInvoiceLines(
  trip: Prisma.TripGetPayload<{ include: typeof tripInclude }>,
  gstRate: number
) {
  const meta = tripLineMeta(trip);
  const lineGstRate = meta.lineGstRate ?? gstRate;
  const base = {
    tripId: trip.id,
    gstRate: lineGstRate,
    lrNumber: meta.lrNumber,
    routeFrom: meta.origin,
    routeTo: meta.destination,
    cargoSummary: meta.cargo,
    vehicleReg: meta.vehicleReg,
    indentNumber: meta.indentNumber,
  };

  const lines: ReturnType<typeof buildLineSnapshot>[] = [];
  const freightAmount = n(trip.clientRate);
  lines.push({
    ...base,
    lineKind: "FREIGHT",
    amount: freightAmount,
    gstAmount: Math.round(freightAmount * lineGstRate * 100) / 100,
    description: meta.cargo,
  });

  const loading = n(trip.clientLoadingCharge);
  if (loading > 0) {
    lines.push({
      ...base,
      lineKind: "LOADING",
      amount: loading,
      gstAmount: Math.round(loading * lineGstRate * 100) / 100,
      description: `Loading charges — ${meta.lrNumber}`,
    });
  }

  const unloading = n(trip.clientUnloadingCharge);
  if (unloading > 0) {
    lines.push({
      ...base,
      lineKind: "UNLOADING",
      amount: unloading,
      gstAmount: Math.round(unloading * lineGstRate * 100) / 100,
      description: `Unloading charges — ${meta.lrNumber}`,
    });
  }

  return lines;
}

/** Load trips eligible for invoicing (POD verified / CLOSED, no invoice yet). */
export async function getInvoicePrefill(tripIds: string[], gstRate = 0.18) {
  const trips = await prisma.trip.findMany({
    where: {
      id: { in: tripIds },
      status: "CLOSED",
      ...tripHasNoActiveInvoiceLine,
    },
    include: tripInclude,
  });

  if (trips.length === 0) return null;

  const clientId = trips[0].clientId;
  if (trips.some((t) => t.clientId !== clientId)) {
    throw new Error("All trips must belong to the same client");
  }

  const billing = buildBillingSnapshot(trips[0].client);
  const lines = trips.flatMap((t) => buildTripInvoiceLines(t, gstRate));

  return { clientId, billing, lines, trips: trips.map((t) => t.id) };
}

export async function createInvoice(input: CreateInvoiceInput, actor?: SessionUser | null) {
  const headerGstRate = normalizeGstRateDecimal(input.gstRate);
  const trips = await prisma.trip.findMany({
    where: {
      id: { in: input.tripIds },
      status: "CLOSED",
      ...tripHasNoActiveInvoiceLine,
    },
    include: tripInclude,
  });

  if (trips.length === 0) throw new Error("No valid trips selected");
  if (trips.some((t) => t.clientId !== input.clientId)) {
    throw new Error("All trips must belong to the selected client");
  }

  const defaultBilling = buildBillingSnapshot(trips[0].client);
  const billing = { ...defaultBilling, ...input.billing };

  const lineByKey = new Map(
    (input.lines ?? []).map((l) => [`${l.tripId}:${l.lineKind ?? "FREIGHT"}`, l])
  );
  const linesByTripOrder = new Map<string, InvoiceLineInput[]>();
  for (const l of input.lines ?? []) {
    const list = linesByTripOrder.get(l.tripId) ?? [];
    list.push(l);
    linesByTripOrder.set(l.tripId, list);
  }
  const isUnderRcm = Boolean(input.isUnderRcm);
  const resolvedLines = trips.flatMap((trip) => {
    const defaults = buildTripInvoiceLines(trip, headerGstRate);
    const orderedInputs = linesByTripOrder.get(trip.id);
    return defaults.map((def, idx) => {
      const key = `${trip.id}:${def.lineKind}`;
      let overrides: Partial<InvoiceLineInput> = lineByKey.get(key) ?? {};
      if (!lineByKey.has(key) && orderedInputs?.length === defaults.length) {
        const positional = orderedInputs[idx];
        if (positional && (!positional.lineKind || positional.lineKind === def.lineKind)) {
          overrides = positional;
        }
      }
      const amount = overrides.amount ?? def.amount;
      const gstRate = normalizeGstRateDecimal(overrides.gstRate ?? def.gstRate);
      return {
        tripId: trip.id,
        lineKind: def.lineKind,
        amount,
        gstRate,
        gstAmount: lineGstAmount(amount, gstRate, isUnderRcm),
        description: overrides.description ?? def.description,
        lrNumber: overrides.lrNumber ?? def.lrNumber,
        routeFrom: overrides.routeFrom ?? def.routeFrom,
        routeTo: overrides.routeTo ?? def.routeTo,
        cargoSummary: overrides.cargoSummary ?? def.cargoSummary,
        vehicleReg: overrides.vehicleReg ?? def.vehicleReg,
        indentNumber: overrides.indentNumber ?? def.indentNumber,
      };
    });
  });

  const { subTotal, gstAmount, totalAmount } = computeInvoiceAmounts(resolvedLines, isUnderRcm);
  const invoiceNumber = await nextNumber("INV");

  const now = new Date();
  const issueDate = parseInvoiceIssueDate(
    input.issueDate ?? input.billing?.issueDate,
    now
  );
  const dueDate = computeInvoiceDueDate(issueDate, billing.paymentTermsDays);

  const invoice = await prisma.$transaction(async (tx) => {
    const created = await tx.clientInvoice.create({
      data: {
        invoiceNumber,
        clientId: input.clientId,
        issueDate,
        dueDate,
        subTotal,
        gstAmount,
        totalAmount,
        isUnderRcm,
        status: "DRAFT",
        createdById: actor?.id ?? null,
        billingName: billing.billingName,
        billingGstin: billing.billingGstin,
        billingAddress: billing.billingAddress,
        billingEmail: billing.billingEmail,
        paymentTermsDays: billing.paymentTermsDays,
        lines: { create: resolvedLines },
      },
      include: { lines: { include: { trip: { select: { lrNumber: true } } } } },
    });

    await tx.invoiceTask.updateMany({
      where: {
        tripId: { in: input.tripIds },
        status: { in: ["PENDING", "SLA_BREACHED"] },
      },
      data: { invoiceId: created.id },
    });

    return created;
  });

  await logAudit({
    user: actor,
    action: AUDIT_ACTIONS.CREATED_INVOICE,
    entity: "ClientInvoice",
    entityId: invoice.id,
    tripId: input.tripIds[0] ?? null,
    meta: { invoiceNumber, totalAmount, tripIds: input.tripIds },
    after: { invoiceNumber, totalAmount, tripCount: input.tripIds.length, createdBy: actor?.id },
  });

  return invoice;
}

/** Mark trips invoiced and complete finance tasks after send/finalize. */
async function onInvoiceSentToClient(invoiceId: string) {
  const lines = await prisma.clientInvoiceLine.findMany({
    where: { invoiceId },
    select: { tripId: true },
  });
  const tripIds = Array.from(new Set(lines.map((l) => l.tripId)));
  if (tripIds.length === 0) return;

  await prisma.trip.updateMany({
    where: { id: { in: tripIds }, status: "CLOSED" },
    data: { status: "INVOICED" },
  });

  for (const tripId of tripIds) {
    await completeInvoiceTask(tripId, invoiceId);
  }
}

/** Finalize a draft invoice and send to client (immutable snapshot). */
export async function finalizeInvoice(invoiceId: string, actor?: SessionUser | null) {
  const existing = await prisma.clientInvoice.findFirst({
    where: { id: invoiceId },
    include: { lines: true },
  });
  if (!existing) throw new Error("Invoice not found");
  if (existing.status !== "DRAFT") throw new Error("Only draft invoices can be finalized");
  if (existing.finalizedAt) throw new Error("Invoice is already finalized");

  const now = new Date();
  const dueDate = computeInvoiceDueDate(existing.issueDate, existing.paymentTermsDays);
  const invoice = await prisma.clientInvoice.update({
    where: { id: invoiceId },
    data: {
      status: "UNPAID",
      finalizedAt: now,
      dueDate,
    },
    include: { lines: { include: { trip: { select: { lrNumber: true } } } } },
  });

  await onInvoiceSentToClient(invoice.id);

  await logAudit({
    user: actor,
    action: AUDIT_ACTIONS.INVOICE_FINALIZED,
    entity: "ClientInvoice",
    entityId: invoice.id,
    meta: { invoiceNumber: existing.invoiceNumber, finalizedAt: now.toISOString() },
  });

  const { safePostClientInvoiceAccrualJournal } = await import("../accounting/operational-posting.service");
  await safePostClientInvoiceAccrualJournal(invoice.id, actor?.id);

  return invoice;
}

export async function updateInvoice(
  invoiceId: string,
  input: {
    status?: string;
    billing?: InvoiceBillingInput;
    eInvoice?: InvoiceEInvoiceInput;
    lines?: { id: string; amount?: number; gstRate?: number; description?: string | null }[];
    isUnderRcm?: boolean;
  },
  actor?: SessionUser | null
) {
  const paymentReject = rejectDirectInvoicePaymentFields(input);
  if (paymentReject) throw new Error(paymentReject);

  const existing = await prisma.clientInvoice.findFirst({
    where: { id: invoiceId },
    include: { lines: true },
  });
  if (!existing) return null;

  const data: Prisma.ClientInvoiceUpdateInput = {};
  const before: Record<string, unknown> = {};
  const after: Record<string, unknown> = {};

  if (input.billing) {
    for (const [key, val] of Object.entries(input.billing)) {
      if (key === "issueDate" || val === undefined) continue;
      (data as Record<string, unknown>)[key] = val;
      before[key] = (existing as Record<string, unknown>)[key];
      after[key] = val;
    }
    if (existing.status === "DRAFT" && input.billing.issueDate !== undefined) {
      const issueDate = parseInvoiceIssueDate(input.billing.issueDate, existing.issueDate);
      data.issueDate = issueDate;
      before.issueDate = existing.issueDate;
      after.issueDate = issueDate;
    }
    if (existing.status === "DRAFT") {
      const terms =
        input.billing.paymentTermsDays !== undefined
          ? input.billing.paymentTermsDays
          : existing.paymentTermsDays;
      const issueAnchor =
        input.billing.issueDate !== undefined
          ? parseInvoiceIssueDate(input.billing.issueDate, existing.issueDate)
          : existing.issueDate;
      if (
        input.billing.paymentTermsDays !== undefined ||
        input.billing.issueDate !== undefined
      ) {
        const dueDate = computeInvoiceDueDate(issueAnchor, terms);
        data.dueDate = dueDate;
        before.dueDate = existing.dueDate;
        after.dueDate = dueDate;
      }
    }
  }

  if (input.eInvoice) {
    if (input.eInvoice.eInvoiceIrn !== undefined) {
      data.eInvoiceIrn = input.eInvoice.eInvoiceIrn?.trim() || null;
      before.eInvoiceIrn = existing.eInvoiceIrn;
      after.eInvoiceIrn = data.eInvoiceIrn;
    }
    if (input.eInvoice.eInvoiceAckNo !== undefined) {
      data.eInvoiceAckNo = input.eInvoice.eInvoiceAckNo?.trim() || null;
      before.eInvoiceAckNo = existing.eInvoiceAckNo;
      after.eInvoiceAckNo = data.eInvoiceAckNo;
    }
    if (
      (input.eInvoice.eInvoiceIrn !== undefined && data.eInvoiceIrn) ||
      (input.eInvoice.eInvoiceAckNo !== undefined && data.eInvoiceAckNo)
    ) {
      if (!existing.eInvoiceGeneratedAt && (data.eInvoiceIrn || data.eInvoiceAckNo)) {
        data.eInvoiceGeneratedAt = new Date();
        after.eInvoiceGeneratedAt = data.eInvoiceGeneratedAt;
      }
    }
  }

  if (input.status) {
    data.status = input.status;
    before.status = existing.status;
    after.status = input.status;
    if (input.status === "SENT" && !existing.finalizedAt) {
      const sentAt = new Date();
      const dueDate = computeInvoiceDueDate(existing.issueDate, existing.paymentTermsDays);
      data.finalizedAt = sentAt;
      data.dueDate = dueDate;
      after.finalizedAt = data.finalizedAt;
      after.dueDate = dueDate;
    }
  }

  if (input.isUnderRcm !== undefined) {
    if (existing.status !== "DRAFT") {
      throw new Error("RCM setting can only be changed on draft invoices");
    }
    data.isUnderRcm = input.isUnderRcm;
    before.isUnderRcm = existing.isUnderRcm;
    after.isUnderRcm = input.isUnderRcm;
  }

  const shouldRecomputeTotals =
    Boolean(input.lines?.length) || input.isUnderRcm !== undefined;

  const invoice = await prisma.$transaction(async (tx) => {
    if (input.lines?.length) {
      const effectiveRcm = input.isUnderRcm ?? existing.isUnderRcm;
      for (const line of input.lines) {
        const existingLine = existing.lines.find((l) => l.id === line.id);
        if (!existingLine) continue;
        const amount = line.amount ?? n(existingLine.amount);
        const gstRate = normalizeGstRateDecimal(
          line.gstRate ?? n(existingLine.gstRate)
        );
        await tx.clientInvoiceLine.update({
          where: { id: line.id },
          data: {
            amount,
            gstRate,
            gstAmount: lineGstAmount(amount, gstRate, effectiveRcm),
            ...(line.description !== undefined ? { description: line.description } : {}),
          },
        });
      }
    }

    if (shouldRecomputeTotals) {
      const effectiveRcm = input.isUnderRcm ?? existing.isUnderRcm;
      let allLines = await tx.clientInvoiceLine.findMany({ where: { invoiceId } });
      for (const row of allLines) {
        const amount = n(row.amount);
        const gstRate = n(row.gstRate);
        const gstAmount = lineGstAmount(amount, gstRate, effectiveRcm);
        if (n(row.gstAmount) !== gstAmount) {
          await tx.clientInvoiceLine.update({
            where: { id: row.id },
            data: { gstAmount },
          });
        }
      }
      allLines = await tx.clientInvoiceLine.findMany({ where: { invoiceId } });
      const linesForTotals = allLines.map((l) => ({
        amount: n(l.amount),
        gstAmount: n(l.gstAmount),
      }));
      const totals = computeInvoiceAmounts(linesForTotals, effectiveRcm);
      data.subTotal = totals.subTotal;
      data.gstAmount = totals.gstAmount;
      data.totalAmount = totals.totalAmount;
    }

    return tx.clientInvoice.update({
      where: { id: invoiceId },
      data,
      include: { lines: true },
    });
  });

  const isFinalize =
    input.status === "SENT" && existing.status !== "SENT" && !existing.finalizedAt;

  await logAudit({
    user: actor,
    action: AUDIT_ACTIONS.INVOICE_EDITED,
    entity: "ClientInvoice",
    entityId: invoice.id,
    meta: { invoiceNumber: existing.invoiceNumber, fields: Object.keys(after) },
    before,
    after,
  });

  if (isFinalize) {
    await onInvoiceSentToClient(invoice.id);
    await logAudit({
      user: actor,
      action: AUDIT_ACTIONS.INVOICE_FINALIZED,
      entity: "ClientInvoice",
      entityId: invoice.id,
      meta: { invoiceNumber: existing.invoiceNumber },
    });
    const { safePostClientInvoiceAccrualJournal } = await import("../accounting/operational-posting.service");
    await safePostClientInvoiceAccrualJournal(invoice.id, actor?.id);
  }

  return invoice;
}

/** Permanently remove a draft or cancelled invoice and revert linked trips / tasks when safe. */
export async function deleteInvoice(invoiceId: string, actor?: SessionUser | null) {
  const existing = await prisma.clientInvoice.findFirst({
    where: { id: invoiceId },
    include: { lines: { select: { tripId: true } } },
  });
  if (!existing) throw new Error("Invoice not found");
  const isDraft = existing.status === "DRAFT";
  const isCancelled = existing.status === "CANCELLED";
  if (!isDraft && !isCancelled) {
    throw new Error(
      "Finalized invoices cannot be deleted. Cancel the invoice instead; only draft or cancelled records can be removed."
    );
  }

  const paidAmount = n(existing.paidAmount);
  const [linkedPaymentCount, inboundInProgressCount, financialNoteCount] = await Promise.all([
    prisma.clientPayment.count({ where: { invoiceId } }),
    prisma.inboundPaymentOrder.count({
      where: { invoiceId, status: { in: [...ACTIVE_INBOUND_INVOICE_STATUSES] } },
    }),
    prisma.financialNote.count({ where: { clientInvoiceId: invoiceId } }),
  ]);

  const { isSourcePosted } = await import("../accounting/posting.service");
  const { getPostedJournalForSource } = await import("../accounting/operational-posting.service");
  const { reversePostedJournal } = await import("../accounting/posting.service");
  const accountingPosted =
    (await isSourcePosted("CLIENT_INVOICE_ACCRUAL", invoiceId)) != null;

  const block = invoiceDeleteBlockReason({
    paidAmount,
    linkedPaymentCount,
    inboundInProgressCount,
    accountingPosted: false,
    financialNoteCount,
  });
  if (block) {
    throw new Error(invoiceDeleteBlockedMessage(block));
  }

  if (accountingPosted) {
    if (!actor?.id) throw new Error("Actor required to reverse accounting before delete");
    const accrual = await getPostedJournalForSource("CLIENT_INVOICE_ACCRUAL", invoiceId);
    if (accrual?.status === "POSTED") {
      await reversePostedJournal(accrual.id, actor.id, {
        reason: `Invoice ${existing.invoiceNumber} deleted`,
      });
    }
  }

  const tripIds = Array.from(new Set(existing.lines.map((l) => l.tripId)));
  const now = new Date();

  await prisma.$transaction(async (tx) => {
    const tasks = await tx.invoiceTask.findMany({ where: { invoiceId } });
    for (const task of tasks) {
      const pastDeadline = now.getTime() > task.deadlineAt.getTime();
      const nextStatus = pastDeadline ? "SLA_BREACHED" : "PENDING";
      await tx.invoiceTask.update({
        where: { id: task.id },
        data: {
          invoiceId: null,
          status: nextStatus,
          ...(pastDeadline && !task.slaBreachedAt
            ? { slaBreachedAt: now, escalatedAt: now }
            : {}),
          ...(!pastDeadline ? { slaBreachedAt: null, escalatedAt: null } : {}),
        },
      });
    }

    if (tripIds.length > 0) {
      await tx.trip.updateMany({
        where: { id: { in: tripIds }, status: "INVOICED" },
        data: { status: "CLOSED" },
      });
    }

    await tx.clientInvoice.delete({ where: { id: invoiceId } });
  });

  await logAudit({
    user: actor,
    action: AUDIT_ACTIONS.INVOICE_DELETED,
    entity: "ClientInvoice",
    entityId: invoiceId,
    tripId: tripIds[0] ?? null,
    meta: {
      invoiceNumber: existing.invoiceNumber,
      status: existing.status,
      tripIds,
    },
    before: {
      invoiceNumber: existing.invoiceNumber,
      totalAmount: n(existing.totalAmount),
      status: existing.status,
    },
  });

  return { id: invoiceId, invoiceNumber: existing.invoiceNumber };
}

/** Soft-cancel a finalized invoice; reverts trips, tasks, and accrual when allowed. */
export async function cancelFinalizedInvoice(
  invoiceId: string,
  reason: string,
  actor?: SessionUser | null
) {
  const trimmedReason = reason.trim();
  if (!trimmedReason) throw new Error("Cancellation reason is required");

  const existing = await prisma.clientInvoice.findFirst({
    where: { id: invoiceId },
    include: { lines: { select: { tripId: true } } },
  });
  if (!existing) throw new Error("Invoice not found");

  const paidAmount = n(existing.paidAmount);
  const [linkedPaymentCount, inboundInProgressCount, financialNotes] = await Promise.all([
    prisma.clientPayment.count({ where: { invoiceId } }),
    prisma.inboundPaymentOrder.count({
      where: { invoiceId, status: { in: [...ACTIVE_INBOUND_INVOICE_STATUSES] } },
    }),
    prisma.financialNote.findMany({
      where: { clientInvoiceId: invoiceId },
      select: { noteNumber: true },
    }),
  ]);

  const block = invoiceCancelBlockReason({
    status: existing.status,
    finalizedAt: existing.finalizedAt,
    paidAmount,
    linkedPaymentCount,
    inboundInProgressCount: inboundInProgressCount,
    financialNoteCount: financialNotes.length,
  });
  if (block) {
    throw new Error(
      invoiceCancelBlockedMessage(block, {
        financialNoteNumbers: financialNotes
          .map((note) => note.noteNumber)
          .filter((num): num is string => Boolean(num)),
      })
    );
  }

  const tripIds = Array.from(new Set(existing.lines.map((l) => l.tripId)));
  const now = new Date();

  const invoice = await prisma.$transaction(async (tx) => {
    const tasks = await tx.invoiceTask.findMany({ where: { invoiceId } });
    for (const task of tasks) {
      const pastDeadline = now.getTime() > task.deadlineAt.getTime();
      const nextStatus = pastDeadline ? "SLA_BREACHED" : "PENDING";
      await tx.invoiceTask.update({
        where: { id: task.id },
        data: {
          invoiceId: null,
          status: nextStatus,
          ...(pastDeadline && !task.slaBreachedAt
            ? { slaBreachedAt: now, escalatedAt: now }
            : {}),
          ...(!pastDeadline ? { slaBreachedAt: null, escalatedAt: null } : {}),
        },
      });
    }

    if (tripIds.length > 0) {
      await tx.trip.updateMany({
        where: { id: { in: tripIds }, status: "INVOICED" },
        data: { status: "CLOSED" },
      });
    }

    return tx.clientInvoice.update({
      where: { id: invoiceId },
      data: {
        status: "CANCELLED",
        cancellationReason: trimmedReason,
        cancelledAt: now,
        cancelledById: actor?.id ?? null,
      },
      include: {
        lines: { include: { trip: { select: { lrNumber: true } } } },
        cancelledBy: { select: { id: true, name: true } },
      },
    });
  });

  const { getPostedJournalForSource } = await import("../accounting/operational-posting.service");
  const { reversePostedJournal } = await import("../accounting/posting.service");
  const accrual = await getPostedJournalForSource("CLIENT_INVOICE_ACCRUAL", invoiceId);
  if (accrual?.status === "POSTED" && actor?.id) {
    await reversePostedJournal(accrual.id, actor.id, {
      reason: `Invoice ${existing.invoiceNumber} cancelled: ${trimmedReason}`,
    });
  }

  await logAudit({
    user: actor,
    action: AUDIT_ACTIONS.INVOICE_CANCELLED,
    entity: "ClientInvoice",
    entityId: invoice.id,
    tripId: tripIds[0] ?? null,
    meta: {
      invoiceNumber: existing.invoiceNumber,
      reason: trimmedReason,
      tripIds,
    },
    before: { status: existing.status },
    after: { status: "CANCELLED", cancelledAt: now.toISOString() },
  });

  return invoice;
}
