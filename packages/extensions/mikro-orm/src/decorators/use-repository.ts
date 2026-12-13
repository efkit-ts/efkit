import type { EntityName } from "@mikro-orm/core";
import { UseModule } from "@efkit/core";
import { defaultConnection } from "../contracts/consts/default-connection.js";
import { repositoryModule } from "../repository.module.js";

/**
 * Imports the entity's repository module, so this module's classes read the repository with
 * `serviceKey(repositoryKey(entity, connection))`. `connection` defaults to `"default"`.
 */
export function UseRepository<Entity extends object>(
  entity: EntityName<Entity>,
  connection: string = defaultConnection,
) {
  return UseModule(repositoryModule(entity, connection));
}
