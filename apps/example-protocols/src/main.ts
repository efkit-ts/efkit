import { NodeHttpServer, NodeRuntime } from "@effect/platform-node";
import { createApplication } from "@effex/app";
import { ConfigProvider, Effect } from "effect";
import { createServer } from "node:http";
import { createAppModule } from "./app.js";
import { protocols } from "./config/protocols.js";

// An empty variable is present, so only an absent one takes its default.
NodeRuntime.runMain(
  Effect.flatMap(
    protocols.parse(ConfigProvider.fromEnv({ preserveEmptyStrings: true })),
    (settings) =>
      createApplication(createAppModule(settings)).pipe(
        Effect.provide(NodeHttpServer.layer(createServer, { port: settings.trpcPort })),
      ),
  ),
);
