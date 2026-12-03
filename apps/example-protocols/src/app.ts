import { Module, UseModule } from "@effex/core";
import type { ProtocolsSettings } from "./config/protocols.js";
import { createGreeterModule } from "./modules/greeter/greeter.module.js";

export function createAppModule(settings: ProtocolsSettings) {
  @Module()
  @UseModule(createGreeterModule({ port: settings.socketIoPort }))
  class AppModule {}
  return AppModule;
}
