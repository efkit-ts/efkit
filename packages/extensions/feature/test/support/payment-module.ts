import { Module, UseLayer } from "@efkit/core";
import { UseFeatures } from "@efkit/feature";
import { CheckoutService } from "./checkout-service.js";
import { CheckoutV1 } from "./checkout-v1.js";
import { CheckoutV2 } from "./checkout-v2.js";
import { Checkout } from "./checkout.js";
import { DoubleCheckoutService } from "./double-checkout.js";

/** The module that registers the checkout feature and its branches. */
@Module()
@UseLayer(CheckoutV1)
@UseLayer(CheckoutV2)
@UseLayer(CheckoutService)
@UseLayer(DoubleCheckoutService)
@UseFeatures({ features: [Checkout] })
export class PaymentModule {}
