import type { MetadataReader } from "@efkit/core/contracts";
import type { HandlerClass } from "@efkit/events";
import type { RpcRegistration } from "@efkit/rpc";
import { documentation } from "@efkit/core";
import { EventModule, eventName } from "@efkit/events";
import { Schema } from "effect";
import type { JsonRpcMethodDeclaration } from "../types/json-rpc.js";

const methodEvent = "jsonrpc:";

/** The method's name is the event's own name after `jsonrpc:`. */
function nameOf(identity: string | undefined): string | undefined {
  if (identity === undefined || !identity.startsWith(methodEvent)) {
    return undefined;
  }
  const name = identity.slice(methodEvent.length);
  return name === "" ? undefined : name;
}

/** The method's parameter and result schemas, as `@efkit/schema/jsonrpc` declared them. */
function schemasOf(handler: HandlerClass, metadata: MetadataReader) {
  const payload = metadata.get(documentation.payload, handler);
  const response = metadata.get(documentation.responses, handler)?.[0]?.model;
  if (!Schema.isSchema(payload) || !Schema.isSchema(response)) {
    throw new TypeError(
      `${handler.name} must be a registered JSON-RPC handler with @JsonRpcMethod, @Payload and @Response`,
    );
  }
  return { payload, response };
}

/** The methods the registrations declare, each with its schemas, event, handler class and owner. */
export function jsonRpcMethods(
  registrations: readonly RpcRegistration[],
  metadata: MetadataReader,
): JsonRpcMethodDeclaration[] {
  const names = new Set<string>();
  return registrations.flatMap(({ owner, handlers }) =>
    handlers.map((handler) => {
      const declared = EventModule.getEvent(handler, metadata);
      const name = nameOf(declared === undefined ? undefined : eventName(declared));
      if (name === undefined || !declared) {
        throw new TypeError(
          `${handler.name} must be a registered JSON-RPC handler with @JsonRpcMethod, @Payload and @Response`,
        );
      }
      if (names.has(name)) {
        throw new Error(`Duplicate JSON-RPC method ${name}`);
      }
      names.add(name);
      return { name, owner, event: declared, handler, ...schemasOf(handler, metadata) };
    }),
  );
}
