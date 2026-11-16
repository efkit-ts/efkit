import { On } from "./on.js";
import type { HttpRouter } from "effect/http";

export function Delete(path: HttpRouter.PathInput) {
  return On({ method: "DELETE", path });
}
