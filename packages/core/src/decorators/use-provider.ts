import { ProviderModule } from "../provider.module.js";
import { UseModule } from "./use-module.js";
import type { ModuleClass, Provider, ServiceClass, Token } from "../types/core.js";

function register<T>(provider: Provider<T>): (target: ModuleClass) => void {
  return UseModule(ProviderModule, { provide: [provider] });
}

export function UseProvider<T>(token: Token<T>, value: NoInfer<T>): (target: ModuleClass) => void;
export function UseProvider<T>(service: ServiceClass<T>): (target: ModuleClass) => void;
export function UseProvider<T>(provider: Provider<T>): (target: ModuleClass) => void;
export function UseProvider<T>(
  binding: Token<T> | Provider<T>,
  ...value: [] | [T]
): (target: ModuleClass) => void {
  if (value.length) {
    if (typeof binding !== "symbol" && typeof binding !== "function") {
      throw new TypeError("UseProvider requires a class or symbol token");
    }
    return register({ token: binding, useValue: value[0] });
  }
  if (typeof binding === "function") {
    const service = binding as ServiceClass<T>;
    return register({ token: service, useClass: service });
  }
  if (typeof binding !== "object" || binding === null || !("token" in binding)) {
    throw new TypeError("UseProvider requires a provider descriptor");
  }
  return register(binding);
}
