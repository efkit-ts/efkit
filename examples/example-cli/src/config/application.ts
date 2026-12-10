import { Config } from "effect";

export const config = Config.all({
  name: Config.String("APP_NAME").pipe(Config.withDefault("application")),
  includeTimestamp: Config.String("LOG_TIMESTAMP").pipe(
    Config.withDefault(""),
    Config.map((value) => value === "true"),
  ),
  greetingPrefix: Config.String("GREETING_PREFIX").pipe(Config.withDefault("Hello")),
  greetingSuffix: Config.String("GREETING_SUFFIX").pipe(Config.withDefault("!")),
});
