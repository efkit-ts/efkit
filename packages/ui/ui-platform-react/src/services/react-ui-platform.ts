import { UiPlatform } from "@efkit/ui-platform";
import { Layer } from "effect";
import type { ReactUiPlatformOptions } from "./react-renderer.js";
import { reactUiPlatform } from "./react-renderer.js";

/**
 * `ReactUiPlatform.layer(...)`: the React runtime for the host boundary, provided beside the
 * HTTP server's layer. `UseUi` reads it as `UseHttp` reads `HttpServer`.
 */
export const ReactUiPlatform = {
  layer(options: ReactUiPlatformOptions = {}) {
    return Layer.succeed(UiPlatform, reactUiPlatform(options));
  },
};
