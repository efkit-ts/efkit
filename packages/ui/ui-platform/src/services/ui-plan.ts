import type { MetadataReader, ModuleUse } from "@efkit/core/contracts";
import type { UiClass } from "../types/ui.js";
import type {
  UiLayoutDefinition,
  UiModuleOptions,
  UiMounted,
  UiPageDefinition,
  UiSlotDefinition,
} from "../types/ui.js";
import type { ActionDefinition } from "./server-action.js";
import type { UiPlan } from "./ui-server.js";
import { checkSlots } from "../lib/check-slots.js";
import { joinPath } from "../lib/join-path.js";
import { slotHosts } from "../lib/slot-hosts.js";
import { layoutChains } from "../lib/ui-chains.js";
import { metadataTokens } from "./ui-metadata.js";

/** What every module's `@UseUi` mounts: each page, layout and slot, and every page's layouts and slot host. */
export function readPlan(
  uses: readonly ModuleUse<UiModuleOptions>[],
  metadata: MetadataReader,
): UiPlan {
  const pages = new Map<UiClass, UiPageDefinition & UiMounted>();
  const layouts = new Map<UiClass, UiLayoutDefinition & UiMounted>();
  const slots = new Map<string, UiSlotDefinition & UiMounted>();
  const actions: UiPlan["actions"] extends ReadonlyMap<string, infer Entry>
    ? Map<string, Entry>
    : never = new Map();
  const routes: { page: UiClass; route: string }[] = [];
  for (const { owner, options } of uses) {
    if (options === undefined) {
      continue;
    }
    if (typeof options !== "object" || options === null) {
      throw new TypeError("UiModule options must be an object");
    }
    const { prefix, routes: mounted, actions: declared = [] } = options;
    if (typeof prefix !== "string" || !prefix.startsWith("/")) {
      throw new TypeError("UiModule prefix must start with /");
    }
    for (const handler of declared) {
      const definition: ActionDefinition | undefined = metadata.get(metadataTokens.action, handler);
      if (!definition) {
        throw new TypeError(`${handler.name} must be marked with @Action()`);
      }
      if (actions.has(definition.name)) {
        throw new Error(`The action "${definition.name}" is declared twice`);
      }
      actions.set(definition.name, { handler, definition, owner });
    }
    for (const handler of mounted) {
      const page = metadata.get(metadataTokens.page, handler);
      const layout = metadata.get(metadataTokens.layout, handler);
      const slot = metadata.get(metadataTokens.slot, handler);
      if (page) {
        if (page.route && prefix !== "/") {
          throw new Error(
            `${handler.name} is declared with a Route, which a @UseUi under ${prefix} cannot prefix`,
          );
        }
        const path = joinPath(prefix, page.path);
        pages.set(handler, { ...page, path, owner, prefix });
        routes.push({ page: handler, route: path });
      } else if (layout) {
        const path = joinPath(prefix, layout.path);
        for (const [other, { path: otherPath, exact: otherExact }] of layouts) {
          if (otherPath === path && otherExact === layout.exact && other !== handler) {
            throw new Error(`${other.name} and ${handler.name} are both layouts of ${path}`);
          }
        }
        layouts.set(handler, { ...layout, path, owner, prefix });
      } else if (slot) {
        const other = slots.get(slot.name);
        if (other && other.module !== handler) {
          throw new Error(
            `${other.module.name} and ${handler.name} are both the slot "${slot.name}"`,
          );
        }
        slots.set(slot.name, { ...slot, owner, prefix });
      } else {
        throw new TypeError(`${handler.name} must be marked with @Page(), @Layout() or @Slot()`);
      }
    }
  }
  const chains = layoutChains(routes, layouts);
  const hosts = slotHosts(pages, layouts, chains);
  checkSlots({ pages, layouts, slots, chains, hosts });
  return { pages, layouts, slots, chains, hosts, routes, actions, metadata };
}
