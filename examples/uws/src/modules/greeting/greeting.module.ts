import { Module, UseLayer, UseModule } from "@effex/core";
import { EventModule } from "@effex/events";
import { GreetingService } from "./application/services/greeting.service.js";
import { GetGreetingHandler } from "./presentation/handlers/get-greeting.handlers.js";
import { PostGreetingHandler } from "./presentation/handlers/post-greeting.handlers.js";

@Module()
@UseLayer(GreetingService)
@UseModule(EventModule, {
  handlers: [GetGreetingHandler, PostGreetingHandler],
  lifecycle: { before: ["validate"], after: [] },
})
export class GreetingModule {}
