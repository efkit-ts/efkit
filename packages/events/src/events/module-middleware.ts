import type { ModuleClass } from "@efkit/core/contracts";
import type { MiddlewareClass, MiddlewareRegistration } from "../types/events.js";
import type { DeclaredMiddleware } from "./declared-middleware.js";
import type { middlewareCatalog } from "./middleware-catalog.js";

function validateScopeOverlap(
  global: ReadonlyMap<MiddlewareClass, MiddlewareRegistration>,
  local: ReadonlyMap<ModuleClass, ReadonlyMap<MiddlewareClass, MiddlewareRegistration>>,
) {
  for (const [module, middleware] of local) {
    for (const item of middleware.keys()) {
      if (global.has(item)) {
        throw new Error(`${item.name} is declared in events.middleware and also on ${module.name}`);
      }
    }
  }
}

export function moduleMiddleware(
  declared: readonly DeclaredMiddleware[],
  methods: ReturnType<typeof middlewareCatalog>["methods"],
) {
  const global = new Map<MiddlewareClass, MiddlewareRegistration>();
  const local = new Map<ModuleClass, Map<MiddlewareClass, MiddlewareRegistration>>();
  const owners = new Map<MiddlewareRegistration, ModuleClass>();
  for (const { registration, owner: module } of declared) {
    if (registration.replace) {
      continue;
    }
    const list =
      registration.scope === "global"
        ? global
        : (local.get(module) ?? new Map<MiddlewareClass, MiddlewareRegistration>());
    if (list.has(registration.middleware)) {
      throw new Error(
        `${registration.middleware.name} is registered more than once in the same scope`,
      );
    }
    list.set(registration.middleware, registration);
    owners.set(registration, module);
    if (registration.scope === "local") {
      local.set(module, list);
    }
    methods(registration.middleware, module);
  }
  validateScopeOverlap(global, local);
  return { global, local, owners };
}
