import { featureKey } from "@efkit/feature";
import { Checkout } from "./checkout.js";
import { serviceFacts } from "./service-facts.js";

/** Names the branch the flag resolved to. */
export class CheckoutService {
  *checkout() {
    const checkout = yield* featureKey(Checkout, this);
    return checkout.constructor.name;
  }
}
serviceFacts(CheckoutService, Checkout);
