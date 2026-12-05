import { SettingsService, serviceKey } from "@efkit/core";
import { Effect, Schema } from "effect";
import { Command } from "../../../../contracts/abstracts/command.abstract.js";
import { GreetingService } from "../../application/services/greeting.service.js";

export class GreetCommand extends Command {
  *execute() {
    const config = yield* serviceKey(SettingsService);
    const greetings = yield* serviceKey(GreetingService);
    const settings = config.getModuleSetting("@app/greeting");
    const name = settings.recipient;
    if (typeof name !== "string" || !name.trim()) {
      throw new InvalidGreetingName({ message: "Name must not be empty" });
    }
    yield* Effect.logInfo(greetings.execute(name));
  }
}

class InvalidGreetingName extends Schema.TaggedError<InvalidGreetingName>()("InvalidGreetingName", {
  message: Schema.String,
}) {}
