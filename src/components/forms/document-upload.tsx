"use client";

import { useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { Button } from "@/components/ui/button";

import { readJsonBody, reportApiFailure } from "@/lib/api-client";
import { useToast } from "@/components/toast";
import {
  DocumentUploader,
  useDocumentUploadAvailable,
} from "@/components/documents/document-uploader";
import { DocumentList } from "@/components/documents/document-list";

type Doc = {
  id: string;
  type: string;
  url: string;
  name: string | null;
  mimeType?: string | null;
  createdAt: string;
};

const DOC_TYPES: [string, string][] = [
  ["LR", "LR (Lorry Receipt)"],
  ["EWAY_BILL", "E-way Bill"],
  ["POD", "POD (Proof of Delivery)"],
  ["DELIVERY_CHALLAN", "Delivery Challan"],
  ["GATE_PASS", "Gate Pass"],
  ["INVOICE", "Invoice"],
  ["OTHER", "Other"],
];

export default function DocumentUpload({
  tripId,
  documents,
  allowedTypes,
  allowDelete = true,
}: {
  tripId: string;
  documents: Doc[];
  allowedTypes?: string[];
  allowDelete?: boolean;
}) {
  const toast = useToast();
  const router = useRouter();
  const uploadcareEnabled = useDocumentUploadAvailable();
  const fileRef = useRef<HTMLInputElement>(null);
  const types = allowedTypes
    ? DOC_TYPES.filter(([v]) => allowedTypes.includes(v))
    : DOC_TYPES;
  const [type, setType] = useState(types[0]?.[0] ?? "LR");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  async function upload(e: React.FormEvent) {
    e.preventDefault();
    const file = fileRef.current?.files?.[0];
    if (!file) {
      setError("Choose a file to upload");
      return;
    }
    setError("");
    setBusy(true);
    const fd = new FormData();
    fd.append("file", file);
    fd.append("type", type);
    const res = await fetch(`/api/trips/${tripId}/documents`, {
      method: "POST",
      body: fd,
    });
    setBusy(false);
    const data = await readJsonBody(res);
    if (!res.ok) {
      reportApiFailure(res, data, { toast, setError, fallback: "Upload failed" });
      return;
    }
    if (fileRef.current) fileRef.current.value = "";
    router.refresh();
  }

  async function remove(id: string) {
    setBusy(true);
    await fetch(`/api/documents/${id}`, { method: "DELETE" });
    setBusy(false);
    router.refresh();
  }

  return (
    <div>
      <form onSubmit={upload} className="flex flex-wrap items-end gap-3 mb-4">
        <div>
          <label className="block text-sm font-medium text-slate-700 mb-1">Document Type</label>
          <select
            className="border rounded-md px-3 py-2 text-sm bg-white"
            value={type}
            onChange={(e) => setType(e.target.value)}
          >
            {types.map(([v, l]) => (
              <option key={v} value={v}>{l}</option>
            ))}
          </select>
        </div>
        {!uploadcareEnabled && (
          <div>
            <label className="block text-sm font-medium text-slate-700 mb-1">File (max 10 MB)</label>
            <input ref={fileRef} type="file" className="text-sm" accept=".pdf,.jpg,.jpeg,.png,.webp" />
          </div>
        )}
        {!uploadcareEnabled && (
          <Button type="submit" disabled={busy}>
            {busy ? "Uploading..." : "Upload"}
          </Button>
        )}
      </form>

      {uploadcareEnabled && (
        <DocumentUploader
          documentType={type}
          registerUrl={`/api/trips/${encodeURIComponent(tripId)}/documents`}
          disabled={busy}
          className="mb-4"
          onError={(msg) => {
            setError(msg);
            toast.push({ title: msg, variant: "error" });
          }}
          onRegistered={async () => {
            toast.push({ title: "Document uploaded", variant: "success" });
            router.refresh();
          }}
        />
      )}

      {error && <p className="text-sm text-red-600 mb-3">{error}</p>}

      <DocumentList
        documents={documents}
        allowDelete={allowDelete}
        busy={busy}
        onDelete={(id) => void remove(id)}
      />
    </div>
  );
}
