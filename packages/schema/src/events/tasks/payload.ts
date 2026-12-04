import type { ServiceClass } from "@efkit/core/contracts";
import type { TaskContext } from "@efkit/tasks";
import { applyDecorators, SetMetadata } from "@efkit/core/extension";
import { UseMiddleware } from "@efkit/events";
import { TaskPayloadMiddleware, taskMetadata } from "@efkit/tasks";
import { Schema } from "effect";
import { BasePayload } from "../../payload/base-payload.js";

type NotAny<T> = 0 extends 1 & T ? never : unknown;

/** `unknown` when `C` and `TaskContext<S>` are the same type; a wider or narrower context does not qualify. */
type ExactContext<C, S extends Schema.Constraint> = [TaskContext<S>] extends [C]
  ? [C] extends [TaskContext<S>]
    ? NotAny<C>
    : never
  : never;

/**
 * `@Payload(Model)` — the task input is decoded into `context.payload`. `Model` must be the registry schema
 * of the task, and the handler's `handle` must take exactly that model's `TaskContext`.
 */
export function Payload<const S extends Schema.Constraint>(model: S) {
  return applyDecorators(
    BasePayload(model),
    SetMetadata(taskMetadata.payload, model),
    UseMiddleware(TaskPayloadMiddleware, { model }),
  ) as <C>(target: ServiceClass<{ handle: (context: C) => unknown } & ExactContext<C, S>>) => void;
}
