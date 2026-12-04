import type { Token } from "@efkit/core";
import type { EntityName, EntityRepository } from "@mikro-orm/core";
import { UseLayer } from "@efkit/core";
import { EntityManager } from "@mikro-orm/core";
import { Context } from "effect";

export function UseRepository<Entity extends object>(
  entity: EntityName<Entity>,
  token: Token<EntityRepository<NoInfer<Entity>>>,
) {
  return UseLayer({
    token,
    inject: [EntityManager],
    useFactory: (em: EntityManager) => {
      const repository = em.getRepository(entity);
      if (typeof token === "function" && !Context.isKey(token) && !(repository instanceof token)) {
        throw new TypeError("The entity's MikroORM repository does not match its service token");
      }
      return repository;
    },
  });
}
