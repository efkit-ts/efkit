import type { LazyGenerator } from "@efkit/core/contracts";
import type { FactoryHost } from "@efkit/core/runtime";
import { invoke, runFactory } from "@efkit/core/runtime";
import { Effect, Predicate } from "effect";
import type { UiWork } from "../types/ui.js";

function isGenerator(value: unknown): value is Generator<unknown, unknown, unknown> {
  return Predicate.isIterable(value) && typeof Reflect.get(value, "return") === "function";
}

/**
 * The work as one Effect in the caller's fiber: with a host, a generator reads each value it
 * yields through the module's container; otherwise an Effect reads the context, and a promise or
 * value settles as it is.
 */
export function uiWork<A>(
  work: () => UiWork<A>,
  host?: FactoryHost,
): Effect.Effect<A, unknown, unknown> {
  return Effect.suspend(() => {
    const value = work();
    return host && isGenerator(value)
      ? runFactory(work as LazyGenerator<A>, host)
      : (invoke(() => value) as Effect.Effect<A, unknown, unknown>);
  });
}
