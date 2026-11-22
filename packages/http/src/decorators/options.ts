import { declareRouteEvent } from "@effex/events";
import type { HttpRouter } from "effect/http";

export function Options(path: HttpRouter.PathInput) {
  return declareRouteEvent({ method: "OPTIONS", path });
}
