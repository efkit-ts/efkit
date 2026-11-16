import { Module, UseModule } from "@effex/core";
import { HttpModule } from "@effex/http";
import { EventModule } from "@effex/events";
import { GreetingModule } from "./modules/greeting/greeting.module.js";

@Module()
@UseModule(GreetingModule)
@UseModule(EventModule, {}, { shared: true })
@UseModule(HttpModule)
export class AppModule {}
