import { createApplication } from "@efkit/app";
import { ConfigProvider, Effect } from "effect";
import { AppModule } from "./app.js";
import { config } from "./config/application.js";

// An empty variable is present, so only an absent one takes its default.
const settings = await Effect.runPromise(
  config.parse(ConfigProvider.fromEnv({ preserveEmptyStrings: true })),
);

await Effect.runPromise(
  createApplication(AppModule, {
    app: { name: settings.name, logger: { level: "Info" } },
    "@app/greeting": {
      prefix: settings.greetingPrefix,
      suffix: settings.greetingSuffix,
      recipient: process.argv[2] ?? "Efkit",
    },
    "@app/logging": { includeTimestamp: settings.includeTimestamp },
  }),
);
