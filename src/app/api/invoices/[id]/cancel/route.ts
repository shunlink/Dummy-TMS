import { z } from "zod";
import { requireAuth, authorize, ok, badRequest, notFound, serverError } from "@/lib/api";
import { cancelFinalizedInvoice } from "@/lib/services/invoice.service";

const cancelBodySchema = z.object({
  reason: z.string().min(1).max(2000),
});

export async function POST(req: Request, { params }: { params: { id: string } }) {
  const auth = await requireAuth();
  const denied = await authorize(auth, "invoice.edit");
  if (denied) return denied;
  try {
    const rawBody = await req.json();
    const parsed = cancelBodySchema.safeParse(rawBody);
    if (!parsed.success) return badRequest(parsed.error.message);

    const invoice = await cancelFinalizedInvoice(params.id, parsed.data.reason, auth!.user);
    return ok(invoice);
  } catch (e) {
    const msg = e instanceof Error ? e.message : "Invoice cancel failed";
    if (msg === "Invoice not found") return notFound(msg);
    if (
      msg.startsWith("This invoice") ||
      msg.startsWith("Only finalized") ||
      msg.startsWith("Only draft") ||
      msg === "Cancellation reason is required"
    ) {
      return badRequest(msg);
    }
    return serverError(e);
  }
}