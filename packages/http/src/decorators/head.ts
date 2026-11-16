import { On } from "./on.js";
import type { HttpRouter } from "effect/http";

export function Head(path: HttpRouter.PathInput) {
  return On({ method: "HEAD", path });
}
