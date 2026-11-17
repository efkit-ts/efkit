import type { Schema } from "effect";

export interface HttpBodySchema {
  readonly model: Schema.Constraint;
  readonly contentType: string;
}

export interface HttpPayloadOptions {
  readonly path?: Schema.Constraint;
  readonly query?: Schema.Constraint;
  readonly header?: Schema.Constraint;
  readonly body?: HttpBodySchema;
}

export type HttpPayload<P extends HttpPayloadOptions> = {
  readonly [K in keyof P & keyof HttpPayloadOptions]: K extends "body"
    ? NonNullable<P[K]> extends HttpBodySchema
      ? NonNullable<P[K]>["model"]["Type"]
      : never
    : NonNullable<P[K]> extends Schema.Constraint
      ? NonNullable<P[K]>["Type"]
      : never;
};
