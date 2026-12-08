import type { InvocationResult } from "@efkit/core/contracts";
import type { HttpEventContext } from "@efkit/http";
import type { Schema } from "effect";

export interface ResourceNode {
  readonly model: Schema.Constraint;
  readonly name: string;
  readonly plural: string;
  readonly id: Schema.Constraint;
  readonly parent: ResourceNode | undefined;
}

export interface ResourceDefinition<
  Model extends Schema.Constraint = Schema.Constraint,
  Name extends string = string,
  Id extends Schema.Constraint = Schema.Constraint,
  Parent extends ResourceNode | undefined = ResourceNode | undefined,
> {
  readonly model: Model;
  readonly name: Name;
  readonly plural: string;
  readonly id: Id;
  readonly parent: Parent;
}

export interface ResourceOptions {
  readonly body?: Schema.Constraint;
  readonly responses?: false;
}

export interface ListQuery<F = unknown> {
  readonly filter?: F;
  readonly paging?: { readonly index: number; readonly size: number };
  readonly sort?: readonly string[];
}

export interface ListResult<T> {
  readonly data: readonly T[];
  readonly total: number;
}

export type ResourcePath<R extends ResourceNode> = {
  readonly [K in `${R["name"]}_id`]: R["id"]["Type"];
} & (R["parent"] extends ResourceNode ? ResourcePath<R["parent"]> : unknown);

export type ParentPath<R extends ResourceNode> = R["parent"] extends ResourceNode
  ? ResourcePath<R["parent"]>
  : Record<string, never>;

export type ReadOneContext<R extends ResourceDefinition> = HttpEventContext & {
  payload: { readonly path: ResourcePath<R> };
};

export type ReadContext<
  R extends ResourceDefinition,
  Query extends Schema.Constraint | undefined = undefined,
> = HttpEventContext & {
  payload: { readonly path: ParentPath<R> } & (Query extends Schema.Constraint
    ? { readonly query: Query["Type"] }
    : { readonly query?: never });
};

export interface ReadOneResourceHandler<R extends ResourceDefinition> {
  handle(context: ReadOneContext<R>): InvocationResult<R["model"]["Type"]>;
}

export interface ReadResourceHandler<
  R extends ResourceDefinition,
  Query extends Schema.Constraint | undefined = undefined,
> {
  handle(
    context: ReadContext<R, Query>,
  ): InvocationResult<readonly R["model"]["Type"][] | ListResult<R["model"]["Type"]>>;
}

export type CreateContext<
  R extends ResourceDefinition,
  Body extends Schema.Constraint = R["model"],
> = HttpEventContext & {
  payload: { readonly path: ParentPath<R>; readonly body: Body["Type"] };
};

export type UpdateContext<
  R extends ResourceDefinition,
  Body extends Schema.Constraint = R["model"],
> = HttpEventContext & {
  payload: { readonly path: ResourcePath<R>; readonly body: Body["Type"] };
};

export type DeleteContext<R extends ResourceDefinition> = ReadOneContext<R>;

export interface CreateResourceHandler<
  R extends ResourceDefinition,
  Body extends Schema.Constraint = R["model"],
> {
  handle(context: CreateContext<R, Body>): InvocationResult<R["model"]["Type"]>;
}

export interface UpdateResourceHandler<
  R extends ResourceDefinition,
  Body extends Schema.Constraint = R["model"],
> {
  handle(context: UpdateContext<R, Body>): InvocationResult<R["model"]["Type"]>;
}

export interface DeleteResourceHandler<R extends ResourceDefinition> {
  handle(context: DeleteContext<R>): InvocationResult<R["model"]["Type"]>;
}
