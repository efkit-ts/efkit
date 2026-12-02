import type { CommandContext, CommandPayload } from "@effex/cli";
import { Command, Doc, Optional, Switch } from "@effex/cli";
import { Payload } from "@effex/schema/cli";
import { Effect, Schema } from "effect";
import { CapabilitySelector } from "../../../../contracts/abstracts/capability-selector.abstract.js";
import { ModuleScaffolder } from "../../../../contracts/abstracts/module-scaffolder.abstract.js";

const fields = {
  name: Schema.String,
  capability: Optional(Schema.String),
  adapter: Optional(Schema.String),
  "effex-source": Optional(Schema.String),
  install: Switch,
  force: Switch,
};

@Command({ command: "module:add" })
@Doc("Add a module to an Effex application.")
@Payload(fields)
export class ModuleAddHandler {
  constructor(
    private readonly scaffolder: ModuleScaffolder,
    private readonly selector: CapabilitySelector,
  ) {}
  handle(context: CommandContext<CommandPayload<typeof fields>>) {
    return Effect.gen({ self: this }, function* () {
      const payload = context.payload;
      const { spec, adapter } = yield* this.selector.select(
        payload.capability,
        payload.adapter,
        false,
      );
      yield* Effect.tryPromise({
        try: () =>
          this.scaffolder.addModule({
            name: payload.name,
            spec,
            adapter,
            effexSource: payload["effex-source"],
            install: payload.install,
            force: payload.force,
          }),
        catch: (error) => error,
      });
    });
  }
}
