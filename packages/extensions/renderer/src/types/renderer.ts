import type { Token } from "@efkit/core/contracts";
import type { AdapterDefinition } from "@efkit/core/extension";

/** @typeParam Input - The value passed to `render` before the adapter-specific arguments. */
export interface Renderer<Input, Args extends unknown[] = []> {
  render(input: Input, ...args: Args): Promise<string>;
}

/** @typeParam T - The renderer type registered under `token`. */
export interface UseRendererOptions<T> {
  readonly token: Token<T>;
  readonly adapter: Token<T> | AdapterDefinition<T>;
}
