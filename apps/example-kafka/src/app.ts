import { Module, UseModule } from "@effex/core";
import type { OrdersSettings } from "./modules/orders/orders.module.js";
import { createOrdersModule } from "./modules/orders/orders.module.js";

export function createAppModule(settings: OrdersSettings) {
  @Module()
  @UseModule(createOrdersModule(settings))
  class AppModule {}
  return AppModule;
}
