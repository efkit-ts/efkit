import { On } from "./on.js";
import type { HttpRouter } from "effect/http";

export function Options(path: HttpRouter.PathInput) {
  return On({ method: "OPTIONS", path });
}
