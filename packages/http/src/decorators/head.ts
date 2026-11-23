import { declareRouteEvent } from "@effex/events";
import type { HttpRouter } from "effect/http";

export function Head(path: HttpRouter.PathInput) {
  return declareRouteEvent({ method: "HEAD", path });
}
