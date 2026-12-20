import { Cause, Effect, Scope, Stream } from "effect";

type Close = () => Promise<IteratorResult<unknown>>;

/** Owns the pull scopes after the RPC dispatch has finished. */
export class SubscriptionSources {
  readonly #active = new Set<Close>();
  #disposed = false;

  constructor(scope: Scope.Scope) {
    Effect.runSync(
      Scope.addFinalizer(
        scope,
        Effect.promise(async () => {
          this.#disposed = true;
          await Promise.allSettled(Array.from(this.#active, (close) => close()));
        }),
      ),
    );
  }

  open(
    source: Stream.Stream<unknown, unknown>,
    signal: AbortSignal | undefined,
    report: (cause: Cause.Cause<unknown>) => Promise<unknown>,
  ): AsyncIterableIterator<unknown> {
    let failure: Cause.Cause<unknown> | undefined;
    const iterator = Stream.toAsyncIterable(
      source.pipe(
        Stream.tapCause((cause) =>
          Effect.sync(() => {
            failure = cause;
          }),
        ),
      ),
    )[Symbol.asyncIterator]();
    let closing: Promise<IteratorResult<unknown>> | undefined;
    const detach = () => {
      this.#active.delete(close);
      signal?.removeEventListener("abort", abort);
    };
    const close = () =>
      (closing ??= Promise.resolve()
        .then(() => iterator.return!())
        .finally(detach));
    const abort = () => {
      void close().catch(() => {});
    };
    this.#active.add(close);
    signal?.addEventListener("abort", abort, { once: true });
    if (signal?.aborted || this.#disposed) {
      abort();
    }
    return {
      [Symbol.asyncIterator]() {
        return this;
      },
      async next() {
        if (closing) {
          return closing;
        }
        try {
          const result = await iterator.next();
          if (closing) {
            return closing;
          }
          if (result.done) {
            detach();
          }
          return result;
        } catch (error) {
          // The Effect iterator has already unwound its scope before rejecting.
          detach();
          const cause = failure ?? Cause.die(error);
          if (failure && Cause.hasInterruptsOnly(cause)) {
            return { done: true, value: undefined };
          }
          await report(cause);
          // Do not give GraphQL a producer-supplied GraphQLError or its extensions.
          throw new Error("GraphQL subscription failed");
        }
      },
      return: close,
    };
  }
}
