import type { ApiRequest } from "../types/api.js";
import { apiRequestRegistry } from "./api-request-registry.js";

/** Whether `value` is a request descriptor created by `createApi`. */
export function isApiRequest(value: unknown): value is ApiRequest<unknown, unknown> {
  return typeof value === "object" && value !== null && apiRequestRegistry.has(value);
}
