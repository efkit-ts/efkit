import { ConfigService, Module } from "@effex/core";
import { UseLogger } from "@effex/logger";
import { Logger } from "effect";

@Module({ scope: "global" })
@UseLogger({
  inject: [ConfigService],
  useFactory: (config: ConfigService) =>
    Logger.make(({ message, logLevel, date }) => {
      const settings = config.snapshot;
      const timestamp = settings.includeTimestamp === true ? `${date.toISOString()} ` : "";
      const messages = Array.isArray(message) ? message : [message];
      console.log(
        `${timestamp}[${logLevel.toUpperCase()}] ${settings.name ?? "application"}: ${messages.map(String).join(" ")}`,
      );
    }),
})
export class LoggingModule {}
