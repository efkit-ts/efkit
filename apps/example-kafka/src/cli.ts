import { NodeRuntime, NodeServices } from "@effect/platform-node";
import { createApplication } from "@efkit/app";
import { CliInvocation } from "@efkit/cli";
import { Module } from "@efkit/core";
import { UseSchemaCli } from "@efkit/schema-cli";
import { ConfigProvider, Effect } from "effect";
import { createAppModule } from "./app.js";
import { kafka } from "./config/kafka.js";

// An empty variable is present, so only an absent one takes its default.
const program = Effect.flatMap(
  kafka.parse(ConfigProvider.fromEnv({ preserveEmptyStrings: true })),
  (settings) => {
    @Module()
    @UseSchemaCli({ root: createAppModule(settings) })
    class CliApp {}

    return createApplication(CliApp, { config: { logger: { level: "Error" } } }).pipe(
      Effect.provideService(CliInvocation, {
        name: "orders",
        version: "0.0.0",
        args: process.argv.slice(2),
      }),
      Effect.provide(NodeServices.layer),
    );
  },
);

NodeRuntime.runMain(program);
