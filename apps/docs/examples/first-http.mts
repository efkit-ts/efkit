import { NodeRuntime, NodeServices } from "@effect/platform-node";
import { createApplication } from "@efkit/app";
import * as UwsHttpServer from "@efkit/http-uws";
import { Config, Effect, Schema } from "effect";
import { AppModule } from "./app.js";

const port = Config.schema(
  Schema.Int.check(Schema.isBetween({ minimum: 0, maximum: 65535 })),
  "PORT",
).pipe(Config.withDefault(3000));

NodeRuntime.runMain(
  Effect.flatMap(port, (value) =>
    createApplication(AppModule).pipe(
      Effect.provide([NodeServices.layer, UwsHttpServer.layer({ host: "127.0.0.1", port: value })]),
    ),
  ),
);
