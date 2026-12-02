import type { CommandContext, CommandPayload } from "@effex/cli";
import { Command, Doc, Optional, Switch } from "@effex/cli";
import { Payload } from "@effex/schema/cli";
import { Schema } from "effect";
import { TypeGenerator } from "../../../../contracts/abstracts/type-generator.abstract.js";

const fields = {
  type: Schema.String,
  schema: Schema.String,
  header: Optional(Schema.String),
  out: Optional(Schema.String),
  force: Switch,
};

@Command({ command: "type:generate" })
@Doc("Generate client types from an external schema.")
@Payload(fields)
export class TypeGenerateHandler {
  constructor(private readonly generator: TypeGenerator) {}

  handle(context: CommandContext<CommandPayload<typeof fields>>) {
    return this.generator.generate(context.payload);
  }
}
