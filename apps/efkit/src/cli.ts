#!/usr/bin/env node
import { BunRuntime, BunServices } from "@effect/platform-bun";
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
const application = createApplication(AppModule, { app: { logger: { level: "Info" } } }).pipe(
  Effect.provideService(CliInvocation, { name: "efkit", version: "0.0.0", args }),
);
if ("Bun" in globalThis) {
  BunRuntime.runMain(application.pipe(Effect.provide(BunServices.layer)));
} else {
  NodeRuntime.runMain(application.pipe(Effect.provide(NodeServices.layer)));
}
