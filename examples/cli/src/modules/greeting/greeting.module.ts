import { UseModule, UseProvider } from "@effex/core";
import { EventModule } from "@effex/events";
import { eventLifecycle } from "../../config/event-lifecycle.js";
import { GreetingRepository } from "./contracts/abstracts/greeting-repository.abstract.js";
import { GreetingService } from "./application/services/greeting.service.js";
import { InMemoryGreetingRepository } from "./infrastructure/repositories/in-memory-greeting.repositories.js";
import { GreetHandler } from "./presentation/handlers/greet.handlers.js";

@UseProvider({ token: GreetingRepository, useClass: InMemoryGreetingRepository })
@UseProvider(GreetingService)
@UseModule(EventModule, {
  lifecycle: eventLifecycle,
  handlers: [GreetHandler],
})
export class GreetingModule {}
