import type { ModuleClass } from "@efkit/core/contracts";
import type { EntityName } from "@mikro-orm/core";
import { Module, serviceKey, UseLayer, UseModule } from "@efkit/core";
import { connectionModule } from "./connection.module.js";
import { defaultConnection } from "./contracts/consts/default-connection.js";
import { repositoryKey } from "./runtime/repository-key.js";

const modules = new WeakMap<object, Map<string, ModuleClass>>();

/**
 * One module per entity and connection. It owns the repository provider under
 * `repositoryKey(entity, connection)` and imports the connection module; `UseRepository` imports
 * it, so every module that declares the repository sees it, and nothing below a declarer does.
 */
export function repositoryModule<Entity extends object>(
  entity: EntityName<Entity>,
  connection: string = defaultConnection,
): ModuleClass {
  let connections = modules.get(entity);
  let module = connections?.get(connection);
  if (!module) {
    const key = repositoryKey(entity, connection);
    const database = connectionModule(connection);
    @Module()
    @UseModule(database)
    @UseLayer({
      token: key,
      lifetime: "request",
      *use() {
        return (yield* serviceKey(database.manager)).getRepository(entity);
      },
    })
    class Repository {}
    Object.defineProperty(Repository, "name", { value: key.description });
    module = Repository;
    if (connections) {
      connections.set(connection, module);
    } else {
      modules.set(entity, new Map([[connection, module]]));
    }
  }
  return module;
}
