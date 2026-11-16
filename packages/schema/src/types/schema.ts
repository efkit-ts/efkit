import type { Schema } from "effect";
import type { OpenAPIV3_1 } from "openapi-types";

export type OperationOptions = Readonly<Partial<OpenAPIV3_1.OperationObject>> & {
  readonly [key: `x-${string}`]: unknown;
};

export type ResponseStatus = number | "default" | `${1 | 2 | 3 | 4 | 5}XX`;

export interface ResponseOptions {
  readonly description: string;
  readonly model?: Schema.Constraint;
  readonly contentType?: string;
}

export interface ResponseDefinition extends ResponseOptions {
  readonly status: ResponseStatus;
}

export interface JsonSchemaOptions extends Schema.ToJsonSchemaOptions {
  readonly side?: "encoded" | "type";
}
