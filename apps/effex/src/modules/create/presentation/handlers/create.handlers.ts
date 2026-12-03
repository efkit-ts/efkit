import type { CommandContext, CommandPayload } from "@effex/cli";
import { Command, Doc, Optional, Switch } from "@effex/cli";
import { serviceKey } from "@effex/core";
import { Payload } from "@effex/schema/cli";
import { Effect, Schema } from "effect";
import { Installer } from "../../../../contracts/abstracts/installer.abstract.js";
import { Prompter } from "../../../../contracts/abstracts/prompter.abstract.js";
import { fromPromise } from "../../../../lib/promise.lib.js";
import { CreateService } from "../../application/services/create.service.js";

const fields = {
  name: Schema.String,
  cli: Switch,
  runtime: Optional(Schema.String),
  "package-manager": Optional(Schema.String),
  "effex-source": Optional(Schema.String),
  install: Switch,
  force: Switch,
};

@Command({ command: "create" })
@Doc("Create an Effex application.")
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
          runtime,
          packageManager,
          effexSource: payload["effex-source"],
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
