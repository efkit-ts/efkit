import { On } from "./on.js";
import type { HttpRouter } from "effect/http";

export function Get(path: HttpRouter.PathInput) {
  return On({ method: "GET", path });
}
