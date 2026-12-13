import { Context, Effect, Scope } from "effect";
import type {
  LifecycleContext,
  LifecycleDefinition,
  LifecycleExecution,
  LifecycleStage,
} from "../types/core.js";
import { CurrentLifecycleContext } from "../services/current-lifecycle-context.js";
import { LifecycleStore } from "../services/lifecycle-store.js";
import { prepareTrace } from "../tracing/prepare.js";
import { invoke } from "./invoke.js";
import { observesEmptyStages } from "./observes-empty-stages.js";
import { prepareStage } from "./prepare-stage.js";

type Step<C> = (context: C) => Effect.Effect<unknown, unknown>;

function sequence<C>(steps: readonly Step<C>[]): Step<C> {
  if (steps.length < 2) {
    return steps[0] ?? (() => Effect.void);
  }
  return (context) =>
    Effect.suspend(() => {
      let index = 0;
      return Effect.whileLoop({
        while: () => index < steps.length,
        body: () => steps[index]!(context),
        step: () => {
          index++;
        },
      });
    });
}

function compileHook<C extends LifecycleContext>(
  hook: LifecycleStage<C>["hooks"][number],
  captureResult: boolean,
): Step<C> {
  return captureResult
    ? (context) =>
        invoke(
          () => hook(context),
          (output) => {
            context.result = output;
          },
        )
    : (context) => invoke(() => hook(context));
}

function compileStage<C extends LifecycleContext>(
  lifecycle: string,
  stage: string,
  callbacks: LifecycleStage<C>["hooks"],
  captureResult: boolean,
): Step<C> {
  const run = prepareStage(lifecycle, stage);
  const hooks = sequence(callbacks.map((hook) => compileHook(hook, captureResult)));
  return (context) => run(hooks(context));
}

function compileStages<C extends LifecycleContext>({
  name,
  stages,
}: Pick<LifecycleDefinition<C>, "name" | "stages">): Step<C> {
  const plan = stages.map(({ name: stage, hooks, captureResult }) => ({
    stage,
    run: hooks.length ? compileStage(name, stage, hooks, captureResult === true) : undefined,
  }));
  const active = plan.flatMap(({ run }) => (run ? [run] : []));
  const populated = sequence(active);
  if (active.length === plan.length) {
    return populated;
  }
  // Keep the debug/tracing plan lazy without recompiling populated stages.
  let observed: Step<C> | undefined;
  return (context) =>
    Effect.withFiber((fiber) => {
      if (!observesEmptyStages(fiber.cache)) {
        return populated(context);
      }
      observed ??= sequence(
        plan.map(({ stage, run }) => run ?? compileStage<C>(name, stage, [], false)),
      );
      return observed(context);
    });
}

export function compileLifecycle<C extends LifecycleContext>(
  definition: Pick<LifecycleDefinition<C>, "name" | "stages">,
): LifecycleExecution<C> {
  const execute = compileStages(definition);
  const trace = prepareTrace("efkit.lifecycle", () => Context.empty());
  return (createContext) =>
    Effect.suspend(() => {
      const context = createContext(new LifecycleStore());
      const scope = Scope.makeUnsafe();
      return trace(
        Effect.onExitPrimitive(
          Scope.provide(
            Effect.map(execute(context), () => context.result),
            scope,
          ),
          (exit) => Scope.closeUnsafe(scope, exit),
        ),
        Context.make(CurrentLifecycleContext, context),
      );
    });
}
