import { Module, UseModule } from "@efkit/core";
import { UseLogger } from "@efkit/logger";
import { CliModule } from "./infrastructure/cli/cli.module.js";
import { LoggingModule } from "./infrastructure/logging/logging.module.js";
import { GreetingModule } from "./modules/greeting/greeting.module.js";
import { GreetCommand } from "./modules/greeting/presentation/commands/greet.commands.js";

/** The application root installs the one logger; the logging module builds it from its settings. */
@Module()
@UseLogger({ adapter: LoggingModule.adapter })
@UseModule(LoggingModule)
@UseModule(GreetingModule)
@UseModule(CliModule.configure({ commands: [GreetCommand] }))
export class AppModule {}
