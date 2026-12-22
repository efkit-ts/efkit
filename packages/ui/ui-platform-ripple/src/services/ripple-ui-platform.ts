import { UiPlatform } from "@efkit/ui-platform";
import { Layer } from "effect";
import type { RippleUiPlatformOptions } from "./ripple-renderer.js";
import { rippleUiPlatform } from "./ripple-renderer.js";

/**
 * `RippleUiPlatform.layer(...)`: the Ripple runtime for the host boundary, provided beside the
 * HTTP server's layer. `UseUi` reads it as `UseHttp` reads `HttpServer`.
 */
export const RippleUiPlatform = {
  layer(options: RippleUiPlatformOptions = {}) {
    return Layer.succeed(UiPlatform, rippleUiPlatform(options));
  },
};
