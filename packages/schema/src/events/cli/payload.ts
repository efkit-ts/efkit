import type { CommandFields } from "@efkit/cli";
import type { Class } from "@efkit/core/contracts";
import { CliMiddlewareId, CliPayloadMiddleware, commandFlags, declarations } from "@efkit/cli";
import { applyDecorators, metadata } from "@efkit/core/extension";
import { UseMiddleware } from "@efkit/events";
import { BasePayload } from "../../payload/base-payload.js";

/** `@Payload({ name: Model, ... })` — flags parsed by the CLI payload middleware. */
export function Payload<const Fields extends CommandFields>(fields: Fields) {
  const { flags, decode } = commandFlags(fields);
  return applyDecorators(
    BasePayload(fields),
    UseMiddleware(CliPayloadMiddleware, { decode }, { id: CliMiddlewareId.payload }),
    (target: Class) => {
      metadata.set(declarations.payload, target, flags);
    },
  );
}
