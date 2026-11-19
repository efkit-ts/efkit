import { EventModule } from "@effex/events";
import { HttpMethod } from "effect/http";
import type { ModuleClass, ModuleGraph } from "@effex/core/contracts";
import type { HttpRouter } from "effect/http";
import type { RegisteredHttpRoute } from "../types/http.js";

function serverPath(url: unknown): string {
  if (typeof url !== "string") {
    throw new TypeError("HttpModule server URL must be a path");
  }
  let path: string;
  try {
    path = decodeURI(url);
  } catch (error) {
    if (!(error instanceof URIError)) {
      throw error;
    }
    throw new TypeError("HttpModule server URL must be an absolute-path reference", {
      cause: error,
    });
  }
  if (
    !path.startsWith("/") ||
    path.includes("//") ||
    /[;?#{}*:\\%\s]/.test(path) ||
    path.split("/").some((part) => part === "." || part === "..")
  ) {
    throw new TypeError("HttpModule server URL must be an absolute-path reference");
  }
  return path === "/" ? "" : path.replace(/\/$/, "");
}

function configuredServerPath(options: unknown): string | undefined {
  if (options === undefined) {
    return undefined;
  }
  if (typeof options !== "object" || options === null) {
    throw new TypeError("HttpModule options must be an object");
  }
  if ("servers" in options) {
    throw new TypeError("HttpModule option servers was replaced by server");
  }
  if (!("server" in options) || options.server === undefined) {
    return undefined;
  }
  const server: unknown = options.server;
  if (
    typeof server !== "object" ||
    server === null ||
    Array.isArray(server) ||
    !("url" in server)
  ) {
    throw new TypeError("HttpModule server must have a relative URL path");
  }
  return serverPath(server.url);
}

function serverPaths(
  graph: ModuleGraph,
  httpModule: ModuleClass,
): ReadonlyMap<ModuleClass, string> {
  const paths = new Map<ModuleClass, string>();
  for (const use of graph.uses) {
    if (use.module !== httpModule) {
      continue;
    }
    const path = configuredServerPath(use.options);
    if (path === undefined) {
      continue;
    }
    const previous = paths.get(use.owner);
    if (previous !== undefined && previous !== path) {
      throw new Error(`Conflicting HTTP server URLs for ${use.owner.name}`);
    }
    paths.set(use.owner, path);
  }
  return paths;
}

export function registeredRoutes(
  graph: ModuleGraph,
  httpModule: ModuleClass,
): readonly RegisteredHttpRoute[] {
  const routes: RegisteredHttpRoute[] = [];
  const prefixes = serverPaths(graph, httpModule);
  const paths = new Set<string>();
  for (const [handler, owner] of EventModule.getHandlerOwners(graph)) {
    const route = EventModule.getRoute(handler, graph.metadata);
    if (!route) {
      continue;
    }
    if (!HttpMethod.isHttpMethod(route.method)) {
      throw new TypeError(`Unsupported HTTP method: ${String(route.method)}`);
    }
    if (route.path !== "*" && (typeof route.path !== "string" || !route.path.startsWith("/"))) {
      throw new TypeError("HTTP route paths must start with / or be *");
    }
    const prefix = prefixes.get(owner);
    const routePath = route.path === "*" ? "/*" : route.path;
    const path: HttpRouter.PathInput = prefix ? `/${prefix.slice(1)}${routePath}` : route.path;
    const key = `${route.method} ${path === "*" ? "/*" : path}`;
    if (paths.has(key)) {
      throw new Error(`Multiple HTTP handlers for ${key}`);
    }
    paths.add(key);
    routes.push({ ...route, path, handler, owner });
  }
  return routes;
}
