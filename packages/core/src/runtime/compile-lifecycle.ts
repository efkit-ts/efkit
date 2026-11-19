import { Context, Effect, LogLevel, Scope } from "effect";
import { EventTiming } from "./event-timing.js";
import { TimingRecorder } from "./timing-recorder.js";
import { CurrentLifecycleContext } from "../services/current-lifecycle-context.js";
import { LifecycleStore } from "../services/lifecycle-store.js";
import { prepareTrace } from "../tracing/prepare.js";
import { invoke } from "./invoke.js";
import { prepareStage } from "./prepare-stage.js";
import { observesEmptyStages } from "./observes-empty-stages.js";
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

function compileStage<C extends LifecycleContext>(
  name: string,
  stage: LifecycleStage<C>,
  callbacks: LifecycleStage<C>["hooks"],
): Step<C> {
  const run = prepareStage(name, stage.name);
  if (!callbacks.length) {
    const observed = run(Effect.void);
    const empty = Effect.withFiber((fiber) =>
      observesEmptyStages(fiber.cache) ? observed : Effect.void,
    );
    return () => empty;
  }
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
}

export function compileLifecycle<C extends LifecycleContext>(
  definition: Pick<LifecycleDefinition<C>, "name" | "stages">,
): LifecycleExecution<C> {
  const populated: Step<C>[] = [];
  const steps = definition.stages.map((stage) => {
    const callbacks = stage.hooks;
    const step = compileStage(definition.name, stage, callbacks);
    if (callbacks.length) {
      populated.push(step);
    }
    return step;
  });
  const execute = sequence(steps);
  const onlyStage = steps.length > 1 && populated.length === 1 ? populated[0] : undefined;
  const trace = prepareTrace("effex.lifecycle", () => Context.empty());
  const Store = LifecycleStore;
  return (createContext) =>
    Effect.withFiber((fiber) => {
      const context = createContext(new Store());
      const recorder = fiber.getRef(TimingRecorder.current);
      if (recorder) {
        Object.defineProperty(context, "timings", { value: recorder.records, enumerable: true });
      }
      return trace(
        Effect.acquireUseRelease(
          Scope.make(),
          (scope) =>
            Scope.provide(
              Effect.withFiber((fiber) => {
                const run = onlyStage && !observesEmptyStages(fiber.cache) ? onlyStage : execute;
                return Effect.map(run(context), () => context.result);
              }),
              scope,
            ),
          (scope, exit) => EventTiming.step("event.cleanup", () => Scope.close(scope, exit)),
        ),
        Context.make(CurrentLifecycleContext, context),
      );
    });
}
