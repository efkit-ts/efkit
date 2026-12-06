import type { Schema } from "effect";
import type { OpenAPIV3_1 } from "openapi-types";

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

export interface ResponseDefinition {
  readonly status: number;
  readonly model: Schema.Constraint;
}

export interface ModelResponseDefinition {
  readonly model: unknown;
  readonly status?: never;
}

export type DeclaredResponse = ResponseDefinition | ModelResponseDefinition;

export interface JsonSchemaOptions extends Schema.ToJsonSchemaOptions {
  readonly side?: "encoded" | "type";
}
