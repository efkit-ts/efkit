import type { ActionContext } from "@efkit/ui-platform";
import { serviceKey } from "@efkit/core";
import { Action } from "@efkit/ui-platform";
import { UsersService } from "../services/users.service.js";
import { FindUser } from "./find-user.actions.js";

/** Runs in the users module, with the action decoded from the plain input the browser sent. */
@Action(FindUser)
export class FindUserAction {
  *handle({ payload }: ActionContext<typeof FindUser>) {
    const users = yield* serviceKey(UsersService);
    const user = users.find(payload.id);
    if (!user) {
      throw new Error(`No user ${payload.id}`);
    }
    return { name: user.name, city: user.city };
  }
}
