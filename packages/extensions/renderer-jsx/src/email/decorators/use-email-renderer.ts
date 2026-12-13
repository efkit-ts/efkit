import type { LazyOptions } from "@efkit/core";
import { UseLayer } from "@efkit/core";
import { lazy } from "@efkit/core/extension";
import type { EmailRendererOptions } from "../types/email-renderer.js";
import { EmailRenderer } from "../services/email-renderer.js";

export function UseEmailRenderer(options: LazyOptions<EmailRendererOptions> = {}) {
  return UseLayer({
    token: EmailRenderer,
    *use() {
      return new EmailRenderer(yield* lazy(options));
    },
  });
}
