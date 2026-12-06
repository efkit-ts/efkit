import { NodeRuntime, NodeServices } from "@effect/platform-node";
import { createApplication } from "@efkit/app";
import { CliInvocation } from "@efkit/cli";
import { Effect } from "effect";
import { AppModule } from "./app.js";

NodeRuntime.runMain(
  createApplication(AppModule).pipe(
    Effect.provideService(CliInvocation, {
      name: "greeting",
      version: "0.0.0",
      args: process.argv.slice(2),
    }),
    Effect.provide(NodeServices.layer),
  ),
);
