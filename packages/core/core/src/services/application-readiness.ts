import type * as Effect from "effect/Effect";
import * as Context from "effect/Context";

export class ApplicationReadiness extends Context.Service<
  ApplicationReadiness,
  { readonly ready: Effect.Effect<void, unknown> }
>()("efkit/ApplicationReadiness") {}
