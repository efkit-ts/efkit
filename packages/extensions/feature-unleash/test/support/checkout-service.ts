import { featureKey } from "@efkit/feature";
import { Checkout } from "./checkout.js";
import { FastRefunds } from "./fast-refunds.js";
import { serviceFacts } from "./service-facts.js";

/** Names the service each flag resolved to. */
export class CheckoutService {
  *checkout() {
    const checkout = yield* featureKey(Checkout, this);
    return checkout.constructor.name;
  }

  *refunds() {
    const refunds = yield* featureKey(FastRefunds, this);
    return refunds.constructor.name;
  }
}
serviceFacts(CheckoutService, Checkout, FastRefunds);
