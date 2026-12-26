import type { Token } from "@efkit/core/contracts";
import type * as Schema from "effect/Schema";
import type { BodyParser } from "../contracts/abstracts/body-parser.js";

export interface HttpBodySchema {
  readonly model: Schema.Constraint;
  readonly contentType?: string;
  readonly parser?: Token<BodyParser>;
}

export interface HttpPayloadOptions {
  readonly path?: Schema.Constraint;
  readonly query?: Schema.Constraint;
  readonly header?: Schema.Constraint;
  readonly body?: HttpBodySchema | Schema.Constraint;
}

export type HttpPayload<P extends HttpPayloadOptions> = {
  readonly [K in keyof P & keyof HttpPayloadOptions]: K extends "body"
    ? NonNullable<P[K]> extends HttpBodySchema
      ? NonNullable<P[K]>["model"]["Type"]
      : NonNullable<P[K]> extends Schema.Constraint
        ? NonNullable<P[K]>["Type"]
        : never
    : NonNullable<P[K]> extends Schema.Constraint
      ? NonNullable<P[K]>["Type"]
      : never;
};
