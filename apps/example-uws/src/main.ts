import { NodeRuntime, NodeServices } from "@effect/platform-node";
import { createApplication } from "@effex/app";
import * as UwsHttpService from "@effex/http-uws";
import { Effect } from "effect";
import { AppModule } from "./app.js";
import { http } from "./config/http.js";

const program = createApplication(AppModule, {
  config: { name: "uws-example", logger: { level: "Info" } },
});

NodeRuntime.runMain(program.pipe(Effect.provide([NodeServices.layer, UwsHttpService.layer(http)])));
