import type { LifecycleContext } from "@efkit/core";
import { CurrentLifecycle } from "@efkit/core";
import { AnyLifecycle, EventPriority, Middleware, OnStage } from "@efkit/events";
import * as Clock from "effect/Clock";
import * as Context from "effect/Context";
import * as Effect from "effect/Effect";
import * as Exit from "effect/Exit";
import * as Scope from "effect/Scope";
import type { MetricPlan } from "../planning/metric-plan.js";
import { MetricRun } from "../planning/metric-run.js";
import { MetricRunKey } from "../tokens/metric-run.js";

function openCurrent(run: MetricRun): Effect.Effect<void> {
  return Effect.withFiber((fiber) => {
    run.open(Context.getUnsafe(fiber.context, CurrentLifecycle).stage);
    return Effect.void;
  });
}

function start(context: LifecycleContext, plan: MetricPlan): Effect.Effect<void> {
  return Effect.withFiber((fiber) => {
    const current = Context.getUnsafe(fiber.context, CurrentLifecycle);
    const run = new MetricRun(plan, current.name, fiber.context, fiber.getRef(Clock.Clock));
    context.store.set(MetricRunKey, run);
    if (plan.named) {
      run.open(current.stage);
    }
    return Scope.addFinalizerExit(Context.getUnsafe(fiber.context, Scope.Scope), (exit) =>
      Effect.sync(() => run.finish(Exit.isSuccess(exit))),
    );
  });
}

/**
 * Records a handler's `@Metric` declarations in every stage of whichever lifecycle it runs in.
 * The first before stage starts the run and the lifecycle scope's exit finishes it.
 */
@Middleware()
export class MetricMiddleware {
  @OnStage(AnyLifecycle, "before", { priority: EventPriority.FIRST })
  enterBefore(context: LifecycleContext, plan: MetricPlan) {
    if (!context.store.has(MetricRunKey)) {
      return start(context, plan);
    }
    if (plan.staged.length === 0) {
      return undefined;
    }
    const run = context.store.get(MetricRunKey);
    run.discardHandle();
    return plan.named ? openCurrent(run) : undefined;
  }

  @OnStage(AnyLifecycle, "before", { priority: EventPriority.LAST })
  leaveBefore(context: LifecycleContext, plan: MetricPlan) {
    if (plan.staged.length > 0) {
      const run = context.store.get(MetricRunKey);
      run.close(true);
      run.open("handle");
    }
  }

  @OnStage(AnyLifecycle, "after", { priority: EventPriority.FIRST })
  enterAfter(context: LifecycleContext, plan: MetricPlan) {
    if (plan.staged.length === 0 || !context.store.has(MetricRunKey)) {
      return undefined;
    }
    const run = context.store.get(MetricRunKey);
    run.close(true);
    return plan.named ? openCurrent(run) : undefined;
  }

  @OnStage(AnyLifecycle, "after", { priority: EventPriority.LAST })
  leaveAfter(context: LifecycleContext, plan: MetricPlan) {
    if (plan.staged.length > 0 && context.store.has(MetricRunKey)) {
      context.store.get(MetricRunKey).close(true);
    }
  }
}
