import type { CommandContext, CommandPayload } from "@effex/cli";
import { Command, Doc, Optional, Switch } from "@effex/cli";
import { serviceKey } from "@effex/core";
import { Payload } from "@effex/schema/cli";
import { Effect, Schema } from "effect";
import { CapabilitySelector } from "../../../../contracts/abstracts/capability-selector.abstract.js";
import { ModuleScaffolder } from "../../../../contracts/abstracts/module-scaffolder.abstract.js";

const fields = {
  feature: Schema.String,
  module: Schema.String,
  adapter: Optional(Schema.String),
  "effex-source": Optional(Schema.String),
  install: Switch,
};

@Command({ command: "feature:add" })
@Doc("Add a capability to an existing module.")
@Payload(fields)
export class FeatureAddHandler {
  handle(context: CommandContext<CommandPayload<typeof fields>>) {
    return Effect.gen(function* () {
      const scaffolder = yield* serviceKey(ModuleScaffolder);
      const selector = yield* serviceKey(CapabilitySelector);
      const payload = context.payload;
      const { spec, adapter } = yield* selector.select(payload.feature, payload.adapter, true);
      return yield* scaffolder.addFeature({
        name: payload.module,
        spec,
        adapter,
        effexSource: payload["effex-source"],
        install: payload.install,
        force: false,
      });
    });
  }
}
