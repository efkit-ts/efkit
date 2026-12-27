import type * as Multipart from "effect/http/Multipart";
import * as Effect from "effect/Effect";
import * as Sink from "effect/Sink";
import * as Stream from "effect/Stream";
import type { UploadLimits } from "../types/upload.js";
import { UploadRejected } from "../errors/upload-rejected.js";

export function prepareFile(file: Multipart.File, limits: UploadLimits) {
  let size = 0;
  const content = file.content.pipe(
    Stream.mapEffect((chunk) => {
      size += chunk.byteLength;
      return limits.maxFileSize !== undefined && size > limits.maxFileSize
        ? Effect.fail(new UploadRejected({ message: "Upload exceeds maximum file size" }))
        : Effect.succeed(chunk);
    }),
  );
  if (limits.allowedMimeTypes === undefined) {
    return Effect.succeed({ content, detectedMimeType: undefined });
  }
  const allowed = limits.allowedMimeTypes;
  return Effect.gen(function* () {
    const [sample, rest] = yield* Stream.peel(
      content,
      Sink.fold(
        () => ({ chunks: [] as Uint8Array[], length: 0 }),
        (state) => state.length < 4100,
        (state, chunk: Uint8Array) =>
          Effect.sync(() => {
            state.chunks.push(chunk);
            state.length += chunk.byteLength;
            return state;
          }),
      ),
    );
    const bytes = new Uint8Array(Math.min(sample.length, 4100));
    let offset = 0;
    for (const chunk of sample.chunks) {
      const part = chunk.subarray(0, bytes.length - offset);
      bytes.set(part, offset);
      offset += part.byteLength;
      if (offset === bytes.length) {
        break;
      }
    }
    // Keep the detector's original rejection available to the caller.
    // @effect-diagnostics-next-line unknownInEffectCatch:off
    const detected = yield* Effect.tryPromise({
      try: async () => {
        const { fileTypeFromBuffer } = await import("file-type");
        return fileTypeFromBuffer(bytes);
      },
      catch: (error) => error,
    });
    if (!detected || !allowed.includes(detected.mime)) {
      return yield* Effect.fail(new UploadRejected({ message: "Upload file type is not allowed" }));
    }
    return {
      content: Stream.concat(Stream.fromIterable(sample.chunks), rest),
      detectedMimeType: detected.mime,
    };
  });
}
