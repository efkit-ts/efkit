import type { ModuleContext } from "@efkit/core";
import type { UseFeatureFlagsOptions } from "@efkit/feature";
import { Module, UseLayer, UseModule } from "@efkit/core";
import { UseEvents } from "@efkit/events";
import { UseFeatureFlags, UseFeatures } from "@efkit/feature";
import { CheckoutService } from "./checkout-service.js";
import { Checkout } from "./checkout.js";
import { Control } from "./control.js";
import { Quote } from "./quote.js";

@Module()
@UseLayer(Control)
@UseLayer(CheckoutService)
@UseFeatures({ features: [Checkout] })
class PaymentModule {}

/** An application with `adapter` and one handler that reads the flag. */
export function application(
  adapter: UseFeatureFlagsOptions["adapter"],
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
