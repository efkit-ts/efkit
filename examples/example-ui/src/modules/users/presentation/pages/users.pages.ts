import type { UiPageModule } from "@efkit/ui-platform";
import { serviceKey, UseModule } from "@efkit/core";
import { Page } from "@efkit/ui-platform";
import type { UserDto } from "../../../../contracts/dtos/user.dto.js";
import { UsersService } from "../../application/services/users.service.js";
import { UsersModule } from "../../users.module.js";
import { UsersList } from "../components/users-list.tsrx";
import { UserDetailSlot } from "../slots/user-detail.slots.js";

/** One page for `/users` and `/users/:id`: the list, with the detail slot shown when there is an id. */
@Page(UsersList, { path: "/users/:id?", slots: [UserDetailSlot] })
@UseModule(UsersModule)
export class UsersPage implements UiPageModule<readonly UserDto[]> {
  *load() {
    const users = yield* serviceKey(UsersService);
    return users.list();
  }
}
