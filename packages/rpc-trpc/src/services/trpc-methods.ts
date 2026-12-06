import type { MetadataReader } from "@efkit/core/contracts";
import type { RpcRegistration } from "@efkit/rpc";
import { EventModule } from "@efkit/events";
import { trpcDeclarations } from "../metadata/declarations.js";

/** The procedures the registrations declare, each with its schemas, event, handler class and owner. */
export function trpcMethods(registrations: readonly RpcRegistration[], metadata: MetadataReader) {
  const names = new Set<string>();
  return registrations.flatMap(({ owner, handlers }) =>
    handlers.map((handler) => {
      const procedure = metadata.get(trpcDeclarations.procedure, handler);
      const input = metadata.get(trpcDeclarations.payload, handler);
      const output = metadata.get(trpcDeclarations.response, handler);
      if (!procedure || !input || !output) {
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
        event: EventModule.getEvent(handler, metadata)!,
        handler,
        input,
        output,
      };
    }),
  );
}
