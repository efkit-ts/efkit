import { NodeHttpServer, NodeRuntime } from "@effect/platform-node";
import { createApplication } from "@efkit/app";
import { RippleUiPlatform } from "@efkit/ui-platform-ripple";
import { Effect } from "effect";
import { createServer } from "node:http";
import { AppModule } from "./app.js";

const port = Number(process.env.PORT ?? 3000);

// The host provides the HTTP server and the component runtime, side by side. Pages stream: the
// shell goes out first, and a block still waiting on a server action follows when it settles.
NodeRuntime.runMain(
  createApplication(AppModule, { app: { name: "ui-example", logger: { level: "Info" } } }).pipe(
    Effect.provide([
      NodeHttpServer.layer(createServer, { port }),
      RippleUiPlatform.layer({ streaming: true }),
    ]),
  ),
);
