import type { ModuleClass } from "@effex/core/contracts";
import type { EventBus, EventContext, HandlerClass } from "@effex/events";
import type { Cause } from "effect";
import { Effect } from "effect";
import type { TaskJob, TaskPlan } from "../types/task-plan.js";

/**
 * Runs one job through the lifecycle of the handler that declares it, and nowhere else: a fresh store,
 * invocation ID and scope per invocation. Handler failures reach the owner's error handlers first.
 */
export function dispatchTask(
  bus: EventBus,
  owner: ModuleClass,
  plan: TaskPlan,
  handlers: readonly HandlerClass[] = plan.handlers,
): (job: TaskJob) => Effect.Effect<void, unknown> {
  const dispatch = bus.prepareMessageDispatch<EventContext<unknown> & { result: unknown }>(
    handlers,
    {
      source: "tasks",
      module: owner,
    },
  );
  const report = (cause: Cause.Cause<unknown>, step: string) =>
    bus.reportError(cause, { source: "tasks", module: owner, step });
  return (job) =>
    Effect.suspend(() => {
      const declared =
        job.kind === "task" ? plan.tasks.has(job.name) : plan.scheduleIds.has(job.id);
      const key = job.kind === "task" ? `task:${job.name}` : `task:schedule:${job.id}`;
      const missing = new Error(
        `This registration declares no ${job.kind} named "${job.kind === "task" ? job.name : job.id}"`,
      );
      return Effect.gen(function* () {
        if (!declared) {
          return yield* Effect.fail(missing);
        }
        yield* dispatch(key, (store) => ({
          input: job.kind === "task" ? job.input : undefined,
          result: undefined,
          store,
        }));
      }).pipe(
        Effect.asVoid,
        Effect.catchCause((cause) =>
          report(cause, job.kind === "task" ? "task.handle" : "task.schedule"),
        ),
      );
    });
}
