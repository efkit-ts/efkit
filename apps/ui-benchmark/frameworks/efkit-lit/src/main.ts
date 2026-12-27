import { NodeHttpServer, NodeRuntime } from "@effect/platform-node";
import { createApplication } from "@efkit/app";
import { LitUiPlatform } from "@efkit/ui-platform-lit";
import { Effect } from "effect";
import * as Logger from "effect/Logger";
import { createServer } from "node:http";
import { AppModule } from "./app.js";

const port = Number(process.env.PORT ?? 3000);

NodeRuntime.runMain(
  createApplication(AppModule, { app: { name: "ui-benchmark-efkit-lit" } }).pipe(
    Effect.provide([
      Logger.layer([]),
      NodeHttpServer.layer(createServer, { port }),
      LitUiPlatform.layer({ streaming: true }),
    ]),
  ),
);
