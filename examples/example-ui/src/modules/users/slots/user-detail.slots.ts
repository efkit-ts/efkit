import type { SlotInput, SlotModule } from "@efkit/ui-platform";
import type { UserDto } from "@shared/contracts/dtos/user.dto.js";
import { serviceKey, UseModule } from "@efkit/core";
import { Slot } from "@efkit/ui-platform";
import { UserDetail } from "../components/user-detail.tsrx";
import { UsersService } from "../services/users.service.js";
import { UsersModule } from "../users.module.js";

/** The detail shown over the list: active only when the address names a user, so `/users` loads nothing for it. */
@Slot(UserDetail, { when: ({ params }) => params.id !== undefined })
@UseModule(UsersModule)
export class UserDetailSlot implements SlotModule<UserDto | undefined> {
  *load({ params }: SlotInput) {
    const users = yield* serviceKey(UsersService);
    return users.find(params.id!);
  }
}
