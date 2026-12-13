import { Module, UseModule } from "@efkit/core";
import { GreetingModule } from "./modules/greeting/greeting.module.js";
import { PeopleModule } from "./modules/people/people.module.js";
import { SocketModule } from "./modules/socket/socket.module.js";

@Module()
@UseModule(GreetingModule)
@UseModule(PeopleModule)
@UseModule(SocketModule)
export class AppModule {}
