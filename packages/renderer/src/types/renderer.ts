import type { Token } from "@efkit/core/contracts";
import type { AdapterDefinition } from "@efkit/core/extension";

export interface Renderer<Input, Args extends unknown[] = []> {
  render(input: Input, ...args: Args): Promise<string>;
  renderEmail(input: Input, ...args: Args): Promise<string>;
}

export interface UseRendererOptions<T> {
  readonly token: Token<T>;
  readonly adapter: Token<T> | AdapterDefinition<T>;
}
