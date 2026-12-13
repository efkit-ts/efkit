import { featureKey } from "../../src/index.js";
import { Checkout } from "./checkout.js";
import { serviceFacts } from "./service-facts.js";

/** Reads the feature: `quote` names its branch and `checkout` returns it. */
export class CheckoutService {
  *quote() {
    const checkout = yield* featureKey(Checkout, this);
    return checkout.branch;
  }

  *checkout() {
    return yield* featureKey(Checkout, this);
  }
}
serviceFacts(CheckoutService, Checkout);
