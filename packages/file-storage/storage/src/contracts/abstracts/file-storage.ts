import type * as Effect from "effect/Effect";
import type * as Scope from "effect/Scope";
import type * as Stream from "effect/Stream";

export abstract class FileStorage<R = never> {
  abstract save(
    stream: Stream.Stream<Uint8Array, unknown>,
  ): Effect.Effect<string, unknown, Scope.Scope | R>;
}
