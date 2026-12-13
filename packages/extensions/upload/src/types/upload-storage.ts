import type { FileStorage } from "@efkit/storage";
import type { Effect, Scope, Stream } from "effect";

/**
 * A storage adapter that receives the name the upload selected. `save` stores a
 * stream under a name of the adapter's choosing; `saveNamed` stores it under
 * the selected name, which is untrusted input and never a filesystem path.
 */
export interface UploadStorage<R = never> extends FileStorage<R> {
  saveNamed(
    stream: Stream.Stream<Uint8Array, unknown>,
    name: string,
  ): Effect.Effect<string, unknown, Scope.Scope | R>;
}
