import type { DialogOptions } from "../types/dialog.js";
import { dialogs } from "./dialogs.js";

/**
 * `renderDialog(view, options)`, once per application, is to the dialogs what a provider is to a
 * context: it keeps `view` and `options` in an Effect `Atom`, the context, which a component of the
 * application's reads to draw each dialog (`dialogs.shown`), as in a portal over the page.
 * `options` say what every dialog says, which a call's options override. Until a view is given, the
 * browser's own dialogs answer. Returns what returns to what was there before.
 */
export function renderDialog<V>(view: V, options: DialogOptions = {}): () => void {
  const { registry, context } = dialogs;
  const previous = registry.get(context);
  registry.set(context, { view, options });
  return () => {
    if (registry.get(context)?.view === view) {
      registry.set(context, previous);
    }
  };
}
