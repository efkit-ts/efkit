import * as Effect from "effect/Effect";
import type { ProviderPlan } from "../types/core.js";
import { invoke } from "../runtime/invoke.js";
import { CurrentLifecycle } from "../services/current-lifecycle.js";

/** Releases a provider's value through its `dispose` or a module's `onShutdownDispose`. */
export function disposeProvider(plan: ProviderPlan, value: unknown) {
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
