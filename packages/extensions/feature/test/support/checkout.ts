import { serviceKey } from "@efkit/core";
import { Effect } from "effect";
import { Feature } from "../../src/index.js";
import { CheckoutV1 } from "./checkout-v1.js";
import { CheckoutV2 } from "./checkout-v2.js";
import { PilotCheckout } from "./pilot-checkout.js";

/** A feature with one branch of each form: a token, a generator and an Effect. */
export const Checkout = Feature.variant("checkout.experiment", {
  variants: {
    control: CheckoutV1,
    redesigned: function* () {
      return yield* serviceKey(CheckoutV2);
    },
    pilot: Effect.sync(() => new PilotCheckout()),
  },
  default: "control",
});
