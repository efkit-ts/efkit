import { EntityManager, MikroORM, RequestContext, TransactionContext } from "@mikro-orm/core";
import { Context, Effect } from "effect";
import { defaultConnection } from "../contracts/consts/default-connection.js";
import { connectionKey } from "../runtime/connection-key.js";

type Work<A> = (em: EntityManager) => A | Promise<A>;

function runWork<A>(work: Work<A>, em: EntityManager): Promise<A> {
  return Promise.resolve(work(em)).then((value) => {
    if (
      Effect.isEffect(value) ||
      (typeof value === "object" &&
        value !== null &&
        "next" in value &&
        typeof value.next === "function" &&
        (Symbol.iterator in value || Symbol.asyncIterator in value))
    ) {
      throw new TypeError(
        "MikroORM work must return a value or Promise, not an Effect or generator",
      );
    }
    return value;
  });
}

export class MikroOrmDatabase {
  readonly #pending = new Set<Promise<void>>();
  #closing: Promise<void> | undefined;

  constructor(
    readonly orm: MikroORM,
    readonly name: string = defaultConnection,
    /** Resolves this connection's request-scoped manager in the active operation. */
    readonly requestManager: () => Effect.Effect<EntityManager, unknown> = () =>
      // @effect-diagnostics-next-line globalErrorInEffectFailure:off
      Effect.fail(new Error("MikroOrmDatabase request manager is not initialized")),
  ) {}

  /** The Effect key `UseMikroOrm(options, { name })` registers the connection under. */
  static key(name: string = defaultConnection): Context.Key<never, MikroOrmDatabase> {
    return connectionKey("mikro-orm", name);
  }

  fork<A>(work: Work<A>): Effect.Effect<A, unknown> {
    return this.#run(
      Effect.uninterruptibleMask((restore) =>
        Effect.gen({ self: this }, function* () {
          // @effect-diagnostics-next-line unknownInEffectCatch:off
          const value = yield* Effect.tryPromise({
            try: () => {
              if (TransactionContext.getEntityManager(this.orm.em.name)) {
                throw new Error("Cannot fork inside a MikroORM transaction");
              }
              return RequestContext.create(this.orm.em, () => {
                const em = RequestContext.getEntityManager(this.orm.em.name);
                if (!em) {
                  throw new Error("MikroORM did not create an EntityManager context");
                }
                return runWork(work, em);
              });
            },
            catch: (error) => error,
          });
          yield* restore(Effect.void);
          return value;
        }),
      ),
    );
  }

  transaction<A>(work: Work<A>): Effect.Effect<A, unknown> {
    return this.#run(
      Effect.uninterruptibleMask((restore) =>
        Effect.gen({ self: this }, function* () {
          const em = this.orm.em.fork({ useContext: false, disableContextResolution: true });
          let committed = false;
          return yield* Effect.acquireUseRelease(
            // @effect-diagnostics-next-line unknownInEffectCatch:off
            Effect.tryPromise({
              try: () => {
                if (TransactionContext.getEntityManager(this.orm.em.name)) {
                  throw new Error(
                    "Cannot start an independent MikroORM transaction inside another",
                  );
                }
                return em.begin();
              },
              catch: (error) => error,
            }),
            () =>
              Effect.gen(function* () {
                yield* restore(Effect.void);
                // @effect-diagnostics-next-line unknownInEffectCatch:off
                const value = yield* Effect.tryPromise({
                  try: () => TransactionContext.create(em, () => runWork(work, em)),
                  catch: (error) => error,
                });
                yield* restore(Effect.void);
                // @effect-diagnostics-next-line unknownInEffectCatch:off
                yield* Effect.tryPromise({ try: () => em.commit(), catch: (error) => error });
                committed = true;
                return value;
              }),
            () =>
              committed
                ? Effect.void
                : Effect.orDie(
                    // @effect-diagnostics-next-line unknownInEffectCatch:off
                    Effect.tryPromise({ try: () => em.rollback(), catch: (error) => error }),
                  ),
          );
        }),
      ),
    );
  }

  close(): Promise<void> {
    if (!this.#closing) {
      this.#closing = Promise.all(this.#pending).then(() => this.orm.close());
    }
    return this.#closing;
  }

  #run<A>(effect: Effect.Effect<A, unknown>): Effect.Effect<A, unknown> {
    return Effect.acquireUseRelease(
      // @effect-diagnostics-next-line unknownInEffectCatch:off
      Effect.try({
        try: () => {
          if (this.#closing) {
            throw new Error("MikroORM is shutting down");
          }
          let finish = () => {};
          const pending = new Promise<void>((resolve) => {
            finish = resolve;
          });
          this.#pending.add(pending);
          return () => {
            this.#pending.delete(pending);
            finish();
          };
        },
        catch: (error) => error,
      }),
      () => effect,
      (finish) => Effect.sync(finish),
    );
  }
}
