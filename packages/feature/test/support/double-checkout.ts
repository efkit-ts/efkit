import { featureKey } from "../../src/index.js";
import { Checkout } from "./checkout.js";
import { serviceFacts } from "./service-facts.js";

/** Reads the feature twice and returns the names of both branches. */
export class DoubleCheckoutService {
  *twice() {
    const first = yield* featureKey(Checkout, this);
    const second = yield* featureKey(Checkout, this);
    return [first.branch, second.branch] as const;
  }
}
serviceFacts(DoubleCheckoutService, Checkout);
