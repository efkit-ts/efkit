import type { Schema as SchemaType } from "effect";
import { EventPriority, Middleware, OnStage } from "@effex/events";
import { RpcLifecycle } from "@effex/rpc";
import { Effect, Schema } from "effect";
import type { GraphqlContext } from "../types/graphql.js";

@Middleware()
export class GraphqlPayloadMiddleware {
  @OnStage(RpcLifecycle, "validate", { priority: EventPriority.FIRST })
  validate(context: GraphqlContext, options: { readonly model: SchemaType.Constraint }) {
    const args = context.input.args;
    const input =
      typeof args === "object" && args !== null && "input" in args ? args.input : undefined;
    return Effect.map(Schema.decodeUnknownEffect(options.model)(input), (payload) => {
      Object.assign(context, { payload });
    });
  }
}
