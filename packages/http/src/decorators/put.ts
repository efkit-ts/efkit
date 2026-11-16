import { On } from "./on.js";
import type { HttpRouter } from "effect/http";

export function Put(path: HttpRouter.PathInput) {
  return On({ method: "PUT", path });
}
