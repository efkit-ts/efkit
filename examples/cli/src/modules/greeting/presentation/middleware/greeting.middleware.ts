import { Middleware, OnStage } from "@effex/events";
import { GreetingName } from "../tokens/greeting-name.tokens.js";
import type { EventContext } from "@effex/events";
import type { Greet } from "../../domain/events/greet.events.js";

@Middleware()
export class GreetingMiddleware {
  @OnStage("guard")
  validate(context: EventContext<Greet>): void {
    if (!context.input.name.trim()) {
      throw new Error("Name must not be empty");
    }
    context.store.set(GreetingName, context.input.name);
  }

  @OnStage("filter")
  validateResult(context: EventContext<Greet>): void {
    if (typeof context.result !== "string") {
      throw new TypeError("Greeting must be a string");
    }
  }
}
