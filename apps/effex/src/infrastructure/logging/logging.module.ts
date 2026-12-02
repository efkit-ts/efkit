import { Module } from "@effex/core";
import { UseLogger } from "@effex/logger";
import { consolaAdapter } from "@effex/logger-consola";
import { consola } from "consola";

@Module({ visibility: "global" })
@UseLogger({ adapter: consolaAdapter({ logger: consola.create({ level: 5 }) }) })
export class LoggingModule {}
