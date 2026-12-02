#!/usr/bin/env node
import { NodeRuntime, NodeServices } from "@effect/platform-node";
import { createApplication } from "@effex/app";
import { CliInvocation } from "@effex/cli";
import { Effect } from "effect";
import { AppModule } from "./app.js";

const [first, ...rest] = process.argv.slice(2);
const args =
  first && !first.startsWith("-")
    ? ["create", "--name", first, ...rest]
    : ["create", ...process.argv.slice(2)];
NodeRuntime.runMain(
  createApplication(AppModule, { config: { logger: { level: "Info" } } }).pipe(
    Effect.provideService(CliInvocation, { name: "effex", version: "0.0.0", args }),
    Effect.provide(NodeServices.layer),
  ),
);
