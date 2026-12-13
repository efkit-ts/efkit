import type { Token } from "@efkit/core/contracts";
import type { AdapterDefinition } from "@efkit/core/extension";
import { createToken } from "@efkit/core/extension";
import { JsxRenderer } from "./jsx-renderer.js";

export function jsxRenderer(
  token: Token<JsxRenderer> = createToken<JsxRenderer>("renderer/jsx"),
): AdapterDefinition<JsxRenderer> {
  return {
    token,
    provider: {
      token,
      *use() {
        return new JsxRenderer();
      },
    },
  };
}
