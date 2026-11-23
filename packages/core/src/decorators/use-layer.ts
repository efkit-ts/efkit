import { createToken } from "@effex/utils";
import { Context, Layer } from "effect";
import type { ModuleClass, Provider, ServiceClass, Token } from "../types/core.js";
import { ProviderModule } from "../provider.module.js";
import { UseModule } from "./use-module.js";

function register<T>(provider: Provider<T>): (target: ModuleClass) => void {
  return UseModule(ProviderModule, { provide: [provider] });
}

export function UseLayer<O, E, R>(layer: Layer.Layer<O, E, R>): (target: ModuleClass) => void;
export function UseLayer<I, T>(
  token: Context.Key<I, T>,
  value: NoInfer<T>,
): (target: ModuleClass) => void;
export function UseLayer<S extends Context.Key<unknown, unknown>>(
  provider: { readonly token: S } & NoInfer<Provider<S["Service"]>>,
): (target: ModuleClass) => void;
export function UseLayer<T>(token: Token<T>, value: NoInfer<T>): (target: ModuleClass) => void;
export function UseLayer<T>(service: ServiceClass<T>): (target: ModuleClass) => void;
export function UseLayer<T>(provider: Provider<T>): (target: ModuleClass) => void;
export function UseLayer<T>(
  input: Token<T> | Provider<T> | Layer.Layer<never, unknown, unknown>,
  ...value: [] | [T]
): (target: ModuleClass) => void {
  if (value.length) {
    if (typeof input !== "symbol" && typeof input !== "function" && !Context.isKey(input)) {
      throw new TypeError("UseLayer requires a class, symbol or Effect service key");
    }
    return register({ token: input, useValue: value[0] });
  }
  if (Layer.isLayer(input)) {
    return register({
      token: createToken<Context.Context<never>>("effex/native-layer"),
      useLayer: input,
    });
  }
  if (Context.isKey(input)) {
    throw new TypeError("Effect service keys require an explicit provider binding");
  }
  if (typeof input === "function") {
    const service = input as ServiceClass<T>;
    return register({ token: service, useClass: service });
  }
  if (typeof input !== "object" || input === null || !("token" in input)) {
    throw new TypeError("UseLayer requires a provider descriptor");
  }
  return register(input);
}
