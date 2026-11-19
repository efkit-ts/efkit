import { Context, Effect, LogLevel } from "effect";
import { LifecycleStore } from "../services/lifecycle-store.js";
import { prepareTrace } from "../tracing/prepare.js";
import { invoke } from "./invoke.js";
import { prepareStage } from "./prepare-stage.js";
import { prepareEmptyStage } from "./prepare-empty-stage.js";
import { prepareTiming } from "./prepare-timing.js";
import { traceTimingEnabled } from "../configuration/trace-timing-enabled.js";
import type {
  LifecycleContext,
  LifecycleDefinition,
  LifecycleExecution,
  LifecycleStage,
} from "../types/core.js";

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
  name: string,
  index: number,
): Step<C> {
  const call = invoke;
  const timed = traceTimingEnabled();
  const timing = prepareTiming("Lifecycle hook", { hook: name, hookIndex: index + 1 });
  if (captureResult && !timed) {
    return (context) =>
      call(
        () => hook(context),
        (output) => {
          context.result = output;
        },
      );
  }
  return captureResult
    ? (context) =>
        Effect.withFiber((fiber) => {
          const capture = (output: unknown) => {
            context.result = output;
          };
          return LogLevel.isGreaterThan(fiber.cache.minimumLogLevel, "Debug")
            ? call(() => hook(context), capture)
            : Effect.map(timing(call(() => hook(context))), capture);
        })
    : (context) => timing(call(() => hook(context)));
}

export function compileLifecycle<C extends LifecycleContext>(
  definition: Pick<LifecycleDefinition<C>, "name" | "stages">,
): LifecycleExecution<C> {
  const execute = sequence(
    definition.stages.map((stage): Step<C> => {
      const callbacks = stage.hooks;
      if (callbacks.length === 0) {
        const empty = prepareEmptyStage(definition.name, stage.name);
        return () => empty;
      }
      const run = prepareStage(definition.name, stage.name);
      const hooks = sequence(
        callbacks.map((hook, index) =>
          compileHook(
            hook,
            stage.captureResult === true,
            stage.hookNames?.[index] ?? (hook.name || `hook[${index + 1}]`),
            index,
          ),
        ),
      );
      return (context) => run(hooks(context));
    }),
  );
  const trace = prepareTrace("effex.lifecycle", () => Context.empty());
  const Store = LifecycleStore;
  return (createContext) =>
    trace(
      Effect.scoped(
        Effect.suspend(() => {
          const context = createContext(new Store());
          return Effect.map(execute(context), () => context.result);
        }),
      ),
    );
}
