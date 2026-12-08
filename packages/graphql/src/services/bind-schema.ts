import type { Route } from "@efkit/events";
import type { RpcServeContext } from "@efkit/rpc";
import type { Scope } from "effect";
import type { GraphQLFieldConfig, GraphQLSchema } from "graphql";
import { HostCalls } from "@efkit/rpc";
import { MapperKind, mapSchema } from "@graphql-tools/utils";
import { Cause, Effect, Schema, Stream } from "effect";
import type { GraphqlContext, GraphqlOperationKind, GraphqlRequest } from "../types/graphql.js";
import { graphqlFields } from "./graphql-fields.js";
import { graphqlResponseSchema } from "./response-schema.js";
import { SubscriptionSources } from "./subscription-sources.js";
import { validateGraphqlSchema } from "./validate-schema.js";

export function bindGraphqlSchema(
  schema: GraphQLSchema,
  context: RpcServeContext,
  calls: HostCalls,
  options: { readonly replaceResolvers?: boolean } = {},
  subscriptionScope?: Scope.Scope,
): GraphQLSchema {
  const fields = graphqlFields(context.registrations, context.metadata);
  validateGraphqlSchema(schema, fields, {
    ...options,
    allowSubscriptions: subscriptionScope !== undefined,
  });
  const subscriptions =
    subscriptionScope && schema.getSubscriptionType()
      ? new SubscriptionSources(subscriptionScope)
      : undefined;
  const byKey = new Map(fields.map((field) => [`${field.kind}:${field.name}`, field]));
  const bind = (
    kind: GraphqlOperationKind,
    config: GraphQLFieldConfig<unknown, unknown>,
    name: string,
  ) => {
    const field = byKey.get(`${kind}:${name}`)!;
    const output = graphqlResponseSchema(context.metadata, field.handler);
    if (kind === "subscription" && !output) {
      throw new TypeError(`${field.handler.name} must declare a GraphQL response schema`);
    }
    const envelope: Pick<Route, "before" | "after"> | undefined =
      kind !== "subscription" && output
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
    const errorContext = {
      source: "graphql",
      module: field.owner,
      step: "rpc.request",
    };
    const invoke = (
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
      );
      return { work, signal };
    };
    if (kind === "subscription" && output && subscriptions) {
      // A subscription cannot depend on services from the opening event.
      const encode = Schema.encodeUnknownEffect(output as Schema.Codec<unknown>);
      return {
        ...config,
        subscribe: async (...args: Parameters<typeof invoke>) => {
          const { work, signal } = invoke(...args);
          const source = await calls.run(
            work.pipe(
              Effect.flatMap((result) =>
                Stream.isStream(result)
                  ? Effect.succeed(result as Stream.Stream<unknown, unknown>)
                  : Effect.die(
                      new TypeError("GraphQL subscription handler must return an Effect Stream"),
                    ),
              ),
              Effect.catchCause((cause) =>
                Cause.hasInterruptsOnly(cause)
                  ? Effect.succeed(Stream.empty)
                  : Effect.exit(context.bus.reportError(cause, errorContext)).pipe(
                      Effect.andThen(Effect.die(new Error("GraphQL subscription failed"))),
                    ),
              ),
            ),
            signal,
          );
          return subscriptions.open(
            Stream.mapEffect(source, (item) => encode(item)),
            signal,
            (cause) => calls.run(Effect.exit(context.bus.reportError(cause, errorContext))),
          );
        },
        resolve: (item: unknown) => item,
      };
    }
    return {
      ...config,
      resolve: (...args: Parameters<typeof invoke>) => {
        const { work, signal } = invoke(...args);
        return calls.run(
          work.pipe(Effect.catchCause((cause) => context.bus.reportError(cause, errorContext))),
          signal,
        );
      },
    };
  };
  return mapSchema(schema, {
    [MapperKind.QUERY_ROOT_FIELD]: (config, name) => bind("query", config, name),
    [MapperKind.MUTATION_ROOT_FIELD]: (config, name) => bind("mutation", config, name),
    [MapperKind.SUBSCRIPTION_ROOT_FIELD]: (config, name) => bind("subscription", config, name),
  });
}
