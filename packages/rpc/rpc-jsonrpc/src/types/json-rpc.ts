import type { ModuleClass } from "@efkit/core/contracts";
import type { EventKey, HandlerClass } from "@efkit/events";
import type { Schema } from "effect";

/** What `@JsonRpcMethod`, `@Payload` and `@Response` declare for a handler: its name, event, schemas and owner. */
export interface JsonRpcMethodDeclaration {
  readonly name: string;
  readonly owner: ModuleClass;
  readonly event: EventKey;
  readonly handler: HandlerClass;
  readonly payload: Schema.Top;
  readonly response: Schema.Top;
}
