import type { MetadataReader } from "@efkit/core/contracts";
import type { RpcRegistration } from "@efkit/rpc";
import { EventModule } from "@efkit/events";
import { TrpcProcedure } from "../decorators/procedure.js";

/** The procedures the registrations declare, each with its event and owner. */
export function trpcMethods(registrations: readonly RpcRegistration[], metadata: MetadataReader) {
  const names = new Set<string>();
  return registrations.flatMap(({ owner, handlers }) =>
    handlers.map((handler) => {
      const procedure = metadata.get(TrpcProcedure.declaration, handler);
      if (!procedure) {
        throw new TypeError(`${handler.name} must declare a tRPC procedure`);
      }
      if (names.has(procedure.name)) {
        throw new Error(`Duplicate tRPC procedure ${procedure.name}`);
      }
      names.add(procedure.name);
      return { ...procedure, owner, event: EventModule.getEvent(handler, metadata)! };
    }),
  );
}
