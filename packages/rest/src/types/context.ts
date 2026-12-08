import type { HttpBodySchema, HttpEventContext, HttpPayload, HttpQuerySchema } from "@efkit/http";
import type { Schema } from "effect";
import type { ResourceDefinition } from "./resource.js";

type Ids<R extends ResourceDefinition | undefined> = R extends ResourceDefinition
  ? string extends R["name"]
    ? Readonly<Record<string, unknown>>
    : { readonly [K in `${R["name"]}_id`]: R["idSchema"]["Type"] } & Ids<R["parent"]>
  : Record<never, never>;

type WithPath<R extends ResourceDefinition | undefined, Payload = Record<never, never>> = {
  readonly path: { [K in keyof Ids<R>]: Ids<R>[K] };
} & Payload;

type Context<P> = HttpEventContext<P> & { payload: P };

export type ReadOneContext<R extends ResourceDefinition> = Context<WithPath<R>>;
export type ReadManyContext<
  R extends ResourceDefinition,
  Q extends Schema.Constraint | HttpQuerySchema | undefined = undefined,
> = Context<
  WithPath<
    R["parent"],
    Q extends Schema.Constraint | HttpQuerySchema ? HttpPayload<{ query: Q }> : Record<never, never>
  >
>;
export type CreateContext<
  R extends ResourceDefinition,
  B extends Schema.Constraint | HttpBodySchema,
> = Context<WithPath<R["parent"], HttpPayload<{ body: B }>>>;
export type UpdateContext<
  R extends ResourceDefinition,
  B extends Schema.Constraint | HttpBodySchema,
> = Context<WithPath<R, HttpPayload<{ body: B }>>>;
export type DeleteContext<R extends ResourceDefinition> = Context<WithPath<R>>;
