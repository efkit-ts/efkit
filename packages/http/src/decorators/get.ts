import { declareRouteEvent } from "@effex/events";
import type { HttpRouter } from "effect/http";

export function Get(path: HttpRouter.PathInput) {
  return declareRouteEvent({ method: "GET", path });
}
