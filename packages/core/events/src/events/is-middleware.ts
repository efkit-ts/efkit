import type { MiddlewareClass } from "../types/events.js";

export function isMiddleware(value: unknown): value is MiddlewareClass {
  return typeof value === "function";
}
