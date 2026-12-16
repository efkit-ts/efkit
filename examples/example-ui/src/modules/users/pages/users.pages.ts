import type { PageModule } from "@efkit/ui-platform";
import type { UserDto } from "@shared/contracts/dtos/user.dto.js";
import { serviceKey, UseModule } from "@efkit/core";
import { Page } from "@efkit/ui-platform";
import { UsersList } from "../components/users-list.tsrx";
import { UsersService } from "../services/users.service.js";
import { UsersModule } from "../users.module.js";

/** The list on `/users`; the page of `/users/:id` renders as its `details` slot. */
@Page(UsersList, { path: "/users", slots: ["details"] })
@UseModule(UsersModule)
export class UsersPage implements PageModule<readonly UserDto[]> {
  *load() {
    const users = yield* serviceKey(UsersService);
    return users.list();
  }
}
