import type { Token } from "@efkit/core/contracts";
import type { AdapterDefinition } from "@efkit/core/extension";
import type { MiddlewareEntry } from "@efkit/events";
import type { Effect, Scope } from "effect";
import type { ClientIntercept } from "./call.js";

/** A scoped outbound facade, with declared owner-visible dependencies. */
export interface ClientDefinition<T> {
  readonly inject?: readonly Token[];
  readonly acquire: (...dependencies: never[]) => Effect.Effect<T, unknown, Scope.Scope>;
  /** Routes the facade's calls through `call`. Required to use `middleware`. */
  readonly intercept?: (client: T, call: ClientIntercept) => T;
}

/**
 * The outbound side of an adapter: the facade it offers. A transport that also consumes
 * implements `MessagingAdapter` on the same class, so both sides share its connection.
 */
export interface ClientAdapter<T = unknown> {
  readonly client: T;
  /** The facade with its calls routed through `call`. Required to use `middleware`. */
  intercept?(call: ClientIntercept): T;
}

/** Outbound middleware: hooks to `ClientLifecycle` stages, like server middleware hooks its own. */
export interface ClientMiddlewareOptions {
  readonly middleware?: readonly MiddlewareEntry[];
}

export interface UseClientOptions<T> extends ClientMiddlewareOptions {
  readonly token: Token<T>;
  readonly client: ClientDefinition<NoInfer<T>>;
}

/** Registers `adapter.client` under `token`. Pass a definition to provide the adapter here too. */
export interface UseClientAdapterOptions<T> extends ClientMiddlewareOptions {
  readonly token: Token<T>;
  readonly adapter: Token<ClientAdapter<T>> | AdapterDefinition<ClientAdapter<T>>;
}
