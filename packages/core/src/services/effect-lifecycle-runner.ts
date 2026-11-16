import { Effect } from "effect";
import { LifecycleRunner } from "./lifecycle-runner.js";
import { LifecycleStore } from "./lifecycle-store.js";
import { traceEffect } from "../tracing/trace-effect.js";
import { runLifecycle } from "../runtime/run-lifecycle.js";
import type { LifecycleContext, LifecycleDefinition } from "../types/core.js";

export class EffectLifecycleRunner extends LifecycleRunner {
  run<C extends LifecycleContext>(definition: LifecycleDefinition<C>): Promise<unknown> {
    return Effect.runPromise(this.runEffect(definition));
  }

  override runEffect<C extends LifecycleContext>(
    definition: LifecycleDefinition<C>,
  ): Effect.Effect<unknown, unknown> {
    return Effect.suspend(() => {
      const store = new LifecycleStore();
      return traceEffect(
        Effect.scoped(
          Effect.gen(function* () {
            const context = definition.context(store);
            for (const stage of definition.stages) {
              yield* runLifecycle(
                definition.name,
                stage.name,
                Effect.gen(function* () {
                  for (const hook of stage.hooks) {
                    let output = yield* Effect.try({
                      try: () => hook(context),
                      catch: (error) => error,
                    });
                    if (Effect.isEffect(output)) {
                      output = yield* output as Effect.Effect<unknown, unknown, never>;
                    } else if (
                      output !== null &&
                      (typeof output === "object" || typeof output === "function") &&
                      "then" in output
                    ) {
                      output = yield* Effect.tryPromise({
                        try: () => Promise.resolve(output),
                        catch: (error) => error,
                      });
                      if (Effect.isEffect(output))
                        output = yield* output as Effect.Effect<unknown, unknown, never>;
                    }
                    if (stage.captureResult) context.result = output;
                  }
                }),
              );
            }
            return context.result;
          }),
        ),
        "effex.lifecycle",
      );
    });
  }
}
