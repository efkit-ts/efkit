import type * as Fiber from "effect/Fiber";
import * as Context from "effect/Context";
import * as Effect from "effect/Effect";
import * as Exit from "effect/Exit";
import * as Scope from "effect/Scope";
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

type Step<C> = (context: C) => Effect.Effect<unknown, unknown, never> | undefined;
type PrepareEffect = (
  effect: Effect.Effect<unknown, unknown, never>,
) => Effect.Effect<unknown, unknown, never>;

function isObject(value: unknown): value is object {
  return value !== null && (typeof value === "object" || typeof value === "function");
}

function isGenerator(value: unknown): boolean {
  return (
    isObject(value) &&
    "next" in value &&
    typeof value.next === "function" &&
    "return" in value &&
    typeof value.return === "function" &&
    "throw" in value &&
    typeof value.throw === "function" &&
    ((Symbol.iterator in value && typeof value[Symbol.iterator] === "function") ||
      (Symbol.asyncIterator in value && typeof value[Symbol.asyncIterator] === "function"))
  );
}

function normalizeHook<C extends LifecycleContext>(
  value: unknown,
  context: C,
  captureResult: boolean,
): Effect.Effect<unknown, unknown, never> | undefined {
  if (value === undefined) {
    if (captureResult) {
      context.result = undefined;
    }
    return undefined;
  }
  if (Effect.isEffect(value)) {
    const effect = value as Effect.Effect<unknown, unknown, never>;
    return captureResult
      ? Effect.map(effect, (output) => {
          context.result = output;
          return output;
        })
      : effect;
  }
  if (isGenerator(value) || (isObject(value) && "then" in value)) {
    const effect = captureResult
      ? invoke(
          () => value,
          (output) => {
            context.result = output;
            return output;
          },
        )
      : invoke(() => value);
    return effect as Effect.Effect<unknown, unknown, never>;
  }
  if (captureResult) {
    context.result = value;
  }
  return undefined;
}

function stageSequence<C>(steps: readonly Step<C>[]): Step<C> {
  if (steps.length === 0) {
    return () => undefined;
  }
  if (steps.length === 1) {
    return steps[0]!;
  }
  return (context) =>
    Effect.withFiber((fiber) => {
      let index = 0;
      let ops = fiber.currentOpCount;
      const next = (): Effect.Effect<unknown, unknown, never> | undefined => {
        while (index < steps.length) {
          const result = steps[index++]!(context);
          if (result !== undefined) {
            return Effect.flatMap(result, () => {
              ops = fiber.currentOpCount;
              return next() ?? Effect.void;
            });
          }
          ops++;
          if (
            !fiber.cache.preventYield &&
            (ops >= fiber.cache.maxOpsBeforeYield || fiber.cache.scheduler.shouldYield(fiber))
          ) {
            return Effect.flatMap(Effect.yieldNow, () => {
              ops = fiber.currentOpCount;
              return next() ?? Effect.void;
            });
          }
        }
        return undefined;
      };
      return next() ?? Effect.void;
    });
}

function hookSequence<C extends LifecycleContext>(
  hooks: readonly ((context: C) => unknown)[],
  captureResult: boolean,
): Step<C> {
  if (hooks.length === 0) {
    return () => undefined;
  }
  if (hooks.length === 1) {
    const hook = hooks[0]!;
    return (context) => {
      let value: unknown;
      try {
        value = hook(context);
      } catch (error) {
        return Effect.fail(error);
      }
      return normalizeHook(value, context, captureResult);
    };
  }
  return (context) =>
    Effect.withFiber((fiber) => {
      let index = 0;
      let ops = fiber.currentOpCount;
      const next = (): Effect.Effect<unknown, unknown, never> => {
        while (index < hooks.length) {
          let value: unknown;
          try {
            value = hooks[index]!(context);
          } catch (error) {
            return Effect.fail(error);
          }
          index++;
          const result = normalizeHook(value, context, captureResult);
          if (result !== undefined) {
            return Effect.flatMap(result, () => {
              ops = fiber.currentOpCount;
              return next();
            });
          }
          ops++;
          if (
            !fiber.cache.preventYield &&
            (ops >= fiber.cache.maxOpsBeforeYield || fiber.cache.scheduler.shouldYield(fiber))
          ) {
            return Effect.flatMap(Effect.yieldNow, () => {
              ops = fiber.currentOpCount;
              return next();
            });
          }
        }
        return Effect.void;
      };
      return next();
    });
}

function compileObservedStage<C extends LifecycleContext>(
  lifecycle: string,
  stage: string,
  callbacks: LifecycleStage<C>["hooks"],
  captureResult: boolean,
): Step<C> {
  const run = prepareStage(lifecycle, stage, true);
  const hooks = hookSequence(callbacks, captureResult);
  return (context) => run(hooks(context) ?? Effect.void);
}

type FastHook<C> = {
  readonly hook: (context: C) => unknown;
  readonly captureResult: boolean;
  readonly prepare: PrepareEffect;
};

type FastRunner<C> = (
  context: C,
  fiber: Fiber.Fiber<unknown, unknown>,
) => Effect.Effect<unknown, unknown, never> | undefined;

