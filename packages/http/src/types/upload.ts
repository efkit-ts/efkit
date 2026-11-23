import type { Stream } from "effect";
import type { Multipart } from "effect/http";
import type { UploadStorage } from "../contracts/abstracts/upload-storage.js";

export interface UploadLimits {
  readonly maxFiles?: number;
  readonly maxFileSize?: number;
  readonly maxParts?: number;
  readonly maxFieldSize?: number;
  readonly maxTotalSize?: number;
  readonly allowedMimeTypes?: readonly string[];
}

export interface MultipartUploadOptions<R> {
  readonly parts: Stream.Stream<Multipart.Part, Multipart.MultipartError>;
  readonly storage: UploadStorage<R>;
  readonly limits?: UploadLimits;
}

export interface UploadedFile {
  readonly field: string;
  readonly name: string;
  readonly contentType: string;
  readonly detectedMimeType?: string;
  readonly key: string;
}

export interface MultipartUpload {
  readonly fields: Readonly<Record<string, string | readonly string[]>>;
  readonly files: readonly UploadedFile[];
}
