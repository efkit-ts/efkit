import { Context, Effect, Layer, Scope } from "effect";
import { DIContainer } from "../contracts/abstracts/di-container.js";
import { EffectDIContainer } from "./effect-di-container.js";
import type { ModuleClass, ProviderPlan, Token } from "../types/core.js";

type ScopedContainer = (
  container: EffectDIContainer,
  owners: ReadonlySet<ModuleClass>,
) => EffectDIContainer;

function call(thunk: () => unknown) {
  return Effect.suspend(() => {
    try {
      const value = thunk();
      if (value instanceof Promise)
        return Effect.tryPromise({ try: () => Promise.resolve(value), catch: (error) => error });
      if (value !== null && (typeof value === "object" || typeof value === "function")) {
        const then: unknown = Reflect.get(value, "then");
        if (typeof then === "function") {
          return Effect.tryPromise({
            // Invoke the captured method asynchronously without reading its accessor again.
            try: () =>
              Promise.resolve().then(
                () =>
                  new Promise<unknown>((resolve, reject) => {
                    Reflect.apply(then, value, [resolve, reject]);
                  }),
              ),
            catch: (error) => error,
          });
        }
      }
      return Effect.succeed(value);
    } catch (error) {
      return Effect.fail(error);
    }
  });
}

function dependenciesFor(
  plan: ProviderPlan,
  keys: ReadonlyMap<Token, Context.Key<never, unknown>>,
  scopedContainer: ScopedContainer,
) {
  return Effect.gen(function* () {
    const dependencies: unknown[] = [];
    for (const token of plan.dependencies) {
      const key = keys.get(token);
      if (!key) return yield* Effect.die(new Error("Missing dependency key"));
      const value = yield* Effect.service(key);
      dependencies.push(
        token === DIContainer && value instanceof EffectDIContainer && plan.owners
          ? scopedContainer(value, plan.owners)
          : value,
      );
    }
    return dependencies;
  });
}

function acquireProvider(plan: ProviderPlan, dependencies: unknown[]) {
  const { provider } = plan;
  if (provider.useEffect) {
    return Effect.flatMap(
      call(() => Reflect.apply(provider.useEffect, undefined, dependencies)),
      (output) =>
        Effect.isEffect(output)
          ? (output as Effect.Effect<unknown, unknown, Scope.Scope>)
          : Effect.fail(new TypeError("useEffect must return an Effect")),
    );
  }
  return call(() => {
    const useClass = provider.useClass ?? provider.service;
    if (useClass)
      return plan.construct
        ? plan.construct(dependencies)
        : Reflect.construct(useClass, dependencies);
    if (provider.useFactory) return Reflect.apply(provider.useFactory, undefined, dependencies);
    return provider.useValue;
  });
}

function disposeProvider(plan: ProviderPlan, value: unknown) {
  const { provider } = plan;
  const output = call(() => {
    if (provider.dispose) return provider.dispose(value);
    if (
      !("useValue" in provider) &&
      plan.module &&
      value &&
      typeof value === "object" &&
      "dispose" in value
    ) {
      if (typeof value.dispose !== "function") throw new Error("Module.dispose must be a method");
      return value.dispose();
    }
  });
  return Effect.orDie(
    Effect.flatMap(output, (value) =>
      Effect.isEffect(value) ? (value as Effect.Effect<unknown, unknown>) : Effect.succeed(value),
    ),
  );
}

export function providerLayer(
  plan: ProviderPlan,
  key: Context.Key<never, unknown>,
  keys: ReadonlyMap<Token, Context.Key<never, unknown>>,
  scopedContainer: ScopedContainer,
): Layer.Layer<never, unknown> {
  const acquire = Effect.flatMap(dependenciesFor(plan, keys, scopedContainer), (dependencies) =>
    acquireProvider(plan, dependencies),
  );
  return Layer.effect(
    key,
    Effect.acquireRelease(acquire, (value) => disposeProvider(plan, value)),
  );
}
