import { Module, UseLayer, UseModule } from "@effex/core";
import { HttpModule, UseHttp } from "@effex/http";
import { GreetingService } from "./application/services/greeting.service.js";
import { GetGreetingHandler } from "./presentation/handlers/get-greeting.handlers.js";
import { GreetingEventsHandler } from "./presentation/handlers/greeting-events.handlers.js";
import { PostGreetingHandler } from "./presentation/handlers/post-greeting.handlers.js";

@Module()
@UseLayer(GreetingService)
@UseModule(HttpModule, { useFactory: () => ({ server: { url: "/greeting" } }) })
@UseHttp({
  handlers: [GetGreetingHandler, PostGreetingHandler, GreetingEventsHandler],
})
export class GreetingModule {}
