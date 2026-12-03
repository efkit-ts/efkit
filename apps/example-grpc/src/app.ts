import { Module, UseModule } from "@effex/core";
import type { GreeterSettings } from "./modules/greeter/greeter.module.js";
import { createGreeterModule } from "./modules/greeter/greeter.module.js";

export function createAppModule(settings: GreeterSettings) {
  @Module()
  @UseModule(createGreeterModule(settings))
  class AppModule {}
  return AppModule;
}
