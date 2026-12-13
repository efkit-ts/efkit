import type { Class } from "@efkit/core";
import type { ChangeSet } from "../services/change-set.js";
import type { ChangeEvent } from "../types/events.js";

/**
 * Defines a change event of an entity class. The event is raised when
 * `predicate` accepts the change set of an instance of `entity`.
 *
 * @example
 * const UserEmailChanged = createChangeEvent(User, (change) => change.has("/email"));
 */
export function createChangeEvent<T>(
  entity: Class<T>,
  predicate: (change: ChangeSet<T>) => boolean,
): ChangeEvent<T> {
  if (typeof entity !== "function") {
    throw new TypeError("createChangeEvent expects an entity class");
  }
  if (typeof predicate !== "function") {
    throw new TypeError(`createChangeEvent expects a predicate for ${entity.name}`);
  }
  return Object.freeze({ id: Symbol(entity.name), name: entity.name, entity, predicate });
}
