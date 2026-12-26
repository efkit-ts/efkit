import * as Effect from "effect/Effect";
import type { LifecycleContext, LifecycleDefinition, LifecycleExecution } from "../types/core.js";

export abstract class LifecycleRunner {
  abstract run<C extends LifecycleContext>(definition: LifecycleDefinition<C>): Promise<unknown>;

  compile<C extends LifecycleContext>(
    definition: Pick<LifecycleDefinition<C>, "name" | "stages">,
  ): LifecycleExecution<C> {
    const { name, stages } = definition;
    const run = this.runEffect.bind(this);
    return (context) => run({ name, stages, context });
  }

  runEffect<C extends LifecycleContext>(
    definition: LifecycleDefinition<C>,
  ): Effect.Effect<unknown, unknown> {
    // @effect-diagnostics-next-line unknownInEffectCatch:off
    return Effect.tryPromise({ try: () => this.run(definition), catch: (error) => error });
  }
}
