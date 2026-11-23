import { createApplication } from "@effex/app";
import { Effect } from "effect";
import { AppModule } from "./app.js";
import { config } from "./config/application.js";

const program = createApplication(AppModule, config);
await Effect.runPromise(program);
