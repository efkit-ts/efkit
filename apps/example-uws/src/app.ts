import { Module, UseModule } from "@effex/core";
import { GreetingModule } from "./modules/greeting/greeting.module.js";
import { SocketModule } from "./modules/socket/socket.module.js";

@Module()
@UseModule(GreetingModule)
@UseModule(SocketModule)
export class AppModule {}
