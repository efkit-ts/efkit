import type { ModuleContext } from "@efkit/core";
import type { FeatureFlagsModuleOptions } from "@efkit/feature";
import { Module, UseLayer, UseModule } from "@efkit/core";
import { UseEvents } from "@efkit/events";
import { UseFeatureFlags, UseFeatures } from "@efkit/feature";
import { CheckoutService } from "./checkout-service.js";
import { Checkout } from "./checkout.js";
import { Control } from "./control.js";
import { FastRefund } from "./fast-refund.js";
import { FastRefunds } from "./fast-refunds.js";
import { Quote } from "./quote.js";
import { SlowRefund } from "./slow-refund.js";

@Module()
@UseLayer(Control)
@UseLayer(FastRefund)
@UseLayer(SlowRefund)
@UseLayer(CheckoutService)
@UseFeatures({ features: [Checkout, FastRefunds] })
class PaymentModule {}

/** An application with `adapter` and one handler that reads both flags. */
export function application(
  adapter: FeatureFlagsModuleOptions["adapter"],
  execute: (module: ModuleContext) => unknown,
): new () => unknown {
  @Module()
  @UseFeatureFlags({ adapter })
  @UseModule(PaymentModule)
  @UseEvents({ handlers: [Quote] })
  class Root {
    onApplicationExecute(module: ModuleContext) {
      return execute(module);
    }
  }
  return Root;
}
