import type { ModuleClass, ModuleUse } from "@efkit/core/contracts";
import { metadata } from "@efkit/core/extension";
import { inspectModuleGraph } from "@efkit/core/runtime";
import { createRoutes, matchRoute, readPlan, type UiModuleOptions } from "@efkit/ui-platform";
import { mount } from "ripple";
import { createUiRouter } from "./create-ui-router.js";
import { createClientEnvironment } from "./ui-client-environment.js";
import { clientErrorView } from "./ui-client-error-view.js";
import { clientView } from "./ui-client-view.js";
import { readUiPayload, type HydrateOptions } from "./ui-payload.js";
import { mountedRoute } from "./ui-route.js";

/** Mounts, or with `hydrate` adopts, the page a browser is on; returns what unmounts it. */
export async function mountUi(
  root: ModuleClass,
  options: HydrateOptions,
  render: typeof mount = mount,
): Promise<() => void> {
  const payload = readUiPayload(options.target.ownerDocument);
  const graph = inspectModuleGraph(root, metadata.snapshot());
  const plan = readPlan(
    graph.uses.filter((use): use is ModuleUse<UiModuleOptions> =>
      Array.isArray((use.options as UiModuleOptions | undefined)?.routes),
    ),
    graph.metadata,
  );
  const match = matchRoute(createRoutes(plan.routes), payload.path);
  if (!match && !payload.error) {
    throw new Error(`No page matches ${payload.path}`);
  }
  const environment = await createClientEnvironment(options.layer);
  // An error page is the root's own declaration at the path of a request no page matched.
  const view = payload.error
    ? clientErrorView(plan, root, { ...payload, error: payload.error }, environment)
    : clientView(plan, match!, payload, environment);
  const route = mountedRoute(view);
  const router = createUiRouter({
    plan,
    route,
    environment,
    initial: payload,
    window: options.target.ownerDocument.defaultView ?? window,
    fetch: options.fetch,
  });
  options.onRouter?.(router);
  const unmount = render(route.root(router), { target: options.target });
  return () => {
    router.dispose();
    unmount();
    void environment.dispose();
  };
}
