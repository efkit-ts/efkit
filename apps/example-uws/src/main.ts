import { NodeRuntime, NodeServices } from "@effect/platform-node";
import { createApplication } from "@effex/app";
import * as UwsHttpService from "@effex/http-uws";
import { ConfigProvider, Effect } from "effect";
import { AppModule } from "./app.js";
import { http } from "./config/http.js";

// An empty variable is present, so only an absent one takes its default.
const program = Effect.map(
  http.parse(ConfigProvider.fromEnv({ preserveEmptyStrings: true })),
  (options) =>
    createApplication(AppModule, {
      config: { name: "uws-example", logger: { level: "Info" } },
    }).pipe(Effect.provide([NodeServices.layer, UwsHttpService.layer(options)])),
);

NodeRuntime.runMain(program);
