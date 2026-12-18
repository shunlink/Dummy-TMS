import { documentFileUrls } from "../document-urls";

export type DocumentListApiItem = {
  id: string;
  type: string;
  fileName: string | null;
  mimeType: string | null;
  sizeBytes: number | null;
  cdnUrl: string;
  previewUrl: string;
  downloadUrl: string;
  name: string | null;
  url: string;
  createdAt: Date;
};

export function presentDocumentAttachment(row: {
  id: string;
  documentType: string;
  title: string | null;
  createdAt: Date;
  file: {
    url: string;
    fileName: string | null;
    mimeType: string | null;
    sizeBytes: number | null;
  };
}): DocumentListApiItem {
  const urls = documentFileUrls(row.id);
  const fileName = row.title ?? row.file.fileName;
  return {
    id: row.id,
    type: row.documentType,
    fileName,
    mimeType: row.file.mimeType,
    sizeBytes: row.file.sizeBytes,
    cdnUrl: row.file.url,
    previewUrl: urls.previewUrl,
    downloadUrl: urls.downloadUrl,
    name: fileName,
    url: urls.previewUrl,
    createdAt: row.createdAt,
  };
}