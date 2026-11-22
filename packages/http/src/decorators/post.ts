import { declareRouteEvent } from "@effex/events";
import type { HttpRouter } from "effect/http";

export function Post(path: HttpRouter.PathInput) {
  return declareRouteEvent({ method: "POST", path });
}
