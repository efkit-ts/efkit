import type { SlotInput, SlotModule } from "@efkit/ui-platform";
import type { UserDto } from "@shared/contracts/dtos/user.dto.js";
import { serviceKey, UseModule } from "@efkit/core";
import { Slot } from "@efkit/ui-platform";
import { UserDetail } from "../components/user-detail.tsrx";
import { UsersService } from "../services/users.service.js";
import { UsersModule } from "../users.module.js";

/** The detail shown over the list. Its load runs on `/users` too, so it returns early there. */
@Slot(UserDetail)
@UseModule(UsersModule)
export class UserDetailSlot implements SlotModule<UserDto | undefined> {
  *load({ params }: SlotInput) {
    if (!params.id) {
      return undefined;
    }
    const users = yield* serviceKey(UsersService);
    return users.find(params.id);
  }
}
