import type { Schema } from "effect";
import type { OpenAPIV3_1 } from "openapi-types";

export type OperationOptions = Readonly<Partial<OpenAPIV3_1.OperationObject>> & {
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
