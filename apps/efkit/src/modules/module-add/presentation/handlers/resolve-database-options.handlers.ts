import type { Terminal } from "effect";
import type { Prompt } from "effect/cli";
import { serviceKey } from "@efkit/core";
import { Effect } from "effect";
import type {
  DatabaseOrm,
  ModuleAddRequest,
  ScaffoldInput,
} from "../../../../contracts/dtos/scaffold.dto.js";
import { ConnectionCatalog } from "../../../../contracts/abstracts/connection-catalog.abstract.js";
import { Prompter } from "../../../../contracts/abstracts/prompter.abstract.js";
import { databaseOrms } from "../../../../contracts/consts/database-orms.js";
import { connectionSlug } from "../../../../lib/connection-slug.lib.js";
import { DatabaseOptionError } from "../errors/database-option.errors.js";

const namePattern = /^[A-Za-z][A-Za-z0-9_-]*$/;

export class ResolveDatabaseOptions {
  handle(
    request: ModuleAddRequest,
  ): Effect.Effect<ScaffoldInput, Error | Terminal.QuitError, Prompt.Environment> {
    return Effect.gen({ self: this }, function* () {
      const prompter = yield* serviceKey(Prompter);
      const catalog = yield* serviceKey(ConnectionCatalog);
      const choices = ["none", ...databaseOrms];
      if (
        request.database === undefined &&
        request.connection === undefined &&
        !process.stdin.isTTY
      ) {
        return request.input;
      }
      if (request.database === "none" && request.connection !== undefined) {
        return yield* Effect.fail(
          new DatabaseOptionError({ message: "--connection requires a --database ORM" }),
        );
      }
      const picked = yield* prompter.choose(request.database, "database", choices);
      if (picked === "none") {
        return request.input;
      }
      const orm = picked as DatabaseOrm;
      const existing = yield* catalog.list(orm);
      let connection = request.connection;
      if (connection === undefined) {
        const choice = yield* prompter.choose(undefined, "connection", [...existing, "new"]);
        connection =
          choice === "new"
            ? yield* prompter.text(undefined, "connection", "Connection name")
            : choice;
      }
      // `new` is reserved for the connection menu, so it is rejected as a typed name too.
      if (connection === undefined || connection === "new" || !namePattern.test(connection)) {
        return yield* Effect.fail(
          new DatabaseOptionError({ message: `Invalid --connection "${connection}"` }),
        );
      }
      const chosen: string = connection;
      for (const other of databaseOrms) {
        for (const name of yield* catalog.list(other)) {
          if (other !== orm && name === chosen) {
            return yield* Effect.fail(
              new DatabaseOptionError({
                message: `Connection "${chosen}" already uses ${String(other)}`,
              }),
            );
          }
          if (name !== chosen && connectionSlug(name) === connectionSlug(chosen)) {
            return yield* Effect.fail(
              new DatabaseOptionError({
                message: `Connection "${chosen}" collides with existing connection "${name}"`,
              }),
            );
          }
        }
      }
      return {
        ...request.input,
        database: { orm, connection: chosen, existing: existing.includes(chosen) },
      };
    });
  }
}
