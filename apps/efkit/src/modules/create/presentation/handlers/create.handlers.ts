import type { CommandContext, CommandPayload } from "@efkit/cli";
import { Command, Optional, Switch } from "@efkit/cli";
import { serviceKey } from "@efkit/core";
import { Operation } from "@efkit/schema";
import { Payload } from "@efkit/schema/cli";
import { Effect, Schema } from "effect";
import { Installer } from "../../../../contracts/abstracts/installer.abstract.js";
import { Prompter } from "../../../../contracts/abstracts/prompter.abstract.js";
import { fromPromise } from "../../../../lib/promise.lib.js";
import { CreateService } from "../../application/services/create.service.js";

const fields = {
  name: Schema.String,
  cli: Switch,
  ui: Optional(Schema.String),
  runtime: Optional(Schema.String),
  "package-manager": Optional(Schema.String),
  "efkit-source": Optional(Schema.String),
  install: Switch,
  force: Switch,
};

@Command({ command: "create" })
@Operation({ description: "Create an Efkit application." })
@Payload(fields)
export class CreateHandler {
  handle(context: CommandContext<CommandPayload<typeof fields>>) {
    return Effect.gen(function* () {
      const create = yield* serviceKey(CreateService);
      const prompter = yield* serviceKey(Prompter);
      const installer = yield* serviceKey(Installer);
      const payload = context.payload;
      const runtime = yield* prompter.choose(payload.runtime, "runtime", ["node", "bun"]);
      const packageManager = yield* prompter.choose(payload["package-manager"], "package-manager", [
        "pnpm",
        "npm",
        "yarn",
        "bun",
      ]);
      const directory = yield* fromPromise(() =>
        create.run({
          name: payload.name,
          cli: payload.cli,
          ui: payload.ui,
          runtime,
          packageManager,
          efkitSource: payload["efkit-source"],
          install: payload.install,
          force: payload.force,
        }),
      );
      if (payload.install) {
        yield* installer.install(packageManager, directory);
      }
    });
  }
}
