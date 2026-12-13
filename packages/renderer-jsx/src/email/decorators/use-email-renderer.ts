import type { LazyOptions } from "@efkit/core";
import { UseLayer } from "@efkit/core";
import type { EmailRendererOptions } from "../types/email-renderer.js";
import { stylesheet } from "../runtime/stylesheet.js";
import { EmailRenderer } from "../services/email-renderer.js";

export function UseEmailRenderer(options: LazyOptions<EmailRendererOptions> = {}) {
  return UseLayer({
    token: EmailRenderer,
    *use() {
      return new EmailRenderer(yield* stylesheet(options));
    },
  });
}
