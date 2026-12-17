import type { LayoutHandler } from "@efkit/ui-platform";
import { serviceKey } from "@efkit/core";
import { Layout } from "@efkit/ui-platform";
import { UsersShell } from "../components/users-shell.tsrx";
import { UsersService } from "../services/users.service.js";

/** A shell over `/users`: the section's heading, with data of its own. */
@Layout(UsersShell, "/")
export class UsersLayout implements LayoutHandler<{ total: number }> {
  *handle() {
    const users = yield* serviceKey(UsersService);
    return { total: users.list().length };
  }
}
