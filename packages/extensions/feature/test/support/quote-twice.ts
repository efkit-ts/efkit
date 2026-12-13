import { serviceKey } from "@efkit/core";
import { On } from "@efkit/events";
import { DoubleCheckoutService } from "./double-checkout.js";
import { serviceFacts } from "./service-facts.js";

/** Reads the feature twice and returns the names of both branches. */
@On("checkout:twice")
export class QuoteTwice {
  *handle() {
    const service = yield* serviceKey(DoubleCheckoutService, this);
    return yield* service.twice();
  }
}
serviceFacts(QuoteTwice, DoubleCheckoutService);
