import type { Class, MetadataReader } from "@effex/core/contracts";
import { metadata } from "@effex/core/extension";
import { EventModule } from "@effex/events";
import { HttpPayloadMiddleware } from "../middleware/payload.js";
import { assertPayloadOptions } from "./assert-payload-options.js";

export function getPayload(target: Class, reader: MetadataReader = metadata) {
  const attached = EventModule.getMiddleware(target, reader).filter(
    (entry) => entry.middleware === HttpPayloadMiddleware,
  );
  if (attached.length > 1) {
    throw new Error(`${target.name} has multiple HTTP payload declarations`);
  }
  const registration = attached[0];
  if (!registration) {
    return undefined;
  }
  assertPayloadOptions(registration.parameters);
  return registration.parameters;
}
