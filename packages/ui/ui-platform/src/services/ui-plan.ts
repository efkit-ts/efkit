import type { MetadataReader, ModuleClass, ModuleUse } from "@efkit/core/contracts";
import type {
  UiLayoutDefinition,
  UiModuleOptions,
  UiPageDefinition,
  UiRouteSource,
  UiSlotDefinition,
} from "../types/ui.js";
import type { UiPlan } from "./ui-server.js";
import { checkSlots } from "../lib/check-slots.js";
import { slotHosts } from "../lib/slot-hosts.js";
import { layoutChains } from "../lib/ui-chains.js";
import { metadataTokens } from "./ui-metadata.js";

/** What `@UseUi` mounts: each page, layout and slot, and every page's layouts and slot host. */
export function readPlan(
  uses: readonly ModuleUse<UiModuleOptions>[],
  metadata: MetadataReader,
): UiPlan {
  const pages = new Map<ModuleClass, UiPageDefinition>();
  const layouts = new Map<ModuleClass, UiLayoutDefinition>();
  const slots = new Map<string, UiSlotDefinition>();
  const routes: UiRouteSource[] = [];
  for (const { options } of uses) {
    if (options === undefined) {
      continue;
    }
    if (typeof options !== "object" || options === null) {
      throw new TypeError("UiModule options must be an object");
    }
    const { path = "/", routes: mounted } = options;
    if (typeof path !== "string" || !path.startsWith("/")) {
      throw new TypeError("UiModule path must start with /");
    }
    for (const module of mounted ?? []) {
      const page = metadata.get(metadataTokens.page, module);
      const layout = metadata.get(metadataTokens.layout, module);
      const slot = metadata.get(metadataTokens.slot, module);
      if (page) {
        if (page.path !== path && !page.path.startsWith(path === "/" ? "/" : `${path}/`)) {
          throw new Error(`${module.name} is mounted under ${path} but its route is ${page.path}`);
        }
        pages.set(module, page);
        routes.push({ page: module, route: page.path });
      } else if (layout) {
        for (const [other, { path: otherPath, exact: otherExact }] of layouts) {
          if (otherPath === layout.path && otherExact === layout.exact && other !== module) {
            throw new Error(`${other.name} and ${module.name} are both layouts of ${layout.path}`);
          }
        }
        layouts.set(module, layout);
      } else if (slot) {
        const other = slots.get(slot.name);
        if (other && other.module !== module) {
          throw new Error(
            `${other.module.name} and ${module.name} are both the slot "${slot.name}"`,
          );
        }
        slots.set(slot.name, slot);
      } else {
        throw new TypeError(`${module.name} must be marked with @Page(), @Layout() or @Slot()`);
      }
    }
  }
  const chains = layoutChains(routes, layouts);
  const hosts = slotHosts(pages, layouts, chains);
  checkSlots({ pages, layouts, slots, chains, hosts });
  return { pages, layouts, slots, chains, hosts, routes, metadata };
}
