#!/usr/bin/env node
import { NodeRuntime, NodeServices } from "@effect/platform-node";
import { createApplication } from "@efkit/app";
import { CliInvocation } from "@efkit/cli";
import { Effect } from "effect";
import { AppModule } from "./app.js";

const [first, ...rest] = process.argv.slice(2);
const args =
  first && !first.startsWith("-")
    ? ["create", "--name", first, ...rest]
    : ["create", ...process.argv.slice(2)];
NodeRuntime.runMain(
  createApplication(AppModule, { config: { logger: { level: "Info" } } }).pipe(
    Effect.provideService(CliInvocation, { name: "efkit", version: "0.0.0", args }),
    Effect.provide(NodeServices.layer),
  ),
);
