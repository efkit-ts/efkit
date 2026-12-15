import { Module, UseLayer } from "@efkit/core";
import { UsersService } from "./application/services/users.service.js";

@Module()
@UseLayer(UsersService)
export class UsersModule {}
