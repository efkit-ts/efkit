import type { UiLayoutOptions, UiPageOptions } from "../types/ui.js";
import { routeChain } from "./route-chain.js";

type Module = NonNullable<UiPageOptions["layout"]>;

/** A page's layouts, outermost first. */
export function uiLayouts(
  layout: UiPageOptions["layout"],
  layouts: ReadonlyMap<Module, UiLayoutOptions>,
): readonly Module[] {
  return layout === undefined
    ? []
    : routeChain(layout, (module) => {
        const options = layouts.get(module);
        if (!options) {
          throw new TypeError(`${module.name} must be marked with @Layout()`);
        }
        return options.parent;
      });
}
