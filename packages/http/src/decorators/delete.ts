import { declareRouteEvent } from "@effex/events";
import type { HttpRouter } from "effect/http";

export function Delete(path: HttpRouter.PathInput) {
  return declareRouteEvent({ method: "DELETE", path });
}
