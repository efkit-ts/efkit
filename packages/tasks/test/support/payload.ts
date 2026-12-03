import type { Schema } from "effect";
import { SetMetadata, applyDecorators } from "@effex/core/extension";
import { UseMiddleware } from "@effex/events";
import { TaskPayloadMiddleware, taskMetadata } from "@effex/tasks";

/** What `@effex/schema/tasks` composes, without `BasePayload`: that package depends on this one. */
export function payload(model: Schema.Constraint) {
  return applyDecorators(
    SetMetadata(taskMetadata.payload, model),
    UseMiddleware(TaskPayloadMiddleware, { model }),
  );
}
