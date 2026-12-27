import * as Cause from "effect/Cause";
import * as Deferred from "effect/Deferred";
import * as Effect from "effect/Effect";
import * as Equal from "effect/Equal";
import * as Exit from "effect/Exit";
import * as Fiber from "effect/Fiber";
import * as Scope from "effect/Scope";

/** The same underlying failure, ignoring the annotations a stage adds as the cause travels. */
function sameFailure(first: Cause.Reason<unknown>, second: Cause.Reason<unknown> | undefined) {
  if (first._tag !== second?._tag) {
    return false;
  }
  if (Cause.isFailReason(first) && Cause.isFailReason(second)) {
    return Equal.equals(first.error, second.error);
  }
  return Equal.equals(first, second);
}

export class ApplicationBackgroundWork {
  readonly #scope = Scope.makeUnsafe("sequential");
  readonly #failure = Deferred.makeUnsafe<never, unknown>();
  readonly #fibers: { readonly fiber: Fiber.Fiber<void, unknown>; readonly identity: object }[] =
    [];
  #failureSource: object | undefined;

  /** `skip` reports that this process only runs commands, so serving work does not start. */
  constructor(private readonly skip: () => boolean = () => false) {}

  start<E, R>(
    acquire: Effect.Effect<Effect.Effect<void, E, R>, E, R | Scope.Scope>,
  ): Effect.Effect<void, E, R> {
    if (this.skip()) {
      return Effect.void;
    }
    return Effect.uninterruptibleMask((restore) =>
      Effect.gen({ self: this }, function* () {
        const ready = Deferred.makeUnsafe<void, E>();
        const identity = {};
        const worker = Effect.scoped(
          Effect.gen(function* () {
            const run = yield* acquire;
            yield* Deferred.succeed(ready, undefined);
            yield* run;
          }),
        ).pipe(
          Effect.onExit((exit) =>
            Exit.isFailure(exit)
              ? Effect.andThen(
                  Deferred.failCause(ready, exit.cause),
                  Effect.andThen(
                    Effect.sync(() => {
                      this.#failureSource ??= identity;
                    }),
                    Deferred.failCause(this.#failure, exit.cause),
                  ),
                )
              : Effect.void,
          ),
        );
        const fiber = yield* Effect.forkIn(worker, this.#scope);
        this.#fibers.push({ fiber, identity });
        yield* restore(Deferred.await(ready));
      }),
    );
  }

  supervise<E, R>(execution: Effect.Effect<void, E, R>): Effect.Effect<void, unknown, R> {
    return Effect.gen({ self: this }, function* () {
      yield* this.watch(execution);
      let count = -1;
      while (count !== this.#fibers.length) {
        count = this.#fibers.length;
        yield* Fiber.joinAll(this.#fibers.slice(0, count).map((entry) => entry.fiber));
      }
    });
  }

  watch<A, E, R>(effect: Effect.Effect<A, E, R>): Effect.Effect<A, unknown, R> {
    return Effect.raceFirst(effect, Deferred.await(this.#failure));
  }

  close(reported?: Cause.Cause<unknown>): Effect.Effect<void, unknown> {
    return Effect.gen({ self: this }, function* () {
      const active = this.#fibers.filter(({ fiber }) => fiber.pollUnsafe() === undefined);
      const closed = yield* Effect.exit(Scope.close(this.#scope, Exit.void));
      let failure: Cause.Cause<unknown> = Exit.isFailure(closed) ? closed.cause : Cause.empty;
      const exits = yield* Fiber.awaitAll(active.map(({ fiber }) => fiber));
      for (const [index, exit] of exits.entries()) {
        const reasons = Exit.isFailure(exit)
          ? exit.cause.reasons.filter((reason) => reason._tag !== "Interrupt")
          : [];
        const previous = reported?.reasons.filter((reason) => reason._tag !== "Interrupt");
        if (
          Exit.isFailure(exit) &&
          !Cause.hasInterruptsOnly(exit.cause) &&
          !(
            previous &&
            active[index]?.identity === this.#failureSource &&
            reasons.length === previous.length &&
            reasons.every((reason, index) => sameFailure(reason, previous[index]))
          )
        ) {
          failure = Cause.combine(failure, exit.cause);
        }
      }
      if (failure.reasons.length) {
        return yield* Effect.failCause(failure);
      }
    });
  }
}
