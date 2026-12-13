import type { TypedToken } from "@efkit/core";
import type { EntityName, EntityRepository, GetRepository } from "@mikro-orm/core";
import { createToken } from "@efkit/core";
import { defaultConnection } from "../contracts/consts/default-connection.js";
import { assertConnectionName } from "./connection-name.js";

const keys = new WeakMap<object, Map<string, TypedToken<unknown>>>();

/**
 * One typed token per entity and connection: what `UseRepository(entity, connection)` registers
 * the repository under. Name it once at module level; a class method reads it with
 * `yield* serviceKey(token)`. An invalid connection name fails here.
 */
export function repositoryKey<Entity extends object>(
  entity: EntityName<Entity>,
  connection: string = defaultConnection,
): TypedToken<GetRepository<Entity, EntityRepository<Entity>>> {
  assertConnectionName(connection);
  let key = keys.get(entity)?.get(connection);
  if (!key) {
    const name = entity.name;
    key = createToken(
      `efkit/mikro-orm/repository/${connection}/${typeof name === "string" ? name : "entity"}`,
    );
    const connections = keys.get(entity) ?? new Map();
    connections.set(connection, key);
    keys.set(entity, connections);
  }
  return key as TypedToken<GetRepository<Entity, EntityRepository<Entity>>>;
}
