import * as Context from "effect/Context";
import * as Effect from "effect/Effect";
import * as Layer from "effect/Layer";
import type { FactoryHost } from "../runtime/run-factory.js";
import type { ProviderPlan } from "../types/core.js";
import { call } from "../runtime/call.js";
import { runFactory } from "../runtime/run-factory.js";
import { tokenName } from "./token-name.js";

/** Builds a provider's value from its plan and resolved dependencies. */
export function acquireProvider(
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
