import type { Token } from "@efkit/core/contracts";
import type { AdapterDefinition } from "@efkit/core/extension";
import { invoke } from "@efkit/core";
import { createToken } from "@efkit/core/extension";
import { Cause, Clock, Duration, Effect, Exit, Option, Predicate, Scope } from "effect";
import type { FeatureFlagLoader, FeatureFlagRow } from "../types/feature.js";
import { FeatureFlagAdapter } from "../contracts/abstracts/feature-flag-adapter.js";

export interface DatabaseFeatureFlagsOptions {
  /** Reads the flag rows: a value, a Promise, an Effect or a generator. */
  readonly load: FeatureFlagLoader;
  /**
   * How long the rows are kept before they are read again, measured with `Clock`. An evaluation
   * answers from the rows it has while it reads. Omitted, the rows are read once.
   */
  readonly refresh?: Duration.Input | undefined;
}

function millis(input: Duration.Input): number {
  // Effect normalizes a NaN number to zero, so it is rejected before parsing.
  const value =
    typeof input === "number" && Number.isNaN(input)
      ? undefined
      : Option.getOrUndefined(Option.map(Duration.fromInput(input), Duration.toMillis));
  if (value === undefined || !(value >= 0)) {
    throw new TypeError("databaseFeatureFlags refresh must be a non-negative duration");
  }
  return value;
}

/**
 * Keeps the rows of its `load`: it reads them once before the application serves and again in
 * the background once `refresh` has elapsed, so an evaluation never waits for a query.
 */
class DatabaseFeatureFlags extends FeatureFlagAdapter {
  #rows: ReadonlyMap<string, boolean | string> = new Map();
  #readAt = Number.NEGATIVE_INFINITY;
  #reading = false;

  constructor(
    private readonly load: FeatureFlagLoader,
    private readonly refresh: number | undefined,
    private readonly scope: Scope.Scope,
    private readonly clock: Clock.Clock,
  ) {
    super();
  }

  start(): Effect.Effect<void, unknown> {
    return this.#read();
  }

  evaluate(key: string): Effect.Effect<boolean | string | undefined> {
    return Effect.suspend(() => {
      const elapsed = this.clock.currentTimeMillisUnsafe() - this.#readAt;
      if (this.refresh === undefined || this.#reading || elapsed < this.refresh) {
        return Effect.succeed(this.#rows.get(key));
      }
      this.#reading = true;
      return Effect.as(Effect.forkIn(this.#reload(), this.scope), this.#rows.get(key));
    });
  }

  #read(): Effect.Effect<void, unknown> {
    return Effect.gen({ self: this }, function* () {
      const rows = yield* invoke(() => this.load()) as Effect.Effect<
        readonly FeatureFlagRow[],
        unknown
      >;
      const loaded = new Map<string, boolean | string>();
      for (const row of rows) {
        const { key, value } = row ?? {};
        if (
          !Predicate.isObject(row) ||
          typeof key !== "string" ||
          !(typeof value === "boolean" || typeof value === "string")
        ) {
          throw new TypeError("A feature flag row is a key with a boolean or a branch name");
        }
        loaded.set(key, value);
      }
      this.#rows = loaded;
      this.#readAt = this.clock.currentTimeMillisUnsafe();
    });
  }

  /** Reads again in the background: a failure keeps the rows and waits another interval. */
  #reload(): Effect.Effect<void> {
    return Effect.gen({ self: this }, function* () {
      const exit = yield* Effect.exit(this.#read());
      this.#reading = false;
      if (Exit.isFailure(exit)) {
        this.#readAt = this.clock.currentTimeMillisUnsafe();
        if (!Cause.hasInterruptsOnly(exit.cause)) {
          const failure = Cause.squash(exit.cause);
          yield* Effect.logWarning("Feature flag rows were not refreshed").pipe(
            Effect.annotateLogs({
              reason: failure instanceof Error ? failure.message : String(failure),
            }),
          );
        }
      }
    });
  }
}

/**
 * A database adapter. `load` reads each flag as a key with a boolean or a branch name, written
 * with the application's ORM. `refresh` names how long the rows are kept before they are read
 * again. `token` names the adapter for injection; one is generated when omitted.
 *
 * @example
 * databaseFeatureFlags({
 *   load: () => orm.find(FeatureFlag).then(toFlags),
 *   refresh: "30 seconds",
 * })
 */
export function databaseFeatureFlags(
  options: DatabaseFeatureFlagsOptions,
  token: Token<FeatureFlagAdapter> = createToken<FeatureFlagAdapter>("feature/database"),
): AdapterDefinition<FeatureFlagAdapter> {
  const { load, refresh } = options ?? {};
  if (typeof load !== "function") {
    throw new TypeError("databaseFeatureFlags requires a load function");
  }
  const interval = refresh === undefined ? undefined : millis(refresh);
  return {
    token,
    provider: {
      token,
      *use() {
        const scope = yield* Effect.scope;
        const clock = yield* Clock.Clock;
        const adapter = new DatabaseFeatureFlags(load, interval, scope, clock);
        yield* adapter.start();
        return adapter;
      },
    },
  };
}
