import type { Prisma } from "@prisma/client";

/** Trip has no invoice line on a non-cancelled invoice (cancelled lines still exist for history). */
export const tripHasNoActiveInvoiceLine: Prisma.TripWhereInput = {
  invoiceLines: { none: { invoice: { status: { not: "CANCELLED" } } } },
};