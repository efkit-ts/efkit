import type { MetadataReader, ModuleClass } from "@efkit/core/contracts";
import type { EventKey, HandlerClass } from "@efkit/events";
import type { RpcRegistration } from "@efkit/rpc";
import { EventModule, eventName } from "@efkit/events";
import type { GraphqlOperationKind } from "../types/graphql.js";

const kinds = new Set<string>(["query", "mutation", "subscription"]);

/** What `@Query`, `@Mutation` and `@Subscription` declared: the kind and name are the event's own, `graphql:<kind>.<name>`. */
function operationOf(identity: string | undefined) {
  if (identity === undefined || !identity.startsWith("graphql:")) {
    return undefined;
  }
  const separator = identity.indexOf(".", "graphql:".length);
  const kind = identity.slice("graphql:".length, separator);
  const name = identity.slice(separator + 1);
  return separator === -1 || name === "" || !kinds.has(kind)
    ? undefined
    : { kind: kind as GraphqlOperationKind, name };
}

export interface GraphqlField {
  readonly kind: GraphqlOperationKind;
  readonly name: string;
  readonly owner: ModuleClass;
  readonly handler: HandlerClass;
  readonly event: EventKey;
}

export function graphqlFields(
  registrations: readonly RpcRegistration[],
  metadata: MetadataReader,
): readonly GraphqlField[] {
  const seen = new Set<string>();
  return registrations.flatMap(({ owner, handlers }) =>
    handlers.map((handler) => {
      const event = EventModule.getEvent(handler, metadata);
      const operation = operationOf(event === undefined ? undefined : eventName(event));
      if (!operation || !event) {
        throw new TypeError(`${handler.name} must declare a GraphQL operation`);
      }
      const key = `${operation.kind}:${operation.name}`;
      if (seen.has(key)) {
        throw new Error(`Multiple GraphQL handlers for ${key}`);
      }
      seen.add(key);
      return { ...operation, owner, handler, event };
    }),
  );
}
