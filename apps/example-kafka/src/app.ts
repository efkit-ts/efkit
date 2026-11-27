import { Module, UseModule } from "@effex/core";
import { OrdersModule } from "./modules/orders/orders.module.js";

@Module()
@UseModule(OrdersModule)
export class AppModule {}
