import type { PageInput, PageModule } from "@efkit/ui-platform";
import type { UserDto } from "@shared/contracts/dtos/user.dto.js";
import { serviceKey, UseModule } from "@efkit/core";
import { Page } from "@efkit/ui-platform";
import { UserDetail } from "../components/user-detail.tsrx";
import { UsersService } from "../services/users.service.js";
import { UsersModule } from "../users.module.js";

/** One user, shown as the list's `details` slot: the list stays mounted while this page comes and goes. */
@Page(UserDetail, { path: "/users/:id", asSlot: "details" })
@UseModule(UsersModule)
export class UserDetailPage implements PageModule<UserDto | undefined> {
  *load({ params }: PageInput) {
    const users = yield* serviceKey(UsersService);
    return users.find(params.id!);
  }
}
