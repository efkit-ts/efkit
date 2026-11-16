import { On } from "./on.js";
import type { HttpRouter } from "effect/http";

export function Trace(path: HttpRouter.PathInput) {
  return On({ method: "TRACE", path });
}
