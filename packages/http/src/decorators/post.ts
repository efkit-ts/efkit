import { On } from "./on.js";
import type { HttpRouter } from "effect/http";

export function Post(path: HttpRouter.PathInput) {
  return On({ method: "POST", path });
}
