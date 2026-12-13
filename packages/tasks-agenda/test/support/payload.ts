import type { Schema } from "effect";
import { documentation } from "@efkit/core";
import { SetMetadata, applyDecorators } from "@efkit/core/extension";
import { UseMiddleware } from "@efkit/events";
import { TaskPayloadMiddleware } from "@efkit/tasks";

/** What `@efkit/schema/tasks` composes, without `BasePayload`: that package depends on this one. */
export function payload(model: Schema.Constraint) {
  return applyDecorators(
    SetMetadata(documentation.payload, model),
    UseMiddleware(TaskPayloadMiddleware, { model }),
  );
}
