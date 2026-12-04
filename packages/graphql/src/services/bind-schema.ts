import type { Route } from "@efkit/events";
import type { RpcServeContext } from "@efkit/rpc";
import type { GraphQLFieldConfig, GraphQLSchema } from "graphql";
import { HostCalls } from "@efkit/rpc";
import { MapperKind, mapSchema } from "@graphql-tools/utils";
import { Effect, Schema } from "effect";
import type { GraphqlContext, GraphqlOperationKind, GraphqlRequest } from "../types/graphql.js";
import { graphqlFields } from "./graphql-fields.js";
import { graphqlResponseSchema } from "./response-schema.js";
import { validateGraphqlSchema } from "./validate-schema.js";

export function bindGraphqlSchema(
  schema: GraphQLSchema,
  context: RpcServeContext,
  calls: HostCalls,
  options: { readonly replaceResolvers?: boolean } = {},
): GraphQLSchema {
  const fields = graphqlFields(context.registrations, context.metadata);
  validateGraphqlSchema(schema, fields, options);
  const byKey = new Map(fields.map((field) => [`${field.kind}:${field.name}`, field]));
  const bind = (
    kind: GraphqlOperationKind,
    config: GraphQLFieldConfig<unknown, unknown>,
    name: string,
  ) => {
    const field = byKey.get(`${kind}:${name}`)!;
    const output = graphqlResponseSchema(context.metadata, field.handler);
    const envelope: Pick<Route, "before" | "after"> | undefined = output
      ? {
          before: [],
          after: [
            {
              name: "result",
              hooks: [
                (event) =>
                  Effect.map(Schema.encodeUnknownEffect(output)(event.result), (result) => {
                    event.result = result;
                  }),
              ],
            },
          ],
        }
      : undefined;
    const dispatch = context.bus.prepareContextDispatch<GraphqlContext>(
      field.event,
      { source: "graphql", module: field.owner },
      "copy",
      envelope,
    );
    return {
      ...config,
      resolve: (
        root: unknown,
        args: unknown,
        requestContext: unknown,
        info: GraphqlRequest["info"],
      ) => {
        const signal =
          typeof requestContext === "object" &&
          requestContext !== null &&
          "signal" in requestContext &&
          requestContext.signal instanceof AbortSignal
            ? requestContext.signal
            : undefined;
        const input = { root, args, context: requestContext, info };
        const work = Effect.andThen(
          context.ready,
          dispatch((store) => ({
            input,
            payload: args,
            store,
            result: undefined,
          })),
        ).pipe(
          Effect.catchCause((cause) =>
            context.bus.reportError(cause, {
              source: "graphql",
              module: field.owner,
              step: "rpc.request",
            }),
          ),
        );
        return calls.run(work, signal);
      },
    };
  };
  return mapSchema(schema, {
    [MapperKind.QUERY_ROOT_FIELD]: (config, name) => bind("query", config, name),
    [MapperKind.MUTATION_ROOT_FIELD]: (config, name) => bind("mutation", config, name),
  });
}
