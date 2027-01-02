import type { ApplicationHookContext } from "@efkit/core/contracts";
import type { HandlerClass } from "@efkit/events";
import * as HttpMethod from "effect/http/HttpMethod";
import type { HttpPlan, OwnedEndpoint } from "../types/http-plan.js";
import type { HttpUse } from "../types/http.js";
import { HttpRequestHandler } from "../events/request-handler.js";
import { httpFeatures } from "../http/options.js";
import { ResponseHeaders } from "../middleware/response-headers.js";

const routeKey = (method: string, path: string) => `${method} ${path === "*" ? "/*" : path}`;

function isValid(endpoint: OwnedEndpoint): boolean {
  return (
    Boolean(endpoint) &&
    HttpMethod.isHttpMethod(endpoint.method) &&
    typeof endpoint.path === "string" &&
    (endpoint.path === "*" || endpoint.path.startsWith("/")) &&
    (endpoint.errorBoundary === undefined || endpoint.errorBoundary === "endpoint") &&
    typeof endpoint.dispatch === "function"
  );
}

/** The endpoints these uses declare, validated and free of collisions with the handler routes. */
function endpointsOf(uses: readonly HttpUse[], routes: HttpPlan["routes"]) {
  const endpoints = uses.flatMap(({ owner, options }) => {
    if (options?.endpoints === undefined) {
      return [];
    }
    if (!Array.isArray(options.endpoints)) {
      throw new TypeError("HTTP endpoints must be an array");
    }
    return options.endpoints.map((endpoint) => ({ ...endpoint, owner }));
  });
  const paths = new Set(routes.map((route) => routeKey(route.method, route.path)));
  for (const endpoint of endpoints) {
    if (!isValid(endpoint)) {
      throw new TypeError("Invalid HTTP endpoint");
    }
    const key = routeKey(endpoint.method, endpoint.path);
    if (paths.has(key)) {
      throw new Error(`Multiple HTTP handlers for ${key}`);
    }
    paths.add(key);
  }
  return endpoints;
}

/**
 * The handler for request envelopes: the root's own `UseHttp` handler, else the shared
 * `HttpRequestHandler` that `UseHttp` registers, else none (the server's plain fallback).
 */
function requestHandlerOf(
  uses: readonly HttpUse[],
  root: HttpPlan["root"],
): HandlerClass | undefined {
  const own = uses.find((use) => use.owner === root && use.options?.requestHandler);
  if (own) {
    return own.options!.requestHandler;
  }
  return uses.some((use) => use.options?.requestHandler) ? HttpRequestHandler : undefined;
}

/** What HttpModule decides from its uses at init, and keeps until start serves it. */
export function planHttp(
  uses: readonly HttpUse[],
  app: Pick<ApplicationHookContext, "root">,
  routes: HttpPlan["routes"],
  payloads: HttpPlan["payloads"],
  parsers: HttpPlan["parsers"],
  headers: unknown,
): HttpPlan {
  const manual = uses.filter(({ options }) => options?.routes);
  if (manual.length > 1) {
    throw new Error("Register HttpModule with manual routes at most once");
  }
  return {
    routes,
    payloads,
    parsers,
    manual: manual[0],
    endpoints: endpointsOf(uses, routes),
    features: httpFeatures(uses.map((use) => use.options)),
    headers: ResponseHeaders.make(headers, uses),
    staticOwner: uses.find((use) => use.options?.static)?.owner,
    requestEvent: requestHandlerOf(uses, app.root),
    root: app.root,
  };
}
