import type { MetadataReader, ModuleClass, ModuleUse } from "@efkit/core/contracts";
import type {
  UiLayoutDefinition,
  UiModuleOptions,
  UiPageDefinition,
  UiRouteSource,
  UiSlotDefinition,
} from "../types/ui.js";
import type { UiPlan } from "./ui-server.js";
import { slotHosts } from "../lib/slot-hosts.js";
import { layoutChains } from "../lib/ui-chains.js";
import { metadataTokens } from "./ui-metadata.js";

/** What `@UseUi` mounts: each page and layout by module, each host's slots, and every page's layouts. */
export function readPlan(
  uses: readonly ModuleUse<UiModuleOptions>[],
  metadata: MetadataReader,
): UiPlan {
  const pages = new Map<ModuleClass, UiPageDefinition>();
  const layouts = new Map<ModuleClass, UiLayoutDefinition>();
  const slots = new Map<ModuleClass, UiSlotDefinition>();
  const routes: UiRouteSource[] = [];
  const indexSlots = (host: UiPageDefinition | UiLayoutDefinition) => {
    for (const slot of host.slots ?? []) {
      const definition = metadata.get(metadataTokens.slot, slot);
      if (!definition) {
        throw new TypeError(`${slot.name} must be marked with @Slot()`);
      }
      slots.set(slot, definition);
    }
  };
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
      if (page) {
        if (page.path !== path && !page.path.startsWith(path === "/" ? "/" : `${path}/`)) {
          throw new Error(`${module.name} is mounted under ${path} but its route is ${page.path}`);
        }
        pages.set(module, page);
        routes.push({ page: module, route: page.path });
        indexSlots(page);
      } else if (layout) {
        for (const [other, { path: otherPath, exact: otherExact }] of layouts) {
          if (otherPath === layout.path && otherExact === layout.exact && other !== module) {
            throw new Error(`${other.name} and ${module.name} are both layouts of ${layout.path}`);
          }
        }
        layouts.set(module, layout);
        indexSlots(layout);
      } else {
        throw new TypeError(`${module.name} must be marked with @Page() or @Layout()`);
      }
    }
  }
  const chains = layoutChains(routes, layouts);
  const hosts = slotHosts(pages, chains);
  for (const [module, host] of hosts) {
    const name = pages.get(module)!.slot!;
    const declared = (host.kind === "page" ? pages : layouts).get(host.module)?.slots ?? [];
    if (declared.some((slot) => slots.get(slot)?.name === name)) {
      throw new Error(
        `${host.module.name} already has a slot named ${name}, and so does ${module.name}`,
      );
    }
  }
  return { pages, layouts, slots, chains, hosts, routes, metadata };
}
