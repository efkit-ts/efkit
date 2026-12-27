import * as Effect from "effect/Effect";
import * as Multipart from "effect/http/Multipart";
import * as Scope from "effect/Scope";
import * as Stream from "effect/Stream";
import type {
  MultipartUpload,
  MultipartUploadOptions,
  UploadLimits,
  UploadedFile,
} from "../types/upload.js";
import { UploadRejected } from "../errors/upload-rejected.js";
import { prepareFile } from "../upload/prepare-file.js";

function assertLimits(limits: UploadLimits): void {
  for (const key of [
    "maxFiles",
    "maxFileSize",
    "maxParts",
    "maxFieldSize",
    "maxTotalSize",
  ] as const) {
    const value = limits[key];
    if (value !== undefined && (!Number.isSafeInteger(value) || value < 0)) {
      throw new TypeError(`Upload ${key} must be a nonnegative safe integer`);
    }
  }
  if (
    limits.allowedMimeTypes !== undefined &&
    (!Array.isArray(limits.allowedMimeTypes) ||
      limits.allowedMimeTypes.some((mime) => typeof mime !== "string" || !mime))
  ) {
    throw new TypeError("Upload allowedMimeTypes must be an array of MIME types");
  }
}

export class MultipartUploads {
  process<R>(options: MultipartUploadOptions<R>) {
    return Effect.scoped(
      Effect.gen(function* () {
        const limits = options.limits ?? {};
        // Keep validation failures as the original input errors.
        // @effect-diagnostics-next-line unknownInEffectCatch:off
        yield* Effect.try({
          try: () => assertLimits(limits),
          catch: (error) => error,
        });
        const scope = yield* Scope.Scope;
        const fields: Record<string, string | string[]> = Object.create(null);
        const files: UploadedFile[] = [];
        yield* options.parts.pipe(
          Stream.runForEach((part) =>
            Effect.gen(function* () {
              if (part._tag === "Field") {
                const current = fields[part.key];
                if (current === undefined) {
                  fields[part.key] = part.value;
                } else if (Array.isArray(current)) {
                  current.push(part.value);
                } else {
                  fields[part.key] = [current, part.value];
                }
                return;
              }
              if (limits.maxFiles !== undefined && files.length >= limits.maxFiles) {
                return yield* Effect.fail(
                  new UploadRejected({ message: "Upload exceeds maximum file count" }),
                );
              }
              const { content, detectedMimeType } = yield* prepareFile(part, limits);
              const key = yield* options.storage
                .save(content)
                .pipe(Effect.provideService(Scope.Scope, scope));
              files.push({
                field: part.key,
                name: part.name,
                contentType: part.contentType,
                ...(detectedMimeType === undefined ? {} : { detectedMimeType }),
                key,
              });
            }),
          ),
          Effect.provide(
            Multipart.limitsServices({
              maxParts: limits.maxParts,
              maxFieldSize: limits.maxFieldSize,
              maxTotalSize: limits.maxTotalSize,
            }),
          ),
        );
        return { fields, files } satisfies MultipartUpload;
      }),
    );
  }
}
