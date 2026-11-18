import type { Effect, Scope, Stream } from "effect";

export abstract class UploadStorage<R = never> {
  abstract save(
    stream: Stream.Stream<Uint8Array, unknown>,
  ): Effect.Effect<string, unknown, Scope.Scope | R>;
}
