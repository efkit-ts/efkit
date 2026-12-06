import type { CommandContext, CommandPayload } from "@efkit/cli";
import { Command, Optional, Switch } from "@efkit/cli";
import { serviceKey } from "@efkit/core";
import { Operation } from "@efkit/schema";
import { Payload } from "@efkit/schema/cli";
import { Effect, Schema } from "effect";
import { CapabilitySelector } from "../../../../contracts/abstracts/capability-selector.abstract.js";
import { ModuleScaffolder } from "../../../../contracts/abstracts/module-scaffolder.abstract.js";

const fields = {
  feature: Schema.String,
  module: Schema.String,
  adapter: Optional(Schema.String),
  "efkit-source": Optional(Schema.String),
  install: Switch,
};

@Command({ command: "feature:add" })
@Operation({ description: "Add a capability to an existing module." })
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
        efkitSource: payload["efkit-source"],
        install: payload.install,
        force: false,
      });
    });
  }
}
