import type * as Effect from "effect/Effect";

/** Runs work as one DI operation for request providers. */
export abstract class OperationScope {
  /**
   * Runs `effect` as one operation: request providers resolve once and
   * release when it ends. An active operation is reused.
   */
  abstract run<A, E, R>(effect: Effect.Effect<A, E, R>): Effect.Effect<A, E, R>;
}
