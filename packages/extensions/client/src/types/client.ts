import type { Token } from "@efkit/core/contracts";
import type { AdapterDefinition, LazyOptions } from "@efkit/core/extension";
import type { MiddlewareEntry } from "@efkit/events";
import type { ClientIntercept } from "./call.js";

/**
 * A scoped outbound facade, with declared owner-visible dependencies.
 *
 * @typeParam T - The facade acquired by the definition and exposed to callers.
 */
export interface ClientDefinition<T> {
  /** The facade, or a generator that returns it, reading what it needs and acquiring what it must release. */
  readonly acquire: LazyOptions<T>;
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

/** @typeParam T - The facade type registered under `token`. */
export interface UseClientOptions<T> extends ClientMiddlewareOptions {
  readonly token: Token<T>;
  readonly client: ClientDefinition<NoInfer<T>>;
}

/**
 * Registers `adapter.client` under `token`. Pass a definition to provide the adapter here too.
 *
 * @typeParam T - The adapter's outbound facade type, not the type of the adapter itself.
 */
export interface UseClientAdapterOptions<T> extends ClientMiddlewareOptions {
  readonly token: Token<T>;
  readonly adapter: Token<ClientAdapter<T>> | AdapterDefinition<ClientAdapter<T>>;
}
