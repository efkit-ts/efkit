import { metadata } from "@effex/core/extension";
import { UseMiddleware } from "@effex/events";
import { commandFlags } from "../commands/flags.js";
import { declarations } from "../metadata/declarations.js";
import { CliPayloadMiddleware } from "../middleware/payload.js";
import { CliMiddlewareId } from "../middleware/ids.js";
import type { HandlerClass } from "@effex/events";
import type { CommandContext, CommandFields, CommandPayload } from "../types/command.js";

export function Payload<const Fields extends CommandFields>(fields: Fields) {
  const { flags, decode } = commandFlags(fields);
  const attach = UseMiddleware(CliPayloadMiddleware, { decode }, { id: CliMiddlewareId.payload });
  return (
    target: HandlerClass & {
      readonly prototype: {
        readonly handle: (context: CommandContext<CommandPayload<Fields>>) => unknown;
      };
    },
  ): void => {
    if (metadata.has(declarations.payload, target)) {
      throw new Error(`${target.name} already has a CLI @Payload declaration`);
    }
    metadata.set(declarations.payload, target, flags);
    attach(target);
  };
}
