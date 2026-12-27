import * as Effect from "effect/Effect";
import * as Scope from "effect/Scope";
import * as Stream from "effect/Stream";
import type { UploadStorage } from "../types/upload-storage.js";
import type { SavedUpload, UploadContext } from "../types/upload.js";

/** The storage handler of `UploadLifecycle`: it saves the file's bytes under the selected name. */
export class UploadStorageHandler {
  constructor(private readonly storage: UploadStorage<unknown>) {}

  *handle(context: UploadContext) {
    const { storage } = this;
    const { field, contentType, content } = context.input;
    let size = 0;
    const counted = Stream.tap(content, (chunk) =>
      Effect.sync(() => {
        size += chunk.byteLength;
      }),
    );
    const key = yield* storage
      .saveNamed(counted, context.name)
      .pipe(Effect.provideService(Scope.Scope, context.scope));
    return { key, name: context.name, field, contentType, size } satisfies SavedUpload;
  }
}
