import * as Cause from "effect/Cause";
import * as Context from "effect/Context";
import * as Effect from "effect/Effect";
import * as Exit from "effect/Exit";
import * as Result from "effect/Result";
import type { LazyGenerator, Token } from "../types/core.js";
import { tokenName } from "../providers/token-name.js";
import { call } from "./call.js";
import { invoke } from "./invoke.js";
import { isLazy } from "./is-lazy.js";
import { LAZY } from "./lazy-brand.js";
import { serviceKeys } from "./service-keys.js";

export interface FactoryHost {
  /** Acquires (if needed) and returns the value for a read token. */
  resolve(token: Token): Effect.Effect<unknown, unknown>;
  /**
   * The value of a token that is already acquired, or undefined when `resolve` has to run.
   * It lets a generator keep stepping without suspending the fiber.
   */
  resolveNow?(token: Token): { readonly value: unknown } | undefined;
  /** The token core manages under this Effect key id, if any. */
  managed(id: string): Token | undefined;
  /** Names the factory in errors: a provider token name, a module name or "logger install". */
  readonly subject: string;
}

interface FactoryIterator {
  next(value?: unknown): IteratorResult<unknown> | PromiseLike<IteratorResult<unknown>>;
  return(value?: unknown): IteratorResult<unknown> | PromiseLike<IteratorResult<unknown>>;
}

/** What the factory read so far; helper Effects it calls run with it merged into their context. */
interface FactoryReads {
  context(): Context.Context<never>;
  add(key: Context.Key<unknown, unknown>, value: unknown): void;
}

interface FactoryRun {
  readonly iterator: FactoryIterator;
  readonly host: FactoryHost;
  readonly reads: FactoryReads;
  /** Set once the generator returned; a returned generator is closed and needs no `return()`. */
  completed: boolean;
  /** The value sent back at the next step. */
  input: unknown;
}

function isObject(value: unknown): value is object {
  return value !== null && (typeof value === "object" || typeof value === "function");
}

function isStep(value: unknown): value is IteratorResult<unknown> {
  return isObject(value) && (!("done" in value) || typeof value.done === "boolean");
}

function isIterator(value: unknown): value is FactoryIterator {
  return (
    isObject(value) &&
    typeof (value as FactoryIterator).next === "function" &&
    typeof (value as FactoryIterator).return === "function" &&
    ((Symbol.iterator in value && typeof value[Symbol.iterator] === "function") ||
      (Symbol.asyncIterator in value && typeof value[Symbol.asyncIterator] === "function"))
  );
}

/**
 * Runs a factory in the caller's fiber. Each value it yields is read before the factory continues:
 * a `Context` key through `host.resolve`, anything else as `invoke` runs it, in the factory's
 * context. A generator suspended at a failing read is closed.
 */
export function runFactory<T>(run: LazyGenerator<T>, host: FactoryHost): Effect.Effect<T, unknown> {
  return Effect.suspend(() => {
    let iterator: unknown;
    try {
      iterator = run();
    } catch (error) {
      return Effect.fail(error);
    }
    if (!isIterator(iterator)) {
      // @effect-diagnostics-next-line globalErrorInEffectFailure:off
      return Effect.fail(new TypeError(`${host.subject} factory must return a generator`));
    }
    const state: FactoryRun = {
      iterator,
      host,
      reads: reads(),
      completed: false,
      input: undefined,
    };
    return Effect.onExit(advance(state, "next", undefined), (exit) =>
      state.completed || Exit.isSuccess(exit)
        ? Effect.void
        : Effect.asVoid(advance(state, "return", undefined)),
    );
  }) as Effect.Effect<T, unknown>;
}

function reads(): FactoryReads {
  let context = Context.empty();
  return {
    context: () => context,
    add(key, value) {
      context = Context.add(context, key, value);
    },
  };
}

function invalid(state: FactoryRun): Effect.Effect<never, unknown> {
  return Effect.fail(
    // @effect-diagnostics-next-line globalErrorInEffectFailure:off
    new TypeError(`${state.host.subject} factory must produce iterator results`),
  );
}

/**
 * Continues a suspended generator. It keeps stepping in the same fiber step while the generator
 * yields resolved keys and plain values, and suspends for a key that needs acquiring, an Effect,
 * a Promise or a generator.
 */
