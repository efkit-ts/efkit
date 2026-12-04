import { SettingsService, Module } from "@efkit/core";
import { UseLogger } from "@efkit/logger";
import { pinoAdapter } from "@efkit/logger-pino";
import pino from "pino";
import pretty from "pino-pretty";

@Module({ visibility: "global" })
@UseLogger({
  adapter: pinoAdapter({
    inject: [SettingsService],
    useFactory: (config) => {
      const settings = config.snapshot;
      const includeTimestamp = settings.logger?.includeTimestamp === true;
      return {
        logger: pino(
          { name: String(settings.name ?? "application"), level: "trace" },
          pretty({
            sync: true,
            colorize: process.stdout.isTTY,
            translateTime: includeTimestamp ? "SYS:standard" : false,
            ignore: includeTimestamp
              ? "pid,hostname,effectTimestamp"
              : "pid,hostname,time,effectTimestamp",
          }),
        ),
      };
    },
  }),
})
export class LoggingModule {}
