import type { MetadataReader, ModuleClass } from "@efkit/core/contracts";
import type { HandlerClass } from "@efkit/events";
import type * as HttpRouter from "effect/http/HttpRouter";
import { EventModule, eventName } from "@efkit/events";
import * as HttpMethod from "effect/http/HttpMethod";
import type { HttpUse, RegisteredHttpRoute } from "../types/http.js";

const invalidUrl = (cause?: unknown) =>
  new TypeError("HttpModule server URL must be an absolute-path reference", { cause });

function serverPath(url: unknown): string {
  if (typeof url !== "string") {
    throw new TypeError("HttpModule server URL must be a path");
  }
  let path: string;
  try {
    path = decodeURI(url);
  } catch (error) {
    throw invalidUrl(error);
  }
  if (
    !path.startsWith("/") ||
    path.includes("//") ||
    /[;?#{}*:\\%\s]/.test(path) ||
    path.split("/").some((part) => part === "." || part === "..")
  ) {
    throw invalidUrl();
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
  const server: unknown = "server" in options ? options.server : undefined;
  if (server === undefined) {
    return undefined;
  }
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

function serverPaths(uses: readonly HttpUse[]): ReadonlyMap<ModuleClass, string> {
  const paths = new Map<ModuleClass, string>();
  for (const { owner, options } of uses) {
    const path = configuredServerPath(options);
    if (path === undefined) {
      continue;
    }
    if (paths.get(owner) !== undefined && paths.get(owner) !== path) {
      throw new Error(`Conflicting HTTP server URLs for ${owner.name}`);
    }
    paths.set(owner, path);
  }
  return paths;
}

function handlerOwners(uses: readonly HttpUse[]): ReadonlyMap<HandlerClass, ModuleClass> {
  const owners = new Map<HandlerClass, ModuleClass>();
  for (const { owner, options } of uses) {
    const handlers = options?.handlers ?? [];
    if (!Array.isArray(handlers)) {
      throw new TypeError("HTTP handlers must be an array");
    }
    for (const handler of handlers) {
      const previous = owners.get(handler);
      if (previous && previous !== owner) {
        throw new Error(`${handler.name} is registered by multiple modules`);
      }
      owners.set(handler, owner);
    }
  }
  return owners;
}

function httpRoute(
  metadata: MetadataReader,
  handler: HandlerClass,
  owner: ModuleClass,
  prefixes: ReadonlyMap<ModuleClass, string>,
): RegisteredHttpRoute | undefined {
  const declared = EventModule.getEvent(handler, metadata);
  // Routes are events in an HTTP method namespace: `get:/users/:id`.
  const identity = declared === undefined ? undefined : eventName(declared);
  const separator = identity === undefined ? -1 : identity.indexOf(":");
  if (separator === -1) {
    return undefined;
  }
  const method = identity!.slice(0, separator);
  if (!HttpMethod.isHttpMethod(method)) {
    return undefined;
  }
  const declaredPath = identity!.slice(separator + 1);
  if (declaredPath === "" || (declaredPath !== "*" && !declaredPath.startsWith("/"))) {
    throw new TypeError(`HTTP route paths must start with / or be *: ${identity!}`);
  }
  const route = { method: method as HttpMethod.HttpMethod, path: declaredPath };
  const event = declared as symbol;
  const prefix = prefixes.get(owner);
  const routePath = route.path === "*" ? "/*" : route.path;
  const path: HttpRouter.PathInput = prefix
    ? `/${prefix.slice(1)}${routePath}`
    : (routePath as HttpRouter.PathInput);
  return { ...route, event, path, handler, owner };
}

export function registeredRoutes(
  uses: readonly HttpUse[],
  metadata: MetadataReader,
): readonly RegisteredHttpRoute[] {
  const routes: RegisteredHttpRoute[] = [];
  const prefixes = serverPaths(uses);
  const paths = new Set<string>();
  for (const [handler, owner] of handlerOwners(uses)) {
    const route = httpRoute(metadata, handler, owner, prefixes);
    if (route === undefined) {
      continue;
    }
    const key = `${route.method} ${route.path === "*" ? "/*" : route.path}`;
    if (paths.has(key)) {
      throw new Error(`Multiple HTTP handlers for ${key}`);
    }
    paths.add(key);
    routes.push(route);
  }
  return routes;
}
