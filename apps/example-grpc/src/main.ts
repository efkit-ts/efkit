import { NodeRuntime } from "@effect/platform-node";
import { createApplication } from "@effex/app";
import { GrpcServer } from "@effex/rpc-grpc";
import { ServerCredentials } from "@grpc/grpc-js";
import { Effect } from "effect";
import { AppModule } from "./app.js";

NodeRuntime.runMain(
  createApplication(AppModule).pipe(
    Effect.provide(
      GrpcServer.layer({
        address: `127.0.0.1:${process.env["GRPC_PORT"] ?? "50051"}`,
        credentials: ServerCredentials.createInsecure(),
      }),
    ),
  ),
);
