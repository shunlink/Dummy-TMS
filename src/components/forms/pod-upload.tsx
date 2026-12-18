"use client";

import { useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { Button } from "@/components/ui/button";
import { useToast } from "@/components/toast";
import { showSuccess } from "@/lib/toast-utils";
import { Camera, CheckCircle2, Loader2, UploadCloud } from "lucide-react";

import { readJsonBody, reportApiFailure } from "@/lib/api-client";
import { POD_UPLOAD_LOCKED_MESSAGE } from "@/lib/pod-upload-eligibility";
import { cn } from "@/lib/utils";
import {
  DocumentUploader,
  useDocumentUploadAvailable,
} from "@/components/documents/document-uploader";
import { registerPodFromUploadcare } from "@/lib/document-upload-client";

const MAX_SIZE = 10 * 1024 * 1024;

type Side = "front" | "back";

export default function PodUpload({
  tripId,
  alwaysCamera = false,
  uploadEnabled = true,
  lockedMessage = POD_UPLOAD_LOCKED_MESSAGE,
  documentsApiUrl,
}: {
  tripId: string;
  alwaysCamera?: boolean;
  /** When false, UI is visible but inputs and submit are disabled */
  uploadEnabled?: boolean;
  lockedMessage?: string;
  /** Override POST target (default: trip documents API). */
  documentsApiUrl?: string;
}) {
  const router = useRouter();
  const toast = useToast();
  const uploadcareEnabled = useDocumentUploadAvailable();
  const frontRef = useRef<HTMLInputElement>(null);
  const backRef = useRef<HTMLInputElement>(null);
  const [frontFile, setFrontFile] = useState<File | null>(null);
  const [backFile, setBackFile] = useState<File | null>(null);
  const [frontUuid, setFrontUuid] = useState<string | null>(null);
  const [frontName, setFrontName] = useState<string | null>(null);
  const [backUuid, setBackUuid] = useState<string | null>(null);
  const [backName, setBackName] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const postUrl =
    documentsApiUrl ?? `/api/trips/${encodeURIComponent(tripId)}/documents`;

  function onPick(side: Side, e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    if (!file) return;
    if (file.size > MAX_SIZE) {
      toast.push({ title: "File too large (max 10 MB)", variant: "error" });
      return;
    }
    if (side === "front") setFrontFile(file);
    else setBackFile(file);
  }

  async function submitMultipart() {
    if (!frontFile || !backFile) {
      toast.push({
        title: "Both front and back POD images are required",
        variant: "warning",
      });
      return;
    }

    setBusy(true);
    const fd = new FormData();
    fd.append("type", "POD");
    fd.append("front", frontFile);
    fd.append("back", backFile);

    const res = await fetch(postUrl, { method: "POST", body: fd });
    setBusy(false);

    const data = await readJsonBody(res);
    if (!res.ok) {
      reportApiFailure(res, data, { toast, fallback: "POD upload failed" });
      return;
    }

    showSuccess(toast, "POD uploaded", "Front and back images submitted for verification.");
    setFrontFile(null);
    setBackFile(null);
    if (frontRef.current) frontRef.current.value = "";
    if (backRef.current) backRef.current.value = "";
    router.refresh();
  }

  async function submitUploadcare() {
    if (!frontUuid || !backUuid) {
      toast.push({
        title: "Both front and back POD images are required",
        variant: "warning",
      });
      return;
    }
    setBusy(true);
    const result = await registerPodFromUploadcare(tripId, {
      frontFileUuid: frontUuid,
      backFileUuid: backUuid,
      frontFileName: frontName ?? undefined,
      backFileName: backName ?? undefined,
      url: postUrl,
    });
    setBusy(false);
    if (!result.ok) {
      toast.push({ title: result.message, variant: "error" });
      return;
    }
    showSuccess(toast, "POD uploaded", "Front and back images submitted for verification.");
    setFrontUuid(null);
    setBackUuid(null);
    setFrontName(null);
    setBackName(null);
    router.refresh();
  }

  function submit() {
    if (!uploadEnabled) return;
    if (uploadcareEnabled) void submitUploadcare();
    else void submitMultipart();
  }

  const inputClass = alwaysCamera ? "environment" : undefined;
  const frontReady = uploadcareEnabled ? Boolean(frontUuid) : Boolean(frontFile);
  const backReady = uploadcareEnabled ? Boolean(backUuid) : Boolean(backFile);

  return (
    <div
      className={cn(
        "space-y-4 rounded-xl",
        !uploadEnabled && "opacity-75 pointer-events-none select-none"
      )}
      aria-disabled={!uploadEnabled}
    >
      {!uploadEnabled && (
        <p className="text-sm text-amber-800 bg-amber-50 border border-amber-200/80 rounded-lg px-3 py-2 pointer-events-auto">
          {lockedMessage}
        </p>
      )}
      <p className="text-sm text-slate-600">
        Upload clear photos of both sides of the POD — front and back are required.
      </p>

      <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
        {uploadcareEnabled ? (
          <>
            <PodUploadcareSide
              label="Front of POD"
              ready={frontReady}
              readyLabel={frontName ?? "Front uploaded"}
              disabled={!uploadEnabled}
              onRegistered={(uuid, name) => {
                setFrontUuid(uuid);
                setFrontName(name);
              }}
            />
            <PodUploadcareSide
              label="Back of POD"
              ready={backReady}
              readyLabel={backName ?? "Back uploaded"}
              disabled={!uploadEnabled}
              onRegistered={(uuid, name) => {
                setBackUuid(uuid);
                setBackName(name);
              }}
            />
          </>
        ) : (
          <>
            <PodSidePicker
              label="Front of POD"
              file={frontFile}
              inputRef={frontRef}
              capture={inputClass}
              disabled={!uploadEnabled}
              onChange={(e) => onPick("front", e)}
            />
            <PodSidePicker
              label="Back of POD"
              file={backFile}
              inputRef={backRef}
              capture={inputClass}
              disabled={!uploadEnabled}
              onChange={(e) => onPick("back", e)}
            />
          </>
        )}
      </div>

      <Button
        type="button"
        className="w-full sm:w-auto pointer-events-auto"
        onClick={submit}
        disabled={busy || !uploadEnabled || !frontReady || !backReady}
      >
        {busy ? (
          <>
            <Loader2 className="h-4 w-4 mr-2 animate-spin" /> Uploading…
          </>
        ) : (
          <>
            <UploadCloud className="h-4 w-4 mr-2" /> Submit POD (front + back)
          </>
        )}
      </Button>
    </div>
  );
}

function PodUploadcareSide({
  label,
  ready,
  readyLabel,
  disabled,
  onRegistered,
}: {
  label: string;
  ready: boolean;
  readyLabel: string;
  disabled?: boolean;
  onRegistered: (uuid: string, name: string | null) => void;
}) {
  return (
    <div className="rounded-xl border border-slate-200 p-4 space-y-2">
      <p className="text-sm font-medium text-slate-900">{label}</p>
      {ready ? (
        <p className="text-xs text-green-700 flex items-center gap-1">
          <CheckCircle2 className="h-3.5 w-3.5" /> {readyLabel}
        </p>
      ) : (
        <DocumentUploader
          documentType="POD"
          imagesOnly
          mode="upload-only"
          disabled={disabled}
          onUploaded={async (file) => {
            onRegistered(file.fileUuid, file.fileName);
          }}
        />
      )}
    </div>
  );
}

function PodSidePicker({
  label,
  file,
  inputRef,
  capture,
  disabled,
  onChange,
}: {
  label: string;
  file: File | null;
  inputRef: React.RefObject<HTMLInputElement>;
  capture?: boolean | "user" | "environment";
  disabled?: boolean;
  onChange: (e: React.ChangeEvent<HTMLInputElement>) => void;
}) {
  return (
    <div className="rounded-xl border border-slate-200 p-4 space-y-2">
      <p className="text-sm font-medium text-slate-900">{label}</p>
      <input
        ref={inputRef}
        type="file"
        accept="image/*"
        capture={capture}
        className="hidden"
        disabled={disabled}
        onChange={onChange}
      />
      <Button
        type="button"
        variant="outline"
        className="w-full"
        disabled={disabled}
        onClick={() => inputRef.current?.click()}
      >
        <Camera className="h-4 w-4 mr-2" />
        {file ? "Change photo" : "Choose photo"}
      </Button>
      {file && (
        <p className="text-xs text-green-700 flex items-center gap-1">
          <CheckCircle2 className="h-3.5 w-3.5" /> {file.name}
        </p>
      )}
    </div>
  );
}