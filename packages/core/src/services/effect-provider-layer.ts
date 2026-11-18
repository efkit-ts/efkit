import { Context, Effect, Layer, Scope } from "effect";
import { call } from "../runtime/call.js";
import { invoke } from "../runtime/invoke.js";
import { CurrentLifecycle } from "./current-lifecycle.js";
import type { ModuleClass, ProviderPlan, Token } from "../types/core.js";

type ScopedDependency = (token: Token, value: unknown, owners: ReadonlySet<ModuleClass>) => unknown;

function dependenciesFor(
  plan: ProviderPlan,
  keys: ReadonlyMap<Token, Context.Key<never, unknown>>,
  scopedDependency: ScopedDependency,
) {
  return Effect.gen(function* () {
    const dependencies: unknown[] = [];
    for (const token of plan.dependencies) {
      const key = keys.get(token) ?? (Context.isKey(token) ? token : undefined);
      if (!key) {
        return yield* Effect.die(new Error("Missing dependency key"));
      }
      const value = yield* Effect.contextWith((context: Context.Context<never>) =>
        Effect.sync(() => Context.getUnsafe(context, key)),
      );
      dependencies.push(plan.owners ? scopedDependency(token, value, plan.owners) : value);
    }
    return dependencies;
  });
}

function acquireProvider(plan: ProviderPlan, dependencies: unknown[], memo: Layer.MemoMap) {
  const { provider } = plan;
  if (provider.useLayer) {
    return Effect.gen(function* () {
      const environment = yield* Effect.context<never>();
      const context = yield* Layer.buildWithMemoMap(
        provider.useLayer,
        memo,
        yield* Effect.scope,
      ).pipe(Effect.provideContext(Context.makeUnsafe<unknown>(environment.mapUnsafe)));
      // Layer builds include their memo map, not just exported services.
      const services = Context.omit(Layer.CurrentMemoMap)(context);
      return Context.makeUnsafe<never>(services.mapUnsafe);
    });
  }
  if (provider.useEffect) {
    return Effect.flatMap(
      call(() => Reflect.apply(provider.useEffect, undefined, dependencies)),
      (output) =>
        Effect.isEffect(output)
          ? (output as Effect.Effect<unknown, unknown, Scope.Scope>)
          : // @effect-diagnostics-next-line globalErrorInEffectFailure:off
            Effect.fail(new TypeError("useEffect must return an Effect")),
    );
  }
  return call(() => {
    const useClass = provider.useClass;
    if (useClass) {
      return plan.construct
        ? plan.construct(dependencies)
        : Reflect.construct(useClass, dependencies);
    }
    if (provider.useFactory) {
      return Reflect.apply(provider.useFactory, undefined, dependencies);
    }
    return provider.useValue;
  });
}

function disposeProvider(plan: ProviderPlan, value: unknown) {
  const { provider } = plan;
  const dispose = invoke((): unknown => {
    if (provider.dispose) {
      return provider.dispose(value);
    }
    if (!("useValue" in provider) && plan.module && value && typeof value === "object") {
      const name = "onShutdownDispose" in value ? "onShutdownDispose" : "dispose";
      if (!(name in value)) {
        return;
      }
      const method: unknown = Reflect.get(value, name);
      if (typeof method !== "function") {
        throw new TypeError(`Module.${name} must be a method`);
      }
      return Reflect.apply(method, value, []);
    }
  });
  return Effect.orDie(
    plan.module
      ? dispose.pipe(
          Effect.provideService(CurrentLifecycle, { name: "shutdown", stage: "moduleDispose" }),
        )
      : dispose,
  );
}

export function providerLayer(
  plan: ProviderPlan,
  key: Context.Key<never, unknown>,
  keys: ReadonlyMap<Token, Context.Key<never, unknown>>,
  scopedDependency: ScopedDependency,
  memo: Layer.MemoMap,
): Layer.Layer<never, unknown> {
  const acquire = Effect.flatMap(dependenciesFor(plan, keys, scopedDependency), (dependencies) =>
    acquireProvider(plan, dependencies, memo),
  );
  return Layer.effect(
    key,
    Effect.acquireRelease(acquire, (value) => disposeProvider(plan, value), {
      interruptible: true,
    }),
  );
}
