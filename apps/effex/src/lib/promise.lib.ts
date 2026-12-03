import { Effect, Schema } from "effect";

class PromiseFailed extends Schema.TaggedError<PromiseFailed>()("PromiseFailed", {
  message: Schema.String,
  cause: Schema.Defect(),
}) {}

export function fromPromise<A>(work: () => Promise<A>): Effect.Effect<A, Error> {
  return Effect.tryPromise({
    try: () => work(),
    catch: (cause) =>
      new PromiseFailed({
        message: cause instanceof Error ? cause.message : String(cause),
        cause: cause instanceof Error && cause.cause !== undefined ? cause.cause : cause,
      }),
  });
}
