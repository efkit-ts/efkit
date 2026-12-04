import { NodeRuntime, NodeServices } from "@effect/platform-node";
import { createApplication } from "@efkit/app";
import { CliInvocation } from "@efkit/cli";
import { Module } from "@efkit/core";
import { UseSchemaCli } from "@efkit/schema-cli";
import { Effect } from "effect";
import { AppModule } from "./app.js";

@Module()
@UseSchemaCli({ root: AppModule })
class CliApp {}

NodeRuntime.runMain(
  createApplication(CliApp, { config: { logger: { level: "Error" } } }).pipe(
    Effect.provideService(CliInvocation, {
      name: "uws",
      version: "0.0.0",
      args: process.argv.slice(2),
    }),
    Effect.provide(NodeServices.layer),
  ),
);
