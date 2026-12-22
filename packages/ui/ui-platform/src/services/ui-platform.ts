import { Context } from "effect";
import type { UiPlatformContract } from "../types/ui.js";

/**
 * The component runtime the application runs on, as the host provides it beside the HTTP server:
 * `UseUi` reads it as `UseHttp` reads `HttpServer`. A renderer package's layer provides it.
 */
export class UiPlatform extends Context.Service<UiPlatform, UiPlatformContract>()(
  "efkit/ui/UiPlatform",
) {}
