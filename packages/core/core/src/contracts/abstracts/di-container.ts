import type * as Context from "effect/Context";
import type * as Effect from "effect/Effect";
import type { Provider, Token } from "../../types/core.js";

export abstract class DIContainer {
  abstract register<S extends Context.Key<unknown, unknown>>(
    provider: { readonly token: S } & NoInfer<Provider<S["Service"]>>,
  ): Effect.Effect<void, unknown>;
  abstract register<T>(provider: Provider<T>): Effect.Effect<void, unknown>;
  abstract resolve<T>(token: Token<T>): Effect.Effect<T, unknown>;
}
