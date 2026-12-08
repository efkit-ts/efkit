import type { Token } from "@efkit/core/contracts";
import type { Effect, Schema } from "effect";
import type { HttpServerRequest } from "effect/http";
import type { BodyParser } from "../contracts/abstracts/body-parser.js";

export interface HttpBodySchema {
  readonly model: Schema.Constraint;
  readonly contentType?: string;
  readonly parser?: Token<BodyParser>;
}

export interface HttpQuerySchema {
  readonly model: Schema.Constraint;
  /** Describe named object properties as bracketed query parameters in OpenAPI. */
  readonly bracketed?: boolean;
  /** Prepare the router's parsed query before decoding the model. */
  readonly prepare: (
    query: HttpServerRequest.ParsedSearchParams["Service"],
    request: HttpServerRequest.HttpServerRequest,
  ) => Effect.Effect<unknown, Schema.SchemaError>;
}

export interface HttpPayloadOptions {
  readonly path?: Schema.Constraint;
  readonly query?: Schema.Constraint | HttpQuerySchema;
  readonly header?: Schema.Constraint;
  readonly body?: HttpBodySchema | Schema.Constraint;
}

export type HttpPayload<P extends HttpPayloadOptions> = {
  readonly [K in keyof P & keyof HttpPayloadOptions]: NonNullable<P[K]> extends
    | HttpBodySchema
    | HttpQuerySchema
    ? NonNullable<P[K]>["model"]["Type"]
    : NonNullable<P[K]> extends Schema.Constraint
      ? NonNullable<P[K]>["Type"]
      : never;
};
