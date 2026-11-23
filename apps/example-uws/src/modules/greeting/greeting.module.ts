import { Module, UseLayer } from "@effex/core";
import { UseHttp } from "@effex/http";
import { GreetingService } from "./application/services/greeting.service.js";
import { GetGreetingHandler } from "./presentation/handlers/get-greeting.handlers.js";
import { PostGreetingHandler } from "./presentation/handlers/post-greeting.handlers.js";

@Module()
@UseLayer(GreetingService)
@UseHttp({
  handlers: [GetGreetingHandler, PostGreetingHandler],
  server: { url: "/greeting" },
})
export class GreetingModule {}
