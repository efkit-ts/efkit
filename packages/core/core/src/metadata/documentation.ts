import type { DeclaredResponse } from "../types/documentation.js";
import { createToken } from "../extension.js";

/**
 * Shared declaration metadata. `@efkit/schema` writes a handler's operation,
 * payload and responses through these core-hosted tokens; OpenAPI and AsyncAPI
 * generation read them from `@efkit/schema`, CLI help from `@efkit/cli`, and a
 * transport reads the payload and response its decorators declared. No
 * transport depends on the schema package, and none declares them a second
 * time under a key of its own.
 */
export const documentation = Object.freeze({
  operation: createToken<{ readonly summary?: string } & Record<string, unknown>>(
    "documentation:operation",
  ),
  /** The model a handler accepts, as its `@Payload` declared it. */
  payload: createToken<unknown>("documentation:payload"),
  /** The responses a handler or a module declares, once per status. */
  responses: createToken<readonly DeclaredResponse[]>("documentation:responses"),
});
