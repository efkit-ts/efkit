import { NodeHttpServer, NodeRuntime } from "@effect/platform-node";
import { createApplication } from "@efkit/app";
import { RippleUiPlatform } from "@efkit/ui-platform-ripple";
import { Effect } from "effect";
import * as Logger from "effect/Logger";
import { createServer } from "node:http";
import { AppModule } from "./app.js";

const port = Number(process.env.PORT ?? 3000);

NodeRuntime.runMain(
  createApplication(AppModule, { app: { name: "ui-benchmark-efkit-ripple" } }).pipe(
    Effect.provide([
      Logger.layer([]),
      NodeHttpServer.layer(createServer, { port }),
      RippleUiPlatform.layer({ streaming: true }),
    ]),
  ),
);
