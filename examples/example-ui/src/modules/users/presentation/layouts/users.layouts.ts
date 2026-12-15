import type { UiLayoutModule } from "@efkit/ui-platform";
import { serviceKey, UseModule } from "@efkit/core";
import { Layout } from "@efkit/ui-platform";
import { UsersService } from "../../application/services/users.service.js";
import { UsersModule } from "../../users.module.js";
import { UsersShell } from "../components/users-shell.tsrx";

/** A shell over `/users`: the section's heading, with data of its own. */
@Layout(UsersShell, "/users")
@UseModule(UsersModule)
export class UsersLayout implements UiLayoutModule<{ total: number }> {
  *load() {
    const users = yield* serviceKey(UsersService);
    return { total: users.list().length };
  }
}
