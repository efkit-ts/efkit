import { Module, UseModule } from "@efkit/core";
import { CliModule } from "./infrastructure/cli/cli.module.js";
import { LoggingModule } from "./infrastructure/logging/logging.module.js";
import { GreetingModule } from "./modules/greeting/greeting.module.js";
import { GreetCommand } from "./modules/greeting/presentation/commands/greet.commands.js";

@Module()
@UseModule(LoggingModule)
@UseModule(GreetingModule)
@UseModule(CliModule.configure(() => ({ commands: [GreetCommand] })))
export class AppModule {}
