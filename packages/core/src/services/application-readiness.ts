import type { Effect } from "effect";
import { Context } from "effect";

export class ApplicationReadiness extends Context.Service<
  ApplicationReadiness,
  { readonly ready: Effect.Effect<void, unknown> }
>()("efkit/ApplicationReadiness") {}
