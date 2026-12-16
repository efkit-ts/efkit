import type { ModuleClass } from "@efkit/core/contracts";
import type { Environment, UiPlan, UiSlotView } from "@efkit/ui-platform";
import type { Payload } from "./ui-payload.js";

/**
 * The slots of the host at `index` among the page's hosts (the layouts outermost first, then the
 * page), in the one client environment. They come in the order the host declared them, under the
 * names the server gave them: the browser's own class names may have been renamed by its
 * minifier, so a name is never read from one.
 */
export function clientSlots(
  plan: UiPlan,
  host: ModuleClass,
  index: number,
  payload: Payload,
  environment: Environment,
): Record<string, UiSlotView> {
  const modules = (plan.layouts.get(host) ?? plan.pages.get(host))?.slots ?? [];
  const names = payload.slotNames?.[index] ?? modules.map((module) => plan.slots.get(module)!.name);
  const off = new Set(payload.inactive?.[index]);
  // A layout is shared by every page under it, so its slots are given no page's params.
  const params = plan.layouts.has(host) ? {} : payload.params;
  return Object.fromEntries(
    modules.flatMap((module, position) => {
      const name = names[position]!;
      if (off.has(name)) {
        return [];
      }
      return [
        [
          name,
          {
            component: plan.slots.get(module)!.component,
            environment,
            props: { params, data: payload.slots[name] },
          } satisfies UiSlotView,
        ],
      ];
    }),
  );
}
