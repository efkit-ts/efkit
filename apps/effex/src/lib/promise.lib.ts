import { Effect } from "effect";

export function fromPromise<A>(work: () => Promise<A>): Effect.Effect<A, Error> {
  return Effect.tryPromise({
    try: () => work(),
    catch: (error) => (error instanceof Error ? error : new Error(String(error), { cause: error })),
  });
}
