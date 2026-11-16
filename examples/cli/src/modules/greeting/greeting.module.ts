import { ConfigService, Module, UseProvider } from "@effex/core";
import { GreetingService } from "./application/services/greeting.service.js";
import { GreetingRepository } from "./contracts/abstracts/greeting-repository.abstract.js";
import { InMemoryGreetingRepository } from "./infrastructure/repositories/in-memory-greeting.repositories.js";
import { GreetCommand } from "./presentation/commands/greet.commands.js";

@Module({ scope: "global" })
@UseProvider({
  token: GreetingRepository,
  inject: [ConfigService],
  useFactory: (config: ConfigService) => {
    const { greetingPrefix, greetingSuffix } = config.app;
    if (typeof greetingPrefix !== "string" || typeof greetingSuffix !== "string")
      throw new TypeError("Set greetingPrefix and greetingSuffix in bootstrap config");
    return new InMemoryGreetingRepository(greetingPrefix, greetingSuffix);
  },
})
@UseProvider(GreetingService)
@UseProvider(GreetCommand)
export class GreetingModule {}
