import { Effect } from "effect";
import type { LifecycleContext, LifecycleDefinition } from "../types/core.js";

export abstract class LifecycleRunner {
  abstract run<C extends LifecycleContext>(definition: LifecycleDefinition<C>): Promise<unknown>;

  runEffect<C extends LifecycleContext>(
    definition: LifecycleDefinition<C>,
  ): Effect.Effect<unknown, unknown> {
    // @effect-diagnostics-next-line unknownInEffectCatch:off
    return Effect.tryPromise({ try: () => this.run(definition), catch: (error) => error });
  }
}
