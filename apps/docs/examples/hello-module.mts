import { UseCli } from "@efkit/cli";
import { Module, UseLayer } from "@efkit/core";
import { GreetingService } from "./application/services/greeting.service.js";
import { HelloCommand } from "./presentation/handlers/hello.handlers.js";

@Module()
@UseLayer(GreetingService)
@UseCli({ handlers: [HelloCommand] })
export class HelloModule {}
