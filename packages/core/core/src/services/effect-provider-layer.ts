import * as Context from "effect/Context";
import * as Effect from "effect/Effect";
import * as Layer from "effect/Layer";
import type { FactoryHost } from "../runtime/run-factory.js";
import type { ProviderPlan } from "../types/core.js";
import type { ReadDependency } from "../types/read-dependency.js";
import { acquireProvider } from "../providers/acquire-provider.js";
import { disposeProvider } from "../providers/dispose-provider.js";

function dependenciesFor(plan: ProviderPlan, readDependency: ReadDependency) {
  return Effect.sync(() => plan.dependencies.map((token) => readDependency(token, plan.owners)));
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
