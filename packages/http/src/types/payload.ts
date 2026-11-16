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
  readonly [
    K in keyof P as K extends "path" | "query" | "header" | "body" ? K : never
  ]: NonNullable<P[K]> extends Schema.Constraint
    ? NonNullable<P[K]>["Type"]
    : NonNullable<P[K]> extends HttpBodySchema
      ? NonNullable<P[K]>["model"]["Type"]
      : never;
};
