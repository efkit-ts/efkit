import type { EventContext } from "@efkit/events";
import { serviceKey } from "@efkit/core";
import { On, UseMiddleware } from "@efkit/events";
import { Effect } from "effect";
import { GreetingService } from "../../application/services/greeting.service.js";
import { GreetingMiddleware } from "../middleware/greeting.middleware.js";
import { GreetingName } from "../tokens/greeting-name.tokens.js";

@On("greet")
@UseMiddleware(GreetingMiddleware)
export class GreetHandler {
  handle(context: EventContext): Effect.Effect<string> {
    return Effect.gen(function* () {
      const greetings = yield* serviceKey(GreetingService);
      return greetings.execute(context.store.get(GreetingName));
    });
  }
}
