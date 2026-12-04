import { Module, UseModule } from "@efkit/core";
import { GreetingModule } from "./modules/greeting/greeting.module.js";
import { SocketModule } from "./modules/socket/socket.module.js";

@Module()
@UseModule(GreetingModule)
@UseModule(SocketModule)
export class AppModule {}
