import type { CommandContext, CommandPayload } from "@efkit/cli";
import { Command, Doc, Optional, Switch } from "@efkit/cli";
import { serviceKey } from "@efkit/core";
import { Payload } from "@efkit/schema/cli";
import { Effect, Schema } from "effect";
import { CapabilitySelector } from "../../../../contracts/abstracts/capability-selector.abstract.js";
import { ModuleScaffolder } from "../../../../contracts/abstracts/module-scaffolder.abstract.js";

const fields = {
  name: Schema.String,
  capability: Optional(Schema.String),
  adapter: Optional(Schema.String),
  "efkit-source": Optional(Schema.String),
  install: Switch,
  force: Switch,
};

@Command({ command: "module:add" })
@Doc("Add a module to an Efkit application.")
@Payload(fields)
export class ModuleAddHandler {
  handle(context: CommandContext<CommandPayload<typeof fields>>) {
    return Effect.gen(function* () {
      const scaffolder = yield* serviceKey(ModuleScaffolder);
      const selector = yield* serviceKey(CapabilitySelector);
      const payload = context.payload;
      const { spec, adapter } = yield* selector.select(payload.capability, payload.adapter, false);
      return yield* scaffolder.addModule({
        name: payload.name,
        spec,
        adapter,
        efkitSource: payload["efkit-source"],
        install: payload.install,
        force: payload.force,
      });
    });
  }
}
