import type { EventContext, EventHandler } from "@effex/events";
import { On, UseMiddleware } from "@effex/events";
import { Effect } from "effect";
import { GreetingService } from "../../application/services/greeting.service.js";
import { GreetingMiddleware } from "../middleware/greeting.middleware.js";
import { GreetingName } from "../tokens/greeting-name.tokens.js";

@On("greet")
@UseMiddleware(GreetingMiddleware)
export class GreetHandler {
  constructor(private readonly greetings: GreetingService) {}

  handle(context: EventContext): Effect.Effect<string> {
    return Effect.sync(() => this.greetings.execute(context.store.get(GreetingName)));
  }
}
