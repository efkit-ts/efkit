import { declareRouteEvent } from "@effex/events";
import type { HttpRouter } from "effect/http";

export function Patch(path: HttpRouter.PathInput) {
  return declareRouteEvent({ method: "PATCH", path });
}
