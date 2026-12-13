import type { MetadataReader } from "@efkit/core/contracts";
import type { HandlerClass } from "@efkit/events";
import type { RpcRegistration } from "@efkit/rpc";
import { documentation } from "@efkit/core";
import { EventModule, eventName } from "@efkit/events";
import { Schema } from "effect";
import type { TrpcMethod } from "../types/trpc.js";

const procedureEvent = "trpc:";

/** What `@Procedure` declared: the procedure and its type are the event's own name, `trpc:<type>.<name>`. */
function procedureOf(identity: string | undefined): TrpcMethod | undefined {
  if (identity === undefined || !identity.startsWith(procedureEvent)) {
    return undefined;
  }
  const separator = identity.indexOf(".", procedureEvent.length);
  const type = identity.slice(procedureEvent.length, separator);
  const name = identity.slice(separator + 1);
  return separator === -1 || name === "" || (type !== "query" && type !== "mutation")
    ? undefined
    : { name, type };
}

/** The procedure's input and output schemas, as `@efkit/schema/trpc` declared them. */
function schemasOf(handler: HandlerClass, metadata: MetadataReader) {
  const input = metadata.get(documentation.payload, handler);
  const output = metadata.get(documentation.responses, handler)?.[0]?.model;
  if (!Schema.isSchema(input) || !Schema.isSchema(output)) {
    throw new TypeError(
      `${handler.name} must be a registered tRPC handler with @Procedure, @Payload and @Response`,
    );
  }
  return { input, output };
}

/** The procedures the registrations declare, each with its schemas, event, handler class and owner. */
export function trpcMethods(registrations: readonly RpcRegistration[], metadata: MetadataReader) {
  const names = new Set<string>();
  return registrations.flatMap(({ owner, handlers }) =>
    handlers.map((handler) => {
      const declared = EventModule.getEvent(handler, metadata);
      const procedure = procedureOf(declared === undefined ? undefined : eventName(declared));
      if (!procedure || !declared) {
        throw new TypeError(
          `${handler.name} must be a registered tRPC handler with @Procedure, @Payload and @Response`,
        );
      }
      if (names.has(procedure.name)) {
        throw new Error(`Duplicate tRPC procedure ${procedure.name}`);
      }
      names.add(procedure.name);
      return {
        ...procedure,
        owner,
        event: declared,
        handler,
        ...schemasOf(handler, metadata),
      };
    }),
  );
}
