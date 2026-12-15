import { Module, UseLayer } from "@efkit/core";
import { UsersService } from "./services/users.service.js";

@Module()
@UseLayer(UsersService)
export class UsersModule {}
