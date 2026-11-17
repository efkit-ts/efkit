import { Context } from "effect";
import type { Effect } from "effect";

export class ApplicationReadiness extends Context.Service<
  ApplicationReadiness,
  { readonly ready: Effect.Effect<void, unknown> }
>()("effex/ApplicationReadiness") {}
