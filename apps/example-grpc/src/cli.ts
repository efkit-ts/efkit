import { NodeRuntime, NodeServices } from "@effect/platform-node";
import { createApplication } from "@effex/app";
import { CliInvocation, Command, Doc, UseCli } from "@effex/cli";
import { Module } from "@effex/core";
import { GrpcModule } from "@effex/rpc-grpc";
import { Effect } from "effect";
import { writeFile } from "node:fs/promises";
import { AppModule } from "./app.js";

@Command({ command: "proto" })
@Doc("Export the server's protobuf contract.")
class ExportProtoHandler {
  async handle() {
    for (const proto of GrpcModule.getProtoFiles(AppModule)) {
      await writeFile(new URL(proto.name, import.meta.url), proto.content);
    }
  }
}

@Module()
@UseCli({ handlers: [ExportProtoHandler] })
class CliApp {}

NodeRuntime.runMain(
  createApplication(CliApp, { config: { logger: { level: "Error" } } }).pipe(
    Effect.provideService(CliInvocation, {
      name: "greeter",
      version: "0.0.0",
      args: process.argv.slice(2),
    }),
    Effect.provide(NodeServices.layer),
  ),
);