function compileFastStages<C extends LifecycleContext>(
  lifecycle: string,
  plan: readonly {
    stage: string;
    hooks: readonly ((context: C) => unknown)[];
    captureResult: boolean;
  }[],
): FastRunner<C> {
  const entries: FastHook<C>[] = [];
  for (const { stage, hooks, captureResult } of plan) {
    if (hooks.length === 0) {
      continue;
    }
    const prepare = prepareStage(lifecycle, stage, false) as unknown as PrepareEffect;
    for (const hook of hooks) {
      entries.push({ hook, captureResult, prepare });
    }
  }
  if (entries.length === 0) {
    return () => undefined;
  }
  return (context, fiber) => {
    let index = 0;
    let ops = fiber.currentOpCount;
    const next = (): Effect.Effect<unknown, unknown, never> | undefined => {
      while (index < entries.length) {
        const entry = entries[index++]!;
        let value: unknown;
        try {
          value = entry.hook(context);
        } catch (error) {
          const failure = Effect.fail(error) as Effect.Effect<unknown, unknown, never>;
          return entry.prepare(failure);
        }
        let result: Effect.Effect<unknown, unknown, never> | undefined;
        if (value === undefined) {
          if (entry.captureResult) {
            context.result = undefined;
          }
        } else if (Effect.isEffect(value)) {
          const effect = value as Effect.Effect<unknown, unknown, never>;
          result = entry.captureResult
            ? Effect.map(effect, (output) => {
                context.result = output;
                return output;
              })
            : effect;
        } else if (isGenerator(value) || (isObject(value) && "then" in value)) {
          const effect = entry.captureResult
            ? invoke(
                () => value,
                (output) => {
                  context.result = output;
                  return output;
                },
              )
            : invoke(() => value);
          result = effect as Effect.Effect<unknown, unknown, never>;
        } else if (entry.captureResult) {
          context.result = value;
        }
        if (result !== undefined) {
          return Effect.flatMap(entry.prepare(result), () => {
            ops = fiber.currentOpCount;
            return next() ?? Effect.void;
          });
        }
        ops++;
        if (
          !fiber.cache.preventYield &&
          (ops >= fiber.cache.maxOpsBeforeYield || fiber.cache.scheduler.shouldYield(fiber))
        ) {
          return Effect.flatMap(Effect.yieldNow, () => {
            ops = fiber.currentOpCount;
            return next() ?? Effect.void;
          });
        }
      }
      return undefined;
    };
    return next();
  };
}

function compileStages<C extends LifecycleContext>({
  name,
  stages,
}: Pick<LifecycleDefinition<C>, "name" | "stages">) {
  const plan = stages.map(({ name: stage, hooks, captureResult }) => ({
    stage,
    hooks,
    captureResult: captureResult === true,
  }));
  return {
    populated: compileFastStages<C>(name, plan),
    observed: stageSequence(
      plan.map(({ stage, hooks, captureResult }) =>
        compileObservedStage<C>(name, stage, hooks, captureResult),
      ),
    ),
  };
}

const executeWithFiber = Symbol.for("efkit.core/lifecycle-execute-with-fiber");

type ExecuteWithFiber<C extends LifecycleContext> = (
  createContext: LifecycleDefinition<C>["context"],
  fiber: Fiber.Fiber<unknown, unknown>,
) => Effect.Effect<unknown, unknown> | Exit.Exit<unknown, unknown>;

export function compileLifecycle<C extends LifecycleContext>(
  definition: Pick<LifecycleDefinition<C>, "name" | "stages">,
): LifecycleExecution<C> {
  const execute = compileStages(definition);
  const trace = prepareTrace("efkit.lifecycle", () => Context.empty());
  const run: ExecuteWithFiber<C> = (createContext, fiber) => {
    const context = createContext(new LifecycleStore());
    if (observesEmptyStages(fiber.cache)) {
      const scope = Scope.makeUnsafe();
      const mapped = Effect.map(execute.observed(context) ?? Effect.void, () => context.result);
      return trace(
        Effect.onExitPrimitive(Scope.provide(mapped, scope), (exit) =>
          Scope.closeUnsafe(scope, exit),
        ),
        Context.make(CurrentLifecycleContext, context),
      );
    }
    const result = execute.populated(context, fiber);
    if (result === undefined) {
      return Exit.succeed(context.result);
    }
    const scope = Scope.makeUnsafe();
    const mapped = Effect.map(result, () => context.result);
    const prev = fiber.context;
    fiber.setContext(
      Context.add(Context.add(prev, Scope.Scope, scope), CurrentLifecycleContext, context),
    );
    return Effect.onExitPrimitive(mapped, (exit) => {
      fiber.setContext(prev);
      return Scope.closeUnsafe(scope, exit);
    });
  };
  const execution: LifecycleExecution<C> = (createContext) =>
    Effect.withFiber((fiber) => run(createContext, fiber) as Effect.Effect<unknown, unknown>);
  (execution as unknown as Record<symbol, unknown>)[executeWithFiber] = run;
  return execution;
}
