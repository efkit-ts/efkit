import { NodeRuntime, NodeServices } from "@effect/platform-node";
import { createApplication } from "@effex/app";
import { CliInvocation } from "@effex/cli";
import { Module } from "@effex/core";
import { UseSchemaCli } from "@effex/schema-cli";
import { Effect } from "effect";
import { AppModule } from "./app.js";

@Module()
@UseSchemaCli({ root: AppModule })
class CliApp {}

NodeRuntime.runMain(
  createApplication(CliApp, { config: { logger: { level: "Error" } } }).pipe(
    Effect.provideService(CliInvocation, {
      name: "protocols",
      version: "0.0.0",
      args: process.argv.slice(2),
    }),
    Effect.provide(NodeServices.layer),
  ),
);
