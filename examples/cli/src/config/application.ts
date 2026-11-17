import type { ApplicationOptions } from "@effex/app";

export const config: ApplicationOptions = {
  config: {
    name: process.env.APP_NAME ?? "application",
    logger: {
      level: "Info",
      includeTimestamp: process.env.LOG_TIMESTAMP === "true",
    },
    greetingPrefix: process.env.GREETING_PREFIX ?? "Hello",
    greetingSuffix: process.env.GREETING_SUFFIX ?? "!",
    recipient: process.argv[2] ?? "Effex",
  },
};
