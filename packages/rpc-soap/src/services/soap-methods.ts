import type { MetadataReader } from "@effex/core/contracts";
import type { RpcRegistration } from "@effex/rpc";
import { EventModule } from "@effex/events";
import { SoapOperation } from "../decorators/operation.js";

/** The operations the registrations declare, each with its event and owner. */
export function soapMethods(registrations: readonly RpcRegistration[], metadata: MetadataReader) {
  const names = new Set<string>();
  return registrations.flatMap(({ owner, handlers }) =>
    handlers.map((handler) => {
      const method = metadata.get(SoapOperation.declaration, handler);
      if (!method) {
        throw new TypeError(`${handler.name} must declare a SOAP operation`);
      }
      const name = `${method.service}.${method.port}.${method.operation}`;
      if (names.has(name)) {
        throw new Error(`Duplicate SOAP operation ${name}`);
      }
      names.add(name);
      return { ...method, owner, event: EventModule.getEvent(handler, metadata)! };
    }),
  );
}
