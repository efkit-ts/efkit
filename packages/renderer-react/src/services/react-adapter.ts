import type { LazyOptions } from "@efkit/core";
import type { Token } from "@efkit/core/contracts";
import type { AdapterDefinition } from "@efkit/core/extension";
import { createToken, lazy } from "@efkit/core/extension";
import type { ReactRendererOptions } from "../types/react-renderer.js";
import { ReactRenderer } from "./react-renderer.js";

export function reactRenderer(
  options: LazyOptions<ReactRendererOptions> = {},
  token: Token<ReactRenderer> = createToken<ReactRenderer>("renderer/react"),
): AdapterDefinition<ReactRenderer> {
  return {
    token,
    provider: {
      token,
      *use() {
        return new ReactRenderer(yield* lazy(options));
      },
    },
  };
}
