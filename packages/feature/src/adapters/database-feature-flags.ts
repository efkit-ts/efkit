import type { InvocationResult } from "@efkit/core/contracts";
import { invoke } from "@efkit/core";
import { Cause, Duration, Effect, Exit } from "effect";
import { FeatureFlagAdapter } from "../contracts/abstracts/feature-flag-adapter.js";

type Flags = Readonly<Record<string, boolean | string>>;

export interface DatabaseFeatureFlagsOptions {
  /**
   * The flag rows, read with the application's ORM: a key, then a boolean or a branch name.
   * It may answer a record, a Promise, an Effect or a generator.
   */
  readonly load: () => InvocationResult<Flags>;
  /** How long the rows stay valid. The default loads once. */
  readonly refresh?: Duration.Input | undefined;
}

function checked(record: unknown): ReadonlyMap<string, boolean | string> {
  if (typeof record !== "object" || record === null || Array.isArray(record)) {
    throw new TypeError(
      "databaseFeatureFlags load must answer a record of booleans and branch names",
    );
  }
  const flags = new Map<string, boolean | string>();
  for (const [key, value] of Object.entries(record)) {
    if (typeof value !== "boolean" && typeof value !== "string") {
      throw new TypeError(`flag "${key}" is not a boolean or a branch name`);
    }
    flags.set(key, value);
  }
  return flags;
}

function millis(refresh: Duration.Input): number {
  let value = 0;
  try {
    value = Duration.toMillis(refresh);
  } catch {
    // An input that names no duration is rejected below.
  }
  if (!Number.isFinite(value) || value <= 0) {
    throw new TypeError("databaseFeatureFlags refresh must be a positive duration");
  }
  return value;
}

/**
 * The flags of its `load`. An evaluation never waits for a query: it answers from the flags it
 * holds, and the first evaluation, then each one after `refresh` has elapsed, reads again in the
 * background.
 */
class DatabaseFeatureFlags extends FeatureFlagAdapter {
  readonly #load: () => InvocationResult<Flags>;
  readonly #refresh: number | undefined;
  #flags: ReadonlyMap<string, boolean | string> = new Map();
  #readAt: number | undefined;
  #reading = false;

  constructor(load: () => InvocationResult<Flags>, refresh: number | undefined) {
    super();
    this.#load = load;
    this.#refresh = refresh;
  }

  override evaluate(key: string): Effect.Effect<boolean | string | undefined> {
    return Effect.gen({ self: this }, function* () {
      const now = Date.now();
      const elapsed = this.#readAt === undefined ? 0 : now - this.#readAt;
      const expired = this.#refresh !== undefined && elapsed >= this.#refresh;
      if (!this.#reading && (this.#readAt === undefined || expired)) {
        this.#reading = true;
        // The read runs in the background, with the services of the evaluation that started it.
        const context = yield* Effect.context<never>();
        void Effect.runPromiseWith(context)(this.#reload()).catch(() => undefined);
      }
      return this.#flags.get(key);
    });
  }

  #reload(): Effect.Effect<void> {
    return Effect.gen({ self: this }, function* () {
      const exit = yield* Effect.exit(
        Effect.gen({ self: this }, function* () {
          return checked(
            yield* invoke(
              (): InvocationResult<unknown> => this.#load() as InvocationResult<unknown>,
            ) as Effect.Effect<Flags, unknown>,
          );
        }),
      );
      this.#reading = false;
      if (Exit.isSuccess(exit)) {
        this.#flags = exit.value;
        this.#readAt = Date.now();
        return;
      }
      // A failed refresh keeps its flags and waits another interval. A failed first read, or an
      // invalid record, is tried again by the next evaluation.
      if (this.#readAt !== undefined) {
        this.#readAt = Date.now();
      }
      if (!Cause.hasInterruptsOnly(exit.cause)) {
        const failure = Cause.squash(exit.cause);
        yield* Effect.logWarning("Feature flags were not read").pipe(
          Effect.annotateLogs({
            reason: failure instanceof Error ? failure.message : String(failure),
          }),
        );
      }
    });
  }
}

/**
 * An adapter that keeps the flags of `load`: the application's ORM, or anything that answers a
 * record of a key and a boolean or a branch name. The first evaluation starts the first read in
 * the background, so the operations until it answers select the default branch.
 *
 * @example
 * UseFeatureFlags({
 *   adapter: databaseFeatureFlags({
 *     load: () => Object.fromEntries(rows.map(({ key, value }) => [key, value])),
 *     refresh: "1 minute",
 *   }),
 * });
 */
export function databaseFeatureFlags(options: DatabaseFeatureFlagsOptions): FeatureFlagAdapter {
  const { load, refresh } = options ?? {};
  if (typeof load !== "function") {
    throw new TypeError("databaseFeatureFlags requires a load function");
  }
  return new DatabaseFeatureFlags(load, refresh === undefined ? undefined : millis(refresh));
}
