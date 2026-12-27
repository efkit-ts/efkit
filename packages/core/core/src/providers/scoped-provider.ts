import type * as Effect from "effect/Effect";
import type { Token } from "../types/core.js";

/** The binding of a request or transient provider: resolved per read, never an Effect context value. */
export class ScopedProvider {
  constructor(
    readonly token: Token,
    readonly lifetime: "request" | "transient",
    readonly resolve: Effect.Effect<unknown, unknown>,
  ) {}
}
