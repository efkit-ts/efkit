import type { PageEvent, PageHandler } from "@efkit/ui-platform";
import { serviceKey } from "@efkit/core";
import { Page } from "@efkit/ui-platform";
import type { UserDto } from "../contracts/dtos/user.dto.js";
import { UserDetail } from "../components/user-detail.tsx";
import { UsersService } from "../services/users.service.js";

/** One user, shown as the list's `details` slot: the list stays mounted while this page comes and goes. */
@Page(UserDetail, { path: "/:id", asSlot: "details" })
export class UserDetailPage implements PageHandler<UserDto | undefined> {
  declare static readonly slot: () => string;

  *handle({ input }: PageEvent) {
    const users = yield* serviceKey(UsersService);
    return users.find(input.params.id!);
  }
}
