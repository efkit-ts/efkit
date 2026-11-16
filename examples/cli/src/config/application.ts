import type { ApplicationOptions } from "@effex/app";

export const config: ApplicationOptions = {
  config: {
    name: process.env.APP_NAME ?? "application",
    logLevel: "Info",
    greetingPrefix: process.env.GREETING_PREFIX ?? "Hello",
    greetingSuffix: process.env.GREETING_SUFFIX ?? "!",
    includeTimestamp: process.env.LOG_TIMESTAMP === "true",
    recipient: process.argv[2] ?? "Effex",
  },
};
