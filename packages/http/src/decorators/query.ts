import { On } from "./on.js";
import type { HttpRouter } from "effect/http";

export function Query(path: HttpRouter.PathInput) {
  return On({ method: "QUERY", path });
}
