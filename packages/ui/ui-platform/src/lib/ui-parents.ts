import type { UiPageOptions } from "../types/ui.js";
import { routeChain } from "./route-chain.js";

type Module = NonNullable<UiPageOptions["layout"]>;

/** A page's parent pages, outermost first; the page itself is not in it. */
export function uiParents(
  page: Module,
  pages: ReadonlyMap<Module, UiPageOptions>,
): readonly Module[] {
  return routeChain(page, (module) => {
    const options = pages.get(module);
    if (!options) {
      throw new TypeError(`${module.name} must be marked with @Page()`);
    }
    return options.parent;
  }).slice(0, -1);
}