function advance(
  state: FactoryRun,
  method: "next" | "return",
  sent: unknown,
): Effect.Effect<unknown, unknown> {
  state.input = sent;
  for (;;) {
    let outcome: unknown;
    try {
      outcome = state.iterator[method](state.input);
    } catch (error) {
      return Effect.fail(error);
    }
    method = "next";
    if (isObject(outcome) && "then" in outcome) {
      // An async generator step: awaited, then handled like a synchronous one.
      return Effect.flatMap(
        call(() => outcome),
        (awaited) =>
          isStep(awaited)
            ? (resume(state, awaited) ?? advance(state, "next", state.input))
            : invalid(state),
      );
    }
    if (!isStep(outcome)) {
      return invalid(state);
    }
    const yielded = resume(state, outcome);
    if (yielded) {
      return yielded;
    }
  }
}

/** Reads what the generator yielded; sends a resolved value back itself, or returns the Effect that reads it. */
function resume(
  state: FactoryRun,
  result: IteratorResult<unknown>,
): Effect.Effect<unknown, unknown> | undefined {
  if (result.done) {
    state.completed = true;
    return Effect.succeed(result.value);
  }
  const value = result.value;
  if (isLazy(value)) {
    // A `Lazy` handle: its known value goes straight back, else the generator it holds runs here.
    if (value.known) {
      state.input = value.known.value;
      return undefined;
    }
    return Effect.flatMap(runFactory(value[LAZY], state.host), (resolved) =>
      advance(state, "next", resolved),
    );
  }
  if (Context.isKey(value)) {
    let now: { readonly value: unknown } | undefined;
    try {
      now = state.host.resolveNow?.(serviceKeys.tokenOf(value.key) ?? value);
    } catch (error) {
      return Effect.fail(error);
    }
    if (now) {
      // Later helper Effects in the same factory read what the factory already read.
      state.reads.add(value, now.value);
      state.input = now.value;
      return undefined;
    }
    return Effect.flatMap(read(value, state), (resolved) => advance(state, "next", resolved));
  }
  if (Effect.isEffect(value) || isIterator(value)) {
    return Effect.flatMap(read(value, state), (resolved) => advance(state, "next", resolved));
  }
  // The same detection as `call`: a `then` accessor is read once and awaited.
  const then = isObject(value) ? Reflect.get(value, "then") : undefined;
  if (typeof then !== "function") {
    state.input = value;
    return undefined;
  }
  return Effect.flatMap(
    // @effect-diagnostics-next-line unknownInEffectCatch:off
    Effect.tryPromise({
      try: () =>
        new Promise<unknown>((resolve, reject) =>
          Reflect.apply(then as (this: unknown, ...args: never[]) => void, value, [
            resolve,
            reject,
          ]),
        ),
      catch: (error) => error,
    }),
    // What a thenable resolves to may itself be a thenable; `call` settles it.
    (awaited) =>
      Effect.flatMap(
        call(() => awaited),
        (settled) => advance(state, "next", settled),
      ),
  );
}

/** Reads one yielded value that needs the fiber: a `Context` key through `host`, an Effect or a generator. */
function read(value: unknown, state: FactoryRun): Effect.Effect<unknown, unknown> {
  if (Context.isKey(value)) {
    const key: Context.Key<unknown, unknown> = value;
    return Effect.map(state.host.resolve(serviceKeys.tokenOf(key.key) ?? key), (resolved) => {
      state.reads.add(key, resolved);
      return resolved;
    });
  }
  // A yielded generator runs as `invoke` drives one; the result is an Effect like any other.
  const effect = (Effect.isEffect(value) ? value : invoke(() => value)) as Effect.Effect<
    unknown,
    unknown
  >;
  return runHelper(effect, state);
}

/** A yielded Effect, Promise or generator runs here; a helper that reads an unacquired provider is named. */
function runHelper(
  effect: Effect.Effect<unknown, unknown>,
  state: FactoryRun,
): Effect.Effect<unknown, unknown> {
  const { host, reads } = state;
  return Effect.catchCause(
    Effect.updateContext(effect, (context: Context.Context<never>) =>
      Context.merge(context, reads.context()),
    ),
    (cause) => {
      const found = Cause.findDefect(cause);
      if (Result.isSuccess(found) && Context.isServiceNotFoundError(found.success)) {
        const token = host.managed(found.success.key);
        if (token) {
          return Effect.fail(
            // @effect-diagnostics-next-line globalErrorInEffectFailure:off
            new Error(
              `${host.subject} reads ${tokenName(token)} inside a helper before it is acquired; read it directly in the factory first (yield* serviceKey(Token) or yield* Key)`,
            ),
          );
        }
      }
      return Effect.failCause(cause);
    },
  );
}
