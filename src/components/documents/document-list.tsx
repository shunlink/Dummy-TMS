"use client";

import { ExternalLink, FileText, Trash2 } from "lucide-react";
import { cn } from "@/lib/utils";

export type DocumentListItem = {
  id: string;
  type: string;
  url: string;
  name: string | null;
  mimeType?: string | null;
  createdAt?: string;
};

function isPdf(mime?: string | null, name?: string | null) {
  const m = (mime ?? "").toLowerCase();
  if (m === "application/pdf") return true;
  const n = (name ?? "").toLowerCase();
  return n.endsWith(".pdf");
}

function isImage(mime?: string | null, name?: string | null) {
  const m = (mime ?? "").toLowerCase();
  if (m.startsWith("image/")) return true;
  const n = (name ?? "").toLowerCase();
  return [".jpg", ".jpeg", ".png", ".webp"].some((ext) => n.endsWith(ext));
}

export function DocumentList({
  documents,
  allowDelete = true,
  readOnly = false,
  busy,
  onDelete,
  className,
  showTypeBadge = true,
}: {
  documents: DocumentListItem[];
  allowDelete?: boolean;
  readOnly?: boolean;
  busy?: boolean;
  onDelete?: (id: string) => void;
  className?: string;
  showTypeBadge?: boolean;
}) {
  if (documents.length === 0) {
    return <p className={cn("text-sm text-slate-400", className)}>No documents uploaded yet.</p>;
  }

  return (
    <div className={cn("space-y-2", className)}>
      {documents.map((d) => (
        <div
          key={d.id}
          className="flex flex-col sm:flex-row sm:items-center gap-2 border rounded-md px-3 py-2 bg-white"
        >
          <div className="flex items-start gap-2 min-w-0 flex-1">
            {showTypeBadge && (
              <span className="text-xs px-2 py-0.5 rounded-full bg-slate-100 text-slate-600 shrink-0">
                {d.type.replace(/_/g, " ")}
              </span>
            )}
            <div className="min-w-0 flex-1 space-y-2">
              {isImage(d.mimeType, d.name) && (
                <a href={d.url} target="_blank" rel="noopener noreferrer" className="block">
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img
                    src={d.url}
                    alt={d.name ?? "Document preview"}
                    className="max-h-36 rounded border border-slate-100 object-contain"
                  />
                </a>
              )}
              <a
                href={d.url}
                target="_blank"
                rel="noopener noreferrer"
                className="text-sm text-blue-600 hover:underline inline-flex items-center gap-1 truncate"
              >
                {isPdf(d.mimeType, d.name) ? (
                  <FileText className="h-3.5 w-3.5 shrink-0" />
                ) : (
                  <ExternalLink className="h-3.5 w-3.5 shrink-0" />
                )}
                {d.name ?? (isPdf(d.mimeType, d.name) ? "Open PDF" : "View file")}
              </a>
            </div>
          </div>
          {allowDelete && !readOnly && onDelete && (
            <button
              type="button"
              onClick={() => onDelete(d.id)}
              disabled={busy}
              className="text-sm text-red-600 hover:underline disabled:opacity-50 shrink-0 inline-flex items-center gap-1"
            >
              <Trash2 className="h-3.5 w-3.5" />
              Delete
            </button>
          )}
        </div>
      ))}
    </div>
  );
}