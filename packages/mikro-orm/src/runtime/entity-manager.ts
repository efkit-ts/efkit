import { EntityManager } from "@mikro-orm/core";
import { Effect } from "effect";
import { defaultConnection } from "../contracts/consts/default-connection.js";
import { MikroOrmDatabase } from "../services/mikro-orm-database.js";

/**
 * Shorthand for `(yield* MikroOrmDatabase.key(name)).orm.em`: MikroORM's
 * context-aware EntityManager of the connection. It resolves to the current
 * fork inside `fork`/`transaction` callbacks; it does not fork by itself.
 */
export function entityManager(name: string = defaultConnection): Effect.Effect<EntityManager> {
  return Effect.map(MikroOrmDatabase.key(name), (database) => database.orm.em);
}
