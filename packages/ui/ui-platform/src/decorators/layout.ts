import { SetMetadata } from "@efkit/core";
import type { LayoutOptions, UiClass, UiComponent, UiComponentConstructor } from "../types/ui.js";
import { checkSlotNames } from "../lib/check-slot-names.js";
import { uiLayoutPath } from "../lib/ui-layout-path.js";
import { metadataTokens } from "../services/ui-metadata.js";

/**
 * Makes a handler the shell of one component over a route prefix. Every page whose route sits
 * under `path` renders inside it, inside any layout it sits under itself; an optional `handle()`
 * gives its component its data.
 */
export function Layout(
  component: UiComponent | UiComponentConstructor,
  path: string | LayoutOptions,
): (target: UiClass) => void {
  const options = typeof path === "string" ? { path } : path;
  if (typeof options?.path !== "string" || !options.path.startsWith("/")) {
    throw new TypeError("@Layout requires a path starting with /");
  }
  checkSlotNames("@Layout", options.slots);
  return SetMetadata(
    metadataTokens.layout,
    Object.freeze({
      ...options,
      path: uiLayoutPath(options.path),
      component: component as UiComponent,
    }),
  );
}
