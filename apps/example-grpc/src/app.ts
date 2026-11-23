import { Module, UseModule } from "@effex/core";
import { GreeterModule } from "./modules/greeter/greeter.module.js";

@Module()
@UseModule(GreeterModule)
export class AppModule {}
