import { Context, Effect } from "effect";
import { LifecycleStore } from "../services/lifecycle-store.js";
import { traceEffect } from "../tracing/trace-effect.js";
import { invoke } from "./invoke.js";
import { runLifecycle } from "./run-lifecycle.js";
import type {
  LifecycleContext,
  LifecycleDefinition,
  LifecycleExecution,
  LifecycleStage,
} from "../types/core.js";

function compileHook<C extends LifecycleContext>(
  current: Context.Key<C, C>,
  hook: LifecycleStage<C>["hooks"][number],
  captureResult: boolean,
): Effect.Effect<void, unknown, C> {
  return captureResult
    ? Effect.flatMap(current, (context) =>
        Effect.map(
          invoke(() => hook(context)),
          (output) => {
            context.result = output;
          },
        ),
      )
    : Effect.asVoid(Effect.flatMap(current, (context) => invoke(() => hook(context))));
}

export function compileLifecycle<C extends LifecycleContext>(
  definition: Pick<LifecycleDefinition<C>, "name" | "stages">,
): LifecycleExecution<C> {
  const current = Context.Service<C>("effex/core/CompiledLifecycleContext");
  const factory = Context.Service<LifecycleDefinition<C>["context"]>(
    "effex/core/CompiledLifecycleContextFactory",
  );
  let stages: Effect.Effect<void, unknown, C> = Effect.void;
  for (const stage of definition.stages) {
    let hooks: Effect.Effect<void, unknown, C> = Effect.void;
    for (const hook of stage.hooks) {
      hooks = Effect.andThen(hooks, compileHook(current, hook, stage.captureResult === true));
    }
    stages = Effect.andThen(stages, runLifecycle(definition.name, stage.name, hooks));
  }
  const body = Effect.andThen(
    stages,
    Effect.map(current, (context) => context.result),
  );
  const program = traceEffect(
    Effect.scoped(
      Effect.flatMap(factory, (createContext) =>
        Effect.suspend(() =>
          Effect.provideService(body, current, createContext(new LifecycleStore())),
        ),
      ),
    ),
    "effex.lifecycle",
  );
  return (createContext) => Effect.provideService(program, factory, createContext);
}
