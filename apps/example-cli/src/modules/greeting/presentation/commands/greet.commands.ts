import { SettingsService } from "@effex/core";
import { Effect } from "effect";
import { Command } from "../../../../contracts/abstracts/command.abstract.js";
import { GreetingService } from "../../application/services/greeting.service.js";
import { InvalidGreetingName } from "../../domain/errors/invalid-greeting-name.errors.js";

export class GreetCommand extends Command {
  constructor(
    private readonly greetings: GreetingService,
    private readonly config: SettingsService,
  ) {
    super();
  }

  *execute() {
    const name = this.config.app.recipient;
    if (typeof name !== "string" || !name.trim()) {
      throw new InvalidGreetingName();
    }
    yield* Effect.logInfo(this.greetings.execute(name));
  }
}
