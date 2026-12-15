import type { UiSlotInput, UiSlotModule } from "@efkit/ui-platform";
import { serviceKey, UseModule } from "@efkit/core";
import { Slot } from "@efkit/ui-platform";
import type { UserDto } from "../../../../contracts/dtos/user.dto.js";
import { UsersService } from "../../application/services/users.service.js";
import { UsersModule } from "../../users.module.js";
import { UserDetail } from "../components/user-detail.tsrx";

/** The detail shown over the list. Its load runs on `/users` too, so it returns early there. */
@Slot(UserDetail)
@UseModule(UsersModule)
export class UserDetailSlot implements UiSlotModule<UserDto | undefined> {
  *load({ params }: UiSlotInput) {
    if (!params.id) {
      return undefined;
    }
    const users = yield* serviceKey(UsersService);
    return users.find(params.id);
  }
}
