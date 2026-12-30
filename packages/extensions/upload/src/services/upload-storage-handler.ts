import * as Effect from "effect/Effect";
import * as Scope from "effect/Scope";
import * as Stream from "effect/Stream";
import type { UploadStorage } from "../types/upload-storage.js";
import type { UploadContext } from "../types/upload.js";

/** The storage handler of `UploadLifecycle`: it saves every file under its selected name. */
export class UploadStorageHandler {
  constructor(private readonly storage: UploadStorage<unknown>) {}

  *handle(context: UploadContext) {
    const { storage } = this;
    for (const file of context.files) {
      let size = 0;
      const counted = Stream.tap(file.content, (chunk) =>
        Effect.sync(() => {
          size += chunk.byteLength;
        }),
      );
      const key = yield* storage
        .saveNamed(counted, file.name)
        .pipe(Effect.provideService(Scope.Scope, context.scope));
      file.key = key;
      file.size = size;
    }
    return context.files;
  }
}
