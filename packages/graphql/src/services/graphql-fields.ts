import type { MetadataReader, ModuleClass } from "@effex/core/contracts";
import type { EventKey, HandlerClass } from "@effex/events";
import type { RpcRegistration } from "@effex/rpc";
import { EventModule } from "@effex/events";
import type { GraphqlOperationKind } from "../types/graphql.js";
import { graphqlDeclaration } from "../metadata/declarations.js";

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
      const declaration = metadata.get(graphqlDeclaration, handler);
      const event = EventModule.getEvent(handler, metadata);
      if (!declaration || !event) {
        throw new TypeError(`${handler.name} must declare a GraphQL operation`);
      }
      const key = `${declaration.kind}:${declaration.name}`;
      if (seen.has(key)) {
        throw new Error(`Multiple GraphQL handlers for ${key}`);
      }
      seen.add(key);
      return { ...declaration, owner, handler, event };
    }),
  );
}
