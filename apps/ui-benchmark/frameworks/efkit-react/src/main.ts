import { NodeHttpServer, NodeRuntime } from "@effect/platform-node";
import { createApplication } from "@efkit/app";
import { ReactUiPlatform } from "@efkit/ui-platform-react";
import { Effect } from "effect";
import * as Logger from "effect/Logger";
import { createServer } from "node:http";
import { AppModule } from "./app.js";

const port = Number(process.env.PORT ?? 3000);

NodeRuntime.runMain(
  createApplication(AppModule, { app: { name: "ui-benchmark-efkit-react" } }).pipe(
    Effect.provide([
      Logger.layer([]),
      NodeHttpServer.layer(createServer, { port }),
      ReactUiPlatform.layer({ streaming: true }),
    ]),
  ),
);
