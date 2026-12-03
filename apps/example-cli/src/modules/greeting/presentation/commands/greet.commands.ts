import { SettingsService } from "@effex/core";
import { Effect, Schema } from "effect";
import { Command } from "../../../../contracts/abstracts/command.abstract.js";
import { GreetingService } from "../../application/services/greeting.service.js";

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
      throw new InvalidGreetingName({ message: "Name must not be empty" });
    }
    yield* Effect.logInfo(this.greetings.execute(name));
  }
}

class InvalidGreetingName extends Schema.TaggedError<InvalidGreetingName>()("InvalidGreetingName", {
  message: Schema.String,
}) {}
