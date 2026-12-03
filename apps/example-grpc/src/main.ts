import { NodeRuntime } from "@effect/platform-node";
import { createApplication } from "@effex/app";
import { ConfigProvider, Effect } from "effect";
import { createAppModule } from "./app.js";
import { grpc } from "./config/grpc.js";

// An empty variable is present, so only an absent one takes its default.
NodeRuntime.runMain(
  Effect.flatMap(grpc.parse(ConfigProvider.fromEnv({ preserveEmptyStrings: true })), (settings) =>
    createApplication(createAppModule(settings)),
  ),
);
