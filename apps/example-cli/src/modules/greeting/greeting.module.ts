import { Module, serviceKey, SettingsService, UseLayer } from "@efkit/core";
import { GreetingService } from "./application/services/greeting.service.js";
import { GreetingRepository } from "./contracts/abstracts/greeting-repository.abstract.js";
import { InMemoryGreetingRepository } from "./infrastructure/repositories/in-memory-greeting.repositories.js";
import { GreetCommand } from "./presentation/commands/greet.commands.js";

@Module({ visibility: "global" })
@UseLayer({
  token: GreetingRepository,
  *use() {
    const { greetingPrefix, greetingSuffix } = (yield* serviceKey(SettingsService)).app;
    if (typeof greetingPrefix !== "string" || typeof greetingSuffix !== "string") {
      throw new TypeError("Set greetingPrefix and greetingSuffix in bootstrap config");
    }
    return new InMemoryGreetingRepository(greetingPrefix, greetingSuffix);
  },
})
@UseLayer({
  token: GreetingService,
  *use() {
    return new GreetingService(yield* serviceKey(GreetingRepository));
  },
})
@UseLayer(GreetCommand)
export class GreetingModule {}
