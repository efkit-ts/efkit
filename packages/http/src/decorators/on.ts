import { createToken, metadata, SetMetadata } from "@effex/core/extension";
import { On as OnEvent } from "@effex/events";
import { HttpMethod } from "effect/http";
import { httpRoute } from "../metadata/route.js";
import type { ServiceClass } from "@effex/core/contracts";
import type { EventHandler } from "@effex/events";
import type { HttpRoute } from "../types/http.js";
import type { HttpEventContext } from "../types/context.js";

export function On(route: HttpRoute) {
  if (!HttpMethod.isHttpMethod(route.method))
    throw new TypeError(`Unsupported HTTP method: ${String(route.method)}`);
  if (route.path !== "*" && !route.path.startsWith("/"))
    throw new TypeError("HTTP route paths must start with / or be *");
  const { method, path } = route;
  return (target: ServiceClass<EventHandler<HttpEventContext>>): void => {
    if (metadata.has(httpRoute, target))
      throw new Error(`${target.name} already has an HTTP route declaration`);
    const event = createToken<HttpEventContext>(`http:${method} ${path}`);
    OnEvent(event)(target);
    SetMetadata(httpRoute, Object.freeze({ method, path, event }))(target);
  };
}
