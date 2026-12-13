import type { Token } from "@efkit/core/contracts";
import type { EntityManager as EntityManagerType } from "@mikro-orm/core";
import { EntityManager } from "@mikro-orm/core";
import { defaultConnection } from "../contracts/consts/default-connection.js";
import { assertConnectionName } from "./connection-name.js";

const keys = new Map<string, Token<EntityManagerType>>();

/**
 * One class token per connection name: the connection's request-scoped manager. The class name
 * identifies the manager in bootstrap errors, such as
 * `Duplicate provider: efkit/mikro-orm/manager/people`. The class is a token only; it is never
 * instantiated.
 */
export function requestManagerKey(name: string = defaultConnection): Token<EntityManagerType> {
  assertConnectionName(name);
  let key = keys.get(name);
  if (!key) {
    const token = class extends EntityManager {};
    Object.defineProperty(token, "name", { value: `efkit/mikro-orm/manager/${name}` });
    key = token as Token<EntityManagerType>;
    keys.set(name, key);
  }
  return key;
}
