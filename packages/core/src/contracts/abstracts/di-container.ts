import type { Effect } from "effect";
import type { Provider, Token } from "../../types/core.js";

export abstract class DIContainer {
  abstract register<T>(provider: Provider<T>): Effect.Effect<void, unknown>;
  abstract resolve<T>(token: Token<T>): Effect.Effect<T, unknown>;
}
