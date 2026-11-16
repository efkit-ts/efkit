import { EventModule } from "@effex/events";
import { httpRoute } from "../metadata/route.js";
import type { ModuleGraph } from "@effex/core/contracts";
import type { RegisteredHttpRoute } from "../types/http.js";

export function registeredRoutes(graph: ModuleGraph): readonly RegisteredHttpRoute[] {
  const routes: RegisteredHttpRoute[] = [];
  const seen = new Set<Function>();
  const paths = new Set<string>();
  for (const handler of EventModule.getHandlers(graph)) {
    if (seen.has(handler)) continue;
    seen.add(handler);
    const route = graph.metadata.get(httpRoute, handler);
    if (!route) continue;
    const key = `${route.method} ${route.path}`;
    if (paths.has(key)) throw new Error(`Multiple HTTP handlers for ${key}`);
    paths.add(key);
    routes.push({ ...route, handler });
  }
  return routes;
}
