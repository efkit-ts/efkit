import type { CommandFields } from "@efkit/cli";
import { CliMiddlewareId, CliPayloadMiddleware, commandFlags } from "@efkit/cli";
import { applyDecorators } from "@efkit/core/extension";
import { UseMiddleware } from "@efkit/events";
import { BasePayload } from "../../payload/base-payload.js";

/** `@Payload({ name: Model, ... })` — flags parsed by the CLI payload middleware. */
export function Payload<const Fields extends CommandFields>(fields: Fields) {
  const { decode } = commandFlags(fields);
  return applyDecorators(
    BasePayload(fields),
    UseMiddleware(CliPayloadMiddleware, { decode }, { id: CliMiddlewareId.payload }),
  );
}
