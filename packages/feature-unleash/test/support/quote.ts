import { serviceKey } from "@efkit/core";
import { On } from "@efkit/events";
import { CheckoutService } from "./checkout-service.js";
import { serviceFacts } from "./service-facts.js";

/** Reads both flags. */
@On("checkout:quote")
export class Quote {
  *handle() {
    const service = yield* serviceKey(CheckoutService, this);
    return [yield* service.checkout(), yield* service.refunds()];
  }
}
serviceFacts(Quote, CheckoutService);
