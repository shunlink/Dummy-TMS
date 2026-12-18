export type IndentDetailSection =
  | "quotes"
  | "allocation"
  | "form"
  | "advance"
  | "release"
  | "pod"
  | "events"
  | "history"
  | "documents";

const DEFAULT_ORDER: IndentDetailSection[] = [
  "allocation",
  "form",
  "documents",
  "advance",
  "quotes",
  "release",
  "pod",
  "events",
  "history",
];

/** Returns indent detail card order based on current workflow stage. */
export function getIndentSectionOrder(
  status: string,
  options?: { biddingHandoff?: boolean; consigneeCaptureRequired?: boolean },
): IndentDetailSection[] {
  if (options?.consigneeCaptureRequired) {
    return ["form", "allocation", "documents", "release", "pod", "events", "history", "advance", "quotes"];
  }
  if (options?.biddingHandoff && status === "PLACEMENT_PENDING") {
    return ["allocation", "form", "documents", "release", "pod", "events", "history", "advance"];
  }
  const quoting = ["RELEASED_TO_VENDORS", "QUOTING"];
  const placement = ["PLACEMENT_PENDING", "VENDOR_ALLOCATED"];
  const executed = ["VEHICLE_PLACED", "DRIVER_ASSIGNED", "IN_TRANSIT", "DELIVERED", "POD_PENDING", "POD_RECEIVED", "COMPLETED"];

  if (quoting.includes(status)) {
    return ["quotes", "allocation", "release", "form", "documents", "pod", "events", "history", "advance"];
  }
  if (placement.includes(status)) {
    return ["allocation", "form", "documents", "quotes", "release", "pod", "events", "history", "advance"];
  }
  if (executed.includes(status)) {
    return ["allocation", "form", "documents", "quotes", "release", "pod", "events", "history", "advance"];
  }
  return DEFAULT_ORDER;
}
