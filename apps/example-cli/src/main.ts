import { createApplication } from "@effex/app";
import { ConfigProvider, Effect } from "effect";
import { AppModule } from "./app.js";
import { config } from "./config/application.js";

// An empty variable is present, so only an absent one takes its default.
const settings = await Effect.runPromise(
  config.parse(ConfigProvider.fromEnv({ preserveEmptyStrings: true })),
);

await Effect.runPromise(
  createApplication(AppModule, {
    config: {
      name: settings.name,
      logger: { level: "Info", includeTimestamp: settings.includeTimestamp },
      greetingPrefix: settings.greetingPrefix,
      greetingSuffix: settings.greetingSuffix,
      recipient: process.argv[2] ?? "Effex",
    },
  }),
);
