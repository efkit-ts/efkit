import type { Provider, Token } from "./core.js";

/** Module options that select the adapter a module uses, as a token the using module provides. */
export interface Adapter<A = unknown> {
  readonly adapter: Token<A>;
}

/** The adapter type selected by a module's options. */
export type AdapterOf<Options> = Options extends { readonly adapter: Token<infer A> } ? A : never;

/** An adapter and how it is provided: what a transport's shorthand (`ws()`, `kafka()`) returns. */
export interface AdapterDefinition<A = unknown> {
  readonly token: Token<A>;
  readonly provider: Provider<A>;
}
