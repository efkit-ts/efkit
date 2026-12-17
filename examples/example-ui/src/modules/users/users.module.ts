import { Module, UseLayer } from "@efkit/core";
import { UseUi } from "@efkit/ui-platform";
import { FindUserAction } from "./actions/find-user.handler.actions.js";
import { UsersService } from "./services/users.service.js";

@Module()
@UseLayer(UsersService)
@UseUi("/users", { routes: "./{pages,layouts}/*.ts", actions: [FindUserAction] })
export class UsersModule {}
