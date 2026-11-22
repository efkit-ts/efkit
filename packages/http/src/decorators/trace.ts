import { declareRouteEvent } from "@effex/events";
import type { HttpRouter } from "effect/http";

export function Trace(path: HttpRouter.PathInput) {
  return declareRouteEvent({ method: "TRACE", path });
}
