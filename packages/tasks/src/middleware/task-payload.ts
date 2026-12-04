import { Middleware, OnStage } from "@efkit/events";
import { Effect, Schema } from "effect";
import type { TaskContext } from "../types/tasks.js";
import { TaskLifecycle } from "../events/task-lifecycle.js";

/** Decodes `context.input` with the handler's `@Payload` model and writes `context.payload`. */
@Middleware()
export class TaskPayloadMiddleware {
  @OnStage(TaskLifecycle, "validate")
  validate(context: TaskContext, options: { readonly model: Schema.Constraint }) {
    return Effect.asVoid(
      Effect.tap(Schema.decodeUnknownEffect(options.model)(context.input), (payload) =>
        Effect.sync(() => {
          context.payload = payload;
        }),
      ),
    );
  }
}
