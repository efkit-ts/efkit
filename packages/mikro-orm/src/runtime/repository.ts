import type { EntityManager, EntityName, EntityRepository, GetRepository } from "@mikro-orm/core";
import { Context, Effect } from "effect";
import { defaultConnection } from "../contracts/consts/default-connection.js";
import { entityManager } from "./entity-manager.js";

/** What a handler or factory may `yield*` to read a value: an Effect, an Effect key or a bound key. */
type Yieldable<T> = Effect.Effect<T, unknown> | Context.Key<never, T> | Iterable<never, T>;

/**
 * Shorthand for `(yield* manager).getRepository(entity)`. `connection` is a
 * connection name (read through `entityManager(name)`) or a manager source
 * such as `serviceKey(Token)`; omitted, the default connection. Registers
 * nothing; MikroORM caches one repository per entity per manager.
 */
export function repository<Entity extends object>(
  entity: EntityName<Entity>,
  connection: string | Yieldable<EntityManager> = defaultConnection,
): Effect.Effect<GetRepository<Entity, EntityRepository<Entity>>, unknown> {
  const manager = typeof connection === "string" ? entityManager(connection) : connection;
  return Effect.gen(function* () {
    const em: EntityManager = yield* manager;
    return em.getRepository(entity);
  });
}
