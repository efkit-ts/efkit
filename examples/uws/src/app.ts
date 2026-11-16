import { Module, UseModule } from "@effex/core";
import { HttpModule } from "./infrastructure/http/http.module.js";
import { GreetingModule } from "./modules/greeting/greeting.module.js";
import { GreetingRoutes } from "./modules/greeting/presentation/routes/greeting.routes.js";

@Module()
@UseModule(GreetingModule)
@UseModule(HttpModule, { routes: GreetingRoutes })
export class AppModule {}
