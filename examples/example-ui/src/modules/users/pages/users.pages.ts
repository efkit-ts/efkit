import type { PageModule } from "@efkit/ui-platform";
import type { UserDto } from "@shared/contracts/dtos/user.dto.js";
import { serviceKey, UseModule } from "@efkit/core";
import { Page } from "@efkit/ui-platform";
import { UsersList } from "../components/users-list.tsrx";
import { UsersService } from "../services/users.service.js";
import { UserDetailSlot } from "../slots/user-detail.slots.js";
import { UsersModule } from "../users.module.js";

/** One page for `/users` and `/users/:id`: the list, with the detail slot shown when there is an id. */
@Page(UsersList, { path: "/users/:id?", slots: [UserDetailSlot] })
@UseModule(UsersModule)
export class UsersPage implements PageModule<readonly UserDto[]> {
  *load() {
    const users = yield* serviceKey(UsersService);
    return users.list();
  }
}
