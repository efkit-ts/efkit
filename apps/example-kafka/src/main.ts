import { NodeRuntime } from "@effect/platform-node";
import { createApplication } from "@effex/app";
import { AppModule } from "./app.js";

NodeRuntime.runMain(createApplication(AppModule));
