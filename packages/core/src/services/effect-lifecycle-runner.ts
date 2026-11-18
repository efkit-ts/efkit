import { Effect } from "effect";
import { LifecycleRunner } from "./lifecycle-runner.js";
import { compileLifecycle } from "../runtime/compile-lifecycle.js";
import type { LifecycleContext, LifecycleDefinition, LifecycleExecution } from "../types/core.js";

export class EffectLifecycleRunner extends LifecycleRunner {
  run<C extends LifecycleContext>(definition: LifecycleDefinition<C>): Promise<unknown> {
    return Effect.runPromise(this.runEffect(definition));
  }

  override compile<C extends LifecycleContext>(
    definition: Pick<LifecycleDefinition<C>, "name" | "stages">,
  ): LifecycleExecution<C> {
    return compileLifecycle(definition);
  }

  override runEffect<C extends LifecycleContext>(
    definition: LifecycleDefinition<C>,
  ): Effect.Effect<unknown, unknown> {
    return this.compile(definition)(definition.context);
  }
}
