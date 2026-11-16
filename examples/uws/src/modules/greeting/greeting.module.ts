import { Module, UseLayer } from "@effex/core";
import { GreetingService } from "./application/services/greeting.service.js";
import { GreetingRoutes } from "./presentation/routes/greeting.routes.js";

@Module({ visibility: "global" })
@UseLayer(GreetingService)
@UseLayer(GreetingRoutes)
export class GreetingModule {}
