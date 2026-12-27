import type { FileStorage } from "@efkit/storage";
import type * as Multipart from "effect/http/Multipart";
import type * as Stream from "effect/Stream";

export interface UploadLimits {
  readonly maxFiles?: number;
  readonly maxFileSize?: number;
  readonly maxParts?: number;
  readonly maxFieldSize?: number;
  readonly maxTotalSize?: number;
  readonly allowedMimeTypes?: readonly string[];
}

/** @typeParam R - The Effect services required by the file storage backend. */
export interface MultipartUploadOptions<R> {
  readonly parts: Stream.Stream<Multipart.Part, Multipart.MultipartError>;
  readonly storage: FileStorage<R>;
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
