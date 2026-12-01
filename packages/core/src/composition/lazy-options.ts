import type { ConfiguredModule, ModuleClass, Token } from "../types/core.js";
import type { LazyOptions, LazyOptionsFactory } from "../types/lazy-options.js";

function isFactory<Options extends object, Deps extends readonly Token[]>(
  options: LazyOptions<Options, Deps>,
): options is LazyOptionsFactory<Options, Deps> {
  return "useFactory" in options && typeof options.useFactory === "function";
}

/**
 * The configured module a shorthand hands to `UseModule`: `options` as given, or built from its
 * injected dependencies, and passed through `map` once resolved.
 */
export function lazyModule<
  Module extends ModuleClass,
  Options extends object,
  Deps extends readonly Token[] = readonly Token[],
  Result extends object = Options,
>(
  module: Module,
  options: LazyOptions<Options, Deps>,
  map: (resolved: Options) => Result = (resolved) => resolved as unknown as Result,
): ConfiguredModule<Module, Result> {
  const lazy = isFactory(options);
  const factory = (...dependencies: never[]) =>
    map(lazy ? (options.useFactory as (...values: never[]) => Options)(...dependencies) : options);
  return {
    module,
    factory,
    ...(lazy && options.inject ? { inject: options.inject as readonly Token[] } : {}),
  } as ConfiguredModule<Module, Result>;
}
