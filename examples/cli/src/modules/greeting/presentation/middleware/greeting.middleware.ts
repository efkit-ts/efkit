import { Middleware, OnStage } from "@effex/events";
import { eventLifecycle } from "../../../../contracts/consts/event-lifecycle.js";
import { GreetingName } from "../tokens/greeting-name.tokens.js";
import type { EventContext } from "@effex/events";
import type { Greet } from "../../domain/events/greet.events.js";

@Middleware()
export class GreetingMiddleware {
  @OnStage(eventLifecycle, "guard")
  validate(context: EventContext<Greet>): void {
    if (!context.input.name.trim()) {
      throw new Error("Name must not be empty");
    }
    context.store.set(GreetingName, context.input.name);
  }

  @OnStage(eventLifecycle, "filter")
  validateResult(context: EventContext<Greet>): void {
    if (typeof context.result !== "string") {
      throw new TypeError("Greeting must be a string");
    }
  }
}
