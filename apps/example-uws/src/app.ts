import { Module, UseModule } from "@effex/core";
import { GreetingModule } from "./modules/greeting/greeting.module.js";

@Module()
@UseModule(GreetingModule)
export class AppModule {}
