import { Context } from "effect";
import type { UiRendererContract } from "../types/ui.js";

/** The renderer of one application: a `UiRendererContract` the UI module's providers supply. */
export class UiRenderer extends Context.Service<UiRenderer, UiRendererContract>()(
  "efkit/ui/UiRenderer",
) {}
