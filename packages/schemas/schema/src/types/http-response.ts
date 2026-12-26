import type * as Schema from "effect/Schema";

/** The options of `Response(Model, options)` from `@efkit/schema/http`. */
export interface HttpResponseOptions {
  /** The response status; 200 when omitted. */
  readonly status?: number;
  /** The media type the response is written with; `application/json` when omitted. */
  readonly contentType?: string;
}

/** How `Response` serializes one handler's result; a `Response(Model, options)` declaration resolves to it. */
export interface HttpResponseSettings extends HttpResponseOptions {
  readonly model: Schema.Constraint;
  readonly status: number;
}
