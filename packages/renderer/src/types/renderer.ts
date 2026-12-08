import type { Token } from "@efkit/core/contracts";
import type { AdapterDefinition } from "@efkit/core/extension";

export interface Renderer<Input> {
  render(input: Input): Promise<string>;
}

export interface UseRendererOptions<T> {
  readonly token: Token<T>;
  readonly adapter: Token<T> | AdapterDefinition<T>;
}
