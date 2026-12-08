import { createApplication } from "@efkit/app";
import { Effect } from "effect";
import { AppModule } from "./app.js";
import { config } from "./config/application.js";

await Effect.runPromise(createApplication(AppModule, config));
