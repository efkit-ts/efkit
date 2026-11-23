import { metadata } from "@effex/core/extension";
import { applyDecorators } from "@effex/core/extension";
import { UseMiddleware } from "@effex/events";
import { CliMiddlewareId, CliPayloadMiddleware, commandFlags, declarations } from "@effex/cli";
import { BasePayload } from "../../payload/base-payload.js";
import type { Class } from "@effex/core/contracts";
import type { CommandFields } from "@effex/cli";

/** `@Payload({ name: Model, ... })` — flags parsed by the CLI payload middleware. */
export function Payload<const Fields extends CommandFields>(fields: Fields) {
  const { flags, decode } = commandFlags(fields);
  return applyDecorators(
    UseMiddleware(CliPayloadMiddleware, { decode }, { id: CliMiddlewareId.payload }),
    BasePayload(fields),
    (target: Class) => {
      if (metadata.has(declarations.payload, target)) {
        throw new Error(`${target.name} already has a CLI @Payload declaration`);
      }
      metadata.set(declarations.payload, target, flags);
    },
  );
}
