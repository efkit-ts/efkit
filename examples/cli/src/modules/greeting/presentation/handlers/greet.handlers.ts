import { On, UseMiddleware } from "@effex/events";
import { Effect } from "effect";
import { Greet } from "../../domain/events/greet.events.js";
import { GreetingService } from "../../application/services/greeting.service.js";
import { GreetingMiddleware } from "../middleware/greeting.middleware.js";
import { GreetingName } from "../tokens/greeting-name.tokens.js";
import type { EventContext } from "@effex/events";

@On(Greet)
@UseMiddleware(GreetingMiddleware)
export class GreetHandler {
  constructor(private readonly greetings: GreetingService) {}

  handle(context: EventContext<Greet>): Effect.Effect<string> {
    return Effect.sync(() => this.greetings.execute(context.store.get(GreetingName)));
  }
}
