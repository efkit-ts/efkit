import { serviceKey } from "@efkit/core";
import { On } from "@efkit/events";
import { CheckoutService } from "./checkout-service.js";
import { serviceFacts } from "./service-facts.js";

/** Reads the flag once. */
@On("checkout:quote")
export class Quote {
  *handle() {
    const service = yield* serviceKey(CheckoutService, this);
    return yield* service.checkout();
  }
}
serviceFacts(Quote, CheckoutService);
