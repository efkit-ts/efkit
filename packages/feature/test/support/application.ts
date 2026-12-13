import type { ModuleContext } from "@efkit/core";
import type { EventLifecycle, HandlerClass } from "@efkit/events";
import type { FeatureFlagsModuleOptions } from "@efkit/feature";
import { Module, UseModule } from "@efkit/core";
import { UseEvents } from "@efkit/events";
import { UseFeatureFlags } from "@efkit/feature";
import { PaymentModule } from "./payment-module.js";

/** An application with one flag adapter, the payment module and `handlers`. */
export function application(
  adapter: FeatureFlagsModuleOptions["adapter"],
  handlers: readonly HandlerClass[],
  execute: (module: ModuleContext) => unknown,
  lifecycle?: EventLifecycle,
): new () => unknown {
  @Module()
  @UseFeatureFlags({ adapter })
  @UseModule(PaymentModule)
  @UseEvents({ handlers, ...(lifecycle ? { lifecycle } : {}) })
  class Root {
    onApplicationExecute(module: ModuleContext) {
      return execute(module);
    }
  }
  return Root;
}
