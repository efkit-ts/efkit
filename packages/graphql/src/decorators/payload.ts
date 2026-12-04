import type { Class } from "@efkit/core/contracts";
import type { Schema as SchemaType } from "effect";
import { applyDecorators } from "@efkit/core/extension";
import { UseMiddleware } from "@efkit/events";
import { BasePayload } from "@efkit/schema";
import { Schema } from "effect";
import type { GraphqlContext } from "../types/graphql.js";
import { GraphqlPayloadMiddleware } from "../middleware/payload.js";

export function Payload<const S extends SchemaType.Constraint>(model: S) {
  if (!Schema.isSchema(model)) {
    throw new TypeError("GraphQL payload must be an Effect schema");
  }
  const decorate = applyDecorators(
    BasePayload(model),
    UseMiddleware(GraphqlPayloadMiddleware, { model }),
  );
  return (
    target: Class & {
      readonly prototype: { readonly handle: (context: GraphqlContext<S["Type"]>) => unknown };
    },
  ): void => {
    decorate(target);
  };
}
