import { ConfigService, LoggingService } from "@effex/core";
import { GreetingService } from "../../application/services/greeting.service.js";
import { Command } from "../../../../contracts/abstracts/command.abstract.js";
import { InvalidGreetingName } from "../../domain/errors/invalid-greeting-name.errors.js";

export class GreetCommand extends Command {
  constructor(
    private readonly greetings: GreetingService,
    private readonly config: ConfigService,
    private readonly logger: LoggingService,
  ) {
    super();
  }

  execute(): void {
    const name = this.config.app.recipient;
    if (typeof name !== "string" || !name.trim()) throw new InvalidGreetingName();
    this.logger.info(this.greetings.execute(name));
  }
}
