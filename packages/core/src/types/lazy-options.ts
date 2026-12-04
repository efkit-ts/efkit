import type { ModuleFactoryArguments, Token } from "./core.js";

/** Options built at bootstrap from injected dependencies, like a provider's `inject` and `useFactory`. */
export interface LazyOptionsFactory<
  Options extends object,
  Deps extends readonly Token[] = readonly Token[],
> {
  readonly inject?: Deps;
  readonly useFactory: (...dependencies: ModuleFactoryArguments<Deps>) => Options;
}

/** Options as given to a decorator; `yield* options` inside a factory gives the resolved value. */
export interface Lazy<T> extends Iterable<unknown, T, unknown> {
  /** The value when the input was a plain value; undefined for a generator. */
  readonly known: { readonly value: T } | undefined;
}

/**
 * Options for a module shorthand (`UseEvents`, `UseHttp`, ...): the object itself, or
 * `{ inject, useFactory }` to build it from injected dependencies. Either way `UseModule` receives a
 * lazy `Module.configure(factory, inject)`, evaluated at bootstrap.
 */
export type LazyOptions<Options extends object, Deps extends readonly Token[] = readonly Token[]> =
  | Options
  | LazyOptionsFactory<Options, Deps>;
