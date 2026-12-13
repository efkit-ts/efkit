import type { EntityManager } from "@mikro-orm/core";
import { Effect } from "effect";
import { defaultConnection } from "../contracts/consts/default-connection.js";
import { MikroOrmDatabase } from "../services/mikro-orm-database.js";

/**
 * The connection's request-scoped EntityManager: one fork per operation, shared by every service
 * of that operation and released when the operation ends. Inside `fork`/`transaction` callbacks
 * it resolves to the callback's manager. The default connection is the class token, so
 * `serviceKey(EntityManager)` reads the same fork.
 */
export function entityManager(
  name: string = defaultConnection,
): Effect.Effect<EntityManager, unknown> {
  return Effect.flatMap(MikroOrmDatabase.key(name), (database) => database.requestManager());
}
