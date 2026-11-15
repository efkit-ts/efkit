import { UseModule } from "@effex/core";
import { GreetingModule } from "./modules/greeting/greeting.module.js";

@UseModule(GreetingModule)
export class AppModule {}
