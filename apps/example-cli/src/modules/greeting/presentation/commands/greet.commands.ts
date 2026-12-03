import { SettingsService, serviceKey } from "@effex/core";
import { Effect, Schema } from "effect";
import { Command } from "../../../../contracts/abstracts/command.abstract.js";
import { GreetingService } from "../../application/services/greeting.service.js";

export class GreetCommand extends Command {
  *execute() {
    const config = yield* serviceKey(SettingsService);
    const greetings = yield* serviceKey(GreetingService);
    const name = config.app.recipient;
    if (typeof name !== "string" || !name.trim()) {
      throw new InvalidGreetingName({ message: "Name must not be empty" });
    }
    yield* Effect.logInfo(greetings.execute(name));
  }
}

class InvalidGreetingName extends Schema.TaggedError<InvalidGreetingName>()("InvalidGreetingName", {
  message: Schema.String,
}) {}
