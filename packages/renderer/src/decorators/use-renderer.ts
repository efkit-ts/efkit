import type { AdapterDefinition } from "@efkit/core/extension";
import { UseLayer, serviceKey } from "@efkit/core";
import { applyDecorators } from "@efkit/core/extension";
import type { UseRendererOptions } from "../types/renderer.js";

export function UseRenderer<T>(options: UseRendererOptions<T>) {
  const { token, adapter } = options;
  const definition =
    typeof adapter === "object" && adapter !== null && "provider" in adapter
      ? (adapter as AdapterDefinition<T>)
      : undefined;
  const selected = definition?.token ?? adapter;
  return applyDecorators(
    ...(definition ? [UseLayer(definition.provider)] : []),
    UseLayer({
      token,
      *use() {
        const renderer = yield* serviceKey(selected as typeof token);
        const value = renderer as { render?: unknown; renderEmail?: unknown } | null;
        if (typeof value?.render !== "function" || typeof value.renderEmail !== "function") {
          throw new TypeError("Renderer adapter must provide render and renderEmail");
        }
        return renderer;
      },
    }),
  );
}
