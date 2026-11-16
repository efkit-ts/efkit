import { Module, UseModule } from "@effex/core";
import { GreetingModule } from "./modules/greeting/greeting.module.js";
import { LoggingModule } from "./infrastructure/logging/logging.module.js";
import { CliModule } from "./infrastructure/cli/cli.module.js";
import { GreetCommand } from "./modules/greeting/presentation/commands/greet.commands.js";

@Module()
@UseModule(LoggingModule)
@UseModule(GreetingModule)
@UseModule(CliModule, { commands: [GreetCommand] })
export class AppModule {}
