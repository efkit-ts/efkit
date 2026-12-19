import type { PageHandler } from "@efkit/ui-platform";
import { serviceKey } from "@efkit/core";
import { Page } from "@efkit/ui-platform";
import type { UserDto } from "../contracts/dtos/user.dto.js";
import { UsersList } from "../components/users-list.tsx";
import { UsersService } from "../services/users.service.js";
import { UserDetailPage } from "./user-detail.pages.js";

/** The list on `/users`; the page of `/users/:id` renders as its `details` slot. */
@Page(UsersList, { path: "/", slots: [UserDetailPage.slot()] })
export class UsersPage implements PageHandler<readonly UserDto[]> {
  *handle() {
    const users = yield* serviceKey(UsersService);
    return users.list();
  }
}
