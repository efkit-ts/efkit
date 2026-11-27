import type { Token } from "@effex/core/contracts";
import type { Effect, Scope } from "effect";

/** A scoped outbound facade, with declared owner-visible dependencies. */
export interface ClientDefinition<T> {
  readonly inject?: readonly Token[];
  readonly acquire: (...dependencies: never[]) => Effect.Effect<T, unknown, Scope.Scope>;
}

export interface UseClientOptions<T> {
  readonly token: Token<T>;
  readonly client: ClientDefinition<NoInfer<T>>;
}
