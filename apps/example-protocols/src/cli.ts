import { NodeRuntime, NodeServices } from "@effect/platform-node";
import { createApplication } from "@effex/app";
import { CliInvocation } from "@effex/cli";
import { Module } from "@effex/core";
import { UseSchemaCli } from "@effex/schema-cli";
import { ConfigProvider, Effect } from "effect";
import { createAppModule } from "./app.js";
import { protocols } from "./config/protocols.js";

// An empty variable is present, so only an absent one takes its default.
const program = Effect.flatMap(
  protocols.parse(ConfigProvider.fromEnv({ preserveEmptyStrings: true })),
  (settings) => {
    @Module()
    @UseSchemaCli({ root: createAppModule(settings) })
    class CliApp {}

    return createApplication(CliApp, { config: { logger: { level: "Error" } } }).pipe(
      Effect.provideService(CliInvocation, {
        name: "protocols",
        version: "0.0.0",
        args: process.argv.slice(2),
      }),
      Effect.provide(NodeServices.layer),
    );
  },
);

NodeRuntime.runMain(program);
