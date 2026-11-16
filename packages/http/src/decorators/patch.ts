import { On } from "./on.js";
import type { HttpRouter } from "effect/http";

export function Patch(path: HttpRouter.PathInput) {
  return On({ method: "PATCH", path });
}
