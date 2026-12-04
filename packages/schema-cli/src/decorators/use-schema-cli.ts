import { UseCli } from "@efkit/cli";
import type { UseSchemaCliOptions } from "../types/use-schema-cli.js";
import { schemaGenerateCommand } from "../commands/schema-generate.js";

export function UseSchemaCli(options: UseSchemaCliOptions) {
  return UseCli({ handlers: [schemaGenerateCommand(options)] });
}
