import { declareRouteEvent } from "@effex/events";
import type { HttpRouter } from "effect/http";

export function Query(path: HttpRouter.PathInput) {
  return declareRouteEvent({ method: "QUERY", path });
}
