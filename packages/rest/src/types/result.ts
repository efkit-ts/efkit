import type { ResourceDefinition } from "./resource.js";

export type ReadOneResult<R extends ResourceDefinition> = { readonly data: R["schema"]["Type"] };
export type ReadManyResult<R extends ResourceDefinition> = {
  readonly data: readonly R["schema"]["Type"][];
  readonly total?: number;
};
export type CreateResult<R extends ResourceDefinition> = ReadOneResult<R>;
export type UpdateResult<R extends ResourceDefinition> = ReadOneResult<R>;
export type DeleteResult = null;
