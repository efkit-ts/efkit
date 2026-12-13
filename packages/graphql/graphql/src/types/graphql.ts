import type { EventContext } from "@efkit/events";
import type { GraphQLResolveInfo, GraphQLSchema } from "graphql";

export type GraphqlOperationKind = "query" | "mutation" | "subscription";

export interface GraphqlOperationOptions {
  readonly kind: GraphqlOperationKind;
  readonly name: string;
}

export interface QueryOptions {
  readonly name?: string;
}

export interface SubscriptionOptions {
  readonly name?: string;
}

export interface GraphqlRequest<Args = unknown> {
  readonly root: unknown;
  readonly args: Args;
  readonly context: unknown;
  readonly info: GraphQLResolveInfo;
}

export interface GraphqlContext<Args = unknown, RawArgs = Args> extends EventContext<
  GraphqlRequest<RawArgs>,
  Args
> {
  readonly payload: Args;
}

export interface GraphqlSchemaOptions {
  readonly schema?: GraphQLSchema;
  readonly path?: string;
  /** Explicitly replace schema-defined root resolvers with Efkit handlers. */
  readonly replaceResolvers?: boolean;
}
