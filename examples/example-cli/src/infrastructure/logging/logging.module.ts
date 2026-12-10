import { Module, serviceKey, SettingsService, UseLayer } from "@efkit/core";
import { pinoAdapter } from "@efkit/logger-pino";
import pino from "pino";
import pretty from "pino-pretty";

/** The application settings this module owns, passed to `createApplication` under `"@app/logging"`. */
interface LoggingSettings {
  readonly includeTimestamp?: boolean;
}

declare module "@efkit/core" {
  interface ApplicationModuleSettings {
    readonly "@app/logging": LoggingSettings;
  }
}

const logging = pinoAdapter(function* () {
  const settings = yield* serviceKey(SettingsService);
  const includeTimestamp =
    settings.hasModuleSetting("@app/logging") &&
    settings.getModuleSetting("@app/logging").includeTimestamp === true;
  return {
    logger: pino(
      { name: String(settings.snapshot.app?.name ?? "application"), level: "trace" },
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
});

@Module({ visibility: "global", namespace: "app", name: "logging" })
@UseLayer(logging.provider)
export class LoggingModule {
  /** The logger this module builds from its settings; the application root installs it. */
  static readonly adapter = logging.token;
}
