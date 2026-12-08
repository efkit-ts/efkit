import type { LazyOptions } from "@efkit/core";
import { UseLayer } from "@efkit/core";
import { lazy } from "@efkit/core/extension";
import type { ReactRendererOptions } from "../types/react-renderer.js";
import { ReactRenderer } from "../services/react-renderer.js";

export function UseReactRenderer(options: LazyOptions<ReactRendererOptions> = {}) {
  return UseLayer({
    token: ReactRenderer,
    *use() {
      return new ReactRenderer(yield* lazy(options));
    },
  });
}
