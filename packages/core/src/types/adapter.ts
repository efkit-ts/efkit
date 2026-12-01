import type { Token } from "./core.js";

/** A driver, the client, wrapped for a module. The module talks to the adapter, the adapter to its client. */
export interface ClientAdapter<C = unknown> {
  readonly client: C;
}

/** Module options that select the adapter a module uses, as a token the using module provides. */
export interface Adapter<C = unknown, A extends ClientAdapter<C> = ClientAdapter<C>> {
  readonly adapter: Token<A>;
}

/** The adapter type selected by a module's options. */
export type AdapterOf<Options> = Options extends { readonly adapter: Token<infer A> } ? A : never;
