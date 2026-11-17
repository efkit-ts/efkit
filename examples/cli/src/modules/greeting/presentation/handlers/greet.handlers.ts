import type { EventContext, EventHandler } from "@effex/events";
import { On, UseMiddleware } from "@effex/events";
import { Effect } from "effect";
import { GreetingService } from "../../application/services/greeting.service.js";
import { Greet } from "../../domain/events/greet.events.js";
import { GreetingMiddleware } from "../middleware/greeting.middleware.js";
import { GreetingName } from "../tokens/greeting-name.tokens.js";

@On(Greet)
@UseMiddleware(GreetingMiddleware)
export class GreetHandler implements EventHandler<Greet, string> {
  constructor(private readonly greetings: GreetingService) {}

  handle(context: EventContext<Greet>): Effect.Effect<string> {
    return Effect.sync(() => this.greetings.execute(context.store.get(GreetingName)));
  }
}
