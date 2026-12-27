import { UiPlatform } from "@efkit/ui-platform";
import { Layer } from "effect";
import type { LitUiPlatformOptions } from "./lit-renderer.js";
import { litUiPlatform } from "./lit-renderer.js";

/** `LitUiPlatform.layer(...)`: the Lit runtime for the host boundary. */
export const LitUiPlatform = {
  layer(options: LitUiPlatformOptions = {}) {
    return Layer.succeed(UiPlatform, litUiPlatform(options));
  },
};
