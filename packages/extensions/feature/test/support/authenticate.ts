import type { EventContext } from "@efkit/events";
import { Middleware, OnStage } from "@efkit/events";
import { CheckoutLifecycle } from "./checkout-lifecycle.js";

/** The stage that authenticates: it stores who the event acts for. */
@Middleware()
export class Authenticate {
  @OnStage(CheckoutLifecycle, "guard")
  authenticate(context: EventContext) {
    context.actor = { id: "user-1", displayname: "Ada" };
  }
}
