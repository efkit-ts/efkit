import { SettingsService, Module } from "@effex/core";
import { UseLogger } from "@effex/logger";
import { makePinoLogger } from "@effex/logger-pino";
import pino from "pino";
import pretty from "pino-pretty";

@Module({ visibility: "global" })
@UseLogger({
  inject: [SettingsService],
  useFactory: (config: SettingsService) => {
    const settings = config.snapshot;
    const includeTimestamp = settings.logger?.includeTimestamp === true;
    return makePinoLogger(
      pino(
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
    );
  },
})
export class LoggingModule {}
