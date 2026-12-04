import { Module } from "@efkit/core";
import { UseLogger } from "@efkit/logger";
import { consolaAdapter } from "@efkit/logger-consola";
import { consola } from "consola";

@Module({ visibility: "global" })
@UseLogger({ adapter: consolaAdapter({ logger: consola.create({ level: 5 }) }) })
export class LoggingModule {}
