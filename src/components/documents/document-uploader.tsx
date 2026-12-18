"use client";

import dynamic from "next/dynamic";
import { useCallback, useId, useState } from "react";
import type { OutputCollectionState } from "@uploadcare/file-uploader";
import "@uploadcare/react-uploader/core.css";
import { Loader2 } from "lucide-react";

import {
  clientValidateFileMeta,
  registerUploadedDocument,
  UPLOADCARE_ACCEPT,
  UPLOADCARE_MAX_BYTES,
  type RegisteredDocument,
} from "@/lib/document-upload-client";
import { isUploadcareClientEnabled, uploadcarePublicKeyClient } from "@/lib/uploadcare-client";
import { useUploadcareAuth } from "@/hooks/use-uploadcare-auth";
import { cn } from "@/lib/utils";

const FileUploaderMinimal = dynamic(
  () => import("@uploadcare/react-uploader/next").then((m) => m.FileUploaderMinimal),
  {
    ssr: false,
    loading: () => (
      <span className="inline-flex items-center gap-2 text-sm text-slate-500">
        <Loader2 className="h-4 w-4 animate-spin" />
        Loading uploader…
      </span>
    ),
  }
);

export type DocumentUploaderProps = {
  documentType: string;
  entityType?: string;
  entityId?: string;
  registerUrl?: string;
  replaceExisting?: boolean;
  disabled?: boolean;
  className?: string;
  /** Restrict to images only (e.g. POD). */
  imagesOnly?: boolean;
  /**
   * When `upload-only`, finishes after Uploadcare CDN upload (no TMS registration).
   * Use for multi-file flows like dual-sided POD.
   */
  mode?: "register" | "upload-only";
  onUploaded?: (file: { fileUuid: string; fileName: string; mimeType: string }) => void | Promise<void>;
  onRegistered?: (doc: RegisteredDocument) => void | Promise<void>;
  onError?: (message: string) => void;
};

export function DocumentUploader({
  documentType,
  entityType,
  entityId,
  registerUrl,
  replaceExisting,
  disabled,
  className,
  imagesOnly = false,
  mode = "register",
  onUploaded,
  onRegistered,
  onError,
}: DocumentUploaderProps) {
  const ctxName = useId().replace(/:/g, "");
  const pubkey = uploadcarePublicKeyClient();
  const { auth, loading: authLoading, refresh } = useUploadcareAuth();
  const [registering, setRegistering] = useState(false);

  const onCommonUploadSuccess = useCallback(
    async (detail: OutputCollectionState<"success">) => {
      const entry = detail.successEntries[0];
      if (!entry?.uuid) return;

      const check = clientValidateFileMeta({
        name: entry.name,
        size: entry.size,
        mimeType: entry.mimeType,
      });
      if (!check.ok) {
        onError?.(check.message);
        return;
      }

      if (mode === "upload-only") {
        await onUploaded?.({
          fileUuid: entry.uuid,
          fileName: entry.name,
          mimeType: entry.mimeType,
        });
        return;
      }

      setRegistering(true);
      try {
        const result = await registerUploadedDocument({
          url: registerUrl,
          documentType,
          fileUuid: entry.uuid,
          fileName: entry.name,
          entityType,
          entityId,
          replaceExisting,
        });
        if (!result.ok) {
          onError?.(result.message);
          return;
        }
        await onRegistered?.(result.doc);
      } finally {
        setRegistering(false);
      }
    },
    [
      documentType,
      entityId,
      entityType,
      mode,
      onError,
      onRegistered,
      onUploaded,
      registerUrl,
      replaceExisting,
    ]
  );

  if (!isUploadcareClientEnabled() || !pubkey) {
    return null;
  }

  const ready = Boolean(auth?.secureSignature && auth.secureExpire);
  const blocked = disabled || authLoading || registering || !ready;

  return (
    <div className={cn("space-y-1", className)}>
      {!ready && !authLoading && (
        <button
          type="button"
          className="text-xs text-blue-600 hover:underline"
          onClick={() => void refresh()}
        >
          Retry secure upload setup
        </button>
      )}
      <div className={cn(blocked && "pointer-events-none opacity-60")}>
        <FileUploaderMinimal
          ctxName={ctxName}
          pubkey={pubkey}
          secureSignature={auth?.secureSignature}
          secureExpire={auth?.secureExpire}
          sourceList={imagesOnly ? "local, camera" : "local"}
          multiple={false}
          maxLocalFileSizeBytes={UPLOADCARE_MAX_BYTES}
          imgOnly={imagesOnly}
          accept={imagesOnly ? "image/*" : UPLOADCARE_ACCEPT}
          onCommonUploadSuccess={onCommonUploadSuccess}
          onAuthTokenError={() => void refresh()}
        />
      </div>
      {registering && (
        <p className="text-xs text-slate-500 flex items-center gap-1">
          <Loader2 className="h-3 w-3 animate-spin" />
          Saving document…
        </p>
      )}
    </div>
  );
}

export function useDocumentUploadAvailable(): boolean {
  return isUploadcareClientEnabled();
}