import { NodeHttpServer, NodeRuntime } from "@effect/platform-node";
import { createApplication } from "@effex/app";
import { Effect } from "effect";
import { createServer } from "node:http";
import { AppModule } from "./app.js";

NodeRuntime.runMain(
  createApplication(AppModule).pipe(
    Effect.provide(
      NodeHttpServer.layer(createServer, { port: Number(process.env["TRPC_PORT"] ?? 3001) }),
    ),
  ),
);
