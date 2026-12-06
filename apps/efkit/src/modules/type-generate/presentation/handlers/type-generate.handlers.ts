import type { CommandContext, CommandPayload } from "@efkit/cli";
import { Command, Optional, Switch } from "@efkit/cli";
import { serviceKey } from "@efkit/core";
import { Operation } from "@efkit/schema";
import { Payload } from "@efkit/schema/cli";
import { Effect, Schema } from "effect";
import { TypeGenerator } from "../../../../contracts/abstracts/type-generator.abstract.js";

const fields = {
  type: Schema.String,
  schema: Schema.String,
  header: Optional(Schema.String),
  out: Optional(Schema.String),
  force: Switch,
};

@Command({ command: "type:generate" })
@Operation({ description: "Generate client types from an external schema." })
@Payload(fields)
export class TypeGenerateHandler {
  handle(context: CommandContext<CommandPayload<typeof fields>>) {
    return Effect.gen(function* () {
      const generator = yield* serviceKey(TypeGenerator);
      return yield* generator.generate(context.payload);
    });
  }
}
