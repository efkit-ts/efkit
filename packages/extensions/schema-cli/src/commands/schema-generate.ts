import type { CommandContext } from "@efkit/cli";
import type { SchemaGenerator } from "@efkit/schema/generators";
import { Command, Optional } from "@efkit/cli";
import { metadata } from "@efkit/core/extension";
import { inspectModuleGraph } from "@efkit/core/runtime";
import { Operation } from "@efkit/schema";
import { Payload } from "@efkit/schema/cli";
import { Effect, Path, Schema } from "effect";
import type { UseSchemaCliOptions } from "../types/use-schema-cli.js";
import { matchModule } from "../lib/match-module.js";
import { writeFiles } from "../lib/write-files.js";
import { generators } from "../services/generators.js";

class NothingToGenerateError extends Schema.TaggedError<NothingToGenerateError>()(
  "NothingToGenerateError",
  { message: Schema.String },
) {}

class UnknownSchemaTypeError extends Schema.TaggedError<UnknownSchemaTypeError>()(
  "UnknownSchemaTypeError",
  { message: Schema.String },
) {}

// An application that does not install a capability declares nothing its generator could read.
async function installedGenerators() {
  const loaded = await Promise.all(
    generators.map((load) =>
      load().catch((error: unknown) => {
        if ((error as { code?: unknown } | null)?.code === "ERR_MODULE_NOT_FOUND") {
          return undefined;
        }
        throw error;
      }),
    ),
  );
  return loaded.filter((generator) => generator !== undefined);
}

export function schemaGenerateCommand(options: UseSchemaCliOptions) {
  @Command({ command: "schema:generate" })
  @Operation({ description: "Generate a schema from the declarations of a module." })
  @Payload({
    type: Schema.String,
    module: Optional(Schema.String),
    format: Optional(Schema.String),
  })
  class SchemaGenerateHandler {
    handle(context: CommandContext<{ type: string; module?: string; format?: string }>) {
      const { type, module = "all", format = "json" } = context.payload;
      if (format !== "json" && format !== "yaml") {
        throw new Error(`Unknown format "${format}"; supported: json, yaml`);
      }
      if (!/^[a-zA-Z][a-zA-Z0-9_.-]*$/.test(module)) {
        throw new Error(`Invalid module name "${module}"`);
      }
      const graph = inspectModuleGraph(options.root, metadata.fork(), [], { deferInjected: true });
      const owner = module === "all" ? undefined : matchModule(graph.modules, module);
      const generate = (selected: string, installed: readonly SchemaGenerator[]) =>
        installed
          .filter((generator) => generator.type === selected)
          .flatMap((generator) => generator.generate(graph, owner));
      return Effect.gen(function* () {
        const path = yield* Path.Path;
        const installed = yield* Effect.tryPromise(() => installedGenerators());
        // The registered generators name the types; one that is not installed names none.
        const types = [...new Set<string>(installed.map((generator) => generator.type))];
        if (!types.includes(type)) {
          return yield* Effect.fail(
            new UnknownSchemaTypeError({
              message: `Unknown schema type "${type}"; supported: ${types.join(", ") || "none"}`,
            }),
          );
        }
        for (const use of graph.uses) {
          if (use.deferred) {
            console.warn(
              `warning: ${use.owner.name} -> ${use.module.name} has injected options and was skipped`,
            );
          }
        }
        const files = generate(type, installed);
        if (files.length === 0) {
          const available = types.filter((candidate) => generate(candidate, installed).length > 0);
          return yield* Effect.fail(
            new NothingToGenerateError({
              message: `${owner?.name ?? graph.root.name} declares nothing that can produce ${type}; it can generate: ${available.join(", ") || "none"}`,
            }),
          );
        }
        const lines = yield* writeFiles(path.join(options.out ?? "schemas", module), files, format);
        for (const line of lines) {
          console.log(line);
        }
      });
    }
  }
  return SchemaGenerateHandler;
}
