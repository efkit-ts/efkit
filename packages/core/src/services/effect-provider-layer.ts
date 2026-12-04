import { Context, Effect, Layer } from "effect";
import type { FactoryHost } from "../runtime/run-factory.js";
import type { ModuleClass, ProviderPlan, Token } from "../types/core.js";
import { tokenName } from "../providers/token-name.js";
import { call } from "../runtime/call.js";
import { invoke } from "../runtime/invoke.js";
import { runFactory } from "../runtime/run-factory.js";
import { CurrentLifecycle } from "./current-lifecycle.js";

type ReadDependency = (token: Token, owners: ReadonlySet<ModuleClass> | undefined) => unknown;

function dependenciesFor(plan: ProviderPlan, readDependency: ReadDependency) {
  return Effect.sync(() => plan.dependencies.map((token) => readDependency(token, plan.owners)));
}

function acquireProvider(
  plan: ProviderPlan,
  dependencies: unknown[],
  memo: Layer.MemoMap,
  host: Omit<FactoryHost, "subject">,
) {
  const { provider } = plan;
  if ("useLayer" in provider) {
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
  const input = plan.input;
  if (input?.kind === "factory") {
    return runFactory(input.run, { ...host, subject: tokenName(provider.token) });
  }
  if (input?.kind === "value") {
    return Effect.succeed(input.value);
  }
  if (input?.kind === "class") {
    return call(() =>
      plan.construct ? plan.construct(dependencies) : Reflect.construct(input.service, []),
    );
  }
  // @effect-diagnostics-next-line globalErrorInEffectFailure:off
  return Effect.fail(new TypeError(`Provider ${tokenName(provider.token)} has no usable binding`));
}

function disposeProvider(plan: ProviderPlan, value: unknown) {
  const { provider } = plan;
  const dispose = invoke((): unknown => {
    if (!("useLayer" in provider) && provider.dispose) {
      return provider.dispose(value);
    }
    if (plan.input?.kind !== "value" && plan.module && value && typeof value === "object") {
      const name = "onShutdownDispose";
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
  readDependency: ReadDependency,
  memo: Layer.MemoMap,
  host: Omit<FactoryHost, "subject">,
): Layer.Layer<never, unknown> {
  const acquire = Effect.flatMap(dependenciesFor(plan, readDependency), (dependencies) =>
    acquireProvider(plan, dependencies, memo, host),
  );
  return Layer.effect(
    key,
    Effect.acquireRelease(acquire, (value) => disposeProvider(plan, value), {
      interruptible: true,
    }),
  );
}
