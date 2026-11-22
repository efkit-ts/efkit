import { declareRouteEvent } from "@effex/events";
import type { HttpRouter } from "effect/http";

export function Put(path: HttpRouter.PathInput) {
  return declareRouteEvent({ method: "PUT", path });
}
