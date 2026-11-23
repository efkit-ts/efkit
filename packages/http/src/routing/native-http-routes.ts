import { Context } from "effect";
import type { HttpNativeRoute } from "./native-routes.js";

/**
 * Served alongside the composed effect so a native adapter can bind supported
 * routes to the server it is building for this exact application. Absent for
 * plain Effect HTTP applications and unsupported shapes.
 */
export const NativeHttpRoutes = Context.Service<readonly HttpNativeRoute[]>(
  "effex/http/NativeHttpRoutes",
);
