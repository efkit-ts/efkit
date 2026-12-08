import type { HttpEventContext, HttpEventHandler } from "@efkit/http";
import type { Schema } from "effect";
import type { EmptyResult, MultipleResult, SingleResult } from "../lib/result.js";
import type { ResourceDefinition } from "../schemas/resource.js";

type IndividualPath<R> = R extends ResourceDefinition
  ? { readonly [K in `${R["name"]}_id`]: R["idSchema"]["Type"] } & CollectionPath<R>
  : Record<never, never>;
type CollectionPath<R extends ResourceDefinition> = IndividualPath<R["parent"]>;
type RestContext<P> = HttpEventContext<P> & { payload: P };

export type ReadOneContext<R extends ResourceDefinition> = RestContext<{
  readonly path: IndividualPath<R>;
}>;
export type ReadManyContext<
  R extends ResourceDefinition,
  Q extends Schema.Constraint | undefined = undefined,
> = RestContext<
  { readonly path: CollectionPath<R> } & (Q extends Schema.Constraint
    ? { readonly query: Q["Type"] }
    : Record<never, never>)
>;
export type CreateContext<R extends ResourceDefinition, B extends Schema.Constraint> = RestContext<{
  readonly path: CollectionPath<R>;
  readonly body: B["Type"];
}>;
export type UpdateContext<R extends ResourceDefinition, B extends Schema.Constraint> = RestContext<{
  readonly path: IndividualPath<R>;
  readonly body: B["Type"];
}>;
export type DeleteContext<R extends ResourceDefinition> = ReadOneContext<R>;

export interface RestGetOneHandler<R extends ResourceDefinition> extends HttpEventHandler<
  ReadOneContext<R>,
  SingleResult<R["schema"]["Type"]>
> {}
export interface RestGetManyHandler<
  R extends ResourceDefinition,
  Q extends Schema.Constraint | undefined = undefined,
> extends HttpEventHandler<ReadManyContext<R, Q>, MultipleResult<R["schema"]["Type"]>> {}
export interface RestCreateHandler<
  R extends ResourceDefinition,
  B extends Schema.Constraint,
> extends HttpEventHandler<CreateContext<R, B>, SingleResult<R["schema"]["Type"]>> {}
export interface RestUpdateHandler<
  R extends ResourceDefinition,
  B extends Schema.Constraint,
> extends HttpEventHandler<UpdateContext<R, B>, SingleResult<R["schema"]["Type"]>> {}
export interface RestDeleteHandler<R extends ResourceDefinition> extends HttpEventHandler<
  DeleteContext<R>,
  EmptyResult
> {}
