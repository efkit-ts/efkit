import type { CommandContext, CommandPayload } from "@efkit/cli";
import { serviceKey } from "@efkit/core";
import { Effect } from "effect";
import { CapabilitySelector } from "../../../../contracts/abstracts/capability-selector.abstract.js";
import { moduleAddFields } from "../consts/module-add-fields.consts.js";

export class ResolveModuleOptions {
  handle(context: CommandContext<CommandPayload<typeof moduleAddFields>>) {
    return Effect.gen(function* () {
      const selector = yield* serviceKey(CapabilitySelector);
      const payload = context.payload;
      const { spec, adapter } = yield* selector.select(payload.capability, payload.adapter, false);
      return {
        input: {
          name: payload.name,
          spec,
          adapter,
          efkitSource: payload["efkit-source"],
          install: payload.install,
          force: payload.force,
        },
        database: payload.database,
        connection: payload.connection,
      };
    });
  }
}
