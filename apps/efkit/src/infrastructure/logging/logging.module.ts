import { Module, UseLayer } from "@efkit/core";
import { consolaAdapter } from "@efkit/logger-consola";
import { consola } from "consola";

const logging = consolaAdapter({ logger: consola.create({ level: 5 }) });

@Module({ visibility: "global" })
@UseLayer(logging.provider)
export class LoggingModule {
  /** The application's console logger; the application root installs it. */
  static readonly adapter = logging.token;
}
