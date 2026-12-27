import type { DeclaredResponse } from "@efkit/core/contracts";
import type * as Schema from "effect/Schema";
import type { OpenAPIV3_1 } from "openapi-types";

export type { DeclaredResponse };

/**
 * Documentation metadata: the OpenAPI operation fields that do not define the
 * operation's type, which `@Payload` and `@Response` declare.
 */
export type OperationOptions = Readonly<
  Pick<
    OpenAPIV3_1.OperationObject,
    | "tags"
    | "summary"
    | "description"
    | "externalDocs"
    | "operationId"
    | "deprecated"
    | "security"
    | "servers"
  >
> & {
  readonly [key: `x-${string}`]: unknown;
};

/** A declared response a transport selects by its status code. */
export type ResponseDefinition = DeclaredResponse & { readonly status: number };

/** A declared response that carries no status code. */
export type ModelResponseDefinition = DeclaredResponse & { readonly status?: never };

export interface JsonSchemaOptions extends Schema.ToJsonSchemaOptions {
  readonly side?: "encoded" | "type";
}
