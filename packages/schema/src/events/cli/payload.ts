import type { CommandFields } from "@effex/cli";
import type { Class } from "@effex/core/contracts";
import { CliMiddlewareId, CliPayloadMiddleware, commandFlags, declarations } from "@effex/cli";
import { applyDecorators, metadata } from "@effex/core/extension";
import { UseMiddleware } from "@effex/events";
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
