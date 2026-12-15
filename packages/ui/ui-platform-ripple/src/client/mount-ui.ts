import type { ModuleClass, ModuleUse } from "@efkit/core/contracts";
import { metadata } from "@efkit/core/extension";
import { inspectModuleGraph } from "@efkit/core/runtime";
import { createUiRoutes, matchUiRoute, uiPlan, type UiModuleOptions } from "@efkit/ui-platform";
import { mount } from "ripple";
import { rippleRoot } from "../services/ripple-root.js";
import { createUiClientEnvironment } from "./ui-client-environment.js";
import { uiClientView } from "./ui-client-view.js";
import { readUiPayload, type HydrateUiOptions } from "./ui-payload.js";

/** Mounts, or with `hydrate` adopts, the page a browser is on; returns what unmounts it. */
export async function mountUi(
  root: ModuleClass,
  options: HydrateUiOptions,
  render: typeof mount = mount,
): Promise<() => void> {
  const payload = readUiPayload(options.target.ownerDocument);
  const graph = inspectModuleGraph(root, metadata.snapshot());
  const plan = uiPlan(
    graph.uses.filter((use): use is ModuleUse<UiModuleOptions> =>
      Array.isArray((use.options as UiModuleOptions | undefined)?.routes),
    ),
    graph.metadata,
  );
  const match = matchUiRoute(createUiRoutes(plan.routes), payload.path);
  if (!match) {
    throw new Error(`No page matches ${payload.path}`);
  }
  const environment = await createUiClientEnvironment(options.layer);
  const unmount = render(rippleRoot(uiClientView(plan, match, payload, environment)), {
    target: options.target,
  });
  return () => {
    unmount();
    void environment.dispose();
  };
}
