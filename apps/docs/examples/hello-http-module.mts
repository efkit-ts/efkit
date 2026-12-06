import { Module, UseLayer } from "@efkit/core";
import { UseHttp } from "@efkit/http";
import { GreetingService } from "./application/services/greeting.service.js";
import { GreetingHandler } from "./presentation/handlers/greeting-http.handlers.js";

@Module()
@UseLayer(GreetingService)
@UseHttp({ handlers: [GreetingHandler] })
export class HelloModule {}
