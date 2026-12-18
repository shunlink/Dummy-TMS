/** Provider-agnostic document blob metadata (maps to StoredFile). */
export type StorageProviderId = "local" | "s3" | "uploadcare";

export type StoredBlobInput = {
  provider: StorageProviderId;
  storageKey: string;
  cdnUrl: string;
  fileName: string;
  mimeType: string;
  sizeBytes: number;
  fileUuid?: string | null;
};

export type UploadAuthToken = {
  publicKey: string;
  secureSignature: string;
  secureExpire: string;
};

export type UploadBufferInput = {
  buffer: Buffer;
  fileName: string;
  mimeType: string;
  /** `auto` = Uploadcare auto-store; `1` / `true` = permanent store. */
  store?: "auto" | "1" | boolean;
};

export type UploadBufferResult = {
  provider: "uploadcare";
  fileUuid: string;
  cdnUrl: string;
  fileName: string;
  mimeType: string;
  sizeBytes: number;
};

export interface DocumentStorageAdapter {
  readonly provider: StorageProviderId;
  mintUploadAuth(): UploadAuthToken;
  uploadBuffer(input: UploadBufferInput): Promise<UploadBufferResult>;
  /** Verify remote metadata (`@uploadcare/rest-client` fileInfo). */
  getFileInfo(fileUuid: string): Promise<{
    fileUuid: string;
    cdnUrl: string;
    fileName: string;
    mimeType: string;
    sizeBytes: number;
  }>;
  verifyRemoteFile(fileUuid: string): Promise<{
    fileUuid: string;
    cdnUrl: string;
    fileName: string;
    mimeType: string;
    sizeBytes: number;
  }>;
  deleteRemoteFile(fileUuid: string): Promise<void>;
}