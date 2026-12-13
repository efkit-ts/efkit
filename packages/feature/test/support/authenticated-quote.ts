import { serviceKey } from "@efkit/core";
import { On, UseMiddleware } from "@efkit/events";
import { Authenticate } from "./authenticate.js";
import { CheckoutService } from "./checkout-service.js";
import { serviceFacts } from "./service-facts.js";

/** Reads the feature behind the stage that authenticates. */
@On("checkout:quote")
@UseMiddleware(Authenticate)
export class AuthenticatedQuote {
  *handle() {
    const service = yield* serviceKey(CheckoutService, this);
    return yield* service.checkout();
  }
}
serviceFacts(AuthenticatedQuote, CheckoutService);
