import type { ModuleContext } from "@efkit/core";
import type { EventErrorContext } from "@efkit/events";
import type { TaskService } from "@efkit/tasks";
import { describe, expect, it } from "@effect/vitest";
import { createApplication } from "@efkit/app";
import { createToken, Module } from "@efkit/core";
import { SetMetadata, applyDecorators } from "@efkit/core/extension";
import { OnError, UseMiddleware } from "@efkit/events";
import { RateLimit, UseRateLimiter } from "@efkit/rate-limit";
import {
  inProcessTasks,
  OnTask,
  TaskLifecycle,
  TaskPayloadMiddleware,
  taskMetadata,
  UseTasks,
} from "@efkit/tasks";
import { Cause, Deferred, Effect, Schema } from "effect";
import { RateLimiter } from "effect/persistence";
import { runBackground } from "./run-background.js";

describe("in-process task rate limits", () => {
  it.effect(
    "reports exhaustion through the task error path without running the handler again",
    () =>
      Effect.gen(function* () {
        const Order = Schema.Struct({ id: Schema.Number });
        const schemas = { order: Order } as const;
        const tasks = inProcessTasks<typeof schemas>();
        const Tasks = createToken<TaskService<typeof schemas>>("tasks");
        const firstDone = Deferred.makeUnsafe<void>();
        const reported = Deferred.makeUnsafe<EventErrorContext>();
        const done = Deferred.makeUnsafe<void>();
        let runs = 0;
        @OnTask("order")
        @applyDecorators(
          SetMetadata(taskMetadata.payload, Order),
          UseMiddleware(TaskPayloadMiddleware, { model: Order }),
        )
        @RateLimit({
          lifecycle: TaskLifecycle,
          namespace: "tasks",
          limit: 1,
          windowMs: 86_400_000,
          key: () => "one",
        })
        class Handler {
          handle() {
            runs++;
            Deferred.doneUnsafe(firstDone, Effect.void);
          }
        }
        @OnError(RateLimiter.RateLimiterError)
        class Report {
          handle(context: EventErrorContext) {
            Deferred.doneUnsafe(reported, Effect.succeed(context));
          }
        }
        @Module()
        @UseRateLimiter()
        @UseTasks({
          adapter: tasks,
          token: Tasks,
          handlers: [Handler],
          schemas,
          errorHandlers: [Report],
        })
        class Root {
          onApplicationExecute(module: ModuleContext) {
            const adapter = module.get(tasks.token);
            return Effect.gen(function* () {
              yield* Effect.promise(() => adapter.trigger("order", { id: 1 }));
              yield* Deferred.await(firstDone);
              yield* Effect.promise(() => adapter.trigger("order", { id: 2 }));
              const report = yield* Deferred.await(reported);
              const error = Cause.squash(report.cause);
              expect(error).toBeInstanceOf(RateLimiter.RateLimiterError);
              expect((error as RateLimiter.RateLimiterError).reason).toBeInstanceOf(
                RateLimiter.RateLimitExceeded,
              );
              expect(report.input).toBe(error);
              expect(report.step).toBe("task.handle");
              expect(runs).toBe(1);
              yield* Deferred.succeed(done, undefined);
            });
          }
        }
        yield* runBackground(createApplication(Root), done);
      }),
  );
});
