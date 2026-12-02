import type { CommandContext, CommandPayload } from "@effex/cli";
import { Command, Doc, Optional, Switch } from "@effex/cli";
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
  constructor(
    private readonly scaffolder: ModuleScaffolder,
    private readonly selector: CapabilitySelector,
  ) {}
  handle(context: CommandContext<CommandPayload<typeof fields>>) {
    return Effect.gen({ self: this }, function* () {
      const payload = context.payload;
      const { spec, adapter } = yield* this.selector.select(payload.feature, payload.adapter, true);
      yield* Effect.tryPromise({
        try: () =>
          this.scaffolder.addFeature({
            name: payload.module,
            spec,
            adapter,
            effexSource: payload["effex-source"],
            install: payload.install,
            force: false,
          }),
        catch: (error) => error,
      });
    });
  }
}
