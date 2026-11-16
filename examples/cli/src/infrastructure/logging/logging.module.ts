import { SettingsService, Module } from "@effex/core";
import { UseLogger } from "@effex/logger";
import { Logger } from "effect";

@Module({ visibility: "global" })
@UseLogger({
  inject: [SettingsService],
  useFactory: (config: SettingsService) =>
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
