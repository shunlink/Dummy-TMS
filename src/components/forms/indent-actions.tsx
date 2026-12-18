"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { Button } from "@/components/ui/button";
import ReleaseVendorsDialog from "@/components/forms/release-vendors-dialog";
import { useToast } from "@/components/toast";
import { readJsonBody, reportApiFailure } from "@/lib/api-client";

export default function IndentActions({
  indentId,
  indentNumber,
  status,
  advanceStatus,
  allocationMode = "BIDDING",
  hasTrip = false,
  primaryTripId = null,
  hasVehicle = false,
  hasDriver = false,
  driverAssigned = false,
  vendorAllocated = false,
  canReleasePermission = true,
  vehicleQuantity = 1,
  perSlotPlacement = false,
  consigneeCaptureRequired = false,
}: {
  indentId: string;
  indentNumber: string;
  status: string;
  advanceStatus: string;
  allocationMode?: string;
  hasTrip?: boolean;
  primaryTripId?: string | null;
  hasVehicle?: boolean;
  hasDriver?: boolean;
  driverAssigned?: boolean;
  vendorAllocated?: boolean;
  canReleasePermission?: boolean;
  vehicleQuantity?: number;
  perSlotPlacement?: boolean;
  consigneeCaptureRequired?: boolean;
}) {
  const router = useRouter();
  const toast = useToast();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [releaseOpen, setReleaseOpen] = useState(false);

  const canRelease =
    canReleasePermission &&
    allocationMode !== "MANUAL" &&
    (["DRAFT", "WAITING_FOR_ADVANCE", "ADVANCE_PENDING", "ADVANCE_PAID", "RELEASED_TO_VENDORS", "QUOTING"].includes(status));

  async function act(action: string, payload: Record<string, unknown> = {}) {
    setError("");
    setBusy(true);
    const res = await fetch(`/api/indents/${indentId}/lifecycle`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ action, ...payload }),
    });
    setBusy(false);
    const data = await readJsonBody(res);
    if (!res.ok) {
      reportApiFailure(res, data, { toast, setError, fallback: "Action failed" });
      return;
    }
    router.refresh();
  }

  async function placement() {
    setError("");
    setBusy(true);
    const res = await fetch(`/api/indents/${indentId}/placement/vehicle-reached`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ action: "vehicle_reached" }),
    });
    setBusy(false);
    const data = await readJsonBody(res);
    if (!res.ok) {
      reportApiFailure(res, data, { toast, setError, fallback: "Action failed" });
      return;
    }
    router.refresh();
  }

  async function createTrip() {
    setError("");
    setBusy(true);
    const res = await fetch(`/api/indents/${indentId}/create-trip`, { method: "POST" });
    setBusy(false);
    const data = await readJsonBody(res);
    if (!res.ok) {
      reportApiFailure(res, data, { toast, setError, fallback: "Failed to create trip" });
      return;
    }
    router.refresh();
  }

  function goToTripStatus() {
    if (!primaryTripId) return;
    toast.push({
      title: "Update trip status on trip details",
      description: "Mark in transit and delivered from the trip page.",
      variant: "info",
    });
    router.push(`/trips/${primaryTripId}`);
  }

  const buttons: {
    label: string;
    onClick: () => void;
    variant?: "default" | "outline";
    disabled?: boolean;
    title?: string;
  }[] = [];
  if (canRelease) {
    buttons.push({
      label: ["RELEASED_TO_VENDORS", "QUOTING"].includes(status) ? "Release to More Cities" : "Release to Vendors",
      onClick: () => setReleaseOpen(true),
    });
  }
  if (status === "PLACEMENT_PENDING" && !perSlotPlacement && vehicleQuantity <= 1) {
    buttons.push({
      label: "Mark Vehicle Reached",
      onClick: placement,
      disabled: consigneeCaptureRequired,
      title: consigneeCaptureRequired
        ? "Complete consignee details on the indent and save before placement."
        : undefined,
    });
  }
  const tripReady =
    status === "DRIVER_ASSIGNED" &&
    !hasTrip &&
    hasVehicle &&
    hasDriver &&
    driverAssigned;

  const showIndentLevelCreateTrip =
    tripReady && !perSlotPlacement && vehicleQuantity <= 1;

  if (showIndentLevelCreateTrip) {
    buttons.push({
      label: "Create Trip & Generate LR",
      onClick: createTrip,
      variant: "default",
      disabled: consigneeCaptureRequired,
      title: consigneeCaptureRequired
        ? "Complete consignee details on the indent and save before creating a trip."
        : undefined,
    });
  }
  if (["DRIVER_ASSIGNED", "IN_TRANSIT"].includes(status) && primaryTripId) {
    buttons.push({
      label: "Update trip status",
      onClick: goToTripStatus,
      variant: "default",
    });
  }
  if (status === "DELIVERED") buttons.push({ label: "Move to POD", onClick: () => act("transition", { status: "POD_PENDING" }) });
  if (status === "POD_RECEIVED") buttons.push({ label: "Complete Indent", onClick: () => act("complete") });
  if (!["POD_RECEIVED", "COMPLETED", "CANCELLED"].includes(status)) {
    buttons.push({ label: "Cancel", onClick: () => act("cancel") });
  }

  if (buttons.length === 0 && !releaseOpen) return null;

  return (
    <div className="space-y-3">
      {error && <p className="text-sm text-red-600">{error}</p>}
      <div className="flex flex-wrap gap-2">
        {buttons.map((b) => (
          <Button
            key={b.label}
            size="sm"
            variant={b.variant ?? "outline"}
            disabled={busy || b.disabled}
            title={b.title}
            onClick={b.onClick}
          >
            {b.label}
          </Button>
        ))}
      </div>
      <ReleaseVendorsDialog
        indentId={indentId}
        indentNumber={indentNumber}
        open={releaseOpen}
        onClose={() => setReleaseOpen(false)}
        canRelease={canRelease}
      />
    </div>
  );
}
