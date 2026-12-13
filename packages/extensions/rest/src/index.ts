export type { RestActionOptions } from "./decorators/action.js";
export { Create } from "./decorators/create.js";
export { Delete } from "./decorators/delete.js";
export { ReadMany } from "./decorators/read-many.js";
export { ReadOne } from "./decorators/read-one.js";
export { Update } from "./decorators/update.js";
export { DomainError } from "./errors/domain-error.js";
export { Result } from "./lib/result.js";
export type { EmptyResult, MultipleResult, SingleResult } from "./lib/result.js";
export { CreateQueryPayload } from "./schemas/query.js";
export { Resource } from "./schemas/resource.js";
export type { ResourceDefinition, ResourceOptions } from "./schemas/resource.js";
export { DomainErrorHandler } from "./services/domain-error-handler.js";
export type {
  CreateContext,
  DeleteContext,
  ReadManyContext,
  ReadOneContext,
  RestCreateHandler,
  RestDeleteHandler,
  RestGetManyHandler,
  RestGetOneHandler,
  RestUpdateHandler,
  UpdateContext,
} from "./types/handlers.js";
