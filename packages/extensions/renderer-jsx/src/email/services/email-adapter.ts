import type { Token } from "@efkit/core/contracts";
import type { AdapterDefinition, LazyOptions } from "@efkit/core/extension";
import { createToken } from "@efkit/core/extension";
import type { EmailRendererOptions } from "../types/email-renderer.js";
import { stylesheet } from "../runtime/stylesheet.js";
import { EmailRenderer } from "./email-renderer.js";

export function emailRenderer(
  options: LazyOptions<EmailRendererOptions> = {},
  token: Token<EmailRenderer> = createToken<EmailRenderer>("renderer/jsx/email"),
): AdapterDefinition<EmailRenderer> {
  return {
    token,
    provider: {
      token,
      *use() {
        return new EmailRenderer(yield* stylesheet(options));
      },
    },
  };
}
