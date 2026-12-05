import type { EntityTarget, ObjectLiteral, Repository } from "typeorm";
import { Context, Effect } from "effect";
import { defaultConnection } from "../contracts/consts/default-connection.js";
import { dataSource } from "./data-source.js";

/** Anything with TypeORM's `getRepository`: a `DataSource` or an `EntityManager`. */
interface RepositorySource {
  getRepository<Entity extends ObjectLiteral>(target: EntityTarget<Entity>): Repository<Entity>;
}

/** What a handler or factory may `yield*` to read a value: an Effect, an Effect key or a bound key. */
type Yieldable<T> = Effect.Effect<T> | Context.Key<never, T> | Iterable<never, T>;

/**
 * Shorthand for `(yield* source).getRepository(entity)`. `connection` is a
 * connection name (read through `dataSource(name)`) or a source such as
 * `dataSource("people")` or `serviceKey(Token)` in the calling class method;
 * omitted, the default `DataSource`. Registers nothing; TypeORM caches
 * repositories per manager.
 */
export function repository<Entity extends ObjectLiteral>(
  entity: EntityTarget<Entity>,
  connection: string | Yieldable<RepositorySource> = defaultConnection,
): Effect.Effect<Repository<Entity>> {
  const source = typeof connection === "string" ? dataSource(connection) : connection;
  return Effect.gen(function* () {
    const manager: RepositorySource = yield* source;
    return manager.getRepository(entity);
  });
}
