import type { Schema } from "effect";
import { SetMetadata, applyDecorators } from "@efkit/core/extension";
import { UseMiddleware } from "@efkit/events";
import { TaskPayloadMiddleware, taskMetadata } from "@efkit/tasks";

/** What `@efkit/schema/tasks` composes, without `BasePayload`: that package depends on this one. */
export function payload(model: Schema.Constraint) {
  return applyDecorators(
    SetMetadata(taskMetadata.payload, model),
    UseMiddleware(TaskPayloadMiddleware, { model }),
  );
}
