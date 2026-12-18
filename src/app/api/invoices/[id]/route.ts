import { z } from "zod";
import { prisma } from "@/lib/prisma";
import { requireAuth, authorize, ok, badRequest, notFound, serverError } from "@/lib/api";
import { updateInvoice, finalizeInvoice, deleteInvoice } from "@/lib/services/invoice.service";
import { rejectDirectInvoicePaymentFields } from "@/lib/invoice-payment";

const invoiceBillingPatchSchema = z.object({
  billingName: z.string().nullable().optional(),
  billingGstin: z.string().nullable().optional(),
  billingAddress: z.string().nullable().optional(),
  billingEmail: z.string().nullable().optional(),
  paymentTermsDays: z.coerce.number().int().nullable().optional(),
  issueDate: z.union([z.string().min(1), z.null()]).optional(),
});

const invoiceEInvoicePatchSchema = z.object({
  eInvoiceIrn: z.string().nullable().optional(),
  eInvoiceAckNo: z.string().nullable().optional(),
});

const invoicePatchSchema = z.object({
  action: z.literal("finalize").optional(),
  status: z.enum(["DRAFT", "SENT", "PAID", "PARTIALLY_PAID", "OVERDUE", "CANCELLED"]).optional(),
  billing: invoiceBillingPatchSchema.optional(),
  eInvoice: invoiceEInvoicePatchSchema.optional(),
  lines: z
    .array(
      z.object({
        id: z.string().min(1),
        amount: z.coerce.number().optional(),
        gstRate: z.coerce.number().optional(),
        description: z.string().nullable().optional(),
      })
    )
    .optional(),
  isUnderRcm: z.boolean().optional(),
});

export async function GET(_req: Request, { params }: { params: { id: string } }) {
  const auth = await requireAuth();
  const denied = await authorize(auth, "invoice.view");
  if (denied) return denied;
  try {
    const invoice = await prisma.clientInvoice.findFirst({
      where: { id: params.id },
      include: {
        client: true,
        createdBy: { select: { id: true, name: true, email: true } },
        lines: { include: { trip: true } },
      },
    });
    if (!invoice) return notFound("Invoice not found");
    return ok(invoice);
  } catch (e) {
    return serverError(e);
  }
}

export async function DELETE(_req: Request, { params }: { params: { id: string } }) {
  const auth = await requireAuth();
  const denied = await authorize(auth, "invoice.delete");
  if (denied) return denied;
  try {
    const result = await deleteInvoice(params.id, auth!.user);
    return ok(result);
  } catch (e) {
    const msg = e instanceof Error ? e.message : "Invoice delete failed";
    if (msg === "Invoice not found") return notFound(msg);
    if (
      msg.startsWith("Cannot delete") ||
      msg.startsWith("Finalized invoices") ||
      msg.startsWith("Actor required")
    ) {
      return badRequest(msg);
    }
    return serverError(e);
  }
}

export async function PATCH(req: Request, { params }: { params: { id: string } }) {
  const auth = await requireAuth();
  const denied = await authorize(auth, "invoice.edit");
  if (denied) return denied;
  try {
    const rawBody = await req.json();
    const parsed = invoicePatchSchema.safeParse(rawBody);
    if (!parsed.success) return badRequest(parsed.error.message);

    if (parsed.data.action === "finalize") {
      const invoice = await finalizeInvoice(params.id, auth!.user);
      return ok(invoice);
    }

    if (parsed.data.status === "CANCELLED") {
      return badRequest("Use POST /api/invoices/[id]/cancel to cancel an invoice.");
    }

    const paymentReject = rejectDirectInvoicePaymentFields(rawBody);
    if (paymentReject) return badRequest(paymentReject);

    const existing = await prisma.clientInvoice.findFirst({
      where: { id: params.id },
      select: { status: true },
    });
    if (!existing) return notFound("Invoice not found");

    const hasDraftOnlyEdits =
      parsed.data.billing !== undefined ||
      parsed.data.isUnderRcm !== undefined ||
      (parsed.data.lines !== undefined && parsed.data.lines.length > 0);
    if (hasDraftOnlyEdits && existing.status !== "DRAFT") {
      return badRequest("Only draft invoices can be edited");
    }

    if (existing.status === "CANCELLED" && parsed.data.eInvoice !== undefined) {
      return badRequest("Cancelled invoices cannot be updated");
    }

    const invoice = await updateInvoice(
      params.id,
      {
        status: parsed.data.status,
        billing: parsed.data.billing,
        eInvoice: parsed.data.eInvoice
          ? {
              eInvoiceIrn: parsed.data.eInvoice.eInvoiceIrn,
              eInvoiceAckNo: parsed.data.eInvoice.eInvoiceAckNo,
            }
          : undefined,
        lines: parsed.data.lines,
        isUnderRcm: parsed.data.isUnderRcm,
      },
      auth!.user
    );
    if (!invoice) return notFound("Invoice not found");
    return ok(invoice);
  } catch (e) {
    const msg = e instanceof Error ? e.message : "Invoice update failed";
    if (msg.includes("not found") || msg.includes("Only draft") || msg.includes("already finalized")) {
      return notFound(msg);
    }
    if (msg.includes("Record Payment")) return badRequest(msg);
    return serverError(e);
  }
}
